// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * userdata.test.js: saved settings are read safely, whatever was stored.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (Storage), DOCS/IMPLEMENTATION.md M3a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_SETTINGS, readSettings, settingsToStore, USERDATA_SCHEMA } from "../app/core/userdata.js";

describe("readSettings", () => {
  test("nothing saved gives the defaults", () => {
    assert.deepEqual(readSettings(null), { settings: { ...DEFAULT_SETTINGS }, issues: [], writable: true });
  });

  test("a saved value round-trips", () => {
    const saved = settingsToStore({ locale: "es-419", theme: "dark" });
    assert.equal(saved.schema, USERDATA_SCHEMA);
    assert.deepEqual(readSettings(saved).settings, { locale: "es-419", theme: "dark" });
  });

  test("bad values fall back to defaults with a warning, good ones are kept", () => {
    const { settings, issues } = readSettings({ schema: 1, locale: "fr", theme: "light", extra: 1 });
    assert.deepEqual(settings, { locale: "auto", theme: "light" });
    assert.deepEqual(issues.map((i) => i.code), ["settings-value"]);
  });

  test("garbage never throws", () => {
    for (const stored of ["text", 42, [1, 2], true]) {
      const { settings, issues } = readSettings(stored);
      assert.deepEqual(settings, DEFAULT_SETTINGS);
      assert.equal(issues[0].code, "settings-malformed");
    }
  });

  test("data from a newer app version is read but not overwritten", () => {
    const { settings, writable, issues } = readSettings({ schema: USERDATA_SCHEMA + 1, theme: "light" });
    assert.equal(writable, false);
    assert.equal(settings.theme, "light");
    assert.equal(issues[0].code, "settings-newer");
  });
});
