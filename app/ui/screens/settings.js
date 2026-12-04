// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * settings.js: the Settings screen.
 *
 * UI edge. Language (follow the device, English, Latin American Spanish),
 * theme (follow the device, light, dark), what game data this copy holds,
 * the app and offline-copy versions, and the way to About. Choices apply at
 * once through ctx.actions and are saved on the device (ui/storage.js).
 * Language names are always shown in their own language, so a person can
 * find theirs whatever the current language is.
 *
 * Entry point: renderSettings(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Settings), DOCS/IMPLEMENTATION.md M3a.
 */

import { APP_VERSION } from "../../version.js";
import { h } from "../dom.js";
import { hrefFor } from "../router.js";

/**
 * A row of radio buttons styled as one segmented control.
 * @param {{name: string, legend: string, value: string, options: [string, string][], onChange: (value: string) => void}} spec
 */
function segmented({ name, legend, value, options, onChange }) {
  return h(
    "fieldset",
    { class: "field" },
    h("legend", { class: "field-label" }, legend),
    h(
      "div",
      { class: "segmented" },
      options.map(([optionValue, label]) => {
        const id = `${name}-${optionValue}`;
        return h(
          "span",
          { class: "segment" },
          h("input", {
            type: "radio",
            name,
            id,
            value: optionValue,
            checked: optionValue === value,
            onchange: () => onChange(optionValue),
          }),
          h("label", { for: id }, label),
        );
      }),
    ),
  );
}

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderSettings(ctx) {
  const { t, settings, manifest } = ctx;
  const source = manifest?.sources?.find((/** @type {any} */ s) => s.role === "primary");
  const date = source?.committedAt ? new Intl.DateTimeFormat(ctx.locale, { dateStyle: "long" }).format(new Date(source.committedAt)) : "";

  const offline = h("dd", {}, "…");
  ctx.cacheVersion.then((version) => (offline.textContent = version ?? t("settings.offlineCopyNone")));

  return h(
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
      h("dl", { class: "facts" }, h("dt", {}, t("settings.appVersion")), h("dd", {}, APP_VERSION), h("dt", {}, t("settings.offlineCopy")), offline),
      h("p", {}, h("a", { class: "button", href: hrefFor("about") }, t("settings.aboutLink"))),
    ),
  );
}
