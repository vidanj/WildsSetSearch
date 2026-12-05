// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * userdata.test.js: saved settings and gear, and backup files, are read safely, whatever was stored.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (Storage), DOCS/IMPLEMENTATION.md M3a, M3d, M3e, M4a.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_FORM } from "../app/core/request-form.js";
import { readSaved } from "../app/core/saved.js";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  backupStateToStore,
  clampOwned,
  DEFAULT_SETTINGS,
  gearToStore,
  makeBackup,
  MAX_OWNED,
  nextTalismanId,
  readBackup,
  readBackupState,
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

describe("clampOwned", () => {
  test("a whole number from 0 to MAX_OWNED", () => {
    assert.equal(clampOwned(5), 5);
    assert.equal(clampOwned(-1), 0);
    assert.equal(clampOwned(3.7), 3);
    assert.equal(clampOwned(150), MAX_OWNED);
  });

  test("what My gear's count box can hold: an empty box or text is 0", () => {
    assert.equal(clampOwned(Number("")), 0);
    assert.equal(clampOwned(Number("abc")), 0);
    assert.equal(clampOwned(Number("12")), 12);
    assert.equal(clampOwned(Infinity), 0);
    assert.equal(clampOwned("7"), 0, "only numbers count, as in saved gear");
  });

  test("the − / + steps stop at the limits", () => {
    assert.equal(clampOwned(MAX_OWNED + 1), MAX_OWNED);
    assert.equal(clampOwned(0 - 1), 0);
    assert.equal(clampOwned(4 + 1), 5);
  });
});

describe("backups", () => {
  const { gear } = readGear({ talismans: [GOOD], decorations: { "attack-jewel": 2 } }, data);
  const form = { ...structuredClone(DEFAULT_FORM), skills: { attack: 3 } };
  const build = {
    weapon: { slots: [3], skills: [["edge", 1]] },
    armor: { head: "cap", chest: "coat", arms: "cuffs", waist: "belt", legs: "boots" },
    talisman: { user: { skills: [["attack", 2]], armorSlots: [1], weaponSlots: [] } },
    decorations: {},
  };
  const { saved } = readSaved({ searches: [{ id: "s1", name: "Attack", form }], sets: [{ id: "b1", name: "Set", form, build }] }, data);
  const backup = makeBackup({ gear, saved, appVersion: "0.1.0", gameVersion: "1.041", exportedAt: "2026-12-05" });

  test("export then import gives the same gear and saved items", () => {
    assert.equal(backup.format, BACKUP_FORMAT);
    assert.equal(backup.version, BACKUP_VERSION);
    const read = readBackup(JSON.stringify(backup), data);
    assert.ok(read.ok);
    assert.deepEqual(read.gear, gear);
    assert.deepEqual(read.saved, saved);
    assert.equal(saved.sets.length, 1);
    assert.equal(read.skipped, 0);
  });

  test("a version 1 file (gear only) imports gear and leaves saved items alone", () => {
    const v1 = { format: BACKUP_FORMAT, version: 1, app: "0.1.0", gameVersion: "1.041", exportedAt: "2026-12-04", gear: backup.gear };
    const read = readBackup(JSON.stringify(v1), data);
    assert.ok(read.ok);
    assert.deepEqual(read.gear, gear);
    assert.equal(read.saved, null);
  });

  test("skipped counts both parts", () => {
    const messy = { ...backup, gear: { ...backup.gear, decorations: { ghost: 1 } }, saved: { searches: ["junk"], sets: [] } };
    const read = readBackup(JSON.stringify(messy), data);
    assert.ok(read.ok);
    assert.equal(read.skipped, 2);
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

describe("readBackupState", () => {
  test("nothing stored: existing data counts as not backed up", () => {
    assert.deepEqual(readBackupState(null, false), { exportedAt: null, changed: false });
    assert.deepEqual(readBackupState(null, true), { exportedAt: null, changed: true });
  });

  test("round-trips through storage", () => {
    const state = { exportedAt: "2026-12-05T10:30:00.000Z", changed: true };
    assert.deepEqual(readBackupState(backupStateToStore(state), false), state);
  });

  test("bad values fall back safely", () => {
    assert.deepEqual(readBackupState({ exportedAt: "yesterday", changed: "yes" }, true), { exportedAt: null, changed: false });
    assert.deepEqual(readBackupState([1], true), { exportedAt: null, changed: true });
  });
});
