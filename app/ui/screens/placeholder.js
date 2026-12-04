// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * placeholder.js: the stand-in for screens not built yet.
 *
 * UI edge. Only Saved still uses it, until M3e builds that screen: it shows
 * the title and one plain sentence saying what the screen will do, so the
 * shell and navigation stay complete. The real screen replaces this module.
 *
 * Entry point: renderPlaceholder(ctx, route) -> HTMLElement (a pane)
 *
 * Design: DOCS/IMPLEMENTATION.md M3a.
 */

import { h } from "../dom.js";

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {'saved'} route
 */
export function renderPlaceholder(ctx, route) {
  return h(
    "section",
    { class: "pane", "data-pane": route, "aria-labelledby": `title-${route}` },
    h("h1", { class: "screen-title", id: `title-${route}`, tabindex: "-1" }, ctx.t(`${route}.title`)),
    h("p", { class: "lede" }, ctx.t(`${route}.placeholder`)),
  );
}
