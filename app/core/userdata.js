// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * userdata.js: the shape of what the app saves on the device, and its upgrades.
 *
 * Pure: stored values in, checked values out (ui/storage.js does the actual
 * reading and writing). Everything saved carries a schema version; an older
 * version is upgraded step by step through MIGRATIONS, a newer one (saved
 * by a later app version) is left untouched and reported, and anything
 * malformed falls back to defaults with a warning, so bad saved data can
 * never stop the app from starting.
 *
 * Today it covers settings: language ("auto" follows the device) and theme
 * ("auto" follows the device). Talismans, owned decorations and saved
 * searches join in M3d-M3e, with the export/import format.
 *
 * Entry points:
 *   readSettings(stored) -> {settings, issues, writable}
 *   DEFAULT_SETTINGS, USERDATA_SCHEMA
 *
 * Design: DOCS/PLAN.md §4 (Storage), DOCS/IMPLEMENTATION.md M3a.
 */

/** @typedef {import('./types.js').Issue} Issue */

/**
 * @typedef {object} Settings
 * @property {'auto' | 'en' | 'es-419'} locale
 * @property {'auto' | 'light' | 'dark'} theme
 */

export const USERDATA_SCHEMA = 1;

/** @type {Readonly<Settings>} */
export const DEFAULT_SETTINGS = Object.freeze({ locale: "auto", theme: "auto" });

const ALLOWED = /** @type {const} */ ({
  locale: ["auto", "en", "es-419"],
  theme: ["auto", "light", "dark"],
});

/**
 * Upgrades from schema n to n + 1, keyed by n. Empty while there is only
 * schema 1; a future change adds an entry here instead of breaking old data.
 * @type {Record<number, (value: any) => any>}
 */
export const MIGRATIONS = {};

/**
 * @param {unknown} stored  the parsed saved value, or null when nothing is saved
 * @returns {{settings: Settings, issues: Issue[], writable: boolean}}
 *   writable is false when the data comes from a newer app version (do not overwrite it)
 */
export function readSettings(stored) {
  /** @type {Issue[]} */
  const issues = [];
  if (stored === null || stored === undefined) return { settings: { ...DEFAULT_SETTINGS }, issues, writable: true };
  if (typeof stored !== "object" || Array.isArray(stored)) {
    issues.push({ level: "warning", code: "settings-malformed", where: "settings" });
    return { settings: { ...DEFAULT_SETTINGS }, issues, writable: true };
  }

  /** @type {any} */
  let value = { ...stored };
  let schema = Number.isInteger(value.schema) ? value.schema : 1;
  if (schema > USERDATA_SCHEMA) {
    issues.push({ level: "warning", code: "settings-newer", where: "settings", detail: `schema ${schema}` });
    return { settings: { ...DEFAULT_SETTINGS, ...pickValid(value, issues) }, issues, writable: false };
  }
  while (schema < USERDATA_SCHEMA) {
    const step = MIGRATIONS[schema];
    if (!step) {
      issues.push({ level: "warning", code: "settings-malformed", where: "settings", detail: `no upgrade from schema ${schema}` });
      return { settings: { ...DEFAULT_SETTINGS }, issues, writable: true };
    }
    value = step(value);
    schema += 1;
  }
  return { settings: { ...DEFAULT_SETTINGS, ...pickValid(value, issues) }, issues, writable: true };
}

/**
 * Keeps the known keys whose values are allowed.
 * @param {any} value
 * @param {Issue[]} issues
 * @returns {Partial<Settings>}
 */
function pickValid(value, issues) {
  /** @type {any} */
  const out = {};
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    if (!(key in value)) continue;
    if (/** @type {readonly string[]} */ (allowed).includes(value[key])) out[key] = value[key];
    else issues.push({ level: "warning", code: "settings-value", where: `settings ${key}`, detail: String(value[key]) });
  }
  return out;
}

/**
 * The value to save for these settings.
 * @param {Settings} settings
 */
export function settingsToStore(settings) {
  return { schema: USERDATA_SCHEMA, locale: settings.locale, theme: settings.theme };
}
