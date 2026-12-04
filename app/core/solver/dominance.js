// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * dominance.js: when one candidate is never worse than another, and classes.
 *
 * Pure. A candidate (armor piece or talisman) is summarized by a Key over
 * the requested skills only:
 *   pts    armor-skill points, each capped at the requested level (points
 *          above the request cannot help);
 *   plus   set/group "+1"s per requested set/group skill;
 *   slots  slot sizes, largest first;
 *   def    [base, max] defense (armor only; [] for talismans).
 *
 * x dominates y (x ⪰ y) when every pts, plus and def entry of x is >= y's,
 * and x's slots, sorted largest first and padded with zeros, are >= y's
 * position by position. So [3] does NOT dominate [2, 1]: the second slot
 * compares 0 < 1. Why it is safe to drop y: any decoration placement in y's
 * slots moves to x's slots (each of y's slots maps to a distinct slot of x
 * at least as large), and x gives at least y's capped points and +1s. That
 * holds with two-skill decorations and with limited inventory. Defense is
 * compared so that sorting results by defense stays honest.
 *
 * Candidates with equal keys are interchangeable and form one class; the
 * solver searches classes and expands them back into pieces at the end.
 * With dominance on, candidates that another candidate strictly dominates
 * (⪰ and not equal) are dropped before classes are formed.
 *
 * Entry points:
 *   dominates(a, b) -> boolean
 *   toClasses(items, keyOf, {dominance}) -> [{key, members}]
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Dominance x ⪰ y").
 */

/**
 * @typedef {object} Key
 * @property {number[]} pts
 * @property {number[]} plus
 * @property {number[]} slots
 * @property {number[]} def
 */

/** @param {number[]} a @param {number[]} b */
const allAtLeast = (a, b) => a.every((value, i) => value >= b[i]);

/**
 * @param {Key} a
 * @param {Key} b
 * @returns {boolean} true when a ⪰ b
 */
export function dominates(a, b) {
  if (!allAtLeast(a.pts, b.pts) || !allAtLeast(a.plus, b.plus) || !allAtLeast(a.def, b.def)) return false;
  const n = Math.max(a.slots.length, b.slots.length);
  for (let i = 0; i < n; i += 1) if ((a.slots[i] ?? 0) < (b.slots[i] ?? 0)) return false;
  return true;
}

/** @param {Key} key */
const keyString = (key) => `${key.pts}|${key.plus}|${key.slots}|${key.def}`;

/**
 * Groups items into classes of equal keys, optionally dropping strictly
 * dominated ones first. Class order follows the first member's position in
 * `items`; members keep their order, so the result is deterministic.
 *
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => Key} keyOf
 * @param {{dominance: boolean}} options
 * @returns {{key: Key, members: T[]}[]}
 */
export function toClasses(items, keyOf, options) {
  /** @type {Map<string, {key: Key, members: T[]}>} */
  const classes = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const id = keyString(key);
    const found = classes.get(id);
    if (found) found.members.push(item);
    else classes.set(id, { key, members: [item] });
  }
  const all = [...classes.values()];
  if (!options.dominance) return all;
  // Keys in `all` are distinct, so "dominates and is another class" means strictly.
  return all.filter((c) => !all.some((other) => other !== c && dominates(other.key, c.key)));
}
