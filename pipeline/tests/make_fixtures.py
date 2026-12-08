# SPDX-License-Identifier: GPL-3.0-or-later
"""Regenerate the parser test fixtures from the pipeline cache.

Developer tool, offline only: it reads pipeline/.cache (fill it first with
`python -m pipeline.mhdb_data.source` and the Kiranico fetches) and writes
small, faithful slices of the real source files:

    pipeline/tests/fixtures/mhdb_data/<same relative paths as the source>
    pipeline/tests/fixtures/kiranico/<page path with "/" as "__">.txt

Usage::

    python -m pipeline.tests.make_fixtures

mhdb_data slices keep whole records, unmodified, chosen by English name
(SELECTION below) to cover every format case the parser must handle. Every
skill those records reference is included, so references resolve.
Kiranico slices keep each page's RSC payload line structure, with every data
table cut to its first rows. They are also stripped to the two locales the
app ships (en, es-419): Kiranico publishes no license, so the repo keeps only
the minimum its tests need. mhdb-wilds-data slices (GPL-3.0) stay whole.

Fixtures are regenerated, never hand-edited. When the pin moves, re-run this
and review the diff.

Design: DOCS/IMPLEMENTATION.md M1a (Fixtures), DOCS/PLAN.md § Data formats.
"""

from __future__ import annotations

import json
import pathlib
import re
import sys

from pipeline import KIRANICO_BASE
from pipeline.fetch import CACHE_DIR, Fetcher
from pipeline.mhdb_data.source import download, load_pin

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"

SELECTION = {
    "Armor.json": [
        "Gore α",  # set +1 and group +1 on every piece
        "Gogmazios α",  # two set +1s per piece; series set_bonus lists one, with duplicated ranks
        "Gogmazios β",  # series set_bonus names a skill most pieces lack
        "Conga α",  # group bonus only
        "Kunafa α",  # 4 pieces
        "Skull Mask α",  # single-piece series
        "Arkveld γ",  # 1.041 content, Greek letter
        "Akuma α",  # "(Full Armor Set)": equipped only whole; crafting inputs on the head only
        "Fluffy Tail",  # zero pieces (cosmetic): must be filtered out
    ],
    "Accessory.json": [
        "Water Res Jewel [1]",  # armor, size 1
        "Destroyer Jewel [2]",  # armor, size 2
        "Flayer Jewel [3]",  # armor, size 3
        "Guardian/Blaze Jwl [3]",  # weapon, 2 skills (Lv3 + Lv1); Kiranico spells it "Guardianblaze Jwl [3]"
        "Attack Jewel [1]",  # weapon, 1 skill
        "Crit Stat/Handicraft Jwl [3]",  # weapon, 2 skills, "/" in the name
    ],
    "Amulet.json": [
        "Windproof Charm I",  # craftable, 3 ranks (matched on any rank's name)
        "Unknown Charm",  # is_random: appraised, user-entered, no skills
    ],
    "weapons/GreatSword.json": [
        "Hope Blade I",  # no slots, no skills
        "Hope Blade III",  # 2 skills
        "Ostrak Oblivion",  # rarity 8, [3,3,3], no skills; three records share the name
        "Artian Blade I",  # Artian, no skills
    ],
    "weapons/Bow.json": [
        "Calamitous Angel",  # duplicate-name trio in another weapon type (no sharpness keys)
    ],
    "weapons/HuntingHornSongs.json": None,  # not weapons: keep 2 records to test that they are skipped
}

KIRANICO_PAGES = {
    "/data/skills": 3,
    "/data/armor-series": 4,
    "/data/decorations": 3,
    "/data/weapons": 2,
    "/data/armor-series/gore-a": None,
    "/data/armor-series/gogmazios-a": None,
    "/data/decorations/guardianblaze-jwl-3": None,
    "/es-419/data/decorations/j-guardianfuego-3": None,
}
"""Page path -> rows kept per data table (None keeps the whole page)."""


def _en(record: dict) -> str:
    return (record.get("names") or {}).get("en", "")


def _matches(record: dict, names: list[str]) -> bool:
    if _en(record) in names:
        return True
    return any((rank.get("names") or {}).get("en") in names for rank in record.get("ranks", []) if "names" in rank)


def _skill_refs(record) -> set[int]:
    refs: set[int] = set()
    if isinstance(record, dict):
        for key, value in record.items():
            if key == "skills" and isinstance(value, dict):
                refs.update(int(k) for k in value)
            elif key in ("set_bonus", "group_bonus") and isinstance(value, dict):
                refs.add(int(value["skill_id"]))
            else:
                refs |= _skill_refs(value)
    elif isinstance(record, list):
        for item in record:
            refs |= _skill_refs(item)
    return refs


def _close_over_thresholds(picked: list, all_series: list, all_skills: list) -> list:
    """Adds series until every set/group +1 on a picked piece has a series giving its thresholds.

    Thresholds live on series (set_bonus / group_bonus), but a piece can carry
    another series' set skill (Gogmazios). For each missing skill, the
    smallest series naming it as its bonus is added (ties by English name),
    repeating until nothing is missing. The result keeps source order.
    """
    kinds = {s["game_id"]: s["kind"] for s in all_skills}

    def bonus_ids(series):
        return {b["skill_id"] for b in (series.get("set_bonus"), series.get("group_bonus")) if b}

    chosen = {s["game_id"] for s in picked}
    while True:
        selected = [s for s in all_series if s["game_id"] in chosen]
        carried = {
            int(k) for s in selected for p in s["pieces"] for k in p["skills"] if kinds[int(k)] in ("set", "group")
        }
        missing = carried - set().union(*(bonus_ids(s) for s in selected))
        if not missing:
            return selected
        for skill_id in sorted(missing):
            sources = [s for s in all_series if skill_id in bonus_ids(s)]
            if not sources:
                raise SystemExit(f"no series gives thresholds for skill {skill_id}")
            best = min(sources, key=lambda s: (len(s["pieces"]), len(json.dumps(s)), _en(s)))
            chosen.add(best["game_id"])


def mhdb_data_slices(files: dict[str, bytes]) -> dict[str, list]:
    slices: dict[str, list] = {}
    for relpath, names in SELECTION.items():
        records = json.loads(files[relpath])
        if names is None:
            slices[relpath] = records[:2]
            continue
        picked = [r for r in records if _matches(r, names)]
        found = {_en(r) for r in picked} | {
            (rank.get("names") or {}).get("en") for r in picked for rank in r.get("ranks", []) if "names" in rank
        }
        missing = [n for n in names if n not in found]
        if missing:
            raise SystemExit(f"{relpath}: not found at this pin: {missing}")
        slices[relpath] = picked
    all_skills = json.loads(files["Skill.json"])
    slices["Armor.json"] = _close_over_thresholds(slices["Armor.json"], json.loads(files["Armor.json"]), all_skills)
    referenced = set().union(*(_skill_refs(records) for records in slices.values()))
    slices["Skill.json"] = [s for s in all_skills if s["game_id"] in referenced]
    series_ids = {w["series_id"] for relpath, records in slices.items() if relpath.startswith("weapons/") for w in records if "series_id" in w}
    slices["WeaponSeries.json"] = [s for s in json.loads(files["WeaponSeries.json"]) if s["game_id"] in series_ids]
    return slices


def _trim_tables(node, keep: int):
    if isinstance(node, dict):
        return {k: _trim_tables(v, keep) for k, v in node.items()}
    if isinstance(node, list):
        if node and all(isinstance(x, dict) and x.get("type") == "tr" for x in node):
            node = node[:keep]
        return [_trim_tables(x, keep) for x in node]
    return node


KEPT_LOCALES = ("en", "es-419")
_LOCALE_TAG = re.compile(r"^[a-z]{2}(-[A-Za-z0-9]+)?$")


def _keep_locales(node):
    """Reduces every locale map ({"ja":…, "en":…, …}) and language-map list
    ([{"version": "ja", "url": …}, …]) to KEPT_LOCALES."""
    if isinstance(node, dict):
        if "en" in node and len(node) > 2 and all(_LOCALE_TAG.match(k) for k in node):
            return {k: node[k] for k in KEPT_LOCALES if k in node}
        return {k: _keep_locales(v) for k, v in node.items()}
    if isinstance(node, list):
        if node and all(isinstance(x, dict) and set(x) == {"version", "url"} for x in node):
            return [x for x in node if x["version"] in KEPT_LOCALES]
        return [_keep_locales(x) for x in node]
    return node


def kiranico_slice(payload: str, keep: int | None) -> str:
    """Trims data tables to `keep` rows (None keeps all) and strips locales on every JSON line."""
    lines = payload.split("\n")
    biggest = max(range(len(lines)), key=lambda i: len(lines[i]))
    for index, line in enumerate(lines):
        key, sep, value = line.partition(":")
        if not sep:
            continue
        try:
            tree = json.loads(value)
        except ValueError:
            continue  # module references (I[...]) and text chunks stay as they are
        if index == biggest and keep is not None:
            tree = _trim_tables(tree, keep)
        lines[index] = f"{key}:{json.dumps(_keep_locales(tree), ensure_ascii=False, separators=(',', ':'))}"
    return "\n".join(lines)


def _write(path: pathlib.Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, "utf-8", newline="\n")


def main() -> int:
    fetcher = Fetcher(CACHE_DIR, offline=True)
    pin = load_pin()
    for relpath, records in mhdb_data_slices(download(fetcher, pin)).items():
        _write(FIXTURES / "mhdb_data" / relpath, json.dumps(records, ensure_ascii=False, indent=2) + "\n")
        print(f"mhdb_data/{relpath}: {len(records)} records")
    for page, keep in KIRANICO_PAGES.items():
        response = fetcher.get(f"{KIRANICO_BASE}{page}.txt", expect_type="text/plain")
        if response is None:
            raise SystemExit(f"Kiranico page not cached: {page}")
        name = page.strip("/").replace("/", "__") + ".txt"
        _write(FIXTURES / "kiranico" / name, kiranico_slice(response.text(), keep))
        print(f"kiranico/{name}: {'whole page' if keep is None else f'{keep} rows per table'}")
    _write(
        FIXTURES / "source.json",
        json.dumps(
            {
                "mhdbData": {"repo": pin.repo, "commit": pin.commit, "license": pin.license},
                "kiranico": {"base": KIRANICO_BASE, "pages": list(KIRANICO_PAGES)},
            },
            indent=2,
        )
        + "\n",
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
