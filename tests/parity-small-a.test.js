// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * parity-small-a.test.js: solver vs brute force, seeds 1-75 (4 requests each).
 *
 * The contract (DOCS/IMPLEMENTATION.md M2): with dominance off the results
 * equal the brute force exactly, with bounds off and on; with dominance on
 * they equal the brute force restricted to the surviving candidates. Every
 * result also passes evaluateBuild. Split from parity-small-b so node --test
 * runs the halves in parallel. Set PARITY_SEEDS=5000 for a long manual soak.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2d.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { runParity } from "./helpers/parity.js";

const extra = Number(process.env.PARITY_SEEDS ?? 0);

test("solver == brute force, seeds 1-75", () => {
  const stats = runParity({ from: 1, to: 75 + Math.floor(extra / 2) });
  assert.ok(stats.withResults / stats.cases >= 0.3, `answers in ${stats.withResults} of ${stats.cases} cases (anti-vacuity)`);
  assert.ok(stats.pruned / stats.cases >= 0.2, `dominance pruned in ${stats.pruned} of ${stats.cases} cases (anti-vacuity)`);
});
