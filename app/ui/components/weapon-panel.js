// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * weapon-panel.js: the weapon for a search, picked from the list or entered by hand.
 *
 * UI edge. Two modes, both always built (switching only shows one):
 *   - from the list: weapon type, then the weapon (highest rarity first);
 *     its slots and skills are shown under it;
 *   - by hand: three slot pickers (none or size 1-3), up to two weapon skills
 *     with levels, and a Gogma Artian weapon's set and group bonuses, with
 *     the option that counts them. That option is off by default and says
 *     why: the mechanic is not confirmed in game (PLAN.md § Unverified
 *     mechanics).
 * Weapon-type names come from the UI strings ("weaponType.<slug>"): neither
 * data source carries them (PLAN.md § Data formats).
 *
 * Entry point: renderWeaponPanel(ctx) -> HTMLElement
 *
 * Design: DOCS/PLAN.md §4 (Weapon panel), DOCS/IMPLEMENTATION.md M3b.
 */

import { createCompare } from "../../core/text.js";
import { h } from "../dom.js";
import { segmented, selectField, setOptions, slotGlyphs } from "./controls.js";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderWeaponPanel(ctx) {
  const { t, data, names, locale, session } = ctx;
  const compare = createCompare(locale);
  const form = () => session.get().form;
  const setWeapon = (/** @type {Partial<import('../../core/request-form.js').SearchForm['weapon']>} */ changes) =>
    ctx.actions.setForm({ ...form(), weapon: { ...form().weapon, ...changes } });
  const skillName = (/** @type {string} */ id) => names.skills[id]?.name ?? id;
  const slotLabel = (/** @type {number} */ size) => t("search.slotSize", { size });

  // From the list.
  const typeName = (/** @type {string} */ type) => t(`weaponType.${type}`);
  const types = [...new Set(data.weapons.map((w) => w.type))].sort((a, b) => compare(typeName(a), typeName(b)));
  const weaponsOf = (/** @type {string} */ type) =>
    data.weapons
      .filter((w) => w.type === type)
      .sort((a, b) => b.rarity - a.rarity || compare(names.weapons[a.id] ?? a.id, names.weapons[b.id] ?? b.id));
  const initialType = form().weapon.type || types[0];
  const typePick = selectField({
    id: "weapon-type",
    label: t("search.weaponType"),
    value: initialType,
    options: types.map((type) => [type, typeName(type)]),
    onChange: (type) => {
      fillWeapons(type, "");
      setWeapon({ type, weaponId: null });
      showSummary();
    },
  });
  const weaponPick = selectField({
    id: "weapon-pick",
    label: t("search.weaponPick"),
    value: "",
    options: [],
    onChange: (id) => {
      setWeapon({ weaponId: id || null, type: typePick.select.value });
      showSummary();
    },
  });
  /** @param {string} type @param {string} value */
  function fillWeapons(type, value) {
    setOptions(
      weaponPick.select,
      [["", t("search.weaponNone")], ...weaponsOf(type).map((w) => /** @type {[string, string]} */ ([w.id, t("search.weaponOption", { name: names.weapons[w.id] ?? w.id, rarity: w.rarity })]))],
      value,
    );
  }
  fillWeapons(initialType, form().weapon.weaponId ?? "");

  const summary = h("dl", { class: "facts" });
  function showSummary() {
    const weapon = form().weapon.weaponId ? data.byId.weapons.get(/** @type {string} */ (form().weapon.weaponId)) : undefined;
    if (!weapon) {
      summary.replaceChildren();
      return;
    }
    summary.replaceChildren(
      h("dt", {}, t("search.slots")),
      h("dd", {}, weapon.slots.length ? slotGlyphs(weapon.slots, slotLabel) : t("search.noSlots")),
      h("dt", {}, t("search.weaponSkills")),
      h("dd", {}, weapon.skills.length ? weapon.skills.map(([id, level]) => t("search.skillLevel", { skill: skillName(id), level })).join(", ") : t("search.noSkills")),
    );
  }
  showSummary();
  const listPanel = h("div", { class: "subpanel" }, h("div", { class: "field-row" }, typePick.field, weaponPick.field), summary);

  // By hand.
  const slotOptions = /** @type {[string, string][]} */ ([
    ["0", t("search.slotEmpty")],
    ...Array.from({ length: data.limits.maxSlotSize }, (_, i) => [String(i + 1), slotLabel(i + 1)]),
  ]);
  const slotPickers = [0, 1, 2].map((i) =>
    selectField({
      id: `weapon-slot-${i}`,
      label: t("search.slotN", { n: i + 1 }),
      value: String(form().weapon.slots[i] ?? 0),
      options: slotOptions,
      onChange: (value) => {
        const slots = [...form().weapon.slots];
        slots[i] = Number(value);
        setWeapon({ slots });
      },
    }).field,
  );
  const weaponSkillOptions = /** @type {[string, string][]} */ ([
    ["", t("search.skillNone")],
    ...data.skills.filter((s) => s.kind === "weapon").sort((a, b) => compare(skillName(a.id), skillName(b.id))).map((s) => [s.id, skillName(s.id)]),
  ]);
  const skillRows = [0, 1].map((i) => {
    const current = form().weapon.skills[i] ?? ["", 1];
    const level = selectField({
      id: `weapon-skill-level-${i}`,
      label: t("search.levelShort"),
      value: String(current[1]),
      options: [],
      onChange: () => saveSkills(),
    });
    const skill = selectField({
      id: `weapon-skill-${i}`,
      label: t("search.weaponSkillN", { n: i + 1 }),
      value: current[0],
      options: weaponSkillOptions,
      onChange: (id) => {
        fillLevels(level.select, id, level.select.value);
        saveSkills();
      },
    });
    fillLevels(level.select, current[0], String(current[1]));
    return { skill: skill.select, level: level.select, row: h("div", { class: "field-row" }, skill.field, level.field) };
  });
  /** @param {HTMLSelectElement} select @param {string} skillId @param {string} value */
  function fillLevels(select, skillId, value) {
    const max = data.byId.skills.get(skillId)?.max ?? 1;
    setOptions(select, Array.from({ length: max }, (_, i) => /** @type {[string, string]} */ ([String(i + 1), String(i + 1)])), value);
    select.disabled = !skillId;
  }
  function saveSkills() {
    const seen = new Set();
    const skills = /** @type {[string, number][]} */ (
      skillRows
        .map(({ skill, level }) => [skill.value, Number(level.value)])
        .filter(([id]) => id && !seen.has(id) && seen.add(id))
    );
    setWeapon({ skills });
  }

  const setOptionsFor = (/** @type {'set' | 'group'} */ kind) =>
    /** @type {[string, string][]} */ ([
      ["", t("search.skillNone")],
      ...data.skills.filter((s) => s.kind === kind).sort((a, b) => compare(skillName(a.id), skillName(b.id))).map((s) => [s.id, skillName(s.id)]),
    ]);
  const gogmaSet = selectField({ id: "gogma-set", label: t("search.gogmaSet"), value: form().weapon.setSkill, options: setOptionsFor("set"), onChange: (id) => setWeapon({ setSkill: id }) });
  const gogmaGroup = selectField({ id: "gogma-group", label: t("search.gogmaGroup"), value: form().weapon.groupSkill, options: setOptionsFor("group"), onChange: (id) => setWeapon({ groupSkill: id }) });
  const gogmaCount = /** @type {HTMLInputElement} */ (
    h("input", {
      type: "checkbox",
      id: "gogma-count",
      checked: form().options.gogmaCountsAsPiece,
      onchange: () => ctx.actions.setForm({ ...form(), options: { gogmaCountsAsPiece: gogmaCount.checked } }),
    })
  );
  const customPanel = h(
    "div",
    { class: "subpanel" },
    h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, t("search.slots")), h("div", { class: "field-row" }, slotPickers)),
    skillRows.map((r) => r.row),
    h(
      "fieldset",
      { class: "field" },
      h("legend", { class: "field-label" }, t("search.gogma")),
      h("div", { class: "field-row" }, gogmaSet.field, gogmaGroup.field),
      h("p", { class: "check" }, gogmaCount, h("label", { for: "gogma-count" }, t("search.gogmaCount"))),
      h("p", { class: "meta" }, t("search.gogmaNote")),
    ),
  );

  const showMode = (/** @type {string} */ mode) => {
    listPanel.hidden = mode !== "list";
    customPanel.hidden = mode !== "custom";
  };
  showMode(form().weapon.mode);

  return h(
    "section",
    { class: "group", "aria-labelledby": "search-weapon" },
    h("h2", { class: "group-title", id: "search-weapon" }, t("search.weapon")),
    segmented({
      name: "weapon-mode",
      legend: t("search.weaponSource"),
      value: form().weapon.mode,
      options: [
        ["list", t("search.weaponList")],
        ["custom", t("search.weaponCustom")],
      ],
      onChange: (mode) => {
        showMode(mode);
        setWeapon({ mode: /** @type {'list' | 'custom'} */ (mode) });
      },
    }),
    listPanel,
    customPanel,
  );
}
