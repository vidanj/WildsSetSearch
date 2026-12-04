// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * data-loader.js: fetch the game data files and load them.
 *
 * UI edge (fetch). Reads only the app's own files, which the service
 * worker has precached: data/versions.json, then for the default game
 * version its core.json, manifest.json and the names file of the active
 * locale. core.json is the same for every language, so it is fetched once
 * and kept; switching language fetches only the new names file.
 * core/data.js validates everything before the app uses it.
 *
 * Failures come back as a code for the error screen (never thrown):
 *   data-missing  a file could not be read (offline before the first visit
 *                 finished caching, or a broken install)
 *   data-invalid  the files loaded but failed validation; `detail` is the
 *                 first error code
 *
 * Entry point: loadGameData(locale) -> {ok: true, data, coreDoc, namesDoc, manifest} | {ok: false, code, detail}
 *
 * Design: DOCS/PLAN.md §4 (data boot), DOCS/IMPLEMENTATION.md M3a.
 */

import { loadData } from "../core/data.js";

/** @type {{version: string, core: any, manifest: any} | null} */
let kept = null;

/** @param {string} path */
async function readJson(path) {
  const response = await fetch(new URL(`../data/${path}`, import.meta.url));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

/**
 * @param {string} locale
 * @returns {Promise<{ok: true, data: import('../core/types.js').GameData, coreDoc: any, namesDoc: Record<string, any>, manifest: any} | {ok: false, code: 'data-missing' | 'data-invalid', detail: string}>}
 */
export async function loadGameData(locale) {
  let names;
  try {
    if (!kept) {
      const versions = await readJson("versions.json");
      const version = versions.default;
      const [core, manifest] = await Promise.all([readJson(`${version}/core.json`), readJson(`${version}/manifest.json`)]);
      kept = { version, core, manifest };
    }
    names = await readJson(`${kept.version}/names.${locale}.json`);
  } catch (error) {
    return { ok: false, code: "data-missing", detail: String(error) };
  }
  const namesDoc = { [locale]: names };
  const { data, issues } = loadData(kept.core, namesDoc);
  if (!data) {
    const first = issues.find((i) => i.level === "error");
    return { ok: false, code: "data-invalid", detail: first ? `${first.code} (${first.where})` : "unknown" };
  }
  return { ok: true, data, coreDoc: kept.core, namesDoc, manifest: kept.manifest };
}
