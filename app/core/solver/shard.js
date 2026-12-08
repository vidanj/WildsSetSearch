// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * shard.js: split the search into branches for several workers.
 *
 * Pure. A branch fixes the talisman class and the first part's class
 * (search.js runs a branch as a subtree). Splitting on the talisman alone
 * would leave one worker doing everything when the user has one talisman,
 * so branches are talisman × first-part classes, and × the second part's
 * classes too when that gives fewer than 8 branches per worker. Worker j
 * takes branches j, j + W, j + 2W, ...: neighbouring branches (often similar
 * cost) go to different workers. Each full armor set adds one branch per
 * talisman (search.js checks it as one combination), after the others.
 *
 * The branches of one Problem partition the search exactly: their union is
 * the whole search, and no two overlap (tests/shards.test.js).
 *
 * Entry points:
 *   makeBranches(problem, workers) -> Branch[]
 *   assignBranches(branches, workers) -> Branch[][]
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("solver/shard.js").
 */

/** @typedef {import('./prepare.js').Problem} Problem */
/** @typedef {import('./search.js').Branch} Branch */

const BRANCHES_PER_WORKER = 8;

/**
 * @param {Problem} problem
 * @param {number} workers
 * @returns {Branch[]}
 */
export function makeBranches(problem, workers) {
  /** @type {Branch[]} */
  let branches = problem.talismans.map((_, talisman) => ({ talisman, prefix: [] }));
  for (let pos = 0; pos < Math.min(2, problem.parts.length); pos += 1) {
    if (pos === 1 && branches.length >= BRANCHES_PER_WORKER * workers) break;
    const classes = problem.parts[pos].classes;
    branches = branches.flatMap((b) => classes.map((_, c) => ({ talisman: b.talisman, prefix: [...b.prefix, c] })));
  }
  const whole = problem.talismans.flatMap((_, talisman) => problem.fullSets.map((_, fullSet) => ({ talisman, prefix: [], fullSet })));
  return [...branches, ...whole];
}

/**
 * @param {Branch[]} branches
 * @param {number} workers
 * @returns {Branch[][]}
 */
export function assignBranches(branches, workers) {
  /** @type {Branch[][]} */
  const out = Array.from({ length: workers }, () => []);
  branches.forEach((branch, i) => out[i % workers].push(branch));
  return out;
}
