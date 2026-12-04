// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * talisman-editor.js: the dialog to add or edit an owned talisman.
 *
 * UI edge. A native <dialog> with up to maxSkills skill rows (armor and
 * weapon skills, each with a level), maxArmorSlots armor slot pickers and
 * maxWeaponSlots weapon slot pickers, all from data.limits.talisman. Those
 * limits are not confirmed in the game yet, and the dialog says so. On save
 * the talisman is checked by core/user-gear.js; problems are listed in the
 * dialog (through i18n) and nothing is saved until they are fixed.
 *
 * Entry point: openTalismanEditor(ctx, talisman | null, onSave)
 *
 * Design: DOCS/PLAN.md §4 (My gear), DOCS/IMPLEMENTATION.md M3d.
 */

import { createCompare } from "../../core/text.js";
import { validateTalisman } from "../../core/user-gear.js";
import { h } from "../dom.js";
import { selectField, setOptions } from "./controls.js";

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {import('../../core/types.js').OwnedTalisman | null} existing
 * @param {(talisman: {skills: [string, number][], armorSlots: number[], weaponSlots: number[]}) => void} onSave
 */
export function openTalismanEditor(ctx, existing, onSave) {
  const { t, data, names, locale } = ctx;
  const limits = data.limits.talisman;
  const compare = createCompare(locale);
  const skillName = (/** @type {string} */ id) => names.skills[id]?.name ?? id;

  const skillOptions = /** @type {[string, string][]} */ ([
    ["", t("talisman.none")],
    ...data.skills.filter((s) => s.kind === "armor" || s.kind === "weapon").sort((a, b) => compare(skillName(a.id), skillName(b.id))).map((s) => [s.id, skillName(s.id)]),
  ]);
  const slotOptions = /** @type {[string, string][]} */ ([
    ["0", t("search.slotEmpty")],
    ...Array.from({ length: data.limits.maxSlotSize }, (_, i) => [String(i + 1), t("search.slotSize", { size: i + 1 })]),
  ]);

  const skillRows = Array.from({ length: limits.maxSkills }, (_, i) => {
    const [skillId, level] = existing?.skills[i] ?? ["", 1];
    const levelPick = selectField({ id: `talisman-level-${i}`, label: t("search.levelShort"), value: String(level), options: [], onChange: () => {} });
    const fill = (/** @type {string} */ id, /** @type {string} */ value) => {
      const max = data.byId.skills.get(id)?.max ?? 1;
      setOptions(levelPick.select, Array.from({ length: max }, (_, n) => /** @type {[string, string]} */ ([String(n + 1), String(n + 1)])), value);
      levelPick.select.disabled = !id;
    };
    const skillPick = selectField({
      id: `talisman-skill-${i}`,
      label: t("talisman.skillN", { n: i + 1 }),
      value: skillId,
      options: skillOptions,
      onChange: (id) => fill(id, levelPick.select.value),
    });
    fill(skillId, String(level));
    return { skill: skillPick.select, level: levelPick.select, row: h("div", { class: "field-row" }, skillPick.field, levelPick.field) };
  });
  /** @param {number} count @param {number[]} current @param {string} prefix */
  const slotPickers = (count, current, prefix) =>
    Array.from({ length: count }, (_, i) =>
      selectField({ id: `${prefix}-${i}`, label: t("search.slotN", { n: i + 1 }), value: String(current[i] ?? 0), options: slotOptions, onChange: () => {} }),
    );
  const armorPickers = slotPickers(limits.maxArmorSlots, existing?.armorSlots ?? [], "talisman-armor");
  const weaponPickers = slotPickers(limits.maxWeaponSlots, existing?.weaponSlots ?? [], "talisman-weapon");

  const errors = h("ul", { class: "errors", role: "alert" });

  const read = () => ({
    skills: /** @type {[string, number][]} */ (skillRows.filter((r) => r.skill.value).map((r) => [r.skill.value, Number(r.level.value)])),
    armorSlots: armorPickers.map((p) => Number(p.select.value)).filter((s) => s > 0).sort((a, b) => b - a),
    weaponSlots: weaponPickers.map((p) => Number(p.select.value)).filter((s) => s > 0).sort((a, b) => b - a),
  });

  const save = (/** @type {Event} */ event) => {
    event.preventDefault();
    const talisman = read();
    const issues = validateTalisman(talisman, data);
    if (issues.length) {
      errors.replaceChildren(
        ...issues.map((issue) => {
          const params = { ...issue.params };
          if (typeof params.skill === "string") params.skill = skillName(params.skill);
          return h("li", {}, t(`err.${issue.code}`, params));
        }),
      );
      return;
    }
    onSave(talisman);
    dialog.close();
  };

  const dialog = /** @type {HTMLDialogElement} */ (
    h(
      "dialog",
      { class: "dialog", "aria-labelledby": "talisman-title" },
      h(
        "form",
        { class: "dialog-body", onsubmit: save },
        h("h2", { class: "group-title", id: "talisman-title" }, t(existing ? "talisman.titleEdit" : "talisman.titleNew")),
        limits.verified ? null : h("p", { class: "meta" }, t("talisman.unverified")),
        skillRows.map((r) => r.row),
        h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, t("gear.armorSlots")), h("div", { class: "field-row" }, armorPickers.map((p) => p.field))),
        weaponPickers.length
          ? h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, t("gear.weaponSlots")), h("div", { class: "field-row" }, weaponPickers.map((p) => p.field)))
          : null,
        errors,
        h(
          "div",
          { class: "dialog-actions" },
          h("button", { type: "button", class: "button", onclick: () => dialog.close() }, t("talisman.cancel")),
          h("button", { type: "submit", class: "button button--primary" }, t("talisman.save")),
        ),
      ),
    )
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
