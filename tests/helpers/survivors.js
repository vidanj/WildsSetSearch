// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * survivors.js: the test's own dominance comparator (independent of the solver).
 *
 * Test helper. With dominance on, the solver's contract is
 *   results = F ∩ (T* × H* × C* × A* × W* × L*)
 * where F is the brute-force answer set and X* are the candidates that no
 * other candidate strictly dominates. Pieces of a full armor set (series
 * fullSet) are not candidates of their part: they are used only all
 * together, are compared with nothing, and always survive. This computes X* without
 * app/core/solver/dominance.js, from the definition:
 *   key = points per requested armor skill (capped at the requested level),
 *         +1s per requested set/group skill (capped at the pieces needed),
 *         [base, max] defense (armor only), and slot sizes;
 *   x ⪰ y when every number is >= and the slots, sorted largest first and
 *   padded with zeros, are >= position by position;
 *   y is dropped when some x ⪰ y with a different key.
 * Talisman survivors are computed among the talismans that appear in F (a
 * talisman that passes the weapon side and dominates one in F also appears
 * in F, so this matches the solver's survivors on every result).
 *
 *   restrictToSurvivors(data, request, bruteKeys) -> keys
 *
 * Design: DOCS/IMPLEMENTATION.md M2 ("Contract").
 */

/** @typedef {import('../../app/core/types.js').GameData} GameData */
/** @typedef {import('../../app/core/types.js').SearchRequest} SearchRequest */

/** @param {{nums: number[], slots: number[]}} a @param {{nums: number[], slots: number[]}} b */
function atLeast(a, b) {
  if (!a.nums.every((n, i) => n >= b.nums[i])) return false;
  const len = Math.max(a.slots.length, b.slots.length);
  for (let i = 0; i < len; i += 1) {
    if ((a.slots[i] ?? 0) < (b.slots[i] ?? 0)) return false;
  }
  return true;
}

/** @param {{nums: number[], slots: number[]}} a @param {{nums: number[], slots: number[]}} b */
const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** @template T @param {T[]} items @param {(item: T) => {nums: number[], slots: number[]}} keyOf @returns {Set<T>} */
function survivorsOf(items, keyOf) {
  const keys = items.map(keyOf);
  return new Set(items.filter((_, i) => !keys.some((other, j) => j !== i && !sameKey(other, keys[i]) && atLeast(other, keys[i]))));
}

/**
 * @param {GameData} data
 * @param {SearchRequest} request
 * @param {string[]} bruteKeys
 * @returns {string[]}
 */
export function restrictToSurvivors(data, request, bruteKeys) {
  const wanted = Object.entries(request.skills).sort(([a], [b]) => (a < b ? -1 : 1));
  const armorWanted = wanted.filter(([id]) => data.byId.skills.get(id)?.kind === "armor");
  const setWanted = wanted
    .filter(([id]) => ["set", "group"].includes(/** @type {string} */ (data.byId.skills.get(id)?.kind)))
    .map(([id, level]) => [id, /** @type {any} */ (data.byId.skills.get(id)).thresholds[level - 1]]);
  /** @param {[string, number][]} skills @param {string} id */
  const total = (skills, id) => skills.reduce((sum, [s, l]) => sum + (s === id ? l : 0), 0);

  const surviving = new Set();
  for (const part of data.limits.parts) {
    const include = request.filters.include[part];
    const pool = data.armorByPart[part].filter(
      (p) =>
        p.rarity >= request.filters.minRarity &&
        p.rarity <= request.filters.maxRarity &&
        !request.filters.exclude.includes(p.id) &&
        (!include || include.includes(p.id)),
    );
    const fullSetPieces = pool.filter((p) => data.byId.series.get(p.series)?.fullSet);
    for (const p of fullSetPieces) surviving.add(p.id);
    const keep = survivorsOf(pool.filter((p) => !fullSetPieces.includes(p)), (p) => ({
      nums: [
        ...armorWanted.map(([id, level]) => Math.min(level, total(p.skills, id))),
        ...setWanted.map(([id, need]) => Math.min(need, total(p.skills, id))),
        p.defense.base,
        p.defense.max,
      ],
      slots: [...p.slots].sort((a, b) => b - a),
    }));
    for (const p of keep) surviving.add(p.id);
  }

  const talismanKeys = [...new Set(bruteKeys.map((k) => k.split("|")[0]))];
  /** @param {string} key */
  const talismanOf = (key) => {
    if (key === "-") return { skills: [], armorSlots: [] };
    const [kind, id] = key.split(/:(.*)/s);
    const t = kind === "charm" ? data.byId.charms.get(id) : request.talismans.owned.find((o) => o.id === id);
    return { skills: t?.skills ?? [], armorSlots: t?.armorSlots ?? [] };
  };
  const talismanSurvivors = survivorsOf(talismanKeys, (key) => {
    const t = talismanOf(key);
    const armorSkills = t.skills.filter(([id]) => data.byId.skills.get(id)?.kind === "armor");
    return {
      nums: armorWanted.map(([id, level]) => Math.min(level, total(armorSkills, id))),
      slots: [...t.armorSlots].sort((a, b) => b - a),
    };
  });

  return bruteKeys.filter((key) => {
    const [talisman, ...pieces] = key.split("|");
    return talismanSurvivors.has(talisman) && pieces.every((id) => surviving.has(id));
  });
}
