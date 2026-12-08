// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * results.js: the Results screen.
 *
 * UI edge. The current search's status (search-status.js), "Add more
 * skills" (components/more-skills.js), a sort picker (core/sort.js) with a
 * note under it for the orders that rank only the sets listed, and the sets
 * as rows (components/result-row.js). "Add more skills" sits above the list,
 * not after it: the list grows as it scrolls (below), so anything after it
 * stays out of reach until every set is shown. Each set's detail has "Save
 * set", which asks for a name (components/name-dialog.js) and saves the set
 * with the form its search ran with (core/saved.js), for the Saved screen.
 *
 * The list grows 50 rows at a time: a "Show more" button at its end, which
 * also loads the next rows by itself as it scrolls into view
 * (IntersectionObserver), so long lists stay quick on phones while keyboard
 * users still have a real button. The list is rebuilt only when the
 * results or the sort change (not on every form edit), and rows that were
 * open stay open.
 *
 * Entry point: renderResults(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Results, Saved), DOCS/IMPLEMENTATION.md M3c, M3e.
 */

import { nextId } from "../../core/saved.js";
import { LISTED_ONLY_SORT_KEYS, SORT_KEYS, sortResults } from "../../core/sort.js";
import { plural } from "../../i18n/i18n.js";
import { selectField } from "../components/controls.js";
import { renderMoreSkills } from "../components/more-skills.js";
import { openNameDialog } from "../components/name-dialog.js";
import { renderResultRow } from "../components/result-row.js";
import { describeSearch } from "../describe.js";
import { h } from "../dom.js";
import { statusText } from "../search-status.js";
import { bindToStore } from "../store.js";

const PAGE = 50;

/** Rows the person opened, by result key; cleared when a new search starts. */
const opened = new Set();
/** @type {unknown} */
let openedFor = null;

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderResults(ctx) {
  const { t, locale, data, session } = ctx;
  let shown = PAGE;
  /** @type {unknown} */
  let lastResults = null;
  let lastSort = "";

  const status = h("p", { class: "lede", role: "status" });
  const sort = selectField({
    id: "results-sort",
    label: t("results.sort"),
    value: session.get().view.sort,
    options: SORT_KEYS.map((key) => /** @type {[string, string]} */ ([key, t(`sort.${key}`)])),
    onChange: (key) => session.update({ view: { ...session.get().view, sort: key } }),
  });
  const count = h("p", { class: "meta" });
  const sortNote = h("p", { class: "meta sort-note", id: "results-sort-note" }, t("results.sortNote"));
  const toolbar = h("div", { class: "results-toolbar" }, sort.field, count, sortNote);
  const list = h("ol", { class: "results-list" });
  const more = /** @type {HTMLButtonElement} */ (
    h(
      "button",
      {
        type: "button",
        class: "button",
        onclick: () => {
          shown += PAGE;
          renderList(true);
        },
      },
    )
  );

  /**
   * The "Save set" button for one set; once saved it becomes a short status.
   * @param {import('../../core/sort.js').CheckedResult} result
   */
  const saveSetButton = (result) => {
    const button = h(
      "button",
      {
        type: "button",
        class: "button",
        onclick: () => {
          const form = structuredClone(session.get().search.form ?? session.get().form);
          const suggested = describeSearch(form, ctx);
          openNameDialog(ctx, {
            title: t("saved.saveSetTitle"),
            value: suggested,
            fallback: suggested,
            onSave: (name) => {
              const saved = session.get().saved;
              const set = { id: nextId(saved.sets, "b"), name, form, build: structuredClone(result.build) };
              const ok = ctx.actions.setSaved({ ...saved, sets: [...saved.sets, set] });
              button.replaceWith(h("span", { class: "meta", role: "status" }, ok ? t("result.savedAs", { name }) : t("saved.notSaved")));
            },
          });
        },
      },
      t("result.saveSet"),
    );
    return button;
  };

  /** @type {import('../../core/sort.js').CheckedResult[]} */
  let sorted = [];
  /** @param {boolean} append */
  function renderList(append) {
    const start = append ? list.childElementCount : 0;
    const rows = sorted.slice(start, shown).map((result, i) =>
      renderResultRow(ctx, result, {
        sortKey: /** @type {any} */ (session.get().view.sort),
        requested: session.get().search.request?.skills ?? {},
        expanded: opened.has(result.key),
        index: start + i,
        onToggle: (open) => (open ? opened.add(result.key) : opened.delete(result.key)),
        detailActions: [saveSetButton(result)],
      }),
    );
    if (append) list.append(...rows);
    else list.replaceChildren(...rows);
    const remaining = sorted.length - Math.min(shown, sorted.length);
    more.hidden = remaining <= 0;
    more.textContent = t("results.showMore", { count: new Intl.NumberFormat(locale).format(Math.min(PAGE, remaining)) });
    count.textContent = sorted.length ? plural(t, locale, "results.shownOf", sorted.length, { shown: new Intl.NumberFormat(locale).format(Math.min(shown, sorted.length)) }) : "";
  }

  // The observer only reports changes; re-observing after each load makes it
  // report again, so a screen tall enough to show the button keeps filling.
  const observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          if (!entries.some((entry) => entry.isIntersecting) || more.hidden || !more.isConnected) return;
          more.click();
          observer?.unobserve(more);
          observer?.observe(more);
        })
      : null;
  observer?.observe(more);

  const refresh = () => {
    const { search, view } = session.get();
    status.textContent = statusText(t, locale, search);
    toolbar.hidden = search.results.length === 0;
    // A described-by target is read even while hidden, so the link is only
    // set while the note shows.
    const listedOnly = LISTED_ONLY_SORT_KEYS.includes(view.sort);
    sortNote.hidden = !listedOnly;
    if (listedOnly) sort.select.setAttribute("aria-describedby", sortNote.id);
    else sort.select.removeAttribute("aria-describedby");
    if (openedFor !== search.request) {
      opened.clear();
      openedFor = search.request;
    }
    if (search.results !== lastResults || view.sort !== lastSort) {
      if (view.sort !== lastSort) shown = PAGE;
      lastResults = search.results;
      lastSort = view.sort;
      sorted = sortResults(search.results, /** @type {any} */ (view.sort), data, search.request?.skills ?? {});
      renderList(false);
    }
  };

  const pane = h(
    "section",
    { class: "pane", "data-pane": "results", "aria-labelledby": "title-results" },
    h("h1", { class: "screen-title", id: "title-results", tabindex: "-1" }, t("results.title")),
    status,
    renderMoreSkills(ctx),
    toolbar,
    list,
    h("p", {}, more),
  );
  refresh();
  bindToStore(pane, session, refresh);
  return pane;
}
