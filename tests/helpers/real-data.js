// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * real-data.js: load the committed game data from app/data with node:fs.
 *
 * Test helper. Reads app/data/versions.json, then the default version's
 * core.json and both names files: the same files the app fetches.
 *
 *   readDataset()  -> {version, dir, core, names, manifest}
 *   realData()     -> loadData(core, names).data (cached)
 *
 * Design: DOCS/IMPLEMENTATION.md M2a (data-committed test).
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { loadData } from "../../app/core/data.js";

const DATA_DIR = fileURLToPath(new URL("../../app/data/", import.meta.url));

/** @param {string} path */
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

export function readDataset() {
  const versions = readJson(`${DATA_DIR}versions.json`);
  const version = versions.default;
  const dir = `${DATA_DIR}${version}/`;
  return {
    version,
    dir,
    core: readJson(`${dir}core.json`),
    names: { en: readJson(`${dir}names.en.json`), "es-419": readJson(`${dir}names.es-419.json`) },
    manifest: readJson(`${dir}manifest.json`),
  };
}

let cached;
export function realData() {
  if (!cached) {
    const { core, names } = readDataset();
    const { data, issues } = loadData(core, names);
    if (!data) throw new Error(`committed data does not load: ${JSON.stringify(issues.slice(0, 5))}`);
    cached = data;
  }
  return cached;
}
