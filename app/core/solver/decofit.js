// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * decofit.js: exact decoration fitting for the solver.
 *
 * Pure. Answers: "with these empty slots and this inventory, which
 * decorations cover the points still missing, if any can?" Then puts them
 * into actual slots.
 *
 * Why not "largest decoration first": it is provably wrong. Counterexample:
 * need A+2 and B+1, slots [2, 1, 1], decorations A+1 (size 1), A+2 (size 2)
 * and B+1 (size 2). Largest-first puts A+2 in the size-2 slot and B+1 has
 * nowhere to go. The answer is B+1 in the size-2 slot and A+1 twice. Limited
 * inventory and two-skill weapon decorations break greedy filling too.
 *
 * Method (exact):
 *   - Feasibility of a multiset of decorations is Hall's condition for
 *     nested sizes. A slot of size s holds any decoration of size <= s, so
 *     the decorations fit iff, for every k, (decorations of size >= k) <=
 *     (slots of size >= k). Order does not matter, so the search only
 *     chooses counts.
 *   - Depth-first over the useful decorations, trying each one's count from
 *     the most useful down to 0, with a capacity bound and a memo of failed
 *     states (deco index, missing points, slots used per size class).
 *   - Results are cached per (missing points, slot counts): the solver asks
 *     the same question many times. The cache is cleared past a size limit.
 *   - Decorations are tried smallest first, so small needs use small
 *     decorations and large slots stay free when possible. Spare slots are
 *     therefore good, but not guaranteed to be the best possible.
 *
 * Placement (placeDecos): largest decoration first, each into the smallest
 * free slot that fits. With Hall's condition met this always succeeds.
 *
 * Entry points:
 *   createFitter(decos, {maxSlotSize, cacheLimit}) -> {fit(missing, slotSizes), cacheSize()}
 *   placeDecos(plan, decos, slots) -> {source: [decoration id | null, ...]} | null
 *
 * Design: DOCS/PLAN.md §3.5 (corrected), DOCS/IMPLEMENTATION.md M2
 * ("Exact decoration fitting").
 */

/**
 * A decoration as the fitter sees it. `points[s]` is what it gives to the
 * s-th requested skill (the caller decides the skill order).
 * @typedef {object} FitDeco
 * @property {string} id
 * @property {number} size
 * @property {number[]} points
 * @property {number} owned  Infinity when the inventory is unlimited
 */

/**
 * A fit result: how many of each decoration (index into the fitter's decos).
 * @typedef {{deco: number, count: number}[]} FitPlan
 */

/**
 * @typedef {object} Slot
 * @property {string} source  e.g. "head", "weapon", "talismanArmor"
 * @property {number} index   position among that source's slots
 * @property {number} size
 */

const DEFAULT_CACHE_LIMIT = 200_000;

/**
 * @param {FitDeco[]} decos  candidate decorations of one kind (armor or weapon)
 * @param {{maxSlotSize?: number, cacheLimit?: number}} [options]
 */
export function createFitter(decos, options = {}) {
  const maxSize = options.maxSlotSize ?? 3;
  const cacheLimit = options.cacheLimit ?? DEFAULT_CACHE_LIMIT;
  const skillCount = decos.length > 0 ? decos[0].points.length : 0;
  for (const deco of decos) {
    if (deco.points.length !== skillCount) throw new Error(`decofit: ${deco.id} has ${deco.points.length} points, expected ${skillCount}`);
    if (!(Number.isInteger(deco.size) && deco.size >= 1 && deco.size <= maxSize)) throw new Error(`decofit: ${deco.id} has size ${deco.size}`);
  }

  // Search order: smallest first, then more total points, then id (deterministic).
  const order = decos
    .map((deco, index) => ({ deco, index, total: deco.points.reduce((a, b) => a + b, 0) }))
    .filter(({ deco, total }) => total > 0 && deco.owned > 0)
    .sort((a, b) => a.deco.size - b.deco.size || b.total - a.total || (a.deco.id < b.deco.id ? -1 : a.deco.id > b.deco.id ? 1 : 0))
    .map(({ index }) => index);

  /** @type {Map<string, FitPlan | null>} */
  const cache = new Map();

  /**
   * @param {number[]} missing  points still needed per requested skill (<= 0 means met)
   * @param {number[]} slotSizes  sizes of the empty slots, any order
   * @returns {FitPlan | null}
   */
  function fit(missing, slotSizes) {
    if (missing.length !== skillCount && decos.length > 0) throw new Error("decofit: missing has the wrong length");
    // atLeast[k] = number of slots of size >= k (k = 1..maxSize).
    const atLeast = new Array(maxSize + 2).fill(0);
    for (const size of slotSizes) {
      for (let k = 1; k <= Math.min(size, maxSize); k += 1) atLeast[k] += 1;
    }
    const need = missing.map((m) => (m > 0 ? m : 0));
    const key = `${need.join(",")}|${atLeast.slice(1, maxSize + 1).join(",")}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;

    const result = search(need, atLeast);
    if (cache.size >= cacheLimit) cache.clear();
    cache.set(key, result);
    return result;
  }

  /**
   * @param {number[]} need
   * @param {number[]} atLeast
   * @returns {FitPlan | null}
   */
  function search(need, atLeast) {
    if (need.every((n) => n === 0)) return [];
    const useful = order.filter((i) => decos[i].points.some((p, s) => p > 0 && need[s] > 0) && atLeast[decos[i].size] > 0);
    /** used[k] = decorations chosen so far with size >= k */
    const used = new Array(maxSize + 2).fill(0);
    const counts = new Array(useful.length).fill(0);
    /** @type {Set<string>} */
    const failed = new Set();

    /** Room left for one more decoration of `size`: min over k <= size of (atLeast[k] - used[k]). */
    const room = (/** @type {number} */ size) => {
      let r = Infinity;
      for (let k = 1; k <= size; k += 1) r = Math.min(r, atLeast[k] - used[k]);
      return r;
    };

    /** @param {number} pos @returns {boolean} */
    function dfs(pos) {
      if (need.every((n) => n <= 0)) return true;
      if (pos === useful.length) return false;
      const memo = `${pos}|${need.join(",")}|${used.join(",")}`;
      if (failed.has(memo)) return false;

      // Capacity bound: can the remaining decorations still cover each need?
      for (let s = 0; s < skillCount; s += 1) {
        if (need[s] <= 0) continue;
        let reachable = 0;
        for (let j = pos; j < useful.length && reachable < need[s]; j += 1) {
          const deco = decos[useful[j]];
          if (deco.points[s] > 0) reachable += deco.points[s] * Math.min(deco.owned, Math.max(0, room(deco.size)));
        }
        if (reachable < need[s]) {
          failed.add(memo);
          return false;
        }
      }

      const deco = decos[useful[pos]];
      let mostUseful = 0;
      deco.points.forEach((p, s) => {
        if (p > 0 && need[s] > 0) mostUseful = Math.max(mostUseful, Math.ceil(need[s] / p));
      });
      const maxCount = Math.min(deco.owned, room(deco.size), mostUseful);
      for (let count = maxCount; count >= 0; count -= 1) {
        for (let s = 0; s < skillCount; s += 1) need[s] -= count * deco.points[s];
        for (let k = 1; k <= deco.size; k += 1) used[k] += count;
        counts[pos] = count;
        const ok = dfs(pos + 1);
        for (let s = 0; s < skillCount; s += 1) need[s] += count * deco.points[s];
        for (let k = 1; k <= deco.size; k += 1) used[k] -= count;
        if (ok) return true;
      }
      counts[pos] = 0;
      failed.add(memo);
      return false;
    }

    if (!dfs(0)) return null;
    return useful.map((deco, pos) => ({ deco, count: counts[pos] })).filter((entry) => entry.count > 0);
  }

  return {
    fit,
    /** Number of cached answers (for tests and diagnostics). */
    cacheSize: () => cache.size,
  };
}

/**
 * Puts a plan's decorations into slots: largest decoration first, each into
 * the smallest free slot that fits.
 *
 * @param {FitPlan} plan
 * @param {FitDeco[]} decos  the same list the fitter was created with
 * @param {Slot[]} slots
 * @returns {Record<string, (string | null)[]> | null}  per source, one entry per slot (null = empty); null if it does not fit
 */
export function placeDecos(plan, decos, slots) {
  /** @type {Record<string, (string | null)[]>} */
  const placed = {};
  for (const slot of slots) {
    placed[slot.source] ??= [];
    placed[slot.source][slot.index] = null;
  }
  const items = plan
    .flatMap(({ deco, count }) => Array(count).fill(decos[deco]))
    .sort((a, b) => b.size - a.size || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const free = [...slots].sort((a, b) => a.size - b.size || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) || a.index - b.index);
  for (const item of items) {
    const at = free.findIndex((slot) => slot.size >= item.size);
    if (at < 0) return null;
    const [slot] = free.splice(at, 1);
    placed[slot.source][slot.index] = item.id;
  }
  return placed;
}
