// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * request-form.js: the Search screen's form state, checked and turned into a
 * solver request.
 *
 * Pure. The form is what the user edits (and what is saved between visits);
 * the SearchRequest is what the solver takes. Keeping the two apart lets the
 * form hold UI-only choices (weapon "from the list" or "by hand", empty slot
 * pickers) while the request stays minimal.
 *
 * normalizeForm makes any saved or half-edited form safe to use with the
 * current data: unknown skill, weapon and piece ids are dropped (a data
 * update can rename or remove things), levels are clamped to 1..max, and
 * unknown modes fall back to defaults. It never throws.
 *
 * Entry points:
 *   DEFAULT_FORM, FORM_SCHEMA
 *   normalizeForm(raw, data) -> {form, dropped}
 *   formToRequest(form, data, gear) -> SearchRequest
 *
 * Design: DOCS/PLAN.md §4 (Search screen), DOCS/IMPLEMENTATION.md M3b.
 */

/** @typedef {import('./types.js').GameData} GameData */
/** @typedef {import('./types.js').SearchRequest} SearchRequest */
/** @typedef {import('./types.js').Part} Part */

/**
 * @typedef {object} SearchForm
 * @property {Record<string, number>} skills  requested level per skill id
 * @property {{mode: 'list' | 'custom', weaponId: string | null, type: string, slots: number[], skills: [string, number][], setSkill: string, groupSkill: string}} weapon
 *   slots: three pickers, 0 = no slot; skills: up to two weapon skills (custom mode)
 * @property {'none' | 'craftable' | 'mine' | 'both'} talismans
 * @property {'all' | 'mine' | 'none'} decorations
 * @property {{minRarity: number, maxRarity: number, include: Partial<Record<Part, string[]>>, exclude: string[]}} filters
 * @property {{gogmaCountsAsPiece: boolean}} options
 */

export const FORM_SCHEMA = 1;
const TALISMAN_MODES = ["none", "craftable", "mine", "both"];
const DECORATION_MODES = ["all", "mine", "none"];
const PARTS = ["head", "chest", "arms", "waist", "legs"];

/** @type {Readonly<SearchForm>} */
export const DEFAULT_FORM = Object.freeze({
  skills: {},
  weapon: { mode: "list", weaponId: null, type: "", slots: [0, 0, 0], skills: [], setSkill: "", groupSkill: "" },
  talismans: "none",
  decorations: "all",
  filters: { minRarity: 1, maxRarity: 8, include: {}, exclude: [] },
  options: { gogmaCountsAsPiece: false },
});

/** @param {unknown} value @param {number} low @param {number} high @param {number} fallback */
const clampInt = (value, low, high, fallback) =>
  typeof value === "number" && Number.isInteger(value) ? Math.min(high, Math.max(low, value)) : fallback;

/**
 * @param {unknown} raw  a saved or edited form (anything)
 * @param {GameData} data
 * @returns {{form: SearchForm, dropped: string[]}}  dropped: ids that no longer exist
 */
export function normalizeForm(raw, data) {
  /** @type {any} */
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  /** @type {string[]} */
  const dropped = [];

  /** @type {Record<string, number>} */
  const skills = {};
  for (const [id, level] of Object.entries(input.skills ?? {})) {
    const skill = data.byId.skills.get(id);
    if (!skill) {
      dropped.push(id);
      continue;
    }
    const clamped = clampInt(level, 0, skill.max, 0);
    if (clamped > 0) skills[id] = clamped;
  }

  const w = input.weapon ?? {};
  const weaponKind = (/** @type {unknown} */ id, /** @type {string} */ kind) =>
    typeof id === "string" && data.byId.skills.get(id)?.kind === kind ? id : "";
  let weaponId = typeof w.weaponId === "string" ? w.weaponId : null;
  if (weaponId && !data.byId.weapons.has(weaponId)) {
    dropped.push(weaponId);
    weaponId = null;
  }
  const types = new Set(data.weapons.map((x) => x.type));
  const weaponSkills = /** @type {[string, number][]} */ (
    (Array.isArray(w.skills) ? w.skills : [])
      .filter((ref) => Array.isArray(ref) && weaponKind(ref[0], "weapon"))
      .filter((ref, i, all) => all.findIndex((other) => other[0] === ref[0]) === i)
      .slice(0, 2)
      .map(([id, level]) => [id, clampInt(level, 1, /** @type {number} */ (data.byId.skills.get(id)?.max), 1)])
  );
  const weapon = {
    mode: /** @type {'list' | 'custom'} */ (w.mode === "custom" ? "custom" : "list"),
    weaponId,
    type: types.has(w.type) ? w.type : weaponId ? /** @type {string} */ (data.byId.weapons.get(weaponId)?.type) : "",
    slots: [0, 1, 2].map((i) => clampInt(Array.isArray(w.slots) ? w.slots[i] : 0, 0, data.limits.maxSlotSize, 0)),
    skills: weaponSkills,
    setSkill: weaponKind(w.setSkill, "set"),
    groupSkill: weaponKind(w.groupSkill, "group"),
  };

  const f = input.filters ?? {};
  const minRarity = clampInt(f.minRarity, 1, 8, 1);
  /** @type {Partial<Record<Part, string[]>>} */
  const include = {};
  for (const part of PARTS) {
    const ids = Array.isArray(f.include?.[part]) ? f.include[part] : [];
    const kept = ids.filter((/** @type {unknown} */ id) => typeof id === "string" && data.byId.armor.get(id)?.part === part);
    dropped.push(...ids.filter((/** @type {unknown} */ id) => !kept.includes(id)));
    if (kept.length) include[/** @type {Part} */ (part)] = [...new Set(kept)];
  }
  const excludeIn = Array.isArray(f.exclude) ? f.exclude : [];
  const exclude = [...new Set(excludeIn.filter((/** @type {unknown} */ id) => typeof id === "string" && data.byId.armor.has(id)))];
  dropped.push(...excludeIn.filter((/** @type {unknown} */ id) => !exclude.includes(id)));

  return {
    form: {
      skills,
      weapon,
      talismans: TALISMAN_MODES.includes(input.talismans) ? input.talismans : DEFAULT_FORM.talismans,
      decorations: DECORATION_MODES.includes(input.decorations) ? input.decorations : DEFAULT_FORM.decorations,
      filters: { minRarity, maxRarity: clampInt(f.maxRarity, minRarity, 8, 8), include, exclude },
      options: { gogmaCountsAsPiece: input.options?.gogmaCountsAsPiece === true },
    },
    dropped: dropped.map(String),
  };
}

/**
 * The solver request for a form. `gear` is what My gear holds.
 * @param {SearchForm} form
 * @param {GameData} data
 * @param {{talismans: import('./types.js').OwnedTalisman[], decorations: Record<string, number>}} gear
 * @returns {SearchRequest}
 */
export function formToRequest(form, data, gear) {
  /** @type {import('./types.js').WeaponInput} */
  let weapon;
  if (form.weapon.mode === "list") {
    const chosen = form.weapon.weaponId ? data.byId.weapons.get(form.weapon.weaponId) : undefined;
    weapon = { slots: chosen ? [...chosen.slots] : [], skills: chosen ? chosen.skills.map(([id, l]) => /** @type {[string, number]} */ ([id, l])) : [] };
  } else {
    weapon = {
      slots: form.weapon.slots.filter((s) => s > 0).sort((a, b) => b - a),
      skills: form.weapon.skills.map(([id, l]) => /** @type {[string, number]} */ ([id, l])),
      ...(form.weapon.setSkill ? { setSkill: form.weapon.setSkill } : {}),
      ...(form.weapon.groupSkill ? { groupSkill: form.weapon.groupSkill } : {}),
    };
  }
  return {
    skills: { ...form.skills },
    weapon,
    talismans: { mode: form.talismans, owned: gear.talismans },
    decorations: { mode: form.decorations, owned: { ...gear.decorations } },
    filters: {
      minRarity: form.filters.minRarity,
      maxRarity: form.filters.maxRarity,
      include: Object.fromEntries(Object.entries(form.filters.include).map(([part, ids]) => [part, [...(ids ?? [])]])),
      exclude: [...form.filters.exclude],
    },
    options: { gogmaCountsAsPiece: form.options.gogmaCountsAsPiece },
  };
}

/**
 * The saved form, with its schema version.
 * @param {SearchForm} form
 */
export function formToStore(form) {
  return { schema: FORM_SCHEMA, ...form };
}
