// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * placeholder.js: the stand-in for screens not built yet.
 *
 * UI edge. Search, Results, My gear and Saved arrive in M3b-M3e. Until then
 * each shows its title and one plain sentence saying what it will do, so
 * the shell, navigation and layouts can be checked now. Each real screen
 * replaces its use of this module.
 *
 * Entry point: renderPlaceholder(ctx, route) -> HTMLElement (a pane)
 *
 * Design: DOCS/IMPLEMENTATION.md M3a.
 */

import { h } from "../dom.js";

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {'search' | 'results' | 'gear' | 'saved'} route
 */
export function renderPlaceholder(ctx, route) {
  return h(
    "section",
    { class: "pane", "data-pane": route, "aria-labelledby": `title-${route}` },
    h("h1", { class: "screen-title", id: `title-${route}`, tabindex: "-1" }, ctx.t(`${route}.title`)),
    h("p", { class: "lede" }, ctx.t(`${route}.placeholder`)),
  );
}
