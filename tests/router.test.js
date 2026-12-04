// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * router.test.js: hash parsing (the pure part of ui/router.js).
 *
 * Run: node --test
 * Design: DOCS/IMPLEMENTATION.md M3a.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { hrefFor, parseRoute, ROUTES } from "../app/ui/router.js";

test("known routes parse; anything else goes to search", () => {
  for (const route of ROUTES) assert.equal(parseRoute(hrefFor(/** @type {any} */ (route))), route);
  assert.equal(parseRoute(""), "search");
  assert.equal(parseRoute("#"), "search");
  assert.equal(parseRoute("#/nope"), "search");
  assert.equal(parseRoute("#settings"), "settings");
  assert.equal(parseRoute("#/saved/42?x=1"), "saved");
});
