// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * prepare.js: turn a SearchRequest into a small, serializable Problem.
 *
 * Pure and deterministic (stable sorts, ties broken by id, no randomness),
 * so every worker searching a shard of the same Problem agrees with a
 * single-thread run. The Problem holds only plain arrays and numbers: it is
 * posted to Web Workers as-is, and the workers never need the full dataset.
 *
 * Steps, in this order (the order is part of the contract):
 *   1. normalize the request (request.js); errors stop here;
 *   2. split the requested skills by kind: armor skills (need = level),
 *      weapon skills (need = level), set/group skills (need = pieces for
 *      the requested level, from the skill's thresholds);
 *   3. decorations the inventory allows, as FitDecos over the requested
 *      armor skills and over the requested weapon skills;
 *   4. talisman candidates by mode; keep only those that pass W(t), the
 *      weapon side (weapon-side.js);
 *   5. armor pools per part: rarity range, then exclude, then include.
 *      Pieces of a full armor set (series fullSet: the game equips it only
 *      whole) leave the pools: they never join, dominate or get dominated
 *      by single pieces;
 *   6. classes (dominance.js) for talismans (armor side only: the weapon
 *      side is already settled by W) and for each part, dropping strictly
 *      dominated candidates when flags.dominance is on;
 *   7. search order: parts with the fewest classes first;
 *   8. bound tables for bounds.js: per remaining-part suffix, the most
 *      points, +1s and slots the remaining parts can still add (single
 *      pieces only);
 *   9. full armor sets: each one whose pieces all passed the filters
 *      becomes one whole-armor candidate (one class per search position),
 *      searched as its own branch (search.js) and never pruned.
 *
 * Entry point: prepare(data, request, flags) -> {problem: Problem | null, issues}
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("solver/prepare.js", "Bounds").
 */

import { createFitter } from "./decofit.js";
import { toClasses } from "./dominance.js";
import { normalizeRequest } from "./request.js";
import { weaponSide } from "./weapon-side.js";

/** @typedef {import('../types.js').GameData} GameData */
/** @typedef {import('../types.js').SearchRequest} SearchRequest */
/** @typedef {import('../types.js').Issue} Issue */
/** @typedef {import('../types.js').Part} Part */
/** @typedef {import('./decofit.js').FitDeco} FitDeco */

/**
 * One talisman candidate (a member of a talisman class).
 * @typedef {object} TalismanMember
 * @property {string} key  "charm:<id>", "mine:<id>" or "-"
 * @property {import('../types.js').TalismanInput | null} input
 * @property {[string, number][]} skills
 * @property {number[]} armorSlots
 * @property {number[]} weaponSlots
 */

/**
 * A class of interchangeable candidates, as the search sees it.
 * @typedef {object} CandidateClass
 * @property {number[]} pts  armor-skill points, capped at the requested level, per Problem.armorSkills
 * @property {number[]} plus  set/group +1s per Problem.setSkills
 * @property {number[]} slots  armor slot sizes, largest first
 * @property {number[]} def  [base, max] ([] for talismans)
 */

/**
 * @typedef {CandidateClass & {members: string[]}} PieceClass  members are piece ids
 * @typedef {CandidateClass & {members: TalismanMember[]}} TalismanClass
 */

/**
 * @typedef {object} Problem
 * @property {{dominance: boolean, bounds: boolean}} flags
 * @property {{id: string, need: number, bestPts: number, minSize: number, ownedPoints: number}[]} armorSkills
 * @property {{id: string, need: number}[]} weaponSkills
 * @property {{id: string, need: number}[]} setSkills  need = pieces
 * @property {FitDeco[]} armorDecos  points per armorSkills
 * @property {FitDeco[]} weaponDecos  points per weaponSkills
 * @property {number} maxSlotSize
 * @property {number[]} basePlus  the weapon's Gogma +1s (only when the option is on)
 * @property {TalismanClass[]} talismans
 * @property {{part: Part, classes: PieceClass[]}[]} parts  in search order
 * @property {{series: string, classes: PieceClass[]}[]} fullSets  whole-armor candidates; classes per search position, one piece each
 * @property {Part[]} dataParts  the data's part order (for result keys)
 * @property {{pts: number[][], plus: number[][], plusTotal: number[], slotsGE: number[][]}} suffix  index = search position
 * @property {number[]} decoBoundP  index k: most points one decoration of size >= k gives to skills that need size >= k
 * @property {{talismansBefore: number, talismansAfterWeapon: number, pieces: number, pieceClasses: number}} stats
 */

/**
 * @param {GameData} data
 * @param {Partial<SearchRequest>} rawRequest
 * @param {{dominance?: boolean, bounds?: boolean}} [flagsIn]
 * @returns {{problem: Problem | null, request: SearchRequest, issues: Issue[]}}
 */
export function prepare(data, rawRequest, flagsIn = {}) {
  const flags = { dominance: flagsIn.dominance ?? true, bounds: flagsIn.bounds ?? true };
  const { request, issues } = normalizeRequest(rawRequest, data);
  if (issues.some((i) => i.level === "error")) return { problem: null, request, issues };

  // 2. Requested skills by kind.
  /** @type {{id: string, need: number}[]} */
  const armorWanted = [];
  /** @type {{id: string, need: number}[]} */
  const weaponSkills = [];
  /** @type {{id: string, need: number}[]} */
  const setSkills = [];
  for (const id of Object.keys(request.skills).sort()) {
    const skill = /** @type {import('../types.js').Skill} */ (data.byId.skills.get(id));
    const level = request.skills[id];
    if (skill.kind === "armor") armorWanted.push({ id, need: level });
    else if (skill.kind === "weapon") weaponSkills.push({ id, need: level });
    else setSkills.push({ id, need: skill.thresholds[level - 1] });
  }

  // 3. Decorations the inventory allows.
  const decoMode = request.decorations.mode;
  const owned = (/** @type {string} */ id) =>
    decoMode === "all" ? Infinity : decoMode === "none" ? 0 : Math.max(0, request.decorations.owned[id] ?? 0);
  /** @param {'armor' | 'weapon'} kind @param {{id: string}[]} wanted @returns {FitDeco[]} */
  const fitDecos = (kind, wanted) =>
    data.decorationsByKind[kind]
      .map((d) => ({
        id: d.id,
        size: d.size,
        owned: owned(d.id),
        points: wanted.map(({ id }) => d.skills.find(([s]) => s === id)?.[1] ?? 0),
      }))
      .filter((d) => d.owned > 0 && d.points.some((p) => p > 0));
  const armorDecos = fitDecos("armor", armorWanted);
  const weaponDecos = fitDecos("weapon", weaponSkills);

  const armorSkills = armorWanted.map(({ id, need }, s) => {
    const givers = armorDecos.filter((d) => d.points[s] > 0);
    return {
      id,
      need,
      bestPts: Math.max(0, ...givers.map((d) => d.points[s])),
      minSize: givers.length ? Math.min(...givers.map((d) => d.size)) : Infinity,
      ownedPoints: givers.reduce((sum, d) => sum + d.owned * d.points[s], 0),
    };
  });

  /** @param {[string, number][]} skills @returns {number[]} */
  const cappedPts = (skills) =>
    armorWanted.map(({ id, need }) => Math.min(need, skills.reduce((sum, [s, level]) => sum + (s === id ? level : 0), 0)));
  /** @param {[string, number][]} skills @returns {number[]} */
  const plusOf = (skills) =>
    setSkills.map(({ id, need }) => Math.min(need, skills.reduce((sum, [s, level]) => sum + (s === id ? level : 0), 0)));

  // Gogma Artian set/group +1s (unverified mechanic, off unless the option is on).
  const gogma = /** @type {[string, number][]} */ (
    request.options.gogmaCountsAsPiece
      ? [request.weapon.setSkill, request.weapon.groupSkill].filter(Boolean).map((id) => [id, 1])
      : []
  );
  const basePlus = plusOf(gogma);

  // 4. Talisman candidates, then the weapon side.
  /** @type {TalismanMember[]} */
  let candidates = [];
  const mode = request.talismans.mode;
  if (mode === "craftable" || mode === "both") {
    for (const c of data.charms) {
      candidates.push({ key: `charm:${c.id}`, input: { charm: c.id }, skills: c.skills, armorSlots: c.armorSlots, weaponSlots: c.weaponSlots });
    }
  }
  if (mode === "mine" || mode === "both") {
    for (const t of request.talismans.owned) {
      candidates.push({
        key: `mine:${t.id}`,
        input: { user: { skills: t.skills, armorSlots: t.armorSlots, weaponSlots: t.weaponSlots } },
        skills: t.skills,
        armorSlots: t.armorSlots,
        weaponSlots: t.weaponSlots,
      });
    }
  }
  if (candidates.length === 0) candidates = [{ key: "-", input: null, skills: [], armorSlots: [], weaponSlots: [] }];
  const talismansBefore = candidates.length;
  const weaponFitter = createFitter(weaponDecos, { maxSlotSize: data.limits.maxSlotSize });
  const passing = candidates.filter(
    (t) => weaponSide(request.weapon.skills, t.skills, request.weapon.slots, t.weaponSlots, weaponSkills, weaponFitter).plan !== null,
  );

  // 6a. Talisman classes: armor side only.
  const armorKind = (/** @type {[string, number][]} */ skills) =>
    skills.filter(([id]) => data.byId.skills.get(id)?.kind === "armor");
  const talismans = toClasses(
    passing,
    (t) => ({ pts: cappedPts(armorKind(t.skills)), plus: setSkills.map(() => 0), slots: t.armorSlots, def: [] }),
    flags,
  ).map(({ key, members }) => ({ ...key, members }));

  // 5 + 6b. Armor pools and classes per part; full armor set pieces aside.
  const { filters } = request;
  const pieceKey = (/** @type {import('../types.js').ArmorPiece} */ p) => ({
    pts: cappedPts(p.skills),
    plus: plusOf(p.skills),
    slots: p.slots,
    def: [p.defense.base, p.defense.max],
  });
  /** @type {Map<string, Map<Part, import('../types.js').ArmorPiece>>} full armor set id -> its pieces that passed the filters */
  const fullSetPieces = new Map();
  let pieces = 0;
  const partsByData = data.limits.parts.map((part) => {
    const include = filters.include[part];
    const pool = data.armorByPart[part].filter(
      (p) =>
        p.rarity >= filters.minRarity &&
        p.rarity <= filters.maxRarity &&
        !filters.exclude.includes(p.id) &&
        (!include || include.includes(p.id)),
    );
    pieces += pool.length;
    const single = [];
    for (const p of pool) {
      if (!data.byId.series.get(p.series)?.fullSet) single.push(p);
      else if (fullSetPieces.has(p.series)) fullSetPieces.get(p.series)?.set(part, p);
      else fullSetPieces.set(p.series, new Map([[part, p]]));
    }
    const classes = toClasses(single, pieceKey, flags).map(({ key, members }) => ({ ...key, members: members.map((p) => p.id) }));
    return { part, classes };
  });

  // 7. Fewest classes first (stable: ties keep the data's part order).
  const parts = [...partsByData].sort((a, b) => a.classes.length - b.classes.length);

  // 8. Bound tables.
  const K = data.limits.maxSlotSize;
  const slotsAtLeast = (/** @type {number[]} */ slots, /** @type {number} */ k) => slots.filter((s) => s >= k).length;
  const P = parts.length;
  const suffix = {
    pts: Array.from({ length: P + 1 }, () => armorSkills.map(() => 0)),
    plus: Array.from({ length: P + 1 }, () => setSkills.map(() => 0)),
    plusTotal: new Array(P + 1).fill(0),
    slotsGE: Array.from({ length: P + 1 }, () => new Array(K + 1).fill(0)),
  };
  for (let pos = P - 1; pos >= 0; pos -= 1) {
    const classes = parts[pos].classes;
    const best = (/** @type {(c: PieceClass) => number} */ f) => Math.max(0, ...classes.map(f));
    suffix.pts[pos] = armorSkills.map((_, s) => suffix.pts[pos + 1][s] + best((c) => c.pts[s]));
    suffix.plus[pos] = setSkills.map((_, g) => suffix.plus[pos + 1][g] + best((c) => c.plus[g]));
    suffix.plusTotal[pos] = suffix.plusTotal[pos + 1] + best((c) => c.plus.reduce((a, b) => a + b, 0));
    suffix.slotsGE[pos] = suffix.slotsGE[pos + 1].map((value, k) => (k === 0 ? 0 : value + best((c) => slotsAtLeast(c.slots, k))));
  }
  // 9. Full armor sets with every piece still allowed (sorted by id).
  const fullSets = [...fullSetPieces.entries()]
    .filter(([, byPart]) => parts.every(({ part }) => byPart.has(part)))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([series, byPart]) => ({
      series,
      classes: parts.map(({ part }) => {
        const p = /** @type {import('../types.js').ArmorPiece} */ (byPart.get(part));
        return { ...pieceKey(p), members: [p.id] };
      }),
    }));

  const decoBoundP = new Array(K + 1).fill(0);
  for (let k = 1; k <= K; k += 1) {
    for (const d of armorDecos) {
      if (d.size < k) continue;
      const total = d.points.reduce((sum, p, s) => sum + (armorSkills[s].minSize >= k ? p : 0), 0);
      decoBoundP[k] = Math.max(decoBoundP[k], total);
    }
  }

  /** @type {Problem} */
  const problem = {
    flags,
    armorSkills,
    weaponSkills,
    setSkills,
    armorDecos,
    weaponDecos,
    maxSlotSize: K,
    basePlus,
    talismans,
    parts,
    fullSets,
    dataParts: [...data.limits.parts],
    suffix,
    decoBoundP,
    stats: {
      talismansBefore,
      talismansAfterWeapon: passing.length,
      pieces,
      pieceClasses: parts.reduce((sum, p) => sum + p.classes.length, 0) + fullSets.length * parts.length,
    },
  };
  return { problem, request, issues };
}
