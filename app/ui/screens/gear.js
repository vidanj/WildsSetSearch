// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * gear.js: the My gear screen: owned talismans, owned decorations, backup.
 *
 * UI edge. Searches set to "Mine" use what is here (core/request-form.js).
 *   Talismans    listed by their skills and slots (describe.js), with Edit
 *                and Delete; "Add talisman" opens components/talisman-editor.js
 *   Decorations  an owned count per decoration (0-99), with a find box that
 *                matches decoration or skill names in either language (so
 *                "adaptability" finds Adapt Jewel), a kind filter (all, armor, weapon)
 *                and "Only ones I own"; a count is saved when it is committed
 *                (Enter or leaving the field). Each skill shows how many
 *                copies max it ("5 for max"), and a decoration owned in
 *                that number is marked "Enough for max" (core/deco-stock.js);
 *                a two-skill decoration first marks each skill it already
 *                maxes. The marks update in place, so focus stays put.
 *   Backup       Export downloads a dated JSON file (core makeBackup);
 *                Import reads one (core readBackup) after a confirmation,
 *                replaces My gear, and says what was imported or skipped
 * Gear is only on this device, which the Backup section says plainly. A
 * change that could not be saved, and saved items the current game data
 * could not read (left out at load), are reported at the top of the screen.
 *
 * Entry point: renderGear(ctx) -> HTMLElement (a pane)
 *
 * Design: DOCS/PLAN.md §4 (My gear, export/import, enough-for-max marks),
 * DOCS/IMPLEMENTATION.md M3d and M3d-2.
 */

import { decorationStock } from "../../core/deco-stock.js";
import { createCompare, matches } from "../../core/text.js";
import { MAX_OWNED, makeBackup, nextTalismanId, readBackup } from "../../core/userdata.js";
import { plural } from "../../i18n/i18n.js";
import { APP_VERSION } from "../../version.js";
import { downloadJson, pickTextFile } from "../backup.js";
import { segmented, slotGlyphs } from "../components/controls.js";
import { openTalismanEditor } from "../components/talisman-editor.js";
import { describeTalisman } from "../describe.js";
import { h } from "../dom.js";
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
    const input = /** @type {HTMLInputElement} */ (
      h("input", {
        type: "number",
        class: "input input--count",
        min: 0,
        max: MAX_OWNED,
        step: 1,
        inputmode: "numeric",
        value: gear().decorations[deco.id] ?? 0,
        "aria-label": t("gear.ownedLabel", { decoration: decoName(deco.id) }),
        "aria-describedby": stockId,
        onchange: () => {
          const n = Math.min(MAX_OWNED, Math.max(0, Math.floor(Number(input.value) || 0)));
          input.value = String(n);
          renderStock(n);
          const decorations = { ...gear().decorations };
          if (n > 0) decorations[deco.id] = n;
          else delete decorations[deco.id];
          save({ ...gear(), decorations });
        },
      })
    );
    row.append(
      slotGlyphs([deco.size], slotLabel),
      h("span", { class: "gear-name" }, decoName(deco.id), h("span", { class: "deco-stock", id: stockId }, skillLine, enoughLine)),
      input,
    );
    renderStock(gear().decorations[deco.id] ?? 0);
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

  // Backup.
  const backupStatus = h("p", { class: "status", role: "status" });
  const exportGear = () => {
    const date = new Date().toISOString().slice(0, 10);
    const file = `wilds-set-search-backup-${date}.json`;
    downloadJson(file, makeBackup({ gear: gear(), appVersion: APP_VERSION, gameVersion: data.gameVersion, exportedAt: new Date().toISOString() }));
    backupStatus.textContent = t("gear.exported", { file });
  };
  const importGear = async () => {
    const text = await pickTextFile("application/json,.json");
    if (text === null) return;
    const read = readBackup(text, data);
    if (!read.ok) {
      backupStatus.textContent = t(`err.${read.code}`);
      return;
    }
    if (!confirm(t("gear.importConfirm"))) return;
    save(read.gear);
    renderDecorations();
    const parts = [
      t("gear.imported", {
        talismans: plural(t, locale, "gear.talismanCount", read.gear.talismans.length),
        decorations: plural(t, locale, "gear.decorationTotal", ownedTotal(read.gear.decorations)),
      }),
    ];
    if (read.skipped) parts.push(plural(t, locale, "gear.skipped", read.skipped));
    backupStatus.textContent = parts.join(" ");
  };

  const pane = h(
    "section",
    { class: "pane pane--narrow", "data-pane": "gear", "aria-labelledby": "title-gear" },
    h("h1", { class: "screen-title", id: "title-gear", tabindex: "-1" }, t("gear.title")),
    notice,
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
    h(
      "section",
      { class: "group", "aria-labelledby": "gear-backup" },
      h("h2", { class: "group-title", id: "gear-backup" }, t("gear.backup")),
      h("p", {}, t("gear.backupHelp")),
      h(
        "p",
        { class: "actions" },
        h("button", { type: "button", class: "button", onclick: exportGear }, t("gear.export")),
        h("button", { type: "button", class: "button", onclick: importGear }, t("gear.import")),
      ),
      backupStatus,
    ),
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
