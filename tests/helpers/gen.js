// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * gen.js: seeded random datasets and search requests for the solver tests.
 *
 * Test helper. Small (2-4 pieces per part) but adversarial, so that the
 * solver's pruning is exercised and its mistakes show up against the brute
 * force (brute.js):
 *   - exact copies of pieces (equivalence classes) and slightly worse copies
 *     (dominated pieces); slot-only pieces with no skills;
 *   - set +1s (30% of pieces) and group +1s (15%), with random thresholds;
 *   - armor decorations including a two-skill one, a level-2 one and a skill
 *     that only exists at size 3; weapon decorations that all give two skills;
 *   - craftable charms; owned talismans mixing armor and weapon skills, with
 *     armor slots and sometimes a weapon slot;
 *   - sometimes (40%) a full armor set (series fullSet, like Akuma α): one
 *     strong piece per part, usually carrying the group +1, that may only be
 *     used all together; filters can pick its pieces like any others;
 *   - limited decoration inventory, include/exclude/rarity filters, and the
 *     Gogma option.
 * Every dataset goes through the real loader (loadData), so it is valid by
 * the app's own rules.
 *
 * Requests come in three flavors:
 *   planted  levels a random complete build (inside the filters) already has
 *            without decorations or talisman, so that build is an answer;
 *            it is single pieces, or (30%) the whole full armor set;
 *            `guaranteed` is true unless the filters left a part empty
 *   near     a planted request with one level raised by one (often impossible)
 *   random   random skills and levels
 *
 *   generateData(rand, {pieces}) -> {core, names, data}
 *   generateRequest(rand, data) -> {request, flavor, guaranteed}
 *
 * Design: DOCS/IMPLEMENTATION.md M2c (random dataset generator).
 */

import { loadData } from "../../app/core/data.js";
import { evaluateBuild } from "../../app/core/evaluate.js";
import { int, pick, shuffle } from "./prng.js";

const PARTS = ["head", "chest", "arms", "waist", "legs"];

/** @param {() => number} rand @param {number} n @returns {number[]} sizes 1..3, largest first */
const randomSlots = (rand, n) => Array.from({ length: n }, () => 1 + int(rand, 3)).sort((a, b) => b - a);

/** @param {() => number} rand @param {number} chance */
const chance = (rand, chance) => rand() < chance;

/**
 * @param {() => number} rand
 * @param {{pieces?: [number, number]}} [options]  pieces per part before copies (default 2-3)
 */
export function generateData(rand, options = {}) {
  const [minPieces, maxPieces] = options.pieces ?? [2, 3];
  const armorSkills = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, gameId: i, kind: "armor", max: 1 + int(rand, 4) }));
  const weaponSkills = Array.from({ length: 3 }, (_, i) => ({ id: `w${i}`, gameId: 10 + i, kind: "weapon", max: 1 + int(rand, 3) }));
  const setSkills = Array.from({ length: 2 }, (_, i) => {
    const first = 2 + int(rand, 2);
    return { id: `s${i}`, gameId: 20 + i, kind: "set", max: 2, thresholds: [first, first + 1 + int(rand, 5 - first)] };
  });
  const groupSkills = [{ id: "g0", gameId: 30, kind: "group", max: 1, thresholds: [2 + int(rand, 2)] }];
  const skills = [...armorSkills, ...weaponSkills, ...setSkills, ...groupSkills];

  const series = Array.from({ length: 3 }, (_, i) => ({ id: `ser${i}`, gameId: 100 + i, rarity: 1 + int(rand, 8) }));

  /** @type {any[]} */
  const armor = [];
  for (const part of PARTS) {
    const count = minPieces + int(rand, maxPieces - minPieces + 1);
    /** @type {any[]} */
    const pieces = [];
    for (let i = 0; i < count; i += 1) {
      const s = pick(rand, series);
      /** @type {[string, number][]} */
      const pieceSkills = [];
      const slotOnly = chance(rand, 0.15);
      if (!slotOnly) {
        const picks = shuffle(rand, armorSkills).slice(0, int(rand, 3));
        for (const skill of picks) pieceSkills.push([skill.id, 1 + int(rand, Math.min(2, skill.max))]);
        if (chance(rand, 0.3)) pieceSkills.push([pick(rand, setSkills).id, 1]);
        if (chance(rand, 0.15)) pieceSkills.push(["g0", 1]);
      }
      const base = 10 + int(rand, 20);
      pieces.push({
        id: `${part}-${i}`,
        series: s.id,
        part,
        rarity: s.rarity,
        def: [base, base + int(rand, 15)],
        res: Array.from({ length: 5 }, () => int(rand, 7) - 3),
        slots: randomSlots(rand, slotOnly ? 1 + int(rand, 3) : int(rand, 4)),
        skills: pieceSkills,
      });
    }
    // Sometimes an exact copy (same class) or a slightly worse copy (dominated).
    if (chance(rand, 0.35)) {
      const original = pick(rand, pieces);
      const copy = structuredClone(original);
      copy.id = `${part}-${pieces.length}`;
      if (chance(rand, 0.5)) {
        if (copy.slots.length > 0) copy.slots = copy.slots.slice(0, -1);
        else copy.def = [copy.def[0] - 1, copy.def[1]];
      }
      pieces.push(copy);
    }
    armor.push(...pieces);
  }

  const onlyAtSize3 = pick(rand, armorSkills.slice(3)); // a3 or a4: no other decoration gives it
  const decorations = [
    { id: "ad0", gameId: 200, kind: "armor", size: 1, rarity: 3, skills: [["a0", 1]] },
    { id: "ad1", gameId: 201, kind: "armor", size: 2, rarity: 4, skills: [[pick(rand, armorSkills.slice(0, 3)).id, 1]] },
    { id: "ad2", gameId: 202, kind: "armor", size: 3, rarity: 5, skills: [[onlyAtSize3.id, 1]] },
    { id: "ad3", gameId: 203, kind: "armor", size: 2, rarity: 6, skills: [["a1", 1], ["a2", 1]] },
    { id: "ad4", gameId: 204, kind: "armor", size: 3, rarity: 7, skills: [["a0", Math.min(2, armorSkills[0].max)]] },
    { id: "wd0", gameId: 210, kind: "weapon", size: 1 + int(rand, 3), rarity: 5, skills: [["w0", 1], ["w1", 1]] },
    { id: "wd1", gameId: 211, kind: "weapon", size: 1 + int(rand, 3), rarity: 6, skills: [["w1", 1], ["w2", 1]] },
    { id: "wd2", gameId: 212, kind: "weapon", size: 3, rarity: 7, skills: [["w0", 1], ["w2", 1]] },
  ];
  // Keep levels within each skill's max (validateData rejects anything else).
  for (const d of decorations) {
    d.skills = d.skills
      .filter(([id]) => skills.some((s) => s.id === id))
      .map(([id, level]) => [id, Math.min(level, /** @type {number} */ (skills.find((s) => s.id === id)?.max))]);
    d.skills = d.skills.filter(([id], i) => d.skills.findIndex(([other]) => other === id) === i);
  }

  const charms = Array.from({ length: int(rand, 4) }, (_, i) => {
    const skill = pick(rand, armorSkills);
    return {
      id: `c${i}`,
      gameId: 300 + i,
      rank: 1,
      rarity: 1 + int(rand, 8),
      skills: [[skill.id, 1 + int(rand, skill.max)]],
      armorSlots: chance(rand, 0.3) ? randomSlots(rand, 1) : [],
      weaponSlots: [],
    };
  });

  // Sometimes a full armor set, drawn last. Its pieces are strong (good slots
  // and defense), so a solver that let them dominate single pieces would lose
  // answers the brute force finds.
  if (chance(rand, 0.4)) {
    const rarity = 1 + int(rand, 8);
    series.push({ id: "full", gameId: 199, rarity, fullSet: true });
    for (const part of PARTS) {
      /** @type {[string, number][]} */
      const pieceSkills = shuffle(rand, armorSkills)
        .slice(0, int(rand, 3))
        .map((skill) => [skill.id, 1 + int(rand, Math.min(2, skill.max))]);
      if (chance(rand, 0.7)) pieceSkills.push(["g0", 1]);
      if (chance(rand, 0.2)) pieceSkills.push([pick(rand, setSkills).id, 1]);
      const base = 20 + int(rand, 15);
      armor.push({
        id: `${part}-full`,
        series: "full",
        part,
        rarity,
        def: [base, base + int(rand, 15)],
        res: Array.from({ length: 5 }, () => int(rand, 7) - 3),
        slots: randomSlots(rand, 1 + int(rand, 3)),
        skills: pieceSkills,
      });
    }
  }

  const core = {
    schema: 1,
    gameVersion: "test",
    limits: {
      parts: PARTS,
      res: ["fire", "water", "thunder", "ice", "dragon"],
      maxSlotSize: 3,
      talisman: { maxSkills: 3, maxArmorSlots: 3, maxWeaponSlots: 1, verified: false },
    },
    skills,
    series,
    armor,
    decorations,
    charms,
    weapons: [{ id: "lance:test", gameIds: [1], type: "lance", rarity: 1, series: null, slots: [], skills: [] }],
  };
  const names = {};
  for (const locale of ["en", "es-419"]) {
    /** @type {any} */
    const doc = { locale, weaponSeries: {} };
    doc.skills = Object.fromEntries(skills.map((s) => [s.id, { name: s.id, levels: Array(s.max).fill(s.id) }]));
    for (const collection of ["series", "armor", "decorations", "charms", "weapons"]) {
      doc[collection] = Object.fromEntries(/** @type {any} */ (core)[collection].map((r) => [r.id, r.id]));
    }
    names[locale] = doc;
  }
  const { data, issues } = loadData(/** @type {any} */ (core), names);
  if (!data) throw new Error(`generator made invalid data: ${JSON.stringify(issues.slice(0, 3))}`);
  return { core, names, data };
}

/**
 * @param {() => number} rand
 * @param {import('../../app/core/types.js').GameData} data
 * @returns {{request: import('../../app/core/types.js').SearchRequest, flavor: string, guaranteed: boolean}}
 */
export function generateRequest(rand, data) {
  const weaponSkills = data.skills.filter((s) => s.kind === "weapon");
  const setSkills = data.skills.filter((s) => s.kind === "set");
  const groupSkills = data.skills.filter((s) => s.kind === "group");
  const armorSkills = data.skills.filter((s) => s.kind === "armor");

  /** @type {import('../../app/core/types.js').WeaponInput} */
  const weapon = {
    slots: randomSlots(rand, int(rand, 4)),
    skills: chance(rand, 0.5) ? [[pick(rand, weaponSkills).id, 1]] : [],
  };
  if (chance(rand, 0.3)) weapon.setSkill = pick(rand, setSkills).id;
  if (chance(rand, 0.2)) weapon.groupSkill = pick(rand, groupSkills).id;

  const owned = Array.from({ length: int(rand, 4) }, (_, i) => {
    const kinds = shuffle(rand, [...armorSkills, ...weaponSkills]).slice(0, int(rand, 3));
    const talisman = {
      id: `t${i}`,
      skills: /** @type {[string, number][]} */ (kinds.map((s) => [s.id, 1 + int(rand, s.max)])),
      armorSlots: randomSlots(rand, int(rand, 3)),
      weaponSlots: chance(rand, 0.3) ? randomSlots(rand, 1) : [],
    };
    // A real owned talisman always has a skill or a slot (user-gear.js rejects empty
    // ones); this draws nothing from `rand`, so other seeds are unchanged.
    if (!talisman.skills.length && !talisman.armorSlots.length && !talisman.weaponSlots.length) talisman.armorSlots = [1];
    return talisman;
  });
  const talismans = { mode: /** @type {const} */ (pick(rand, ["none", "craftable", "mine", "both"])), owned };
  const decorations = {
    mode: /** @type {const} */ (pick(rand, ["all", "all", "mine", "none"])),
    owned: Object.fromEntries(data.decorations.map((d) => [d.id, int(rand, 3)])),
  };

  /** @type {import('../../app/core/types.js').SearchRequest['filters']} */
  const filters = { minRarity: 1, maxRarity: 8, include: {}, exclude: [] };
  if (chance(rand, 0.25)) {
    const part = pick(rand, data.limits.parts);
    const pool = data.armorByPart[part];
    filters.include[part] = pool.filter(() => chance(rand, 0.5)).map((p) => p.id);
    if (filters.include[part].length === 0) filters.include[part] = [pick(rand, pool).id];
  }
  if (chance(rand, 0.25)) filters.exclude = [pick(rand, data.armor).id];
  if (chance(rand, 0.2)) filters.minRarity = 1 + int(rand, 4);
  const options = { gogmaCountsAsPiece: chance(rand, 0.3) };
  const pools = Object.fromEntries(
    data.limits.parts.map((part) => {
      const include = filters.include[part];
      return [
        part,
        data.armorByPart[part].filter(
          (p) => p.rarity >= filters.minRarity && p.rarity <= filters.maxRarity && !filters.exclude.includes(p.id) && (!include || include.includes(p.id)),
        ),
      ];
    }),
  );
  // Single pieces per part, and the full armor sets whose pieces all passed the filters.
  const isFull = (/** @type {import('../../app/core/types.js').ArmorPiece} */ p) => data.byId.series.get(p.series)?.fullSet === true;
  const single = Object.fromEntries(data.limits.parts.map((part) => [part, pools[part].filter((p) => !isFull(p))]));
  const wholeSets = data.series
    .filter((s) => s.fullSet && data.limits.parts.every((part) => pools[part].some((p) => p.series === s.id)))
    .map((s) => s.id);

  const flavor = pick(rand, ["planted", "planted", "near", "random"]);
  /** @type {Record<string, number>} */
  let skills = {};
  let plantable = data.limits.parts.every((part) => single[part].length > 0);
  if (flavor === "random") {
    for (const skill of shuffle(rand, data.skills).slice(0, 1 + int(rand, 3))) {
      skills[skill.id] = 1 + int(rand, skill.max);
    }
  } else {
    // Plant: evaluate one random complete build (inside the filters) and ask for part of what it has.
    // A full armor set is planted whole, never mixed with single pieces.
    const whole = wholeSets.length > 0 && chance(rand, 0.3) ? pick(rand, wholeSets) : null;
    if (whole) plantable = true;
    const armor = Object.fromEntries(
      data.limits.parts.map((part) => [
        part,
        whole
          ? /** @type {import('../../app/core/types.js').ArmorPiece} */ (pools[part].find((p) => p.series === whole)).id
          : single[part].length
            ? pick(rand, single[part]).id
            : data.armorByPart[part][0].id,
      ]),
    );
    const result = evaluateBuild({ weapon, armor, talisman: null, decorations: {} }, data, options);
    const reached = Object.entries(result.skills).filter(([, s]) => s.level > 0);
    for (const [id, s] of shuffle(rand, reached).slice(0, 1 + int(rand, 3))) skills[id] = s.level;
    if (Object.keys(skills).length === 0) skills = { [pick(rand, armorSkills).id]: 1 };
    if (flavor === "near") {
      const id = pick(rand, Object.keys(skills));
      const max = /** @type {number} */ (data.byId.skills.get(id)?.max);
      skills[id] = Math.min(max, skills[id] + 1);
    }
  }
  return {
    request: { skills, weapon, talismans, decorations, filters, options },
    flavor,
    guaranteed: flavor === "planted" && plantable,
  };
}
