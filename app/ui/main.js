// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * main.js: app bootstrap.
 *
 * UI edge. Picks the locale, loads that locale's strings, renders the M0
 * hello screen (title, app and cache versions, online/offline badge) and
 * starts the service worker update flow. Holds no game rules and no
 * user-visible text: every string comes from i18n.
 *
 * Later milestones replace the hello screen with the router and screens
 * (DOCS/IMPLEMENTATION.md M3a); this file stays the single entry point.
 *
 * Design: DOCS/PLAN.md §4 (UI), §5 (PWA).
 */

import { SUPPORTED_LOCALES, createT, pickLocale } from "../i18n/i18n.js";
import { APP_VERSION } from "../version.js";
import { h } from "./dom.js";
import { getServiceWorkerVersion, initPwa } from "./pwa.js";

/**
 * Loads one locale's UI strings (same-origin, precached by the service worker).
 *
 * @param {string} locale
 * @returns {Promise<Record<string, string>>}
 */
async function loadStrings(locale) {
  const url = new URL(`../i18n/strings.${locale}.json`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`strings.${locale}.json: HTTP ${response.status}`);
  return response.json();
}

async function boot() {
  const preferred = navigator.languages && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];
  const locale = pickLocale(preferred, SUPPORTED_LOCALES);
  const t = createT(await loadStrings(locale));

  document.documentElement.lang = locale;
  document.title = t("app.title");

  const root = document.getElementById("app");
  if (!root) throw new Error("index.html is missing #app");

  const badge = h("span", { class: "badge" });
  const renderBadge = () => {
    const offline = !navigator.onLine;
    badge.textContent = t(offline ? "status.offline" : "status.online");
    badge.classList.toggle("is-offline", offline);
  };
  window.addEventListener("online", renderBadge);
  window.addEventListener("offline", renderBadge);
  renderBadge();

  /** @param {string} cache */
  const versionText = (cache) => t("about.version", { app: APP_VERSION, cache });
  const version = h("p", { class: "meta" }, versionText("…"));

  root.replaceChildren(
    h("h1", {}, t("app.title")),
    h("p", { class: "tagline" }, t("app.tagline")),
    h("section", { class: "card" },
      h("p", {}, t("hello.status")),
      h("p", {}, badge),
      version,
    ),
  );

  const banner = h("div", { class: "banner", role: "status", hidden: true });
  document.body.append(banner);

  const reg = await initPwa({
    onUpdateReady(apply) {
      banner.replaceChildren(
        h("span", {}, t("update.available")),
        h("button", { type: "button", onclick: apply }, t("update.reload")),
      );
      banner.hidden = false;
    },
  });

  const cacheVersion = reg ? await getServiceWorkerVersion() : null;
  version.textContent = versionText(cacheVersion ?? t("about.noCache"));
}

boot().catch((error) => {
  console.error("Wilds Set Search failed to start:", error);
});
