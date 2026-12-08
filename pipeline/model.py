# SPDX-License-Identifier: GPL-3.0-or-later
"""The pipeline's normalized source model (frozen dataclasses).

Pure: no I/O. mhdb_data/parse.py builds a `Source` from the raw files;
filters.py drops records from it; derive.py turns it into the output
documents (core.json + names). Records keep the source's integer game ids
here; slugs are assigned later, in derive.py.

Text is kept for the locales the app ships only (LOCALES), as a plain
{locale: text} dict.

Design: DOCS/PLAN.md §1 (Data pipeline), § Data formats.
"""

from __future__ import annotations

from dataclasses import dataclass, field

LOCALES = ("en", "es-419")
"""Locales the app ships, in fallback order."""

PARTS = ("head", "chest", "arms", "waist", "legs")
"""Armor piece kinds, in the game's equipment order."""

RESISTANCES = ("fire", "water", "thunder", "ice", "dragon")
"""Resistance order, as the source lists them."""

SKILL_KINDS = ("armor", "weapon", "set", "group")
DECORATION_KINDS = ("armor", "weapon")

Text = dict[str, str]
"""{locale: text} for LOCALES. A missing translation is the empty string."""

SkillLevels = tuple[tuple[int, int], ...]
"""((skill game id, level), ...), sorted by game id."""


@dataclass(frozen=True)
class Skill:
    game_id: int
    kind: str
    name: Text
    description: Text | None
    """None for set/group skills, which only describe their levels."""
    levels: tuple[Text, ...]
    """Per-level effect text; levels[0] is level 1. len(levels) is the max level."""


@dataclass(frozen=True)
class Bonus:
    """A series' set or group bonus: the source of a skill's thresholds."""

    skill_id: int
    ranks: tuple[tuple[int, int], ...]
    """((pieces needed, skill level), ...), de-duplicated and sorted."""


@dataclass(frozen=True)
class ArmorPiece:
    part: str
    name: Text
    defense: tuple[int, int]
    """(base, max)"""
    res: tuple[int, ...]
    """In RESISTANCES order."""
    slots: tuple[int, ...]
    """Slot sizes, largest first."""
    skills: SkillLevels
    """Includes the piece's set and group +1s."""
    full_set_marker: bool = False
    """The game's description marks the piece "(Full Armor Set)": its series
    is equipped only whole (all parts at once). derive.py turns this into the
    series' fullSet flag."""


@dataclass(frozen=True)
class ArmorSeries:
    game_id: int
    name: Text
    rarity: int
    bonuses: tuple[Bonus, ...]
    pieces: tuple[ArmorPiece, ...]


@dataclass(frozen=True)
class Decoration:
    game_id: int
    name: Text
    kind: str
    """"armor" or "weapon": which slots it fits."""
    size: int
    rarity: int
    skills: SkillLevels


@dataclass(frozen=True)
class Talisman:
    """One craftable talisman (one rank of a family) or an appraised family."""

    family_id: int
    rank: int
    name: Text
    rarity: int
    skills: SkillLevels
    appraised: bool
    """True for random (appraised) talismans, which users enter themselves."""


@dataclass(frozen=True)
class WeaponSeries:
    game_id: int
    name: Text


@dataclass(frozen=True)
class Weapon:
    game_id: int
    """Unique only within its type."""
    type: str
    name: Text
    rarity: int
    series_id: int | None
    slots: tuple[int, ...]
    skills: SkillLevels


@dataclass(frozen=True)
class Source:
    """Everything the pipeline reads from the primary source."""

    skills: tuple[Skill, ...]
    series: tuple[ArmorSeries, ...]
    decorations: tuple[Decoration, ...]
    talismans: tuple[Talisman, ...]
    weapon_series: tuple[WeaponSeries, ...]
    weapons: tuple[Weapon, ...]
    skipped_files: tuple[str, ...] = field(default=())
    """Files under weapons/ that hold no weapons (Hunting Horn songs, ...)."""
