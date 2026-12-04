// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * main.js: app bootstrap.
 *
 * UI edge, the single entry point. Order of work:
 *   1. read saved settings (ui/storage.js + core/userdata.js) and apply the
 *      theme at once, so the first paint already has the right colors;
 *   2. pick the language (saved choice, or the device's) and load its strings;
 *   3. load and validate the game data (ui/data-loader.js); on failure show
 *      the error screen instead of the app;
 *   4. build the shell and start the router;
 *   5. start the service worker update flow (once per page load).
 * Changing the language in Settings runs steps 2-4 again in place (the
 * names of skills and armor change with it); changing the theme only
 * switches the theme attribute. Holds no game rules and no user-visible
 * text: every string comes from i18n.
 *
 * Design: DOCS/PLAN.md §4 (UI), §5 (PWA), DOCS/IMPLEMENTATION.md M3a.
 */

import { SUPPORTED_LOCALES, createT, pickLocale } from "../i18n/i18n.js";
import { loadGameData } from "./data-loader.js";
import { getServiceWorkerVersion, initPwa } from "./pwa.js";
import { startRouter } from "./router.js";
import { renderError } from "./screens/error.js";
import { createShell } from "./shell.js";
import { createStorage, loadSettings, saveSettings } from "./storage.js";

/** @typedef {import('../core/userdata.js').Settings} Settings */

const storage = createStorage();
/** @type {ReturnType<typeof createShell> | null} */
let shell = null;
/** @type {(() => void) | null} */
let stopRouter = null;
/** @type {Promise<string | null> | null} */
let cacheVersion = null;

/** @param {Settings['theme']} theme */
function applyTheme(theme) {
  if (theme === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
}

/** @param {Settings['locale']} preference */
function resolveLocale(preference) {
  if (preference !== "auto") return preference;
  const languages = navigator.languages && navigator.languages.length > 0 ? navigator.languages : [navigator.language];
  return pickLocale(languages, SUPPORTED_LOCALES);
}

/** @param {string} locale @returns {Promise<Record<string, string>>} */
async function loadStrings(locale) {
  const response = await fetch(new URL(`../i18n/strings.${locale}.json`, import.meta.url));
  if (!response.ok) throw new Error(`strings.${locale}.json: HTTP ${response.status}`);
  return response.json();
}

function startPwaOnce() {
  if (cacheVersion) return;
  initPwa({ onUpdateReady: (apply) => shell?.showUpdate(apply) }).catch((error) => console.error("service worker:", error));
  cacheVersion = getServiceWorkerVersion();
}

/** @param {Settings | null} [override]  settings just chosen (they may not be saveable) */
async function boot(override = null) {
  const saved = loadSettings(storage);
  /** @type {Settings} */
  let settings = override ?? saved.settings;
  applyTheme(settings.theme);

  const locale = resolveLocale(settings.locale);
  const t = createT(await loadStrings(locale));
  document.documentElement.lang = locale;
  document.title = t("app.title");

  const root = document.getElementById("app");
  if (!root) throw new Error("index.html is missing #app");

  startPwaOnce();
  const loaded = await loadGameData(locale);
  if (!loaded.ok) {
    stopRouter?.();
    shell = null;
    renderError(root, { t, code: loaded.code, detail: loaded.detail, storage });
    return;
  }

  /** @type {import('./shell.js').ScreenContext} */
  const ctx = {
    t,
    locale,
    settings,
    data: loaded.data,
    manifest: loaded.manifest,
    cacheVersion: /** @type {Promise<string | null>} */ (cacheVersion),
    storagePersistent: storage.persistent,
    actions: {
      updateSettings(changes) {
        const next = { ...settings, ...changes };
        if (saved.writable) saveSettings(storage, next);
        if (resolveLocale(next.locale) !== locale) {
          boot(next).catch(fail);
          return;
        }
        settings = next;
        ctx.settings = next;
        applyTheme(next.theme);
      },
    },
  };

  shell = createShell(root, ctx);
  stopRouter?.();
  stopRouter = startRouter((route) => shell?.show(route));
}

/** @param {unknown} error */
function fail(error) {
  console.error("Wilds Set Search failed to start:", error);
}

boot().catch(fail);
