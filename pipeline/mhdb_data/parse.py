# SPDX-License-Identifier: GPL-3.0-or-later
"""Parse the mhdb-wilds-data merged files into the pipeline model.

Pure: bytes in (as returned by source.download), a model.Source out. The
field meanings are documented in DOCS/PLAN.md § Data formats and pinned down
by tests/test_mhdb_data_format.py.

What parsing does:
  - keeps only the shipped locales (en, es-419) of every text map;
  - normalizes text: names on one line, descriptions with "\\n" breaks
    (the game's "\\r\\n");
  - turns {"<skill game id>": level} maps into sorted (id, level) tuples;
  - de-duplicates set/group bonus ranks (Gogmazios lists them twice);
  - expands talisman families into one record per rank;
  - skips weapons/ files that hold no weapons (Hunting Horn songs, ...);
  - reads one fact from armor descriptions, the game's "(Full Armor Set)"
    marker (FULL_SET_MARKER), and keeps no other armor text.

What it does not do: judge the data. Dropping records is filters.py's job,
and rule checks are validate.py's. A record that does not have the
documented shape raises ParseError, naming the record.

Entry point: parse(files) -> Source

Design: DOCS/PLAN.md §1, § Data formats; DOCS/IMPLEMENTATION.md M1b.
"""

from __future__ import annotations

import json

from pipeline.model import (
    LOCALES,
    RESISTANCES,
    ArmorPiece,
    ArmorSeries,
    Bonus,
    Decoration,
    Skill,
    SkillLevels,
    Source,
    Talisman,
    Text,
    Weapon,
    WeaponSeries,
)

WEAPONS_PREFIX = "weapons/"

FULL_SET_MARKER = "(Full Armor Set)"
"""Ends the English description of every piece of a series the game equips
only whole (Akuma α at pin 15ab3828; es-419: "(Set de armadura completo)")."""


class ParseError(ValueError):
    """A source record does not have the documented shape."""


def name_text(value: dict | None) -> Text:
    """Locale map -> {locale: one-line text}; missing locales become ""."""
    value = value or {}
    return {locale: " ".join(str(value.get(locale) or "").split()) for locale in LOCALES}


def description_text(value: dict | None) -> Text:
    """Locale map -> {locale: text with "\\n" line breaks, lines trimmed}."""
    value = value or {}
    out = {}
    for locale in LOCALES:
        raw = str(value.get(locale) or "").replace("\r\n", "\n").replace("\r", "\n")
        out[locale] = "\n".join(" ".join(line.split()) for line in raw.split("\n")).strip()
    return out


def skill_levels(value: dict) -> SkillLevels:
    return tuple(sorted((int(key), int(level)) for key, level in value.items()))


def _bonus(value: dict | None) -> Bonus | None:
    if not value:
        return None
    ranks = tuple(sorted({(int(r["pieces"]), int(r["skill_level"])) for r in value["ranks"]}))
    return Bonus(skill_id=int(value["skill_id"]), ranks=ranks)


def _where(relpath: str, record: dict) -> str:
    name = (record.get("names") or {}).get("en") or record.get("game_id", "?")
    return f"{relpath} {name!r}"


def parse_skills(records: list) -> tuple[Skill, ...]:
    out = []
    for record in records:
        try:
            ranks = sorted(record["ranks"], key=lambda r: r["level"])
            out.append(
                Skill(
                    game_id=int(record["game_id"]),
                    kind=record["kind"],
                    name=name_text(record["names"]),
                    description=description_text(record["descriptions"]) if record.get("descriptions") else None,
                    levels=tuple(description_text(r.get("descriptions")) for r in ranks),
                )
            )
        except (KeyError, TypeError, ValueError) as error:
            raise ParseError(f"{_where('Skill.json', record)}: {error!r}") from error
    return tuple(out)


def parse_armor(records: list) -> tuple[ArmorSeries, ...]:
    out = []
    for record in records:
        try:
            pieces = tuple(
                ArmorPiece(
                    part=piece["kind"],
                    name=name_text(piece["names"]),
                    defense=(int(piece["defense"]["base"]), int(piece["defense"]["max"])),
                    res=tuple(int(piece["resistances"][r]) for r in RESISTANCES),
                    slots=tuple(int(s) for s in piece["slots"]),
                    skills=skill_levels(piece["skills"]),
                    full_set_marker=FULL_SET_MARKER in description_text(piece.get("descriptions"))["en"],
                )
                for piece in record["pieces"]
            )
            bonuses = tuple(b for b in (_bonus(record.get("set_bonus")), _bonus(record.get("group_bonus"))) if b)
            out.append(
                ArmorSeries(
                    game_id=int(record["game_id"]),
                    name=name_text(record["names"]),
                    rarity=int(record["rarity"]),
                    bonuses=bonuses,
                    pieces=pieces,
                )
            )
        except (KeyError, TypeError, ValueError) as error:
            raise ParseError(f"{_where('Armor.json', record)}: {error!r}") from error
    return tuple(out)


def parse_decorations(records: list) -> tuple[Decoration, ...]:
    out = []
    for record in records:
        try:
            out.append(
                Decoration(
                    game_id=int(record["game_id"]),
                    name=name_text(record["names"]),
                    kind=record["allowed_on"],
                    size=int(record["level"]),
                    rarity=int(record["rarity"]),
                    skills=skill_levels(record["skills"]),
                )
            )
        except (KeyError, TypeError, ValueError) as error:
            raise ParseError(f"{_where('Accessory.json', record)}: {error!r}") from error
    return tuple(out)


def parse_talismans(records: list) -> tuple[Talisman, ...]:
    out = []
    for record in records:
        try:
            for rank in record["ranks"]:
                out.append(
                    Talisman(
                        family_id=int(record["game_id"]),
                        rank=int(rank["level"]),
                        name=name_text(rank["names"]),
                        rarity=int(rank["rarity"]),
                        skills=skill_levels(rank.get("skills") or {}),
                        appraised=bool(record["is_random"]),
                    )
                )
        except (KeyError, TypeError, ValueError) as error:
            raise ParseError(f"Amulet.json family {record.get('game_id')}: {error!r}") from error
    return tuple(out)


def parse_weapon_series(records: list) -> tuple[WeaponSeries, ...]:
    try:
        return tuple(WeaponSeries(game_id=int(r["game_id"]), name=name_text(r["names"])) for r in records)
    except (KeyError, TypeError, ValueError) as error:
        raise ParseError(f"WeaponSeries.json: {error!r}") from error


def is_weapon_file(records) -> bool:
    return isinstance(records, list) and bool(records) and all(
        isinstance(r, dict) and "slots" in r and "kind" in r for r in records
    )


def parse_weapons(records: list, relpath: str) -> tuple[Weapon, ...]:
    out = []
    for record in records:
        try:
            out.append(
                Weapon(
                    game_id=int(record["game_id"]),
                    type=record["kind"],
                    name=name_text(record["names"]),
                    rarity=int(record["rarity"]),
                    series_id=int(record["series_id"]) if record.get("series_id") is not None else None,
                    slots=tuple(int(s) for s in record["slots"]),
                    skills=skill_levels(record["skills"]),
                )
            )
        except (KeyError, TypeError, ValueError) as error:
            raise ParseError(f"{_where(relpath, record)}: {error!r}") from error
    return tuple(out)


def parse(files: dict[str, bytes]) -> Source:
    """Parses the downloaded files ({relative path: bytes}) into a Source."""

    def load(relpath: str):
        if relpath not in files:
            raise ParseError(f"missing source file: {relpath}")
        return json.loads(files[relpath])

    weapons: list[Weapon] = []
    skipped: list[str] = []
    for relpath in sorted(p for p in files if p.startswith(WEAPONS_PREFIX)):
        records = load(relpath)
        if is_weapon_file(records):
            weapons.extend(parse_weapons(records, relpath))
        else:
            skipped.append(relpath)

    return Source(
        skills=parse_skills(load("Skill.json")),
        series=parse_armor(load("Armor.json")),
        decorations=parse_decorations(load("Accessory.json")),
        talismans=parse_talismans(load("Amulet.json")),
        weapon_series=parse_weapon_series(load("WeaponSeries.json")),
        weapons=tuple(weapons),
        skipped_files=tuple(skipped),
    )
