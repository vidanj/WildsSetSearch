// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * more-skills.test.js: "Add more skills" against the brute force.
 *
 * For generated cases, every candidate skill's answer must match the brute
 * force on request + that skill: "yes" exactly when it has an answer, and
 * never "unknown" (no node budget here). Also checks that each shortcut
 * (found, spare-slots, nothing) is actually used, and a real-data smoke test.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2 ("Add more skills"), M2e.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { moreSkills } from "../app/core/solver/more-skills.js";
import { bruteForce } from "./helpers/brute.js";
import { generateData, generateRequest } from "./helpers/gen.js";
import { mulberry32 } from "./helpers/prng.js";
import { realData } from "./helpers/real-data.js";

describe("moreSkills", () => {
  test("agrees with the brute force on 40 seeds × 2 requests, using every shortcut", () => {
    /** @type {Record<string, number>} */
    const how = {};
    let checked = 0;
    for (let seed = 2001; seed <= 2040; seed += 1) {
      const rand = mulberry32(seed);
      const { data } = generateData(rand);
      for (let r = 0; r < 2; r += 1) {
        const { request } = generateRequest(rand, data);
        const found = runLocal(data, request).results.map((x) => x.build);
        for (const item of moreSkills(data, request, found, { maxNodes: Infinity })) {
          const label = `seed ${seed} request ${r}: ${item.skill} at ${item.level} (${item.how})`;
          assert.notEqual(item.status, "unknown", label);
          const brute = bruteForce(data, { ...request, skills: { ...request.skills, [item.skill]: item.level } });
          assert.equal(item.status === "yes", brute.length > 0, label);
          how[item.how] = (how[item.how] ?? 0) + 1;
          checked += 1;
        }
      }
    }
    for (const shortcut of ["found", "spare-slots", "nothing", "search"]) {
      assert.ok((how[shortcut] ?? 0) > 0, `shortcut "${shortcut}" was used (${JSON.stringify(how)})`);
    }
    assert.ok(checked > 500, `${checked} candidate answers checked`);
  });

  test("candidates at max are skipped; requested skills are tried one level higher", () => {
    const rand = mulberry32(5);
    const { data } = generateData(rand);
    const skill = data.skills.find((s) => s.kind === "armor" && s.max >= 2);
    assert.ok(skill);
    const items = moreSkills(data, { skills: { [skill.id]: 1 } }, [], { candidates: [skill.id] });
    assert.deepEqual(items.map((i) => [i.skill, i.level]), [[skill.id, 2]]);
    assert.deepEqual(moreSkills(data, { skills: { [skill.id]: skill.max } }, [], { candidates: [skill.id] }), []);
  });

  test("a node budget that runs out answers 'unknown', never 'no'", () => {
    const data = realData();
    const request = { skills: { "peak-performance": 5, agitator: 5, burst: 5 }, talismans: { mode: /** @type {const} */ ("craftable"), owned: [] } };
    const items = moreSkills(data, request, [], { candidates: ["weakness-exploit"], maxNodes: 1 });
    assert.deepEqual(items.map((i) => [i.status, i.how]), [["unknown", "budget"]]);
  });

  test("real data smoke: a few candidates resolve quickly", () => {
    const data = realData();
    const request = { skills: { gogmapocalypse: 2, "peak-performance": 3 }, weapon: { slots: [3, 2, 1], skills: [] } };
    const found = runLocal(data, request, { cap: 50 }).results.map((x) => x.build);
    const items = moreSkills(data, request, found, { candidates: ["agitator", "attack-boost", "scaling-prowess", "gore-magalas-tyranny"] });
    assert.equal(items.length, 4);
    assert.ok(items.every((i) => i.status !== "unknown"), JSON.stringify(items));
  });
});
