// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * solver-client.js: run searches on Web Workers and check every result.
 *
 * UI edge (workers and timers; no DOM). One search at a time:
 *   1. prepare() once on the main thread, then post only the small Problem
 *      to the workers (phones never hold several copies of the dataset);
 *   2. split the branches across workers (shard.js); each worker sends
 *      class-level results as it finds them;
 *   3. here, on the main thread: expand each class result into builds, run
 *      evaluateBuild on every build against the full data, drop duplicates,
 *      and count toward the cap. A build that fails evaluateBuild or misses
 *      a requested level is a solver bug: logged, recorded in `mismatches`,
 *      never shown;
 *   4. stop on: all workers done ("complete", or "incomplete" if a node
 *      budget ran out), the cap ("truncated"), the time limit ("timeout"),
 *      cancel() ("cancelled"), or a worker error ("error"). Stopping early
 *      terminates the workers; new ones start on the next search.
 * "Add more skills" (moreSkills) splits the candidate skills across workers.
 *
 * Workers come from an injected factory (`createWorker`), so Node tests run
 * this client with in-process fake workers (tests/solver-client.test.js).
 * The UI itself is tested by hand.
 *
 * Entry points:
 *   createSolverClient({data, coreDoc, namesDoc, createWorker, workerCount, log})
 *     -> {search(request, options), moreSkills(request, found, options), cancel(), dispose(), workerCount}
 *   defaultWorkerCount(navigator)
 *
 * Design: DOCS/PLAN.md §3.6-3.8, DOCS/IMPLEMENTATION.md M2 (Edges), M2e.
 */

import { evaluateBuild } from "../core/evaluate.js";
import { satisfies } from "../core/skills.js";
import { createFitter } from "../core/solver/decofit.js";
import { expandResult } from "../core/solver/expand.js";
import { evalOptionsFor } from "../core/solver/index.js";
import { prepare } from "../core/solver/prepare.js";
import { assignBranches, makeBranches } from "../core/solver/shard.js";

/** @typedef {import('../core/types.js').GameData} GameData */
/** @typedef {import('../core/types.js').SearchRequest} SearchRequest */
/** @typedef {import('../core/types.js').Build} Build */
/** @typedef {import('../core/types.js').Evaluation} Evaluation */

/**
 * The minimal worker interface the client uses (a Web Worker, or a test fake).
 * @typedef {object} WorkerLike
 * @property {((event: {data: any}) => void) | null} onmessage
 * @property {((event: unknown) => void) | null} [onerror]
 * @property {(message: unknown) => void} postMessage
 * @property {() => void} terminate
 */

/**
 * @typedef {object} SearchSummary
 * @property {'complete' | 'incomplete' | 'truncated' | 'timeout' | 'cancelled' | 'error' | 'invalid'} status
 * @property {import('../core/types.js').Issue[]} issues
 * @property {{key: string, build: Build, evaluation: Evaluation}[]} results
 * @property {{key: string, detail: unknown}[]} mismatches
 * @property {string[]} duplicates
 * @property {number} nodes
 * @property {object | null} stats
 */

/**
 * Workers to use: one per core minus one for the page, at most 4 on Android
 * (thermal limits) and 8 elsewhere, at least 1.
 * @param {{hardwareConcurrency?: number, userAgent?: string} | undefined} nav
 */
export function defaultWorkerCount(nav) {
  const cores = nav?.hardwareConcurrency ?? 2;
  const android = /Android/i.test(nav?.userAgent ?? "");
  return Math.max(1, Math.min(cores - 1, android ? 4 : 8));
}

/** @returns {() => WorkerLike} */
function browserWorkerFactory() {
  return () => /** @type {WorkerLike} */ (/** @type {unknown} */ (new Worker(new URL("../worker/solver-worker.js", import.meta.url), { type: "module" })));
}

/**
 * @param {{
 *   data: GameData,
 *   coreDoc?: unknown,
 *   namesDoc?: Record<string, unknown>,
 *   createWorker?: () => WorkerLike,
 *   workerCount?: number,
 *   log?: {error: (...args: unknown[]) => void},
 * }} options
 */
export function createSolverClient({ data, coreDoc, namesDoc, createWorker, workerCount, log = console }) {
  const spawn = createWorker ?? browserWorkerFactory();
  const count = workerCount ?? defaultWorkerCount(globalThis.navigator);
  /** @type {WorkerLike[]} */
  let pool = [];
  let nextId = 1;
  /** @type {{id: number, finish: (status: any) => void} | null} */
  let active = null;

  const ensure = (/** @type {number} */ n) => {
    while (pool.length < n) pool.push(spawn());
    return pool.slice(0, n);
  };
  const killAll = () => {
    for (const worker of pool) worker.terminate();
    pool = [];
  };

  /**
   * @param {Partial<SearchRequest>} rawRequest
   * @param {{cap?: number, timeLimitMs?: number, maxNodes?: number, flags?: {dominance?: boolean, bounds?: boolean}, onResults?: (batch: SearchSummary['results']) => void}} [options]
   * @returns {Promise<SearchSummary>}
   */
  function search(rawRequest, options = {}) {
    cancel();
    const cap = options.cap ?? 500;
    const onResults = options.onResults ?? (() => {});
    const { problem, request, issues } = prepare(data, rawRequest, options.flags);
    /** @type {SearchSummary} */
    const summary = { status: "complete", issues, results: [], mismatches: [], duplicates: [], nodes: 0, stats: problem?.stats ?? null };
    if (!problem) return Promise.resolve({ ...summary, status: "invalid" });
    const shards = assignBranches(makeBranches(problem, count), count).filter((shard) => shard.length > 0);
    if (shards.length === 0) return Promise.resolve(summary);

    const id = nextId++;
    const weaponFitter = createFitter(problem.weaponDecos, { maxSlotSize: problem.maxSlotSize });
    const evalOptions = evalOptionsFor(request);
    const seen = new Set();

    return new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      let done = 0;
      let exhausted = false;
      const workers = ensure(shards.length);
      const finish = (/** @type {SearchSummary['status']} */ status) => {
        if (active?.id !== id) return;
        active = null;
        clearTimeout(timer);
        for (const worker of workers) {
          worker.onmessage = null;
          if (worker.onerror !== undefined) worker.onerror = null;
        }
        if (status !== "complete" && status !== "incomplete") killAll();
        resolve({ ...summary, status });
      };
      active = { id, finish };

      /** @param {import('../core/solver/search.js').ClassResult[]} items @returns {boolean} false at the cap */
      const take = (items) => {
        /** @type {SearchSummary['results']} */
        const batch = [];
        let open = true;
        for (const classResult of items) {
          for (const { key, build } of expandResult(classResult, problem, request, weaponFitter)) {
            if (seen.has(key)) {
              summary.duplicates.push(key);
              log.error("solver: duplicate result", key);
              continue;
            }
            seen.add(key);
            const evaluation = evaluateBuild(build, data, evalOptions);
            const levels = Object.fromEntries(Object.entries(evaluation.skills).map(([skill, s]) => [skill, s.level]));
            if (!evaluation.ok || !satisfies(levels, request.skills)) {
              const detail = evaluation.ok ? { levels, wanted: request.skills } : evaluation.issues;
              summary.mismatches.push({ key, detail });
              log.error("solver: result failed evaluateBuild (solver bug), dropped", key, detail);
              continue;
            }
            const result = { key, build, evaluation };
            summary.results.push(result);
            batch.push(result);
            if (summary.results.length >= cap) {
              open = false;
              break;
            }
          }
          if (!open) break;
        }
        if (batch.length) onResults(batch);
        return open;
      };

      workers.forEach((worker, j) => {
        worker.onmessage = (event) => {
          const message = event.data;
          if (message?.id !== id || active?.id !== id) return;
          if (message.type === "results") {
            if (!take(message.items)) finish("truncated");
          } else if (message.type === "done") {
            summary.nodes += message.nodes;
            exhausted ||= message.exhausted;
            done += 1;
            if (done === shards.length) finish(exhausted ? "incomplete" : "complete");
          } else if (message.type === "error") {
            log.error("solver worker error:", message.message);
            finish("error");
          }
        };
        worker.onerror = (event) => {
          log.error("solver worker crashed:", event);
          finish("error");
        };
        worker.postMessage({ type: "search", id, problem, branches: shards[j], maxNodes: options.maxNodes });
      });
      timer = setTimeout(() => finish("timeout"), options.timeLimitMs ?? 30_000);
    });
  }

  /**
   * "Add more skills" for a finished search.
   * @param {Partial<SearchRequest>} rawRequest
   * @param {Build[]} found
   * @param {{candidates?: string[], maxNodes?: number, timeLimitMs?: number}} [options]
   * @returns {Promise<{status: 'complete' | 'timeout' | 'cancelled' | 'error', items: import('../core/solver/more-skills.js').MoreSkill[]}>}
   */
  function moreSkills(rawRequest, found, options = {}) {
    cancel();
    if (!coreDoc || !namesDoc) throw new Error("moreSkills needs coreDoc and namesDoc");
    const candidates = options.candidates ?? data.skills.map((s) => s.id);
    const chunks = assignBranches(/** @type {any} */ (candidates), count).filter((c) => c.length > 0);
    const id = nextId++;
    /** @type {import('../core/solver/more-skills.js').MoreSkill[]} */
    const items = [];
    return new Promise((resolve) => {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      let done = 0;
      const workers = ensure(chunks.length);
      const finish = (/** @type {'complete' | 'timeout' | 'cancelled' | 'error'} */ status) => {
        if (active?.id !== id) return;
        active = null;
        clearTimeout(timer);
        for (const worker of workers) worker.onmessage = null;
        if (status !== "complete") killAll();
        resolve({ status, items });
      };
      active = { id, finish };
      if (chunks.length === 0) {
        finish("complete");
        return;
      }
      workers.forEach((worker, j) => {
        worker.onmessage = (event) => {
          const message = event.data;
          if (message?.id !== id || active?.id !== id) return;
          if (message.type === "more-skills") {
            items.push(...message.items);
            done += 1;
            if (done === chunks.length) finish("complete");
          } else if (message.type === "error") {
            log.error("more-skills worker error:", message.message);
            finish("error");
          }
        };
        worker.postMessage({ type: "more-skills", id, core: coreDoc, names: namesDoc, request: rawRequest, found, candidates: chunks[j], maxNodes: options.maxNodes });
      });
      timer = setTimeout(() => finish("timeout"), options.timeLimitMs ?? 30_000);
    });
  }

  function cancel() {
    active?.finish("cancelled");
  }

  function dispose() {
    cancel();
    killAll();
  }

  return { search, moreSkills, cancel, dispose, workerCount: count };
}
