// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * request-form.test.js: the Search form, normalized and turned into a request.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M3b.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_FORM, formToRequest, formToStore, normalizeForm } from "../app/core/request-form.js";
import { runLocal } from "../app/core/solver/index.js";
import { realData } from "./helpers/real-data.js";
import { tinyData } from "./helpers/tiny-data.js";

const NO_GEAR = { talismans: [], decorations: {} };

describe("normalizeForm", () => {
  const data = tinyData();

  test("anything unusable becomes the default form", () => {
    for (const raw of [null, "x", 3, [], {}]) {
      assert.deepEqual(normalizeForm(raw, data).form, { ...DEFAULT_FORM });
    }
  });

  test("drops ids the data no longer has, clamps levels, keeps the rest", () => {
    const { form, dropped } = normalizeForm(
      {
        skills: { attack: 9, guard: 0, gone: 2, "big-set": 1 },
        weapon: { mode: "custom", weaponId: "lance:gone", slots: [3, 7, -1], skills: [["edge", 5], ["edge", 1], ["attack", 1], ["fire", 1]], setSkill: "big-set", groupSkill: "attack" },
        talismans: "both",
        decorations: "weird",
        filters: { minRarity: 4, maxRarity: 2, include: { head: ["cap", "coat", "nope"] }, exclude: ["boots", "nope", "boots"] },
        options: { gogmaCountsAsPiece: true },
      },
      data,
    );
    assert.deepEqual(form.skills, { attack: 3, "big-set": 1 });
    assert.deepEqual(form.weapon.slots, [3, 3, 0]);
    assert.deepEqual(form.weapon.skills, [["edge", 2], ["fire", 1]], "weapon skills only, no repeats, at most two, levels clamped");
    assert.equal(form.weapon.setSkill, "big-set");
    assert.equal(form.weapon.groupSkill, "", "an armor skill is not a group skill");
    assert.equal(form.weapon.weaponId, null);
    assert.equal(form.talismans, "both");
    assert.equal(form.decorations, "all");
    assert.deepEqual(form.filters, { minRarity: 4, maxRarity: 4, include: { head: ["cap"] }, exclude: ["boots"] });
    assert.equal(form.options.gogmaCountsAsPiece, true);
    assert.deepEqual(dropped.sort(), ["coat", "gone", "lance:gone", "nope", "nope"].sort());
  });

  test("a saved form round-trips", () => {
    const { form } = normalizeForm({ skills: { attack: 2 }, talismans: "craftable" }, data);
    assert.deepEqual(normalizeForm(formToStore(form), data).form, form);
  });
});

describe("formToRequest", () => {
  test("a weapon from the list brings its slots and skills", () => {
    const data = realData();
    const { form } = normalizeForm({ skills: { "peak-performance": 3 }, weapon: { mode: "list", weaponId: "great-sword:hope-blade-iii" } }, data);
    const request = formToRequest(form, data, NO_GEAR);
    assert.deepEqual(request.weapon, { slots: [], skills: [["critical-eye", 1], ["speed-sharpening", 1]] });
    assert.equal(form.weapon.type, "great-sword", "the type follows the chosen weapon");
  });

  test("a weapon by hand: empty slot pickers are dropped, slots sorted, Gogma fields passed on", () => {
    const data = tinyData();
    const { form } = normalizeForm({ skills: { attack: 1 }, weapon: { mode: "custom", slots: [1, 0, 3], skills: [["edge", 1]], setSkill: "big-set", groupSkill: "crew" } }, data);
    const request = formToRequest(form, data, NO_GEAR);
    assert.deepEqual(request.weapon, { slots: [3, 1], skills: [["edge", 1]], setSkill: "big-set", groupSkill: "crew" });
  });

  test("the request runs: the tiny full set answers attack 3", () => {
    const data = tinyData();
    const { form } = normalizeForm({ skills: { attack: 3 } }, data);
    const out = runLocal(data, formToRequest(form, data, NO_GEAR));
    assert.deepEqual(out.results.map((r) => r.key), ["-|cap|coat|cuffs|belt|boots"]);
  });

  test("My gear feeds the owned talismans and decorations", () => {
    const data = tinyData();
    const { form } = normalizeForm({ skills: { attack: 1 }, talismans: "mine", decorations: "mine" }, data);
    const gear = { talismans: [{ id: "t1", skills: [["attack", 1]], armorSlots: [], weaponSlots: [] }], decorations: { "attack-jewel": 2 } };
    const request = formToRequest(/** @type {any} */ (form), data, /** @type {any} */ (gear));
    assert.deepEqual(request.talismans, { mode: "mine", owned: gear.talismans });
    assert.deepEqual(request.decorations, { mode: "mine", owned: { "attack-jewel": 2 } });
  });
});
