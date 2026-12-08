// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * evaluate.test.js: golden builds for evaluateBuild, and one test per error code.
 *
 * Expected numbers are worked out by hand: for the tiny dataset in the
 * comments of tests/helpers/tiny-data.js, and for the real Gogmazios α set
 * from app/data/1.041/core.json (each piece listed in the test).
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §2 (evaluateBuild), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { EVALUATION_CODES, evaluateBuild } from "../app/core/evaluate.js";
import { realData } from "./helpers/real-data.js";
import { DEMON, fullSetData, tinyData } from "./helpers/tiny-data.js";

const data = tinyData();
const FULL = { head: "cap", chest: "coat", arms: "cuffs", waist: "belt", legs: "boots" };
const NO_WEAPON = { slots: [], skills: [] };

/** @param {Partial<import('../app/core/types.js').Build>} build @param {import('../app/core/types.js').EvalOptions} [options] */
const evaluate = (build, options) =>
  evaluateBuild({ weapon: NO_WEAPON, armor: {}, talisman: null, decorations: {}, ...build }, data, options);

/** @param {ReturnType<typeof evaluate>} result */
const levels = (result) => Object.fromEntries(Object.entries(result.skills).map(([id, s]) => [id, s.level]));

/** @param {ReturnType<typeof evaluate>} result */
const codes = (result) => [...new Set(result.issues.map((i) => i.code))].sort();

describe("evaluateBuild: golden builds (tiny dataset)", () => {
  test("empty build", () => {
    const result = evaluate({});
    assert.equal(result.ok, true);
    assert.deepEqual(result.skills, {});
    assert.deepEqual(result.defense, { base: 0, max: 0 });
    assert.deepEqual(result.spareSlots, { weapon: [], armor: [] });
  });

  test("full armor set: capped points, set and group pieces, defense, resistances, spare slots", () => {
    const result = evaluate({ armor: FULL });
    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.deepEqual(result.skills, {
      attack: { points: 4, level: 3 },
      "big-set": { points: 4, level: 2 },
      crew: { points: 3, level: 1 },
      guard: { points: 1, level: 1 },
    });
    assert.deepEqual(result.defense, { base: 50, max: 97 });
    assert.deepEqual(result.res, [0, 1, 0, 1, 2]);
    assert.deepEqual(result.spareSlots, { weapon: [], armor: [3, 2, 1, 1, 1, 1] });
  });

  test("weapon, charm and decorations add up; used slots stop being spare", () => {
    const result = evaluate({
      armor: FULL,
      weapon: { slots: [3], skills: [["edge", 1]] },
      talisman: { charm: "attack-charm" },
      decorations: { weapon: ["edge-jewel"], head: ["guard-jewel", null], chest: ["attack-jewel"] },
    });
    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.deepEqual(levels(result), { attack: 3, "big-set": 2, crew: 1, edge: 2, guard: 2 });
    assert.equal(result.skills.attack.points, 6, "4 armor + 1 charm + 1 jewel, capped at 3");
    assert.equal(result.skills.edge.points, 3, "weapon 1 + jewel 2, capped at 2");
    assert.deepEqual(result.spareSlots, { weapon: [], armor: [1, 1, 1, 1] });
  });

  test("a set below its first threshold has level 0", () => {
    const result = evaluate({ armor: { head: "cap" } });
    assert.deepEqual(result.skills["big-set"], { points: 1, level: 0 });
  });

  test("user talisman: armor and weapon skills, armor and weapon slots", () => {
    const result = evaluate({
      talisman: { user: { skills: [["guard", 1], ["fire", 1]], armorSlots: [2], weaponSlots: [3] } },
      decorations: { talismanArmor: ["guard-jewel"], talismanWeapon: ["edge-fire-jewel"] },
    });
    assert.equal(result.ok, true, JSON.stringify(result.issues));
    assert.deepEqual(levels(result), { edge: 1, fire: 1, guard: 2 });
    assert.deepEqual(result.skills.fire, { points: 2, level: 1 }, "talisman 1 + jewel 1, max 1");
  });

  test("Gogma set/group +1s count only when the option is on", () => {
    const build = { armor: { head: "cap", chest: "coat", arms: "cuffs" }, weapon: { slots: [], skills: [], setSkill: "big-set", groupSkill: "crew" } };
    const off = evaluate(build);
    assert.deepEqual([off.skills["big-set"], off.skills.crew], [{ points: 2, level: 1 }, { points: 2, level: 0 }]);
    const on = evaluate(build, { gogmaCountsAsPiece: true });
    assert.deepEqual([on.skills["big-set"], on.skills.crew], [{ points: 3, level: 1 }, { points: 3, level: 1 }]);
  });

  test("inventory limits decoration use when given", () => {
    const build = { armor: FULL, decorations: { head: ["attack-jewel", "attack-jewel"] } };
    assert.equal(evaluate(build).ok, true, "no inventory = unlimited");
    assert.equal(evaluate(build, { inventory: { "attack-jewel": 2 } }).ok, true);
    assert.deepEqual(codes(evaluate(build, { inventory: { "attack-jewel": 1 } })), ["inventory-exceeded"]);
  });
});

describe("evaluateBuild: error codes", () => {
  const cases = /** @type {[string, Partial<import('../app/core/types.js').Build>][]} */ ([
    ["unknown-armor", { armor: { head: "nope" } }],
    ["wrong-part", { armor: { head: "coat" } }],
    ["unknown-charm", { talisman: { charm: "nope" } }],
    ["unknown-skill", { talisman: { user: { skills: [["nope", 1]], armorSlots: [], weaponSlots: [] } } }],
    ["kind-mismatch", { talisman: { user: { skills: [["big-set", 1]], armorSlots: [], weaponSlots: [] } } }],
    ["kind-mismatch", { weapon: { slots: [], skills: [["attack", 1]] } }],
    ["level-out-of-range", { weapon: { slots: [], skills: [["edge", 3]] } }],
    ["skill-repeated", { weapon: { slots: [], skills: [["edge", 1], ["edge", 1]] } }],
    ["bad-slots", { weapon: { slots: [4], skills: [] } }],
    ["unknown-slot-source", { decorations: { /** @type {any} */ tail: ["attack-jewel"] } }],
    ["too-many-decorations", { armor: { legs: "boots" }, decorations: { legs: ["attack-jewel", "attack-jewel"] } }],
    ["unknown-decoration", { armor: { legs: "boots" }, decorations: { legs: ["nope"] } }],
    ["deco-kind-mismatch", { armor: { chest: "coat" }, decorations: { chest: ["edge-jewel"] } }],
    ["deco-kind-mismatch", { weapon: { slots: [3], skills: [] }, decorations: { weapon: ["attack-jewel"] } }],
    ["deco-too-big", { armor: { head: "cap" }, decorations: { head: [null, "guard-jewel"] } }],
  ]);
  for (const [code, build] of cases) {
    test(code, () => {
      const result = evaluate(build);
      assert.equal(result.ok, false);
      assert.deepEqual(codes(result), [code]);
    });
  }

  test("partial-full-set: a full armor set is used whole or not at all", () => {
    const withDemon = fullSetData();
    const demon = Object.fromEntries(withDemon.limits.parts.map((part, i) => [part, DEMON[i]]));
    const whole = evaluateBuild({ weapon: NO_WEAPON, armor: demon, talisman: null, decorations: {} }, withDemon);
    assert.equal(whole.ok, true, JSON.stringify(whole.issues));
    assert.equal(whole.skills.crew.level, 1, "crew +1 on all five pieces");
    const mixed = evaluateBuild({ weapon: NO_WEAPON, armor: { ...FULL, head: "demon-head", arms: "demon-arms" }, talisman: null, decorations: {} }, withDemon);
    assert.deepEqual(mixed.issues.map((i) => [i.code, i.where, i.detail]), [["partial-full-set", "series demon-set", "2 of 5 pieces"]]);
    const alone = evaluateBuild({ weapon: NO_WEAPON, armor: { chest: "demon-chest" }, talisman: null, decorations: {} }, withDemon);
    assert.deepEqual(codes(alone), ["partial-full-set"]);
    assert.equal(evaluateBuild({ weapon: NO_WEAPON, armor: FULL, talisman: null, decorations: {} }, withDemon).ok, true, "no demon piece: fine");
  });

  test("every declared code is exercised", () => {
    const exercised = new Set([...cases.map(([code]) => code), "inventory-exceeded", "partial-full-set"]);
    assert.deepEqual([...EVALUATION_CODES].sort(), [...exercised].sort());
  });
});

describe("evaluateBuild: real data golden (Gogmazios α, app/data/1.041)", () => {
  const real = realData();
  // From core.json: every piece carries gogmapocalypse +1 (set, thresholds [2, 4])
  // and one other set skill +1. Peak Performance: helm 2 + coil 1 + greaves 2 = 5 (max 5).
  // Agitator: vambraces 1 + greaves 1 = 2. Each piece is 68/88 defense with
  // resistances [-4, 3, 0, 3, -5].
  const armor = {
    head: "gogmazios-helm-alpha",
    chest: "gogmazios-mail-alpha",
    arms: "gogmazios-vambraces-alpha",
    waist: "gogmazios-coil-alpha",
    legs: "gogmazios-greaves-alpha",
  };
  const result = evaluateBuild({ weapon: NO_WEAPON, armor, talisman: null, decorations: {} }, real);

  test("is valid", () => assert.equal(result.ok, true, JSON.stringify(result.issues)));

  test("five Gogmapocalypse pieces reach level 2; each other set has one piece, level 0", () => {
    assert.deepEqual(result.skills.gogmapocalypse, { points: 5, level: 2 });
    for (const set of ["zoh-shias-pulse", "xu-wus-vigor", "fulgur-anjanaths-will", "ebony-odogarons-power", "doshagumas-might"]) {
      assert.deepEqual(result.skills[set], { points: 1, level: 0 }, set);
    }
  });

  test("armor skills, defense and resistances", () => {
    assert.deepEqual(result.skills["peak-performance"], { points: 5, level: 5 });
    assert.deepEqual(result.skills.agitator, { points: 2, level: 2 });
    assert.deepEqual(result.defense, { base: 340, max: 440 });
    assert.deepEqual(result.res, [-20, 15, 0, 15, -25]);
    // helm [3,1] + mail [3,2] + vambraces [2,1] + coil [2,1,1] + greaves [3,2,1]
    assert.deepEqual(result.spareSlots.armor, [3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1]);
  });
});
