// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * parity-medium.test.js: bigger datasets (5-6 pieces per part), no brute force.
 *
 * Too big for the brute force to be quick, so this checks the solver
 * against itself: with dominance on, the results must equal the dominance-
 * off results restricted to the surviving candidates (computed by the
 * test's own comparator). Bounds stay on in both runs; the small parity
 * tests already show bounds never change results. Size and count are set
 * by measurement: dominance-off runs here average thousands of results per
 * request, each checked by evaluateBuild, so 6-8 pieces per part took 40 s.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2d (parity-medium).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { generateData, generateRequest } from "./helpers/gen.js";
import { mulberry32 } from "./helpers/prng.js";
import { restrictToSurvivors } from "./helpers/survivors.js";

/** @param {ReturnType<typeof runLocal>} out @param {string} label */
function keysOf(out, label) {
  assert.deepEqual(out.mismatches, [], `${label}: evaluateBuild rejected a result`);
  assert.deepEqual(out.duplicates, [], `${label}: duplicate keys`);
  assert.equal(out.complete, true, `${label}: incomplete`);
  return out.results.map((r) => r.key).sort();
}

test("dominance on == dominance off ∩ survivors, 20 medium seeds × 3 requests", () => {
  let withResults = 0;
  let cases = 0;
  for (let seed = 1001; seed <= 1020; seed += 1) {
    const rand = mulberry32(seed);
    const { data } = generateData(rand, { pieces: [5, 6] });
    for (let r = 0; r < 3; r += 1) {
      const { request } = generateRequest(rand, data);
      const label = `medium seed ${seed} request ${r}`;
      const all = keysOf(runLocal(data, request, { flags: { dominance: false, bounds: true } }), label);
      const pruned = keysOf(runLocal(data, request, { flags: { dominance: true, bounds: true } }), `${label} dominance`);
      assert.deepEqual(pruned, restrictToSurvivors(data, request, all), label);
      cases += 1;
      if (all.length) withResults += 1;
    }
  }
  assert.ok(withResults / cases >= 0.3, `answers in ${withResults} of ${cases} cases`);
});
