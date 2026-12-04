// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * prng.js: a small seeded pseudo-random generator for property tests.
 *
 * Test helper. mulberry32: 32-bit state, fast, and the same sequence for the
 * same seed on every machine, so a failing case can be replayed from its
 * seed. No third-party property-testing library (CLAUDE.md: zero
 * dependencies).
 *
 *   const rand = mulberry32(seed)
 *   rand()            -> float in [0, 1)
 *   int(rand, n)      -> integer in [0, n)
 *   pick(rand, list)  -> one element
 *
 * Design: DOCS/PLAN.md "Tech stack" (Property tests).
 */

/** @param {number} seed @returns {() => number} */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {() => number} rand @param {number} n */
export const int = (rand, n) => Math.floor(rand() * n);

/** @template T @param {() => number} rand @param {readonly T[]} list @returns {T} */
export const pick = (rand, list) => list[int(rand, list.length)];

/**
 * A shuffled copy (Fisher-Yates), independent of the engine's sort algorithm.
 * @template T @param {() => number} rand @param {readonly T[]} list @returns {T[]}
 */
export function shuffle(rand, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = int(rand, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
