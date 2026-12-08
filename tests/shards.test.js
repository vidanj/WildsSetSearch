// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * shards.test.js: splitting the search across workers changes nothing.
 *
 * For generated cases and several worker counts: the branches from
 * makeBranches (full armor set branches included), run shard by shard, give
 * exactly the single-thread results, and no result appears in two shards.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2d (shards).
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { prepare } from "../app/core/solver/prepare.js";
import { assignBranches, makeBranches } from "../app/core/solver/shard.js";
import { generateData, generateRequest } from "./helpers/gen.js";
import { mulberry32 } from "./helpers/prng.js";

describe("shards", () => {
  test("union of shards == single run, no overlap (60 cases × 1/2/4 workers)", () => {
    let multiBranch = 0;
    let wholeBranches = 0;
    for (let seed = 501; seed <= 520; seed += 1) {
      const rand = mulberry32(seed);
      const { data } = generateData(rand, { pieces: [3, 5] });
      for (let r = 0; r < 3; r += 1) {
        const { request } = generateRequest(rand, data);
        const single = runLocal(data, request).results.map((x) => x.key).sort();
        const { problem } = prepare(data, request);
        assert.ok(problem);
        for (const workers of [1, 2, 4]) {
          const branches = makeBranches(problem, workers);
          if (branches.length > 1) multiBranch += 1;
          wholeBranches += branches.filter((b) => b.fullSet !== undefined).length;
          const shards = assignBranches(branches, workers);
          assert.equal(shards.flat().length, branches.length);
          const perShard = shards.map((list) => runLocal(data, request, { branches: list }).results.map((x) => x.key));
          const union = perShard.flat();
          assert.equal(new Set(union).size, union.length, `seed ${seed}: a result appears in two shards`);
          assert.deepEqual([...union].sort(), single, `seed ${seed} request ${r}, ${workers} workers`);
        }
      }
    }
    assert.ok(multiBranch > 100, "branches were actually split");
    assert.ok(wholeBranches > 0, "some cases have full armor set branches");
  });

  test("splits on the second part when there are too few branches per worker", () => {
    const rand = mulberry32(7);
    const { data } = generateData(rand);
    const { request } = generateRequest(rand, data);
    const { problem } = prepare(data, { ...request, talismans: { mode: "none", owned: [] } });
    assert.ok(problem);
    const firstOnly = problem.parts[0].classes.length;
    // Full armor sets add one branch each (per talisman), after the split ones.
    const all = makeBranches(problem, 4);
    const branches = all.filter((b) => b.fullSet === undefined);
    assert.deepEqual(all.slice(branches.length), problem.fullSets.map((_, fullSet) => ({ talisman: 0, prefix: [], fullSet })));
    if (firstOnly < 32 && problem.parts.length > 1) {
      assert.equal(branches.length, firstOnly * problem.parts[1].classes.length);
      assert.ok(branches.every((b) => b.prefix.length === 2));
    }
    assert.deepEqual(assignBranches([1, 2, 3, 4, 5].map((n) => ({ talisman: n, prefix: [] })), 2).map((l) => l.map((b) => b.talisman)), [[1, 3, 5], [2, 4]]);
  });
});
