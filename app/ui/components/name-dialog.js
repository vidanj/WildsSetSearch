// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * name-dialog.js: a small dialog that asks for a name.
 *
 * UI edge. A native <dialog> (focus trap, Esc to cancel, inert page behind
 * it, all from the browser) with one text field, used to save a search or a
 * set and to rename one. The field starts with `value` selected, so typing
 * replaces it. Names are cleaned by core/saved.js (cleanName: trimmed, runs
 * of spaces collapsed, at most NAME_MAX characters); a name left empty
 * becomes `fallback`, so saving never fails for want of a name.
 *
 * Entry point: openNameDialog(ctx, {title, value, fallback, onSave})
 *
 * Design: DOCS/PLAN.md §4 (Saved), DOCS/IMPLEMENTATION.md M3e.
 */

import { NAME_MAX, cleanName } from "../../core/saved.js";
import { h } from "../dom.js";

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {{title: string, value: string, fallback: string, onSave: (name: string) => void}} spec
 */
export function openNameDialog(ctx, { title, value, fallback, onSave }) {
  const { t } = ctx;
  const input = /** @type {HTMLInputElement} */ (
    h("input", { type: "text", id: "name-field", class: "input", maxlength: NAME_MAX, autocomplete: "off", value: cleanName(value) })
  );
  const save = (/** @type {Event} */ event) => {
    event.preventDefault();
    onSave(cleanName(input.value) || cleanName(fallback));
    dialog.close();
  };
  const dialog = /** @type {HTMLDialogElement} */ (
    h(
      "dialog",
      { class: "dialog dialog--small", "aria-labelledby": "name-title" },
      h(
        "form",
        { class: "dialog-body", onsubmit: save },
        h("h2", { class: "group-title", id: "name-title" }, title),
        h("div", { class: "field" }, h("label", { class: "field-label", for: "name-field" }, t("name.label")), input),
        h(
          "div",
          { class: "dialog-actions" },
          h("button", { type: "button", class: "button", onclick: () => dialog.close() }, t("name.cancel")),
          h("button", { type: "submit", class: "button button--primary" }, t("name.save")),
        ),
      ),
    )
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  input.select();
}
