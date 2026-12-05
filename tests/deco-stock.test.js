// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * deco-stock.test.js: the enough-for-max rule for owned decorations.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (My gear, enough-for-max marks), DOCS/IMPLEMENTATION.md M3d-2.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { decorationStock } from "../app/core/deco-stock.js";
import { readDataset, realData } from "./helpers/real-data.js";
import { tinyData } from "./helpers/tiny-data.js";

describe("decorationStock (tiny data)", () => {
  const data = tinyData();
  const deco = (/** @type {string} */ id) => /** @type {import('../app/core/types.js').Decoration} */ (data.byId.decorations.get(id));

  test("a 1-point decoration of a max-3 skill needs 3 copies", () => {
    assert.deepEqual(decorationStock(deco("attack-jewel"), 2, data), {
      forMax: 3,
      enough: false,
      skills: [{ skill: "attack", level: 1, forMax: 3, covered: false }],
    });
    assert.equal(decorationStock(deco("attack-jewel"), 3, data).enough, true);
  });

  test("one copy is enough when it gives the skill's max on its own", () => {
    assert.equal(decorationStock(deco("edge-jewel"), 1, data).forMax, 1);
    assert.equal(decorationStock(deco("edge-jewel"), 1, data).enough, true);
  });

  test("owning none is never enough", () => {
    for (const d of data.decorations) assert.equal(decorationStock(d, 0, data).enough, false, d.id);
  });

  test("two skills: each is covered on its own, the decoration is enough when both are", () => {
    const one = decorationStock(deco("edge-fire-jewel"), 1, data);
    assert.equal(one.forMax, 2);
    assert.equal(one.enough, false);
    assert.deepEqual(
      one.skills.map((s) => [s.skill, s.forMax, s.covered]),
      [
        ["edge", 2, false],
        ["fire", 1, true],
      ],
    );
    const two = decorationStock(deco("edge-fire-jewel"), 2, data);
    assert.equal(two.enough, true);
    assert.ok(two.skills.every((s) => s.covered));
  });

  test("more than enough is still enough", () => {
    const many = decorationStock(deco("attack-jewel"), 7, data);
    assert.equal(many.enough, true);
    assert.ok(many.skills.every((s) => s.covered));
  });
});

describe("decorationStock (real data)", () => {
  const data = realData();
  const { names } = readDataset();
  const byName = (/** @type {string} */ name) => {
    const found = data.decorations.find((d) => names.en.decorations[d.id] === name);
    assert.ok(found, `no decoration named ${name}`);
    return found;
  };

  test("goldens checked against the 1.041 data", () => {
    for (const [name, forMax] of [
      ["Attack Jewel [1]", 5],
      ["Attack Jewel II [2]", 3],
      ["Attack Jewel III [3]", 2],
      ["Adapt Jewel [1]", 2],
      ["Charge Up/Attack Jwl [3]", 5],
    ]) {
      assert.equal(decorationStock(byName(name), 0, data).forMax, forMax, name);
    }
  });

  test("Charge Up/Attack Jwl [3]: Charge Up is covered at 1 copy, Attack Boost at 5", () => {
    const stock = decorationStock(byName("Charge Up/Attack Jwl [3]"), 1, data);
    const covered = Object.fromEntries(stock.skills.map((s) => [names.en.skills[s.skill].name, s.covered]));
    assert.deepEqual(covered, { "Attack Boost": false, "Charge Up": true });
    assert.equal(stock.enough, false);
    assert.equal(decorationStock(byName("Charge Up/Attack Jwl [3]"), 5, data).enough, true);
  });

  test("every decoration: the target reaches each skill's max, and one copy fewer does not", () => {
    for (const d of data.decorations) {
      const { forMax, skills } = decorationStock(d, 0, data);
      for (const s of skills) {
        const max = /** @type {number} */ (data.byId.skills.get(s.skill)?.max);
        assert.ok(s.forMax * s.level >= max, `${d.id} ${s.skill}: reaches max`);
        assert.ok((s.forMax - 1) * s.level < max, `${d.id} ${s.skill}: no spare copy`);
      }
      assert.equal(forMax, Math.max(...skills.map((s) => s.forMax)), d.id);
      assert.equal(decorationStock(d, forMax - 1, data).enough, false, `${d.id}: one short`);
      assert.equal(decorationStock(d, forMax, data).enough, true, `${d.id}: at target`);
    }
  });
});
