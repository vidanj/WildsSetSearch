// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * compat.test.js: the app stays within its browser floor (Chrome / Edge 98).
 *
 * Two checks:
 *   - missingFeatures (ui/support.js) reports what an old browser lacks;
 *   - the code does not use JS or CSS features newer than the floor. The
 *     lists below name the ones likely to slip in; extend them when a new
 *     feature comes up. A `dvh` size must come right after the same
 *     property in `vh`, so older browsers keep a working value.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md § Risks, DOCS/IMPLEMENTATION.md M4a.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { missingFeatures } from "../app/ui/support.js";

const APP = fileURLToPath(new URL("../app/", import.meta.url));

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "data" ? [] : walk(path);
    return [path];
  });
}
const files = walk(APP);
const read = (/** @type {string} */ path) => readFileSync(path, "utf8");

/** JS features newer than Chrome 98, with the version that added them. */
const NEWER_JS = [
  [/\.toSorted\(|\.toReversed\(|\.toSpliced\(/, "change-array-by-copy (Chrome 110)"],
  [/Object\.groupBy|Map\.groupBy/, "groupBy (Chrome 117)"],
  [/Array\.fromAsync/, "Array.fromAsync (Chrome 121)"],
  [/Promise\.withResolvers/, "Promise.withResolvers (Chrome 119)"],
  [/\.union\(|\.intersection\(|\.symmetricDifference\(|\.isSubsetOf\(/, "Set methods (Chrome 122)"],
  [/\bwith\s*\{\s*type\s*:|\bassert\s*\{\s*type\s*:/, "import attributes (Chrome 123)"],
  [/\.showPopover\(|popover=/, "popover (Chrome 114)"],
  [/navigation\.navigate|window\.navigation/, "Navigation API (Chrome 102)"],
];

/** CSS features newer than Chrome 98. */
const NEWER_CSS = [
  [/:has\(/, ":has() (Chrome 105)"],
  [/@container/, "container queries (Chrome 105)"],
  [/color-mix\(/, "color-mix() (Chrome 111)"],
  [/@starting-style/, "@starting-style (Chrome 117)"],
  [/\bsubgrid\b/, "subgrid (Chrome 117)"],
  [/field-sizing/, "field-sizing (Chrome 123)"],
  [/^\s*&/m, "CSS nesting (Chrome 112)"],
  [/@layer/, "cascade layers (Chrome 99)"],
];

describe("missingFeatures", () => {
  const modern = {
    structuredClone() {},
    Intl: { PluralRules: function PluralRules() {} },
    Worker: function Worker() {},
    HTMLDialogElement: { prototype: { showModal() {} } },
  };

  test("a modern browser lacks nothing", () => {
    assert.deepEqual(missingFeatures(modern), []);
  });

  test("an old browser is reported", () => {
    const old = { ...modern, structuredClone: undefined, HTMLDialogElement: undefined };
    assert.deepEqual(missingFeatures(old), ["structuredClone", "dialog"]);
  });
});

describe("no features newer than the floor", () => {
  test("JavaScript", () => {
    for (const path of files.filter((f) => f.endsWith(".js"))) {
      const text = read(path);
      for (const [pattern, name] of NEWER_JS) {
        assert.ok(!pattern.test(text), `${relative(APP, path)} uses ${name}`);
      }
    }
  });

  test("CSS", () => {
    for (const path of files.filter((f) => f.endsWith(".css"))) {
      const text = read(path);
      for (const [pattern, name] of NEWER_CSS) {
        assert.ok(!pattern.test(text), `${relative(APP, path)} uses ${name}`);
      }
    }
  });

  test("every dvh size has a vh fallback just before it", () => {
    for (const path of files.filter((f) => f.endsWith(".css"))) {
      const lines = read(path).split("\n");
      lines.forEach((line, i) => {
        if (!line.includes("dvh")) return;
        const property = line.trim().split(":")[0];
        const before = lines[i - 1]?.trim() ?? "";
        assert.ok(before.startsWith(`${property}:`) && /\dvh|\bvh\b/.test(before) && !before.includes("dvh"), `${relative(APP, path)}:${i + 1} needs a "${property}: …vh" line before it`);
      });
    }
  });
});
