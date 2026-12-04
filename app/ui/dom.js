// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * dom.js: a tiny element builder shared by every screen module.
 *
 * UI edge (touches the DOM). Holds no game rules and no text of its own.
 *
 * Entry point:
 *   h(tag, attrs, ...children) -> HTMLElement
 *
 * Safety and CSP rules it enforces:
 *   - children that are strings become text nodes (never parsed as HTML);
 *   - a "style" attribute throws: inline style attributes are blocked by the
 *     Content Security Policy (default-src 'self'), so style through CSS
 *     classes instead;
 *   - attributes named on<event> with a function value become listeners.
 *
 * Design: DOCS/PLAN.md §4 (UI), Risks ("Vanilla UI code grows unwieldy").
 */

/**
 * @typedef {string | number | Node | null | undefined | false} Child
 * @typedef {Child | ChildList} ChildOrList
 * @typedef {ChildOrList[]} ChildList
 */

/**
 * Creates an element with attributes and children.
 *
 * Attribute values: true sets an empty attribute (e.g. hidden), false, null
 * and undefined skip it, anything else is converted to a string.
 *
 * @param {string} tag
 * @param {Record<string, unknown>} [attrs]
 * @param {...ChildOrList} children
 * @returns {HTMLElement}
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (name === "style") {
      throw new Error("dom.h: inline styles are blocked by the CSP; use a CSS class");
    }
    if (name.startsWith("on") && typeof value === "function") {
      el.addEventListener(name.slice(2).toLowerCase(), /** @type {EventListener} */ (value));
      continue;
    }
    el.setAttribute(name, value === true ? "" : String(value));
  }
  appendChildren(el, children);
  return el;
}

/**
 * @param {HTMLElement} el
 * @param {ChildList} children
 */
function appendChildren(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else el.append(child instanceof Node ? child : String(child));
  }
}
