// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search-runner.js: run the form's search, and "Add more skills", and publish progress.
 *
 * UI edge. Turns the current form into a request (core/request-form.js),
 * hands it to the solver client (ui/solver-client.js: workers, checking,
 * cap, time limit), and writes progress into the session store as batches
 * arrive, so the Search and Results screens update live. The search state
 * keeps the request it ran, so "Add more skills" checks exactly that search
 * even if the form changed since. Each run has an id: a run that a newer
 * one replaced (or that was cancelled) never writes over the newer one's
 * state. Starting a search clears the previous "more skills" answers.
 *
 * Entry point:
 *   createSearchRunner({data, solver, session, gear}) -> {run(), cancel(), moreSkills()}
 *
 * Design: DOCS/PLAN.md §3.6 (stream results), §3.8, DOCS/IMPLEMENTATION.md M3b-M3c.
 */

import { formToRequest } from "../core/request-form.js";

export const RESULT_CAP = 500;
export const TIME_LIMIT_MS = 30_000;
export const MORE_SKILLS_TIME_LIMIT_MS = 20_000;
export const MORE_SKILLS_MAX_NODES = 50_000;

export const IDLE_MORE = Object.freeze({ status: "idle", items: [] });

/**
 * @param {{
 *   data: import('../core/types.js').GameData,
 *   solver: ReturnType<typeof import('./solver-client.js').createSolverClient>,
 *   session: any,
 *   gear: () => {talismans: import('../core/types.js').OwnedTalisman[], decorations: Record<string, number>},
 * }} deps
 */
export function createSearchRunner({ data, solver, session, gear }) {
  let current = 0;

  async function run() {
    const id = ++current;
    const form = session.get().form;
    const request = formToRequest(form, data, gear());
    const started = performance.now();
    const workers = solver.workerCount;
    /** @type {number | undefined} */
    let firstResultMs;
    /** @type {import('./search-status.js').SearchState['results']} */
    let results = [];
    session.update({ search: { status: "running", results, elapsedMs: 0, request, form, workers }, more: IDLE_MORE });
    const summary = await solver.search(request, {
      cap: RESULT_CAP,
      timeLimitMs: TIME_LIMIT_MS,
      onResults(batch) {
        if (id !== current) return;
        results = results.concat(batch);
        if (firstResultMs === undefined && results.length > 0) firstResultMs = performance.now() - started;
        session.update({ search: { status: "running", results, elapsedMs: performance.now() - started, request, form, workers, firstResultMs } });
      },
    });
    if (id !== current) return;
    session.update({ search: { status: summary.status, results: summary.results, elapsedMs: performance.now() - started, request, form, workers, firstResultMs } });
  }

  async function moreSkills() {
    const id = ++current;
    const { search } = session.get();
    if (!search.request || search.results.length === 0) return;
    session.update({ more: { status: "running", items: [] } });
    const outcome = await solver.moreSkills(
      search.request,
      search.results.map((/** @type {{build: unknown}} */ r) => r.build),
      { maxNodes: MORE_SKILLS_MAX_NODES, timeLimitMs: MORE_SKILLS_TIME_LIMIT_MS },
    );
    if (id !== current) return;
    session.update({ more: { status: outcome.status, items: outcome.items } });
  }

  return {
    run: () => run().catch((error) => console.error("search failed:", error)),
    cancel: () => solver.cancel(),
    moreSkills: () => moreSkills().catch((error) => console.error("more skills failed:", error)),
  };
}
