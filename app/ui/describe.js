// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * describe.js: short readable descriptions of user gear and searches.
 *
 * UI edge (text only).
 *   - An owned talisman has no name in the game, so it is described by its
 *     skills ("Attack Boost 2, Critical Eye 1"), or by its slots when it
 *     has no skills. Shared by My gear, Results and Saved, so a talisman
 *     reads the same everywhere.
 *   - A search is described by the skills it asks for, at their levels. It
 *     is the suggested name when a search or set is saved, and what Saved
 *     shows for an item whose name is empty.
 *
 * Entry points:
 *   describeTalisman(talisman, ctx) -> string
 *   describeSearch(form, ctx) -> string
 *
 * Design: DOCS/IMPLEMENTATION.md M3d, M3e.
 */

/**
 * @param {{skills: [string, number][], armorSlots: number[], weaponSlots: number[]}} talisman
 * @param {{t: (key: string, params?: Record<string, string | number>) => string, names: any}} ctx
 */
export function describeTalisman(talisman, { t, names }) {
  if (talisman.skills.length) {
    return talisman.skills.map(([id, level]) => t("search.skillLevel", { skill: names.skills[id]?.name ?? id, level })).join(", ");
  }
  const slots = [...talisman.armorSlots, ...talisman.weaponSlots].join(", ");
  return t("gear.slotsOnly", { slots });
}

/**
 * @param {{skills: Record<string, number>}} form
 * @param {{t: (key: string, params?: Record<string, string | number>) => string, names: any}} ctx
 */
export function describeSearch(form, { t, names }) {
  const skills = Object.entries(form.skills);
  if (!skills.length) return t("saved.noSkills");
  return skills.map(([id, level]) => t("search.skillLevel", { skill: names.skills[id]?.name ?? id, level })).join(", ");
}
