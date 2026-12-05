// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * support.js: does this browser have what the app needs?
 *
 * UI edge (reads the browser's globals, which are passed in so tests can
 * use a fake). The supported floor is Chrome and Edge 98 (structuredClone
 * arrived there; module workers, <dialog> and Intl.PluralRules are older).
 * main.js checks this before starting and shows the "update your browser"
 * screen when something is missing, instead of an app that breaks halfway.
 * tests/compat.test.js keeps the code from using features newer than the
 * floor.
 *
 * A browser too old to parse the app's modules at all (before Chrome 80)
 * never reaches this check; that is accepted.
 *
 * Entry points: MIN_BROWSER, UNSUPPORTED_CODE, missingFeatures(globals) -> string[]
 *
 * Design: DOCS/PLAN.md § Risks (Android WebView/Chrome differences), DOCS/IMPLEMENTATION.md M4a.
 */

export const MIN_BROWSER = "Chrome / Edge 98";

/** The error screen's code (err.browser-unsupported). */
export const UNSUPPORTED_CODE = "browser-unsupported";

/**
 * Names of the missing features; empty when everything is there.
 * @param {any} g  the browser's global object (globalThis)
 * @returns {string[]}
 */
export function missingFeatures(g) {
  /** @type {[string, () => boolean][]} */
  const checks = [
    ["structuredClone", () => typeof g.structuredClone === "function"],
    ["Intl.PluralRules", () => typeof g.Intl?.PluralRules === "function"],
    ["Worker", () => typeof g.Worker === "function"],
    ["dialog", () => typeof g.HTMLDialogElement?.prototype?.showModal === "function"],
  ];
  return checks.filter(([, ok]) => !ok()).map(([name]) => name);
}
