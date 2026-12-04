// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * repo-rules.test.js: project rules from CLAUDE.md, checked mechanically.
 *
 *   - every .js and .py module opens with a header comment carrying the
 *     GPL-3.0-or-later SPDX line;
 *   - text files use LF line endings (the precache hashes raw bytes);
 *   - package.json has no dependencies; APP_VERSION matches its version;
 *   - index.html has the exact CSP, no inline script/style, relative URLs;
 *   - the manifest uses relative URLs and its fixed id;
 *   - app/core/ stays pure (no DOM, network, storage, timers, clocks or
 *     randomness);
 *   - no app code makes network requests to absolute URLs.
 *
 * These are text scans, deliberately simple; they catch mistakes, not
 * determined evasion.
 *
 * Run: node --test
 * Design: CLAUDE.md (Dependencies, Architecture), DOCS/IMPLEMENTATION.md M0.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { APP_VERSION } from "../app/version.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SOURCE_DIRS = ["app", "tools", "tests", "pipeline", ".github"];
const SKIP_DIRS = new Set([".git", "node_modules", ".cache", "__pycache__", "fixtures"]);
const TEXT_EXTENSIONS = new Set([".js", ".py", ".json", ".css", ".html", ".webmanifest", ".md", ".yml", ".txt"]);
const SPDX = "SPDX-License-Identifier: GPL-3.0-or-later";

/**
 * Lists files under ROOT/dir as POSIX paths relative to ROOT.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function listFiles(dir) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...listFiles(`${dir}/${entry.name}`));
    } else if (entry.isFile()) {
      out.push(`${dir}/${entry.name}`);
    }
  }
  return out;
}

/** @param {string} rel */
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

/**
 * Removes JS comments (block comments, and line comments not part of a
 * "scheme://" URL) so scans look at code only.
 *
 * @param {string} source
 */
const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("module headers", () => {
  const modules = SOURCE_DIRS.flatMap(listFiles).filter((f) => [".js", ".py"].includes(extname(f)));

  test("there are modules to check", () => {
    assert.ok(modules.length > 0);
  });

  test("every .js/.py module opens with a header comment carrying the SPDX line", () => {
    const failures = [];
    for (const file of modules) {
      const lines = read(file).split("\n");
      const first = lines.find((line) => line.trim() !== "") ?? "";
      if (!/^\s*(\/\/|\/\*|#)/.test(first)) failures.push(`${file}: does not start with a comment`);
      if (!lines.slice(0, 5).some((line) => line.includes(SPDX))) {
        failures.push(`${file}: no "${SPDX}" in the first 5 lines`);
      }
    }
    assert.deepEqual(failures, []);
  });
});

describe("line endings", () => {
  test("text files use LF only", () => {
    const rootFiles = ["package.json", "jsconfig.json", ".gitattributes"];
    const files = [...SOURCE_DIRS.flatMap(listFiles), ...rootFiles].filter(
      (f) => TEXT_EXTENSIONS.has(extname(f)) || rootFiles.includes(f),
    );
    const withCrlf = files.filter((f) => read(f).includes("\r"));
    assert.deepEqual(withCrlf, [], "convert these files to LF (CRLF breaks the precache hashes)");
  });
});

describe("package.json", () => {
  const pkg = JSON.parse(read("package.json"));

  test("has no dependencies of any kind", () => {
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies", "bundledDependencies"]) {
      assert.equal(pkg[field], undefined, `package.json must not have "${field}"`);
    }
  });

  test("is an ES module package licensed GPL-3.0-or-later", () => {
    assert.equal(pkg.type, "module");
    assert.equal(pkg.license, "GPL-3.0-or-later");
  });

  test("version matches APP_VERSION in app/version.js", () => {
    assert.equal(APP_VERSION, pkg.version);
  });
});

describe("app/index.html", () => {
  const html = read("app/index.html").replace(/<!--[\s\S]*?-->/g, "");

  test("declares the exact Content Security Policy", () => {
    assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`));
  });

  test("has no inline script, style element or style attribute", () => {
    for (const tag of html.matchAll(/<script\b[^>]*>/g)) {
      assert.match(tag[0], /\bsrc="/, `inline script: ${tag[0]}`);
    }
    assert.doesNotMatch(html, /<style\b/i);
    assert.doesNotMatch(html, /\sstyle\s*=/i);
  });

  test("uses only relative URLs", () => {
    assert.doesNotMatch(html, /\b(?:src|href)\s*=\s*"(?:\/|https?:)/i);
  });
});

describe("app/manifest.webmanifest", () => {
  const manifest = JSON.parse(read("app/manifest.webmanifest"));

  test("keeps its fixed id and relative start_url/scope", () => {
    assert.equal(manifest.id, "wilds-set-search");
    assert.equal(manifest.start_url, "./");
    assert.equal(manifest.scope, "./");
    assert.equal(manifest.display, "standalone");
  });

  test("has 192 and 512 PNG icons plus a maskable one, all relative", () => {
    const sizes = manifest.icons.map((/** @type {{sizes: string}} */ icon) => icon.sizes);
    assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
    assert.ok(manifest.icons.some((/** @type {{purpose?: string}} */ icon) => icon.purpose === "maskable"));
    for (const icon of manifest.icons) {
      assert.equal(icon.type, "image/png");
      assert.doesNotMatch(icon.src, /^(\/|https?:)/);
      assert.ok(existsSync(join(ROOT, "app", icon.src)), `missing ${icon.src}`);
    }
  });
});

describe("app code", () => {
  const appScripts = listFiles("app").filter((f) => extname(f) === ".js");

  test("app/core stays pure", () => {
    const forbidden =
      /\b(?:document|window|globalThis|self|navigator|location|fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB|caches|setTimeout|setInterval|requestAnimationFrame|performance|Date\.now|Math\.random)\b|\bnew Date\(\s*\)/;
    const failures = appScripts
      .filter((f) => f.startsWith("app/core/"))
      .flatMap((f) => {
        const match = stripComments(read(f)).match(forbidden);
        return match ? [`${f}: uses ${match[0]}`] : [];
      });
    assert.deepEqual(failures, []);
  });

  test("evaluate.js imports nothing (it must stay an independent check)", () => {
    const code = stripComments(read("app/core/evaluate.js"));
    assert.doesNotMatch(code, /^\s*import\s|\bimport\s*\(/m, "evaluate.js must not import the solver or shared skill math");
  });

  test("makes no requests to absolute URLs", () => {
    // Two exceptions, neither ever fetched: app/version.js holds the links the
    // About screen shows (opened by the user in a browser), and the SVG XML
    // namespace is an identifier for createElementNS, not a resource.
    const SVG_NAMESPACE = '"http://www.w3.org/2000/svg"';
    const LINKS_FILE = "app/version.js";
    const network = /\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bimportScripts\b|\bsendBeacon\b/;
    const absolute = /https?:\/\//;
    const failures = appScripts.flatMap((f) => {
      const code = stripComments(read(f)).replaceAll(SVG_NAMESPACE, '""');
      const match = code.match(network) ?? (f === LINKS_FILE ? null : code.match(absolute));
      return match ? [`${f}: ${match[0]}`] : [];
    });
    assert.deepEqual(failures, []);
  });

  test("absolute URLs in app/version.js are only exported link constants, never fetched", () => {
    const code = stripComments(read("app/version.js"));
    for (const line of code.split("\n").filter((l) => /https?:\/\//.test(l))) {
      assert.match(line, /^export const [A-Z_]+_URL = "https:\/\/[^"]+";$/, line);
    }
    const users = appScripts.filter((f) => /\bfetch\s*\(/.test(stripComments(read(f))));
    for (const f of users) assert.doesNotMatch(stripComments(read(f)), /_URL\b/, `${f} fetches and uses a link constant`);
  });
});
