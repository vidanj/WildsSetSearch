// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search-status.js: one sentence describing the current search.
 *
 * UI edge (formatting only). Shared by the Search screen's action bar and
 * the Results screen, so both always say the same thing. Each outcome names
 * what happened and, when the search fell short, what to do next.
 *
 * Entry point: statusText(t, locale, search) -> string
 *
 * Design: DOCS/IMPLEMENTATION.md M3b.
 */

import { plural } from "../i18n/i18n.js";

/**
 * @typedef {object} SearchState
 * @property {'idle' | 'running' | 'complete' | 'incomplete' | 'truncated' | 'timeout' | 'cancelled' | 'error' | 'invalid'} status
 * @property {{key: string, build: import('../core/types.js').Build, evaluation: import('../core/types.js').Evaluation}[]} results
 * @property {number} elapsedMs
 * @property {import('../core/types.js').SearchRequest} [request]  the request this search ran
 * @property {import('../core/request-form.js').SearchForm} [form]  the form it ran with (saved with a set)
 * @property {number} [workers]  solver threads used (Settings diagnostics)
 * @property {number} [firstResultMs]  time until the first set arrived (Settings diagnostics)
 */

/**
 * @param {(key: string, params?: Record<string, string | number>) => string} t
 * @param {string} locale
 * @param {SearchState} search
 */
export function statusText(t, locale, search) {
  const count = search.results.length;
  const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(search.elapsedMs / 1000);
  switch (search.status) {
    case "idle":
      return t("results.idle");
    case "running":
      return plural(t, locale, "results.running", count);
    case "complete":
      return count === 0 ? t("results.none") : plural(t, locale, "results.complete", count, { seconds });
    case "truncated":
      return plural(t, locale, "results.truncated", count);
    case "timeout":
    case "incomplete":
      return plural(t, locale, "results.timeout", count);
    case "cancelled":
      return plural(t, locale, "results.cancelled", count);
    case "invalid":
      return t("results.invalid");
    default:
      return t("results.error");
  }
}
