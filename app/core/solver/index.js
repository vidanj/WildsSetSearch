// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * solver/index.js: the whole search in one thread (tests, bench, fallback).
 *
 * Pure. Runs prepare -> search -> expand, then checks every concrete build
 * with evaluateBuild: a build that fails, or does not reach the requested
 * levels, is a solver bug. It is recorded in `mismatches` and never
 * returned as a result. A repeated BuildKey is recorded in `duplicates` and
 * dropped. The browser runs the same steps split across Web Workers
 * (ui/solver-client.js, M2e); this is the reference those must match.
 *
 * Entry point:
 *   runLocal(data, request, {flags, maxNodes, cap, branches})
 *     -> {results, issues, complete, truncated, nodes, mismatches, duplicates, stats}
 *
 * Design: DOCS/PLAN.md §3.6 ("check, then show"), DOCS/IMPLEMENTATION.md M2.
 */

import { evaluateBuild } from "../evaluate.js";
import { satisfies } from "../skills.js";
import { createFitter } from "./decofit.js";
import { expandResult } from "./expand.js";
import { prepare } from "./prepare.js";
import { search } from "./search.js";

/** @typedef {import('../types.js').GameData} GameData */
/** @typedef {import('../types.js').SearchRequest} SearchRequest */
/** @typedef {import('../types.js').Build} Build */
/** @typedef {import('../types.js').Evaluation} Evaluation */

/**
 * The evaluateBuild options matching a normalized request.
 * @param {SearchRequest} request
 * @returns {import('../types.js').EvalOptions}
 */
export function evalOptionsFor(request) {
  const mode = request.decorations.mode;
  return {
    gogmaCountsAsPiece: request.options.gogmaCountsAsPiece,
    inventory: mode === "all" ? null : mode === "none" ? {} : request.decorations.owned,
  };
}

/**
 * @param {GameData} data
 * @param {Partial<SearchRequest>} rawRequest
 * @param {{flags?: {dominance?: boolean, bounds?: boolean}, maxNodes?: number, cap?: number, branches?: import('./search.js').Branch[]}} [options]
 */
export function runLocal(data, rawRequest, options = {}) {
  const { problem, request, issues } = prepare(data, rawRequest, options.flags);
  /** @type {{key: string, build: Build, evaluation: Evaluation}[]} */
  const results = [];
  /** @type {{key: string, issues: unknown}[]} */
  const mismatches = [];
  /** @type {string[]} */
  const duplicates = [];
  if (!problem) {
    return { results, issues, complete: false, truncated: false, nodes: 0, mismatches, duplicates, stats: null };
  }

  const cap = options.cap ?? Infinity;
  const weaponFitter = createFitter(problem.weaponDecos, { maxSlotSize: problem.maxSlotSize });
  const evalOptions = evalOptionsFor(request);
  const seen = new Set();
  let truncated = false;

  const outcome = search(problem, {
    branches: options.branches,
    maxNodes: options.maxNodes,
    onResult(classResult) {
      for (const { key, build } of expandResult(classResult, problem, request, weaponFitter)) {
        if (seen.has(key)) {
          duplicates.push(key);
          continue;
        }
        seen.add(key);
        const evaluation = evaluateBuild(build, data, evalOptions);
        const levels = Object.fromEntries(Object.entries(evaluation.skills).map(([id, s]) => [id, s.level]));
        if (!evaluation.ok || !satisfies(levels, request.skills)) {
          mismatches.push({ key, issues: evaluation.ok ? { levels, wanted: request.skills } : evaluation.issues });
          continue;
        }
        results.push({ key, build, evaluation });
        if (results.length >= cap) {
          truncated = true;
          return false;
        }
      }
      return true;
    },
  });

  return {
    results,
    issues,
    complete: !outcome.exhausted && !truncated,
    truncated,
    nodes: outcome.nodes,
    mismatches,
    duplicates,
    stats: problem.stats,
  };
}
