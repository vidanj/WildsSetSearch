// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * skills.js: skill level arithmetic shared by the solver and the UI.
 *
 * Pure. The rules (DOCS/PLAN.md §Context, § Data formats):
 *   - armor and weapon skills: points add up, and the level is capped at the
 *     skill's max. Points above max are wasted (an unverified mechanic,
 *     listed in PLAN.md § Unverified mechanics);
 *   - set and group skills: each "+1" counts one piece, and the level is the
 *     number of thresholds reached (e.g. thresholds [2, 4]: 2 pieces give
 *     level 1, 4 give level 2).
 *
 * evaluate.js does NOT use this module: it computes the same rules on its
 * own, so the independent check of every result does not share code with
 * the solver. tests/skills.test.js checks that the two agree.
 *
 * Entry points:
 *   levelFor(skill, points)           -> level
 *   deficits(levels, request)         -> {skillId: missing levels}
 *   satisfies(levels, request)        -> boolean
 *
 * Design: DOCS/PLAN.md §2 (Core model), §3 (Solver).
 */

/** @typedef {import('./types.js').Skill} Skill */

/**
 * The level a skill reaches with `points` (armor/weapon) or `points` pieces (set/group).
 *
 * @param {Pick<Skill, 'kind' | 'max' | 'thresholds'>} skill
 * @param {number} points
 * @returns {number}
 */
export function levelFor(skill, points) {
  if (points <= 0) return 0;
  if (skill.kind === "set" || skill.kind === "group") {
    let level = 0;
    for (const needed of skill.thresholds) if (points >= needed) level += 1;
    return level;
  }
  return Math.min(points, skill.max);
}

/**
 * How many levels each requested skill still lacks. Skills already met are left out.
 *
 * @param {Record<string, number>} levels  achieved level per skill id
 * @param {Record<string, number>} request  wanted level per skill id
 * @returns {Record<string, number>}
 */
export function deficits(levels, request) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [id, wanted] of Object.entries(request)) {
    const missing = wanted - (levels[id] ?? 0);
    if (missing > 0) out[id] = missing;
  }
  return out;
}

/**
 * @param {Record<string, number>} levels
 * @param {Record<string, number>} request
 * @returns {boolean}
 */
export function satisfies(levels, request) {
  return Object.keys(deficits(levels, request)).length === 0;
}
