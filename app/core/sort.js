// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * sort.js: the orders the Results screen offers.
 *
 * Pure. Each sort key maps a checked result (its Build and Evaluation) to a
 * number where higher means "better first"; ties are broken by the result's
 * key, so the same results always come out in the same order.
 *
 *   defense-max   max defense (the default)
 *   defense       base defense
 *   fire, water, thunder, ice, dragon   that resistance
 *   rarity        lowest total armor rarity first (easier to craft)
 *   spare-slots   most free decoration slots, counted by size
 *   extra-skills  most skill levels beyond what was requested
 *
 * Results only rank what the search returned: with dominance pruning on, a
 * piece that is never better on the requested skills, slots and defense is
 * left out (DOCS/IMPLEMENTATION.md M2), so a resistance or extra-skill sort
 * does not search for new sets.
 *
 * Entry points: SORT_KEYS, sortValue(result, key, data, requested), sortResults(results, key, data, requested)
 *
 * Design: DOCS/PLAN.md §4 (Results sorting), DOCS/IMPLEMENTATION.md M3c.
 */

/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {{key: string, build: import('./types.js').Build, evaluation: import('./types.js').Evaluation}} CheckedResult */

export const SORT_KEYS = Object.freeze([
  "defense-max",
  "defense",
  "fire",
  "water",
  "thunder",
  "ice",
  "dragon",
  "rarity",
  "spare-slots",
  "extra-skills",
]);

/** @typedef {(typeof SORT_KEYS)[number]} SortKey */

const RESISTANCES = ["fire", "water", "thunder", "ice", "dragon"];

/**
 * @param {CheckedResult} result
 * @param {SortKey} key
 * @param {GameData} data
 * @param {Record<string, number>} requested  the request's skills
 * @returns {number} higher = shown first
 */
export function sortValue(result, key, data, requested) {
  const { evaluation, build } = result;
  switch (key) {
    case "defense-max":
      return evaluation.defense.max;
    case "defense":
      return evaluation.defense.base;
    case "rarity": {
      let total = 0;
      for (const id of Object.values(build.armor)) total += (id && data.byId.armor.get(id)?.rarity) || 0;
      return -total;
    }
    case "spare-slots":
      return [...evaluation.spareSlots.armor, ...evaluation.spareSlots.weapon].reduce((sum, size) => sum + size, 0);
    case "extra-skills": {
      let total = 0;
      for (const [id, skill] of Object.entries(evaluation.skills)) if (!(id in requested)) total += skill.level;
      return total;
    }
    default: {
      const index = RESISTANCES.indexOf(key);
      return index >= 0 ? evaluation.res[data.limits.res.indexOf(key)] ?? 0 : 0;
    }
  }
}

/**
 * A sorted copy of the results.
 * @param {readonly CheckedResult[]} results
 * @param {SortKey} key
 * @param {GameData} data
 * @param {Record<string, number>} requested
 * @returns {CheckedResult[]}
 */
export function sortResults(results, key, data, requested) {
  const values = new Map(results.map((r) => [r.key, sortValue(r, key, data, requested)]));
  return [...results].sort((a, b) => {
    const diff = /** @type {number} */ (values.get(b.key)) - /** @type {number} */ (values.get(a.key));
    return diff !== 0 ? diff : a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
}
