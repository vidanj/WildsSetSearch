// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * result-row.js: one armor set in the Results list, and its detail.
 *
 * UI edge. The row shows what tells sets apart at a glance: the five
 * pieces, the talisman, defense, free slots, and the value of the current
 * sort when it is something else (a resistance, rarity, extra skills).
 * "Details" expands the row in place (a disclosure button with
 * aria-expanded) to show:
 *   - skills: the requested ones first, then extra ones, each with its level
 *     as gems; set and group bonuses say how many pieces count toward them;
 *     points above a skill's max are noted;
 *   - decorations by slot, for the weapon, every armor piece and the
 *     talisman (empty slots included);
 *   - defense (base and max) and every resistance.
 * Everything shown comes from the result's evaluateBuild check, so the row
 * never shows numbers the independent check did not produce.
 *
 * Optional extras let the Saved screen use the same row: a title (the
 * saved name), a notice (a warning), buttons always shown under the stats
 * (`actions`), and buttons at the end of the detail (`detailActions`, used
 * by Results for "Save set").
 *
 * Entry point: renderResultRow(ctx, result, {sortKey, requested, expanded, onToggle, index, ...extras}) -> HTMLElement
 *
 * Design: DOCS/PLAN.md §3.6, §4 (Results, Saved), DOCS/IMPLEMENTATION.md M3c, M3e.
 */

import { plural } from "../../i18n/i18n.js";
import { sortValue } from "../../core/sort.js";
import { describeTalisman } from "../describe.js";
import { h } from "../dom.js";
import { slotGlyphs } from "./controls.js";

const SOURCE_ORDER = ["weapon", "talismanWeapon", "head", "chest", "arms", "waist", "legs", "talismanArmor"];

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {import('../../core/sort.js').CheckedResult} result
 * @param {{
 *   sortKey: import('../../core/sort.js').SortKey, requested: Record<string, number>, expanded: boolean, onToggle: (open: boolean) => void, index: number,
 *   title?: string, notice?: HTMLElement | null, actions?: HTMLElement[], detailActions?: HTMLElement[],
 * }} options
 */
export function renderResultRow(ctx, result, { sortKey, requested, expanded, onToggle, index, title, notice = null, actions = [], detailActions = [] }) {
  const { t, locale, data, names } = ctx;
  const number = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const { build, evaluation } = result;
  const slotLabel = (/** @type {number} */ size) => t("search.slotSize", { size });

  const talisman = build.talisman;
  const talismanName = !talisman
    ? t("result.noTalisman")
    : "charm" in talisman
      ? names.charms[talisman.charm] ?? talisman.charm
      : t("result.myTalisman", { summary: describeTalisman(talisman.user, ctx) });

  const pieces = h(
    "ul",
    { class: "result-pieces" },
    data.limits.parts.map((part) => {
      const id = /** @type {string} */ (build.armor[part]);
      return h("li", {}, h("span", { class: "visually-hidden" }, `${t(`part.${part}`)}: `), names.armor[id] ?? id);
    }),
  );

  const spare = [...evaluation.spareSlots.armor, ...evaluation.spareSlots.weapon].sort((a, b) => b - a);
  const stats = h(
    "dl",
    { class: "result-stats" },
    h("div", {}, h("dt", {}, t("result.defense")), h("dd", {}, t("result.defenseValue", { base: number.format(evaluation.defense.base), max: number.format(evaluation.defense.max) }))),
    h("div", {}, h("dt", {}, t("result.spare")), h("dd", {}, spare.length ? slotGlyphs(spare, slotLabel) : t("result.noSpare"))),
    h("div", {}, h("dt", {}, t("result.talisman")), h("dd", {}, talismanName)),
    sortedStat(),
  );

  /** The current sort's value, when the row does not already show it. */
  function sortedStat() {
    if (sortKey === "defense-max" || sortKey === "defense" || sortKey === "spare-slots") return null;
    const value = sortValue(result, sortKey, data, requested);
    const shown = sortKey === "rarity" ? number.format(-value) : sortKey === "extra-skills" ? number.format(value) : signed.format(value);
    return h("div", {}, h("dt", {}, t(`result.stat.${sortKey}`)), h("dd", {}, shown));
  }

  const detailId = `result-detail-${index}`;
  const toggle = /** @type {HTMLButtonElement} */ (
    h("button", { type: "button", class: "button result-toggle", "aria-expanded": expanded ? "true" : "false", "aria-controls": detailId }, t("result.details"))
  );
  const detail = h("div", { class: "result-detail", id: detailId, hidden: !expanded });
  let built = false;
  const open = (/** @type {boolean} */ show) => {
    if (show && !built) {
      detail.replaceChildren(...renderDetail(ctx, result, requested), ...(detailActions.length ? [h("div", { class: "actions" }, detailActions)] : []));
      built = true;
    }
    detail.hidden = !show;
    toggle.setAttribute("aria-expanded", show ? "true" : "false");
  };
  toggle.addEventListener("click", () => {
    const show = toggle.getAttribute("aria-expanded") !== "true";
    open(show);
    onToggle(show);
  });
  if (expanded) open(true);

  return h(
    "li",
    { class: "result" },
    title ? h("h3", { class: "result-title" }, title) : null,
    notice,
    h("div", { class: "result-head" }, pieces, toggle),
    stats,
    actions.length ? h("div", { class: "actions" }, actions) : null,
    detail,
  );
}

/**
 * @param {import('../shell.js').ScreenContext} ctx
 * @param {import('../../core/sort.js').CheckedResult} result
 * @param {Record<string, number>} requested
 * @returns {HTMLElement[]}
 */
function renderDetail(ctx, result, requested) {
  const { t, locale, data, names } = ctx;
  const number = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero" });
  const { build, evaluation } = result;
  const skillName = (/** @type {string} */ id) => names.skills[id]?.name ?? id;

  /** @param {string} id */
  const skillRow = (id) => {
    const skill = /** @type {import('../../core/types.js').Skill} */ (data.byId.skills.get(id));
    const { points, level } = evaluation.skills[id] ?? { points: 0, level: 0 };
    const note =
      skill.kind === "set" || skill.kind === "group"
        ? plural(t, locale, "result.pieces", points)
        : points > skill.max
          ? t("result.overMax", { points: number.format(points), max: number.format(skill.max) })
          : "";
    return h(
      "li",
      { class: "detail-skill" },
      h("span", {}, skillName(id), note ? h("span", { class: "meta" }, note) : null),
      h(
        "span",
        { class: "gems gems--static", role: "img", "aria-label": t("result.levelOf", { level, max: skill.max }) },
        Array.from({ length: skill.max }, (_, i) => h("span", { class: i < level ? "gem is-filled" : "gem" }, h("span", { class: "gem-shape" }))),
      ),
    );
  };

  const requestedIds = Object.keys(requested).sort((a, b) => skillName(a).localeCompare(skillName(b), locale));
  const extraIds = Object.keys(evaluation.skills)
    .filter((id) => !(id in requested) && evaluation.skills[id].level > 0)
    .sort((a, b) => skillName(a).localeCompare(skillName(b), locale));

  const sourceLabel = (/** @type {string} */ source) =>
    source === "weapon" ? t("source.weapon") : source === "talismanArmor" ? t("source.talisman") : source === "talismanWeapon" ? t("source.talismanWeapon") : t(`part.${source}`);
  const slotsOf = (/** @type {string} */ source) => {
    if (source === "weapon") return build.weapon.slots;
    if (data.limits.parts.includes(/** @type {any} */ (source))) return data.byId.armor.get(/** @type {string} */ (build.armor[/** @type {import('../../core/types.js').Part} */ (source)]))?.slots ?? [];
    const talisman = build.talisman;
    if (!talisman) return [];
    if ("charm" in talisman) return source === "talismanArmor" ? data.byId.charms.get(talisman.charm)?.armorSlots ?? [] : data.byId.charms.get(talisman.charm)?.weaponSlots ?? [];
    return source === "talismanArmor" ? talisman.user.armorSlots : talisman.user.weaponSlots;
  };
  const decorationRows = SOURCE_ORDER.flatMap((source) => {
    const slots = slotsOf(source);
    if (!slots.length) return [];
    const placed = /** @type {Record<string, (string | null)[]>} */ (build.decorations)[source] ?? [];
    return [
      h(
        "li",
        { class: "detail-source" },
        h("span", { class: "detail-source-name" }, sourceLabel(source)),
        h(
          "ul",
          { class: "detail-slots" },
          slots.map((size, i) => {
            const deco = placed[i];
            return h(
              "li",
              {},
              h("span", { class: "slot", "data-size": size, title: t("search.slotSize", { size }) }, String(size)),
              h("span", { class: deco ? "" : "meta" }, deco ? names.decorations[deco] ?? deco : t("detail.emptySlot")),
            );
          }),
        ),
      ),
    ];
  });

  return [
    h(
      "section",
      { class: "detail-block" },
      h("h3", { class: "detail-title" }, t("detail.skills")),
      h("ul", { class: "detail-skills" }, requestedIds.map(skillRow)),
      extraIds.length ? h("h4", { class: "detail-subtitle" }, t("detail.extra")) : null,
      extraIds.length ? h("ul", { class: "detail-skills" }, extraIds.map(skillRow)) : null,
    ),
    h("section", { class: "detail-block" }, h("h3", { class: "detail-title" }, t("detail.decorations")), h("ul", { class: "detail-sources" }, decorationRows)),
    h(
      "section",
      { class: "detail-block" },
      h("h3", { class: "detail-title" }, t("detail.stats")),
      h(
        "dl",
        { class: "facts" },
        h("dt", {}, t("sort.defense")),
        h("dd", {}, number.format(evaluation.defense.base)),
        h("dt", {}, t("sort.defense-max")),
        h("dd", {}, number.format(evaluation.defense.max)),
        data.limits.res.flatMap((res, i) => [h("dt", {}, t(`sort.${res}`)), h("dd", {}, signed.format(evaluation.res[i]))]),
      ),
    ),
  ];
}
