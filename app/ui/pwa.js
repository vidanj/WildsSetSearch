// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * pwa.js: service worker registration and the "update available" flow.
 *
 * UI edge (talks to navigator.serviceWorker). Renders nothing itself: the
 * caller decides how to show the update offer, so all text stays in i18n.
 *
 * Entry points:
 *   initPwa({ onUpdateReady })   registers ./sw.js; calls onUpdateReady(apply)
 *                                when a new version is installed and waiting
 *   getServiceWorkerVersion()    asks the active worker for its cache VERSION
 *
 * Update flow (DOCS/IMPLEMENTATION.md M0):
 *   1. A new sw.js installs in the background and waits (no skipWaiting).
 *   2. We offer the update whenever a worker is waiting while a controller
 *      exists (on load, or after updatefound).
 *   3. apply() posts SKIP_WAITING; the new worker activates.
 *   4. On controllerchange we reload once, but only after the user applied
 *      the update: clients.claim() on the very first visit also fires
 *      controllerchange, and that one must not reload.
 *   5. reg.update() runs at startup and whenever the app becomes visible, so
 *      an installed app that stays open still finds new versions.
 *
 * Paths are relative ("./sw.js", scope "./") so the app works under the
 * GitHub Pages subpath /WildsSetSearch/.
 *
 * Design: DOCS/PLAN.md §5 (PWA delivery and releases).
 */

/**
 * @typedef {object} PwaHooks
 * @property {(apply: () => void) => void} onUpdateReady
 *   Called when a new version is waiting. Calling apply() activates it and
 *   reloads the page.
 */

/**
 * Registers the service worker and wires the update flow.
 *
 * @param {PwaHooks} hooks
 * @returns {Promise<ServiceWorkerRegistration | null>} null when unsupported
 */
export async function initPwa(hooks) {
  if (!("serviceWorker" in navigator)) return null;
  const sw = navigator.serviceWorker;

  let userApplied = false;
  sw.addEventListener("controllerchange", () => {
    if (!userApplied) return;
    userApplied = false;
    location.reload();
  });

  const reg = await sw.register("./sw.js", { scope: "./", updateViaCache: "none" });

  /** @param {ServiceWorker} worker */
  const offer = (worker) =>
    hooks.onUpdateReady(() => {
      userApplied = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    });

  if (reg.waiting && sw.controller) offer(reg.waiting);

  reg.addEventListener("updatefound", () => {
    const incoming = reg.installing;
    if (!incoming) return;
    incoming.addEventListener("statechange", () => {
      if (incoming.state === "installed" && sw.controller) offer(incoming);
    });
  });

  const checkForUpdate = () => reg.update().catch(() => {});
  checkForUpdate();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdate();
  });

  return reg;
}

/**
 * Asks the active service worker for its cache VERSION.
 *
 * @param {number} [timeoutMs]
 * @returns {Promise<string | null>} null when there is no worker or no answer
 */
export async function getServiceWorkerVersion(timeoutMs = 3000) {
  if (!("serviceWorker" in navigator)) return null;
  /** @type {Promise<null>} */
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const reg = await Promise.race([navigator.serviceWorker.ready, timeout]);
  const worker = reg && reg.active;
  if (!worker) return null;

  /** @type {Promise<string | null>} */
  const answer = new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      const version = event.data && event.data.version;
      resolve(typeof version === "string" ? version : null);
    };
    worker.postMessage({ type: "GET_VERSION" }, [channel.port2]);
  });
  return Promise.race([answer, timeout]);
}
