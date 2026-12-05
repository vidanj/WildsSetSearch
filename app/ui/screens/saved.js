// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * saved.js: the Saved screen: saved searches and saved sets.
 *
 * UI edge. Items are saved from Search ("Save search") and from a set's
 * detail in Results ("Save set"); core/saved.js checks them against the
 * data when they are read.
 *   Searches  name and the skills asked for, with Load (fills the Search
 *             form and opens Search; it does not run), Rename and Delete
 *   Sets      the same row as Results (components/result-row.js) under its
 *             name, with "Open its search" (loads the form it was found
 *             with), Rename and Delete. Every set is re-checked with
 *             evaluateBuild each time it is shown; one that no longer checks
 *             out with the current game data says so above its pieces.
 * An item with an empty name shows its description instead. A change that
 * could not be saved, and saved items the current game data could not read
 * (left out at load), are reported at the top, with a reminder line while
 * there are changes not yet in a backup (components/backup-reminder.js). A
 * link at the end leads to Backup in Settings.
 *
 * Entry point: renderSaved(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Saved), DOCS/IMPLEMENTATION.md M3e.
 */

import { evaluateBuild } from "../../core/evaluate.js";
import { plural } from "../../i18n/i18n.js";
import { renderBackupReminder } from "../components/backup-reminder.js";
import { openNameDialog } from "../components/name-dialog.js";
import { renderResultRow } from "../components/result-row.js";
import { describeSearch } from "../describe.js";
import { h } from "../dom.js";
import { hrefFor } from "../router.js";
import { bindToStore } from "../store.js";

/** @typedef {import('../../core/saved.js').Saved} Saved */

/** Sets whose detail is open, by id (kept while the app is open). */
const opened = new Set();

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderSaved(ctx) {
  const { t, locale, data, session } = ctx;
  const saved = () => session.get().saved;
  const notice = h("p", { class: "status", role: "status" });
  let saveFailed = false;
  const renderNotice = () => {
    const skipped = session.get().savedSkipped;
    notice.textContent = saveFailed ? t("saved.notSaved") : skipped ? plural(t, locale, "saved.skippedOnLoad", skipped) : "";
  };
  /** @param {Saved} next */
  const save = (next) => {
    saveFailed = !ctx.actions.setSaved(next);
    renderNotice();
  };

  /** @param {import('../../core/request-form.js').SearchForm} form */
  const load = (form) => {
    ctx.actions.setForm(structuredClone(form));
    location.hash = hrefFor("search");
  };
  /**
   * @param {'searches' | 'sets'} kind
   * @param {{id: string, name: string, form: import('../../core/request-form.js').SearchForm}} item
   */
  const rename = (kind, item) =>
    openNameDialog(ctx, {
      title: t("saved.renameTitle"),
      value: item.name || describeSearch(item.form, ctx),
      fallback: describeSearch(item.form, ctx),
      onSave: (name) => save({ ...saved(), [kind]: saved()[kind].map((/** @type {{id: string}} */ x) => (x.id === item.id ? { ...x, name } : x)) }),
    });
  /** @param {'searches' | 'sets'} kind @param {string} id @param {string} question */
  const remove = (kind, id, question) => {
    if (confirm(t(question))) save({ ...saved(), [kind]: saved()[kind].filter((/** @type {{id: string}} */ x) => x.id !== id) });
  };
  /** @param {string} key @param {string} label @param {string} name @param {() => void} onclick @param {boolean} [danger] */
  const button = (key, label, name, onclick, danger = false) =>
    h("button", { type: "button", class: danger ? "button button--small button--danger" : "button button--small", "aria-label": t(label, { name }), onclick }, t(key));

  // Searches.
  const searchList = h("ul", { class: "gear-list" });
  function renderSearches() {
    const items = saved().searches;
    searchList.replaceChildren(
      ...(items.length
        ? items.map((item) => {
            const summary = describeSearch(item.form, ctx);
            const name = item.name || summary;
            return h(
              "li",
              { class: "gear-row" },
              h("span", { class: "gear-name" }, name, item.name ? h("span", { class: "meta" }, summary) : null),
              h(
                "span",
                { class: "actions" },
                button("saved.load", "saved.loadLabel", name, () => load(item.form)),
                button("saved.rename", "saved.renameLabel", name, () => rename("searches", item)),
                button("saved.delete", "saved.deleteLabel", name, () => remove("searches", item.id, "saved.deleteSearchConfirm"), true),
              ),
            );
          })
        : [h("li", { class: "chosen-empty" }, t("saved.searchesEmpty"))]),
    );
  }

  // Sets.
  const setList = h("ol", { class: "results-list" });
  function renderSets() {
    const items = saved().sets;
    setList.replaceChildren(
      ...(items.length
        ? items.map((item, index) => {
            const evaluation = evaluateBuild(item.build, data, { gogmaCountsAsPiece: item.form.options.gogmaCountsAsPiece });
            const name = item.name || describeSearch(item.form, ctx);
            return renderResultRow(ctx, { key: item.id, build: item.build, evaluation }, {
              sortKey: "defense-max",
              requested: item.form.skills,
              expanded: opened.has(item.id),
              index,
              onToggle: (open) => (open ? opened.add(item.id) : opened.delete(item.id)),
              title: name,
              notice: evaluation.ok ? null : h("p", { class: "notice" }, t("saved.setBroken")),
              actions: [
                button("saved.openSearch", "saved.openSearchLabel", name, () => load(item.form)),
                button("saved.rename", "saved.renameLabel", name, () => rename("sets", item)),
                button("saved.delete", "saved.deleteLabel", name, () => remove("sets", item.id, "saved.deleteSetConfirm"), true),
              ],
            });
          })
        : [h("li", { class: "chosen-empty" }, t("saved.setsEmpty"))]),
    );
  }

  const pane = h(
    "section",
    { class: "pane pane--narrow", "data-pane": "saved", "aria-labelledby": "title-saved" },
    h("h1", { class: "screen-title", id: "title-saved", tabindex: "-1" }, t("saved.title")),
    notice,
    renderBackupReminder(ctx),
    h("section", { class: "group", "aria-labelledby": "saved-searches" }, h("h2", { class: "group-title", id: "saved-searches" }, t("saved.searches")), searchList),
    h("section", { class: "group", "aria-labelledby": "saved-sets" }, h("h2", { class: "group-title", id: "saved-sets" }, t("saved.sets")), setList),
    h("p", { class: "meta" }, h("a", { href: hrefFor("settings") }, t("backup.pointer"))),
  );

  renderNotice();
  renderSearches();
  renderSets();
  let last = saved();
  bindToStore(pane, session, () => {
    const now = saved();
    if (now.searches !== last.searches) renderSearches();
    if (now.sets !== last.sets) renderSets();
    last = now;
    renderNotice();
  });
  return pane;
}
