// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * evaluate.js: evaluateBuild, the slow, simple, independent check of a build.
 *
 * Pure. Every result the solver produces passes through here before it is
 * shown; a mismatch is a solver bug (logged and dropped, never shown). To be
 * a real second opinion it is written for obviousness, not speed, and it
 * imports nothing at runtime: not the solver, and not skills.js (it
 * recomputes the skill rules itself; tests/skills.test.js checks they agree,
 * and tests/repo-rules.test.js checks that this file has no imports).
 *
 * What it checks and sums:
 *   - each armor id exists and sits in its own part;
 *   - a full armor set (series fullSet: the game equips it only whole) is
 *     either absent or has its piece in every part;
 *   - the talisman: a craftable charm id, or a user talisman whose skills
 *     are armor or weapon skills at valid levels and whose slots are valid;
 *   - the weapon's skills (weapon skills) and slots;
 *   - every decoration exists, is the right kind for its slot (weapon slots
 *     take weapon decorations: the weapon's and the talisman's weapon slots;
 *     armor slots take armor decorations: armor pieces and the talisman's
 *     armor slots), fits the slot's size, and is within the owned inventory
 *     when one is given;
 *   - skill points (capped at max), set/group pieces (level = thresholds
 *     reached), empty slots, defense and resistances.
 *
 * A Gogma Artian weapon's set/group +1 (WeaponInput.setSkill/groupSkill)
 * counts only when options.gogmaCountsAsPiece is true: that mechanic is
 * unverified, so it is off by default (PLAN.md § Unverified mechanics).
 *
 * Entry point: evaluateBuild(build, data, options) -> Evaluation
 *
 * Design: DOCS/PLAN.md §2 (evaluateBuild), §3.6 (check every result).
 */

/** @typedef {import('./types.js').Build} Build */
/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {import('./types.js').EvalOptions} EvalOptions */
/** @typedef {import('./types.js').Evaluation} Evaluation */
/** @typedef {import('./types.js').Issue} Issue */

const WEAPON_SOURCES = new Set(["weapon", "talismanWeapon"]);

/**
 * @param {Build} build
 * @param {GameData} data
 * @param {EvalOptions} [options]
 * @returns {Evaluation}
 */
export function evaluateBuild(build, data, options = {}) {
  /** @type {Issue[]} */
  const issues = [];
  /** @param {string} code @param {string} where @param {string} [detail] */
  const problem = (code, where, detail = "") => issues.push({ level: "error", code, where, detail });

  /** @type {Map<string, number>} skill id -> points (or pieces, for set/group) */
  const points = new Map();

  /**
   * @param {unknown} refs
   * @param {string} where
   * @param {string[]} allowedKinds
   */
  function addSkills(refs, where, allowedKinds) {
    if (!Array.isArray(refs)) {
      problem("unknown-skill", where, "skills is not a list");
      return;
    }
    const seen = new Set();
    for (const ref of refs) {
      const [id, level] = Array.isArray(ref) ? ref : [undefined, undefined];
      const skill = typeof id === "string" ? data.byId.skills.get(id) : undefined;
      if (!skill) {
        problem("unknown-skill", where, String(id));
        continue;
      }
      if (!allowedKinds.includes(skill.kind)) {
        problem("kind-mismatch", where, `${skill.kind} skill ${id}`);
        continue;
      }
      if (!(Number.isInteger(level) && level >= 1 && level <= skill.max)) {
        problem("level-out-of-range", where, `${id} level ${level}`);
        continue;
      }
      if (seen.has(id)) problem("skill-repeated", where, id);
      seen.add(id);
      points.set(id, (points.get(id) ?? 0) + level);
    }
  }

  /** @param {unknown} slots @param {string} where @returns {number[]} */
  function checkedSlots(slots, where) {
    const ok =
      Array.isArray(slots) &&
      slots.length <= 3 &&
      slots.every((s) => Number.isInteger(s) && s >= 1 && s <= data.limits.maxSlotSize);
    if (!ok) {
      problem("bad-slots", where, JSON.stringify(slots));
      return [];
    }
    return [...slots];
  }

  /** @type {Record<string, number[]>} slot sizes per slot source */
  const slotsBySource = {};
  const defense = { base: 0, max: 0 };
  const res = data.limits.res.map(() => 0);

  // Weapon.
  const weapon = build.weapon ?? { slots: [], skills: [] };
  slotsBySource.weapon = checkedSlots(weapon.slots, "weapon");
  addSkills(weapon.skills, "weapon", ["weapon"]);
  if (options.gogmaCountsAsPiece) {
    if (weapon.setSkill) addSkills([[weapon.setSkill, 1]], "weapon set +1", ["set"]);
    if (weapon.groupSkill) addSkills([[weapon.groupSkill, 1]], "weapon group +1", ["group"]);
  }

  // Armor.
  /** @type {Map<string, number>} full armor set id -> parts holding its pieces */
  const fullSetParts = new Map();
  for (const part of data.limits.parts) {
    const id = build.armor?.[part] ?? null;
    slotsBySource[part] = [];
    if (id === null) continue;
    const piece = data.byId.armor.get(id);
    if (!piece) {
      problem("unknown-armor", part, String(id));
      continue;
    }
    if (piece.part !== part) {
      problem("wrong-part", part, `${id} is ${piece.part} armor`);
      continue;
    }
    slotsBySource[part] = [...piece.slots];
    addSkills(piece.skills, `armor ${id}`, ["armor", "set", "group"]);
    defense.base += piece.defense.base;
    defense.max += piece.defense.max;
    piece.res.forEach((value, i) => (res[i] += value));
    if (data.byId.series.get(piece.series)?.fullSet) fullSetParts.set(piece.series, (fullSetParts.get(piece.series) ?? 0) + 1);
  }
  // A full armor set is equipped whole: every part holds one of its pieces.
  for (const [series, parts] of fullSetParts) {
    if (parts !== data.limits.parts.length) problem("partial-full-set", `series ${series}`, `${parts} of ${data.limits.parts.length} pieces`);
  }

  // Talisman.
  slotsBySource.talismanArmor = [];
  slotsBySource.talismanWeapon = [];
  const talisman = build.talisman ?? null;
  if (talisman && "charm" in talisman) {
    const charm = data.byId.charms.get(talisman.charm);
    if (!charm) {
      problem("unknown-charm", "talisman", String(talisman.charm));
    } else {
      addSkills(charm.skills, `charm ${charm.id}`, ["armor"]);
      slotsBySource.talismanArmor = [...charm.armorSlots];
      slotsBySource.talismanWeapon = [...charm.weaponSlots];
    }
  } else if (talisman && "user" in talisman) {
    addSkills(talisman.user.skills, "talisman", ["armor", "weapon"]);
    slotsBySource.talismanArmor = checkedSlots(talisman.user.armorSlots, "talisman armor slots");
    slotsBySource.talismanWeapon = checkedSlots(talisman.user.weaponSlots, "talisman weapon slots");
  } else if (talisman !== null) {
    problem("unknown-charm", "talisman", JSON.stringify(talisman));
  }

  // Decorations.
  /** @type {Map<string, number>} */
  const used = new Map();
  /** @type {{weapon: number[], armor: number[]}} */
  const spareSlots = { weapon: [], armor: [] };
  const placed = build.decorations ?? {};
  for (const source of Object.keys(placed)) {
    if (!(source in slotsBySource)) problem("unknown-slot-source", source);
  }
  for (const [source, slots] of Object.entries(slotsBySource)) {
    const slotKind = WEAPON_SOURCES.has(source) ? "weapon" : "armor";
    const decos = /** @type {Record<string, (string | null)[] | undefined>} */ (placed)[source] ?? [];
    if (!Array.isArray(decos)) {
      problem("too-many-decorations", source, "not a list");
      continue;
    }
    if (decos.length > slots.length) {
      problem("too-many-decorations", source, `${decos.length} decorations for ${slots.length} slots`);
    }
    slots.forEach((size, i) => {
      const id = decos[i] ?? null;
      if (id === null) {
        spareSlots[slotKind].push(size);
        return;
      }
      const deco = data.byId.decorations.get(id);
      if (!deco) {
        problem("unknown-decoration", `${source} slot ${i + 1}`, String(id));
        return;
      }
      if (deco.kind !== slotKind) {
        problem("deco-kind-mismatch", `${source} slot ${i + 1}`, `${deco.kind} decoration ${id} in a ${slotKind} slot`);
        return;
      }
      if (deco.size > size) {
        problem("deco-too-big", `${source} slot ${i + 1}`, `size ${deco.size} decoration ${id} in a size ${size} slot`);
        return;
      }
      used.set(id, (used.get(id) ?? 0) + 1);
      addSkills(deco.skills, `decoration ${id}`, [deco.kind]);
    });
  }
  if (options.inventory) {
    for (const [id, count] of used) {
      const owned = options.inventory[id] ?? 0;
      if (count > owned) problem("inventory-exceeded", `decoration ${id}`, `uses ${count}, owns ${owned}`);
    }
  }

  // Levels.
  /** @type {Record<string, {points: number, level: number}>} */
  const skills = {};
  for (const id of [...points.keys()].sort()) {
    const skill = /** @type {import('./types.js').Skill} */ (data.byId.skills.get(id));
    const total = /** @type {number} */ (points.get(id));
    let level;
    if (skill.kind === "set" || skill.kind === "group") {
      level = skill.thresholds.filter((needed) => total >= needed).length;
    } else {
      level = total < skill.max ? total : skill.max;
    }
    skills[id] = { points: total, level };
  }

  spareSlots.weapon.sort((a, b) => b - a);
  spareSlots.armor.sort((a, b) => b - a);
  return { ok: issues.length === 0, issues, skills, spareSlots, defense, res };
}

/** Every code evaluateBuild can report (for tests and logging). */
export const EVALUATION_CODES = Object.freeze([
  "unknown-skill",
  "kind-mismatch",
  "level-out-of-range",
  "skill-repeated",
  "bad-slots",
  "unknown-armor",
  "wrong-part",
  "partial-full-set",
  "unknown-charm",
  "unknown-slot-source",
  "too-many-decorations",
  "unknown-decoration",
  "deco-kind-mismatch",
  "deco-too-big",
  "inventory-exceeded",
]);
