// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * saved.test.js: saved searches and sets are read safely against the data.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (Saved), DOCS/IMPLEMENTATION.md M3e.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { evaluateBuild } from "../app/core/evaluate.js";
import { DEFAULT_FORM } from "../app/core/request-form.js";
import { cleanName, EMPTY_SAVED, NAME_MAX, nextId, readSaved, savedToStore } from "../app/core/saved.js";
import { tinyData } from "./helpers/tiny-data.js";

const data = tinyData();
const FORM = { ...structuredClone(DEFAULT_FORM), skills: { attack: 3 } };
const BUILD = {
  weapon: { slots: [3], skills: [["edge", 1]] },
  armor: { head: "cap", chest: "coat", arms: "cuffs", waist: "belt", legs: "boots" },
  talisman: { charm: "attack-charm" },
  decorations: { head: ["attack-jewel", null] },
};
const set = (/** @type {object} */ changes = {}) => ({ id: "b1", name: "Set", form: FORM, build: structuredClone(BUILD), ...changes });
const withBuild = (/** @type {object} */ changes) => set({ build: { ...structuredClone(BUILD), ...changes } });

describe("readSaved", () => {
  test("nothing saved is empty", () => {
    assert.deepEqual(readSaved(null, data), { saved: { searches: [], sets: [] }, skipped: 0 });
    assert.deepEqual(readSaved("junk", data).saved, EMPTY_SAVED);
  });

  test("round-trips through storage", () => {
    const { saved } = readSaved({ searches: [{ id: "s1", name: "Attack", form: FORM }], sets: [set()] }, data);
    assert.equal(saved.searches.length, 1);
    assert.equal(saved.sets.length, 1);
    assert.deepEqual(readSaved(savedToStore(saved), data), { saved, skipped: 0 });
  });

  test("a kept set passes evaluateBuild", () => {
    const { saved } = readSaved({ sets: [set()] }, data);
    assert.equal(evaluateBuild(saved.sets[0].build, data).ok, true);
  });

  test("a search's form is normalized; the search is kept", () => {
    const { saved, skipped } = readSaved({ searches: [{ id: "s1", name: "x", form: { ...FORM, skills: { attack: 9, gone: 2 } } }] }, data);
    assert.equal(skipped, 0);
    assert.deepEqual(saved.searches[0].form.skills, { attack: 3 }, "unknown skill dropped, level clamped to max");
  });

  test("an owned talisman travels inside the set", () => {
    const user = { skills: [["attack", 1]], armorSlots: [1], weaponSlots: [] };
    const { saved } = readSaved({ sets: [withBuild({ talisman: { user } })] }, data);
    assert.deepEqual(saved.sets[0].build.talisman, { user });
  });

  test("sets naming things this data lacks, or shaped wrong, are skipped", () => {
    const bad = [
      withBuild({ armor: { ...BUILD.armor, head: "gone" } }),
      withBuild({ armor: { ...BUILD.armor, head: "coat" } }),
      withBuild({ talisman: { charm: "gone" } }),
      withBuild({ decorations: { head: ["gone"] } }),
      withBuild({ weapon: { slots: [3], skills: [["gone", 1]] } }),
      withBuild({ decorations: { nowhere: [null] } }),
      withBuild({ talisman: "attack-charm" }),
      withBuild({ armor: null }),
      withBuild({ decorations: { head: "attack-jewel" } }),
      { ...set(), form: null },
      "junk",
    ];
    const { saved, skipped } = readSaved({ sets: [set(), ...bad] }, data);
    assert.equal(saved.sets.length, 1);
    assert.equal(skipped, bad.length);
  });

  test("a set that reads but no longer checks out is kept (the UI warns)", () => {
    const { saved, skipped } = readSaved({ sets: [withBuild({ decorations: { legs: ["guard-jewel"] } })] }, data);
    assert.equal(skipped, 0);
    const codes = evaluateBuild(saved.sets[0].build, data).issues.map((i) => i.code);
    assert.deepEqual(codes, ["deco-too-big"]);
  });

  test("repeated or missing ids get new ones", () => {
    const { saved } = readSaved({ searches: [{ id: "s1", form: FORM }, { id: "s1", form: FORM }, { form: FORM }], sets: [set(), set()] }, data);
    assert.deepEqual(saved.searches.map((s) => s.id), ["s1", "s2", "s3"]);
    assert.deepEqual(saved.sets.map((s) => s.id), ["b1", "b2"]);
  });

  test("names are cleaned; a missing name is kept as empty", () => {
    const long = "x".repeat(NAME_MAX + 10);
    const { saved } = readSaved({ searches: [{ name: "  My   search  ", form: FORM }, { name: long, form: FORM }, { name: 7, form: FORM }] }, data);
    assert.deepEqual(saved.searches.map((s) => s.name), ["My search", "x".repeat(NAME_MAX), ""]);
  });
});

describe("helpers", () => {
  test("cleanName", () => {
    assert.equal(cleanName(" a \n b "), "a b");
    assert.equal(cleanName(null), "");
  });

  test("nextId", () => {
    assert.equal(nextId([], "s"), "s1");
    assert.equal(nextId([{ id: "s2" }, { id: "s10" }, { id: "b40" }, { id: "x" }], "s"), "s11");
  });
});
