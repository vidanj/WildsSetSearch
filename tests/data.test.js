// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * data.test.js: loadData indexing, grouping, freezing and refusal of bad data.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §2 (Core model), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { loadData } from "../app/core/data.js";
import { validCore, validNames } from "./helpers/tiny-data.js";

describe("loadData", () => {
  const core = validCore();
  const { data, issues } = loadData(core, validNames(core));

  test("loads valid data without issues", () => {
    assert.deepEqual(issues, []);
    assert.ok(data);
  });

  test("indexes every record by array position and by id", () => {
    assert.ok(data);
    for (const collection of /** @type {const} */ (["skills", "armor", "decorations", "charms", "weapons"])) {
      data[collection].forEach((record, i) => {
        assert.equal(record.index, i);
        assert.equal(data.byId[collection].get(record.id), record);
      });
    }
  });

  test("reshapes records for use", () => {
    assert.ok(data);
    const cap = data.byId.armor.get("cap");
    assert.deepEqual(cap?.defense, { base: 10, max: 20 });
    assert.deepEqual(data.byId.skills.get("attack")?.thresholds, [], "armor skills get an empty thresholds list");
    assert.deepEqual(data.byId.skills.get("big-set")?.thresholds, [2, 4]);
  });

  test("groups armor by part and decorations by kind", () => {
    assert.ok(data);
    assert.deepEqual(data.armorByPart.head.map((p) => p.id), ["cap"]);
    assert.deepEqual(data.armorByPart.waist.map((p) => p.id), ["belt"]);
    assert.deepEqual(data.decorationsByKind.weapon.map((d) => d.id), ["edge-jewel", "edge-fire-jewel"]);
  });

  test("freezes the data and does not share arrays with the input", () => {
    assert.ok(data);
    assert.throws(() => {
      "use strict";
      /** @type {any} */ (data.armor[0]).slots.push(9);
    }, TypeError);
    core.armor[0].slots.push(1);
    assert.deepEqual(data.byId.armor.get("cap")?.slots, [2, 1], "input changes do not leak in");
  });

  test("returns null data and the issues for invalid input", () => {
    const bad = validCore();
    bad.armor[0].skills.push(["nope", 1]);
    const result = loadData(bad, validNames(bad));
    assert.equal(result.data, null);
    assert.deepEqual(result.issues.map((i) => i.code), ["unknown-skill"]);
  });
});
