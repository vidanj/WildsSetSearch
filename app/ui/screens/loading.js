// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * loading.js: the start-up screen, saying what the app is doing.
 *
 * UI edge. index.html already shows the app icon and a moving bar from the
 * first paint, with no text (the language file has not arrived yet). Once
 * it has, main.js calls this to add the current step in words:
 *   download  "Loading game data…" (the data files, about 0.7 MB on a first visit)
 *   check     "Checking game data…" (core/data.js validation)
 * The step is a live status, so screen readers hear it too. The shell
 * replaces this screen when the app is ready.
 *
 * Entry point: renderLoading(root, {t, step})
 *
 * Design: DOCS/PLAN.md §4 (data boot), DOCS/IMPLEMENTATION.md M4c.
 */

import { h } from "../dom.js";

/**
 * @param {HTMLElement} root
 * @param {{t: (key: string) => string, step: 'download' | 'check'}} options
 */
export function renderLoading(root, { t, step }) {
  const text = t(step === "check" ? "loading.check" : "loading.download");
  const status = root.querySelector(".boot-step");
  if (status) {
    status.textContent = text;
    return;
  }
  root.replaceChildren(
    h(
      "div",
      { class: "boot" },
      h("img", { class: "boot-mark", src: "./icons/icon-192.png", alt: "", width: "64", height: "64" }),
      h("span", { class: "boot-bar" }),
      h("p", { class: "boot-step", role: "status" }, text),
    ),
  );
}
