// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * sort.test.js: the Results screen's orders, on real search results.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M3c.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { SORT_KEYS, sortResults, sortValue } from "../app/core/sort.js";
import { realData } from "./helpers/real-data.js";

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
