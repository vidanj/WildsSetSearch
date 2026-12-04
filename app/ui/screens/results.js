// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * results.js: the Results screen (interim version, M3b).
 *
 * UI edge. Shows the live status of the current search and the first ten
 * sets as plain lines (talisman, then the five pieces), so the worker path
 * can be checked by hand now. M3c replaces the list with the full one:
 * every result, sorting, and a detail panel with decorations and skills.
 *
 * Entry point: renderResults(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Results), DOCS/IMPLEMENTATION.md M3b-M3c.
 */

import { h } from "../dom.js";
import { statusText } from "../search-status.js";
import { bindToStore } from "../store.js";

const PREVIEW = 10;

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderResults(ctx) {
  const { t, locale, names, data, session } = ctx;
  const status = h("p", { class: "lede", role: "status" });
  const list = h("ol", { class: "result-preview" });
  const later = h("p", { class: "meta" }, t("results.listSoon"));

  /** @param {import('../search-status.js').SearchState['results'][number]} result */
  const line = (result) => {
    const pieces = data.limits.parts.map((part) => names.armor[/** @type {string} */ (result.build.armor[part])] ?? "—");
    const talisman = result.build.talisman && "charm" in result.build.talisman ? names.charms[result.build.talisman.charm] : null;
    return h("li", {}, [...pieces, ...(talisman ? [talisman] : [])].join(", "));
  };

  const refresh = () => {
    const search = session.get().search;
    status.textContent = statusText(t, locale, search);
    list.replaceChildren(...search.results.slice(0, PREVIEW).map(line));
    later.hidden = search.results.length === 0;
  };
  const pane = h(
    "section",
    { class: "pane", "data-pane": "results", "aria-labelledby": "title-results" },
    h("h1", { class: "screen-title", id: "title-results", tabindex: "-1" }, t("results.title")),
    status,
    list,
    later,
  );
  refresh();
  bindToStore(pane, session, refresh);
  return pane;
}
