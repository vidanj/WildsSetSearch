// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * parity-small-b.test.js: solver vs brute force, seeds 76-150 (4 requests each).
 *
 * Same contract as parity-small-a.test.js; a separate file so the two
 * halves run in parallel. Set PARITY_SEEDS=5000 for a long manual soak.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2d.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { runParity } from "./helpers/parity.js";

const extra = Number(process.env.PARITY_SEEDS ?? 0);

test("solver == brute force, seeds 76-150", () => {
  const start = 76 + Math.floor(extra / 2);
  const stats = runParity({ from: start, to: start + 74 + Math.ceil(extra / 2) });
  assert.ok(stats.withResults / stats.cases >= 0.3, `answers in ${stats.withResults} of ${stats.cases} cases (anti-vacuity)`);
  assert.ok(stats.pruned / stats.cases >= 0.2, `dominance pruned in ${stats.pruned} of ${stats.cases} cases (anti-vacuity)`);
});
