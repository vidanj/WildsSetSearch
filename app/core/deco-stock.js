// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * deco-stock.js: how many copies of a decoration are enough.
 *
 * Pure: a decoration, an owned count and GameData in, plain data out. The
 * game keeps dropping decorations after a player owns every copy they could
 * use; My gear marks those decorations so nobody keeps counting them.
 *
 * One decoration at a time: other decorations of the same skill do not
 * count. For each skill a decoration gives, the copies for max are
 * ceil(skill max / points per copy). The decoration is enough when the
 * owned count reaches the largest of these, because then every skill it
 * gives is maxed by this decoration alone. Points above a skill's max are
 * wasted (DOCS/PLAN.md § Unverified mechanics), so from that count on, more
 * copies can never change a search result.
 *
 * Entry point:
 *   decorationStock(decoration, owned, data) -> DecorationStock
 *
 * Design: DOCS/PLAN.md §4 (My gear, enough-for-max marks), DOCS/IMPLEMENTATION.md M3d-2.
 */

/**
 * One skill of a decoration.
 * @typedef {object} SkillStock
 * @property {string} skill  skill id
 * @property {number} level  points one copy gives
 * @property {number} forMax  copies that reach the skill's max
 * @property {boolean} covered  owned >= forMax
 */

/**
 * @typedef {object} DecorationStock
 * @property {number} forMax  copies that max every skill the decoration gives
 * @property {boolean} enough  owned >= forMax
 * @property {SkillStock[]} skills  in the decoration's own skill order
 */

/**
 * @param {import('./types.js').Decoration} decoration
 * @param {number} owned
 * @param {import('./types.js').GameData} data
 * @returns {DecorationStock}
 */
export function decorationStock(decoration, owned, data) {
  const skills = decoration.skills.map(([skill, level]) => {
    const max = data.byId.skills.get(skill)?.max ?? level;
    const forMax = Math.ceil(max / level);
    return { skill, level, forMax, covered: owned >= forMax };
  });
  const forMax = Math.max(1, ...skills.map((s) => s.forMax));
  return { forMax, enough: owned >= forMax, skills };
}
