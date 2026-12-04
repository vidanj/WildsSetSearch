// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * worker-protocol.js: what a solver worker does with each message.
 *
 * Pure (no `self`, no timers): it takes a message and a `post` function, so
 * the same code runs inside a Web Worker (app/worker/solver-worker.js wires
 * it to postMessage) and in Node tests (with a fake post). Messages carry an
 * `id`, the search they belong to, so the client can ignore late replies
 * from a search it already finished.
 *
 * In:
 *   {type: "search", id, problem, branches, maxNodes}
 *       runs search() on these branches of a prepared Problem
 *   {type: "more-skills", id, core, names, request, found, candidates, maxNodes}
 *       loads the data (kept between messages, per game version) and runs
 *       moreSkills() for these candidate skills
 * Out:
 *   {type: "results", id, items}     class-level results; the first is sent
 *                                    at once (fast first result), then in
 *                                    batches of BATCH
 *   {type: "done", id, nodes, exhausted}
 *   {type: "more-skills", id, items}
 *   {type: "error", id, message}
 *
 * Cancelling is the client's job: it terminates the worker.
 *
 * Entry point: createWorkerHandler() -> handle(message, post)
 *
 * Design: DOCS/PLAN.md §3.6-3.7, DOCS/IMPLEMENTATION.md M2e.
 */

import { loadData } from "../data.js";
import { moreSkills } from "./more-skills.js";
import { search } from "./search.js";

export const BATCH = 32;

export function createWorkerHandler() {
  /** @type {{version: string, data: import('../types.js').GameData} | null} */
  let loaded = null;

  /**
   * @param {any} message
   * @param {(reply: object) => void} post
   */
  return function handle(message, post) {
    const id = message?.id;
    try {
      if (message?.type === "search") {
        /** @type {import('./search.js').ClassResult[]} */
        let batch = [];
        let sentFirst = false;
        const outcome = search(message.problem, {
          branches: message.branches,
          maxNodes: message.maxNodes ?? Infinity,
          onResult(result) {
            batch.push(result);
            if (!sentFirst || batch.length >= BATCH) {
              post({ type: "results", id, items: batch });
              batch = [];
              sentFirst = true;
            }
          },
        });
        if (batch.length) post({ type: "results", id, items: batch });
        post({ type: "done", id, nodes: outcome.nodes, exhausted: outcome.exhausted });
      } else if (message?.type === "more-skills") {
        if (!loaded || loaded.version !== message.core.gameVersion) {
          const { data, issues } = loadData(message.core, message.names);
          if (!data) throw new Error(`data did not load: ${issues.map((/** @type {any} */ i) => i.code).join(",")}`);
          loaded = { version: message.core.gameVersion, data };
        }
        const items = moreSkills(loaded.data, message.request, message.found, {
          candidates: message.candidates,
          maxNodes: message.maxNodes,
        });
        post({ type: "more-skills", id, items });
      } else {
        throw new Error(`unknown message type ${JSON.stringify(message?.type)}`);
      }
    } catch (error) {
      post({ type: "error", id, message: error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error) });
    }
  };
}
