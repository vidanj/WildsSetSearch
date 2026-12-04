// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * userdata.test.js: saved settings are read safely, whatever was stored.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (Storage), DOCS/IMPLEMENTATION.md M3a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BACKUP_FORMAT,
  DEFAULT_SETTINGS,
  gearToStore,
  makeBackup,
  MAX_OWNED,
  nextTalismanId,
  readBackup,
  readGear,
  readSettings,
  settingsToStore,
  USERDATA_SCHEMA,
} from "../app/core/userdata.js";
import { tinyData } from "./helpers/tiny-data.js";

const data = tinyData();
const GOOD = { id: "t1", skills: [["attack", 2], ["edge", 1]], armorSlots: [1, 2], weaponSlots: [3] };

describe("readGear", () => {
  test("nothing saved is empty gear", () => {
    assert.deepEqual(readGear(null, data), { gear: { talismans: [], decorations: {} }, skipped: 0 });
  });

  test("keeps valid talismans (slots sorted largest first) and decorations", () => {
    const { gear, skipped } = readGear({ talismans: [GOOD], decorations: { "attack-jewel": 3, "edge-jewel": 0 } }, data);
    assert.equal(skipped, 0);
    assert.deepEqual(gear.talismans, [{ id: "t1", skills: [["attack", 2], ["edge", 1]], armorSlots: [2, 1], weaponSlots: [3] }]);
    assert.deepEqual(gear.decorations, { "attack-jewel": 3 }, "zero counts are not stored");
  });

  test("skips what the data or the limits reject, clamps counts, renumbers repeated ids", () => {
    const { gear, skipped } = readGear(
      {
        talismans: [
          GOOD,
          { ...GOOD },
          { id: "t9", skills: [["nope", 1]], armorSlots: [], weaponSlots: [] },
          { id: "t8", skills: [["big-set", 1]], armorSlots: [], weaponSlots: [] },
          { id: "t7", skills: [], armorSlots: [], weaponSlots: [] },
          { id: "t6", skills: [["attack", 1]], armorSlots: [1, 1, 1, 1], weaponSlots: [] },
          "junk",
        ],
        decorations: { "attack-jewel": 500, "guard-jewel": -3, ghost: 2, "edge-jewel": 2.7 },
      },
      data,
    );
    assert.deepEqual(gear.talismans.map((t) => t.id), ["t1", "t2"], "the copy of t1 gets a new id");
    assert.equal(skipped, 6, "unknown skill, set skill, empty, too many slots, junk, unknown decoration");
    assert.deepEqual(gear.decorations, { "attack-jewel": MAX_OWNED, "edge-jewel": 2 });
  });

  test("round-trips through storage", () => {
    const { gear } = readGear({ talismans: [GOOD], decorations: { "attack-jewel": 1 } }, data);
    assert.deepEqual(readGear(gearToStore(gear), data).gear, gear);
  });

  test("next talisman id", () => {
    assert.equal(nextTalismanId([]), "t1");
    assert.equal(nextTalismanId([{ id: "t2" }, { id: "t10" }, { id: "x" }]), "t11");
  });
});

describe("backups", () => {
  const { gear } = readGear({ talismans: [GOOD], decorations: { "attack-jewel": 2 } }, data);
  const backup = makeBackup({ gear, appVersion: "0.1.0", gameVersion: "1.041", exportedAt: "2026-12-04" });

  test("export then import gives the same gear", () => {
    assert.equal(backup.format, BACKUP_FORMAT);
    const read = readBackup(JSON.stringify(backup), data);
    assert.ok(read.ok);
    assert.deepEqual(read.gear, gear);
    assert.equal(read.skipped, 0);
  });

  test("refuses files that are not backups, or are from a newer app", () => {
    assert.deepEqual(readBackup("not json", data), { ok: false, code: "backup-not-json" });
    assert.deepEqual(readBackup(JSON.stringify({ talismans: [] }), data), { ok: false, code: "backup-wrong-format" });
    assert.deepEqual(readBackup(JSON.stringify({ ...backup, version: 99 }), data), { ok: false, code: "backup-newer" });
  });
});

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
