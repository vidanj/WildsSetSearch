// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * search.js: the Search screen.
 *
 * UI edge. Assembles the form: skills (components/skill-picker.js), weapon
 * (components/weapon-panel.js), talisman and decoration sources, armor
 * rarity, and piece rules (components/piece-rules.js). Every change goes
 * through ctx.actions.setForm (saved on the device). A sticky action bar
 * holds "Search sets" (disabled until a skill is chosen), Cancel while a
 * search runs, "Save search" (asks for a name, components/name-dialog.js,
 * and keeps the form for the Saved screen), and the live status
 * (search-status.js). On narrow screens a new search opens the Results
 * tab, where the sets appear.
 *
 * Entry point: renderSearch(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (Search screen, Saved), DOCS/IMPLEMENTATION.md M3b, M3e.
 */

import { nextId } from "../../core/saved.js";
import { plural } from "../../i18n/i18n.js";
import { segmented, selectField } from "../components/controls.js";
import { openNameDialog } from "../components/name-dialog.js";
import { countRules, openPieceRules } from "../components/piece-rules.js";
import { renderSkillPicker } from "../components/skill-picker.js";
import { renderWeaponPanel } from "../components/weapon-panel.js";
import { describeSearch } from "../describe.js";
import { h } from "../dom.js";
import { hrefFor } from "../router.js";
import { statusText } from "../search-status.js";
import { bindToStore } from "../store.js";

const NARROW = "(max-width: 899.98px)";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderSearch(ctx) {
  const { t, locale, session } = ctx;
  const form = () => session.get().form;
  const setForm = (/** @type {Partial<import('../../core/request-form.js').SearchForm>} */ changes) => ctx.actions.setForm({ ...form(), ...changes });
  const gear = ctx.gear();

  const talismans = segmented({
    name: "talisman-mode",
    legend: t("search.talisman"),
    value: form().talismans,
    options: [
      ["none", t("search.talismanNone")],
      ["craftable", t("search.talismanCraftable")],
      ["mine", t("search.talismanMine")],
      ["both", t("search.talismanBoth")],
    ],
    onChange: (mode) => setForm({ talismans: /** @type {any} */ (mode) }),
    hint: h("p", { class: "meta" }, plural(t, locale, "search.talismanMineCount", gear.talismans.length)),
  });
  const decorations = segmented({
    name: "decoration-mode",
    legend: t("search.decorations"),
    value: form().decorations,
    options: [
      ["all", t("search.decoAll")],
      ["mine", t("search.decoMine")],
      ["none", t("search.decoNone")],
    ],
    onChange: (mode) => setForm({ decorations: /** @type {any} */ (mode) }),
    hint: h("p", { class: "meta" }, plural(t, locale, "search.decoMineCount", Object.values(gear.decorations).reduce((a, b) => a + b, 0))),
  });

  const rarities = /** @type {[string, string][]} */ (Array.from({ length: 8 }, (_, i) => [String(i + 1), String(i + 1)]));
  const rarityMin = selectField({
    id: "rarity-min",
    label: t("search.rarityMin"),
    value: String(form().filters.minRarity),
    options: rarities,
    onChange: (value) => {
      const minRarity = Number(value);
      const maxRarity = Math.max(minRarity, form().filters.maxRarity);
      rarityMax.select.value = String(maxRarity);
      setForm({ filters: { ...form().filters, minRarity, maxRarity } });
    },
  });
  const rarityMax = selectField({
    id: "rarity-max",
    label: t("search.rarityMax"),
    value: String(form().filters.maxRarity),
    options: rarities,
    onChange: (value) => {
      const maxRarity = Number(value);
      const minRarity = Math.min(maxRarity, form().filters.minRarity);
      rarityMin.select.value = String(minRarity);
      setForm({ filters: { ...form().filters, minRarity, maxRarity } });
    },
  });
  const rulesButton = h("button", { type: "button", class: "button", onclick: () => openPieceRules(ctx) });

  const runButton = /** @type {HTMLButtonElement} */ (
    h(
      "button",
      {
        type: "button",
        class: "button button--primary",
        onclick: () => {
          ctx.actions.runSearch();
          if (matchMedia(NARROW).matches) location.hash = hrefFor("results");
        },
      },
      t("search.run"),
    )
  );
  const cancelButton = h("button", { type: "button", class: "button", hidden: true, onclick: () => ctx.actions.cancelSearch() }, t("search.cancel"));
  const saveStatus = h("p", { class: "meta", role: "status" });
  const saveButton = /** @type {HTMLButtonElement} */ (
    h(
      "button",
      {
        type: "button",
        class: "button",
        onclick: () => {
          const snapshot = structuredClone(form());
          const suggested = describeSearch(snapshot, ctx);
          openNameDialog(ctx, {
            title: t("saved.saveSearchTitle"),
            value: suggested,
            fallback: suggested,
            onSave: (name) => {
              const saved = session.get().saved;
              const search = { id: nextId(saved.searches, "s"), name, form: snapshot };
              const ok = ctx.actions.setSaved({ ...saved, searches: [...saved.searches, search] });
              saveStatus.textContent = ok ? t("search.savedAs", { name }) : t("saved.notSaved");
              savedForm = form();
            },
          });
        },
      },
      t("search.saveSearch"),
    )
  );
  /** The form the save message is about; any edit clears the message. */
  let savedForm = form();
  const status = h("p", { class: "status", role: "status" });

  const pane = h(
    "section",
    { class: "pane", "data-pane": "search", "aria-labelledby": "title-search" },
    h("h1", { class: "screen-title", id: "title-search", tabindex: "-1" }, t("search.title")),
    renderSkillPicker(ctx),
    renderWeaponPanel(ctx),
    h("section", { class: "group", "aria-labelledby": "search-sources" }, h("h2", { class: "group-title", id: "search-sources" }, t("search.sources")), talismans, decorations),
    h(
      "section",
      { class: "group", "aria-labelledby": "search-filters" },
      h("h2", { class: "group-title", id: "search-filters" }, t("search.filters")),
      h("div", { class: "field-row" }, rarityMin.field, rarityMax.field),
      h("p", {}, rulesButton),
    ),
    h("div", { class: "search-actions" }, h("div", { class: "actions" }, runButton, cancelButton, saveButton), status, saveStatus),
  );

  const refresh = () => {
    const state = session.get();
    const hasSkills = Object.keys(state.form.skills).length > 0;
    const running = state.search.status === "running";
    runButton.disabled = !hasSkills;
    saveButton.disabled = !hasSkills;
    cancelButton.hidden = !running;
    if (state.form !== savedForm) {
      savedForm = state.form;
      saveStatus.textContent = "";
    }
    status.textContent = hasSkills || state.search.status !== "idle" ? statusText(t, locale, state.search) : t("search.needSkill");
    const rules = countRules(state.form.filters);
    rulesButton.textContent = rules ? t("search.choosePiecesWith", { rules: plural(t, locale, "pieces.rules", rules) }) : t("search.choosePieces");
  };
  refresh();
  bindToStore(pane, session, refresh);
  return pane;
}
