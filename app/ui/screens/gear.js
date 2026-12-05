// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * gear.js: the My gear screen: owned talismans and owned decorations.
 *
 * UI edge. Searches set to "Mine" use what is here (core/request-form.js).
 *   Talismans    listed by their skills and slots (describe.js), with Edit
 *                and Delete; "Add talisman" opens components/talisman-editor.js
 *   Decorations  an owned count per decoration (0-99), with a find box that
 *                matches decoration or skill names in either language (so
 *                "adaptability" finds Adapt Jewel), a kind filter (all, armor, weapon)
 *                and "Only ones I own"; a count is saved when it is typed
 *                and committed (Enter or leaving the field) or changed by
 *                one with the − / + buttons beside it (the browser's own
 *                number arrows are hidden). Each skill shows how many
 *                copies max it ("5 for max"), and a decoration owned in
 *                that number is marked "Enough for max" (core/deco-stock.js);
 *                a two-skill decoration first marks each skill it already
 *                maxes. The marks update in place, so focus stays put.
 * Gear is only on this device; a link at the end leads to Backup in
 * Settings (components/backup-panel.js), and a reminder line at the top
 * shows while there are changes not yet in a backup
 * (components/backup-reminder.js). A change that could not be saved,
 * and saved items the current game data could not read (left out at load),
 * are reported at the top of the screen.
 *
 * Entry point: renderGear(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (My gear, export/import, enough-for-max marks),
 * DOCS/IMPLEMENTATION.md M3d and M3d-2.
 */

import { decorationStock } from "../../core/deco-stock.js";
import { createCompare, matches } from "../../core/text.js";
import { MAX_OWNED, clampOwned, nextTalismanId } from "../../core/userdata.js";
import { plural } from "../../i18n/i18n.js";
import { segmented, slotGlyphs } from "../components/controls.js";
import { renderBackupReminder } from "../components/backup-reminder.js";
import { openTalismanEditor } from "../components/talisman-editor.js";
import { describeTalisman } from "../describe.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { hrefFor } from "../router.js";
import { bindToStore } from "../store.js";

/** @param {import('../shell.js').ScreenContext} ctx */
export function renderGear(ctx) {
  const { t, data, names, otherNames, locale, session } = ctx;
  const compare = createCompare(locale);
  const gear = () => ctx.gear();
  const slotLabel = (/** @type {number} */ size) => t("search.slotSize", { size });
  const notice = h("p", { class: "status", role: "status" });
  let saveFailed = false;
  const renderNotice = () => {
    const skipped = session.get().gearSkipped;
    notice.textContent = saveFailed ? t("gear.notSaved") : skipped ? plural(t, locale, "gear.skippedOnLoad", skipped) : "";
  };
  /** @param {import('../shell.js').Gear} next */
  const save = (next) => {
    saveFailed = !ctx.actions.setGear(next);
    renderNotice();
  };

  // Talismans.
  const talismanList = h("ul", { class: "gear-list" });
  function renderTalismans() {
    const list = gear().talismans;
    talismanList.replaceChildren(
      ...(list.length
        ? list.map((talisman) => {
            const label = describeTalisman(talisman, ctx);
            return h(
              "li",
              { class: "gear-row" },
              h(
                "span",
                { class: "gear-name" },
                label,
                h(
                  "span",
                  { class: "gear-slots" },
                  talisman.armorSlots.length ? h("span", { class: "meta" }, t("gear.armorSlots"), " ", slotGlyphs(talisman.armorSlots, slotLabel)) : null,
                  talisman.weaponSlots.length ? h("span", { class: "meta" }, t("gear.weaponSlots"), " ", slotGlyphs(talisman.weaponSlots, slotLabel)) : null,
                ),
              ),
              h(
                "span",
                { class: "actions" },
                h("button", { type: "button", class: "button button--small", "aria-label": t("gear.editLabel", { talisman: label }), onclick: () => edit(talisman) }, t("gear.edit")),
                h("button", { type: "button", class: "button button--small button--danger", "aria-label": t("gear.deleteLabel", { talisman: label }), onclick: () => remove(talisman.id) }, t("gear.delete")),
              ),
            );
          })
        : [h("li", { class: "chosen-empty" }, t("gear.talismansEmpty"))]),
    );
  }
  /** @param {import('../../core/types.js').OwnedTalisman} talisman */
  const edit = (talisman) =>
    openTalismanEditor(ctx, talisman, (changed) =>
      save({ ...gear(), talismans: gear().talismans.map((x) => (x.id === talisman.id ? { id: x.id, ...changed } : x)) }),
    );
  const add = () => openTalismanEditor(ctx, null, (created) => save({ ...gear(), talismans: [...gear().talismans, { id: nextTalismanId(gear().talismans), ...created }] }));
  const remove = (/** @type {string} */ id) => {
    if (confirm(t("gear.deleteConfirm"))) save({ ...gear(), talismans: gear().talismans.filter((x) => x.id !== id) });
  };

  // Decorations.
  const decoName = (/** @type {string} */ id) => names.decorations[id] ?? id;
  // What the find box looks in: the decoration's names and its skills' names, every language.
  const searchText = new Map(
    data.decorations.map((d) => [
      d.id,
      [decoName(d.id), ...otherNames.map((n) => n.decorations?.[d.id] ?? ""), ...d.skills.flatMap(([id]) => [names, ...otherNames].map((n) => n.skills?.[id]?.name ?? ""))].join(" "),
    ]),
  );
  const sortedDecos = [...data.decorations].sort((a, b) => a.size - b.size || compare(decoName(a.id), decoName(b.id)));
  let kind = "all";
  const find = /** @type {HTMLInputElement} */ (h("input", { type: "search", id: "deco-find", class: "input", autocomplete: "off", spellcheck: "false" }));
  const ownedOnly = /** @type {HTMLInputElement} */ (h("input", { type: "checkbox", id: "deco-owned" }));
  const decoList = h("ul", { class: "deco-list" });
  const decoTotal = h("p", { class: "meta" });
  const skillName = (/** @type {string} */ id) => names.skills[id]?.name ?? id;
  const gemMark = () => h("span", { class: "gem-mark", "aria-hidden": "true" });
  /** @param {import('../../core/types.js').Decoration} deco */
  const decoRow = (deco) => {
    const stockId = `deco-stock-${deco.id}`;
    const skillLine = h("span", { class: "meta" });
    const enoughLine = h("span", { class: "deco-enough", "aria-live": "polite" });
    const row = h("li", { class: "deco-row" });
    const renderStock = (/** @type {number} */ owned) => {
      const stock = decorationStock(deco, owned, data);
      row.classList.toggle("is-enough", stock.enough);
      skillLine.replaceChildren(
        ...stock.skills.map((s, i) =>
          h(
            "span",
            {},
            i > 0 ? ", " : null,
            s.covered && !stock.enough ? gemMark() : null,
            t(s.covered ? "gear.skillMaxed" : "gear.skillForMax", { skill: skillName(s.skill), level: s.level, count: s.forMax }),
          ),
        ),
      );
      enoughLine.replaceChildren(...(stock.enough ? [gemMark(), t("gear.enough")] : []));
    };
    const name = decoName(deco.id);
    const input = /** @type {HTMLInputElement} */ (
      h("input", {
        type: "number",
        class: "input input--count",
        min: 0,
        max: MAX_OWNED,
        step: 1,
        inputmode: "numeric",
        value: gear().decorations[deco.id] ?? 0,
        "aria-label": t("gear.ownedLabel", { decoration: name }),
        "aria-describedby": stockId,
        onchange: () => commit(Number(input.value), false),
      })
    );
    // The new count after a − / + tap, for screen readers (focus stays on the button).
    const spoken = h("span", { class: "visually-hidden", "aria-live": "polite" });
    // A step button stays focusable at the limit (aria-disabled, not
    // disabled), so keyboard focus is not lost when the count reaches 0 or 99.
    const stepButton = (/** @type {number} */ delta, /** @type {string} */ label, /** @type {'plus' | 'minus'} */ glyph) =>
      /** @type {HTMLButtonElement} */ (
        h("button", { type: "button", class: "button stepper-button", "aria-label": label, title: label, onclick: () => commit(clampOwned(Number(input.value)) + delta, true) }, icon(glyph))
      );
    const less = stepButton(-1, t("gear.oneLess", { decoration: name }), "minus");
    const more = stepButton(1, t("gear.oneMore", { decoration: name }), "plus");
    const renderSteps = (/** @type {number} */ n) => {
      less.setAttribute("aria-disabled", String(n <= 0));
      more.setAttribute("aria-disabled", String(n >= MAX_OWNED));
    };
    /**
     * Saves a typed or stepped count and updates the row in place. An
     * unchanged count (a tap at the limit, the same number typed again) is
     * not saved again.
     * @param {number} value
     * @param {boolean} stepped
     */
    const commit = (value, stepped) => {
      const n = clampOwned(value);
      input.value = String(n);
      renderStock(n);
      renderSteps(n);
      if (stepped) spoken.textContent = new Intl.NumberFormat(locale).format(n);
      if ((gear().decorations[deco.id] ?? 0) === n) return;
      const decorations = { ...gear().decorations };
      if (n > 0) decorations[deco.id] = n;
      else delete decorations[deco.id];
      save({ ...gear(), decorations });
    };
    row.append(
      slotGlyphs([deco.size], slotLabel),
      h("span", { class: "gear-name" }, name, h("span", { class: "deco-stock", id: stockId }, skillLine, enoughLine)),
      h("span", { class: "stepper" }, less, input, more, spoken),
    );
    const owned = gear().decorations[deco.id] ?? 0;
    renderStock(owned);
    renderSteps(owned);
    return row;
  };
  function renderDecorations() {
    const owned = gear().decorations;
    const shown = sortedDecos.filter(
      (d) => (kind === "all" || d.kind === kind) && (!ownedOnly.checked || (owned[d.id] ?? 0) > 0) && matches(searchText.get(d.id) ?? "", find.value),
    );
    const empty = find.value.trim() ? t("gear.noDecoMatch", { query: find.value.trim() }) : t("gear.noDecoOwned");
    decoList.replaceChildren(...(shown.length ? shown.map(decoRow) : [h("li", { class: "meta" }, empty)]));
  }
  const ownedTotal = (/** @type {Record<string, number>} */ counts) => Object.values(counts).reduce((a, b) => a + b, 0);
  const renderTotal = () => {
    decoTotal.textContent = plural(t, locale, "gear.decoCount", ownedTotal(gear().decorations));
  };
  find.addEventListener("input", renderDecorations);
  ownedOnly.addEventListener("change", renderDecorations);

  const pane = h(
    "section",
    { class: "pane pane--narrow", "data-pane": "gear", "aria-labelledby": "title-gear" },
    h("h1", { class: "screen-title", id: "title-gear", tabindex: "-1" }, t("gear.title")),
    notice,
    renderBackupReminder(ctx),
    h(
      "section",
      { class: "group", "aria-labelledby": "gear-talismans" },
      h("h2", { class: "group-title", id: "gear-talismans" }, t("gear.talismans")),
      talismanList,
      h("p", {}, h("button", { type: "button", class: "button button--primary", onclick: add }, t("gear.addTalisman"))),
    ),
    h(
      "section",
      { class: "group", "aria-labelledby": "gear-decorations" },
      h("h2", { class: "group-title", id: "gear-decorations" }, t("gear.decorations")),
      h("p", { class: "meta" }, t("gear.decoHelp")),
      decoTotal,
      h("div", { class: "field" }, h("label", { class: "field-label", for: "deco-find" }, t("gear.findDeco")), find),
      segmented({
        name: "deco-kind",
        legend: t("gear.decoKind"),
        value: kind,
        options: [
          ["all", t("gear.decoAll")],
          ["armor", t("gear.decoArmor")],
          ["weapon", t("gear.decoWeapon")],
        ],
        onChange: (value) => {
          kind = value;
          renderDecorations();
        },
      }),
      h("p", { class: "check" }, ownedOnly, h("label", { for: "deco-owned" }, t("gear.ownedOnly"))),
      decoList,
    ),
    h("p", { class: "meta" }, h("a", { href: hrefFor("settings") }, t("backup.pointer"))),
  );

  renderNotice();
  renderTalismans();
  renderDecorations();
  renderTotal();
  let lastTalismans = gear().talismans;
  bindToStore(pane, session, () => {
    if (gear().talismans !== lastTalismans) {
      lastTalismans = gear().talismans;
      renderTalismans();
    }
    renderTotal();
    renderNotice();
  });
  return pane;
}
