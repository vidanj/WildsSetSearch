# SPDX-License-Identifier: GPL-3.0-or-later
"""Read Kiranico `.txt` pages (React Server Components payloads).

Pure: page text in, small frozen records out. The payload format is
documented in DOCS/PLAN.md § Data formats (Kiranico) and pinned down by
tests/test_kiranico_format.py:

  - one `<hex id>:<value>` record per line; the page data is the JSON tree
    on the longest line;
  - data sits in tables: lists of {"type": "tr"} rows of {"type": "td"} cells;
  - links are {"type": "a", "props": {"hrefs": {locale: path}, "children": ...}};
  - text is {"type": "tx", "props": {"children": {locale: text}}};
  - slots are "[3]" strings (armor pages) or a "decoration_slots" element
    (weapon list); skills are links to /data/skills/... reading "Name +N".

Cells are found by element type, not by column position, wherever possible,
so a reordered column does not break the parser.

Entry points (each takes the page text):
    parse_index(text)          -> [IndexRow]     skills, armor-series, decorations
    parse_skills_index(text)   -> [SkillRow]     with table number and thresholds
    parse_armor_series(text)   -> [PieceRow]     one per piece
    parse_decoration(text)     -> [(Text, level)]
    parse_weapons_index(text)  -> [WeaponRow]

Design: DOCS/PLAN.md § Data formats (Kiranico), DOCS/IMPLEMENTATION.md M1b.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

from pipeline.kiranico.locales import localized_text
from pipeline.model import LOCALES, Text

SKILL_PATH = "/data/skills/"
_SKILL_TEXT = re.compile(r"^(?P<name>.+?)\s*\+(?P<level>\d+)$")
_THRESHOLD = re.compile(r"(\d+)\s*→")
_SLOT = re.compile(r"^\[(\d)\]$")
_LEVEL = re.compile(r"^Lv(\d+)$")


class KiranicoParseError(ValueError):
    """A page does not have the documented structure."""


@dataclass(frozen=True)
class IndexRow:
    name: Text
    hrefs: dict
    table: int


@dataclass(frozen=True)
class SkillRow:
    name: Text
    table: int
    thresholds: tuple[int, ...]
    """Piece counts read from "2 → … 4 → …" (set/group tables); empty otherwise."""


@dataclass(frozen=True)
class PieceRow:
    part: str
    name: Text
    defense: int | None
    """Base defense (Kiranico shows no max)."""
    res: tuple[int, ...] | None
    slots: tuple[int, ...] | None
    skills: tuple[tuple[str, int], ...] | None
    """((English skill name, level), ...)"""


@dataclass(frozen=True)
class WeaponRow:
    name: Text
    table: int
    slots: tuple[int, ...]
    skills: tuple[tuple[str, int], ...]


# -- generic tree helpers ------------------------------------------------


def payload_tree(text: str):
    lines = [line for line in text.split("\n") if line]
    if not lines or not all(re.match(r"^[0-9a-f]+:", line) for line in lines):
        raise KiranicoParseError("not an RSC payload (expected <hex id>:<value> lines)")
    try:
        return json.loads(max(lines, key=len).split(":", 1)[1])
    except ValueError as error:
        raise KiranicoParseError(f"data line is not JSON: {error}") from error


def tables(tree) -> list[list[dict]]:
    found: list[list[dict]] = []

    def walk(node) -> None:
        if isinstance(node, dict):
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            if node and all(isinstance(x, dict) and x.get("type") == "tr" for x in node):
                found.append(node)
            for value in node:
                walk(value)

    walk(tree)
    return found


def cells(row: dict) -> list:
    children = (row.get("props") or {}).get("children")
    return children if isinstance(children, list) else [children]


def find(node, predicate) -> list[dict]:
    out: list[dict] = []

    def walk(n) -> None:
        if isinstance(n, dict):
            if predicate(n):
                out.append(n)
            for value in n.values():
                walk(value)
        elif isinstance(n, list):
            for value in n:
                walk(value)

    walk(node)
    return out


def text(node, locale: str = "en") -> str:
    """Visible text of a node in one locale; images and empty nodes give ""."""
    if node is None or isinstance(node, bool):
        return ""
    if isinstance(node, (str, int, float)):
        return str(node)
    if isinstance(node, list):
        return " ".join(t for t in (text(x, locale) for x in node) if t)
    if isinstance(node, dict):
        props = node.get("props") or {}
        if node.get("type") == "tx":
            return localized_text(props.get("children"), locale)
        return text(props.get("children"), locale)
    return ""


def names(node) -> Text | None:
    """{locale: text} of the first tx node with a locale map, or None."""
    for tx in find(node, lambda n: n.get("type") == "tx"):
        children = (tx.get("props") or {}).get("children")
        if isinstance(children, dict) and children.get("en"):
            return {locale: " ".join(str(children.get(locale) or "").split()) for locale in LOCALES}
    return None


def links(node) -> list[dict]:
    return find(node, lambda n: n.get("type") == "a" and isinstance((n.get("props") or {}).get("hrefs"), dict))


def skill_links(node) -> tuple[tuple[str, int], ...]:
    """Skills linked in a node, as ((English name, level), ...), in page order."""
    out = []
    for link in links(node):
        if not str(link["props"]["hrefs"].get("en", "")).startswith(SKILL_PATH):
            continue
        match = _SKILL_TEXT.match(" ".join(text(link["props"].get("children")).split()))
        if not match:
            raise KiranicoParseError(f"skill link text is not 'Name +N': {text(link)!r}")
        out.append((match["name"], int(match["level"])))
    return tuple(out)


# -- page readers ----------------------------------------------------------


def parse_index(page: str) -> list[IndexRow]:
    """Rows that start with a named link (index pages); thumbnail-only rows are skipped."""
    rows = []
    for number, table in enumerate(tables(payload_tree(page))):
        for row in table:
            first = next((found[0] for found in (links(cell) for cell in cells(row)) if found), None)
            if first is None:
                continue
            row_names = names(first)
            if row_names:
                rows.append(IndexRow(name=row_names, hrefs=dict(first["props"]["hrefs"]), table=number))
    return rows


def parse_skills_index(page: str) -> list[SkillRow]:
    out = []
    for number, table in enumerate(tables(payload_tree(page))):
        for row in table:
            row_cells = cells(row)
            link = links(row_cells[0]) if row_cells else []
            row_names = names(link[0]) if link else None
            if not row_names:
                continue
            rest = " ".join(text(c) for c in row_cells[1:])
            out.append(SkillRow(name=row_names, table=number, thresholds=tuple(int(n) for n in _THRESHOLD.findall(rest))))
    return out


def parse_armor_series(page: str) -> list[PieceRow]:
    """One PieceRow per piece, merging the defense/resistance and slots/skills tables."""
    pieces: dict[str, dict] = {}
    order: list[str] = []
    for table in tables(payload_tree(page)):
        for row in table:
            row_cells = cells(row)
            row_names = names(row)
            if not row_names or len(row_cells) < 3:
                continue
            values = [(c.get("props") or {}).get("children") if isinstance(c, dict) else None for c in row_cells]
            part = values[0] if isinstance(values[0], str) else None
            if not part:
                continue  # the description table: name + flavor text, no part label
            key = row_names["en"]
            if key not in pieces:
                pieces[key] = {"part": part.lower(), "name": row_names, "defense": None, "res": None, "slots": None, "skills": None}
                order.append(key)
            numbers = values[2:]
            if len(numbers) >= 6 and all(isinstance(v, int) and not isinstance(v, bool) for v in numbers[:6]):
                pieces[key]["defense"] = numbers[0]
                pieces[key]["res"] = tuple(numbers[1:6])
                continue
            slot_cell = values[2]
            if isinstance(slot_cell, list) and slot_cell and all(isinstance(s, str) and _SLOT.match(s) for s in slot_cell):
                pieces[key]["slots"] = tuple(int(_SLOT.match(s)[1]) for s in slot_cell if s != "[0]")
                pieces[key]["skills"] = skill_links(row_cells[3:])
    return [PieceRow(**pieces[key]) for key in order]


def parse_decoration(page: str) -> list[tuple[Text, int]]:
    out = []
    for table in tables(payload_tree(page)):
        for row in table:
            link = links(row)
            level = next((int(m[1]) for m in (_LEVEL.match(text(c).strip()) for c in cells(row)) if m), None)
            row_names = names(link[0]) if link else None
            if row_names and level is not None:
                out.append((row_names, level))
    return out


def parse_weapons_index(page: str) -> list[WeaponRow]:
    out = []
    for number, table in enumerate(tables(payload_tree(page))):
        for row in table:
            weapon_links = [l for l in links(row) if str(l["props"]["hrefs"].get("en", "")).startswith("/data/weapons/")]
            row_names = names(weapon_links[0]) if weapon_links else None
            if not row_names:
                continue
            slot_nodes = find(row, lambda n: n.get("type") == "decoration_slots")
            slots = tuple(s for s in (slot_nodes[0]["props"].get("slots") or []) if s) if slot_nodes else ()
            out.append(
                WeaponRow(name=row_names, table=number, slots=tuple(sorted(slots, reverse=True)), skills=skill_links(row))
            )
    return out
