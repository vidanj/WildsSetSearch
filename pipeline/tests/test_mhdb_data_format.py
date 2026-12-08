# SPDX-License-Identifier: GPL-3.0-or-later
"""Source-format contract for mhdb-wilds-data (DOCS/PLAN.md § Data formats).

Each check turns one documented assumption about the merged files into code.
The checks run on:

  - the committed fixtures (always, including CI);
  - the full pinned dataset, when pipeline/.cache holds it (local runs; fill
    it with `python -m pipeline.mhdb_data.source`). Skipped otherwise.

If the source changes shape when the pin moves, these fail before any parser
or generated data is touched. Checks return lists of problems, so one run
reports everything.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md § Data formats, DOCS/IMPLEMENTATION.md M1a.
"""

import collections
import json
import pathlib
import unittest

from pipeline.fetch import CACHE_DIR, Fetcher, FetchError
from pipeline.mhdb_data.source import download, load_pin

FIXTURE_DIR = pathlib.Path(__file__).resolve().parent / "fixtures" / "mhdb_data"
PARTS = {"head", "chest", "arms", "waist", "legs"}
RESISTANCES = ["fire", "water", "thunder", "ice", "dragon"]
SKILL_KINDS = {"armor", "weapon", "set", "group"}
FULL_SET_MARKER = "(Full Armor Set)"


def _full_set_marked(piece) -> bool:
    return FULL_SET_MARKER in ((piece.get("descriptions") or {}).get("en") or "")


def full_armor_sets(data) -> list[str]:
    """English names of the series whose pieces say "(Full Armor Set)"."""
    return sorted(s["names"]["en"] for s in data["Armor.json"] if any(_full_set_marked(p) for p in s.get("pieces", [])))


def load_fixtures() -> dict:
    return {
        path.relative_to(FIXTURE_DIR).as_posix(): json.loads(path.read_text("utf-8"))
        for path in sorted(FIXTURE_DIR.rglob("*.json"))
    }


def load_full_cache() -> dict | None:
    try:
        files = download(Fetcher(CACHE_DIR, offline=True), load_pin())
    except (FetchError, FileNotFoundError):
        return None
    return {relpath: json.loads(body) for relpath, body in files.items()}


def _named(record, where, problems):
    names = record.get("names") or {}
    for locale in ("en", "es-419"):
        if not (isinstance(names.get(locale), str) and names[locale].strip()):
            problems.append(f"{where}: missing {locale} name")


def _slots(slots, where, problems):
    ok = (
        isinstance(slots, list)
        and len(slots) <= 3
        and all(isinstance(s, int) and 1 <= s <= 3 for s in slots)
        and slots == sorted(slots, reverse=True)
    )
    if not ok:
        problems.append(f"{where}: slots {slots!r} are not 0-3 sizes in 1..3, largest first")


def _skill_refs(skills_dict, skills, allowed_kinds, where, problems):
    if not isinstance(skills_dict, dict):
        problems.append(f"{where}: skills is not an object")
        return
    for key, level in skills_dict.items():
        skill = skills.get(int(key))
        if skill is None:
            problems.append(f"{where}: unknown skill id {key}")
        elif skill["kind"] not in allowed_kinds:
            problems.append(f"{where}: {skill['kind']} skill {skill['names']['en']!r} not allowed here")
        elif not (isinstance(level, int) and 1 <= level <= len(skill["ranks"])):
            problems.append(f"{where}: level {level!r} outside 1..{len(skill['ranks'])} for {skill['names']['en']!r}")


def check_skills(data) -> list[str]:
    problems: list[str] = []
    records = data["Skill.json"]
    ids = collections.Counter(s["game_id"] for s in records)
    problems += [f"Skill {i}: duplicate game_id" for i, n in ids.items() if n > 1]
    for s in records:
        where = f"Skill {s.get('game_id')}"
        _named(s, where, problems)
        if s.get("kind") not in SKILL_KINDS:
            problems.append(f"{where}: kind {s.get('kind')!r}")
            continue
        levels = [r.get("level") for r in s.get("ranks", [])]
        if levels != list(range(1, len(levels) + 1)) or not levels:
            problems.append(f"{where}: rank levels {levels} are not 1..n")
        expected = {"set": 2, "group": 1}.get(s["kind"])
        if expected is not None and len(levels) != expected:
            problems.append(f"{where}: {s['kind']} skill has {len(levels)} ranks, expected {expected}")
    return problems


def check_armor(data) -> list[str]:
    problems: list[str] = []
    skills = {s["game_id"]: s for s in data["Skill.json"]}
    series_list = data["Armor.json"]
    ids = collections.Counter(s["game_id"] for s in series_list)
    problems += [f"Armor series {i}: duplicate game_id" for i, n in ids.items() if n > 1]
    thresholds: dict[int, set] = collections.defaultdict(set)
    for series in series_list:
        where = f"Armor series {series['names'].get('en', series['game_id'])!r}"
        _named(series, where, problems)
        if not (isinstance(series.get("rarity"), int) and 1 <= series["rarity"] <= 8):
            problems.append(f"{where}: rarity {series.get('rarity')!r}")
        for key, kind in (("set_bonus", "set"), ("group_bonus", "group")):
            bonus = series.get(key)
            if bonus is None:
                if series.get(f"{key}_id") is not None:
                    problems.append(f"{where}: {key}_id without {key}")
                continue
            skill = skills.get(bonus.get("skill_id"))
            if skill is None or skill["kind"] != kind:
                problems.append(f"{where}: {key}.skill_id is not a {kind} skill")
                continue
            if series.get(f"{key}_id") != bonus["skill_id"]:
                problems.append(f"{where}: {key}_id differs from {key}.skill_id")
            ranks = sorted({(r["pieces"], r["skill_level"]) for r in bonus["ranks"]})  # deduplicated
            if [level for _, level in ranks] != list(range(1, len(skill["ranks"]) + 1)):
                problems.append(f"{where}: {key} ranks {ranks} do not cover levels 1..{len(skill['ranks'])}")
            thresholds[bonus["skill_id"]].add(tuple(ranks))
        kinds = [p.get("kind") for p in series.get("pieces", [])]
        if len(kinds) != len(set(kinds)) or not set(kinds) <= PARTS:
            problems.append(f"{where}: piece kinds {kinds}")
        # "(Full Armor Set)": the series is equipped only whole, so every piece says it and every part has one.
        marked = [_full_set_marked(p) for p in series.get("pieces", [])]
        if any(marked) and not all(marked):
            problems.append(f"{where}: {sum(marked)} of {len(marked)} pieces say {FULL_SET_MARKER}")
        if any(marked) and set(kinds) != PARTS:
            problems.append(f"{where}: a full armor set with piece kinds {kinds}")
        for piece in series.get("pieces", []):
            pw = f"{where} / {piece['names'].get('en', '?')!r}"
            _named(piece, pw, problems)
            defense = piece.get("defense") or {}
            if not (isinstance(defense.get("base"), int) and isinstance(defense.get("max"), int) and defense["base"] <= defense["max"]):
                problems.append(f"{pw}: defense {defense!r}")
            res = piece.get("resistances") or {}
            if list(res) != RESISTANCES or not all(isinstance(v, int) for v in res.values()):
                problems.append(f"{pw}: resistances {res!r}")
            _slots(piece.get("slots"), pw, problems)
            _skill_refs(piece.get("skills"), skills, {"armor", "set", "group"}, pw, problems)
            for key, level in (piece.get("skills") or {}).items():
                skill = skills.get(int(key))
                if skill and skill["kind"] in ("set", "group") and level != 1:
                    problems.append(f"{pw}: {skill['kind']} skill at level {level}, expected +1")
    for skill_id, variants in thresholds.items():
        if len(variants) > 1:
            problems.append(f"Skill {skill_id}: series disagree on thresholds {sorted(variants)}")
    carried = {int(k) for s in series_list for p in s.get("pieces", []) for k in (p.get("skills") or {})}
    for skill_id in carried:
        skill = skills.get(skill_id)
        if skill and skill["kind"] in ("set", "group") and skill_id not in thresholds:
            problems.append(f"Skill {skill['names']['en']!r}: on pieces but no series gives its thresholds")
    return problems


def check_decorations(data) -> list[str]:
    problems: list[str] = []
    skills = {s["game_id"]: s for s in data["Skill.json"]}
    for deco in data["Accessory.json"]:
        where = f"Decoration {deco['names'].get('en', deco['game_id'])!r}"
        _named(deco, where, problems)
        kind = deco.get("allowed_on")
        if kind not in ("armor", "weapon"):
            problems.append(f"{where}: allowed_on {kind!r}")
            continue
        if deco.get("level") not in (1, 2, 3):
            problems.append(f"{where}: size (level) {deco.get('level')!r}")
        if not deco.get("skills"):
            problems.append(f"{where}: no skills")
        _skill_refs(deco.get("skills"), skills, {kind}, where, problems)
    return problems


def check_amulets(data) -> list[str]:
    problems: list[str] = []
    skills = {s["game_id"]: s for s in data["Skill.json"]}
    for amulet in data["Amulet.json"]:
        if not isinstance(amulet.get("is_random"), bool) or not amulet.get("ranks"):
            problems.append(f"Amulet {amulet.get('game_id')}: is_random/ranks")
            continue
        for rank in amulet["ranks"]:
            where = f"Amulet {rank['names'].get('en', amulet['game_id'])!r}"
            _named(rank, where, problems)
            if "slots" in rank:
                problems.append(f"{where}: unexpected slots field")
            if not amulet["is_random"] and not rank.get("skills"):
                problems.append(f"{where}: craftable talisman without skills")
            _skill_refs(rank.get("skills"), skills, {"armor"}, where, problems)
    return problems


def check_weapons(data) -> list[str]:
    problems: list[str] = []
    skills = {s["game_id"]: s for s in data["Skill.json"]}
    keys = collections.Counter()
    weapon_files = 0
    for relpath, records in data.items():
        if not relpath.startswith("weapons/"):
            continue
        if not (records and all("slots" in r and "kind" in r for r in records)):
            continue  # Hunting Horn songs, melodies, echoes: not weapons
        weapon_files += 1
        for weapon in records:
            where = f"{relpath} {weapon['names'].get('en', weapon['game_id'])!r}"
            _named(weapon, where, problems)
            keys[(weapon["kind"], weapon["game_id"])] += 1
            if not (isinstance(weapon.get("rarity"), int) and 1 <= weapon["rarity"] <= 8):
                problems.append(f"{where}: rarity {weapon.get('rarity')!r}")
            _slots(weapon.get("slots"), where, problems)
            _skill_refs(weapon.get("skills"), skills, {"weapon"}, where, problems)
    problems += [f"weapon {k}: duplicate (kind, game_id)" for k, n in keys.items() if n > 1]
    if weapon_files == 0:
        problems.append("no weapon files found")
    return problems


CHECKS = (check_skills, check_armor, check_decorations, check_amulets, check_weapons)


class FormatContract:
    """Mixin: one test per check, against self.data."""

    data: dict

    def test_skills(self):
        self.assertEqual(check_skills(self.data), [])

    def test_armor(self):
        self.assertEqual(check_armor(self.data), [])

    def test_decorations(self):
        self.assertEqual(check_decorations(self.data), [])

    def test_amulets(self):
        self.assertEqual(check_amulets(self.data), [])

    def test_weapons(self):
        self.assertEqual(check_weapons(self.data), [])


class TestFixtureFormat(FormatContract, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = load_fixtures()

    def test_fixtures_cover_the_cases_the_parser_needs(self):
        armor = {s["names"]["en"]: s for s in self.data["Armor.json"]}
        self.assertEqual(armor["Fluffy Tail"]["pieces"], [], "a zero-piece (cosmetic) series")
        gog = armor["Gogmazios α"]
        self.assertEqual(len(gog["set_bonus"]["ranks"]), 4, "duplicated set ranks")
        skills = {s["game_id"]: s for s in self.data["Skill.json"]}
        sets_on_helm = [k for k in gog["pieces"][0]["skills"] if skills[int(k)]["kind"] == "set"]
        self.assertEqual(len(sets_on_helm), 2, "a piece with two set +1s")
        decos = self.data["Accessory.json"]
        self.assertTrue(any(d["allowed_on"] == "weapon" and len(d["skills"]) == 2 for d in decos))
        self.assertEqual({d["level"] for d in decos if d["allowed_on"] == "armor"}, {1, 2, 3})
        self.assertTrue(any(a["is_random"] for a in self.data["Amulet.json"]))
        bow_names = [w["names"]["en"] for w in self.data["weapons/Bow.json"]]
        self.assertEqual(len(bow_names), 3, "a same-name weapon trio")
        self.assertIn("weapons/HuntingHornSongs.json", self.data, "a non-weapon file to skip")
        self.assertEqual(full_armor_sets(self.data), ["Akuma α"], "a full armor set (equipped only whole)")


class TestFullCacheFormat(FormatContract, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = load_full_cache()
        if cls.data is None:
            raise unittest.SkipTest("pinned dataset not in pipeline/.cache (run: python -m pipeline.mhdb_data.source)")

    def test_counts_match_the_plan(self):
        kinds = collections.Counter(s["kind"] for s in self.data["Skill.json"])
        self.assertEqual(dict(kinds), {"armor": 71, "weapon": 66, "set": 25, "group": 17})
        self.assertEqual(len(self.data["Accessory.json"]), 361)

    def test_only_akuma_is_a_full_armor_set(self):
        self.assertEqual(full_armor_sets(self.data), ["Akuma α"])


if __name__ == "__main__":
    unittest.main()
