// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * full-set.test.js: full armor sets (series fullSet) are used only whole.
 *
 * The game equips Akuma α only as a whole set (its pieces say "(Full Armor
 * Set)"). On the tiny dataset plus the demon set (tests/helpers/tiny-data.js,
 * withFullSet), worked by hand: crew 1 needs 3 crew pieces; the tiny set has
 * them (cap, cuffs, belt) and so does the demon set (all five), while every
 * mix of demon and single pieces is ruled out. Checked under every solver
 * flag setting, against the brute force, with filters, across shards, and on
 * the real 1.041 data (Master of the Fist is on the five Akuma α pieces only).
 *
 * Run: node --test
 * Design: DOCS/PLAN.md § Data formats (armor notes), DOCS/IMPLEMENTATION.md M2 ("Contract").
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { prepare } from "../app/core/solver/prepare.js";
import { assignBranches, makeBranches } from "../app/core/solver/shard.js";
import { bruteForce } from "./helpers/brute.js";
import { realData } from "./helpers/real-data.js";
import { DEMON, fullSetData } from "./helpers/tiny-data.js";

const BASE = {
  weapon: { slots: [], skills: [] },
  talismans: { mode: /** @type {const} */ ("none"), owned: [] },
  decorations: { mode: /** @type {const} */ ("all"), owned: {} },
  filters: { minRarity: 1, maxRarity: 8, include: {}, exclude: [] },
  options: { gogmaCountsAsPiece: false },
};
const TINY = "-|cap|coat|cuffs|belt|boots";
const WHOLE = `-|${DEMON.join("|")}`;
const FLAGS = [
  { dominance: false, bounds: false },
  { dominance: false, bounds: true },
  { dominance: true, bounds: true },
];

/** @param {ReturnType<typeof runLocal>} out */
function keys(out) {
  assert.deepEqual(out.mismatches, [], "evaluateBuild rejected a solver result");
  assert.deepEqual(out.duplicates, []);
  assert.equal(out.complete, true);
  return out.results.map((r) => r.key).sort();
}

describe("full armor sets: tiny dataset + demon set", () => {
  const data = fullSetData();

  test("crew 1: the tiny set and the whole demon set, never a mix, under every flag setting", () => {
    const ask = { ...BASE, skills: { crew: 1 } };
    const brute = bruteForce(data, /** @type {any} */ (ask));
    assert.deepEqual(brute, [TINY, WHOLE].sort());
    for (const flags of FLAGS) assert.deepEqual(keys(runLocal(data, ask, { flags })), brute, JSON.stringify(flags));
  });

  test("the whole set is one candidate: it is never merged with or pruned by single pieces", () => {
    const { problem } = prepare(data, { ...BASE, skills: { crew: 1, guard: 1 } });
    assert.ok(problem);
    assert.deepEqual(problem.fullSets.map((s) => s.series), ["demon-set"]);
    for (const part of problem.parts) {
      assert.ok(part.classes.every((c) => c.members.every((id) => !DEMON.includes(id))), `${part.part}: no demon piece among single pieces`);
    }
    assert.deepEqual(problem.fullSets[0].classes.map((c) => c.members), problem.parts.map((p) => [`demon-${p.part}`]));
  });

  test("a piece set to Never leaves the whole set out", () => {
    const ask = { ...BASE, skills: { crew: 1 }, filters: { ...BASE.filters, exclude: ["demon-legs"] } };
    assert.deepEqual(prepare(data, ask).problem?.fullSets, []);
    assert.deepEqual(keys(runLocal(data, ask)), [TINY]);
  });

  test("a part limited to a demon piece leaves only the whole set", () => {
    const ask = { ...BASE, skills: { crew: 1 }, filters: { ...BASE.filters, include: { waist: ["demon-waist"] } } };
    assert.deepEqual(keys(runLocal(data, ask)), [WHOLE]);
    assert.deepEqual(bruteForce(data, /** @type {any} */ (ask)), [WHOLE]);
  });

  test("the rarity filter applies to the whole set", () => {
    const ask = { ...BASE, skills: { crew: 1 }, filters: { ...BASE.filters, maxRarity: 5 } };
    assert.deepEqual(keys(runLocal(data, ask)), [TINY]);
  });

  test("decorations fill the whole set's slots like any other set", () => {
    // attack: demon-head 1; attack-jewel [1] fills the rest (unlimited). The tiny set has attack 4.
    const ask = { ...BASE, skills: { crew: 1, attack: 3 } };
    const out = runLocal(data, ask);
    assert.deepEqual(keys(out), [TINY, WHOLE].sort());
    const whole = out.results.find((r) => r.key === WHOLE);
    assert.equal(whole?.evaluation.skills.attack.level, 3);
  });

  test("shards: one branch per talisman for the whole set, and the union is the single run", () => {
    const ask = { ...BASE, skills: { crew: 1 }, talismans: { mode: /** @type {const} */ ("craftable"), owned: [] } };
    const { problem } = prepare(data, ask);
    assert.ok(problem);
    const single = keys(runLocal(data, ask));
    for (const workers of [1, 2, 4]) {
      const branches = makeBranches(problem, workers);
      assert.equal(branches.filter((b) => b.fullSet !== undefined).length, problem.talismans.length);
      const union = assignBranches(branches, workers).flatMap((list) => runLocal(data, ask, { branches: list }).results.map((r) => r.key));
      assert.deepEqual(union.sort(), single, `${workers} workers`);
    }
  });

  test("a node budget counts the whole set's check as one node", () => {
    const ask = { ...BASE, skills: { crew: 1 } };
    const branches = [{ talisman: 0, prefix: [], fullSet: 0 }];
    const spent = runLocal(data, ask, { branches, maxNodes: 0 });
    assert.deepEqual([spent.complete, spent.results.length], [false, 0]);
    const enough = runLocal(data, ask, { branches, maxNodes: 1 });
    assert.deepEqual([enough.complete, enough.nodes, keys(enough)], [true, 1, [WHOLE]]);
  });
});

describe("full armor sets: real 1.041 data (Akuma α)", () => {
  const data = realData();
  const akuma = data.armor.filter((p) => p.series === "akuma-alpha").map((p) => p.id);

  test("Akuma α is the only full armor set, one piece per part", () => {
    assert.deepEqual(data.series.filter((s) => s.fullSet).map((s) => s.id), ["akuma-alpha"]);
    assert.deepEqual(data.armor.filter((p) => p.series === "akuma-alpha").map((p) => p.part).sort(), [...data.limits.parts].sort());
  });

  test("Master of the Fist (only on Akuma α): every result is the whole set", () => {
    const out = runLocal(data, { ...BASE, skills: { "master-of-the-fist": 1 } });
    assert.deepEqual(out.mismatches, []);
    assert.equal(out.complete, true);
    assert.equal(out.results.length, 1);
    assert.deepEqual(Object.values(out.results[0].build.armor).sort(), [...akuma].sort());
  });

  test("Heroics 3 + Partbreaker 3 (Akuma α gives both): no result holds part of Akuma α", () => {
    // About 9,000 results (1.041), so no cap: the check must see all of them.
    const out = runLocal(data, { ...BASE, skills: { heroics: 3, partbreaker: 3 } });
    assert.deepEqual(out.mismatches, []);
    assert.equal(out.complete, true);
    assert.ok(out.results.length > 1);
    let whole = 0;
    for (const { build } of out.results) {
      const used = Object.values(build.armor).filter((id) => akuma.includes(String(id))).length;
      assert.ok(used === 0 || used === 5, `${used} Akuma α pieces`);
      if (used === 5) whole += 1;
    }
    assert.equal(whole, 1, "the whole Akuma α set is one of the results");
  });
});
