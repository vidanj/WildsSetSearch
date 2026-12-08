// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * tiny-data.js: a small, valid, hand-made dataset for the core tests.
 *
 * Test helper (not a test file). Small enough to check every number by
 * hand. The values every golden test relies on are worked out in comments
 * next to the records, so a test's expected numbers can be traced back here.
 *
 *   validCore()          a fresh core.json-shaped object (safe to mutate)
 *   validNames(core)     matching names documents for en and es-419
 *   tinyData()           loadData(validCore(), validNames()) -> GameData
 *   withFullSet(core)    adds the "demon-set" full armor set (DEMON pieces)
 *   fullSetData()        tinyData() plus the demon set
 *
 * Design: DOCS/IMPLEMENTATION.md M2a (tests).
 */

import { loadData } from "../../app/core/data.js";

export function validCore() {
  return {
    schema: 1,
    gameVersion: "1.041",
    limits: {
      parts: ["head", "chest", "arms", "waist", "legs"],
      res: ["fire", "water", "thunder", "ice", "dragon"],
      maxSlotSize: 3,
      talisman: { maxSkills: 3, maxArmorSlots: 3, maxWeaponSlots: 1, verified: false },
    },
    skills: [
      { id: "attack", gameId: 1, kind: "armor", max: 3 },
      { id: "big-set", gameId: 2, kind: "set", max: 2, thresholds: [2, 4] },
      { id: "crew", gameId: 3, kind: "group", max: 1, thresholds: [3] },
      { id: "edge", gameId: 4, kind: "weapon", max: 2 },
      { id: "fire", gameId: 5, kind: "weapon", max: 1 },
      { id: "guard", gameId: 6, kind: "armor", max: 2 },
    ],
    series: [
      { id: "cap-set", gameId: 10, rarity: 3 },
      { id: "crew-set", gameId: 11, rarity: 5 },
    ],
    // Full set (all five): attack 1+2+1 = 4 points -> level 3 (max 3);
    // big-set +1 on cap, coat, belt, boots = 4 pieces -> level 2; crew on cap,
    // cuffs, belt = 3 pieces -> level 1; guard 1. Defense 50 base / 97 max.
    // Resistances [0, 1, 0, 1, 2]. Armor slots [3, 2, 1, 1, 1, 1].
    armor: [
      { id: "cap", series: "cap-set", part: "head", rarity: 3, def: [10, 20], res: [0, 1, -1, 0, 2], slots: [2, 1], skills: [["attack", 1], ["big-set", 1], ["crew", 1]] },
      { id: "coat", series: "cap-set", part: "chest", rarity: 3, def: [12, 22], res: [1, 0, 0, 0, 0], slots: [3], skills: [["attack", 2], ["big-set", 1]] },
      { id: "cuffs", series: "crew-set", part: "arms", rarity: 5, def: [8, 16], res: [0, 0, 0, 1, 0], slots: [1, 1], skills: [["crew", 1], ["guard", 1]] },
      { id: "belt", series: "crew-set", part: "waist", rarity: 5, def: [9, 18], res: [0, 0, 1, 0, 0], slots: [], skills: [["big-set", 1], ["crew", 1]] },
      { id: "boots", series: "cap-set", part: "legs", rarity: 3, def: [11, 21], res: [-1, 0, 0, 0, 0], slots: [1], skills: [["attack", 1], ["big-set", 1]] },
    ],
    decorations: [
      { id: "attack-jewel", gameId: 20, kind: "armor", size: 1, rarity: 4, skills: [["attack", 1]] },
      { id: "guard-jewel", gameId: 21, kind: "armor", size: 2, rarity: 5, skills: [["guard", 1]] },
      { id: "edge-jewel", gameId: 22, kind: "weapon", size: 3, rarity: 6, skills: [["edge", 2]] },
      { id: "edge-fire-jewel", gameId: 23, kind: "weapon", size: 3, rarity: 7, skills: [["edge", 1], ["fire", 1]] },
    ],
    charms: [{ id: "attack-charm", gameId: 30, rank: 1, rarity: 4, skills: [["attack", 1]], armorSlots: [], weaponSlots: [] }],
    weapons: [{ id: "lance:spike", gameIds: [1], type: "lance", rarity: 5, series: "spike-tree", slots: [3], skills: [["edge", 1]] }],
  };
}

/** @param {ReturnType<typeof validCore>} core */
export function validNames(core = validCore()) {
  /** @type {Record<string, any>} */
  const names = {};
  for (const locale of ["en", "es-419"]) {
    const doc = { locale };
    doc.skills = Object.fromEntries(core.skills.map((s) => [s.id, { name: `${s.id} (${locale})`, levels: Array(s.max).fill("x") }]));
    for (const collection of ["series", "armor", "decorations", "charms", "weapons"]) {
      doc[collection] = Object.fromEntries(core[collection].map((r) => [r.id, `${r.id} (${locale})`]));
    }
    doc.weaponSeries = { "spike-tree": `Spike Tree (${locale})` };
    names[locale] = doc;
  }
  return names;
}

export function tinyData() {
  const core = validCore();
  const { data, issues } = loadData(core, validNames(core));
  if (!data) throw new Error(`tiny dataset is invalid: ${JSON.stringify(issues)}`);
  return data;
}

/** The demon set's piece ids, in part order. */
export const DEMON = ["demon-head", "demon-chest", "demon-arms", "demon-waist", "demon-legs"];

/**
 * Adds "demon-set", a full armor set (fullSet: equipped only whole, like
 * Akuma α): one rarity-6 piece per part, each with crew +1 (5 pieces -> crew
 * level 1), slots [3, 2, 1] and defense 30/40; demon-head also gives attack
 * 1 and demon-arms guard 1. Strong on purpose: for crew, guard and attack,
 * each demon piece is at least as good as the tiny set's piece in its part
 * (cap, cuffs and belt carry crew), so a solver that let demon pieces
 * dominate single pieces would lose the tiny set's answers.
 * @param {ReturnType<typeof validCore>} core  changed in place
 */
export function withFullSet(core = validCore()) {
  /** @type {any} */ (core.series).push({ id: "demon-set", gameId: 12, rarity: 6, fullSet: true });
  const extra = { head: [["attack", 1]], chest: [], arms: [["guard", 1]], waist: [], legs: [] };
  core.limits.parts.forEach((part, i) => {
    /** @type {any} */ (core.armor).push({
      id: DEMON[i],
      series: "demon-set",
      part,
      rarity: 6,
      def: [30, 40],
      res: [0, 0, 0, 0, 0],
      slots: [3, 2, 1],
      skills: [...(/** @type {Record<string, [string, number][]>} */ (extra))[part], ["crew", 1]].sort(([a], [b]) => (a < b ? -1 : 1)),
    });
  });
  return core;
}

/** tinyData() plus the demon full armor set (withFullSet). */
export function fullSetData() {
  const core = withFullSet(validCore());
  const { data, issues } = loadData(/** @type {any} */ (core), validNames(core));
  if (!data) throw new Error(`full-set dataset is invalid: ${JSON.stringify(issues)}`);
  return data;
}
