// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * text.js: accent-insensitive matching and locale-aware sorting of names.
 *
 * Pure (uses only String.prototype.normalize and Intl, no DOM). Shared by
 * the skill picker and every other search box, in both languages:
 *   - fold("Ataque crítico") === "ataque critico": accents removed, lowercase,
 *     punctuation turned into spaces;
 *   - Greek letters become words ("Gore α" folds to "gore alpha"), so "gore a",
 *     "gore alpha" and "gore α" all find the α armor;
 *   - matches(text, query): every word of the query appears in the text,
 *     in any order;
 *   - createCompare(locale): an Intl.Collator compare function (accent- and
 *     case-insensitive, numbers in numeric order: "Jewel 2" before "Jewel 10").
 *
 * Design: DOCS/PLAN.md §4 (skill picker), CLAUDE.md "Intl /
 * String.prototype.normalize (accent-insensitive search)".
 */

const GREEK = /** @type {const} */ ([
  ["α", " alpha "],
  ["β", " beta "],
  ["γ", " gamma "],
]);

/**
 * Normalizes text for matching: no accents, lowercase, Greek letters as
 * words, every run of non-alphanumerics as one space.
 *
 * @param {string} text
 * @returns {string}
 */
export function fold(text) {
  let out = String(text ?? "").toLowerCase();
  for (const [letter, word] of GREEK) out = out.replaceAll(letter, word);
  return out
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * True when every word of the query occurs somewhere in the text.
 * An empty query matches everything.
 *
 * @param {string} text
 * @param {string} query
 * @returns {boolean}
 */
export function matches(text, query) {
  const haystack = fold(text);
  return fold(query)
    .split(" ")
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/**
 * A compare function for sorting names in a locale.
 *
 * @param {string} locale  e.g. "en" or "es-419"
 * @returns {(a: string, b: string) => number}
 */
export function createCompare(locale) {
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  return (a, b) => collator.compare(a, b);
}
