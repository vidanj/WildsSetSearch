// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * validate-data.js: load-time checks of the game data documents.
 *
 * Pure: core.json and names documents in, Issues out (never throws on bad
 * data). It mirrors pipeline/validate.py rule for rule, with the same codes,
 * so data rejected at build time is also rejected at load time
 * (tests/validate-data.test.js compares the two code lists). Differences
 * on purpose:
 *   - duplicate-id is checked here (the pipeline checks it in derive.py);
 *   - count-mismatch is pipeline-only (it needs the expected counts);
 *   - names are checked only for the locales passed in (the app loads one).
 *
 * Entry points:
 *   validateData(core, namesByLocale) -> Issue[]
 *   DATA_CODES                          every code it can emit
 *
 * Design: DOCS/PLAN.md §1 (Validation), CLAUDE.md "Reject invalid references
 * at build and load time".
 */

/** @typedef {import('./types.js').Issue} Issue */
/** @typedef {import('./types.js').CoreDoc} CoreDoc */
/** @typedef {import('./types.js').NamesDoc} NamesDoc */

export const SCHEMA_VERSION = 1;
export const PARTS = Object.freeze(["head", "chest", "arms", "waist", "legs"]);
export const SKILL_KINDS = Object.freeze(["armor", "weapon", "set", "group"]);
export const DECORATION_KINDS = Object.freeze(["armor", "weapon"]);
const CORE_KEYS = ["schema", "gameVersion", "limits", "skills", "series", "armor", "decorations", "charms", "weapons"];
const RECORD_COLLECTIONS = ["skills", "series", "armor", "decorations", "charms", "weapons"];
const NAME_COLLECTIONS = [...RECORD_COLLECTIONS, "weaponSeries"];
const ALLOWED_SKILL_KINDS = {
  armor: new Set(["armor", "set", "group"]),
  charms: new Set(["armor"]),
  weapons: new Set(["weapon"]),
};

export const DATA_CODES = Object.freeze([
  "bad-schema",
  "bad-limits",
  "duplicate-id",
  "bad-kind",
  "bad-number",
  "bad-slots",
  "unknown-skill",
  "level-out-of-range",
  "skill-repeated",
  "empty-skills",
  "kind-mismatch",
  "bad-thresholds",
  "unknown-series",
  "bad-full-set",
  "missing-name",
  "stray-name",
]);

/**
 * @param {unknown} value
 * @param {number} [low]
 * @param {number} [high]
 * @returns {value is number}
 */
export function isInt(value, low, high) {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    (low === undefined || value >= low) &&
    (high === undefined || value <= high)
  );
}

/** @param {unknown} value */
const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Checks the documents; returns every problem found (errors only).
 *
 * @param {CoreDoc} core
 * @param {Record<string, NamesDoc>} namesByLocale  at least one locale
 * @returns {Issue[]}
 */
export function validateData(core, namesByLocale) {
  /** @type {Issue[]} */
  const issues = [];
  /** @param {string} code @param {string} where @param {string} [detail] */
  const error = (code, where, detail = "") => issues.push({ level: "error", code, where, detail });

  if (
    !isPlainObject(core) ||
    Object.keys(core).join() !== CORE_KEYS.join() ||
    core.schema !== SCHEMA_VERSION ||
    !core.gameVersion
  ) {
    error("bad-schema", "core", isPlainObject(core) ? `keys ${Object.keys(core).join(",")}` : "not an object");
    return issues;
  }

  const limits = core.limits;
  const talisman = isPlainObject(limits) ? limits.talisman : undefined;
  const maxSlot = isPlainObject(limits) ? limits.maxSlotSize : undefined;
  if (
    !isPlainObject(limits) ||
    !Array.isArray(limits.parts) ||
    limits.parts.join() !== PARTS.join() ||
    !isInt(maxSlot, 1) ||
    !isPlainObject(talisman) ||
    !["maxSkills", "maxArmorSlots", "maxWeaponSlots"].every((k) => isInt(/** @type {any} */ (talisman)[k], 0)) ||
    typeof talisman.verified !== "boolean" ||
    !(Array.isArray(limits.res) && limits.res.length === 5)
  ) {
    error("bad-limits", "limits", JSON.stringify(limits));
    return issues;
  }

  for (const collection of RECORD_COLLECTIONS) {
    const records = /** @type {{id: string}[]} */ (/** @type {any} */ (core)[collection]);
    if (!Array.isArray(records)) {
      error("bad-schema", collection, "not a list");
      return issues;
    }
    const seen = new Map();
    for (const record of records) seen.set(record.id, (seen.get(record.id) ?? 0) + 1);
    for (const [id, count] of seen) {
      if (count > 1 || !id) error("duplicate-id", `${collection} ${id}`, `${count} records share this id`);
    }
  }

  /** @type {Map<string, CoreDoc['skills'][number]>} */
  const skills = new Map(core.skills.map((s) => [s.id, s]));
  for (const s of core.skills) {
    const where = `skills ${s.id}`;
    if (!SKILL_KINDS.includes(s.kind)) {
      error("bad-kind", where, `kind ${s.kind}`);
      continue;
    }
    if (!isInt(s.max, 1)) error("bad-number", where, `max ${s.max}`);
    const thresholds = s.thresholds;
    if (s.kind === "set" || s.kind === "group") {
      const ok =
        Array.isArray(thresholds) &&
        thresholds.length === s.max &&
        thresholds.every((t) => isInt(t, 1, PARTS.length)) &&
        thresholds.every((t, i) => i === 0 || thresholds[i - 1] < t);
      if (!ok) error("bad-thresholds", where, `thresholds ${JSON.stringify(thresholds)} for max ${s.max}`);
    } else if (thresholds !== undefined) {
      error("bad-thresholds", where, `${s.kind} skill must not have thresholds`);
    }
  }

  /** @param {unknown} slots @param {string} where */
  const checkSlots = (slots, where) => {
    const ok =
      Array.isArray(slots) &&
      slots.length <= 3 &&
      slots.every((x) => isInt(x, 1, maxSlot)) &&
      slots.every((x, i) => i === 0 || slots[i - 1] >= x);
    if (!ok) error("bad-slots", where, JSON.stringify(slots));
  };

  /** @param {unknown} refs @param {string} where @param {Set<string>} allowed */
  const checkSkillRefs = (refs, where, allowed) => {
    if (!Array.isArray(refs)) {
      error("unknown-skill", where, "skills is not a list");
      return;
    }
    const counts = new Map();
    for (const ref of refs) {
      if (Array.isArray(ref) && ref.length === 2) counts.set(ref[0], (counts.get(ref[0]) ?? 0) + 1);
    }
    for (const [skillId, n] of counts) if (n > 1) error("skill-repeated", where, String(skillId));
    for (const ref of refs) {
      if (!(Array.isArray(ref) && ref.length === 2)) {
        error("unknown-skill", where, JSON.stringify(ref));
        continue;
      }
      const [skillId, level] = ref;
      const skill = skills.get(skillId);
      if (!skill) error("unknown-skill", where, String(skillId));
      else if (!allowed.has(skill.kind)) error("kind-mismatch", where, `${skill.kind} skill ${skillId}`);
      else if (!isInt(level, 1, skill.max)) error("level-out-of-range", where, `${skillId} level ${level} (max ${skill.max})`);
    }
  };

  const seriesIds = new Set(core.series.map((s) => s.id));
  /** @type {Map<string, string[]>} full armor set id -> the parts of its pieces */
  const fullSets = new Map();
  for (const s of core.series) {
    if (!isInt(s.rarity, 1, 8)) error("bad-number", `series ${s.id}`, `rarity ${s.rarity}`);
    if ("fullSet" in s) {
      if (s.fullSet === true) fullSets.set(s.id, []);
      else error("bad-full-set", `series ${s.id}`, `fullSet ${JSON.stringify(s.fullSet)}`);
    }
  }

  for (const a of core.armor) {
    const where = `armor ${a.id}`;
    if (!PARTS.includes(a.part)) error("bad-kind", where, `part ${a.part}`);
    if (!seriesIds.has(a.series)) error("unknown-series", where, String(a.series));
    const def = a.def;
    if (!(Array.isArray(def) && def.length === 2 && def.every((x) => isInt(x, 0)) && def[0] <= def[1])) {
      error("bad-number", where, `def ${JSON.stringify(def)}`);
    }
    if (!(Array.isArray(a.res) && a.res.length === 5 && a.res.every((x) => isInt(x)))) {
      error("bad-number", where, `res ${JSON.stringify(a.res)}`);
    }
    if (!isInt(a.rarity, 1, 8)) error("bad-number", where, `rarity ${a.rarity}`);
    checkSlots(a.slots, where);
    checkSkillRefs(a.skills, where, ALLOWED_SKILL_KINDS.armor);
    fullSets.get(a.series)?.push(String(a.part));
  }
  // A full armor set is equipped whole, so it needs exactly one piece per part.
  for (const [id, parts] of fullSets) {
    if ([...parts].sort().join() !== [...PARTS].sort().join()) error("bad-full-set", `series ${id}`, `parts ${[...parts].sort().join(",")}`);
  }

  for (const d of core.decorations) {
    const where = `decorations ${d.id}`;
    if (!DECORATION_KINDS.includes(d.kind)) {
      error("bad-kind", where, `kind ${d.kind}`);
      continue;
    }
    if (!isInt(d.size, 1, maxSlot)) error("bad-number", where, `size ${d.size}`);
    if (!isInt(d.rarity, 1, 8)) error("bad-number", where, `rarity ${d.rarity}`);
    if (!Array.isArray(d.skills) || d.skills.length === 0) error("empty-skills", where);
    checkSkillRefs(d.skills, where, new Set([d.kind]));
  }

  for (const c of core.charms) {
    const where = `charms ${c.id}`;
    if (!(isInt(c.rarity, 1, 8) && isInt(c.rank, 1))) error("bad-number", where, `rarity ${c.rarity}, rank ${c.rank}`);
    if (!Array.isArray(c.skills) || c.skills.length === 0) error("empty-skills", where);
    checkSkillRefs(c.skills, where, ALLOWED_SKILL_KINDS.charms);
    checkSlots(c.armorSlots, where);
    checkSlots(c.weaponSlots, where);
  }

  const locales = Object.keys(namesByLocale ?? {}).sort();
  const reference = locales.includes("en") ? "en" : locales[0];
  const weaponSeries = new Set(reference ? Object.keys(namesByLocale[reference].weaponSeries ?? {}) : []);
  for (const w of core.weapons) {
    const where = `weapons ${w.id}`;
    if (!isInt(w.rarity, 1, 8)) error("bad-number", where, `rarity ${w.rarity}`);
    if (w.series !== null && w.series !== undefined && !weaponSeries.has(w.series)) {
      error("unknown-series", where, String(w.series));
    }
    checkSlots(w.slots, where);
    checkSkillRefs(w.skills, where, ALLOWED_SKILL_KINDS.weapons);
  }

  /** @type {Record<string, Set<string>>} */
  const expected = Object.fromEntries(
    RECORD_COLLECTIONS.map((c) => [c, new Set(/** @type {{id: string}[]} */ (/** @type {any} */ (core)[c]).map((r) => r.id))]),
  );
  expected.weaponSeries = weaponSeries;
  if (locales.length === 0) error("missing-name", "names", "no names file");
  for (const locale of locales) {
    const doc = namesByLocale[locale];
    if (!isPlainObject(doc) || doc.locale !== locale) {
      error("missing-name", `names ${locale}`, "names file missing or for another locale");
      continue;
    }
    for (const collection of NAME_COLLECTIONS) {
      const entries = /** @type {Record<string, any>} */ (/** @type {any} */ (doc)[collection] ?? {});
      for (const id of [...expected[collection]].sort()) {
        const entry = entries[id];
        const text = isPlainObject(entry) ? entry.name : entry;
        if (!(typeof text === "string" && text.trim())) error("missing-name", `${collection} ${id}`, locale);
      }
      for (const id of Object.keys(entries).sort()) {
        if (!expected[collection].has(id)) error("stray-name", `${collection} ${id}`, locale);
      }
    }
    for (const [skillId, entry] of Object.entries(doc.skills ?? {})) {
      const skill = skills.get(skillId);
      const levels = isPlainObject(entry) && Array.isArray(entry.levels) ? entry.levels.length : 0;
      if (skill && levels !== skill.max) {
        error("missing-name", `skills ${skillId}`, `${locale}: ${levels} level texts for max ${skill.max}`);
      }
    }
  }

  return issues;
}
