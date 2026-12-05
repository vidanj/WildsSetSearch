// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * icons.js: the app's own line icons, drawn as inline SVG.
 *
 * UI edge (creates DOM nodes). No Capcom images (CLAUDE.md): these are
 * simple geometric shapes drawn for this app on a 24 × 24 grid, stroked with
 * currentColor so they follow the text color and theme. SVG presentation
 * attributes are not inline styles, so they pass the Content Security
 * Policy. Icons are decorative (aria-hidden): the visible label next to
 * each one carries the meaning, or, for an icon-only button such as My
 * gear's − / +, the button's aria-label.
 *
 * Entry point: icon(name) -> SVGElement
 *
 * Design: DOCS/IMPLEMENTATION.md M3a (shell).
 */

const SVG = "http://www.w3.org/2000/svg";

/** Shapes per icon: [element, attributes] pairs. */
const SHAPES = /** @type {const} */ ({
  // A magnifier.
  search: [
    ["circle", { cx: 10.5, cy: 10.5, r: 6 }],
    ["path", { d: "M15 15l5.5 5.5" }],
  ],
  // Rows in a list, each led by a small gem.
  results: [
    ["path", { d: "M5 6l1.5-1.5L8 6 6.5 7.5z M5 12l1.5-1.5L8 12l-1.5 1.5z M5 18l1.5-1.5L8 18l-1.5 1.5z" }],
    ["path", { d: "M11 6h9 M11 12h9 M11 18h9" }],
  ],
  // The app's shield, with its gem.
  gear: [
    ["path", { d: "M12 3l7 2.5V11c0 4.4-2.9 7.8-7 10-4.1-2.2-7-5.6-7-10V5.5z" }],
    ["path", { d: "M12 8.5l2.5 3-2.5 3-2.5-3z" }],
  ],
  // A bookmark.
  saved: [["path", { d: "M7 3.5h10v17l-5-4-5 4z" }]],
  // Three sliders.
  settings: [
    ["path", { d: "M4 7h16 M4 12h16 M4 17h16" }],
    ["circle", { cx: 9, cy: 7, r: 1.8 }],
    ["circle", { cx: 15, cy: 12, r: 1.8 }],
    ["circle", { cx: 8, cy: 17, r: 1.8 }],
  ],
  // One more / one less (My gear's decoration counts).
  plus: [["path", { d: "M12 6v12 M6 12h12" }]],
  minus: [["path", { d: "M6 12h12" }]],
});

/**
 * @param {keyof typeof SHAPES} name
 * @returns {SVGSVGElement}
 */
export function icon(name) {
  const svg = document.createElementNS(SVG, "svg");
  for (const [attr, value] of Object.entries({
    viewBox: "0 0 24 24",
    width: "24",
    height: "24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.75",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
    class: "icon",
  })) {
    svg.setAttribute(attr, value);
  }
  for (const [tag, attrs] of SHAPES[name]) {
    const shape = document.createElementNS(SVG, tag);
    for (const [attr, value] of Object.entries(attrs)) shape.setAttribute(attr, String(value));
    svg.append(shape);
  }
  return svg;
}
