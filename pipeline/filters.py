# SPDX-License-Identifier: GPL-3.0-or-later
"""Drop source records the app must not offer, by explicit, named rules.

Pure: Source + Overrides in, (Source, [Drop]) out. Every dropped record is
returned as a Drop, so the build report lists all of them; nothing
disappears silently.

Rules:
  no-pieces           an armor series with no pieces (cosmetic, e.g. "Fluffy Tail")
  appraised-talisman  a random talisman family: users enter their own talismans
  override            listed in overrides/<ver>.json "exclude", with its reason

Design: DOCS/PLAN.md §1 (Filters and overrides), § Data formats.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from pipeline.model import Source
from pipeline.overrides import Overrides


@dataclass(frozen=True)
class Drop:
    collection: str
    name: str
    """English name, for the report."""
    rule: str
    detail: str


def apply_filters(source: Source, overrides: Overrides) -> tuple[Source, list[Drop]]:
    drops: list[Drop] = []
    excluded = {(e.collection, e.type, e.game_id): e for e in overrides.exclude}

    def by_override(collection: str, game_id: int, name: str, type_: str | None = None) -> bool:
        entry = excluded.get((collection, type_, game_id))
        if entry:
            drops.append(Drop(collection, name, "override", f"{entry.reason} (source: {entry.source})"))
        return entry is not None

    series = []
    for s in source.series:
        if not s.pieces:
            drops.append(Drop("series", s.name["en"], "no-pieces", "series has no armor pieces (cosmetic)"))
        elif not by_override("series", s.game_id, s.name["en"]):
            series.append(s)

    decorations = [d for d in source.decorations if not by_override("decorations", d.game_id, d.name["en"])]

    talismans = []
    seen_appraised: set[int] = set()
    for t in source.talismans:
        if t.appraised:
            if t.family_id not in seen_appraised:
                seen_appraised.add(t.family_id)
                drops.append(Drop("talismans", t.name["en"], "appraised-talisman", f"random talisman, rarity {t.rarity}; users enter their own"))
        elif not by_override("talismans", t.family_id, t.name["en"]):
            talismans.append(t)

    weapons = [w for w in source.weapons if not by_override("weapons", w.game_id, w.name["en"], w.type)]

    filtered = replace(
        source,
        series=tuple(series),
        decorations=tuple(decorations),
        talismans=tuple(talismans),
        weapons=tuple(weapons),
    )
    return filtered, drops
