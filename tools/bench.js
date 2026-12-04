// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * bench.js: time the solver on reference searches over the real game data.
 *
 * Developer tool (Node built-ins only), not a test: timings depend on the
 * machine. For each reference search it prints:
 *   first   time to the first checked result (runLocal, cap 1)
 *   cap500  time to 500 checked results (expanded and evaluateBuild-checked)
 *   full    the complete search, without expanding results: nodes and
 *           class-level results; this is the "full search" in the targets
 *   par     the slowest shard when the full search is split for --workers,
 *           an estimate of the parallel wall time
 * Targets (DOCS/PLAN.md §3): first result under 0.5 s on a desktop; the full
 * search within 5 s on a mid-range Android phone (measure that on the phone
 * itself, M4).
 *
 * Usage::
 *
 *   node tools/bench.js                  all searches, 4 workers for "par"
 *   node tools/bench.js --only weapon    searches whose label contains "weapon"
 *   node tools/bench.js --workers 7
 *
 * Design: DOCS/PLAN.md "Tech stack" (Benchmarks), DOCS/IMPLEMENTATION.md M2e.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadData } from "../app/core/data.js";
import { runLocal } from "../app/core/solver/index.js";
import { prepare } from "../app/core/solver/prepare.js";
import { search } from "../app/core/solver/search.js";
import { assignBranches, makeBranches } from "../app/core/solver/shard.js";

const DATA = fileURLToPath(new URL("../app/data/", import.meta.url));
const readJson = (/** @type {string} */ path) => JSON.parse(readFileSync(path, "utf8"));

const WEAPON = { slots: [3, 2, 1], skills: [] };
const OWNED = [
  { id: "t1", skills: [["weakness-exploit", 2], ["attack-boost", 1]], armorSlots: [2, 1], weaponSlots: [1] },
  { id: "t2", skills: [["agitator", 2]], armorSlots: [3], weaponSlots: [] },
  { id: "t3", skills: [["peak-performance", 1], ["critical-eye", 2]], armorSlots: [1, 1], weaponSlots: [2] },
];

/** @type {{label: string, request: object}[]} */
export const REFERENCE_SEARCHES = [
  { label: "2 armor skills", request: { skills: { "peak-performance": 3, agitator: 3 }, weapon: WEAPON } },
  { label: "3 armor skills", request: { skills: { "peak-performance": 5, agitator: 5, burst: 3 }, weapon: WEAPON } },
  { label: "set + armor", request: { skills: { gogmapocalypse: 2, "peak-performance": 3 }, weapon: WEAPON } },
  { label: "two sets + armor", request: { skills: { "gore-magalas-tyranny": 1, "rathaloss-flare": 1, "weakness-exploit": 3 }, weapon: WEAPON } },
  { label: "group + set + armor", request: { skills: { "scaling-prowess": 1, "gore-magalas-tyranny": 2, "evade-window": 3 }, weapon: WEAPON } },
  { label: "weapon skills, craftable talismans", request: { skills: { "attack-boost": 3, "critical-eye": 3, "weakness-exploit": 5 }, weapon: { slots: [3, 3, 1], skills: [] }, talismans: { mode: "craftable" } } },
  { label: "5 armor skills", request: { skills: { "peak-performance": 5, agitator: 5, burst: 3, "weakness-exploit": 5, "latent-power": 3 }, weapon: WEAPON } },
  { label: "5 armor skills, craftable talismans (none exist)", request: { skills: { "peak-performance": 5, agitator: 5, burst: 5, "maximum-might": 3, "weakness-exploit": 5 }, weapon: WEAPON, talismans: { mode: "craftable" } } },
  { label: "defensive 4 skills", request: { skills: { constitution: 5, "stamina-surge": 3, "evade-window": 5, "divine-blessing": 3 }, weapon: WEAPON } },
  { label: "owned talismans (mine)", request: { skills: { "weakness-exploit": 5, agitator: 5, "attack-boost": 2, "critical-eye": 3 }, weapon: WEAPON, talismans: { mode: "mine", owned: OWNED } } },
];

/** @param {() => void} fn */
function time(fn) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}

function main() {
  const args = process.argv.slice(2);
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : "";
  const workers = args.includes("--workers") ? Number(args[args.indexOf("--workers") + 1]) : 4;

  const version = readJson(`${DATA}versions.json`).default;
  const core = readJson(`${DATA}${version}/core.json`);
  const names = { en: readJson(`${DATA}${version}/names.en.json`) };
  const { data, issues } = loadData(core, names);
  if (!data) throw new Error(`data did not load: ${JSON.stringify(issues.slice(0, 3))}`);

  console.log(`Wilds Set Search solver bench: data ${version}, Node ${process.version}, par = slowest of ${workers} shards`);
  console.log("search".padEnd(50), "first".padStart(8), "cap500".padStart(8), "full".padStart(8), "par".padStart(8), "nodes".padStart(9), "classes".padStart(8), "results");
  for (const { label, request } of REFERENCE_SEARCHES) {
    if (only && !label.includes(only)) continue;
    const check = prepare(data, request);
    const unknown = check.issues.filter((i) => i.code === "unknown-skill");
    if (!check.problem || unknown.length) throw new Error(`${label}: bad reference search ${JSON.stringify(check.issues)}`);

    let firstCount = 0;
    const first = time(() => (firstCount = runLocal(data, request, { cap: 1 }).results.length));
    let capped = 0;
    const cap500 = time(() => (capped = runLocal(data, request, { cap: 500 }).results.length));

    let nodes = 0;
    let classes = 0;
    const full = time(() => {
      const { problem } = prepare(data, request);
      nodes = search(/** @type {any} */ (problem), { onResult: () => void (classes += 1) }).nodes;
    });
    const { problem } = prepare(data, request);
    const shards = assignBranches(makeBranches(/** @type {any} */ (problem), workers), workers);
    const par = Math.max(...shards.map((branches) => time(() => search(/** @type {any} */ (problem), { branches, onResult: () => {} }))));

    const ms = (/** @type {number} */ x) => `${x.toFixed(0)} ms`.padStart(8);
    console.log(
      label.padEnd(50),
      firstCount ? ms(first) : "    none",
      ms(cap500),
      ms(full),
      ms(par),
      String(nodes).padStart(9),
      String(classes).padStart(8),
      capped >= 500 ? "500+" : String(capped),
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
