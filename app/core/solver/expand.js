// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * expand.js: turn class-level search results into concrete builds.
 *
 * Pure. A ClassResult names one talisman class and one class per part, or a
 * full armor set (ClassResult.fullSet), whose classes hold one piece each.
 * Every member of a class has the same slots and the same capped points, so
 * every combination of members is an answer too. This yields each
 * combination as a concrete Build, with decorations placed:
 *   - armor decorations: the result's plan, placed once per result (all
 *     member combinations have the same slot sizes) into the parts' slots
 *     and the talisman's armor slots;
 *   - weapon decorations: W(t) for each talisman member (members of one
 *     talisman class can differ on the weapon side), placed into the
 *     weapon's slots and that talisman's weapon slots.
 * It is a generator, so a caller that stops at the result cap never builds
 * the rest of a large class product.
 *
 * Every yielded build still goes through evaluateBuild before it is shown
 * (solver/index.js, ui/solver-client.js).
 *
 * Entry point:
 *   expandResult(result, problem, request, weaponFitter) -> yields {key, build}
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("solver/expand.js").
 */

import { placeDecos } from "./decofit.js";
import { weaponSide } from "./weapon-side.js";

/** @typedef {import('./prepare.js').Problem} Problem */
/** @typedef {import('./search.js').ClassResult} ClassResult */
/** @typedef {import('../types.js').Build} Build */
/** @typedef {import('../types.js').SearchRequest} SearchRequest */

/**
 * @template T
 * @param {T[][]} lists
 * @returns {Generator<T[]>}
 */
function* product(lists) {
  if (lists.some((list) => list.length === 0)) return;
  const index = lists.map(() => 0);
  for (;;) {
    yield index.map((i, n) => lists[n][i]);
    let n = lists.length - 1;
    while (n >= 0 && index[n] === lists[n].length - 1) index[n--] = 0;
    if (n < 0) return;
    index[n] += 1;
  }
}

/**
 * @param {ClassResult} result
 * @param {Problem} problem
 * @param {SearchRequest} request  the normalized request (prepare's output)
 * @param {{fit: (missing: number[], slots: number[]) => import('./decofit.js').FitPlan | null}} weaponFitter  over problem.weaponDecos
 * @returns {Generator<{key: string, build: Build}>}
 */
export function* expandResult(result, problem, request, weaponFitter) {
  const talismanClass = problem.talismans[result.talisman];
  const classes =
    result.fullSet === undefined ? result.classes.map((c, pos) => problem.parts[pos].classes[c]) : problem.fullSets[result.fullSet].classes;

  /** @type {import('./decofit.js').Slot[]} */
  const armorSlots = [];
  classes.forEach((c, pos) => c.slots.forEach((size, index) => armorSlots.push({ source: problem.parts[pos].part, index, size })));
  talismanClass.slots.forEach((size, index) => armorSlots.push({ source: "talismanArmor", index, size }));
  const armorPlaced = placeDecos(result.plan, problem.armorDecos, armorSlots);
  if (!armorPlaced) throw new Error("expand: armor plan does not fit its own slots (solver bug)");

  for (const member of talismanClass.members) {
    const side = weaponSide(request.weapon.skills, member.skills, request.weapon.slots, member.weaponSlots, problem.weaponSkills, weaponFitter);
    if (!side.plan) throw new Error(`expand: talisman ${member.key} fails the weapon side (solver bug)`);
    const weaponSlots = [
      ...request.weapon.slots.map((size, index) => ({ source: "weapon", index, size })),
      ...member.weaponSlots.map((size, index) => ({ source: "talismanWeapon", index, size })),
    ];
    const weaponPlaced = placeDecos(side.plan, problem.weaponDecos, weaponSlots);
    if (!weaponPlaced) throw new Error("expand: weapon plan does not fit its own slots (solver bug)");

    for (const pieces of product(classes.map((c) => c.members))) {
      /** @type {Partial<Record<import('../types.js').Part, string>>} */
      const armor = {};
      pieces.forEach((id, pos) => (armor[problem.parts[pos].part] = id));
      const key = [member.key, ...problem.dataParts.map((part) => armor[part])].join("|");
      /** @type {Build} */
      const build = {
        weapon: request.weapon,
        armor,
        talisman: member.input,
        decorations: { ...armorPlaced, ...weaponPlaced },
      };
      yield { key, build };
    }
  }
}
