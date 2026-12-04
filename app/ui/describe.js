// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * describe.js: short readable descriptions of user gear.
 *
 * UI edge (text only). An owned talisman has no name in the game, so it is
 * described by its skills ("Attack Boost 2, Critical Eye 1"), or by its
 * slots when it has no skills. Shared by My gear and the Results screen, so
 * a talisman reads the same everywhere.
 *
 * Entry point: describeTalisman(talisman, ctx) -> string
 *
 * Design: DOCS/IMPLEMENTATION.md M3d.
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
