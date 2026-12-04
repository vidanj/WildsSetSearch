// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * solver-client.test.js: the worker protocol and the solver client, in Node.
 *
 * FakeWorker runs the real worker protocol (core/solver/worker-protocol.js)
 * in-process: messages are structured-cloned (as postMessage does) and
 * delivered asynchronously, and terminate() drops any reply still in
 * flight. That makes the client's own logic testable without a browser
 * (CLAUDE.md: no browser automation). Covers: sharded results equal
 * runLocal, the cap, cancel, the time limit, invalid requests, worker
 * errors, results that fail evaluateBuild are dropped and recorded, and
 * "Add more skills" through workers.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2e.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { moreSkills } from "../app/core/solver/more-skills.js";
import { prepare } from "../app/core/solver/prepare.js";
import { BATCH, createWorkerHandler } from "../app/core/solver/worker-protocol.js";
import { createSolverClient, defaultWorkerCount } from "../app/ui/solver-client.js";
import { generateData, generateRequest } from "./helpers/gen.js";
import { mulberry32 } from "./helpers/prng.js";
import { readDataset, realData } from "./helpers/real-data.js";
import { tinyData } from "./helpers/tiny-data.js";

const later = (/** @type {() => void} */ fn) => setTimeout(fn, 0);

class FakeWorker {
  /** @param {(message: any, post: (reply: any) => void) => void} [handle] */
  constructor(handle = createWorkerHandler()) {
    this.handle = handle;
    /** @type {((event: {data: any}) => void) | null} */
    this.onmessage = null;
    /** @type {((event: unknown) => void) | null} */
    this.onerror = null;
    this.terminated = false;
  }
  /** @param {unknown} message */
  postMessage(message) {
    const copy = structuredClone(message);
    later(() => {
      if (this.terminated) return;
      this.handle(copy, (reply) => {
        const data = structuredClone(reply);
        later(() => !this.terminated && this.onmessage?.({ data }));
      });
    });
  }
  terminate() {
    this.terminated = true;
  }
}

const quiet = { error() {} };
/** @param {import('../app/core/types.js').GameData} data @param {object} [extra] */
const clientFor = (data, extra = {}) => createSolverClient({ data, createWorker: () => new FakeWorker(), workerCount: 3, log: quiet, ...extra });
const keys = (/** @type {{key: string}[]} */ results) => results.map((r) => r.key).sort();

describe("worker protocol", () => {
  test("sends the first result at once, then batches, then done", () => {
    const data = realData();
    const { problem } = prepare(data, { skills: { "peak-performance": 3 }, weapon: { slots: [3, 2, 1], skills: [] } });
    assert.ok(problem);
    /** @type {any[]} */
    const posts = [];
    createWorkerHandler()({ type: "search", id: 7, problem, branches: undefined }, (m) => posts.push(m));
    const results = posts.filter((m) => m.type === "results");
    assert.ok(results.length >= 2);
    assert.equal(results[0].items.length, 1, "first result alone, for a fast first paint");
    assert.ok(results.slice(1, -1).every((m) => m.items.length === BATCH));
    assert.deepEqual(posts.at(-1).type, "done");
    assert.ok(posts.every((m) => m.id === 7));
  });

  test("unknown messages and failures come back as errors", () => {
    /** @type {any[]} */
    const posts = [];
    createWorkerHandler()({ type: "nope", id: 1 }, (m) => posts.push(m));
    assert.equal(posts[0].type, "error");
  });
});

describe("solver client", () => {
  test("sharded results equal runLocal (generated cases)", async () => {
    for (let seed = 3001; seed <= 3012; seed += 1) {
      const rand = mulberry32(seed);
      const { data } = generateData(rand, { pieces: [3, 4] });
      const { request } = generateRequest(rand, data);
      const summary = await clientFor(data).search(request, { cap: Infinity });
      assert.equal(summary.status, "complete", `seed ${seed}`);
      assert.deepEqual(summary.mismatches, []);
      assert.deepEqual(keys(summary.results), keys(runLocal(data, request).results), `seed ${seed}`);
    }
  });

  test("real data: the cap truncates and streams batches", async () => {
    const data = realData();
    /** @type {number[]} */
    const batches = [];
    const summary = await clientFor(data).search(
      { skills: { "peak-performance": 3 }, weapon: { slots: [3, 2, 1], skills: [] } },
      { cap: 100, onResults: (batch) => batches.push(batch.length) },
    );
    assert.equal(summary.status, "truncated");
    assert.equal(summary.results.length, 100);
    assert.equal(batches.reduce((a, b) => a + b, 0), 100);
    assert.deepEqual(summary.mismatches, []);
  });

  test("cancel, time limit, invalid request, worker error", async () => {
    const data = tinyData();
    const ask = { skills: { attack: 3 } };

    const client = clientFor(data);
    const pending = client.search(ask);
    client.cancel();
    assert.equal((await pending).status, "cancelled");

    const silent = createSolverClient({ data, createWorker: () => new FakeWorker(() => {}), workerCount: 2, log: quiet });
    assert.equal((await silent.search(ask, { timeLimitMs: 20 })).status, "timeout");

    assert.equal((await clientFor(data).search({ skills: {} })).status, "invalid");

    const broken = createSolverClient({
      data,
      createWorker: () => new FakeWorker((m, post) => post({ type: "error", id: m.id, message: "boom" })),
      workerCount: 1,
      log: quiet,
    });
    assert.equal((await broken.search(ask)).status, "error");
  });

  test("a result that fails evaluateBuild is recorded and never shown", async () => {
    const data = tinyData();
    // guard 2 needs a guard-jewel; this lying worker reports the set with no decorations.
    const liar = (/** @type {any} */ m, /** @type {(r: any) => void} */ post) => {
      post({ type: "results", id: m.id, items: [{ talisman: 0, classes: m.problem.parts.map(() => 0), plan: [] }] });
      post({ type: "done", id: m.id, nodes: 1, exhausted: false });
    };
    const client = createSolverClient({ data, createWorker: () => new FakeWorker(liar), workerCount: 1, log: quiet });
    const summary = await client.search({ skills: { guard: 2 } });
    assert.deepEqual(summary.results, []);
    assert.equal(summary.mismatches.length, 1);
  });

  test("add more skills through workers equals the direct call", async () => {
    const { core, names } = readDataset();
    const data = realData();
    const request = { skills: { gogmapocalypse: 2, "peak-performance": 3 }, weapon: { slots: [3, 2, 1], skills: [] } };
    const found = runLocal(data, request, { cap: 30 }).results.map((x) => x.build);
    const candidates = ["agitator", "attack-boost", "scaling-prowess", "burst", "constitution"];
    const client = createSolverClient({ data, coreDoc: core, namesDoc: { en: names.en }, createWorker: () => new FakeWorker(), workerCount: 2, log: quiet });
    const viaWorkers = await client.moreSkills(request, found, { candidates });
    assert.equal(viaWorkers.status, "complete");
    const sort = (/** @type {any[]} */ items) => [...items].sort((a, b) => (a.skill < b.skill ? -1 : 1));
    assert.deepEqual(sort(viaWorkers.items), sort(moreSkills(data, request, found, { candidates })));
  });

  test("worker count: cores minus one, at most 4 on Android", () => {
    assert.equal(defaultWorkerCount({ hardwareConcurrency: 8, userAgent: "Windows" }), 7);
    assert.equal(defaultWorkerCount({ hardwareConcurrency: 8, userAgent: "Linux; Android 14" }), 4);
    assert.equal(defaultWorkerCount({ hardwareConcurrency: 1 }), 1);
    assert.equal(defaultWorkerCount(undefined), 1);
  });
});
