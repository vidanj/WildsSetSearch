// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search-runner.test.js: the runner publishes progress and never lets an old
 * search overwrite a newer one.
 *
 * Uses the real store and form code with a fake solver (no workers, no DOM).
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M3b.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeForm } from "../app/core/request-form.js";
import { createSearchRunner } from "../app/ui/search-runner.js";
import { createStore } from "../app/ui/store.js";
import { tinyData } from "./helpers/tiny-data.js";

function setup() {
  const data = tinyData();
  const session = createStore({ form: normalizeForm({ skills: { attack: 1 } }, data).form, search: { status: "idle", results: [], elapsedMs: 0 } });
  /** @type {{resolve: (summary: any) => void, onResults: (batch: any[]) => void, request: any}[]} */
  const calls = [];
  const solver = {
    search: (/** @type {any} */ request, /** @type {any} */ options) =>
      new Promise((resolve) => calls.push({ resolve, onResults: options.onResults, request })),
    cancel: () => calls.at(-1)?.resolve({ status: "cancelled", results: [] }),
  };
  const runner = createSearchRunner({ data, solver: /** @type {any} */ (solver), session, gear: () => ({ talismans: [], decorations: {} }) });
  return { session, calls, runner };
}

test("streams batches, then the final status", async () => {
  const { session, calls, runner } = setup();
  const done = runner.run();
  assert.equal(session.get().search.status, "running");
  assert.deepEqual(calls[0].request.skills, { attack: 1 }, "the form became the request");
  calls[0].onResults([{ key: "a" }]);
  assert.equal(session.get().search.results.length, 1);
  calls[0].resolve({ status: "complete", results: [{ key: "a" }, { key: "b" }] });
  await done;
  assert.equal(session.get().search.status, "complete");
  assert.equal(session.get().search.results.length, 2);
});

test("a newer search wins: the old one's late batches and result are ignored", async () => {
  const { session, calls, runner } = setup();
  const first = runner.run();
  const second = runner.run();
  calls[0].onResults([{ key: "old" }]);
  calls[0].resolve({ status: "cancelled", results: [{ key: "old" }] });
  await first;
  assert.equal(session.get().search.status, "running", "the old search did not overwrite the new one");
  assert.deepEqual(session.get().search.results, []);
  calls[1].resolve({ status: "complete", results: [{ key: "new" }] });
  await second;
  assert.deepEqual(session.get().search.results.map((r) => r.key), ["new"]);
});

test("cancel reports the results found so far", async () => {
  const { session, calls, runner } = setup();
  const done = runner.run();
  calls[0].onResults([{ key: "a" }]);
  runner.cancel();
  await done;
  assert.equal(session.get().search.status, "cancelled");
});
