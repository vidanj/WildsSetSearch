// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * error.js: the screen shown when the app cannot start.
 *
 * UI edge. Shown instead of the shell when the game data is missing or
 * fails validation (ui/data-loader.js codes), or when the browser is too
 * old (ui/support.js). It says what went wrong in the interface's voice,
 * with the code for bug reports, and offers two ways out: try again, or
 * delete this app's saved data (after a confirmation) and try again, so a
 * corrupted save can never lock someone out. The second is left out when
 * saved data cannot be the cause (allowReset: false).
 *
 * Entry point: renderError(root, {t, code, detail, storage, allowReset})
 *
 * Design: DOCS/PLAN.md §4 (error screen), DOCS/IMPLEMENTATION.md M3a, M4a.
 */

import { h } from "../dom.js";

/**
 * @param {HTMLElement} root
 * @param {{t: (key: string, params?: Record<string, string | number>) => string, code: string, detail: string, storage: import('../storage.js').Storage, allowReset?: boolean}} options
 */
export function renderError(root, { t, code, detail, storage, allowReset = true }) {
  const retry = () => location.reload();
  const reset = () => {
    if (!confirm(t("error.resetConfirm"))) return;
    storage.clearAll();
    location.reload();
  };
  root.replaceChildren(
    h(
      "section",
      { class: "pane pane--narrow error-screen", "aria-labelledby": "title-error" },
      h("img", { class: "about-mark", src: "./icons/icon-192.png", alt: "", width: "64", height: "64" }),
      h("h1", { class: "screen-title", id: "title-error", tabindex: "-1" }, t("error.title")),
      h("p", { class: "lede" }, t(`err.${code}`, { code: detail })),
      h(
        "p",
        { class: "actions" },
        h("button", { class: "button button--primary", type: "button", onclick: retry }, t("error.reload")),
        allowReset ? h("button", { class: "button button--danger", type: "button", onclick: reset }, t("error.reset")) : null,
      ),
    ),
  );
}
