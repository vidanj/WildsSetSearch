// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * dominance.test.js: the ⪰ relation and class building.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2 ("Dominance x ⪰ y").
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { dominates, toClasses } from "../app/core/solver/dominance.js";

/** @param {Partial<import('../app/core/solver/dominance.js').Key>} k */
const key = (k) => ({ pts: [], plus: [], slots: [], def: [], ...k });

describe("dominates", () => {
  test("[3] does not dominate [2, 1]; [3, 1] does", () => {
    assert.equal(dominates(key({ slots: [3] }), key({ slots: [2, 1] })), false);
    assert.equal(dominates(key({ slots: [3, 1] }), key({ slots: [2, 1] })), true);
    assert.equal(dominates(key({ slots: [2, 1] }), key({ slots: [3] })), false);
  });

  test("slots are padded with zeros: more slots beat fewer", () => {
    assert.equal(dominates(key({ slots: [1, 1] }), key({ slots: [1] })), true);
    assert.equal(dominates(key({ slots: [] }), key({ slots: [1] })), false);
  });

  test("every number must be at least as high", () => {
    const base = { pts: [2, 1], plus: [1], slots: [2], def: [50, 70] };
    assert.equal(dominates(key(base), key(base)), true, "equal keys dominate each other");
    assert.equal(dominates(key({ ...base, pts: [2, 0] }), key(base)), false);
    assert.equal(dominates(key({ ...base, plus: [0] }), key(base)), false);
    assert.equal(dominates(key({ ...base, def: [50, 69] }), key(base)), false, "defense counts, so sorting by defense stays honest");
    assert.equal(dominates(key(base), key({ ...base, pts: [1, 1], def: [40, 70] })), true);
  });
});

describe("toClasses", () => {
  const items = [
    { id: "a", k: key({ pts: [1], slots: [2] }) },
    { id: "b", k: key({ pts: [1], slots: [2] }) },
    { id: "c", k: key({ pts: [1], slots: [1] }) },
    { id: "d", k: key({ pts: [0], slots: [3] }) },
  ];

  test("equal keys form one class, in first-seen order", () => {
    const classes = toClasses(items, (i) => i.k, { dominance: false });
    assert.deepEqual(classes.map((c) => c.members.map((m) => m.id)), [["a", "b"], ["c"], ["d"]]);
  });

  test("with dominance on, strictly dominated classes are dropped", () => {
    const classes = toClasses(items, (i) => i.k, { dominance: true });
    // c ([1] pts, [1] slot) is dominated by a/b ([1] pts, [2] slot); d is not (more slot size, fewer points).
    assert.deepEqual(classes.map((c) => c.members.map((m) => m.id)), [["a", "b"], ["d"]]);
  });
});
