// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * version.js: the app's own version, shown in the UI.
 *
 * Kept equal to package.json "version" (tests/repo-rules.test.js checks it).
 * The service worker's cache VERSION is separate: it is a content hash that
 * tools/precache.js writes into sw.js.
 *
 * Design: DOCS/PLAN.md §5 (releases).
 */

export const APP_VERSION = "0.1.0";
