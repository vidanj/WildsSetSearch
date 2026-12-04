// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * weapon-side.test.js: W(t), the per-talisman weapon-side check.
 *
 * Uses the tiny dataset's weapon decorations: edge-jewel (size 3, edge +2)
 * and edge-fire-jewel (size 3, edge +1 and fire +1).
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2 ("Exact split by talisman").
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createFitter } from "../app/core/solver/decofit.js";
import { weaponSide } from "../app/core/solver/weapon-side.js";
import { tinyData } from "./helpers/tiny-data.js";

const data = tinyData();
const wanted = [
  { id: "edge", need: 2 },
  { id: "fire", need: 1 },
];
const fitter = createFitter(
  data.decorationsByKind.weapon.map((d) => ({
    id: d.id,
    size: d.size,
    owned: Infinity,
    points: wanted.map(({ id }) => d.skills.find(([s]) => s === id)?.[1] ?? 0),
  })),
);

describe("weaponSide", () => {
  test("weapon and talisman skills count before decorations", () => {
    const side = weaponSide([["edge", 2]], [["fire", 1]], [], [], wanted, fitter);
    assert.deepEqual(side.missing, [0, 0]);
    assert.deepEqual(side.plan, []);
  });

  test("the talisman's weapon slot can hold the decoration the weapon has no room for", () => {
    assert.equal(weaponSide([["edge", 1]], [], [], [], wanted, fitter).plan, null, "no weapon slots at all");
    const side = weaponSide([["edge", 1]], [], [], [3], wanted, fitter);
    assert.deepEqual(side.slots, [3]);
    assert.deepEqual(side.plan?.map((p) => [fitter && side.plan ? p.count : 0]), [[1]], "one edge-fire-jewel covers edge +1 and fire +1");
  });

  test("two-skill decorations: one 3-slot cannot cover edge +2 and fire +1, two can", () => {
    assert.equal(weaponSide([], [], [3], [], wanted, fitter).plan, null);
    assert.ok(weaponSide([], [], [3, 3], [], wanted, fitter).plan);
  });
});
