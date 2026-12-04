// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * data-loader.js: fetch the game data files and load them.
 *
 * UI edge (fetch). Reads only the app's own files, which the service
 * worker has precached: data/versions.json, then for the default game
 * version its core.json, manifest.json and names files. core.json is the
 * same for every language, so it is fetched once and kept. The active
 * locale's names are loaded and validated with the data; the other
 * supported locale's names are fetched too, only so searches match a name
 * typed in either language (a failure there is not fatal: search then
 * matches the active language only). core/data.js validates everything
 * before the app uses it.
 *
 * Failures come back as a code for the error screen (never thrown):
 *   data-missing  a file could not be read (offline before the first visit
 *                 finished caching, or a broken install)
 *   data-invalid  the files loaded but failed validation; `detail` is the
 *                 first error code
 *
 * Entry point:
 *   loadGameData(locale, allLocales)
 *     -> {ok: true, data, coreDoc, namesDoc, otherNames, manifest} | {ok: false, code, detail}
 *
 * Design: DOCS/PLAN.md §4 (data boot), DOCS/IMPLEMENTATION.md M3a-M3b.
 */

import { loadData } from "../core/data.js";

/** @type {{version: string, core: any, manifest: any} | null} */
let kept = null;
/** @type {Map<string, any>} */
const namesKept = new Map();

/** @param {string} path */
async function readJson(path) {
  const response = await fetch(new URL(`../data/${path}`, import.meta.url));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

/** @param {string} locale */
async function namesFor(locale) {
  if (!namesKept.has(locale)) namesKept.set(locale, await readJson(`${kept?.version}/names.${locale}.json`));
  return namesKept.get(locale);
}

/**
 * @param {string} locale
 * @param {readonly string[]} allLocales
 * @returns {Promise<{ok: true, data: import('../core/types.js').GameData, coreDoc: any, namesDoc: Record<string, any>, otherNames: any[], manifest: any} | {ok: false, code: 'data-missing' | 'data-invalid', detail: string}>}
 */
export async function loadGameData(locale, allLocales) {
  let names;
  try {
    if (!kept) {
      const versions = await readJson("versions.json");
      const version = versions.default;
      const [core, manifest] = await Promise.all([readJson(`${version}/core.json`), readJson(`${version}/manifest.json`)]);
      kept = { version, core, manifest };
    }
    names = await namesFor(locale);
  } catch (error) {
    return { ok: false, code: "data-missing", detail: String(error) };
  }
  const namesDoc = { [locale]: names };
  const { data, issues } = loadData(kept.core, namesDoc);
  if (!data) {
    const first = issues.find((i) => i.level === "error");
    return { ok: false, code: "data-invalid", detail: first ? `${first.code} (${first.where})` : "unknown" };
  }
  const otherNames = [];
  for (const other of allLocales) {
    if (other === locale) continue;
    try {
      otherNames.push(await namesFor(other));
    } catch (error) {
      console.warn(`names.${other}.json not available; search matches ${locale} names only`, error);
    }
  }
  return { ok: true, data, coreDoc: kept.core, namesDoc, otherNames, manifest: kept.manifest };
}
