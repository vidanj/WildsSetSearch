// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * saved.js: saved searches and saved sets, checked against the current data.
 *
 * Pure: stored values in, checked values out (the UI does the storing). It
 * covers:
 *   - a saved search: an id, a name and a search form;
 *   - a saved set: an id, a name, the build, and the form of the search that
 *     found it. The build carries everything it needs, an owned talisman's
 *     skills and slots included, so it reads the same after My gear or the
 *     Search form change.
 * readSaved never throws. A search's form goes through normalizeForm (ids
 * that no longer exist are dropped, as for the Search screen's own form). A
 * set that is malformed, or that names an armor piece, charm, decoration or
 * skill the current data does not have, is left out and counted in
 * `skipped`; the UI says so. A set that reads but no longer passes
 * evaluateBuild (a data update changed a slot or a skill's max) is kept: the
 * UI re-checks every set with evaluateBuild when it shows it, and warns.
 *
 * Names are trimmed, their runs of spaces collapsed, and cut to NAME_MAX
 * characters. An empty name is kept as "" and the UI shows a description
 * instead.
 *
 * Entry points:
 *   EMPTY_SAVED, NAME_MAX, SAVED_SCHEMA
 *   readSaved(stored, data) -> {saved, skipped};  savedToStore(saved)
 *   cleanName(text) -> string
 *   nextId(items, prefix) -> string   e.g. "s3" after "s1" and "s2"
 *
 * Design: DOCS/PLAN.md §4 (Saved), DOCS/IMPLEMENTATION.md M3e.
 */

import { evaluateBuild } from "./evaluate.js";
import { normalizeForm } from "./request-form.js";

/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {import('./types.js').Build} Build */
/** @typedef {import('./request-form.js').SearchForm} SearchForm */

/**
 * @typedef {object} SavedSearch
 * @property {string} id
 * @property {string} name
 * @property {SearchForm} form
 */

/**
 * @typedef {object} SavedSet
 * @property {string} id
 * @property {string} name
 * @property {SearchForm} form  the search that found the set
 * @property {Build} build
 */

/**
 * @typedef {object} Saved
 * @property {SavedSearch[]} searches  in the order they were saved
 * @property {SavedSet[]} sets  in the order they were saved
 */

export const SAVED_SCHEMA = 1;
export const NAME_MAX = 60;

/** @type {Readonly<Saved>} */
export const EMPTY_SAVED = Object.freeze({ searches: [], sets: [] });

/** evaluateBuild codes that mean the set names something this data lacks. */
const UNREADABLE = new Set(["unknown-armor", "unknown-charm", "unknown-decoration", "unknown-skill", "unknown-slot-source", "wrong-part"]);

/** @param {unknown} value @returns {value is Record<string, any>} */
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {unknown} value @returns {unknown[]} */
const list = (value) => (Array.isArray(value) ? value : []);

/**
 * @param {unknown} text
 * @returns {string}
 */
export function cleanName(text) {
  return typeof text === "string" ? text.trim().replace(/\s+/g, " ").slice(0, NAME_MAX).trimEnd() : "";
}

/**
 * A new id: the prefix followed by one more than the highest number in use
 * with that prefix.
 * @param {readonly {id: string}[]} items
 * @param {string} prefix
 */
export function nextId(items, prefix) {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  let highest = 0;
  for (const { id } of items) {
    const match = pattern.exec(id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}${highest + 1}`;
}

/**
 * The stored id when it is a fresh string, otherwise a new one.
 * @param {unknown} id
 * @param {{id: string}[]} kept
 * @param {string} prefix
 */
function pickId(id, kept, prefix) {
  return typeof id === "string" && id && !kept.some((item) => item.id === id) ? id : nextId(kept, prefix);
}

/**
 * A copy of a stored build with only the fields a build has, or null when
 * its shape is wrong (evaluateBuild then checks every id and value).
 * @param {unknown} raw
 * @param {GameData} data
 * @returns {Build | null}
 */
function cleanBuild(raw, data) {
  if (!isObject(raw)) return null;
  const refs = (/** @type {unknown[]} */ items) => items.map((ref) => (Array.isArray(ref) ? [ref[0], ref[1]] : ref));

  const w = raw.weapon;
  if (!isObject(w) || !Array.isArray(w.slots) || !Array.isArray(w.skills)) return null;
  /** @type {import('./types.js').WeaponInput} */
  const weapon = { slots: [...w.slots], skills: /** @type {any} */ (refs(w.skills)) };
  if (typeof w.setSkill === "string" && w.setSkill) weapon.setSkill = w.setSkill;
  if (typeof w.groupSkill === "string" && w.groupSkill) weapon.groupSkill = w.groupSkill;

  if (!isObject(raw.armor)) return null;
  /** @type {Build['armor']} */
  const armor = {};
  for (const part of data.limits.parts) {
    const id = raw.armor[part] ?? null;
    if (id !== null && typeof id !== "string") return null;
    armor[part] = id;
  }

  /** @type {Build['talisman']} */
  let talisman = null;
  const t = raw.talisman ?? null;
  if (t !== null) {
    if (!isObject(t)) return null;
    if (typeof t.charm === "string") talisman = { charm: t.charm };
    else if (isObject(t.user) && Array.isArray(t.user.skills) && Array.isArray(t.user.armorSlots) && Array.isArray(t.user.weaponSlots)) {
      talisman = { user: { skills: /** @type {any} */ (refs(t.user.skills)), armorSlots: [...t.user.armorSlots], weaponSlots: [...t.user.weaponSlots] } };
    } else return null;
  }

  if (!isObject(raw.decorations)) return null;
  /** @type {Build['decorations']} */
  const decorations = {};
  for (const [source, ids] of Object.entries(raw.decorations)) {
    if (!Array.isArray(ids) || !ids.every((id) => id === null || typeof id === "string")) return null;
    /** @type {any} */ (decorations)[source] = [...ids];
  }
  return { weapon, armor, talisman, decorations };
}

/**
 * Checks saved or imported searches and sets against the current data.
 * @param {unknown} stored
 * @param {GameData} data
 * @returns {{saved: Saved, skipped: number}}
 */
export function readSaved(stored, data) {
  const input = isObject(stored) ? stored : {};
  let skipped = 0;

  /** @type {SavedSearch[]} */
  const searches = [];
  for (const raw of list(input.searches)) {
    if (!isObject(raw) || !isObject(raw.form)) {
      skipped += 1;
      continue;
    }
    searches.push({ id: pickId(raw.id, searches, "s"), name: cleanName(raw.name), form: normalizeForm(raw.form, data).form });
  }

  /** @type {SavedSet[]} */
  const sets = [];
  for (const raw of list(input.sets)) {
    const build = isObject(raw) && isObject(raw.form) ? cleanBuild(raw.build, data) : null;
    if (!build) {
      skipped += 1;
      continue;
    }
    const form = normalizeForm(/** @type {Record<string, any>} */ (raw).form, data).form;
    const { issues } = evaluateBuild(build, data, { gogmaCountsAsPiece: form.options.gogmaCountsAsPiece });
    if (issues.some((issue) => UNREADABLE.has(issue.code))) {
      skipped += 1;
      continue;
    }
    sets.push({ id: pickId(/** @type {Record<string, any>} */ (raw).id, sets, "b"), name: cleanName(/** @type {Record<string, any>} */ (raw).name), form, build });
  }
  return { saved: { searches, sets }, skipped };
}

/** @param {Saved} saved */
export function savedToStore(saved) {
  return { schema: SAVED_SCHEMA, searches: saved.searches, sets: saved.sets };
}
