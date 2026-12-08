// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * more-skills.js: the "Add more skills" panel above the results list.
 *
 * UI edge. After a search with results, one button asks the workers which
 * other skills (or one more level of a chosen skill) these sets could also
 * have (core/solver/more-skills.js). Skills that fit are listed by kind,
 * each with "Add", which puts it in the search form at that level; the
 * person then searches again. Skills the workers could not settle in time
 * are counted, never reported as impossible.
 *
 * The panel sits above the sets, so the list of skills that fit starts
 * closed (it can be long, and would push the sets down): a "Show the N
 * skills" button (aria-expanded, like a set's "Details") opens and closes
 * it. Each new check starts closed again.
 *
 * Entry point: renderMoreSkills(ctx) -> HTMLElement
 *
 * Design: DOCS/PLAN.md §3.8, DOCS/IMPLEMENTATION.md M3c.
 */

import { createCompare } from "../../core/text.js";
import { plural } from "../../i18n/i18n.js";
import { h } from "../dom.js";
import { bindToStore } from "../store.js";

const KINDS = /** @type {const} */ (["armor", "weapon", "set", "group"]);
const DONE = new Set(["complete", "truncated", "incomplete", "timeout", "cancelled"]);

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderMoreSkills(ctx) {
  const { t, locale, data, names, session } = ctx;
  const compare = createCompare(locale);
  const skillName = (/** @type {string} */ id) => names.skills[id]?.name ?? id;

  const run = /** @type {HTMLButtonElement} */ (h("button", { type: "button", class: "button", onclick: () => ctx.actions.findMoreSkills() }, t("more.run")));
  const status = h("p", { class: "meta", role: "status" });
  const list = h("div", { class: "more-list", id: "more-list", hidden: true });
  const toggle = /** @type {HTMLButtonElement} */ (
    h("button", { type: "button", class: "button more-toggle", "aria-expanded": "false", "aria-controls": "more-list", hidden: true })
  );
  let open = false;
  let fits = 0;
  const showList = () => {
    list.hidden = !open || fits === 0;
    toggle.hidden = fits === 0;
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.textContent = open ? t("more.hide") : plural(t, locale, "more.show", fits);
  };
  toggle.addEventListener("click", () => {
    open = !open;
    showList();
  });

  /** @param {import('../../core/solver/more-skills.js').MoreSkill} item */
  const option = (item) => {
    const label = item.level > 1 ? t("search.skillLevel", { skill: skillName(item.skill), level: item.level }) : skillName(item.skill);
    const added = (session.get().form.skills[item.skill] ?? 0) >= item.level;
    const add = () => {
      const form = session.get().form;
      ctx.actions.setForm({ ...form, skills: { ...form.skills, [item.skill]: item.level } });
    };
    return h(
      "li",
      { class: "more-item" },
      h("span", {}, label),
      added
        ? h("span", { class: "meta" }, t("more.added"))
        : h("button", { type: "button", class: "button button--small", "aria-label": t("more.add", { skill: label }), onclick: add }, t("more.addShort")),
    );
  };

  const refresh = () => {
    const { search, more } = session.get();
    const ready = DONE.has(search.status) && search.results.length > 0;
    section.hidden = !ready;
    run.disabled = more.status === "running";
    const yes = more.items.filter((/** @type {any} */ i) => i.status === "yes");
    const unknown = more.items.filter((/** @type {any} */ i) => i.status === "unknown").length;
    if (more.status === "idle" || more.status === "running") open = false; // each check starts closed
    fits = yes.length;
    showList();
    if (more.status === "idle") status.textContent = t("more.help");
    else if (more.status === "running") status.textContent = t("more.running");
    else {
      const parts = [yes.length ? plural(t, locale, "more.found", yes.length) : t("more.none")];
      if (unknown) parts.push(plural(t, locale, "more.unknown", unknown));
      if (more.status === "timeout") parts.push(t("more.timeout"));
      status.textContent = parts.join(" ");
    }
    list.replaceChildren(
      ...KINDS.map((kind) => {
        const items = yes
          .filter((/** @type {any} */ i) => data.byId.skills.get(i.skill)?.kind === kind)
          .sort((/** @type {any} */ a, /** @type {any} */ b) => compare(skillName(a.skill), skillName(b.skill)));
        if (!items.length) return null;
        return h("section", { class: "more-group" }, h("h4", { class: "detail-subtitle" }, t(`search.kinds.${kind}`)), h("ul", { class: "more-items" }, items.map(option)));
      }).filter(Boolean),
    );
  };

  const section = h(
    "section",
    { class: "group more-skills", "aria-labelledby": "more-title" },
    h("h2", { class: "group-title", id: "more-title" }, t("more.title")),
    status,
    h("div", { class: "actions" }, run, toggle),
    list,
  );
  refresh();
  bindToStore(section, session, refresh);
  return section;
}
