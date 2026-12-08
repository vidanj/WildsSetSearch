// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * brute-gen.test.js: the test oracle and the random generator, checked first.
 *
 * The solver's parity tests (M2d) trust these two helpers, so they get
 * their own tests: hand-worked oracle answers on the tiny dataset (one
 * piece per part, so each case has a single combination to reason about),
 * and generator checks (valid data, valid requests, determinism, planted
 * requests always answerable, and a useful mix of possible and impossible
 * requests).
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2c.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { loadData } from "../app/core/data.js";
import { bruteForce } from "./helpers/brute.js";
import { generateData, generateRequest } from "./helpers/gen.js";
import { mulberry32 } from "./helpers/prng.js";
import { tinyData, validCore, validNames } from "./helpers/tiny-data.js";

const FULL = "cap|coat|cuffs|belt|boots";

/** @param {Partial<import('../app/core/types.js').SearchRequest>} changes */
const request = (changes) => ({
  skills: {},
  weapon: { slots: [], skills: [] },
  talismans: { mode: "none", owned: [] },
  decorations: { mode: "all", owned: {} },
  filters: { minRarity: 1, maxRarity: 8, include: {}, exclude: [] },
  options: { gogmaCountsAsPiece: false },
  ...changes,
});

describe("bruteForce on the tiny dataset (hand-worked)", () => {
  const data = tinyData();
  /** @param {Partial<import('../app/core/types.js').SearchRequest>} changes */
  const run = (changes) => bruteForce(data, /** @type {any} */ (request(changes)));

  test("armor points: attack 1+2+1 = 4 covers level 3; level 4 is above max", () => {
    assert.deepEqual(run({ skills: { attack: 3 } }), [`-|${FULL}`]);
    assert.deepEqual(run({ skills: { attack: 4 } }), []);
  });

  test("decorations top up a skill, within the inventory", () => {
    // guard: cuffs give 1; guard-jewel (size 2) fits the cap's size-2 slot.
    assert.deepEqual(run({ skills: { guard: 2 } }), [`-|${FULL}`]);
    assert.deepEqual(run({ skills: { guard: 2 }, decorations: { mode: "none", owned: {} } }), []);
    assert.deepEqual(run({ skills: { guard: 2 }, decorations: { mode: "mine", owned: { "guard-jewel": 0 } } }), []);
    assert.deepEqual(run({ skills: { guard: 2 }, decorations: { mode: "mine", owned: { "guard-jewel": 1 } } }), [`-|${FULL}`]);
  });

  test("set and group skills count pieces; decorations cannot add them", () => {
    assert.deepEqual(run({ skills: { "big-set": 2, crew: 1 } }), [`-|${FULL}`]);
  });

  test("weapon skills need weapon slots or a talisman with a weapon slot", () => {
    assert.deepEqual(run({ skills: { edge: 2 } }), []);
    assert.deepEqual(run({ skills: { edge: 2 }, weapon: { slots: [3], skills: [] } }), [`-|${FULL}`]);
    const owned = [
      { id: "t0", skills: [["edge", 1]], armorSlots: [], weaponSlots: [3] },
      { id: "t1", skills: [], armorSlots: [1], weaponSlots: [] },
    ];
    assert.deepEqual(run({ skills: { edge: 2 }, talismans: { mode: "mine", owned: /** @type {any} */ (owned) } }), [`mine:t0|${FULL}`]);
  });

  test("craftable charms become the talisman candidates", () => {
    assert.deepEqual(run({ skills: { attack: 3 }, talismans: { mode: "craftable", owned: [] } }), [`charm:attack-charm|${FULL}`]);
  });

  test("filters: exclude, include and rarity; no part may be left empty", () => {
    assert.deepEqual(run({ skills: { attack: 1 }, filters: { minRarity: 1, maxRarity: 8, include: {}, exclude: ["cap"] } }), []);
    assert.deepEqual(run({ skills: { attack: 1 }, filters: { minRarity: 1, maxRarity: 8, include: { head: ["cap"] }, exclude: [] } }), [`-|${FULL}`]);
    assert.deepEqual(run({ skills: { attack: 1 }, filters: { minRarity: 4, maxRarity: 8, include: {}, exclude: [] } }), []);
  });

  test("a Gogma weapon's group +1 counts only with the option on", () => {
    const core = validCore();
    core.armor[3].skills = [["big-set", 1]]; // belt loses its crew +1: cap and cuffs remain (2 of 3)
    const { data: variant } = loadData(core, validNames(core));
    assert.ok(variant);
    const ask = request({ skills: { crew: 1 }, weapon: { slots: [], skills: [], groupSkill: "crew" } });
    assert.deepEqual(bruteForce(variant, /** @type {any} */ (ask)), []);
    ask.options = { gogmaCountsAsPiece: true };
    assert.deepEqual(bruteForce(variant, /** @type {any} */ (ask)), [`-|${FULL}`]);
  });
});

describe("generator", () => {
  test("is deterministic per seed", () => {
    const a = generateData(mulberry32(7));
    const b = generateData(mulberry32(7));
    assert.deepEqual(a.core, b.core);
    const ra = generateRequest(mulberry32(8), a.data);
    const rb = generateRequest(mulberry32(8), b.data);
    assert.deepEqual(ra, rb);
  });

  test("100 seeds: valid data, valid requests, planted requests answerable, a useful mix", () => {
    let withResults = 0;
    let total = 0;
    let copies = 0;
    let fullSets = 0;
    let wholeAnswers = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const rand = mulberry32(seed);
      const { data } = generateData(rand); // throws if loadData rejects it
      const full = data.series.filter((s) => s.fullSet);
      assert.ok(full.length <= 1, `seed ${seed}: at most one full armor set`);
      fullSets += full.length;
      for (const part of data.limits.parts) {
        const pool = data.armorByPart[part].filter((p) => !data.byId.series.get(p.series)?.fullSet);
        assert.ok(pool.length >= 2 && pool.length <= 4, `seed ${seed}: ${part} has ${pool.length} single pieces`);
        assert.equal(data.armorByPart[part].length - pool.length, full.length, `seed ${seed}: ${part} has one piece per full armor set`);
        const shapes = pool.map((p) => JSON.stringify([p.slots, p.skills]));
        if (new Set(shapes).size < shapes.length) copies += 1;
      }
      for (let r = 0; r < 3; r += 1) {
        const { request: ask, guaranteed } = generateRequest(rand, data);
        for (const [id, level] of Object.entries(ask.skills)) {
          const skill = data.byId.skills.get(id);
          assert.ok(skill && level >= 1 && level <= skill.max, `seed ${seed}: ${id} ${level}`);
        }
        const results = bruteForce(data, ask);
        if (guaranteed) assert.ok(results.length > 0, `seed ${seed} request ${r}: planted request has no answer`);
        total += 1;
        if (results.length > 0) withResults += 1;
        if (results.some((key) => key.endsWith("|head-full|chest-full|arms-full|waist-full|legs-full"))) wholeAnswers += 1;
      }
    }
    assert.ok(withResults / total > 0.4 && withResults / total < 0.95, `${withResults} of ${total} requests have answers`);
    assert.ok(copies > 20, `exact copies appear (${copies} parts)`);
    assert.ok(fullSets > 20 && fullSets < 60, `full armor sets appear (${fullSets} of 100 datasets)`);
    assert.ok(wholeAnswers > 5, `full armor sets answer some requests (${wholeAnswers})`);
  });
});
