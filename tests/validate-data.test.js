// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * validate-data.test.js: load-time data checks, one broken record per rule.
 *
 * Starts from the tiny valid dataset, breaks one thing at a time, and checks
 * that exactly the expected error code appears. Also checks that the JS code
 * list matches pipeline/validate.py's, so build time and load time reject
 * the same things.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §1 (Validation), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { DATA_CODES, validateData } from "../app/core/validate-data.js";
import { validCore, validNames, withFullSet } from "./helpers/tiny-data.js";

/** @param {(core: any, names: any) => void} mutate */
function codesAfter(mutate) {
  const core = validCore();
  const names = validNames(core);
  mutate(core, names);
  const issues = validateData(core, names);
  for (const issue of issues) assert.ok(DATA_CODES.includes(issue.code), `undeclared code ${issue.code}`);
  return [...new Set(issues.map((i) => i.code))].sort();
}

/** @param {string} code @param {(core: any, names: any) => void} mutate */
function expectOnly(code, mutate) {
  assert.deepEqual(codesAfter(mutate), [code]);
}

describe("validateData", () => {
  test("accepts the tiny valid dataset", () => {
    const core = validCore();
    assert.deepEqual(validateData(core, validNames(core)), []);
  });

  test("accepts a single locale (the app loads only one)", () => {
    const core = validCore();
    assert.deepEqual(validateData(core, { "es-419": validNames(core)["es-419"] }), []);
  });

  test("bad-schema", () => {
    expectOnly("bad-schema", (core) => (core.schema = 2));
    expectOnly("bad-schema", (core) => delete core.charms);
  });

  test("bad-limits", () => {
    expectOnly("bad-limits", (core) => (core.limits.talisman.maxSkills = -1));
    expectOnly("bad-limits", (core) => (core.limits.parts = ["head"]));
  });

  test("duplicate-id", () => {
    expectOnly("duplicate-id", (core) => core.decorations.push({ ...core.decorations[0] }));
  });

  test("bad-kind", () => {
    // An in-use skill with a bad kind also fails the items that carry it.
    assert.ok(codesAfter((core) => (core.skills[0].kind = "hunter")).includes("bad-kind"));
    expectOnly("bad-kind", (core) => (core.armor[0].part = "tail"));
    expectOnly("bad-kind", (core) => (core.decorations[0].kind = "talisman"));
  });

  test("bad-number", () => {
    expectOnly("bad-number", (core) => (core.armor[0].def = [30, 20]));
    expectOnly("bad-number", (core) => (core.armor[0].res = [0, 0]));
    expectOnly("bad-number", (core) => (core.series[0].rarity = 9));
    expectOnly("bad-number", (core) => (core.decorations[0].size = 4));
    expectOnly("bad-number", (core) => (core.charms[0].rank = 0));
    expectOnly("bad-number", (core) => (core.weapons[0].rarity = 0));
  });

  test("bad-slots", () => {
    for (const slots of [[1, 2], [4], [1, 1, 1, 1], [0], "2"]) {
      expectOnly("bad-slots", (core) => (core.armor[0].slots = slots));
    }
    expectOnly("bad-slots", (core) => (core.charms[0].weaponSlots = [5]));
  });

  test("unknown-skill, level-out-of-range, skill-repeated, empty-skills", () => {
    expectOnly("unknown-skill", (core) => core.armor[0].skills.push(["?99", 1]));
    expectOnly("level-out-of-range", (core) => (core.decorations[0].skills = [["attack", 4]]));
    expectOnly("skill-repeated", (core) => core.armor[0].skills.push(["attack", 1]));
    expectOnly("empty-skills", (core) => (core.charms[0].skills = []));
  });

  test("kind-mismatch", () => {
    expectOnly("kind-mismatch", (core) => core.armor[0].skills.push(["edge", 1]));
    expectOnly("kind-mismatch", (core) => (core.decorations[0].skills = [["edge", 1]]));
    expectOnly("kind-mismatch", (core) => (core.charms[0].skills = [["big-set", 1]]));
    expectOnly("kind-mismatch", (core) => (core.weapons[0].skills = [["attack", 1]]));
  });

  test("bad-thresholds", () => {
    expectOnly("bad-thresholds", (core) => delete core.skills[1].thresholds);
    expectOnly("bad-thresholds", (core) => (core.skills[1].thresholds = [4, 2]));
    expectOnly("bad-thresholds", (core) => (core.skills[1].thresholds = [2]));
    expectOnly("bad-thresholds", (core) => (core.skills[0].thresholds = [1]));
  });

  test("unknown-series", () => {
    expectOnly("unknown-series", (core) => (core.armor[0].series = "nope"));
    expectOnly("unknown-series", (core) => (core.weapons[0].series = "nope-tree"));
  });

  test("bad-full-set", () => {
    /** Adds the demon full armor set, changes it, then names everything. @param {(core: any) => void} change */
    const fullSet = (change) => (/** @type {any} */ core, /** @type {any} */ names) => {
      change(withFullSet(core));
      Object.assign(names, validNames(core));
    };
    assert.deepEqual(codesAfter(fullSet(() => {})), [], "a full armor set with one piece per part");
    expectOnly("bad-full-set", (core) => (/** @type {any} */ (core.series[0]).fullSet = false));
    expectOnly("bad-full-set", (core) => (/** @type {any} */ (core.series[0]).fullSet = "yes"));
    expectOnly("bad-full-set", (core) => (/** @type {any} */ (core.series[1]).fullSet = true)); // crew-set: arms and waist only
    expectOnly("bad-full-set", fullSet((core) => core.armor.pop())); // no legs
    expectOnly("bad-full-set", fullSet((core) => (core.armor.at(-1).part = "arms"))); // two arms, no legs
  });

  test("missing-name and stray-name", () => {
    expectOnly("missing-name", (_core, names) => (names["es-419"].armor.cap = " "));
    expectOnly("missing-name", (_core, names) => (names.en.skills.attack.levels = ["x"]));
    expectOnly("stray-name", (_core, names) => (names.en.decorations.ghost = "Ghost"));
  });

  test("never throws on garbage", () => {
    assert.deepEqual(
      validateData(/** @type {any} */ (null), {}).map((i) => i.code),
      ["bad-schema"],
    );
  });
});

describe("parity with pipeline/validate.py", () => {
  test("both sides declare the same codes (count-mismatch is pipeline-only)", () => {
    const source = readFileSync(new URL("../pipeline/validate.py", import.meta.url), "utf8");
    const block = source.split("Rules (codes):")[1].split("Entry point")[0];
    const pipelineCodes = [...block.matchAll(/^ {2}([a-z]+(?:-[a-z]+)*) {2,}/gm)].map((m) => m[1]);
    assert.ok(pipelineCodes.length > 10, "found the pipeline's code list");
    assert.deepEqual(
      [...DATA_CODES].sort(),
      pipelineCodes.filter((code) => code !== "count-mismatch").sort(),
    );
  });
});
