// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * solver-worker.js: the Web Worker entry for the solver.
 *
 * Edge module (the only file here that touches the worker global). It wires
 * incoming messages to core/solver/worker-protocol.js and replies with
 * postMessage; all the logic lives in that pure module, which the Node tests
 * exercise directly. Started by ui/solver-client.js as a module worker:
 *   new Worker(new URL("../worker/solver-worker.js", import.meta.url), {type: "module"})
 * Cancel and time limits are the client's job: it terminates this worker.
 *
 * Design: DOCS/PLAN.md §3.7 (several threads), DOCS/IMPLEMENTATION.md M2e.
 */

import { createWorkerHandler } from "../core/solver/worker-protocol.js";

const handle = createWorkerHandler();
const scope = /** @type {{onmessage: ((event: MessageEvent) => void) | null, postMessage: (message: unknown) => void}} */ (
  /** @type {unknown} */ (globalThis)
);
scope.onmessage = (event) => handle(event.data, (reply) => scope.postMessage(reply));
