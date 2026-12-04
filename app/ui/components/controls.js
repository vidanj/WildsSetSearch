// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * controls.js: form controls shared by the screens.
 *
 * UI edge. Native elements only, so keyboard, screen readers and mobile
 * pickers work as the platform intends; css/components.css gives them the
 * app's look.
 *   segmented   a row of radio buttons drawn as one control (chosen = gem)
 *   selectField a labelled <select>
 *   slotGlyphs  slot sizes drawn as small numbered squares
 *
 * Design: DOCS/IMPLEMENTATION.md M3a-M3b.
 */

import { h } from "../dom.js";

/**
 * @param {{name: string, legend: string, value: string, options: [string, string][], onChange: (value: string) => void, hint?: HTMLElement | null}} spec
 */
export function segmented({ name, legend, value, options, onChange, hint = null }) {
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
          h("input", { type: "radio", name, id, value: optionValue, checked: optionValue === value, onchange: () => onChange(optionValue) }),
          h("label", { for: id }, label),
        );
      }),
    ),
    hint,
  );
}

/**
 * @param {{id: string, label: string, value: string, options: [string, string][], onChange: (value: string) => void}} spec
 * @returns {{field: HTMLElement, select: HTMLSelectElement}}
 */
export function selectField({ id, label, value, options, onChange }) {
  const select = /** @type {HTMLSelectElement} */ (h("select", { id, class: "select", onchange: () => onChange(select.value) }));
  setOptions(select, options, value);
  return { field: h("div", { class: "field" }, h("label", { class: "field-label", for: id }, label), select), select };
}

/**
 * Replaces a select's options, keeping `value` chosen when present.
 * @param {HTMLSelectElement} select
 * @param {[string, string][]} options
 * @param {string} value
 */
export function setOptions(select, options, value) {
  select.replaceChildren(...options.map(([v, label]) => h("option", { value: v }, label)));
  select.value = options.some(([v]) => v === value) ? value : options[0]?.[0] ?? "";
}

/**
 * @param {number[]} sizes
 * @param {(size: number) => string} label  accessible text for one slot
 */
export function slotGlyphs(sizes, label) {
  return h(
    "span",
    { class: "slots" },
    sizes.map((size) => h("span", { class: "slot", "data-size": size, title: label(size) }, h("span", { class: "visually-hidden" }, label(size)), String(size))),
  );
}
