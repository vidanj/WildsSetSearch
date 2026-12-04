// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * router.js: hash routes ("#/search", "#/settings", ...).
 *
 * UI edge. Hash routes work offline, from any subpath, and need no server
 * rewrites. parseRoute and hrefFor are pure (tested in Node); startRouter
 * listens for hash changes.
 *
 * Routes: search, results, gear, saved, settings, about. Anything else,
 * including an empty hash, goes to search.
 *
 * Entry points: ROUTES, parseRoute(hash), hrefFor(route), startRouter(onRoute)
 *
 * Design: DOCS/PLAN.md §4 (UI), DOCS/IMPLEMENTATION.md M3a.
 */

export const ROUTES = Object.freeze(["search", "results", "gear", "saved", "settings", "about"]);

/** @typedef {'search' | 'results' | 'gear' | 'saved' | 'settings' | 'about'} Route */

/**
 * @param {string} hash  e.g. location.hash
 * @returns {Route}
 */
export function parseRoute(hash) {
  const name = String(hash ?? "").replace(/^#\/?/, "").split(/[/?]/)[0];
  return /** @type {Route} */ (ROUTES.includes(name) ? name : "search");
}

/** @param {Route} route */
export function hrefFor(route) {
  return `#/${route}`;
}

/**
 * Calls onRoute now and on every hash change. Returns a function that stops listening.
 * @param {(route: Route) => void} onRoute
 */
export function startRouter(onRoute) {
  const handle = () => onRoute(parseRoute(location.hash));
  window.addEventListener("hashchange", handle);
  handle();
  return () => window.removeEventListener("hashchange", handle);
}
