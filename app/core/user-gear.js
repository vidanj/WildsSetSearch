// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * user-gear.js: validate gear the user enters (appraised talismans, weapons).
 *
 * Pure: input + GameData in, Issues out. The UI shows these issues through
 * i18n ("err.<code>", with the issue's `params`), so every code here is
 * user-facing and has a string in both locales (tests/i18n.test.js).
 *
 * Talisman rules, from data.limits.talisman. Those limits are not in the
 * game data source and are marked unverified (DOCS/PLAN.md § Unverified
 * mechanics), so they are deliberately permissive:
 *   - at least one skill or slot (an empty talisman adds nothing);
 *   - at most maxSkills skills: armor or weapon skills (never set/group),
 *     each known, at level 1..max, none repeated;
 *   - at most maxArmorSlots armor slots and maxWeaponSlots weapon slots,
 *     sizes 1..maxSlotSize.
 * Weapon rules: up to 3 slots; weapon skills only; optional Gogma set and
 * group skills must be set and group skills.
 *
 * Entry points:
 *   validateTalisman(talisman, data) -> UserIssue[]
 *   validateWeapon(weapon, data)     -> UserIssue[]
 *   USER_GEAR_CODES
 *
 * Design: DOCS/PLAN.md §2 (UserTalisman, WeaponInput), §4 (My Talismans).
 */

/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {import('./types.js').UserTalisman} UserTalisman */
/** @typedef {import('./types.js').WeaponInput} WeaponInput */

/**
 * An Issue with parameters for the i18n message.
 * @typedef {import('./types.js').Issue & {params: Record<string, string | number>}} UserIssue
 */

export const USER_GEAR_CODES = Object.freeze([
  "empty-talisman",
  "unknown-skill",
  "kind-mismatch",
  "level-out-of-range",
  "skill-repeated",
  "too-many-skills",
  "too-many-slots",
  "bad-slots",
]);

/**
 * @param {GameData} data
 * @param {unknown} refs
 * @param {string[]} allowedKinds
 * @param {string} where
 * @param {UserIssue[]} issues
 */
function checkSkills(data, refs, allowedKinds, where, issues) {
  /** @param {string} code @param {Record<string, string | number>} params */
  const add = (code, params) => issues.push({ level: "error", code, where, params });
  if (!Array.isArray(refs)) {
    add("unknown-skill", { skill: "" });
    return;
  }
  const seen = new Set();
  for (const ref of refs) {
    const [id, level] = Array.isArray(ref) ? ref : ["", 0];
    const skill = data.byId.skills.get(id);
    if (!skill) add("unknown-skill", { skill: String(id) });
    else if (!allowedKinds.includes(skill.kind)) add("kind-mismatch", { skill: id, kind: skill.kind });
    else if (!(Number.isInteger(level) && level >= 1 && level <= skill.max)) add("level-out-of-range", { skill: id, max: skill.max });
    else if (seen.has(id)) add("skill-repeated", { skill: id });
    seen.add(id);
  }
}

/**
 * @param {GameData} data
 * @param {unknown} slots
 * @param {number} maxCount
 * @param {string} where
 * @param {UserIssue[]} issues
 */
function checkSlots(data, slots, maxCount, where, issues) {
  const max = data.limits.maxSlotSize;
  if (!Array.isArray(slots) || !slots.every((s) => Number.isInteger(s) && s >= 1 && s <= max)) {
    issues.push({ level: "error", code: "bad-slots", where, params: { max } });
  } else if (slots.length > maxCount) {
    issues.push({ level: "error", code: "too-many-slots", where, params: { max: maxCount } });
  }
}

/**
 * @param {UserTalisman} talisman
 * @param {GameData} data
 * @returns {UserIssue[]}
 */
export function validateTalisman(talisman, data) {
  const limits = data.limits.talisman;
  /** @type {UserIssue[]} */
  const issues = [];
  const skills = talisman?.skills;
  const nothing = [skills, talisman?.armorSlots, talisman?.weaponSlots].every((list) => Array.isArray(list) && list.length === 0);
  if (nothing) issues.push({ level: "error", code: "empty-talisman", where: "talisman", params: {} });
  if (Array.isArray(skills) && skills.length > limits.maxSkills) {
    issues.push({ level: "error", code: "too-many-skills", where: "talisman", params: { max: limits.maxSkills } });
  }
  checkSkills(data, skills, ["armor", "weapon"], "talisman", issues);
  checkSlots(data, talisman?.armorSlots, limits.maxArmorSlots, "talisman armor slots", issues);
  checkSlots(data, talisman?.weaponSlots, limits.maxWeaponSlots, "talisman weapon slots", issues);
  return issues;
}

/**
 * @param {WeaponInput} weapon
 * @param {GameData} data
 * @returns {UserIssue[]}
 */
export function validateWeapon(weapon, data) {
  /** @type {UserIssue[]} */
  const issues = [];
  checkSlots(data, weapon?.slots, 3, "weapon slots", issues);
  checkSkills(data, weapon?.skills, ["weapon"], "weapon", issues);
  if (weapon?.setSkill) checkSkills(data, [[weapon.setSkill, 1]], ["set"], "weapon set skill", issues);
  if (weapon?.groupSkill) checkSkills(data, [[weapon.groupSkill, 1]], ["group"], "weapon group skill", issues);
  return issues;
}
