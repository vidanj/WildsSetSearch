# SPDX-License-Identifier: GPL-3.0-or-later
"""Load and check pipeline/overrides/<gameVersion>.json.

The overrides file is the only place where the pipeline takes data that the
primary source does not provide, or corrects it. Generated output is never
hand-edited; a change goes here, with a reason and a source. It holds:

  limits              talisman limits (not in the source; marked verified or not)
  expectedCounts      the counts observed at the pin ("skills.armor", "armor",
                      "series.fullSet", ...); a difference is a warning, never
                      an error
  exclude             records to drop: {collection, gameId, [type], reason, source}
  crosscheckExplained known Kiranico differences: {section, key, kind, reason};
                      "*" matches anything

Edge module (reads one file); everything else here is pure checking.
Unknown keys, missing reasons and wrong types are errors, so a typo cannot
silently change the data.

Entry point: load_overrides(game_version, directory) -> Overrides

Design: DOCS/PLAN.md §1 (Filters and overrides), CLAUDE.md "Never hand-edit
generated data".
"""

from __future__ import annotations

import json
import pathlib
from dataclasses import dataclass

OVERRIDES_DIR = pathlib.Path(__file__).resolve().parent / "overrides"

EXCLUDABLE = ("series", "decorations", "talismans", "weapons")
TOP_KEYS = {"gameVersion", "limits", "expectedCounts", "exclude", "crosscheckExplained"}
TALISMAN_LIMITS = ("maxSkills", "maxArmorSlots", "maxWeaponSlots")


class OverridesError(ValueError):
    """The overrides file is missing, malformed or incomplete."""


@dataclass(frozen=True)
class Exclusion:
    collection: str
    game_id: int
    type: str | None
    reason: str
    source: str


@dataclass(frozen=True)
class Explained:
    section: str
    key: str
    kind: str
    reason: str

    def matches(self, section: str, key: str, kind: str) -> bool:
        return all(want in ("*", got) for want, got in ((self.section, section), (self.key, key), (self.kind, kind)))


@dataclass(frozen=True)
class Overrides:
    game_version: str
    talisman_limits: dict[str, int]
    limits_verified: bool
    limits_source: str
    expected_counts: dict[str, int]
    exclude: tuple[Exclusion, ...]
    explained: tuple[Explained, ...]

    def explanation(self, section: str, key: str, kind: str) -> str | None:
        for entry in self.explained:
            if entry.matches(section, key, kind):
                return entry.reason
        return None


def parse_overrides(data: dict, game_version: str) -> Overrides:
    """Checks the decoded JSON and builds Overrides; raises OverridesError listing every problem."""
    problems: list[str] = []
    if not isinstance(data, dict):
        raise OverridesError("overrides: top level must be an object")
    for key in sorted(set(data) - TOP_KEYS):
        problems.append(f"unknown key {key!r}")
    for key in sorted(TOP_KEYS - set(data)):
        problems.append(f"missing key {key!r}")
    if problems:
        raise OverridesError("overrides: " + "; ".join(problems))

    if data["gameVersion"] != game_version:
        problems.append(f"gameVersion {data['gameVersion']!r} does not match {game_version!r}")

    limits = data["limits"]
    talisman = limits.get("talisman") if isinstance(limits, dict) else None
    if not isinstance(talisman, dict) or set(talisman) != set(TALISMAN_LIMITS):
        problems.append(f"limits.talisman must have exactly {list(TALISMAN_LIMITS)}")
        talisman = {}
    elif not all(isinstance(v, int) and not isinstance(v, bool) and v >= 0 for v in talisman.values()):
        problems.append("limits.talisman values must be non-negative integers")
    if not isinstance(limits.get("verified"), bool):
        problems.append("limits.verified must be true or false")
    if not (isinstance(limits.get("source"), str) and limits["source"].strip()):
        problems.append("limits.source must say where the limits come from")

    counts = {k: v for k, v in data["expectedCounts"].items() if not k.startswith("_")}
    if not all(isinstance(v, int) and not isinstance(v, bool) for v in counts.values()):
        problems.append("expectedCounts values must be integers")

    exclusions = []
    for i, entry in enumerate(data["exclude"]):
        where = f"exclude[{i}]"
        if not isinstance(entry, dict) or entry.get("collection") not in EXCLUDABLE:
            problems.append(f"{where}: collection must be one of {list(EXCLUDABLE)}")
            continue
        if set(entry) - {"collection", "gameId", "type", "reason", "source"}:
            problems.append(f"{where}: unknown keys {sorted(set(entry) - {'collection', 'gameId', 'type', 'reason', 'source'})}")
        if not isinstance(entry.get("gameId"), int):
            problems.append(f"{where}: gameId must be an integer")
            continue
        if entry["collection"] == "weapons" and not entry.get("type"):
            problems.append(f"{where}: weapons need a type (game ids repeat across types)")
        for field in ("reason", "source"):
            if not (isinstance(entry.get(field), str) and entry[field].strip()):
                problems.append(f"{where}: {field} is required")
        exclusions.append(
            Exclusion(entry["collection"], entry["gameId"], entry.get("type"), entry.get("reason", ""), entry.get("source", ""))
        )

    explained = []
    for i, entry in enumerate(data["crosscheckExplained"]):
        where = f"crosscheckExplained[{i}]"
        if not isinstance(entry, dict) or set(entry) != {"section", "key", "kind", "reason"}:
            problems.append(f"{where}: needs exactly section, key, kind and reason")
            continue
        if not all(isinstance(entry[k], str) and entry[k].strip() for k in entry):
            problems.append(f"{where}: every field must be a non-empty string")
            continue
        explained.append(Explained(entry["section"], entry["key"], entry["kind"], entry["reason"]))

    if problems:
        raise OverridesError("overrides: " + "; ".join(problems))
    return Overrides(
        game_version=game_version,
        talisman_limits=dict(talisman),
        limits_verified=limits["verified"],
        limits_source=limits["source"],
        expected_counts=counts,
        exclude=tuple(exclusions),
        explained=tuple(explained),
    )


def load_overrides(game_version: str, directory: pathlib.Path = OVERRIDES_DIR) -> Overrides:
    path = directory / f"{game_version}.json"
    if not path.is_file():
        raise OverridesError(f"no overrides file for game version {game_version}: {path}")
    try:
        data = json.loads(path.read_text("utf-8"))
    except ValueError as error:
        raise OverridesError(f"{path.name}: invalid JSON: {error}") from error
    return parse_overrides(data, game_version)
