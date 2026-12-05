// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * precache.test.js: the service worker's generated precache block.
 *
 * Fails when app/sw.js is stale (a file under app/ changed and
 * `node tools/precache.js` was not re-run), so CI never deploys a worker
 * that misses or mis-hashes a file. Also unit-tests the generator on a
 * temporary directory.
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §5, DOCS/IMPLEMENTATION.md M0 (tools/precache.js), M4c.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  APP_DIR,
  OFFLINE_INFO_PATH,
  SW_PATH,
  buildBlock,
  buildOfflineInfo,
  listAppFiles,
  readBlock,
  replaceBlock,
} from "../tools/precache.js";

/** @param {string} block */
const versionOf = (block) => {
  const match = block.match(/const VERSION = "([0-9a-f]{12})";/);
  assert.ok(match, "block has a 12-hex-digit VERSION");
  return match[1];
};

describe("app/sw.js", () => {
  test("precache block is current", () => {
    const current = readBlock(readFileSync(SW_PATH, "utf8"));
    assert.equal(current, buildBlock(APP_DIR), "app/sw.js precache block is stale. Run: node tools/precache.js");
  });

  test("offline.json is current", () => {
    assert.equal(readFileSync(OFFLINE_INFO_PATH, "utf8"), buildOfflineInfo(APP_DIR), "app/offline.json is stale. Run: node tools/precache.js");
    const info = JSON.parse(buildOfflineInfo(APP_DIR));
    assert.equal(info.files, listAppFiles(APP_DIR).length);
    assert.equal(info.version, versionOf(buildBlock(APP_DIR)), "same version as the worker's block");
    assert.ok(info.bytes > 0);
  });

  test("lists the app shell and never sw.js itself", () => {
    const files = listAppFiles(APP_DIR);
    for (const required of [
      "index.html",
      "manifest.webmanifest",
      "ui/main.js",
      "i18n/strings.en.json",
      "i18n/strings.es-419.json",
      "icons/icon-192.png",
      "icons/icon-512.png",
      "icons/icon-maskable-512.png",
    ]) {
      assert.ok(files.includes(required), `missing ${required}`);
    }
    assert.ok(!files.includes("sw.js"));
    assert.ok(!files.includes("offline.json"), "offline.json is only needed before the copy exists");
  });

  test("every entry is a relative POSIX path", () => {
    for (const file of listAppFiles(APP_DIR)) {
      assert.doesNotMatch(file, /^\/|^https?:|\\|(^|\/)\.\.(\/|$)/, file);
    }
  });
});

describe("buildBlock", () => {
  test("is deterministic and changes with content", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "wss-precache-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "sub"));
    writeFileSync(join(dir, "b.txt"), "bee\n");
    writeFileSync(join(dir, "sub", "a.js"), "export {};\n");
    writeFileSync(join(dir, "sw.js"), "excluded\n");
    writeFileSync(join(dir, "offline.json"), "excluded\n");
    writeFileSync(join(dir, ".hidden"), "excluded\n");

    assert.deepEqual(listAppFiles(dir), ["b.txt", "sub/a.js"]);
    const first = buildBlock(dir);
    assert.equal(buildBlock(dir), first, "same input, same block");
    assert.match(first, /\["b\.txt", "sha256-[A-Za-z0-9+/]{43}="\],/);

    writeFileSync(join(dir, "b.txt"), "bee!\n");
    const second = buildBlock(dir);
    assert.notEqual(versionOf(second), versionOf(first), "content change gives a new VERSION");
  });
});

describe("readBlock / replaceBlock", () => {
  const source = "head\n// <precache> x\nold\n// </precache>\ntail\n";

  test("round-trips the block between the markers", () => {
    assert.equal(readBlock(source), "// <precache> x\nold\n// </precache>");
    const block = "// <precache> y\nnew\n// </precache>";
    assert.equal(replaceBlock(source, block), `head\n${block}\ntail\n`);
  });

  test("rejects missing or duplicate markers", () => {
    assert.throws(() => readBlock("no markers here"));
    assert.throws(() => readBlock(source + source));
  });
});
