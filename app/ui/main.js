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
 *   4. restore the saved search form, My gear and the saved searches and
 *      sets (all checked against the current data, once per page load),
 *      start the solver client, build the shell and start the router;
 *   5. start the service worker update flow (once per page load).
 * Changing the language in Settings runs steps 2-4 again in place (the
 * names of skills and armor change with it); changing the theme only
 * switches the theme attribute. Holds no game rules and no user-visible
 * text: every string comes from i18n.
 *
 * Design: DOCS/PLAN.md §4 (UI), §5 (PWA), DOCS/IMPLEMENTATION.md M3a, M3d, M3e.
 */

import { DEFAULT_FORM, formToStore, normalizeForm } from "../core/request-form.js";
import { EMPTY_SAVED, readSaved, savedToStore } from "../core/saved.js";
import { EMPTY_GEAR, gearToStore, readGear } from "../core/userdata.js";
import { SUPPORTED_LOCALES, createT, pickLocale } from "../i18n/i18n.js";
import { loadGameData } from "./data-loader.js";
import { getServiceWorkerVersion, initPwa } from "./pwa.js";
import { startRouter } from "./router.js";
import { renderError } from "./screens/error.js";
import { IDLE_MORE, createSearchRunner } from "./search-runner.js";
import { createShell } from "./shell.js";
import { createSolverClient } from "./solver-client.js";
import { createStorage, loadSettings, saveSettings } from "./storage.js";
import { createStore } from "./store.js";

/** @typedef {import('../core/userdata.js').Settings} Settings */

const storage = createStorage();
/** @type {ReturnType<typeof createShell> | null} */
let shell = null;
/** @type {(() => void) | null} */
let stopRouter = null;
/** @type {Promise<string | null> | null} */
let cacheVersion = null;
/** @type {ReturnType<typeof createSolverClient> | null} */
let solver = null;

/**
 * What the screens share for the whole page visit: the search form, the
 * current search, My gear and the saved searches and sets (each with how
 * many stored items the current data could not read). It outlives a
 * language switch (which rebuilds the screens).
 */
const session = createStore({
  form: /** @type {import('../core/request-form.js').SearchForm} */ (structuredClone(DEFAULT_FORM)),
  search: /** @type {import('./search-status.js').SearchState} */ ({ status: "idle", results: [], elapsedMs: 0 }),
  more: /** @type {{status: string, items: import('../core/solver/more-skills.js').MoreSkill[]}} */ (IDLE_MORE),
  view: { sort: "defense-max" },
  gear: /** @type {import('./shell.js').Gear} */ (EMPTY_GEAR),
  gearSkipped: 0,
  saved: /** @type {import('../core/saved.js').Saved} */ (EMPTY_SAVED),
  savedSkipped: 0,
});
let restored = false;

/** What My gear holds now. */
const gear = () => session.get().gear;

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
  const loaded = await loadGameData(locale, SUPPORTED_LOCALES);
  if (!loaded.ok) {
    stopRouter?.();
    shell = null;
    renderError(root, { t, code: loaded.code, detail: loaded.detail, storage });
    return;
  }

  if (!restored) {
    const storedGear = readGear(storage.get("gear"), loaded.data);
    const storedSaved = readSaved(storage.get("saved"), loaded.data);
    session.update({
      form: normalizeForm(storage.get("search-form"), loaded.data).form,
      gear: storedGear.gear,
      gearSkipped: storedGear.skipped,
      saved: storedSaved.saved,
      savedSkipped: storedSaved.skipped,
    });
    restored = true;
  }
  solver?.dispose();
  solver = createSolverClient({ data: loaded.data, coreDoc: loaded.coreDoc, namesDoc: loaded.namesDoc });
  const runner = createSearchRunner({ data: loaded.data, solver, session, gear });

  /** @type {import('./shell.js').ScreenContext} */
  const ctx = {
    t,
    locale,
    settings,
    data: loaded.data,
    names: loaded.namesDoc[locale],
    otherNames: loaded.otherNames,
    manifest: loaded.manifest,
    session,
    gear,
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
      setForm(form) {
        session.update({ form });
        storage.set("search-form", formToStore(form));
      },
      runSearch: () => runner.run(),
      cancelSearch: () => runner.cancel(),
      findMoreSkills: () => runner.moreSkills(),
      setGear(next) {
        const ok = storage.set("gear", gearToStore(next));
        // Once saved, items the data could not read are gone from storage too.
        session.update(ok ? { gear: next, gearSkipped: 0 } : { gear: next });
        return ok;
      },
      setSaved(next) {
        const ok = storage.set("saved", savedToStore(next));
        session.update(ok ? { saved: next, savedSkipped: 0 } : { saved: next });
        return ok;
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
