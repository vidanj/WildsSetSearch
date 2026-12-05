// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * i18n.test.js: the string catalogs and the pure i18n helpers.
 *
 * Checks that every locale has exactly the same keys and placeholders as the
 * English catalog, then exercises pickLocale() and createT().
 *
 * Run: node --test
 * Design: DOCS/PLAN.md §4 (i18n), CLAUDE.md "Every user-visible string goes
 * through i18n".
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { USER_GEAR_CODES } from "../app/core/user-gear.js";
import { BACKUP_CODES } from "../app/core/userdata.js";
import { UNSUPPORTED_CODE } from "../app/ui/support.js";
import { SUPPORTED_LOCALES, createT, pickLocale, placeholders, plural } from "../app/i18n/i18n.js";
import { realData } from "./helpers/real-data.js";

/** @param {string} locale */
function loadCatalog(locale) {
  const url = new URL(`../app/i18n/strings.${locale}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8"));
}

const catalogs = Object.fromEntries(SUPPORTED_LOCALES.map((locale) => [locale, loadCatalog(locale)]));
const reference = catalogs.en;

describe("string catalogs", () => {
  test("ships en and es-419, with en as the default", () => {
    assert.deepEqual([...SUPPORTED_LOCALES], ["en", "es-419"]);
  });

  for (const locale of SUPPORTED_LOCALES) {
    test(`${locale}: every value is a non-empty string`, () => {
      for (const [key, value] of Object.entries(catalogs[locale])) {
        assert.equal(typeof value, "string", `${locale} ${key}`);
        assert.notEqual(value.trim(), "", `${locale} ${key} is empty`);
      }
    });

    if (locale === "en") continue;

    test(`${locale}: has exactly the same keys as en`, () => {
      const missing = Object.keys(reference).filter((key) => !(key in catalogs[locale]));
      const extra = Object.keys(catalogs[locale]).filter((key) => !(key in reference));
      assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
    });

    test(`${locale}: uses the same placeholders as en for every key`, () => {
      for (const key of Object.keys(reference)) {
        if (!(key in catalogs[locale])) continue;
        assert.deepEqual(
          placeholders(catalogs[locale][key]),
          placeholders(reference[key]),
          `placeholders differ for "${key}"`,
        );
      }
    });
  }
});

describe("pickLocale", () => {
  const cases = [
    [["es-MX"], "es-419"],
    [["es-ES"], "es-419"],
    [["es"], "es-419"],
    [["ES-419"], "es-419"],
    [["en-GB"], "en"],
    [["en-US", "es-MX"], "en"],
    [["fr"], "en"],
    [["fr-FR", "es-AR"], "es-419"],
    [[], "en"],
    [["", "pt-BR"], "en"],
  ];
  for (const [languages, expected] of cases) {
    test(`${JSON.stringify(languages)} -> ${expected}`, () => {
      assert.equal(pickLocale(languages, SUPPORTED_LOCALES), expected);
    });
  }

  test("throws when nothing is supported", () => {
    assert.throws(() => pickLocale(["en"], []));
  });
});

describe("createT", () => {
  const t = createT({ greet: "Hello {name}, {name}!", plain: "Plain", count: "{n} items" });

  test("returns the string for a key", () => {
    assert.equal(t("plain"), "Plain");
  });

  test("fills every occurrence of a placeholder", () => {
    assert.equal(t("greet", { name: "Ana" }), "Hello Ana, Ana!");
  });

  test("converts numbers to strings", () => {
    assert.equal(t("count", { n: 3 }), "3 items");
  });

  test("leaves unknown placeholders visible", () => {
    assert.equal(t("greet", {}), "Hello {name}, {name}!");
  });

  test("renders a missing key as the key itself", () => {
    assert.equal(t("no.such.key"), "no.such.key");
  });

  test("does not read inherited properties as keys", () => {
    assert.equal(t("toString"), "toString");
  });
});

describe("plural", () => {
  const t = createT({ "n.one": "{count} set", "n.other": "{count} sets", "only.other": "{count} things" });

  test("picks the locale's plural category, falling back to other", () => {
    assert.equal(plural(t, "en", "n", 1), "1 set");
    assert.equal(plural(t, "en", "n", 2), "2 sets");
    assert.equal(plural(t, "en", "n", 0), "0 sets");
    assert.equal(plural(t, "es-419", "n", 1), "1 set");
    const million = new Intl.NumberFormat("es-419").format(1000000);
    assert.equal(plural(t, "es-419", "n", 1000000), `${million} sets`, "Spanish 'many' falls back to other");
    assert.equal(plural(t, "en", "only", 1), "1 things", "no .one key: other is used");
  });

  test("formats the count for the locale", () => {
    assert.equal(plural(t, "en", "n", 1500), "1,500 sets");
  });

  test("every plural key in the catalogs has an .other form", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const bases = new Set(Object.keys(catalogs[locale]).filter((k) => /\.(zero|one|two|few|many)$/.test(k)).map((k) => k.replace(/\.[a-z]+$/, "")));
      for (const base of bases) assert.ok(`${base}.other` in catalogs[locale], `${locale}: ${base}.other`);
    }
  });
});

describe("weapon types", () => {
  test("every weapon type in the data has a name in every locale", () => {
    const types = new Set(realData().weapons.map((w) => w.type));
    for (const locale of SUPPORTED_LOCALES) {
      for (const type of types) assert.ok(catalogs[locale][`weaponType.${type}`], `${locale}: weaponType.${type}`);
    }
  });
});

describe("error strings", () => {
  test("every user-facing core code has an err.<code> string in every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const code of [...USER_GEAR_CODES, ...BACKUP_CODES, UNSUPPORTED_CODE, "data-invalid"]) {
        assert.ok(catalogs[locale][`err.${code}`], `${locale}: missing err.${code}`);
      }
    }
  });
});

describe("placeholders", () => {
  test("lists names sorted and de-duplicated", () => {
    assert.deepEqual(placeholders("{b} {a} {b}"), ["a", "b"]);
    assert.deepEqual(placeholders("none"), []);
  });
});
