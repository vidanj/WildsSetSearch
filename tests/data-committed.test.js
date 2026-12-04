// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * data-committed.test.js: the committed game data loads in the app's own code.
 *
 * The pipeline validated this data when it was built (pipeline/validate.py);
 * this checks it again with app/core/validate-data.js, as the app will at
 * load time, and checks that each file still matches the checksum and size
 * in its manifest (nothing was hand-edited after the build).
 *
 * Run: node --test
 * Design: CLAUDE.md "Reject invalid references at build and load time",
 * DOCS/IMPLEMENTATION.md M2a.
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { validateData } from "../app/core/validate-data.js";
import { readDataset, realData } from "./helpers/real-data.js";

describe("committed game data", () => {
  const dataset = readDataset();

  test("passes validateData in both locales", () => {
    assert.deepEqual(validateData(dataset.core, dataset.names), []);
  });

  test("matches its manifest (checksums, sizes, version)", () => {
    assert.equal(dataset.manifest.gameVersion, dataset.version);
    assert.equal(dataset.core.gameVersion, dataset.version);
    for (const [name, info] of Object.entries(dataset.manifest.files)) {
      const bytes = readFileSync(`${dataset.dir}${name}`);
      assert.equal(bytes.length, info.bytes, `${name} size`);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), info.sha256, `${name} checksum`);
    }
  });

  test("loads into GameData with the expected collections", () => {
    const data = realData();
    const kinds = Object.groupBy(data.skills, (s) => s.kind);
    assert.deepEqual(
      Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, v?.length]).sort()),
      { armor: 71, group: 17, set: 25, weapon: 66 },
      "skill counts at the pinned source (DOCS/PLAN.md § Data formats)",
    );
    assert.equal(data.decorations.length, 361);
    assert.ok(data.armorByPart.head.length > 100);
  });
});
