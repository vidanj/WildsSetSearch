// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * decofit.test.js: exact decoration fitting and placement.
 *
 * Covers the case that defeats largest-first filling, inventory limits,
 * two-skill decorations and the cache. A seeded property test compares
 * fit() with an exhaustive enumerator on thousands of small random cases.
 * The enumerator is deliberately naive and shares no code with decofit.js:
 * it tries every multiset of decorations and checks fit by sorting sizes.
 * Placements are checked with evaluateBuild, on the tiny dataset and on
 * real data.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §3.5, DOCS/IMPLEMENTATION.md M2b.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { evaluateBuild } from "../app/core/evaluate.js";
import { createFitter, placeDecos } from "../app/core/solver/decofit.js";
import { int, mulberry32 } from "./helpers/prng.js";
import { realData } from "./helpers/real-data.js";
import { tinyData } from "./helpers/tiny-data.js";

/** @typedef {import('../app/core/solver/decofit.js').FitDeco} FitDeco */
/** @typedef {import('../app/core/solver/decofit.js').FitPlan} FitPlan */

/** Does a decoration multiset fit the slots? Naive: sorted sizes, position by position. */
function fitsNaively(/** @type {number[]} */ decoSizes, /** @type {number[]} */ slotSizes) {
  if (decoSizes.length > slotSizes.length) return false;
  const d = [...decoSizes].sort((a, b) => b - a);
  const s = [...slotSizes].sort((a, b) => b - a);
  return d.every((size, i) => size <= s[i]);
}

/** Exhaustive: is there any multiset of decorations covering `missing` that fits? */
function bruteFits(/** @type {FitDeco[]} */ decos, /** @type {number[]} */ missing, /** @type {number[]} */ slotSizes) {
  const limits = decos.map((d) => Math.min(d.owned, slotSizes.length));
  const counts = decos.map(() => 0);
  for (;;) {
    const sizes = decos.flatMap((d, i) => Array(counts[i]).fill(d.size));
    const covered = missing.every((m, s) => decos.reduce((sum, d, i) => sum + counts[i] * d.points[s], 0) >= m);
    if (covered && fitsNaively(sizes, slotSizes)) return true;
    let i = 0;
    while (i < counts.length && counts[i] === limits[i]) counts[i++] = 0;
    if (i === counts.length) return false;
    counts[i] += 1;
  }
}

/** Checks a plan independently: coverage, inventory, and fit. */
function assertValidPlan(/** @type {FitPlan} */ plan, /** @type {FitDeco[]} */ decos, /** @type {number[]} */ missing, /** @type {number[]} */ slotSizes, /** @type {string} */ label) {
  for (const { deco, count } of plan) assert.ok(count >= 1 && count <= decos[deco].owned, `${label}: count within inventory`);
  missing.forEach((m, s) => {
    const got = plan.reduce((sum, { deco, count }) => sum + count * decos[deco].points[s], 0);
    assert.ok(got >= m, `${label}: skill ${s} gets ${got} of ${m}`);
  });
  const sizes = plan.flatMap(({ deco, count }) => Array(count).fill(decos[deco].size));
  assert.ok(fitsNaively(sizes, slotSizes), `${label}: fits`);
}

/** @param {string} id @param {number} size @param {number[]} points @param {number} [owned] @returns {FitDeco} */
const deco = (id, size, points, owned = Infinity) => ({ id, size, points, owned });

describe("fit: hand-made cases", () => {
  // Skills: [A, B]
  const decos = [deco("a1", 1, [1, 0]), deco("a2", 2, [2, 0]), deco("b1", 2, [0, 1])];

  test("the counterexample that defeats largest-first filling", () => {
    const plan = createFitter(decos).fit([2, 1], [2, 1, 1]);
    assert.ok(plan, "a fit exists: b1 in the size-2 slot, a1 twice");
    assertValidPlan(plan, decos, [2, 1], [2, 1, 1], "counterexample");
    assert.deepEqual(plan.map(({ deco: i, count }) => [decos[i].id, count]).sort(), [["a1", 2], ["b1", 1]]);
  });

  test("inventory can make it impossible", () => {
    const limited = [deco("a1", 1, [1, 0], 1), decos[1], decos[2]];
    assert.equal(createFitter(limited).fit([2, 1], [2, 1, 1]), null);
  });

  test("nothing missing needs nothing; no slots and a need is impossible", () => {
    assert.deepEqual(createFitter(decos).fit([0, -2], [3]), []);
    assert.equal(createFitter(decos).fit([1, 0], []), null);
    assert.equal(createFitter([]).fit([], [3]) !== null, true);
  });

  test("a two-skill decoration covers both needs in one slot", () => {
    const pair = [deco("x", 2, [1, 0]), deco("y", 2, [0, 1]), deco("xy", 3, [1, 1])];
    const plan = createFitter(pair).fit([1, 1], [3]);
    assert.deepEqual(plan, [{ deco: 2, count: 1 }]);
    assert.ok(createFitter(pair).fit([1, 1], [2, 2]), "or two single-skill ones in two slots");
    assert.equal(createFitter(pair).fit([1, 1], [2]), null);
  });

  test("small needs use small decorations, keeping big slots free", () => {
    const sized = [deco("big", 3, [1]), deco("small", 1, [1])];
    const plan = createFitter(sized).fit([1], [3, 1]);
    assert.deepEqual(plan, [{ deco: 1, count: 1 }]);
  });

  test("rejects inconsistent input", () => {
    assert.throws(() => createFitter([deco("a", 1, [1]), deco("b", 1, [1, 0])]));
    assert.throws(() => createFitter([deco("a", 4, [1])]));
  });
});

describe("fit: cache", () => {
  test("repeats are served from the cache, which clears at its limit", () => {
    const fitter = createFitter([deco("a1", 1, [1])], { cacheLimit: 3 });
    const first = fitter.fit([1], [1]);
    assert.equal(fitter.fit([1], [1]), first, "same object from the cache");
    assert.equal(fitter.cacheSize(), 1);
    fitter.fit([1], [2]);
    fitter.fit([1], [3]);
    assert.equal(fitter.cacheSize(), 3);
    fitter.fit([2], [1, 1]);
    assert.equal(fitter.cacheSize(), 1, "cleared, then the new answer stored");
  });

  test("slot order does not matter", () => {
    const fitter = createFitter([deco("a1", 1, [1])]);
    fitter.fit([1], [3, 1]);
    fitter.fit([1], [1, 3]);
    assert.equal(fitter.cacheSize(), 1);
  });
});

describe("fit agrees with an exhaustive search (seeded random cases)", () => {
  test("3000 small cases", () => {
    const rand = mulberry32(42);
    let feasible = 0;
    for (let run = 0; run < 3000; run += 1) {
      const skills = 1 + int(rand, 3);
      const decos = Array.from({ length: 1 + int(rand, 4) }, (_, i) => {
        const points = Array.from({ length: skills }, () => (rand() < 0.5 ? int(rand, 3) : 0));
        if (points.every((p) => p === 0)) points[int(rand, skills)] = 1;
        return deco(`d${i}`, 1 + int(rand, 3), points, rand() < 0.3 ? 1 + int(rand, 2) : Infinity);
      });
      const slots = Array.from({ length: int(rand, 6) }, () => 1 + int(rand, 3));
      const missing = Array.from({ length: skills }, () => int(rand, 5));
      const label = `run ${run}: ${JSON.stringify({ decos, slots, missing })}`;
      const plan = createFitter(decos).fit(missing, slots);
      assert.equal(plan !== null, bruteFits(decos, missing, slots), label);
      if (plan) {
        feasible += 1;
        assertValidPlan(plan, decos, missing, slots, label);
        const placed = placeDecos(plan, decos, slots.map((size, index) => ({ source: "s", index, size })));
        assert.ok(placed, `${label}: placement`);
      }
    }
    assert.ok(feasible > 600 && feasible < 2700, `a useful mix of feasible and infeasible cases (${feasible})`);
  });
});

describe("placeDecos", () => {
  test("largest first, into the smallest slot that fits", () => {
    const decos = [deco("a1", 1, [1]), deco("b2", 2, [1])];
    const slots = [
      { source: "head", index: 0, size: 3 },
      { source: "head", index: 1, size: 1 },
      { source: "chest", index: 0, size: 2 },
    ];
    const placed = placeDecos([{ deco: 0, count: 1 }, { deco: 1, count: 1 }], decos, slots);
    assert.deepEqual(placed, { head: [null, "a1"], chest: ["b2"] });
  });

  test("returns null when the plan does not fit", () => {
    assert.equal(placeDecos([{ deco: 0, count: 2 }], [deco("a", 2, [1])], [{ source: "x", index: 0, size: 2 }]), null);
  });
});

/**
 * Builds FitDecos for requested skills from GameData decorations of one kind.
 * @param {import('../app/core/types.js').GameData} data
 * @param {'armor' | 'weapon'} kind
 * @param {string[]} skillIds
 */
function fitDecosFor(data, kind, skillIds) {
  return data.decorationsByKind[kind]
    .filter((d) => d.skills.some(([id]) => skillIds.includes(id)))
    .map((d) => deco(d.id, d.size, skillIds.map((id) => d.skills.find(([s]) => s === id)?.[1] ?? 0)));
}

/** Slots of a build's armor pieces, as decofit Slots. */
function armorSlots(/** @type {import('../app/core/types.js').GameData} */ data, /** @type {Record<string, string>} */ armor) {
  return Object.entries(armor).flatMap(([part, id]) =>
    (data.byId.armor.get(id)?.slots ?? []).map((size, index) => ({ source: part, index, size })),
  );
}

describe("placements pass evaluateBuild", () => {
  test("tiny dataset: guard and attack topped up by decorations", () => {
    const data = tinyData();
    const armor = { head: "cap", chest: "coat", arms: "cuffs", waist: "belt", legs: "boots" };
    const base = evaluateBuild({ weapon: { slots: [], skills: [] }, armor, talisman: null, decorations: {} }, data);
    const request = { guard: 2 };
    const skillIds = Object.keys(request);
    const missing = skillIds.map((id) => request[/** @type {'guard'} */ (id)] - (base.skills[id]?.points ?? 0));
    const decos = fitDecosFor(data, "armor", skillIds);
    const slots = armorSlots(data, armor);
    const plan = createFitter(decos).fit(missing, slots.map((s) => s.size));
    assert.ok(plan);
    const placed = /** @type {Record<string, (string | null)[]>} */ (placeDecos(plan, decos, slots));
    const result = evaluateBuild({ weapon: { slots: [], skills: [] }, armor, talisman: null, decorations: placed }, data);
    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.equal(result.skills.guard.level, 2);
  });

  test("real data: Gogmazios α topped up with armor decorations, checked by brute force", () => {
    const data = realData();
    const armor = {
      head: "gogmazios-helm-alpha",
      chest: "gogmazios-mail-alpha",
      arms: "gogmazios-vambraces-alpha",
      waist: "gogmazios-coil-alpha",
      legs: "gogmazios-greaves-alpha",
    };
    const base = evaluateBuild({ weapon: { slots: [], skills: [] }, armor, talisman: null, decorations: {} }, data);
    // Two armor skills that have decorations, chosen from the data (not from memory).
    const withDecos = [...new Set(data.decorationsByKind.armor.flatMap((d) => d.skills.map(([id]) => id)))].sort().slice(0, 2);
    const slots = armorSlots(data, armor);
    const decos = fitDecosFor(data, "armor", withDecos);
    let checked = 0;
    for (let extra = 1; extra <= 4; extra += 1) {
      const missing = withDecos.map((id) => Math.min(extra, data.byId.skills.get(id)?.max ?? 0));
      const plan = createFitter(decos).fit(missing, slots.map((s) => s.size));
      assert.equal(plan !== null, bruteFits(decos, missing, slots.map((s) => s.size)), `extra ${extra}`);
      if (!plan) continue;
      checked += 1;
      const placed = /** @type {Record<string, (string | null)[]>} */ (placeDecos(plan, decos, slots));
      const result = evaluateBuild({ weapon: { slots: [], skills: [] }, armor, talisman: null, decorations: placed }, data);
      assert.equal(result.ok, true, JSON.stringify(result.issues));
      withDecos.forEach((id, s) => {
        const before = base.skills[id]?.points ?? 0;
        assert.ok((result.skills[id]?.points ?? 0) >= before + missing[s], `${id} topped up`);
      });
    }
    assert.ok(checked > 0, "at least one real top-up was feasible");
  });
});
