// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * check-build.js: compare our results with sets found by other set builders.
 *
 * Developer tool (Node built-ins only). It reads a reference-search file
 * (format below): for each search, what each builder found, and a few of
 * their sets copied from their screen by name. For every search it runs our
 * solver; for every pasted set it answers two questions:
 *   1. With their decorations, does the set give the requested skills in
 *      our data? (evaluateBuild, after placing the decorations largest
 *      first, each in the smallest free slot of its kind that fits.)
 *   2. Does our solver build that exact armor and talisman combination?
 *      (The search again, limited to those five pieces and that talisman.)
 * Verdicts:
 *   agrees              1 yes, 2 yes
 *   our solver misses   1 yes, 2 no: a solver bug to fix first
 *   other decorations   1 no, 2 yes: their placement differs, ours works
 *   data differs        1 no, 2 no: a data difference or their mistake
 * and per search, whether "found / none" agrees with ours. It exits with 1
 * when any set is missed by our solver or a builder found sets where we
 * found none, so the disagreements that matter are hard to overlook.
 *
 * Names are matched in English or Spanish, ignoring case, accents, and
 * "[1]"-style size marks (α, β, γ also match "alpha", "beta", "gamma").
 *
 * File format (JSON):
 *   {"format": "wss-reference-searches", "version": 1, "searches": [{
 *     "id": "R01", "title": "…",
 *     "skills": {"Peak Performance": 3, …},
 *     "weapon": {"slots": [3, 2, 1], "skills": {"Attack Boost": 1}},
 *     "talismans": "none" | "craftable" | "mine",
 *     "ownedTalismans": [{"skills": {…}, "armorSlots": [2, 1], "weaponSlots": [1]}],
 *     "decorations": "all" | "none",
 *     "rarity": [1, 8],
 *     "builders": {"<builder>": {"dataVersion": "…", "found": true | false | null,
 *       "sets": [{"armor": [five piece names, any order],
 *                 "talisman": null | "<charm name>" | {"skills": {…}, "armorSlots": [], "weaponSlots": []},
 *                 "decorations": ["Attack Jewel II [2]", …]}]}}}]}
 *
 * Usage:
 *   node tools/check-build.js <file.json>             every search
 *   node tools/check-build.js <file.json> --only R07  one search
 *
 * Exports (used by the tests): createResolver, placeDecorations, toRequest, checkSet
 *
 * Design: DOCS/PLAN.md § Verification (results check), DOCS/IMPLEMENTATION.md M5a.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadData } from "../app/core/data.js";
import { evaluateBuild } from "../app/core/evaluate.js";
import { satisfies } from "../app/core/skills.js";
import { runLocal } from "../app/core/solver/index.js";
import { fold } from "../app/core/text.js";

const DATA = fileURLToPath(new URL("../app/data/", import.meta.url));
const SET_CAP = 200;

/** @typedef {import('../app/core/types.js').GameData} GameData */

/**
 * Looks names up in every loaded language. Throws with a clear message
 * when a name is unknown or matches more than one record.
 * @param {GameData} data
 */
export function createResolver(data) {
  const strip = (/** @type {string} */ text) => fold(text.replace(/\[\d+\]/g, " "));
  /** @param {(names: any) => Record<string, string>} pick */
  const index = (pick) => {
    /** @type {Map<string, Set<string>>} */
    const exact = new Map();
    /** @type {Map<string, Set<string>>} */
    const loose = new Map();
    for (const names of Object.values(/** @type {Record<string, any>} */ (data.names))) {
      for (const [id, name] of Object.entries(pick(names) ?? {})) {
        for (const [map, key] of [[exact, fold(name)], [loose, strip(name)]]) {
          const ids = /** @type {Map<string, Set<string>>} */ (map).get(/** @type {string} */ (key)) ?? new Set();
          ids.add(id);
          /** @type {Map<string, Set<string>>} */ (map).set(/** @type {string} */ (key), ids);
        }
      }
    }
    return { exact, loose };
  };
  const indexes = {
    skill: index((n) => Object.fromEntries(Object.entries(n.skills ?? {}).map(([id, s]) => [id, /** @type {any} */ (s).name]))),
    armor: index((n) => n.armor),
    decoration: index((n) => n.decorations),
    charm: index((n) => n.charms),
  };
  /**
   * @param {'skill' | 'armor' | 'decoration' | 'charm'} kind
   * @param {string} name
   * @returns {string}
   */
  return function resolve(kind, name) {
    const { exact, loose } = indexes[kind];
    const ids = exact.get(fold(name)) ?? loose.get(strip(name));
    if (!ids) throw new Error(`unknown ${kind} "${name}"`);
    if (ids.size > 1) throw new Error(`${kind} "${name}" matches ${[...ids].join(", ")}; use the exact name`);
    return /** @type {string} */ ([...ids][0]);
  };
}

/**
 * Places decorations in a build's slots: largest first, each in the
 * smallest free slot of its kind (weapon or armor) that fits. With nested
 * slot sizes this places a set of decorations whenever any placement can.
 * @param {GameData} data
 * @param {import('../app/core/types.js').Build} build  without decorations
 * @param {string[]} decorationIds
 * @returns {{decorations: import('../app/core/types.js').Build['decorations'], unplaced: string[]}}
 */
export function placeDecorations(data, build, decorationIds) {
  /** @type {Record<string, number[]>} */
  const slotsBySource = { weapon: [...build.weapon.slots] };
  for (const part of data.limits.parts) {
    const id = build.armor[part];
    slotsBySource[part] = id ? [...(/** @type {any} */ (data.byId.armor.get(id))?.slots ?? [])] : [];
  }
  const t = build.talisman;
  const charm = t && "charm" in t ? data.byId.charms.get(t.charm) : null;
  slotsBySource.talismanArmor = t && "user" in t ? [...t.user.armorSlots] : charm ? [...charm.armorSlots] : [];
  slotsBySource.talismanWeapon = t && "user" in t ? [...t.user.weaponSlots] : charm ? [...charm.weaponSlots] : [];

  /** @type {Record<string, (string | null)[]>} */
  const placed = Object.fromEntries(Object.entries(slotsBySource).map(([source, sizes]) => [source, sizes.map(() => null)]));
  const unplaced = [];
  const decos = decorationIds
    .map((id) => /** @type {import('../app/core/types.js').Decoration} */ (data.byId.decorations.get(id)))
    .sort((a, b) => b.size - a.size);
  for (const deco of decos) {
    let best = null;
    for (const [source, sizes] of Object.entries(slotsBySource)) {
      const kind = source === "weapon" || source === "talismanWeapon" ? "weapon" : "armor";
      if (kind !== deco.kind) continue;
      sizes.forEach((size, i) => {
        if (placed[source][i] === null && size >= deco.size && (!best || size < best.size)) best = { source, i, size };
      });
    }
    if (best) placed[/** @type {any} */ (best).source][/** @type {any} */ (best).i] = deco.id;
    else unplaced.push(deco.id);
  }
  return { decorations: /** @type {any} */ (placed), unplaced };
}

/**
 * The solver request for a reference search (names resolved to ids).
 * @param {any} search
 * @param {ReturnType<typeof createResolver>} resolve
 * @returns {Partial<import('../app/core/types.js').SearchRequest>}
 */
export function toRequest(search, resolve) {
  const skillMap = (/** @type {Record<string, number>} */ named = {}) =>
    Object.fromEntries(Object.entries(named).map(([name, level]) => [resolve("skill", name), level]));
  const refs = (/** @type {Record<string, number>} */ named = {}) => /** @type {[string, number][]} */ (Object.entries(skillMap(named)));
  const owned = (search.ownedTalismans ?? []).map((/** @type {any} */ t, /** @type {number} */ i) => ({
    id: `t${i + 1}`,
    skills: refs(t.skills),
    armorSlots: [...(t.armorSlots ?? [])],
    weaponSlots: [...(t.weaponSlots ?? [])],
  }));
  const [minRarity, maxRarity] = search.rarity ?? [1, 8];
  return {
    skills: skillMap(search.skills),
    weapon: { slots: [...(search.weapon?.slots ?? [])], skills: refs(search.weapon?.skills) },
    talismans: { mode: search.talismans ?? "none", owned },
    decorations: { mode: search.decorations ?? "all", owned: {} },
    filters: { minRarity, maxRarity, include: {}, exclude: [] },
  };
}

/**
 * Checks one builder set against our data and solver.
 * @param {GameData} data
 * @param {Partial<import('../app/core/types.js').SearchRequest>} request
 * @param {any} set
 * @param {ReturnType<typeof createResolver>} resolve
 */
export function checkSet(data, request, set, resolve) {
  /** @type {Record<string, string>} */
  const armor = {};
  for (const name of set.armor ?? []) {
    const id = resolve("armor", name);
    const part = /** @type {any} */ (data.byId.armor.get(id)).part;
    if (armor[part]) throw new Error(`two ${part} pieces: "${armor[part]}" and "${id}"`);
    armor[part] = id;
  }
  const missingParts = data.limits.parts.filter((part) => !armor[part]);
  if (missingParts.length) throw new Error(`no piece for ${missingParts.join(", ")}`);

  /** @type {import('../app/core/types.js').Build['talisman']} */
  let talisman = null;
  /** @type {import('../app/core/types.js').OwnedTalisman[]} */
  let asOwned = [];
  if (typeof set.talisman === "string") {
    const charm = /** @type {any} */ (data.byId.charms.get(resolve("charm", set.talisman)));
    talisman = { charm: charm.id };
    asOwned = [{ id: "t1", skills: charm.skills, armorSlots: charm.armorSlots, weaponSlots: charm.weaponSlots }];
  } else if (set.talisman) {
    const user = /** @type {any} */ (toRequest({ ownedTalismans: [set.talisman] }, resolve).talismans).owned[0];
    talisman = { user: { skills: user.skills, armorSlots: user.armorSlots, weaponSlots: user.weaponSlots } };
    asOwned = [user];
  }

  const bare = { weapon: /** @type {any} */ (request.weapon), armor, talisman, decorations: {} };
  const decorationIds = (set.decorations ?? []).map((/** @type {string} */ name) => resolve("decoration", name));
  const { decorations, unplaced } = placeDecorations(data, bare, decorationIds);
  const evaluation = evaluateBuild({ ...bare, decorations }, data, { gogmaCountsAsPiece: false });
  const levels = Object.fromEntries(Object.entries(evaluation.skills).map(([id, s]) => [id, s.level]));
  const forbidden = request.decorations?.mode === "none" && decorationIds.length > 0;
  if (forbidden) unplaced.push(...decorationIds.map((id) => `${id} (this search allows no decorations)`));
  const checksOut = unplaced.length === 0 && evaluation.ok && satisfies(levels, /** @type {Record<string, number>} */ (request.skills));
  const short = Object.entries(/** @type {Record<string, number>} */ (request.skills))
    .filter(([id, level]) => (levels[id] ?? 0) < level)
    .map(([skill, want]) => ({ skill, have: levels[skill] ?? 0, want }));

  const pinned = {
    ...request,
    talismans: { mode: /** @type {const} */ (talisman ? "mine" : "none"), owned: asOwned },
    filters: { minRarity: 1, maxRarity: 8, include: Object.fromEntries(Object.entries(armor).map(([part, id]) => [part, [id]])), exclude: [] },
  };
  const ours = runLocal(data, pinned, { cap: 1 });
  const builds = ours.results.length > 0;

  const verdict = checksOut ? (builds ? "agrees" : "our solver misses") : builds ? "other decorations" : "data differs";
  return { verdict, armor, unplaced, short, issues: evaluation.issues.map((i) => `${i.code} ${i.where}`) };
}

function loadRealData() {
  const readJson = (/** @type {string} */ path) => JSON.parse(readFileSync(path, "utf8"));
  const version = readJson(`${DATA}versions.json`).default;
  const core = readJson(`${DATA}${version}/core.json`);
  const names = { en: readJson(`${DATA}${version}/names.en.json`), "es-419": readJson(`${DATA}${version}/names.es-419.json`) };
  const { data, issues } = loadData(core, names);
  if (!data) throw new Error(`data did not load: ${JSON.stringify(issues.slice(0, 3))}`);
  return { data, version };
}

function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("Usage: node tools/check-build.js <reference-searches.json> [--only R07]");
    process.exitCode = 2;
    return;
  }
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : "";
  const doc = JSON.parse(readFileSync(file, "utf8"));
  if (doc.format !== "wss-reference-searches") throw new Error(`${file} is not a reference-search file`);
  const { data, version } = loadRealData();
  const resolve = createResolver(data);
  const skillName = (/** @type {string} */ id) => /** @type {any} */ (data.names).en?.skills?.[id]?.name ?? id;
  let problems = 0;

  console.log(`Reference searches against our data ${version}\n`);
  for (const search of doc.searches) {
    if (only && search.id !== only) continue;
    let request;
    try {
      request = toRequest(search, resolve);
    } catch (error) {
      console.log(`${search.id} ${search.title}: cannot read the search: ${/** @type {Error} */ (error).message}\n`);
      problems += 1;
      continue;
    }
    const ours = runLocal(data, request, { cap: SET_CAP });
    const oursFound = ours.results.length > 0;
    const count = ours.results.length >= SET_CAP ? `${SET_CAP}+` : String(ours.results.length);
    console.log(`${search.id} ${search.title}: ours ${oursFound ? `found ${count}` : "found none"}${ours.complete ? "" : " (stopped at the cap)"}`);

    for (const [builder, entry] of Object.entries(search.builders ?? {})) {
      const e = /** @type {any} */ (entry);
      if (e.found === null || e.found === undefined) continue;
      const agree = e.found === oursFound;
      if (e.found && !oursFound) problems += 1;
      console.log(`  ${builder}${e.dataVersion ? ` (data ${e.dataVersion})` : ""}: ${e.found ? "found sets" : "found none"} -> ${agree ? "agrees" : "DISAGREES"}`);
      (e.sets ?? []).forEach((/** @type {any} */ set, /** @type {number} */ i) => {
        try {
          const result = checkSet(data, request, set, resolve);
          if (result.verdict === "our solver misses") problems += 1;
          const notes = [
            result.unplaced.length ? `decorations that do not fit: ${result.unplaced.join(", ")}` : "",
            result.short.length ? `short of: ${result.short.map((x) => `${skillName(x.skill)} ${x.have}/${x.want}`).join(", ")}` : "",
            result.issues.length ? `issues: ${result.issues.join("; ")}` : "",
          ].filter(Boolean);
          console.log(`    set ${i + 1}: ${result.verdict.toUpperCase()}${notes.length ? ` (${notes.join("; ")})` : ""}`);
        } catch (error) {
          console.log(`    set ${i + 1}: cannot read it: ${/** @type {Error} */ (error).message}`);
        }
      });
    }
    console.log("");
  }
  if (problems) {
    console.log(`${problems} disagreement(s) to look into first (sets our solver misses, or searches only a builder solved).`);
    process.exitCode = 1;
  } else {
    console.log("No disagreements that point at our solver.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
