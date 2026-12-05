// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * settings.js: the Settings screen.
 *
 * UI edge. Language (follow the device, English, Latin American Spanish),
 * theme (follow the device, light, dark), Backup (export and import of My
 * gear and saved items, components/backup-panel.js), what game data this
 * copy holds, the app version, the offline copy (its state as it changes:
 * off, saving n of N, saved with its version, failed, or not possible in
 * this browser; with Save, Remove and, when the browser allows it, Install
 * app, which turns into "Installing…" once accepted; in the installed app,
 * removing the copy warns that the app then needs the internet to open, and
 * a notice says so while it is off), whether the browser keeps the app's
 * storage, the last search's timing (to measure speed on a phone without
 * developer tools), and the way to About. Choices apply at once through
 * ctx.actions and are saved on the device (ui/storage.js).
 * Language names are always shown in their own language, so a person can
 * find theirs whatever the current language is.
 *
 * Entry point: renderSettings(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Settings), DOCS/IMPLEMENTATION.md M3a, M3e, M4a, M4c.
 */

import { plural } from "../../i18n/i18n.js";
import { APP_VERSION } from "../../version.js";
import { renderBackupPanel } from "../components/backup-panel.js";
import { segmented } from "../components/controls.js";
import { h } from "../dom.js";
import { runningInstalled } from "../pwa.js";
import { hrefFor } from "../router.js";
import { bindToStore } from "../store.js";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderSettings(ctx) {
  const { t, locale, settings, manifest, session } = ctx;
  const source = manifest?.sources?.find((/** @type {any} */ s) => s.role === "primary");
  const date = source?.committedAt ? new Intl.DateTimeFormat(ctx.locale, { dateStyle: "long" }).format(new Date(source.committedAt)) : "";

  const offline = h("dd");
  const offlineActions = h("p", { class: "actions" });
  const installed = runningInstalled();
  const offlineWarning = h("p", { class: "notice", hidden: true }, t("settings.offlineInstalledOff"));
  let offlineKey = "";
  const offlineText = () => {
    const copy = session.get().offline;
    switch (copy.state) {
      case "ready":
        return copy.version ?? t("settings.offlineReady");
      case "saving":
        return copy.total ? t("offline.saving", { done: copy.done, total: copy.total }) : t("offline.savingStart");
      case "failed":
        return t("settings.offlineFailed");
      case "unsupported":
        return t("settings.offlineUnsupported");
      default:
        return t("settings.offlineOff");
    }
  };
  const renderOffline = () => {
    offline.textContent = offlineText();
    // Rebuild the buttons only when they change, so focus is never lost.
    const { offline: copy, canInstall, installing } = session.get();
    const key = `${copy.state}|${canInstall}|${installing}`;
    if (key === offlineKey) return;
    offlineKey = key;
    /** @type {HTMLElement[]} */
    const buttons = [];
    if (copy.state === "off" || copy.state === "failed") {
      buttons.push(h("button", { type: "button", class: "button", onclick: ctx.actions.saveOffline }, t("offline.save")));
    }
    if (copy.state === "ready") {
      const remove = () => {
        if (confirm(t(installed ? "settings.offlineRemoveConfirmInstalled" : "settings.offlineRemoveConfirm"))) ctx.actions.removeOffline();
      };
      buttons.push(h("button", { type: "button", class: "button button--danger", onclick: remove }, t("settings.offlineRemove")));
    }
    if (installing) buttons.push(h("span", { class: "meta" }, t("install.startedShort")));
    else if (canInstall) buttons.push(h("button", { type: "button", class: "button button--primary", onclick: ctx.actions.installApp }, t("install.button")));
    offlineActions.replaceChildren(...buttons);
    offlineActions.hidden = buttons.length === 0;
    offlineWarning.hidden = !(installed && (copy.state === "off" || copy.state === "failed"));
  };

  const kept = h("dd");
  const lastSearch = h("dd");
  const seconds = (/** @type {number} */ ms) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(ms / 1000);
  const refresh = () => {
    renderOffline();
    const { persisted, search } = session.get();
    kept.textContent = !ctx.storagePersistent ? t("settings.storageNone") : persisted ? t("settings.storageKept") : t("settings.storageBestEffort");
    if (search.status === "idle") {
      lastSearch.textContent = t("settings.lastSearchNone");
      return;
    }
    const params = {
      total: seconds(search.elapsedMs),
      sets: plural(t, locale, "settings.sets", search.results.length),
      threads: plural(t, locale, "settings.threads", search.workers ?? 0),
    };
    lastSearch.textContent =
      search.firstResultMs === undefined ? t("settings.lastSearchNoSets", params) : t("settings.lastSearchValue", { ...params, first: seconds(search.firstResultMs) });
  };

  const pane = h(
    "section",
    { class: "pane pane--narrow", "data-pane": "settings", "aria-labelledby": "title-settings" },
    h("h1", { class: "screen-title", id: "title-settings", tabindex: "-1" }, t("settings.title")),
    ctx.storagePersistent ? null : h("p", { class: "notice" }, t("settings.notSaved")),
    segmented({
      name: "locale",
      legend: t("settings.language"),
      value: settings.locale,
      options: [
        ["auto", t("settings.matchDevice")],
        ["en", t("language.en")],
        ["es-419", t("language.es-419")],
      ],
      onChange: (locale) => ctx.actions.updateSettings({ locale: /** @type {any} */ (locale) }),
    }),
    segmented({
      name: "theme",
      legend: t("settings.theme"),
      value: settings.theme,
      options: [
        ["auto", t("settings.matchDevice")],
        ["light", t("settings.themeLight")],
        ["dark", t("settings.themeDark")],
      ],
      onChange: (theme) => ctx.actions.updateSettings({ theme: /** @type {any} */ (theme) }),
    }),
    renderBackupPanel(ctx),
    h(
      "section",
      { class: "group", "aria-labelledby": "settings-data" },
      h("h2", { class: "group-title", id: "settings-data" }, t("settings.data")),
      h(
        "dl",
        { class: "facts" },
        h("dt", {}, t("settings.gameVersion")),
        h("dd", {}, ctx.data.gameVersion),
        h("dt", {}, t("settings.dataSource")),
        h("dd", {}, source ? t("settings.dataSourceValue", { name: source.name, commit: String(source.commit).slice(0, 7), date }) : "—"),
      ),
    ),
    h(
      "section",
      { class: "group", "aria-labelledby": "settings-app" },
      h("h2", { class: "group-title", id: "settings-app" }, t("settings.app")),
      h(
        "dl",
        { class: "facts" },
        h("dt", {}, t("settings.appVersion")),
        h("dd", {}, APP_VERSION),
        h("dt", {}, t("settings.offlineCopy")),
        offline,
        h("dt", {}, t("settings.storage")),
        kept,
        h("dt", {}, t("settings.lastSearch")),
        lastSearch,
      ),
      offlineWarning,
      offlineActions,
      h("p", {}, h("a", { class: "button", href: hrefFor("about") }, t("settings.aboutLink"))),
    ),
  );
  refresh();
  bindToStore(pane, session, refresh);
  return pane;
}
