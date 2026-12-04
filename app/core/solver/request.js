// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * request.js: normalize and check a SearchRequest before the solver runs.
 *
 * Pure. Fills in defaults, drops what cannot be searched for, and reports
 * problems as Issues (errors stop the search; warnings do not):
 *   empty-request      (error)   no skill requested
 *   unknown-skill      (warning) a requested skill id that does not exist: dropped
 *   level-capped       (warning) a level above the skill's max: capped at max
 *   bad-weapon         (error)   the weapon fails validateWeapon (user-gear.js)
 *   bad-talisman       (error)   an owned talisman fails validateTalisman
 * Levels below 1 are dropped silently (the UI uses 0 for "not wanted").
 *
 * Entry point: normalizeRequest(request, data) -> {request, issues}
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("solver/request.js").
 */

import { validateTalisman, validateWeapon } from "../user-gear.js";

/** @typedef {import('../types.js').SearchRequest} SearchRequest */
/** @typedef {import('../types.js').GameData} GameData */
/** @typedef {import('../types.js').Issue} Issue */

export const REQUEST_CODES = Object.freeze(["empty-request", "unknown-skill", "level-capped", "bad-weapon", "bad-talisman"]);

/**
 * @param {Partial<SearchRequest>} request
 * @param {GameData} data
 * @returns {{request: SearchRequest, issues: Issue[]}}
 */
export function normalizeRequest(request, data) {
  /** @type {Issue[]} */
  const issues = [];

  /** @type {Record<string, number>} */
  const skills = {};
  for (const [id, level] of Object.entries(request.skills ?? {})) {
    const skill = data.byId.skills.get(id);
    if (!skill) {
      issues.push({ level: "warning", code: "unknown-skill", where: "skills", detail: id });
      continue;
    }
    if (!Number.isInteger(level) || level < 1) continue;
    if (level > skill.max) issues.push({ level: "warning", code: "level-capped", where: `skills ${id}`, detail: `${level} -> ${skill.max}` });
    skills[id] = Math.min(level, skill.max);
  }
  if (Object.keys(skills).length === 0) issues.push({ level: "error", code: "empty-request", where: "skills" });

  const weapon = {
    slots: [...(request.weapon?.slots ?? [])].sort((a, b) => b - a),
    skills: [...(request.weapon?.skills ?? [])],
    ...(request.weapon?.setSkill ? { setSkill: request.weapon.setSkill } : {}),
    ...(request.weapon?.groupSkill ? { groupSkill: request.weapon.groupSkill } : {}),
  };
  for (const issue of validateWeapon(weapon, data)) {
    issues.push({ level: "error", code: "bad-weapon", where: issue.where, detail: issue.code });
  }

  const owned = (request.talismans?.owned ?? []).map((t) => ({
    id: t.id,
    skills: [...t.skills],
    armorSlots: [...t.armorSlots].sort((a, b) => b - a),
    weaponSlots: [...t.weaponSlots].sort((a, b) => b - a),
  }));
  for (const talisman of owned) {
    for (const issue of validateTalisman(talisman, data)) {
      issues.push({ level: "error", code: "bad-talisman", where: `talisman ${talisman.id}`, detail: issue.code });
    }
  }

  const filters = request.filters ?? /** @type {SearchRequest['filters']} */ ({});
  return {
    request: {
      skills,
      weapon,
      talismans: { mode: request.talismans?.mode ?? "none", owned },
      decorations: { mode: request.decorations?.mode ?? "all", owned: { ...(request.decorations?.owned ?? {}) } },
      filters: {
        minRarity: filters.minRarity ?? 1,
        maxRarity: filters.maxRarity ?? 8,
        include: { ...(filters.include ?? {}) },
        exclude: [...(filters.exclude ?? [])],
      },
      options: { gogmaCountsAsPiece: Boolean(request.options?.gogmaCountsAsPiece) },
    },
    issues,
  };
}
