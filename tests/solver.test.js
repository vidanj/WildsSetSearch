// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * solver.test.js: request normalization and runLocal behavior.
 *
 * Covers: request defaults, caps and errors; the result cap (truncated);
 * the node budget (incomplete, never claims "no results"); and a smoke test
 * on the real 1.041 data, where every result must pass evaluateBuild.
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M2d.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { runLocal } from "../app/core/solver/index.js";
import { normalizeRequest } from "../app/core/solver/request.js";
import { realData } from "./helpers/real-data.js";
import { tinyData } from "./helpers/tiny-data.js";

const BASE = {
  weapon: { slots: [], skills: [] },
  talismans: { mode: /** @type {const} */ ("none"), owned: [] },
  decorations: { mode: /** @type {const} */ ("all"), owned: {} },
  filters: { minRarity: 1, maxRarity: 8, include: {}, exclude: [] },
  options: { gogmaCountsAsPiece: false },
};

describe("normalizeRequest", () => {
  const data = tinyData();

  test("fills defaults, drops zero levels, caps at max, warns on unknown skills", () => {
    const { request, issues } = normalizeRequest({ skills: { attack: 9, guard: 0, nope: 1 } }, data);
    assert.deepEqual(request.skills, { attack: 3 });
    assert.deepEqual(issues.map((i) => [i.level, i.code]).sort(), [["warning", "level-capped"], ["warning", "unknown-skill"]]);
    assert.equal(request.talismans.mode, "none");
    assert.equal(request.decorations.mode, "all");
    assert.deepEqual(request.filters, { minRarity: 1, maxRarity: 8, include: {}, exclude: [] });
  });

  test("errors: nothing requested, a bad weapon, a bad owned talisman", () => {
    const codes = (/** @type {any} */ r) => normalizeRequest(r, data).issues.filter((i) => i.level === "error").map((i) => i.code);
    assert.deepEqual(codes({ skills: {} }), ["empty-request"]);
    assert.deepEqual(codes({ skills: { attack: 1 }, weapon: { slots: [], skills: [["attack", 1]] } }), ["bad-weapon"]);
    assert.deepEqual(codes({ skills: { attack: 1 }, talismans: { mode: "mine", owned: [{ id: "t", skills: [["big-set", 1]], armorSlots: [], weaponSlots: [] }] } }), ["bad-talisman"]);
  });

  test("sorts slots largest first", () => {
    const { request } = normalizeRequest({ skills: { attack: 1 }, weapon: { slots: [1, 3, 2], skills: [] } }, data);
    assert.deepEqual(request.weapon.slots, [3, 2, 1]);
  });
});

describe("runLocal", () => {
  test("an invalid request returns its issues and no results", () => {
    const out = runLocal(tinyData(), { ...BASE, skills: {} });
    assert.deepEqual(out.results, []);
    assert.equal(out.complete, false);
    assert.deepEqual(out.issues.map((i) => i.code), ["empty-request"]);
  });

  test("the cap stops the search and marks the results truncated", () => {
    const data = realData();
    const out = runLocal(data, { ...BASE, skills: { "peak-performance": 3 } }, { cap: 25 });
    assert.equal(out.results.length, 25);
    assert.equal(out.truncated, true);
    assert.equal(out.complete, false);
  });

  test("a node budget that runs out leaves the search incomplete, not 'no results'", () => {
    const data = realData();
    const ask = { ...BASE, skills: { "peak-performance": 5, agitator: 5, burst: 5, "maximum-might": 3 }, talismans: { mode: /** @type {const} */ ("craftable"), owned: [] } };
    const out = runLocal(data, ask, { maxNodes: 50 });
    assert.equal(out.complete, false);
    assert.equal(out.truncated, false);
    assert.ok(out.nodes >= 50);
  });

  test("real data: Gogmapocalypse 2 + Peak Performance 3, every result checked", () => {
    const data = realData();
    const out = runLocal(data, { ...BASE, skills: { gogmapocalypse: 2, "peak-performance": 3 }, weapon: { slots: [3, 2, 1], skills: [] } }, { cap: 200 });
    assert.deepEqual(out.mismatches, []);
    assert.deepEqual(out.duplicates, []);
    assert.ok(out.results.length > 0);
    for (const { build, evaluation } of out.results) {
      assert.ok(evaluation.skills.gogmapocalypse.level >= 2);
      assert.ok(evaluation.skills["peak-performance"].level >= 3);
      const gog = Object.values(build.armor).filter((id) => String(id).startsWith("gogmazios")).length;
      assert.ok(gog >= 4, "Gogmapocalypse 2 needs 4 Gogmazios pieces (thresholds [2, 4])");
    }
    assert.ok(out.stats && out.stats.pieceClasses < out.stats.pieces, "dominance merged or dropped pieces");
  });
});
