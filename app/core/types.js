// @ts-check
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * types.js: JSDoc type definitions shared by app/core (no runtime code).
 *
 * Pure. Three groups of shapes:
 *   - the data documents as the pipeline writes them (CoreDoc, NamesDoc);
 *   - the loaded, indexed game data (GameData, from data.js);
 *   - build inputs and evaluation results (Build, Evaluation, from evaluate.js).
 *
 * Ids are the pipeline's slugs everywhere outside the solver. The solver
 * builds its own compact numeric vectors (M2d).
 *
 * Design: DOCS/PLAN.md §2 (Core model), § Data formats ("Proposed core.json").
 */

/**
 * @typedef {'armor'|'weapon'|'set'|'group'} SkillKind
 * @typedef {'head'|'chest'|'arms'|'waist'|'legs'} Part
 * @typedef {'armor'|'weapon'} DecorationKind
 * @typedef {[string, number]} SkillRef  [skill id, level], as in core.json
 */

/**
 * A structured problem report. Codes are stable kebab-case strings; the UI
 * turns user-facing ones into text through i18n ("err.<code>").
 * @typedef {object} Issue
 * @property {'error'|'warning'} level
 * @property {string} code
 * @property {string} where
 * @property {string} [detail]
 */

/**
 * core.json as the pipeline writes it.
 * @typedef {object} CoreDoc
 * @property {number} schema
 * @property {string} gameVersion
 * @property {Limits} limits
 * @property {{id: string, gameId: number, kind: SkillKind, max: number, thresholds?: number[]}[]} skills
 * @property {{id: string, gameId: number, rarity: number, fullSet?: boolean}[]} series  fullSet (only ever true): equipped only whole
 * @property {{id: string, series: string, part: Part, rarity: number, def: [number, number], res: number[], slots: number[], skills: SkillRef[]}[]} armor
 * @property {{id: string, gameId: number, kind: DecorationKind, size: number, rarity: number, skills: SkillRef[]}[]} decorations
 * @property {{id: string, gameId: number, rank: number, rarity: number, skills: SkillRef[], armorSlots: number[], weaponSlots: number[]}[]} charms
 * @property {{id: string, gameIds: number[], type: string, rarity: number, series: string | null, slots: number[], skills: SkillRef[]}[]} weapons
 */

/**
 * @typedef {object} Limits
 * @property {Part[]} parts
 * @property {string[]} res
 * @property {number} maxSlotSize
 * @property {{maxSkills: number, maxArmorSlots: number, maxWeaponSlots: number, verified: boolean}} talisman
 */

/**
 * names.<locale>.json.
 * @typedef {object} NamesDoc
 * @property {string} locale
 * @property {Record<string, {name: string, desc?: string, levels: string[]}>} skills
 * @property {Record<string, string>} series
 * @property {Record<string, string>} armor
 * @property {Record<string, string>} decorations
 * @property {Record<string, string>} charms
 * @property {Record<string, string>} weapons
 * @property {Record<string, string>} weaponSeries
 */

/**
 * A skill as loaded. `index` is its position in GameData.skills.
 * @typedef {object} Skill
 * @property {string} id
 * @property {number} index
 * @property {SkillKind} kind
 * @property {number} max
 * @property {number[]} thresholds  pieces needed per level (set/group); [] otherwise
 */

/**
 * @typedef {object} ArmorPiece
 * @property {string} id
 * @property {number} index
 * @property {string} series
 * @property {Part} part
 * @property {number} rarity
 * @property {{base: number, max: number}} defense
 * @property {number[]} res  in limits.res order
 * @property {number[]} slots  sizes, largest first
 * @property {SkillRef[]} skills  includes set and group +1s
 */

/**
 * An armor series. A full armor set (`fullSet`, from the game's "(Full Armor
 * Set)" text) is equipped only whole: a build that uses one of its pieces
 * uses its piece in every part. It has exactly one piece per part.
 * @typedef {object} Series
 * @property {string} id
 * @property {number} rarity
 * @property {boolean} fullSet
 */

/**
 * @typedef {object} Decoration
 * @property {string} id
 * @property {number} index
 * @property {DecorationKind} kind
 * @property {number} size
 * @property {number} rarity
 * @property {SkillRef[]} skills
 */

/**
 * A craftable talisman (one rank of a family).
 * @typedef {object} Charm
 * @property {string} id
 * @property {number} index
 * @property {number} rank
 * @property {number} rarity
 * @property {SkillRef[]} skills
 * @property {number[]} armorSlots
 * @property {number[]} weaponSlots
 */

/**
 * @typedef {object} Weapon
 * @property {string} id
 * @property {number} index
 * @property {string} type
 * @property {number} rarity
 * @property {string | null} series
 * @property {number[]} slots
 * @property {SkillRef[]} skills
 */

/**
 * Loaded game data (data.js). Arrays are frozen; `byId` maps ids to records.
 * @typedef {object} GameData
 * @property {string} gameVersion
 * @property {Limits} limits
 * @property {readonly Skill[]} skills
 * @property {readonly ArmorPiece[]} armor
 * @property {readonly Decoration[]} decorations
 * @property {readonly Charm[]} charms
 * @property {readonly Weapon[]} weapons
 * @property {readonly Series[]} series
 * @property {{skills: Map<string, Skill>, armor: Map<string, ArmorPiece>, decorations: Map<string, Decoration>, charms: Map<string, Charm>, weapons: Map<string, Weapon>, series: Map<string, Series>}} byId
 * @property {Record<Part, readonly ArmorPiece[]>} armorByPart
 * @property {Record<DecorationKind, readonly Decoration[]>} decorationsByKind
 * @property {Record<string, NamesDoc>} names  by locale (only the locales that were loaded)
 */

/**
 * A weapon as the user describes it (picked from the list or typed in).
 * `setSkill` / `groupSkill` are a Gogma Artian weapon's set and group +1s;
 * whether they count is an unverified mechanic (EvalOptions.gogmaCountsAsPiece).
 * @typedef {object} WeaponInput
 * @property {number[]} slots
 * @property {SkillRef[]} skills
 * @property {string} [setSkill]
 * @property {string} [groupSkill]
 */

/**
 * An appraised talisman the user owns.
 * @typedef {object} UserTalisman
 * @property {SkillRef[]} skills
 * @property {number[]} armorSlots
 * @property {number[]} weaponSlots
 */

/**
 * @typedef {{charm: string} | {user: UserTalisman}} TalismanInput
 */

/**
 * A talisman from the user's list (My Talismans): an appraised talisman with an id.
 * @typedef {UserTalisman & {id: string}} OwnedTalisman
 */

/**
 * What the user asks the solver for.
 *
 * Talisman candidates by mode: "none" -> no talisman; "craftable" -> the
 * data's charms; "mine" -> talismans.owned; "both" -> both lists. If the
 * chosen list is empty, the search runs with no talisman.
 * Decorations by mode: "all" -> unlimited; "mine" -> decorations.owned
 * counts; "none" -> no decorations.
 * Every armor part gets a piece (no empty parts). Filters apply first:
 * rarity range, then `exclude`; a part listed in `include` may only use
 * those pieces. A full armor set (Series.fullSet) is used only whole, so
 * it is offered only when all its pieces pass the filters.
 *
 * @typedef {object} SearchRequest
 * @property {Record<string, number>} skills  wanted level per skill id (any kind)
 * @property {WeaponInput} weapon
 * @property {{mode: 'none'|'craftable'|'mine'|'both', owned: OwnedTalisman[]}} talismans
 * @property {{mode: 'all'|'mine'|'none', owned: Record<string, number>}} decorations
 * @property {{minRarity: number, maxRarity: number, include: Partial<Record<Part, string[]>>, exclude: string[]}} filters
 * @property {{gogmaCountsAsPiece: boolean}} options
 */

/**
 * The identity of a search result: "<talisman>|<head>|<chest>|<arms>|<waist>|<legs>".
 * The talisman part is "charm:<charm id>", "mine:<owned talisman id>" or "-"
 * for none. Decorations are not part of the identity: they are the evidence
 * that the armor combination works.
 * @typedef {string} BuildKey
 */

/**
 * Where decorations go: the weapon, the talisman's armor or weapon slots, or
 * an armor part.
 * @typedef {'weapon'|'talismanArmor'|'talismanWeapon'|Part} SlotSource
 */

/**
 * A complete build to evaluate. Decoration lists line up with the slot lists
 * of their source (index i goes in slot i); null leaves a slot empty.
 * @typedef {object} Build
 * @property {WeaponInput} weapon
 * @property {Partial<Record<Part, string | null>>} armor  piece id per part
 * @property {TalismanInput | null} talisman
 * @property {Partial<Record<SlotSource, (string | null)[]>>} decorations
 */

/**
 * @typedef {object} EvalOptions
 * @property {boolean} [gogmaCountsAsPiece]  count WeaponInput set/group +1s (unverified; default false)
 * @property {Record<string, number> | null} [inventory]  owned decorations; null or absent = unlimited
 */

/**
 * The result of evaluateBuild.
 * @typedef {object} Evaluation
 * @property {boolean} ok  true when there are no issues
 * @property {Issue[]} issues
 * @property {Record<string, {points: number, level: number}>} skills
 *   per skill id with points > 0. Armor and weapon skills: points are the
 *   raw sum and level is capped at max. Set and group skills: points are
 *   the pieces counted and level is the number of thresholds reached.
 * @property {{weapon: number[], armor: number[]}} spareSlots  empty slot sizes, largest first
 * @property {{base: number, max: number}} defense
 * @property {number[]} res
 */

export {};
