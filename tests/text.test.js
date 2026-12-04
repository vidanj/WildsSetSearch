// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * text.test.js: accent-insensitive matching and locale sorting, with real names.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (skill picker), DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createCompare, fold, matches } from "../app/core/text.js";
import { realData } from "./helpers/real-data.js";

describe("fold", () => {
  test("drops accents and case, turns punctuation into spaces", () => {
    assert.equal(fold("Bloqueo AGRESIVO"), "bloqueo agresivo");
    assert.equal(fold("Ñandú: Ataque-crítico [3]"), "nandu ataque critico 3");
    assert.equal(fold("  "), "");
  });

  test("spells out Greek letters", () => {
    assert.equal(fold("Gore α"), "gore alpha");
    assert.equal(fold("Arkveld γ"), "arkveld gamma");
  });
});

describe("matches", () => {
  test("every query word, any order, no accents needed", () => {
    assert.ok(matches("Bloqueo agresivo", "agres bloq"));
    assert.ok(matches("Ataque crítico", "critico"));
    assert.ok(matches("Casco de Gogmazios α", "gogmazios a"));
    assert.ok(matches("Casco de Gogmazios α", "α"));
    assert.ok(!matches("Ataque crítico", "defensa"));
    assert.ok(matches("anything", ""));
  });

  test("finds real es-419 skill names typed without accents", () => {
    const names = realData().names["es-419"].skills;
    const accented = Object.values(names).map((s) => s.name).filter((n) => /[áéíóúñ]/i.test(n));
    assert.ok(accented.length > 10, "the data has accented skill names");
    for (const name of accented) {
      const plain = name.normalize("NFD").replace(/\p{M}/gu, "");
      assert.ok(matches(name, plain), name);
    }
  });
});

describe("createCompare", () => {
  test("sorts numbers numerically and ignores accents", () => {
    const compare = createCompare("es-419");
    assert.deepEqual(["Joya 10", "Joya 2", "Joya 1"].sort(compare), ["Joya 1", "Joya 2", "Joya 10"]);
    assert.equal(compare("ataque", "Ataqué"), 0);
  });
});
