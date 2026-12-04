// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * parity.js: run the solver against the brute force on generated cases.
 *
 * Test helper shared by the parity test files (split by seed range, because
 * node --test runs test files in parallel). For each seed: generate a
 * dataset, then several requests, and check the solver's contract:
 *   dominance off (bounds off, then on): results == brute force, exactly;
 *   dominance on (bounds on):            results == brute force restricted
 *                                         to the surviving candidates;
 *   always: no evaluateBuild mismatch, no duplicate key, search complete.
 * A failure message names the seed and request, which replays the case.
 *
 *   runParity({from, to, requests, sizes}) -> stats
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Contract", M2d parity tests).
 */

import assert from "node:assert/strict";

import { runLocal } from "../../app/core/solver/index.js";
import { bruteForce } from "./brute.js";
import { generateData, generateRequest } from "./gen.js";
import { mulberry32 } from "./prng.js";
import { restrictToSurvivors } from "./survivors.js";

const EXACT_FLAGS = [
  { dominance: false, bounds: false },
  { dominance: false, bounds: true },
];

/** @param {ReturnType<typeof runLocal>} out @param {string} label */
function keysOf(out, label) {
  assert.deepEqual(out.mismatches, [], `${label}: evaluateBuild rejected a solver result`);
  assert.deepEqual(out.duplicates, [], `${label}: duplicate result keys`);
  assert.equal(out.complete, true, `${label}: search did not complete`);
  return out.results.map((r) => r.key).sort();
}

/**
 * @param {{from: number, to: number, requests?: number}} range
 * @returns {{cases: number, withResults: number, pruned: number}}
 */
export function runParity({ from, to, requests = 4 }) {
  const stats = { cases: 0, withResults: 0, pruned: 0 };
  for (let seed = from; seed <= to; seed += 1) {
    const rand = mulberry32(seed);
    const { data } = generateData(rand);
    for (let r = 0; r < requests; r += 1) {
      const { request } = generateRequest(rand, data);
      const label = `seed ${seed} request ${r} ${JSON.stringify(request.skills)}`;
      const brute = bruteForce(data, request);
      for (const flags of EXACT_FLAGS) {
        assert.deepEqual(keysOf(runLocal(data, request, { flags }), `${label} ${JSON.stringify(flags)}`), brute, `${label} ${JSON.stringify(flags)}`);
      }
      const pruned = runLocal(data, request, { flags: { dominance: true, bounds: true } });
      const expected = restrictToSurvivors(data, request, brute);
      assert.deepEqual(keysOf(pruned, `${label} dominance`), expected, `${label} dominance on`);
      stats.cases += 1;
      if (brute.length > 0) stats.withResults += 1;
      if (pruned.stats && pruned.stats.pieceClasses < pruned.stats.pieces) stats.pruned += 1;
    }
  }
  return stats;
}
