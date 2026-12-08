// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * skills.test.js: skill level arithmetic, and agreement with evaluateBuild.
 *
 * evaluate.js recomputes the skill rules on its own (so it stays an
 * independent check); the property test here makes sure the two copies of
 * the rules agree, on random full builds drawn from the real data.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §2 (Core model), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { evaluateBuild } from "../app/core/evaluate.js";
import { deficits, levelFor, satisfies } from "../app/core/skills.js";
import { mulberry32, pick } from "./helpers/prng.js";
import { realData } from "./helpers/real-data.js";

describe("levelFor", () => {
  const armor = { kind: /** @type {const} */ ("armor"), max: 3, thresholds: [] };
  const set = { kind: /** @type {const} */ ("set"), max: 2, thresholds: [2, 4] };
  const group = { kind: /** @type {const} */ ("group"), max: 1, thresholds: [3] };

  test("armor and weapon skills cap at max", () => {
    assert.deepEqual([0, 1, 3, 4, 9].map((p) => levelFor(armor, p)), [0, 1, 3, 3, 3]);
  });

  test("set and group skills count thresholds reached", () => {
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((p) => levelFor(set, p)), [0, 0, 1, 1, 2, 2]);
    assert.deepEqual([2, 3, 5].map((p) => levelFor(group, p)), [0, 1, 1]);
  });
});

describe("deficits and satisfies", () => {
  test("lists only what is missing", () => {
    assert.deepEqual(deficits({ a: 2, b: 1 }, { a: 3, b: 1, c: 2 }), { a: 1, c: 2 });
    assert.equal(satisfies({ a: 3, b: 1 }, { a: 3, b: 1 }), true);
    assert.equal(satisfies({ a: 3 }, { a: 3, b: 1 }), false);
    assert.equal(satisfies({}, {}), true);
  });
});

describe("evaluateBuild agrees with levelFor (random real builds)", () => {
  const data = realData();
  // Single pieces only: a random part of a full armor set (Akuma α) is not a legal build.
  const single = Object.fromEntries(
    data.limits.parts.map((part) => [part, data.armorByPart[part].filter((p) => !data.byId.series.get(p.series)?.fullSet)]),
  );
  test("200 seeded random armor sets", () => {
    const rand = mulberry32(20261204);
    for (let run = 0; run < 200; run += 1) {
      const armor = Object.fromEntries(data.limits.parts.map((part) => [part, pick(rand, single[part]).id]));
      const result = evaluateBuild({ weapon: { slots: [], skills: [] }, armor, talisman: null, decorations: {} }, data);
      assert.equal(result.ok, true, `seed run ${run}`);
      for (const [id, { points, level }] of Object.entries(result.skills)) {
        const skill = /** @type {import('../app/core/types.js').Skill} */ (data.byId.skills.get(id));
        assert.equal(level, levelFor(skill, points), `run ${run}: ${id} with ${points} points`);
      }
    }
  });
});
