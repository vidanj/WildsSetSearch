// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * main.js: app bootstrap.
 *
 * UI edge, the single entry point. Order of work:
 *   1. read saved settings (ui/storage.js + core/userdata.js) and apply the
 *      theme at once, so the first paint already has the right colors;
 *   2. pick the language (saved choice, or the device's) and load its strings;
 *      then check the browser (ui/support.js): one that is too old gets the
 *      "update your browser" screen instead of an app that breaks halfway;
 *   3. load and validate the game data (ui/data-loader.js), saying each step
 *      on the start-up screen (screens/loading.js); on failure show the
 *      error screen instead of the app;
 *   4. restore the saved search form, My gear and the saved searches and
 *      sets (all checked against the current data, once per page load),
 *      start the solver client, build the shell and start the router;
 *   5. the offline copy (ui/pwa.js, once per page load): kept and updated
 *      when it exists or the person agreed before ("offline-choice" in
 *      storage); otherwise, unless they said "Not now", a banner asks
 *      whether to keep one, stating its size (offline.json). A save started
 *      from that question shows its progress and outcome in the banner,
 *      with a one-time "Install app" offer when the browser allows it.
 *      Once an install is accepted, a banner says what happens next (on a
 *      phone, Google Play may check the app first), because neither the
 *      browser nor the app shows anything until the phone is done.
 *      Installing turns the offline copy on: an accepted install saves it,
 *      and the installed app saves it on its own when it is missing, since
 *      an installed app without it cannot open offline. If the person
 *      removes it inside the installed app, that is remembered
 *      ("offline-removed-installed") and every launch shows a warning
 *      instead of saving it again.
 * Saving gear or saved items marks them as not yet in a backup (the export
 * reminder) and, the first time, asks the browser to keep the app's storage
 * (ui/storage.js requestPersistence). This module must not use what
 * support.js checks before that check runs (hence the JSON copy of
 * DEFAULT_FORM below).
 * Changing the language in Settings runs steps 2-4 again in place (the
 * names of skills and armor change with it); changing the theme only
 * switches the theme attribute. Holds no game rules and no user-visible
 * text: every string comes from i18n.
 *
 * Design: DOCS/PLAN.md §4 (UI), §5 (PWA), DOCS/IMPLEMENTATION.md M3a, M3d, M3e, M4a, M4c.
 */

import { DEFAULT_FORM, formToStore, normalizeForm } from "../core/request-form.js";
import { EMPTY_SAVED, readSaved, savedToStore } from "../core/saved.js";
import { EMPTY_GEAR, backupStateToStore, gearToStore, readBackupState, readGear } from "../core/userdata.js";
import { SUPPORTED_LOCALES, createT, pickLocale } from "../i18n/i18n.js";
import { loadGameData } from "./data-loader.js";
import { createPwa, runningInstalled } from "./pwa.js";
import { startRouter } from "./router.js";
import { renderError } from "./screens/error.js";
import { renderLoading } from "./screens/loading.js";
import { IDLE_MORE, createSearchRunner } from "./search-runner.js";
import { createShell } from "./shell.js";
import { createSolverClient } from "./solver-client.js";
import { createStorage, isPersisted, loadSettings, requestPersistence, saveSettings } from "./storage.js";
import { createStore } from "./store.js";
import { UNSUPPORTED_CODE, missingFeatures } from "./support.js";

/** @typedef {import('../core/userdata.js').Settings} Settings */

const storage = createStorage();
/** @type {ReturnType<typeof createShell> | null} */
let shell = null;
/** @type {(() => void) | null} */
let stopRouter = null;
/** @type {ReturnType<typeof createSolverClient> | null} */
let solver = null;
/** The current language and its lookup, for messages that arrive between screens. */
/** @type {((key: string, params?: Record<string, string | number>) => string) | null} */
let currentT = null;
let currentLocale = "en";
let askedPersistence = false;
/** @type {ReturnType<typeof createPwa> | null} */
let pwa = null;
/** The offline-copy question waits for the shell to exist. */
let offerPending = false;
/** A save started by the person in this visit: the banner follows it. */
let followSave = false;
/** The last progress step shown (quarters), so the banner does not change on every file. */
let bannerStep = -1;
/** Offer "Install app" once the browser allows it (after a save started in this visit). */
let installOfferDue = false;
/** The installed app's "no offline copy" warning waits for the shell to exist. */
let installedWarningPending = false;
/** This page runs as the installed app (checked once; it does not change while open). */
const INSTALLED = runningInstalled();

/**
 * What the screens share for the whole page visit: the search form, the
 * current search, My gear and the saved searches and sets (each with how
 * many stored items the current data could not read), the backup state
 * and whether the browser keeps the app's storage (null: unknown). It
 * outlives a language switch (which rebuilds the screens).
 */
const session = createStore({
  form: /** @type {import('../core/request-form.js').SearchForm} */ (JSON.parse(JSON.stringify(DEFAULT_FORM))),
  search: /** @type {import('./search-status.js').SearchState} */ ({ status: "idle", results: [], elapsedMs: 0 }),
  more: /** @type {{status: string, items: import('../core/solver/more-skills.js').MoreSkill[]}} */ (IDLE_MORE),
  view: { sort: "defense-max" },
  gear: /** @type {import('./shell.js').Gear} */ (EMPTY_GEAR),
  gearSkipped: 0,
  saved: /** @type {import('../core/saved.js').Saved} */ (EMPTY_SAVED),
  savedSkipped: 0,
  backup: /** @type {import('../core/userdata.js').BackupState} */ ({ exportedAt: null, changed: false }),
  persisted: /** @type {boolean | null} */ (null),
  offline: /** @type {import('./pwa.js').OfflineCopy} */ ({ state: "off", done: 0, total: 0, version: null }),
  canInstall: false,
  installing: false,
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

/** Starts the offline copy's flow (once per page load). */
async function startOfflineOnce() {
  if (pwa) return;
  pwa = createPwa({
    onCopy: (copy) => {
      session.update({ offline: copy });
      followBanner(copy);
    },
    onUpdateReady: (apply) => shell?.showUpdate(apply),
    onInstallable: (available) => {
      session.update({ canInstall: available });
      if (available && installOfferDue) offerInstall();
    },
    onInstallStarted: () => {
      installOfferDue = false;
      session.update({ installing: true });
      // An installed app without the offline copy cannot open offline: save it now.
      const state = pwa?.copy().state;
      const savingToo = state !== "ready" && state !== "unsupported";
      if (savingToo) {
        storage.set("offline-choice", "yes");
        storage.remove("offline-removed-installed");
        followSave = false; // the install banner below stays; Settings shows the progress
        pwa?.saveCopy();
      }
      if (shell && currentT) shell.showBanner(currentT(savingToo ? "install.startedWithOffline" : "install.started"), [{ label: currentT("update.ok") }]);
    },
  });
  session.update({ offline: pwa.copy() });
  if (pwa.copy().state === "unsupported") return;
  const choice = storage.get("offline-choice");
  if (await pwa.hasCopy()) {
    if (choice !== "yes") storage.set("offline-choice", "yes");
    pwa.saveCopy();
  } else if (INSTALLED) {
    if (storage.get("offline-removed-installed")) {
      installedWarningPending = true;
      showInstalledWarning();
    } else {
      // Installed means the person wants the app on this device: save the copy without asking.
      saveOffline();
    }
  } else if (choice === "yes") {
    // Agreed before, but the copy is gone (the browser cleared it, or a save failed): save it again.
    pwa.saveCopy();
  } else if (choice !== "no") {
    offerPending = true;
    showOffer();
  }
}

/** The offline copy's size from offline.json, or null when it cannot be read. */
async function offlineBytes() {
  try {
    const response = await fetch(new URL("../offline.json", import.meta.url), { cache: "no-store" });
    const info = response.ok ? await response.json() : null;
    return typeof info?.bytes === "number" ? info.bytes : null;
  } catch {
    return null;
  }
}

async function showOffer() {
  if (!offerPending || !shell || !currentT) return;
  offerPending = false;
  const t = currentT;
  const bytes = await offlineBytes();
  const size = bytes === null ? "" : new Intl.NumberFormat(currentLocale, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 }).format(bytes / 1e6);
  shell?.showBanner(size ? t("offline.offer", { size }) : t("offline.offerNoSize"), [
    { label: t("offline.notNow"), onClick: () => storage.set("offline-choice", "no") },
    { label: t("offline.save"), primary: true, onClick: saveOffline },
  ]);
}

/** Shown at every launch of the installed app while its offline copy was removed. */
function showInstalledWarning() {
  if (!installedWarningPending || !shell || !currentT) return;
  installedWarningPending = false;
  const t = currentT;
  shell.showBanner(t("offline.installedOff"), [{ label: t("offline.dismiss") }, { label: t("offline.save"), primary: true, onClick: saveOffline }]);
}

function saveOffline() {
  storage.set("offline-choice", "yes");
  storage.remove("offline-removed-installed");
  followSave = true;
  bannerStep = -1;
  pwa?.saveCopy();
}

/** @param {import('./pwa.js').OfflineCopy} copy */
function followBanner(copy) {
  if (!followSave || !shell || !currentT) return;
  const t = currentT;
  if (copy.state === "saving") {
    const step = copy.total ? Math.floor((copy.done / copy.total) * 4) : 0;
    if (step === bannerStep) return;
    bannerStep = step;
    shell.showBanner(copy.total ? t("offline.saving", { done: copy.done, total: copy.total }) : t("offline.savingStart"));
  } else if (copy.state === "ready") {
    followSave = false;
    const canInstall = session.get().canInstall;
    installOfferDue = !canInstall;
    shell.showBanner(t("update.offlineReady"), canInstall ? [{ label: t("update.ok") }, { label: t("install.button"), primary: true, onClick: installApp }] : [{ label: t("update.ok") }]);
  } else if (copy.state === "failed") {
    followSave = false;
    shell.showBanner(t("offline.failed"), [{ label: t("update.ok") }]);
  }
}

function offerInstall() {
  installOfferDue = false;
  if (!shell || !currentT) return;
  const t = currentT;
  shell.showBanner(t("install.offer"), [{ label: t("offline.notNow") }, { label: t("install.button"), primary: true, onClick: installApp }]);
}

function installApp() {
  pwa?.install();
}

async function removeOffline() {
  storage.set("offline-choice", "no");
  if (INSTALLED) storage.set("offline-removed-installed", true);
  await pwa?.removeCopy();
}

/** @param {import('../core/userdata.js').BackupState} backup */
function setBackup(backup) {
  session.update({ backup });
  storage.set("backup-state", backupStateToStore(backup));
}

/** Gear or saved items were saved: they are not in a backup yet. */
function noteChange() {
  const { backup, persisted } = session.get();
  if (!backup.changed) setBackup({ ...backup, changed: true });
  if (persisted !== true && !askedPersistence && storage.persistent) {
    askedPersistence = true;
    requestPersistence().then((granted) => session.update({ persisted: granted }));
  }
}

/** @param {Settings | null} [override]  settings just chosen (they may not be saveable) */
async function boot(override = null) {
  const saved = loadSettings(storage);
  /** @type {Settings} */
  let settings = override ?? saved.settings;
  applyTheme(settings.theme);

  const locale = resolveLocale(settings.locale);
  const t = createT(await loadStrings(locale));
  currentT = t;
  currentLocale = locale;
  document.documentElement.lang = locale;
  document.title = t("app.title");

  const root = document.getElementById("app");
  if (!root) throw new Error("index.html is missing #app");

  const missing = missingFeatures(globalThis);
  if (missing.length) {
    renderError(root, { t, code: UNSUPPORTED_CODE, detail: missing.join(", "), storage, allowReset: false });
    return;
  }

  startOfflineOnce();
  const loaded = await loadGameData(locale, SUPPORTED_LOCALES, (step) => {
    if (!shell) renderLoading(root, { t, step });
  });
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
    const { gear: g, saved: s } = session.get();
    const hasData = g.talismans.length > 0 || Object.keys(g.decorations).length > 0 || s.searches.length > 0 || s.sets.length > 0;
    session.update({ backup: readBackupState(storage.get("backup-state"), hasData) });
    isPersisted().then((persisted) => session.update({ persisted }));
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
        noteChange();
        return ok;
      },
      setSaved(next) {
        const ok = storage.set("saved", savedToStore(next));
        session.update(ok ? { saved: next, savedSkipped: 0 } : { saved: next });
        noteChange();
        return ok;
      },
      backupExported(at) {
        setBackup({ exportedAt: at, changed: false });
      },
      backupImported() {
        setBackup({ ...session.get().backup, changed: false });
      },
      saveOffline,
      removeOffline,
      installApp,
    },
  };

  shell = createShell(root, ctx);
  stopRouter?.();
  stopRouter = startRouter((route) => shell?.show(route));
  showOffer();
  showInstalledWarning();
}

/** @param {unknown} error */
function fail(error) {
  console.error("Wilds Set Search failed to start:", error);
}

boot().catch(fail);
