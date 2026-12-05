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
 * It covers:
 *   - settings: language ("auto" follows the device) and theme;
 *   - My gear: owned talismans (checked against the talisman limits,
 *     core/user-gear.js) and owned decoration counts;
 *   - backup files for export/import: {"format": "wss-backup", "version": 2,
 *     "app", "gameVersion", "exportedAt", "gear", "saved"}, where saved holds
 *     the saved searches and sets (core/saved.js). A version 1 file (gear
 *     only, from M3d) still imports: it replaces gear and leaves saved items
 *     alone. A file from a newer app version is refused rather than
 *     half-read, so an older copy of the app never drops part of a backup;
 *   - the backup state behind the export reminder: when the last export was,
 *     and whether gear or saved items changed since the last export or
 *     import.
 *
 * Entry points:
 *   readSettings(stored) -> {settings, issues, writable};  settingsToStore(settings)
 *   readGear(stored, data) -> {gear, skipped};  gearToStore(gear);  nextTalismanId(talismans);  clampOwned(value)
 *   makeBackup({gear, saved, appVersion, gameVersion, exportedAt});  readBackup(text, data)
 *   readBackupState(stored, hasData);  backupStateToStore(state)
 *
 * Design: DOCS/PLAN.md §4 (Storage, My gear, Saved), DOCS/IMPLEMENTATION.md M3a, M3d, M3e, M4a.
 */

import { nextId, readSaved } from "./saved.js";
import { validateTalisman } from "./user-gear.js";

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

// -- My gear: owned talismans and decorations ------------------------------

/**
 * @typedef {object} Gear
 * @property {import('./types.js').OwnedTalisman[]} talismans
 * @property {Record<string, number>} decorations  owned count per decoration id (only counts above 0)
 */

export const MAX_OWNED = 99;

/**
 * An owned decoration count: a whole number from 0 to MAX_OWNED. Anything
 * that is not a finite number counts as 0. My gear uses it for typed counts
 * and the − / + buttons, and readGear for saved and imported counts.
 * @param {unknown} value
 * @returns {number}
 */
export function clampOwned(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(MAX_OWNED, Math.max(0, Math.floor(value))) : 0;
}

/** @type {Readonly<Gear>} */
export const EMPTY_GEAR = Object.freeze({ talismans: [], decorations: {} });

/**
 * Checks saved or imported gear against the current data. Never throws:
 * a talisman with an unknown skill or that breaks the talisman limits is
 * skipped (counted in `skipped`), unknown decorations are skipped, counts
 * are clamped to 0..MAX_OWNED, and repeated talisman ids are renumbered.
 *
 * @param {unknown} stored
 * @param {import('./types.js').GameData} data
 * @returns {{gear: Gear, skipped: number}}
 */
export function readGear(stored, data) {
  /** @type {any} */
  const input = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
  let skipped = 0;

  /** @type {import('./types.js').OwnedTalisman[]} */
  const talismans = [];
  const ids = new Set();
  for (const raw of Array.isArray(input.talismans) ? input.talismans : []) {
    const candidate = {
      skills: Array.isArray(raw?.skills) ? raw.skills.filter((/** @type {unknown} */ s) => Array.isArray(s) && s.length === 2) : null,
      armorSlots: Array.isArray(raw?.armorSlots) ? [...raw.armorSlots].sort((a, b) => b - a) : null,
      weaponSlots: Array.isArray(raw?.weaponSlots) ? [...raw.weaponSlots].sort((a, b) => b - a) : null,
    };
    if (!candidate.skills || !candidate.armorSlots || !candidate.weaponSlots || validateTalisman(/** @type {any} */ (candidate), data).length > 0) {
      skipped += 1;
      continue;
    }
    let id = typeof raw.id === "string" && raw.id && !ids.has(raw.id) ? raw.id : nextTalismanId(talismans);
    while (ids.has(id)) id = nextTalismanId([...talismans, { id, skills: [], armorSlots: [], weaponSlots: [] }]);
    ids.add(id);
    talismans.push({ id, ...candidate });
  }

  /** @type {Record<string, number>} */
  const decorations = {};
  for (const [id, count] of Object.entries(input.decorations && typeof input.decorations === "object" ? input.decorations : {})) {
    if (!data.byId.decorations.has(id)) {
      skipped += 1;
      continue;
    }
    const n = clampOwned(count);
    if (n > 0) decorations[id] = n;
  }
  return { gear: { talismans, decorations }, skipped };
}

/** @param {Gear} gear */
export function gearToStore(gear) {
  return { schema: USERDATA_SCHEMA, talismans: gear.talismans, decorations: gear.decorations };
}

/**
 * A new talisman id: "t" followed by one more than the highest number in use.
 * @param {readonly {id: string}[]} talismans
 */
export function nextTalismanId(talismans) {
  return nextId(talismans, "t");
}

// -- Backup files (export / import) -----------------------------------------

export const BACKUP_FORMAT = "wss-backup";
export const BACKUP_VERSION = 2;

/** Codes readBackup can fail with (user-facing: err.<code>). */
export const BACKUP_CODES = Object.freeze(["backup-not-json", "backup-wrong-format", "backup-newer"]);

/**
 * The backup document. `exportedAt` comes from the caller (core has no clock).
 * @param {{gear: Gear, saved: import('./saved.js').Saved, appVersion: string, gameVersion: string, exportedAt: string}} parts
 */
export function makeBackup({ gear, saved, appVersion, gameVersion, exportedAt }) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: appVersion,
    gameVersion,
    exportedAt,
    gear: { talismans: gear.talismans, decorations: gear.decorations },
    saved: { searches: saved.searches, sets: saved.sets },
  };
}

/**
 * Reads a backup file's text. `saved` is null for a version 1 file, which
 * has no saved items (keep the current ones); `skipped` counts what was left
 * out of both parts.
 * @param {string} text
 * @param {import('./types.js').GameData} data
 * @returns {{ok: true, gear: Gear, saved: import('./saved.js').Saved | null, skipped: number} | {ok: false, code: string}}
 */
export function readBackup(text, data) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: "backup-not-json" };
  }
  if (!parsed || typeof parsed !== "object" || parsed.format !== BACKUP_FORMAT || !Number.isInteger(parsed.version)) {
    return { ok: false, code: "backup-wrong-format" };
  }
  if (parsed.version > BACKUP_VERSION) return { ok: false, code: "backup-newer" };
  const gear = readGear(parsed.gear, data);
  if (parsed.version < 2) return { ok: true, gear: gear.gear, saved: null, skipped: gear.skipped };
  const saved = readSaved(parsed.saved, data);
  return { ok: true, gear: gear.gear, saved: saved.saved, skipped: gear.skipped + saved.skipped };
}

// -- Backup state (the export reminder) -------------------------------------

/**
 * @typedef {object} BackupState
 * @property {string | null} exportedAt  ISO time of the last export from this device, if any
 * @property {boolean} changed  gear or saved items changed since the last export or import
 */

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * Reads the stored backup state. With nothing stored, data that already
 * exists counts as changed: it has never been in a backup from this app.
 * @param {unknown} stored
 * @param {boolean} hasData  whether My gear or Saved holds anything
 * @returns {BackupState}
 */
export function readBackupState(stored, hasData) {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return { exportedAt: null, changed: hasData };
  const value = /** @type {Record<string, unknown>} */ (stored);
  return {
    exportedAt: typeof value.exportedAt === "string" && ISO_TIME.test(value.exportedAt) ? value.exportedAt : null,
    changed: value.changed === true,
  };
}

/** @param {BackupState} state */
export function backupStateToStore(state) {
  return { schema: USERDATA_SCHEMA, exportedAt: state.exportedAt, changed: state.changed };
}
