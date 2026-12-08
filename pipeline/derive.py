# SPDX-License-Identifier: GPL-3.0-or-later
"""Turn the filtered Source into the app's data documents.

Pure: Source + Overrides in; core.json and names.<locale>.json documents
(plain dicts) plus Issues out. emit.py serializes them; validate.py checks
them.

What it derives (DOCS/PLAN.md § Data formats, "Proposed core.json"):
  - ids: slugs of the English name (slugify); weapons are "<type>:<slug>";
  - skill max level (number of levels) and, for set/group skills,
    thresholds = pieces needed per level, taken from the series bonuses that
    name the skill (never hardcoded); disagreeing series are an error;
  - references by id: skills as [[skillId, level], ...] sorted by id;
  - series fullSet: true when every piece carries the game's "(Full Armor
    Set)" marker (the series is equipped only whole); the key is left out
    otherwise; a marker on some pieces but not all is an error
    (mixed-full-set);
  - weapons that share a type and English name and are identical in every
    search field (rarity, slots, skills, series) become one entry (their
    game ids are kept in gameIds; if their translated names disagree, the
    most common one is used, with a warning); a same-name weapon that
    differs gets "-<gameId>" appended, with a warning;
  - limits: part and resistance order from the model, the largest slot size
    seen, and the talisman limits from the overrides file.

Every collection is sorted by id, so output order never depends on source
order.

Entry points: slugify(text), derive(source, overrides) -> Output

Design: DOCS/PLAN.md §1 (Derived fields, Keys), DOCS/IMPLEMENTATION.md M1b.
"""

from __future__ import annotations

import collections
import re
import unicodedata
from dataclasses import dataclass

from pipeline import SCHEMA_VERSION
from pipeline.issues import ERROR, WARNING, Issue
from pipeline.model import LOCALES, PARTS, RESISTANCES, SkillLevels, Source, Text
from pipeline.overrides import Overrides

GREEK = {"α": "alpha", "β": "beta", "γ": "gamma"}
UNKNOWN_SKILL_PREFIX = "?"


def slugify(text: str) -> str:
    """'Rey Dau's Voltage' -> 'rey-daus-voltage'; 'Gore α' -> 'gore-alpha'."""
    for letter, word in GREEK.items():
        text = text.replace(letter, f" {word} ")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    text = text.replace("'", "").replace("’", "")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


@dataclass(frozen=True)
class Output:
    core: dict
    names: dict[str, dict]
    """locale -> names document"""
    issues: tuple[Issue, ...]


def _unique_ids(collection: str, records: list[dict], issues: list[Issue]) -> None:
    counts = collections.Counter(r["id"] for r in records)
    for record_id, n in sorted(counts.items()):
        if n > 1 or not record_id:
            issues.append(Issue(ERROR, "duplicate-id", f"{collection} {record_id!r}", f"{n} records share this id"))


def derive(source: Source, overrides: Overrides) -> Output:
    issues: list[Issue] = []

    skill_ids = {s.game_id: slugify(s.name["en"]) for s in source.skills}

    def refs(levels: SkillLevels) -> list[list]:
        return sorted(([skill_ids.get(g, f"{UNKNOWN_SKILL_PREFIX}{g}"), level] for g, level in levels), key=lambda r: r[0])

    # Thresholds per set/group skill, from every series bonus naming it.
    variants: dict[int, set] = collections.defaultdict(set)
    for series in source.series:
        for bonus in series.bonuses:
            variants[bonus.skill_id].add(bonus.ranks)

    skills, skill_names = [], {locale: {} for locale in LOCALES}
    for s in source.skills:
        record = {"id": skill_ids[s.game_id], "gameId": s.game_id, "kind": s.kind, "max": len(s.levels)}
        if s.kind in ("set", "group"):
            found = variants.get(s.game_id, set())
            if len(found) > 1:
                issues.append(Issue(ERROR, "threshold-conflict", f"skills {record['id']}", f"series disagree: {sorted(found)}"))
            if found:
                ranks = sorted(next(iter(sorted(found))), key=lambda r: r[1])
                record["thresholds"] = [pieces for pieces, _ in ranks]
                if [level for _, level in ranks] != list(range(1, len(ranks) + 1)):
                    issues.append(Issue(ERROR, "bad-thresholds", f"skills {record['id']}", f"levels {ranks}"))
        skills.append(record)
        for locale in LOCALES:
            entry = {"name": s.name[locale]}
            if s.description is not None:
                entry["desc"] = s.description[locale]
            entry["levels"] = [level[locale] for level in s.levels]
            skill_names[locale][record["id"]] = entry

    series_out, armor = [], []
    series_names = {locale: {} for locale in LOCALES}
    armor_names = {locale: {} for locale in LOCALES}
    for s in source.series:
        series_id = slugify(s.name["en"])
        record = {"id": series_id, "gameId": s.game_id, "rarity": s.rarity}
        marked = [piece.full_set_marker for piece in s.pieces]
        if marked and all(marked):
            record["fullSet"] = True
        elif any(marked):
            issues.append(Issue(ERROR, "mixed-full-set", f"series {series_id}", f"{sum(marked)} of {len(marked)} pieces say (Full Armor Set)"))
        series_out.append(record)
        _names(series_names, series_id, s.name)
        for piece in s.pieces:
            piece_id = slugify(piece.name["en"])
            armor.append(
                {
                    "id": piece_id,
                    "series": series_id,
                    "part": piece.part,
                    "rarity": s.rarity,
                    "def": list(piece.defense),
                    "res": list(piece.res),
                    "slots": list(piece.slots),
                    "skills": refs(piece.skills),
                }
            )
            _names(armor_names, piece_id, piece.name)

    decorations, deco_names = [], {locale: {} for locale in LOCALES}
    for d in source.decorations:
        deco_id = slugify(d.name["en"])
        decorations.append(
            {"id": deco_id, "gameId": d.game_id, "kind": d.kind, "size": d.size, "rarity": d.rarity, "skills": refs(d.skills)}
        )
        _names(deco_names, deco_id, d.name)

    charms, charm_names = [], {locale: {} for locale in LOCALES}
    for t in source.talismans:
        charm_id = slugify(t.name["en"])
        charms.append(
            {
                "id": charm_id,
                "gameId": t.family_id,
                "rank": t.rank,
                "rarity": t.rarity,
                "skills": refs(t.skills),
                "armorSlots": [],
                "weaponSlots": [],
            }
        )
        _names(charm_names, charm_id, t.name)

    weapon_series_ids = {ws.game_id: slugify(ws.name["en"]) for ws in source.weapon_series}
    weapon_series_names = {locale: {} for locale in LOCALES}
    for ws in source.weapon_series:
        _names(weapon_series_names, weapon_series_ids[ws.game_id], ws.name)

    groups: dict[tuple[str, str], list] = collections.defaultdict(list)
    for w in source.weapons:
        groups[(w.type, slugify(w.name["en"]))].append(w)
    weapons, weapon_names = [], {locale: {} for locale in LOCALES}
    for (weapon_type, slug), members in groups.items():
        signature = lambda w: (w.rarity, w.slots, w.skills, w.series_id)
        if len({signature(w) for w in members}) == 1:
            batches = [(f"{weapon_type}:{slug}", members)]
            for locale in LOCALES:
                variants = collections.Counter(w.name[locale] for w in members)
                if len(variants) > 1:
                    issues.append(
                        Issue(WARNING, "weapon-name-differs", f"weapons {weapon_type}:{slug}", f"{locale} names {sorted(variants)}; the most common is used")
                    )
        else:
            batches = [(f"{weapon_type}:{slug}-{w.game_id}", [w]) for w in members]
            issues.append(
                Issue(WARNING, "weapon-name-variant", f"weapons {weapon_type}:{slug}", f"{len(members)} different weapons share this name; ids get their game id")
            )
        for weapon_id, batch in batches:
            first = batch[0]
            series = weapon_series_ids.get(first.series_id) if first.series_id is not None else None
            if first.series_id is not None and series is None:
                series = f"{UNKNOWN_SKILL_PREFIX}{first.series_id}"
            weapons.append(
                {
                    "id": weapon_id,
                    "gameIds": sorted(w.game_id for w in batch),
                    "type": weapon_type,
                    "rarity": first.rarity,
                    "series": series,
                    "slots": list(first.slots),
                    "skills": refs(first.skills),
                }
            )
            _names(weapon_names, weapon_id, _majority_name(batch))

    slot_sizes = [s for a in armor for s in a["slots"]] + [s for w in weapons for s in w["slots"]] + [d["size"] for d in decorations]
    limits = {
        "parts": list(PARTS),
        "res": list(RESISTANCES),
        "maxSlotSize": max(slot_sizes, default=0),
        "talisman": {**overrides.talisman_limits, "verified": overrides.limits_verified},
    }

    collections_out = {
        "skills": skills,
        "series": series_out,
        "armor": armor,
        "decorations": decorations,
        "charms": charms,
        "weapons": weapons,
    }
    for name, records in collections_out.items():
        records.sort(key=lambda r: r["id"])
        _unique_ids(name, records, issues)

    core = {"schema": SCHEMA_VERSION, "gameVersion": overrides.game_version, "limits": limits, **collections_out}
    names = {
        locale: {
            "locale": locale,
            "skills": _sorted(skill_names[locale]),
            "series": _sorted(series_names[locale]),
            "armor": _sorted(armor_names[locale]),
            "decorations": _sorted(deco_names[locale]),
            "charms": _sorted(charm_names[locale]),
            "weapons": _sorted(weapon_names[locale]),
            "weaponSeries": _sorted(weapon_series_names[locale]),
        }
        for locale in LOCALES
    }
    return Output(core=core, names=names, issues=tuple(issues))


def _majority_name(records) -> Text:
    """Per locale, the most common name among merged records (ties: lowest game id)."""
    ordered = sorted(records, key=lambda r: r.game_id)
    out = {}
    for locale in LOCALES:
        counts = collections.Counter(r.name[locale] for r in ordered)
        best = max(counts.values())
        out[locale] = next(r.name[locale] for r in ordered if counts[r.name[locale]] == best)
    return out


def _names(target: dict[str, dict], record_id: str, text: Text) -> None:
    for locale in LOCALES:
        target[locale][record_id] = text[locale]


def _sorted(mapping: dict) -> dict:
    return dict(sorted(mapping.items()))
