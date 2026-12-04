// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search-runner.js: run the form's search and publish its progress.
 *
 * UI edge. Turns the current form into a request (core/request-form.js),
 * hands it to the solver client (ui/solver-client.js: workers, checking,
 * cap, time limit), and writes progress into the session store as batches
 * arrive, so the Search and Results screens update live. Each run has an
 * id: a run that a newer one replaced (or that was cancelled) never writes
 * over the newer one's state.
 *
 * Entry point: createSearchRunner({data, solver, session, gear}) -> {run(), cancel()}
 *
 * Design: DOCS/PLAN.md §3.6 (stream results), DOCS/IMPLEMENTATION.md M3b.
 */

import { formToRequest } from "../core/request-form.js";

export const RESULT_CAP = 500;
export const TIME_LIMIT_MS = 30_000;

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
    const request = formToRequest(session.get().form, data, gear());
    const started = performance.now();
    /** @type {import('./search-status.js').SearchState['results']} */
    let results = [];
    session.update({ search: { status: "running", results, elapsedMs: 0 } });
    const summary = await solver.search(request, {
      cap: RESULT_CAP,
      timeLimitMs: TIME_LIMIT_MS,
      onResults(batch) {
        if (id !== current) return;
        results = results.concat(batch);
        session.update({ search: { status: "running", results, elapsedMs: performance.now() - started } });
      },
    });
    if (id !== current) return;
    session.update({ search: { status: summary.status, results: summary.results, elapsedMs: performance.now() - started } });
  }

  return {
    run: () => run().catch((error) => console.error("search failed:", error)),
    cancel: () => solver.cancel(),
  };
}
