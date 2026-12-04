// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * bounds.js: prune search branches that cannot lead to an answer.
 *
 * Pure. Every check is admissible: it only rejects a branch when no choice
 * of the remaining parts and no decoration placement can satisfy the
 * request, so turning the bounds off never changes the results (only the
 * speed). The parity tests check exactly that.
 *
 * Inputs: the points, +1s and slots chosen so far (state), and the Problem's
 * suffix tables, which say the most the parts from `pos` on can still add
 * (each part's best class, taken separately: an over-estimate, which is what
 * keeps the bounds admissible). With d_s = need_s - have_s - suffixPts_s, the
 * armor-skill deficit that decorations would have to cover, and
 * S'_k = slots of size >= k chosen so far + the most the remaining parts add:
 *
 *   set/group  current +1s + the most still reachable < pieces needed, or the
 *              sum of all set/group deficits > the most +1s still reachable
 *              (catches "two 4-piece sets on 5 parts")
 *   per skill  no decoration gives the skill; or ceil(d_s / best points per
 *              decoration) > S'_{smallest size giving it}; or the owned
 *              decorations hold fewer than d_s points in total
 *   shared     per size class k: the deficits of skills whose decorations all
 *              need size >= k, divided by the most such points one decoration
 *              of size >= k gives, need more than S'_k slots. At k = 1 this is
 *              the total slot capacity check; it stays correct with two-skill
 *              decorations because P_k counts every such skill a decoration gives
 *
 * Entry point: withinBounds(problem, state, pos) -> boolean
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Bounds").
 */

/** @typedef {import('./prepare.js').Problem} Problem */

/**
 * @typedef {object} SearchState
 * @property {number[]} pts  armor-skill points so far, per Problem.armorSkills
 * @property {number[]} plus  set/group +1s so far, per Problem.setSkills
 * @property {number[]} slotsGE  index k: armor slots of size >= k so far
 */

/**
 * @param {Problem} problem
 * @param {SearchState} state
 * @param {number} pos  the first search position not yet chosen
 * @returns {boolean} false when the branch cannot lead to an answer
 */
export function withinBounds(problem, state, pos) {
  const { suffix, setSkills, armorSkills, decoBoundP, maxSlotSize } = problem;

  let plusDeficit = 0;
  for (let g = 0; g < setSkills.length; g += 1) {
    const need = setSkills[g].need;
    if (state.plus[g] + suffix.plus[pos][g] < need) return false;
    if (need > state.plus[g]) plusDeficit += need - state.plus[g];
  }
  if (plusDeficit > suffix.plusTotal[pos]) return false;

  /** slots of size >= k reachable by the end */
  const reachable = (/** @type {number} */ k) => state.slotsGE[k] + suffix.slotsGE[pos][k];

  const deficits = new Array(armorSkills.length).fill(0);
  for (let s = 0; s < armorSkills.length; s += 1) {
    const skill = armorSkills[s];
    const d = skill.need - state.pts[s] - suffix.pts[pos][s];
    if (d <= 0) continue;
    deficits[s] = d;
    if (skill.bestPts === 0) return false;
    if (Math.ceil(d / skill.bestPts) > reachable(skill.minSize)) return false;
    if (skill.ownedPoints < d) return false;
  }

  for (let k = 1; k <= maxSlotSize; k += 1) {
    let total = 0;
    for (let s = 0; s < armorSkills.length; s += 1) if (deficits[s] > 0 && armorSkills[s].minSize >= k) total += deficits[s];
    if (total === 0) continue;
    if (decoBoundP[k] === 0 || Math.ceil(total / decoBoundP[k]) > reachable(k)) return false;
  }
  return true;
}
