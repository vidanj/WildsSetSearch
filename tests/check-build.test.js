// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * check-build.test.js: the reference-search checker (tools/check-build.js).
 *
 * Name matching, decoration placement and the four verdicts, on the tiny
 * dataset, so the tool that judges other builders' sets is itself checked.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md § Verification (results check), DOCS/IMPLEMENTATION.md M5a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { checkSet, createResolver, placeDecorations, toRequest } from "../tools/check-build.js";
import { tinyData } from "./helpers/tiny-data.js";

const data = tinyData();
const resolve = createResolver(data);
const FULL_SET = ["cap (en)", "coat (en)", "cuffs (en)", "belt (en)", "boots (en)"];

describe("createResolver", () => {
  test("matches English or Spanish names, ignoring case", () => {
    assert.equal(resolve("skill", "ATTACK (en)"), "attack");
    assert.equal(resolve("armor", "cap (es-419)"), "cap");
    assert.throws(() => resolve("decoration", "nope"), /unknown decoration "nope"/);
  });

  test("ignores size marks, accents and Greek letters spelled out; refuses ambiguity", () => {
    const fake = /** @type {any} */ ({
      names: {
        en: {
          skills: {},
          armor: { helm: "Arkvulcan Helm γ", twin1: "Same Name", twin2: "Same Name" },
          decorations: { atk2: "Attack Jewel II [2]" },
          charms: { c: "Áccent Charm" },
        },
      },
    });
    const look = createResolver(fake);
    assert.equal(look("decoration", "attack jewel ii"), "atk2");
    assert.equal(look("armor", "Arkvulcan Helm Gamma"), "helm");
    assert.equal(look("charm", "accent charm"), "c");
    assert.throws(() => look("armor", "same name"), /matches twin1, twin2/);
  });
});

describe("placeDecorations", () => {
  const build = {
    weapon: { slots: [3], skills: [] },
    armor: { head: "cap", chest: "coat", arms: "cuffs", waist: "belt", legs: "boots" },
    talisman: null,
    decorations: {},
  };

  test("largest first, each in the smallest free slot of its kind", () => {
    const { decorations, unplaced } = placeDecorations(data, build, ["attack-jewel", "guard-jewel", "edge-jewel"]);
    assert.deepEqual(unplaced, []);
    assert.deepEqual(decorations.weapon, ["edge-jewel"]);
    assert.deepEqual(decorations.head, ["guard-jewel", "attack-jewel"], "size 2 in the cap's size-2 slot (not the coat's 3), size 1 in the first size-1 slot");
    assert.deepEqual(decorations.chest, [null], "the size-3 slot stays free");
  });

  test("reports what does not fit", () => {
    const many = Array(9).fill("guard-jewel");
    const { unplaced } = placeDecorations(data, build, many);
    assert.equal(unplaced.length, 7, "two slots of size 2 or more: the cap's 2 and the coat's 3");
  });
});

describe("checkSet verdicts", () => {
  const search = (/** @type {object} */ changes) => toRequest({ weapon: { slots: [3], skills: {} }, ...changes }, resolve);

  test("agrees: their set works in our data and our solver builds it", () => {
    const request = search({ skills: { "attack (en)": 3 } });
    assert.equal(checkSet(data, request, { armor: FULL_SET, talisman: null, decorations: [] }, resolve).verdict, "agrees");
  });

  test("other decorations: theirs fall short, ours find a way", () => {
    const request = search({ skills: { "guard (en)": 2 } });
    const result = checkSet(data, request, { armor: FULL_SET, talisman: null, decorations: [] }, resolve);
    assert.equal(result.verdict, "other decorations");
    assert.deepEqual(result.short, [{ skill: "guard", have: 1, want: 2 }]);
    const withDeco = checkSet(data, request, { armor: FULL_SET, talisman: null, decorations: ["guard-jewel (en)"] }, resolve);
    assert.equal(withDeco.verdict, "agrees");
  });

  test("data differs: neither their set nor our solver reaches the skills", () => {
    const request = search({ skills: { "guard (en)": 2 }, decorations: "none" });
    const result = checkSet(data, request, { armor: FULL_SET, talisman: null, decorations: ["guard-jewel (en)"] }, resolve);
    assert.equal(result.verdict, "data differs");
    assert.match(result.unplaced[0], /allows no decorations/);
  });

  test("a charm talisman is pinned for our solver too", () => {
    const request = search({ skills: { "attack (en)": 3 }, talismans: "craftable" });
    assert.equal(checkSet(data, request, { armor: FULL_SET, talisman: "attack-charm (en)", decorations: [] }, resolve).verdict, "agrees");
  });

  test("a set with a missing or doubled part cannot be read", () => {
    const request = search({ skills: { "attack (en)": 1 } });
    assert.throws(() => checkSet(data, request, { armor: FULL_SET.slice(0, 4), talisman: null, decorations: [] }, resolve), /no piece for legs/);
    assert.throws(() => checkSet(data, request, { armor: [...FULL_SET.slice(0, 4), "cap (es-419)"], talisman: null, decorations: [] }, resolve), /two head pieces/);
  });
});
