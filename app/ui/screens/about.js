// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * about.js: the About screen: what the app is, credits, and license notices.
 *
 * UI edge. Carries the GPL's "Appropriate Legal Notices" for an interactive
 * program: the copyright, that there is no warranty, that the program may
 * be shared under the GPL, and where to read the license and get the source
 * (links from version.js, opened in the browser; the app never fetches
 * them). Credits the game data's source and the cross-check, and states that
 * game text and data belong to Capcom. The data's source and commit come
 * from the dataset's own manifest.json.
 *
 * Entry point: renderAbout(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md Decision 3, §1 (Credits), DOCS/IMPLEMENTATION.md M3a.
 */

import { APP_VERSION, LICENSE_URL, SOURCE_URL } from "../../version.js";
import { h } from "../dom.js";

/** @param {string} href @param {string} label */
const external = (href, label) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, label);

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderAbout(ctx) {
  const { t, manifest } = ctx;
  const source = manifest?.sources?.find((/** @type {any} */ s) => s.role === "primary");
  const date = source?.committedAt ? new Intl.DateTimeFormat(ctx.locale, { dateStyle: "long" }).format(new Date(source.committedAt)) : "";

  return h(
    "section",
    { class: "pane pane--narrow", "data-pane": "about", "aria-labelledby": "title-about" },
    h(
      "header",
      { class: "about-head" },
      h("img", { class: "about-mark", src: "./icons/icon-192.png", alt: "", width: "64", height: "64" }),
      h(
        "div",
        {},
        h("h1", { class: "screen-title", id: "title-about", tabindex: "-1" }, t("app.title")),
        h("p", { class: "meta" }, t("about.version", { version: APP_VERSION })),
      ),
    ),
    h("p", { class: "lede" }, t("about.summary")),
    h(
      "section",
      { class: "group", "aria-labelledby": "about-credits" },
      h("h2", { class: "group-title", id: "about-credits" }, t("about.creditsTitle")),
      h("p", {}, t("about.creditData")),
      h("p", {}, t("about.creditCheck")),
      source ? h("p", { class: "meta" }, t("about.dataVersion", { version: ctx.data.gameVersion, commit: String(source.commit).slice(0, 7), date })) : null,
    ),
    h(
      "section",
      { class: "group", "aria-labelledby": "about-license" },
      h("h2", { class: "group-title", id: "about-license" }, t("about.licenseTitle")),
      h("p", {}, t("about.copyright")),
      h("p", {}, t("about.gpl")),
      h("p", {}, t("about.warranty")),
      h("p", { class: "links" }, external(SOURCE_URL, t("about.sourceLink")), external(LICENSE_URL, t("about.licenseLink"))),
    ),
    h("p", { class: "meta" }, t("about.capcom")),
  );
}
