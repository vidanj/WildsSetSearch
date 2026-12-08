// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * brute.js: the brute-force oracle the solver is checked against.
 *
 * Test helper. Deliberately slow and obvious, and independent: it imports
 * nothing from app/core (not the solver, not evaluateBuild, not decofit). It
 * only reads GameData records.
 *
 * bruteForce(data, request) returns every BuildKey whose armor combination
 * (one piece per part, after filters) and talisman can satisfy the request
 * with some legal placement of decorations:
 *   - full armor sets (series fullSet): a combination with one of their
 *     pieces must have all of them (the game equips them only whole);
 *   - set/group skills: pieces counted from armor (+ the Gogma weapon's
 *     set/group +1 when that option is on) must reach the requested
 *     level's threshold; decorations cannot add them;
 *   - armor skills: armor + talisman points, plus armor decorations in armor
 *     slots (armor pieces + the talisman's armor slots);
 *   - weapon skills: weapon + talisman points, plus weapon decorations in
 *     weapon slots (the weapon's + the talisman's weapon slots);
 *   - decorations within the inventory (mode all / mine / none).
 * Decoration existence: try every count combination (each decoration
 * capped at the most that can still help), then check fit by sorting
 * decoration and slot sizes and comparing position by position.
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Contract", M2c).
 */

/** @typedef {import('../../app/core/types.js').GameData} GameData */
/** @typedef {import('../../app/core/types.js').SearchRequest} SearchRequest */

const fitsBySorting = (/** @type {number[]} */ decoSizes, /** @type {number[]} */ slotSizes) => {
  if (decoSizes.length > slotSizes.length) return false;
  const d = [...decoSizes].sort((a, b) => b - a);
  const s = [...slotSizes].sort((a, b) => b - a);
  return d.every((size, i) => size <= s[i]);
};

/**
 * Can these decorations cover `need` ({skill: points}) in these slots?
 * @param {GameData} data
 * @param {'armor' | 'weapon'} kind
 * @param {Record<string, number>} need
 * @param {number[]} slots
 * @param {(id: string) => number} owned
 * @param {Map<string, boolean>} memo
 */
function decorationsCanCover(data, kind, need, slots, owned, memo) {
  const wanted = Object.keys(need).filter((id) => need[id] > 0).sort();
  if (wanted.length === 0) return true;
  const key = `${kind}|${wanted.map((id) => `${id}:${need[id]}`).join(",")}|${[...slots].sort().join(",")}`;
  const known = memo.get(key);
  if (known !== undefined) return known;

  const decos = data.decorationsByKind[kind].filter((d) => owned(d.id) > 0 && d.skills.some(([id]) => need[id] > 0));
  const caps = decos.map((d) => {
    let useful = 0;
    for (const [id, level] of d.skills) if (need[id] > 0) useful = Math.max(useful, Math.ceil(need[id] / level));
    return Math.min(owned(d.id), useful, slots.length);
  });
  const counts = decos.map(() => 0);
  let answer = false;
  for (;;) {
    const sizes = decos.flatMap((d, i) => Array(counts[i]).fill(d.size));
    const covered = wanted.every((id) => {
      let got = 0;
      decos.forEach((d, i) => {
        for (const [skill, level] of d.skills) if (skill === id) got += counts[i] * level;
      });
      return got >= need[id];
    });
    if (covered && fitsBySorting(sizes, slots)) {
      answer = true;
      break;
    }
    let i = 0;
    while (i < counts.length && counts[i] === caps[i]) counts[i++] = 0;
    if (i === counts.length) break;
    counts[i] += 1;
  }
  memo.set(key, answer);
  return answer;
}

/**
 * @param {GameData} data
 * @param {SearchRequest} request
 * @returns {string[]} sorted BuildKeys
 */
export function bruteForce(data, request) {
  const { filters } = request;
  const pools = data.limits.parts.map((part) => {
    const include = filters.include?.[part];
    return data.armorByPart[part].filter(
      (p) =>
        p.rarity >= filters.minRarity &&
        p.rarity <= filters.maxRarity &&
        !filters.exclude.includes(p.id) &&
        (!include || include.includes(p.id)),
    );
  });

  /** @type {{key: string, skills: [string, number][], armorSlots: number[], weaponSlots: number[], allowed: string[]}[]} */
  let talismans = [];
  const mode = request.talismans.mode;
  if (mode === "craftable" || mode === "both") {
    for (const c of data.charms) {
      talismans.push({ key: `charm:${c.id}`, skills: c.skills, armorSlots: c.armorSlots, weaponSlots: c.weaponSlots, allowed: ["armor"] });
    }
  }
  if (mode === "mine" || mode === "both") {
    for (const t of request.talismans.owned) {
      talismans.push({ key: `mine:${t.id}`, skills: t.skills, armorSlots: t.armorSlots, weaponSlots: t.weaponSlots, allowed: ["armor", "weapon"] });
    }
  }
  if (talismans.length === 0) talismans = [{ key: "-", skills: [], armorSlots: [], weaponSlots: [], allowed: [] }];

  const decoMode = request.decorations.mode;
  const owned = (/** @type {string} */ id) =>
    decoMode === "all" ? Infinity : decoMode === "none" ? 0 : request.decorations.owned[id] ?? 0;
  const memo = new Map();

  const weapon = request.weapon;
  const results = [];
  const chosen = new Array(pools.length);

  const check = (/** @type {typeof talismans[number]} */ talisman) => {
    /** @type {Record<string, number>} */
    const points = {};
    const add = (/** @type {string} */ id, /** @type {number} */ level) => (points[id] = (points[id] ?? 0) + level);
    for (const [id, level] of weapon.skills) add(id, level);
    if (request.options.gogmaCountsAsPiece) {
      if (weapon.setSkill) add(weapon.setSkill, 1);
      if (weapon.groupSkill) add(weapon.groupSkill, 1);
    }
    for (const piece of chosen) for (const [id, level] of piece.skills) add(id, level);
    for (const [id, level] of talisman.skills) add(id, level);

    /** @type {Record<string, number>} */
    const armorNeed = {};
    /** @type {Record<string, number>} */
    const weaponNeed = {};
    for (const [id, wanted] of Object.entries(request.skills)) {
      const skill = data.byId.skills.get(id);
      if (!skill || wanted > skill.max) return false;
      const have = points[id] ?? 0;
      if (skill.kind === "set" || skill.kind === "group") {
        if (wanted > skill.thresholds.length || have < skill.thresholds[wanted - 1]) return false;
      } else if (skill.kind === "armor") {
        armorNeed[id] = wanted - have;
      } else {
        weaponNeed[id] = wanted - have;
      }
    }
    const armorSlots = [...chosen.flatMap((p) => p.slots), ...talisman.armorSlots];
    const weaponSlots = [...weapon.slots, ...talisman.weaponSlots];
    return (
      decorationsCanCover(data, "armor", armorNeed, armorSlots, owned, memo) &&
      decorationsCanCover(data, "weapon", weaponNeed, weaponSlots, owned, memo)
    );
  };

  // Every piece of a full armor set, or none of them.
  const wholeOrNone = () => {
    const fullSets = new Set(chosen.filter((p) => data.byId.series.get(p.series)?.fullSet).map((p) => p.series));
    return [...fullSets].every((series) => chosen.every((p) => p.series === series));
  };

  for (const talisman of talismans) {
    const walk = (/** @type {number} */ part) => {
      if (part === pools.length) {
        if (wholeOrNone() && check(talisman)) results.push([talisman.key, ...chosen.map((p) => p.id)].join("|"));
        return;
      }
      for (const piece of pools[part]) {
        chosen[part] = piece;
        walk(part + 1);
      }
    };
    walk(0);
  }
  return results.sort();
}
