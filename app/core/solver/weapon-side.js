// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * weapon-side.js: W(t), the exact weapon-side check for one talisman.
 *
 * Pure. Armor never carries weapon skills and weapon decorations only fit
 * weapon slots (both asserted by the pipeline and the loader), so once the
 * talisman t is fixed, the requested weapon skills depend only on:
 *   the weapon's own skills + t's weapon skills + weapon decorations placed
 *   in the weapon's slots and t's weapon slots.
 * W(t) fits weapon decorations into those slots to cover what is still
 * missing (decofit.js; the fitter caches by (missing, slots), so talismans
 * with the same weapon side share the work). A talisman that fails W(t) can
 * never be part of an answer, whatever the armor.
 *
 * This replaces PLAN.md §3.2's first draft ("weapon first, leftover to the
 * talisman"), which is not exact when decorations give two skills.
 *
 * Entry point:
 *   weaponSide(weaponSkills, talismanSkills, weaponSlots, talismanSlots, wanted, fitter)
 *     -> {missing, slots, plan}   plan is null when W(t) fails
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Exact split by talisman").
 */

/** @typedef {import('./decofit.js').FitPlan} FitPlan */

/**
 * @param {[string, number][]} weaponSkills  the weapon's own skills
 * @param {[string, number][]} talismanSkills  the talisman's skills (weapon ones count here)
 * @param {number[]} weaponSlots
 * @param {number[]} talismanSlots  the talisman's weapon slots
 * @param {{id: string, need: number}[]} wanted  requested weapon skills and levels
 * @param {{fit: (missing: number[], slots: number[]) => FitPlan | null}} fitter  over weapon decorations, points in `wanted` order
 * @returns {{missing: number[], slots: number[], plan: FitPlan | null}}
 */
export function weaponSide(weaponSkills, talismanSkills, weaponSlots, talismanSlots, wanted, fitter) {
  const missing = wanted.map(({ id, need }) => {
    let have = 0;
    for (const [skill, level] of weaponSkills) if (skill === id) have += level;
    for (const [skill, level] of talismanSkills) if (skill === id) have += level;
    return Math.max(0, need - have);
  });
  const slots = [...weaponSlots, ...talismanSlots];
  return { missing, slots, plan: fitter.fit(missing, slots) };
}
