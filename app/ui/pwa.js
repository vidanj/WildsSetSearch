// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * pwa.js: the offline copy (service worker), its updates, and app install.
 *
 * UI edge (talks to navigator.serviceWorker, window install events). Renders
 * nothing itself: the caller decides what to show, so all text stays in
 * i18n.
 *
 * Offline copy. The service worker is registered only when the caller says
 * so: after the person agreed to keep an offline copy, or because a copy
 * already exists (hasCopy). Its state is reported through onCopy whenever
 * it changes:
 *   unsupported  the browser has no service workers
 *   off          no copy, none being saved
 *   saving       files are being saved: done of total (sw.js reports them)
 *   failed       the save did not finish (for example a deploy that was only
 *                half-published); the browser tries again on the next start
 *   ready        saved; version is the copy's VERSION when the worker says
 * removeCopy() unregisters the worker and deletes this app's caches only
 * (names starting "wss-": the origin is shared with other apps).
 *
 * Update flow (DOCS/IMPLEMENTATION.md M0), unchanged:
 *   1. A new sw.js installs in the background and waits (no skipWaiting).
 *   2. We offer the update whenever a worker is waiting while a controller
 *      exists (on load, or after updatefound).
 *   3. apply() posts SKIP_WAITING; the new worker activates.
 *   4. On controllerchange we reload once, but only after the person applied
 *      the update: clients.claim() on a first save also fires
 *      controllerchange, and that one must not reload.
 *   5. reg.update() runs at start and whenever the app becomes visible, so
 *      an installed app that stays open still finds new versions.
 *
 * Install. Chrome and Edge fire beforeinstallprompt when they would let the
 * app be installed; it is kept (which also hides Chrome's own install bar)
 * and onInstallable(true) is called, so the app can offer its own button.
 * install() shows the browser's prompt. Other browsers never fire it, so
 * nothing is offered there. onInstallStarted is called once, when the person
 * accepts our prompt or the browser reports the app installed (from any of
 * its own menus too). On Android that report comes when the dialog is
 * accepted, before the phone has built and checked the app, and nothing
 * reports the end; so the caller can only say what happens next, not show
 * progress (https://web.dev/learn/pwa/detection).
 *
 * Paths are relative ("./sw.js", scope "./") so the app works under the
 * GitHub Pages subpath /WildsSetSearch/.
 *
 * Entry points:
 *   createPwa({onCopy, onUpdateReady, onInstallable, onInstallStarted})
 *     -> {hasCopy(), saveCopy(), removeCopy(), install(), copy()}
 *   runningInstalled() -> boolean   the page runs as the installed app (its own window)
 *
 * Design: DOCS/PLAN.md §5 (PWA delivery and releases), DOCS/IMPLEMENTATION.md M0, M4a, M4c.
 */

/**
 * @typedef {object} OfflineCopy
 * @property {'unsupported' | 'off' | 'saving' | 'failed' | 'ready'} state
 * @property {number} done   files saved so far (while saving)
 * @property {number} total  files in the copy (0 until known)
 * @property {string | null} version
 */

/**
 * @typedef {object} PwaHooks
 * @property {(copy: OfflineCopy) => void} onCopy  the offline copy's state changed
 * @property {(apply: () => void) => void} onUpdateReady  a new version is waiting; apply() activates it and reloads
 * @property {(available: boolean) => void} onInstallable  whether install() can show the browser's prompt
 * @property {() => void} onInstallStarted  the install was accepted (once per visit)
 */

const CACHE_PREFIX = "wss-";

/** Whether this page runs as the installed app (display: standalone), not in a browser tab. */
export function runningInstalled() {
  return typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches;
}

/**
 * The install event can fire early in the page's life, before createPwa runs
 * (main.js first loads the language), so it is caught as soon as this module
 * loads and handed over later.
 * @type {any}
 */
let installPrompt = null;
/** @type {(available: boolean) => void} */
let onInstallable = () => {};
/** @type {() => void} */
let onInstallStarted = () => {};
let installStartedReported = false;
const reportInstallStarted = () => {
  if (installStartedReported) return;
  installStartedReported = true;
  onInstallStarted();
};
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    onInstallable(true);
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    onInstallable(false);
    reportInstallStarted();
  });
}

/** @param {PwaHooks} hooks */
export function createPwa(hooks) {
  const supported = "serviceWorker" in navigator;
  /** @type {OfflineCopy} */
  let copy = { state: supported ? "off" : "unsupported", done: 0, total: 0, version: null };
  /** @param {Partial<OfflineCopy>} changes */
  const report = (changes) => {
    copy = { ...copy, ...changes };
    hooks.onCopy(copy);
  };

  onInstallable = hooks.onInstallable;
  onInstallStarted = hooks.onInstallStarted;
  if (installPrompt) queueMicrotask(() => hooks.onInstallable(true));

  let started = false;
  let wired = false;
  let userApplied = false;

  /** @returns {Promise<ServiceWorkerRegistration | null>} */
  async function registration() {
    if (!supported) return null;
    try {
      return (await navigator.serviceWorker.getRegistration("./")) ?? null;
    } catch {
      return null;
    }
  }

  /** Whether this device already has an offline copy (or one being saved). */
  async function hasCopy() {
    return (await registration()) !== null;
  }

  /** Registers the worker (saving the copy if it is not there yet) and follows it. */
  async function saveCopy() {
    if (!supported || started) return;
    started = true;
    const sw = navigator.serviceWorker;

    if (!wired) {
      wired = true;
      sw.addEventListener("message", (event) => {
        const data = event.data;
        if (data && data.type === "PRECACHE_PROGRESS" && copy.state !== "ready") report({ state: "saving", done: data.done, total: data.total });
      });
      sw.startMessages();
      sw.addEventListener("controllerchange", () => {
        if (!userApplied) return;
        userApplied = false;
        location.reload();
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") registration().then((reg) => reg?.update().catch(() => {}));
      });
    }

    let reg;
    try {
      reg = await sw.register("./sw.js", { scope: "./", updateViaCache: "none" });
    } catch {
      started = false;
      report({ state: "failed" });
      return;
    }

    if (!reg.active) {
      report({ state: "saving" });
      const first = reg.installing ?? reg.waiting;
      first?.addEventListener("statechange", () => {
        if (first.state === "redundant" && !reg.active) {
          started = false; // saveCopy() may try again
          report({ state: "failed" });
        }
      });
    }
    whenActive(reg).then(async (worker) => report({ state: "ready", version: await askVersion(worker) }));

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

    reg.update().catch(() => {});
  }

  /** Unregisters the worker and deletes this app's caches. */
  async function removeCopy() {
    const reg = await registration();
    await reg?.unregister();
    if (typeof caches !== "undefined") {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => caches.delete(name)));
    }
    started = false;
    report({ state: supported ? "off" : "unsupported", done: 0, total: 0, version: null });
  }

  /** Shows the browser's install prompt. @returns {Promise<boolean>} true when installed */
  async function install() {
    if (!installPrompt) return false;
    const prompt = installPrompt;
    installPrompt = null;
    hooks.onInstallable(false);
    prompt.prompt();
    const choice = await prompt.userChoice;
    const accepted = choice?.outcome === "accepted";
    if (accepted) reportInstallStarted();
    return accepted;
  }

  return { hasCopy, saveCopy, removeCopy, install, copy: () => copy };
}

/**
 * Resolves with the registration's active worker, now or once it activates.
 * (navigator.serviceWorker.ready is not used: after removeCopy it can still
 * hold the removed registration.)
 * @param {ServiceWorkerRegistration} reg
 * @returns {Promise<ServiceWorker>}
 */
function whenActive(reg) {
  return new Promise((resolve) => {
    if (reg.active) {
      resolve(reg.active);
      return;
    }
    const worker = reg.installing ?? reg.waiting;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve(worker);
    });
  });
}

/**
 * Asks a service worker for its cache VERSION.
 *
 * @param {ServiceWorker} worker
 * @param {number} [timeoutMs]
 * @returns {Promise<string | null>} null when there is no answer
 */
async function askVersion(worker, timeoutMs = 3000) {
  /** @type {Promise<null>} */
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs));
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
