// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * shell.js: the app frame: navigation, panes and the update banner.
 *
 * UI edge. Builds the frame once and swaps the screens inside it on every
 * route change. The layout itself is CSS (css/shell.css):
 *   - desktop (900 px and wider): a navigation rail on the left; Search and
 *     Results share one view as two panes side by side, so the Results item
 *     is hidden there and Search stays marked while results show;
 *   - mobile: one pane at a time and a bottom tab bar with five items
 *     (Search, Results, My gear, Saved, Settings); About opens from Settings.
 * The current screen is marked with a gem, the app icon's shape, and
 * aria-current="page". After a navigation (not the first render) focus moves
 * to the new screen's title, so keyboard and screen-reader users land on it.
 *
 * The banner (bottom corner, above the tab bar on mobile) carries the update
 * offer (Reload, or Later to hide it until the next launch) and one-time
 * notes such as "Ready to work offline" (OK hides it).
 *
 * Entry point: createShell(root, ctx) -> {show(route), showUpdate(apply), showNote(text)}
 *
 * Design: DOCS/PLAN.md §4 (Layout), DOCS/IMPLEMENTATION.md M3a.
 */

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { hrefFor } from "./router.js";
import { renderAbout } from "./screens/about.js";
import { renderGear } from "./screens/gear.js";
import { renderResults } from "./screens/results.js";
import { renderSaved } from "./screens/saved.js";
import { renderSearch } from "./screens/search.js";
import { renderSettings } from "./screens/settings.js";

/** @typedef {{talismans: import('../core/types.js').OwnedTalisman[], decorations: Record<string, number>}} Gear */

/**
 * What every screen gets.
 * @typedef {object} ScreenContext
 * @property {(key: string, params?: Record<string, string | number>) => string} t
 * @property {string} locale
 * @property {import('../core/userdata.js').Settings} settings
 * @property {import('../core/types.js').GameData} data
 * @property {any} names  the active locale's names document
 * @property {any[]} otherNames  the other locales' names documents (search matches them too)
 * @property {any} manifest  the dataset's manifest.json
 * @property {{get: () => {form: import('../core/request-form.js').SearchForm, search: import('./search-status.js').SearchState, more: {status: string, items: import('../core/solver/more-skills.js').MoreSkill[]}, view: {sort: string}, gear: Gear, gearSkipped: number, saved: import('../core/saved.js').Saved, savedSkipped: number, backup: import('../core/userdata.js').BackupState, persisted: boolean | null}, update: (changes: object) => void, subscribe: (listener: (state: any) => void) => () => void}} session
 * @property {() => Gear} gear  what My gear holds now
 * @property {Promise<string | null>} cacheVersion  the offline copy's version, when known
 * @property {boolean} storagePersistent
 * @property {{
 *   updateSettings: (changes: Partial<import('../core/userdata.js').Settings>) => void,
 *   setForm: (form: import('../core/request-form.js').SearchForm) => void,
 *   runSearch: () => void,
 *   cancelSearch: () => void,
 *   findMoreSkills: () => void,
 *   setGear: (gear: Gear) => boolean,  false when it could not be saved on this device
 *   setSaved: (saved: import('../core/saved.js').Saved) => boolean,  false when it could not be saved on this device
 *   backupExported: (at: string) => void,  an export finished at this ISO time
 *   backupImported: () => void,  an import replaced what is on the device
 * }} actions
 */

/** @typedef {import('./router.js').Route} Route */

const NAV = /** @type {const} */ ([
  ["search", "search"],
  ["results", "results"],
  ["gear", "gear"],
  ["saved", "saved"],
  ["settings", "settings"],
]);

/**
 * @param {ScreenContext} ctx
 * @param {Route} route
 * @returns {HTMLElement[]}
 */
function panesFor(ctx, route) {
  switch (route) {
    case "search":
    case "results":
      return [renderSearch(ctx), renderResults(ctx)];
    case "gear":
      return [renderGear(ctx)];
    case "saved":
      return [renderSaved(ctx)];
    case "settings":
      return [renderSettings(ctx)];
    case "about":
      return [renderAbout(ctx)];
  }
}

/**
 * @param {HTMLElement} root
 * @param {ScreenContext} ctx
 */
export function createShell(root, ctx) {
  const { t } = ctx;
  /** @type {Map<string, HTMLElement>} */
  const links = new Map();
  const nav = h(
    "nav",
    { class: "nav", "aria-label": t("nav.label") },
    h(
      "ul",
      { class: "nav-list" },
      NAV.map(([route, glyph]) => {
        const link = h("a", { class: "nav-link", href: hrefFor(route) }, icon(glyph), h("span", { class: "nav-label" }, t(`nav.${route}`)));
        links.set(route, link);
        return h("li", { class: `nav-item nav-item--${route}` }, link);
      }),
    ),
  );
  const brand = h(
    "a",
    { class: "brand", href: hrefFor("search") },
    h("img", { class: "brand-mark", src: "./icons/icon-192.png", alt: "", width: "32", height: "32" }),
    h("span", { class: "brand-name" }, t("app.title")),
  );
  const main = h("main", { class: "main", id: "main" });
  const banner = h("div", { class: "banner", role: "status", hidden: true });
  root.replaceChildren(h("div", { class: "shell" }, h("header", { class: "rail" }, brand, nav), main), banner);

  let first = true;

  /** @param {Route} route */
  function show(route) {
    const split = route === "search" || route === "results";
    main.setAttribute("data-route", route);
    main.setAttribute("data-layout", split ? "split" : "single");
    main.replaceChildren(...panesFor(ctx, route));
    for (const [name, link] of links) {
      if (name === route) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      // On desktop Results lives inside the Search view, so Search stays marked.
      link.classList.toggle("is-split-active", split && name === "search");
    }
    if (!first) main.querySelector(`[data-pane="${route}"] .screen-title`)?.focus?.();
    first = false;
  }

  const hideBanner = () => (banner.hidden = true);

  /** @param {() => void} apply */
  function showUpdate(apply) {
    banner.replaceChildren(
      h("span", {}, t("update.available")),
      h(
        "span",
        { class: "banner-actions" },
        h("button", { class: "button", type: "button", onclick: hideBanner }, t("update.later")),
        h("button", { class: "button button--primary", type: "button", onclick: apply }, t("update.reload")),
      ),
    );
    banner.hidden = false;
  }

  /** @param {string} text */
  function showNote(text) {
    banner.replaceChildren(h("span", {}, text), h("button", { class: "button", type: "button", onclick: hideBanner }, t("update.ok")));
    banner.hidden = false;
  }

  return { show, showUpdate, showNote };
}
