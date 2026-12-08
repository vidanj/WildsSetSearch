// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search.js: the depth-first search over talisman and armor classes.
 *
 * Pure (no timers: the caller enforces time limits by terminating the
 * worker; here a node budget, maxNodes, bounds the work). It walks one
 * talisman class, then one class per part in the Problem's search order
 * (fewest classes first), keeping running totals of points, +1s and slots.
 * After each choice the bounds (bounds.js) may cut the branch when
 * flags.bounds is on. At a complete set it checks the set/group pieces
 * exactly, then asks decofit whether armor decorations can cover the
 * missing armor points; if so, it reports a class-level result.
 *
 * Results are classes, not pieces: expand.js turns each one into concrete
 * builds. A branch (shard.js) fixes the talisman class and optionally the
 * first one or two part choices, so the work can be split across workers.
 *
 * A full armor set (Problem.fullSets: the game equips it only whole) is
 * never mixed with single pieces. Its branch names it (`fullSet`): the
 * talisman plus every piece of the set, one combination, checked at the
 * leaf exactly like any complete set (no bounds: there is nothing to cut).
 *
 * Entry point:
 *   search(problem, {branches, onResult, maxNodes})
 *     -> {nodes, exhausted, stopped}
 *   onResult({talisman, classes, plan, fullSet?}) may return false to stop
 *   the search (classes: one class index per search position, or [] with
 *   fullSet, the Problem.fullSets index; plan: the armor decoration FitPlan).
 *
 * Design: DOCS/PLAN.md §3.4-3.5, DOCS/IMPLEMENTATION.md M2 ("solver/search.js").
 */

import { withinBounds } from "./bounds.js";
import { createFitter } from "./decofit.js";

/** @typedef {import('./prepare.js').Problem} Problem */
/** @typedef {import('./prepare.js').CandidateClass} CandidateClass */

/**
 * @typedef {object} Branch
 * @property {number} talisman  talisman class index
 * @property {number[]} prefix  class indexes for the first search positions
 * @property {number} [fullSet]  a Problem.fullSets index: this whole set (prefix is then [])
 */

/**
 * @typedef {object} ClassResult
 * @property {number} talisman
 * @property {number[]} classes  per search position ([] for a full armor set)
 * @property {import('./decofit.js').FitPlan} plan  armor decorations
 * @property {number} [fullSet]  a Problem.fullSets index, when the armor is that whole set
 */

/**
 * The whole search: per talisman class, a branch with no prefix (single
 * pieces), then one branch per full armor set.
 * @param {Problem} problem
 * @returns {Branch[]}
 */
export function allBranches(problem) {
  return problem.talismans.flatMap((_, talisman) => [
    { talisman, prefix: [] },
    ...problem.fullSets.map((_, fullSet) => ({ talisman, prefix: [], fullSet })),
  ]);
}

/**
 * @param {Problem} problem
 * @param {{branches?: Branch[], onResult: (result: ClassResult) => boolean | void, maxNodes?: number}} options
 * @returns {{nodes: number, exhausted: boolean, stopped: boolean}}
 */
export function search(problem, options) {
  const branches = options.branches ?? allBranches(problem);
  const maxNodes = options.maxNodes ?? Infinity;
  const { parts, armorSkills, setSkills, maxSlotSize: K, flags } = problem;
  const fitter = createFitter(problem.armorDecos, { maxSlotSize: K });

  const state = {
    pts: armorSkills.map(() => 0),
    plus: setSkills.map(() => 0),
    slotsGE: new Array(K + 1).fill(0),
  };
  /** counts[size] = chosen armor slots of exactly that size */
  const counts = new Array(K + 1).fill(0);
  const chosen = new Array(parts.length).fill(-1);
  let nodes = 0;
  let exhausted = false;
  let stopped = false;
  let talisman = 0;

  /** @param {CandidateClass} c @param {number} sign */
  const apply = (c, sign) => {
    for (let s = 0; s < c.pts.length; s += 1) state.pts[s] += sign * c.pts[s];
    for (let g = 0; g < c.plus.length; g += 1) state.plus[g] += sign * c.plus[g];
    for (const size of c.slots) {
      counts[size] += sign;
      for (let k = 1; k <= size; k += 1) state.slotsGE[k] += sign;
    }
  };

  /** @param {number} [fullSet] */
  const leaf = (fullSet) => {
    for (let g = 0; g < setSkills.length; g += 1) if (state.plus[g] < setSkills[g].need) return;
    const missing = armorSkills.map((skill, s) => skill.need - state.pts[s]);
    const slots = [];
    for (let size = 1; size <= K; size += 1) for (let n = 0; n < counts[size]; n += 1) slots.push(size);
    const plan = fitter.fit(missing, slots);
    if (!plan) return;
    const result = fullSet === undefined ? { talisman, classes: [...chosen], plan } : { talisman, classes: [], plan, fullSet };
    if (options.onResult(result) === false) stopped = true;
  };

  /** @param {number} pos */
  const dfs = (pos) => {
    if (stopped) return;
    nodes += 1;
    if (nodes > maxNodes) {
      exhausted = true;
      stopped = true;
      return;
    }
    if (pos === parts.length) {
      leaf();
      return;
    }
    const classes = parts[pos].classes;
    for (let c = 0; c < classes.length && !stopped; c += 1) {
      apply(classes[c], 1);
      chosen[pos] = c;
      if (!flags.bounds || withinBounds(problem, state, pos + 1)) dfs(pos + 1);
      apply(classes[c], -1);
    }
    chosen[pos] = -1;
  };

  for (const branch of branches) {
    if (stopped) break;
    talisman = branch.talisman;
    const t = problem.talismans[talisman];
    state.pts.fill(0);
    state.plus.splice(0, state.plus.length, ...problem.basePlus);
    state.slotsGE.fill(0);
    counts.fill(0);
    chosen.fill(-1);
    apply(t, 1);
    if (branch.fullSet !== undefined) {
      // One combination: the talisman and every piece of this full armor set.
      nodes += 1;
      if (nodes > maxNodes) {
        exhausted = true;
        stopped = true;
        break;
      }
      for (const c of problem.fullSets[branch.fullSet].classes) apply(c, 1);
      leaf(branch.fullSet);
      continue;
    }
    let ok = !flags.bounds || withinBounds(problem, state, 0);
    for (let pos = 0; ok && pos < branch.prefix.length; pos += 1) {
      const c = branch.prefix[pos];
      apply(parts[pos].classes[c], 1);
      chosen[pos] = c;
      ok = !flags.bounds || withinBounds(problem, state, pos + 1);
    }
    if (ok) dfs(branch.prefix.length);
  }
  return { nodes, exhausted, stopped: stopped && !exhausted };
}
