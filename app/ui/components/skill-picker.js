// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * skill-picker.js: choose skills and their levels (the Search screen's core).
 *
 * UI edge. Three parts:
 *   - the chosen skills, each with its level as a row of gems (the app's
 *     signature shape): real radio buttons, so arrow keys move the level;
 *     filled gems up to the chosen level; a remove button;
 *   - a "Find a skill" box: matches the name in either language, without
 *     accents (core/text.js), any word order;
 *   - every skill, grouped by kind and sorted for the current language;
 *     choosing one adds it at its max level and returns to the find box.
 * Level changes update the gems in place (no rebuild), so focus stays put.
 *
 * Entry point: renderSkillPicker(ctx) -> HTMLElement
 *
 * Design: DOCS/PLAN.md §4 (Search screen), DOCS/IMPLEMENTATION.md M3b.
 */

import { plural } from "../../i18n/i18n.js";
import { createCompare, matches } from "../../core/text.js";
import { h } from "../dom.js";
import { bindToStore } from "../store.js";

const KINDS = /** @type {const} */ (["armor", "weapon", "set", "group"]);

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderSkillPicker(ctx) {
  const { t, data, names, otherNames, locale, session } = ctx;
  const compare = createCompare(locale);
  const nameOf = (/** @type {string} */ id) => names.skills[id]?.name ?? id;
  const haystack = new Map(
    data.skills.map((s) => [s.id, [nameOf(s.id), ...otherNames.map((n) => n.skills?.[s.id]?.name ?? "")].join(" ")]),
  );
  const sorted = [...data.skills].sort((a, b) => compare(nameOf(a.id), nameOf(b.id)));

  /** @param {import('../../core/types.js').Skill} skill */
  const kindNote = (skill) =>
    skill.kind === "set" || skill.kind === "group"
      ? plural(t, locale, "search.kindPieces", skill.thresholds[(session.get().form.skills[skill.id] ?? skill.max) - 1] ?? skill.thresholds[0], { kind: t(`search.kind.${skill.kind}`) })
      : t(`search.kind.${skill.kind}`);

  const setSkills = (/** @type {Record<string, number>} */ skills) => ctx.actions.setForm({ ...session.get().form, skills });

  const chosen = h("ul", { class: "chosen" });
  const input = /** @type {HTMLInputElement} */ (
    h("input", { type: "search", id: "skill-find", class: "input", autocomplete: "off", spellcheck: "false", "aria-controls": "skill-browse" })
  );
  const browse = h("div", { class: "skill-browse", id: "skill-browse" });

  /** @param {string} id @param {number} level */
  function chosenRow(id, level) {
    const skill = /** @type {import('../../core/types.js').Skill} */ (data.byId.skills.get(id));
    const name = nameOf(id);
    const gems = h(
      "fieldset",
      { class: "gems" },
      h("legend", { class: "visually-hidden" }, t("search.levelOf", { skill: name })),
      Array.from({ length: skill.max }, (_, i) => {
        const value = i + 1;
        const inputId = `level-${id}-${value}`;
        return h(
          "span",
          { class: value <= level ? "gem is-filled" : "gem" },
          h("input", {
            type: "radio",
            name: `level-${id}`,
            id: inputId,
            value,
            checked: value === level,
            onchange: () => setSkills({ ...session.get().form.skills, [id]: value }),
          }),
          h("label", { for: inputId, title: t("search.level", { level: value }) }, h("span", { class: "visually-hidden" }, t("search.level", { level: value }))),
        );
      }),
    );
    const note = h("span", { class: "meta" }, kindNote(skill));
    const remove = () => {
      const next = { ...session.get().form.skills };
      delete next[id];
      setSkills(next);
      input.focus();
    };
    return h(
      "li",
      { class: "chosen-row", "data-skill": id },
      h("span", { class: "chosen-name" }, name, note),
      gems,
      h("button", { type: "button", class: "icon-button", "aria-label": t("search.remove", { skill: name }), title: t("search.remove", { skill: name }), onclick: remove }, "×"),
    );
  }

  /** @param {Record<string, number>} skills */
  function renderChosen(skills) {
    const ids = Object.keys(skills).sort((a, b) => compare(nameOf(a), nameOf(b)));
    chosen.replaceChildren(...(ids.length ? ids.map((id) => chosenRow(id, skills[id])) : [h("li", { class: "chosen-empty" }, t("search.chosenEmpty"))]));
  }

  /** Updates gem fills and notes in place after a level change. @param {Record<string, number>} skills */
  function refreshLevels(skills) {
    for (const row of chosen.querySelectorAll("[data-skill]")) {
      const id = /** @type {string} */ (row.getAttribute("data-skill"));
      row.querySelectorAll(".gem").forEach((gem, i) => gem.classList.toggle("is-filled", i + 1 <= skills[id]));
      const skill = data.byId.skills.get(id);
      const note = row.querySelector(".meta");
      if (skill && note) note.textContent = kindNote(skill);
    }
  }

  function renderBrowse() {
    const query = input.value;
    const picked = session.get().form.skills;
    const groups = KINDS.map((kind) => {
      const items = sorted.filter((s) => s.kind === kind && matches(/** @type {string} */ (haystack.get(s.id)), query));
      if (!items.length) return null;
      return h(
        "section",
        { class: "skill-group", "aria-labelledby": `kind-${kind}` },
        h("h3", { class: "skill-group-title", id: `kind-${kind}` }, t(`search.kinds.${kind}`)),
        h(
          "ul",
          { class: "skill-options" },
          items.map((s) => {
            const added = s.id in picked;
            return h(
              "li",
              {},
              h(
                "button",
                {
                  type: "button",
                  class: "skill-option",
                  "aria-disabled": added ? "true" : null,
                  onclick: () => {
                    if (s.id in session.get().form.skills) return;
                    setSkills({ ...session.get().form.skills, [s.id]: s.max });
                    input.focus();
                    input.select();
                  },
                },
                h("span", {}, nameOf(s.id)),
                h("span", { class: "meta" }, added ? t("search.added") : t("search.upTo", { max: s.max })),
              ),
            );
          }),
        ),
      );
    }).filter(Boolean);
    browse.replaceChildren(...(groups.length ? groups : [h("p", { class: "meta" }, t("search.noMatch", { query }))]));
  }

  input.addEventListener("input", renderBrowse);

  const section = h(
    "section",
    { class: "group", "aria-labelledby": "search-skills" },
    h("h2", { class: "group-title", id: "search-skills" }, t("search.skills")),
    chosen,
    h("div", { class: "field" }, h("label", { class: "field-label", for: "skill-find" }, t("search.findSkill")), input),
    browse,
  );

  let lastIds = "";
  const update = (/** @type {Record<string, number>} */ skills) => {
    const ids = Object.keys(skills).sort().join(",");
    if (ids !== lastIds) {
      lastIds = ids;
      renderChosen(skills);
      renderBrowse();
    } else {
      refreshLevels(skills);
    }
  };
  update(session.get().form.skills);
  bindToStore(section, session, (state) => update(state.form.skills));
  return section;
}
