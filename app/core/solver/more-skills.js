// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * more-skills.js: "Add more skills" (an Athena feature).
 *
 * Pure. After a search, it asks for each other skill: "could the request
 * also have this skill?" A skill not requested is tried at level 1; a
 * requested skill below its max is tried at one level higher. Each answer
 * is "yes", "no" or "unknown" (the node budget ran out: never reported as
 * impossible). Cheapest test first, stopping at the first that decides:
 *
 *   1. found        a build already found reaches the level
 *   2. spare-slots  a build already found can reach it with decorations in
 *                   its empty slots of the right kind, from what is left of
 *                   the inventory after its own decorations
 *   3. nothing      nothing allowed can give the skill: no piece in the
 *                   filtered pools, no talisman candidate, no owned
 *                   decoration (weapon skills: no weapon slots either); set
 *                   and group skills: fewer parts carry it (+ the Gogma
 *                   weapon, when that counts) than the level needs
 *   4. search       a solver run for request + skill, stopping at its first
 *                   result, within maxNodes
 *
 * Entry point:
 *   moreSkills(data, request, found, {candidates, maxNodes, flags})
 *     -> [{skill, level, status, how}]
 *
 * Design: DOCS/PLAN.md §3.8, DOCS/IMPLEMENTATION.md M2 ("Add more skills").
 */

import { evaluateBuild } from "../evaluate.js";
import { createFitter } from "./decofit.js";
import { evalOptionsFor, runLocal } from "./index.js";
import { normalizeRequest } from "./request.js";

/** @typedef {import('../types.js').GameData} GameData */
/** @typedef {import('../types.js').SearchRequest} SearchRequest */
/** @typedef {import('../types.js').Build} Build */

/**
 * @typedef {object} MoreSkill
 * @property {string} skill
 * @property {number} level  the level tested
 * @property {'yes' | 'no' | 'unknown'} status
 * @property {'found' | 'spare-slots' | 'nothing' | 'search' | 'budget'} how
 */

const WEAPON_SOURCES = new Set(["weapon", "talismanWeapon"]);

/**
 * @param {GameData} data
 * @param {Partial<SearchRequest>} rawRequest
 * @param {Build[]} found  builds a search for this request returned
 * @param {{candidates?: string[], maxNodes?: number, flags?: {dominance?: boolean, bounds?: boolean}}} [options]
 * @returns {MoreSkill[]}
 */
export function moreSkills(data, rawRequest, found, options = {}) {
  const { request } = normalizeRequest(rawRequest, data);
  const maxNodes = options.maxNodes ?? 200_000;
  const evalOptions = evalOptionsFor(request);
  const evaluations = found.map((build) => ({ build, evaluation: evaluateBuild(build, data, evalOptions) }));
  const owned = (/** @type {string} */ id) =>
    request.decorations.mode === "all" ? Infinity : request.decorations.mode === "none" ? 0 : request.decorations.owned[id] ?? 0;

  const { filters } = request;
  const pools = data.limits.parts.map((part) => {
    const include = filters.include[part];
    return data.armorByPart[part].filter(
      (p) => p.rarity >= filters.minRarity && p.rarity <= filters.maxRarity && !filters.exclude.includes(p.id) && (!include || include.includes(p.id)),
    );
  });
  const mode = request.talismans.mode;
  const talismanSkills = [
    ...(mode === "craftable" || mode === "both" ? data.charms.map((c) => c.skills) : []),
    ...(mode === "mine" || mode === "both" ? request.talismans.owned.map((t) => t.skills) : []),
  ];
  const talismanWeaponSlots = mode === "mine" || mode === "both" ? request.talismans.owned.some((t) => t.weaponSlots.length > 0) : false;
  const gives = (/** @type {[string, number][]} */ skills, /** @type {string} */ id) => skills.some(([s]) => s === id);

  const candidates = options.candidates ?? data.skills.map((s) => s.id);
  /** @type {MoreSkill[]} */
  const out = [];
  for (const id of candidates) {
    const skill = data.byId.skills.get(id);
    if (!skill) continue;
    const level = (request.skills[id] ?? 0) + 1;
    if (level > skill.max) continue;
    const answer = (/** @type {MoreSkill['status']} */ status, /** @type {MoreSkill['how']} */ how) => out.push({ skill: id, level, status, how });

    // 1 + 2: builds already found.
    let decided = false;
    for (const { build, evaluation } of evaluations) {
      const have = evaluation.skills[id];
      if (have && have.level >= level) {
        answer("yes", "found");
        decided = true;
        break;
      }
      if (skill.kind !== "armor" && skill.kind !== "weapon") continue;
      const kind = skill.kind;
      const used = new Map();
      for (const [source, ids] of Object.entries(build.decorations)) {
        if (WEAPON_SOURCES.has(source) !== (kind === "weapon")) continue;
        for (const decoId of ids ?? []) if (decoId) used.set(decoId, (used.get(decoId) ?? 0) + 1);
      }
      const decos = data.decorationsByKind[kind]
        .map((d) => ({ id: d.id, size: d.size, owned: owned(d.id) - (used.get(d.id) ?? 0), points: [d.skills.find(([s]) => s === id)?.[1] ?? 0] }))
        .filter((d) => d.owned > 0 && d.points[0] > 0);
      const missing = level - (have?.points ?? 0);
      if (decos.length && createFitter(decos, { maxSlotSize: data.limits.maxSlotSize }).fit([missing], evaluation.spareSlots[kind])) {
        answer("yes", "spare-slots");
        decided = true;
        break;
      }
    }
    if (decided) continue;

    // 3: nothing allowed can give it.
    let possible;
    if (skill.kind === "set" || skill.kind === "group") {
      const gogma = request.options.gogmaCountsAsPiece && (request.weapon.setSkill === id || request.weapon.groupSkill === id) ? 1 : 0;
      const parts = pools.filter((pool) => pool.some((p) => gives(p.skills, id))).length;
      possible = parts + gogma >= skill.thresholds[level - 1];
    } else {
      const fromDecos = data.decorationsByKind[skill.kind].some((d) => owned(d.id) > 0 && gives(d.skills, id));
      const decoRoom =
        skill.kind === "armor"
          ? true
          : request.weapon.slots.length > 0 || talismanWeaponSlots || data.charms.some((c) => c.weaponSlots.length > 0);
      possible =
        talismanSkills.some((skills) => gives(skills, id)) ||
        (fromDecos && decoRoom) ||
        (skill.kind === "armor" ? pools.some((pool) => pool.some((p) => gives(p.skills, id))) : gives(request.weapon.skills, id));
    }
    if (!possible) {
      answer("no", "nothing");
      continue;
    }

    // 4: search for the first result.
    const run = runLocal(data, { ...request, skills: { ...request.skills, [id]: level } }, { cap: 1, maxNodes, flags: options.flags });
    if (run.results.length > 0) answer("yes", "search");
    else if (run.complete) answer("no", "search");
    else answer("unknown", "budget");
  }
  return out;
}
