// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * piece-rules.js: the "Choose pieces" dialog (include and exclude rules).
 *
 * UI edge. A native <dialog> (focus trap, Esc to close, inert page behind
 * it, all from the browser). One armor part at a time, a find box that
 * matches piece or skill names in either language (set and group skills
 * included), and per piece a rule:
 *   Any         the default
 *   Only these  the part may only use pieces marked this way (filters.include)
 *   Never       left out of every result (filters.exclude)
 * Rules apply to the form at once; "Done" closes the dialog. Pieces of a
 * full armor set (series fullSet, Akuma α) say that they are used only
 * with the whole set: the solver offers the set only when every piece of
 * it passes the rules.
 *
 * Entry point: openPieceRules(ctx) -> void
 *
 * Design: DOCS/PLAN.md §4 (Advanced include/exclude), DOCS/IMPLEMENTATION.md M3b.
 */

import { createCompare, matches } from "../../core/text.js";
import { plural } from "../../i18n/i18n.js";
import { h } from "../dom.js";
import { segmented } from "./controls.js";

/** @typedef {import('../../core/types.js').Part} Part */

/**
 * Number of piece rules in a form's filters.
 * @param {import('../../core/request-form.js').SearchForm['filters']} filters
 */
export function countRules(filters) {
  return Object.values(filters.include).reduce((n, ids) => n + (ids?.length ?? 0), 0) + filters.exclude.length;
}

/** @param {import('../shell.js').ScreenContext} ctx */
export function openPieceRules(ctx) {
  const { t, data, names, otherNames, locale, session } = ctx;
  const compare = createCompare(locale);
  const pieceName = (/** @type {string} */ id) => names.armor[id] ?? id;
  // What the find box looks in: the piece's names and its skills' names, every language.
  const searchText = new Map(
    data.armor.map((p) => [
      p.id,
      [pieceName(p.id), ...otherNames.map((n) => n.armor?.[p.id] ?? ""), ...p.skills.flatMap(([id]) => [names, ...otherNames].map((n) => n.skills?.[id]?.name ?? ""))].join(" "),
    ]),
  );
  let part = /** @type {Part} */ (data.limits.parts[0]);
  const rulesText = (/** @type {number} */ n) => plural(t, locale, "pieces.rules", n);

  const filters = () => session.get().form.filters;
  /** @param {string} id @returns {'any' | 'only' | 'never'} */
  const ruleOf = (id) => {
    const f = filters();
    if (f.exclude.includes(id)) return "never";
    return Object.values(f.include).some((ids) => ids?.includes(id)) ? "only" : "any";
  };
  /** @param {string} id @param {Part} pieceHere @param {string} rule */
  const setRule = (id, pieceHere, rule) => {
    const f = filters();
    const include = { ...f.include };
    const only = (include[pieceHere] ?? []).filter((x) => x !== id);
    if (rule === "only") only.push(id);
    if (only.length) include[pieceHere] = only;
    else delete include[pieceHere];
    const exclude = f.exclude.filter((x) => x !== id);
    if (rule === "never") exclude.push(id);
    ctx.actions.setForm({ ...session.get().form, filters: { ...f, include, exclude } });
    summary.textContent = rulesText(countRules(filters()));
  };

  const find = /** @type {HTMLInputElement} */ (h("input", { type: "search", id: "piece-find", class: "input", autocomplete: "off", spellcheck: "false" }));
  const list = h("ul", { class: "piece-list" });
  const summary = h("p", { class: "meta", "aria-live": "polite" }, rulesText(countRules(filters())));
  const ruleOptions = /** @type {[string, string][]} */ ([
    ["any", t("pieces.any")],
    ["only", t("pieces.only")],
    ["never", t("pieces.never")],
  ]);

  function renderList() {
    const pieces = data.armorByPart[part]
      .filter((p) => matches(searchText.get(p.id) ?? "", find.value))
      .sort((a, b) => compare(pieceName(a.id), pieceName(b.id)));
    list.replaceChildren(
      ...(pieces.length
        ? pieces.map((p) => {
            const select = /** @type {HTMLSelectElement} */ (
              h(
                "select",
                { class: "select", "aria-label": t("pieces.rule", { piece: pieceName(p.id) }), onchange: () => setRule(p.id, p.part, select.value) },
                ruleOptions.map(([value, label]) => h("option", { value }, label)),
              )
            );
            select.value = ruleOf(p.id);
            return h(
              "li",
              { class: "piece-row" },
              h(
                "span",
                { class: "piece-name" },
                pieceName(p.id),
                h("span", { class: "meta" }, t("pieces.rarity", { rarity: p.rarity })),
                data.byId.series.get(p.series)?.fullSet ? h("span", { class: "meta" }, t("pieces.fullSet")) : null,
              ),
              select,
            );
          })
        : [h("li", { class: "meta" }, t("pieces.noMatch", { query: find.value }))]),
    );
  }
  find.addEventListener("input", renderList);

  const dialog = /** @type {HTMLDialogElement} */ (
    h(
      "dialog",
      { class: "dialog", "aria-labelledby": "pieces-title" },
      h(
        "form",
        { method: "dialog", class: "dialog-body" },
        h("h2", { class: "group-title", id: "pieces-title" }, t("pieces.title")),
        h("p", { class: "meta" }, t("pieces.help")),
        segmented({
          name: "pieces-part",
          legend: t("pieces.part"),
          value: part,
          options: data.limits.parts.map((p) => /** @type {[string, string]} */ ([p, t(`part.${p}`)])),
          onChange: (value) => {
            part = /** @type {Part} */ (value);
            renderList();
          },
        }),
        h("div", { class: "field" }, h("label", { class: "field-label", for: "piece-find" }, t("pieces.find")), find),
        list,
        h(
          "div",
          { class: "dialog-actions" },
          summary,
          h(
            "button",
            {
              type: "button",
              class: "button button--danger",
              onclick: () => {
                ctx.actions.setForm({ ...session.get().form, filters: { ...filters(), include: {}, exclude: [] } });
                summary.textContent = rulesText(0);
                renderList();
              },
            },
            t("pieces.clear"),
          ),
          h("button", { type: "submit", class: "button button--primary" }, t("pieces.done")),
        ),
      ),
    )
  );
  dialog.addEventListener("close", () => dialog.remove());
  renderList();
  document.body.append(dialog);
  dialog.showModal();
}
