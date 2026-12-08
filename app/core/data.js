// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * data.js: turn the parsed data documents into indexed, frozen GameData.
 *
 * Pure: takes already-parsed JSON (the caller fetches it; in the browser
 * that is ui/, in tests node:fs) and returns plain data. It validates first
 * (validate-data.js) and builds nothing from invalid data: on any error it
 * returns data = null and the issues.
 *
 * What it builds:
 *   - one record per entity with an `index` (its array position), so the
 *     solver can use dense integer ids;
 *   - byId maps for lookups by the pipeline's slug ids, which is what
 *     results and saved user data use, so they survive data updates;
 *   - armor grouped by part and decorations grouped by kind;
 *   - deep-frozen records, so no caller can change shared game data.
 *
 * Entry point: loadData(core, namesByLocale) -> {data: GameData | null, issues}
 *
 * Design: DOCS/PLAN.md §2 (Core model), DOCS/IMPLEMENTATION.md M2a.
 */

import { validateData } from "./validate-data.js";

/** @typedef {import('./types.js').CoreDoc} CoreDoc */
/** @typedef {import('./types.js').NamesDoc} NamesDoc */
/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {import('./types.js').Issue} Issue */
/** @typedef {import('./types.js').Part} Part */

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** @param {[string, number][]} refs */
const copyRefs = (refs) => refs.map(([id, level]) => /** @type {[string, number]} */ ([id, level]));

/**
 * Validates and indexes the data documents.
 *
 * @param {CoreDoc} core
 * @param {Record<string, NamesDoc>} namesByLocale
 * @returns {{data: GameData | null, issues: Issue[]}}
 */
export function loadData(core, namesByLocale) {
  const issues = validateData(core, namesByLocale);
  if (issues.some((issue) => issue.level === "error")) return { data: null, issues };

  const skills = core.skills.map((s, index) => ({
    id: s.id,
    index,
    kind: s.kind,
    max: s.max,
    thresholds: s.thresholds ? [...s.thresholds] : [],
  }));
  const armor = core.armor.map((a, index) => ({
    id: a.id,
    index,
    series: a.series,
    part: a.part,
    rarity: a.rarity,
    defense: { base: a.def[0], max: a.def[1] },
    res: [...a.res],
    slots: [...a.slots],
    skills: copyRefs(a.skills),
  }));
  const decorations = core.decorations.map((d, index) => ({
    id: d.id,
    index,
    kind: d.kind,
    size: d.size,
    rarity: d.rarity,
    skills: copyRefs(d.skills),
  }));
  const charms = core.charms.map((c, index) => ({
    id: c.id,
    index,
    rank: c.rank,
    rarity: c.rarity,
    skills: copyRefs(c.skills),
    armorSlots: [...c.armorSlots],
    weaponSlots: [...c.weaponSlots],
  }));
  const weapons = core.weapons.map((w, index) => ({
    id: w.id,
    index,
    type: w.type,
    rarity: w.rarity,
    series: w.series,
    slots: [...w.slots],
    skills: copyRefs(w.skills),
  }));
  const series = core.series.map((s) => ({ id: s.id, rarity: s.rarity, fullSet: s.fullSet === true }));

  /** @type {Record<Part, import('./types.js').ArmorPiece[]>} */
  const armorByPart = { head: [], chest: [], arms: [], waist: [], legs: [] };
  for (const piece of armor) armorByPart[piece.part].push(piece);

  /** @template {{id: string}} T @param {T[]} list @returns {Map<string, T>} */
  const byIdOf = (list) => new Map(list.map((r) => [r.id, r]));

  /** @type {GameData} */
  const data = {
    gameVersion: core.gameVersion,
    limits: structuredClone(core.limits),
    skills,
    armor,
    decorations,
    charms,
    weapons,
    series,
    byId: {
      skills: byIdOf(skills),
      armor: byIdOf(armor),
      decorations: byIdOf(decorations),
      charms: byIdOf(charms),
      weapons: byIdOf(weapons),
      series: byIdOf(series),
    },
    armorByPart,
    decorationsByKind: {
      armor: decorations.filter((d) => d.kind === "armor"),
      weapon: decorations.filter((d) => d.kind === "weapon"),
    },
    names: structuredClone(namesByLocale),
  };
  // Maps cannot be frozen in place; freeze everything they hold instead.
  deepFreeze(data);
  return { data, issues };
}
