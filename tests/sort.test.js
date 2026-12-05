// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * sort.test.js: the Results screen's orders, on real search results.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M3c.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { loadData } from "../app/core/data.js";
import { runLocal } from "../app/core/solver/index.js";
import { LISTED_ONLY_SORT_KEYS, SORT_KEYS, sortResults, sortValue } from "../app/core/sort.js";
import { realData } from "./helpers/real-data.js";
import { validCore, validNames } from "./helpers/tiny-data.js";

describe("sortResults", () => {
  const data = realData();
  const requested = { "peak-performance": 3, agitator: 3 };
  const results = runLocal(data, { skills: requested, weapon: { slots: [3, 2, 1], skills: [] } }, { cap: 200 }).results;

  test("every key sorts best first, ties by key, deterministically", () => {
    assert.ok(results.length >= 100);
    for (const key of SORT_KEYS) {
      const sorted = sortResults(results, key, data, requested);
      assert.equal(sorted.length, results.length, key);
      for (let i = 1; i < sorted.length; i += 1) {
        const a = sortValue(sorted[i - 1], key, data, requested);
        const b = sortValue(sorted[i], key, data, requested);
        assert.ok(a > b || (a === b && sorted[i - 1].key < sorted[i].key), `${key} at ${i}`);
      }
      assert.deepEqual(sortResults([...results].reverse(), key, data, requested).map((r) => r.key), sorted.map((r) => r.key), `${key} is stable`);
    }
  });

  test("values mean what the labels say", () => {
    const r = results[0];
    assert.equal(sortValue(r, "defense-max", data, requested), r.evaluation.defense.max);
    assert.equal(sortValue(r, "fire", data, requested), r.evaluation.res[0]);
    assert.equal(sortValue(r, "dragon", data, requested), r.evaluation.res[4]);
    const rarity = Object.values(r.build.armor).reduce((sum, id) => sum + (data.byId.armor.get(/** @type {string} */ (id))?.rarity ?? 0), 0);
    assert.equal(sortValue(r, "rarity", data, requested), -rarity, "lowest rarity first");
    const extra = Object.entries(r.evaluation.skills).filter(([id]) => !(id in requested)).reduce((sum, [, s]) => sum + s.level, 0);
    assert.equal(sortValue(r, "extra-skills", data, requested), extra);
  });

  test("does not change the input", () => {
    const before = results.map((r) => r.key);
    sortResults(results, "rarity", data, requested);
    assert.deepEqual(results.map((r) => r.key), before);
  });
});

describe("LISTED_ONLY_SORT_KEYS", () => {
  // The tiny dataset plus a head piece, "hood", that "cap" dominates for a
  // request of attack 1: same capped attack, slots [2, 1] >= [2], defense
  // 10/20 >= 9/19. Hood is better on every resistance, has lower rarity, and
  // carries the same set/group +1s as cap plus guard, so one more extra skill
  // level. Dominance drops it, so its set is missing from the results.
  const core = validCore();
  core.series.push({ id: "hood-set", gameId: 12, rarity: 1 });
  core.armor.push({
    id: "hood",
    series: "hood-set",
    part: "head",
    rarity: 1,
    def: [9, 19],
    res: [5, 5, 5, 5, 5],
    slots: [2],
    skills: [["attack", 1], ["big-set", 1], ["crew", 1], ["guard", 1]],
  });
  const { data } = loadData(core, validNames(core));
  assert.ok(data, "the dataset with hood loads");
  const requested = { attack: 1 };
  const request = { skills: requested, weapon: { slots: [], skills: [] } };
  const all = runLocal(data, request, { flags: { dominance: false } }).results;
  const kept = runLocal(data, request).results;

  /** @param {typeof all} results @param {(typeof SORT_KEYS)[number]} key */
  const best = (results, key) => Math.max(...results.map((r) => sortValue(r, key, data, requested)));

  test("dominance leaves out the hood sets", () => {
    assert.ok(all.some((r) => r.build.armor.head === "hood"), "hood sets exist without dominance");
    assert.ok(kept.length > 0);
    assert.ok(!kept.some((r) => r.build.armor.head === "hood"), "and are dropped with it");
  });

  test("exactly the listed-only sorts lose their best set to dominance", () => {
    for (const key of SORT_KEYS) {
      const lost = best(kept, key) < best(all, key);
      assert.equal(lost, LISTED_ONLY_SORT_KEYS.includes(key), key);
    }
  });

  test("lists only known sort keys", () => {
    for (const key of LISTED_ONLY_SORT_KEYS) assert.ok(SORT_KEYS.includes(key), key);
  });
});
