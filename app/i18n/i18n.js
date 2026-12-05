// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * i18n.js: locale selection and string lookup.
 *
 * Pure: plain data in, plain data out. No DOM, fetch or storage; loading the
 * strings.<locale>.json files is the caller's job (ui/main.js). Runs in the
 * browser and in Node tests alike.
 *
 * Entry points:
 *   pickLocale(languages, supported) -> the best supported locale
 *   createT(strings)                 -> t(key, params) lookup function
 *
 * Strings are flat objects ({"update.reload": "Reload", ...}). Placeholders
 * are written {name} and filled from params. A missing key renders as the key
 * itself, so a gap is visible instead of blank.
 *
 * Design: DOCS/PLAN.md §4 (i18n), CLAUDE.md "Every user-visible string goes
 * through i18n".
 */

/** Locales the app ships, in fallback order (the first one is the default). */
export const SUPPORTED_LOCALES = Object.freeze(["en", "es-419"]);

/**
 * Picks the first supported locale from the user's preference list.
 *
 * Exact matches win (case-insensitive). Otherwise the primary language
 * subtag decides, so any Spanish ("es", "es-MX", "es-ES") gets es-419, the
 * only Spanish the app ships. Falls back to supported[0].
 *
 * @param {readonly string[]} languages  e.g. navigator.languages
 * @param {readonly string[]} supported  e.g. SUPPORTED_LOCALES
 * @returns {string}
 */
export function pickLocale(languages, supported) {
  if (supported.length === 0) throw new Error("pickLocale: no supported locales");
  const byTag = new Map(supported.map((tag) => [tag.toLowerCase(), tag]));
  const byPrimary = new Map();
  for (const tag of supported) {
    const primary = tag.toLowerCase().split("-")[0];
    if (!byPrimary.has(primary)) byPrimary.set(primary, tag);
  }
  for (const raw of languages) {
    if (typeof raw !== "string" || raw === "") continue;
    const tag = raw.toLowerCase();
    const exact = byTag.get(tag);
    if (exact) return exact;
    const primary = byPrimary.get(tag.split("-")[0]);
    if (primary) return primary;
  }
  return supported[0];
}

/**
 * Returns the {name} placeholders used in a string, sorted and de-duplicated.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function placeholders(text) {
  const names = new Set();
  for (const match of text.matchAll(/\{(\w+)\}/g)) names.add(match[1]);
  return [...names].sort();
}

/**
 * Picks the plural form of a message: the key "<key>.<category>", where the
 * category comes from Intl.PluralRules for the locale ("one", "other", and in
 * Spanish also "many"), falling back to "<key>.other". The count is passed
 * to the message as {count}, formatted for the locale.
 *
 * @param {(key: string, params?: Readonly<Record<string, string | number>>) => string} t
 * @param {string} locale
 * @param {string} key
 * @param {number} count
 * @param {Readonly<Record<string, string | number>>} [params]
 * @returns {string}
 */
export function plural(t, locale, key, count, params = {}) {
  const category = new Intl.PluralRules(locale).select(count);
  const formatted = new Intl.NumberFormat(locale).format(count);
  const specific = `${key}.${category}`;
  const text = t(specific, { ...params, count: formatted });
  return text === specific ? t(`${key}.other`, { ...params, count: formatted }) : text;
}

/**
 * Builds the lookup function for one locale's strings.
 *
 * @param {Readonly<Record<string, string>>} strings
 * @returns {(key: string, params?: Readonly<Record<string, string | number>>) => string}
 */
export function createT(strings) {
  // Runs before ui/support.js checks the browser (the "update your browser"
  // screen itself is translated), so it sticks to long-supported built-ins.
  const has = (/** @type {object} */ object, /** @type {string} */ key) => Object.prototype.hasOwnProperty.call(object, key);
  return function t(key, params) {
    const text = has(strings, key) ? strings[key] : key;
    if (!params) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) => (has(params, name) ? String(params[name]) : whole));
  };
}
