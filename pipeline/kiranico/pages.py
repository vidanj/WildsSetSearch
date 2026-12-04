# SPDX-License-Identifier: GPL-3.0-or-later
"""Fetch the Kiranico pages the cross-check needs.

Edge module (network through pipeline.fetch.Fetcher only). The request
budget is about 45 pages (DOCS/PLAN.md § Data formats):

  - 4 index pages: skills, armor series, decorations, weapons. Names in en
    and es-419, counts, set/group thresholds, weapon slots and skills.
  - a deterministic sample of detail pages: SAMPLE_SERIES armor series
    (defense, resistances, slots, skills per piece) and SAMPLE_DECORATIONS
    decorations (skill levels). Evenly spaced over the index, sorted by
    English path, so every run samples the same pages.

Detail page paths come from the index rows' language maps (locales.py),
never from guessed slugs. Pages are cached; by default a cached page is not
re-requested (Kiranico is frozen at 1.040), and refresh=True revalidates.

Entry point: fetch_kiranico(fetcher, refresh=False) -> KiranicoData

Design: DOCS/PLAN.md §1 (Cross-check), CLAUDE.md "Scraper etiquette".
"""

from __future__ import annotations

from dataclasses import dataclass, field

from pipeline import KIRANICO_BASE
from pipeline.fetch import Fetcher, FetchError
from pipeline.kiranico import parse
from pipeline.kiranico.locales import localized_path

INDEX_PAGES = {
    "skills": "/data/skills",
    "series": "/data/armor-series",
    "decorations": "/data/decorations",
    "weapons": "/data/weapons",
}
SAMPLE_SERIES = 25
SAMPLE_DECORATIONS = 15


@dataclass
class KiranicoData:
    skills: list[parse.SkillRow]
    series: list[parse.IndexRow]
    decorations: list[parse.IndexRow]
    weapons: list[parse.WeaponRow]
    series_details: dict[str, list[parse.PieceRow]] = field(default_factory=dict)
    """English series name -> pieces"""
    decoration_details: dict[str, list] = field(default_factory=dict)
    """English decoration name -> [(skill names, level)]"""
    pages: list[str] = field(default_factory=list)
    """Every page path read, in order."""


def sample(items: list, n: int) -> list:
    """n evenly spaced items (all of them if there are fewer)."""
    if len(items) <= n:
        return list(items)
    return [items[(i * len(items)) // n] for i in range(n)]


def fetch_kiranico(
    fetcher: Fetcher,
    *,
    refresh: bool = False,
    sample_series: int = SAMPLE_SERIES,
    sample_decorations: int = SAMPLE_DECORATIONS,
) -> KiranicoData:
    pages: list[str] = []

    def get(path: str) -> str:
        response = fetcher.get(f"{KIRANICO_BASE}{path}.txt", expect_type="text/plain", revalidate=refresh)
        if response is None:
            raise FetchError(f"Kiranico page missing: {path}")
        pages.append(path)
        return response.text()

    data = KiranicoData(
        skills=parse.parse_skills_index(get(INDEX_PAGES["skills"])),
        series=parse.parse_index(get(INDEX_PAGES["series"])),
        decorations=parse.parse_index(get(INDEX_PAGES["decorations"])),
        weapons=parse.parse_weapons_index(get(INDEX_PAGES["weapons"])),
    )
    by_path = lambda rows: sorted(rows, key=lambda r: localized_path(r.hrefs, "en"))
    for row in sample(by_path(data.series), sample_series):
        data.series_details[row.name["en"]] = parse.parse_armor_series(get(localized_path(row.hrefs, "en")))
    for row in sample(by_path(data.decorations), sample_decorations):
        data.decoration_details[row.name["en"]] = parse.parse_decoration(get(localized_path(row.hrefs, "en")))
    data.pages = pages
    return data
