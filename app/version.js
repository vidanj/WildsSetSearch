// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * version.js: the app's own version and its public links.
 *
 * Kept equal to package.json "version" (tests/repo-rules.test.js checks it).
 * The service worker's cache VERSION is separate: it is a content hash that
 * tools/precache.js writes into sw.js.
 *
 * The links are shown on the About screen as plain links the user can open
 * in a browser. The app never fetches them (it makes no network requests);
 * this is the one file allowed to hold absolute URLs (repo-rules test).
 *
 * Design: DOCS/PLAN.md §5 (releases), DOCS/IMPLEMENTATION.md M3a (About).
 */

export const APP_VERSION = "1.0.1";

/** Where the source code is (GPL-3.0: users must be able to get it). */
export const SOURCE_URL = "https://github.com/vidanj/WildsSetSearch";

/** The full license text. */
export const LICENSE_URL = "https://www.gnu.org/licenses/gpl-3.0.html";
