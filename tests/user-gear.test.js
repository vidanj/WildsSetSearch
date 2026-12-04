// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * user-gear.test.js: validation of user-entered talismans and weapons.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §2 (UserTalisman, WeaponInput), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { USER_GEAR_CODES, validateTalisman, validateWeapon } from "../app/core/user-gear.js";
import { tinyData } from "./helpers/tiny-data.js";

const data = tinyData();

/** @param {import('../app/core/user-gear.js').UserIssue[]} issues */
const codes = (issues) => issues.map((i) => i.code);

describe("validateTalisman", () => {
  const ok = { skills: [["attack", 2], ["edge", 1]], armorSlots: [2, 1], weaponSlots: [3] };

  test("accepts armor and weapon skills with valid slots", () => {
    assert.deepEqual(validateTalisman(/** @type {any} */ (ok), data), []);
  });

  test("rejects each rule with its code and i18n params", () => {
    const cases = /** @type {[string, any, Record<string, any>][]} */ ([
      ["too-many-skills", { ...ok, skills: [["attack", 1], ["guard", 1], ["edge", 1], ["fire", 1]] }, { max: 3 }],
      ["unknown-skill", { ...ok, skills: [["nope", 1]] }, { skill: "nope" }],
      ["kind-mismatch", { ...ok, skills: [["big-set", 1]] }, { skill: "big-set", kind: "set" }],
      ["level-out-of-range", { ...ok, skills: [["attack", 4]] }, { skill: "attack", max: 3 }],
      ["skill-repeated", { ...ok, skills: [["attack", 1], ["attack", 1]] }, { skill: "attack" }],
      ["too-many-slots", { ...ok, weaponSlots: [1, 1] }, { max: 1 }],
      ["bad-slots", { ...ok, armorSlots: [4] }, { max: 3 }],
    ]);
    for (const [code, talisman, params] of cases) {
      const issues = validateTalisman(talisman, data);
      assert.deepEqual(codes(issues), [code], code);
      assert.deepEqual(issues[0].params, params, code);
    }
  });
});

describe("validateWeapon", () => {
  test("accepts weapon skills and Gogma set/group skills", () => {
    assert.deepEqual(validateWeapon({ slots: [3, 2, 1], skills: [["edge", 2]], setSkill: "big-set", groupSkill: "crew" }, data), []);
  });

  test("rejects armor skills, bad slots and mismatched Gogma skills", () => {
    assert.deepEqual(codes(validateWeapon({ slots: [], skills: [["attack", 1]] }, data)), ["kind-mismatch"]);
    assert.deepEqual(codes(validateWeapon({ slots: [3, 3, 3, 3], skills: [] }, data)), ["too-many-slots"]);
    assert.deepEqual(codes(validateWeapon({ slots: [], skills: [], setSkill: "crew" }, data)), ["kind-mismatch"]);
  });

  test("every code it emits is declared", () => {
    const all = [
      ...validateTalisman(/** @type {any} */ ({ skills: [["nope", 9], ["attack", 9]], armorSlots: [9], weaponSlots: [] }), data),
      ...validateWeapon(/** @type {any} */ ({ slots: "x", skills: null }), data),
    ];
    for (const issue of all) assert.ok(USER_GEAR_CODES.includes(issue.code), issue.code);
  });
});
