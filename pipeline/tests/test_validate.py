# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.validate: one broken record per rule, each giving exactly its code.

Starts from a small valid dataset, breaks one thing at a time, and checks
that the error codes are exactly the expected ones. Also checks that the
derived fixture dataset validates cleanly.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1 (Validation), DOCS/IMPLEMENTATION.md M1b.
"""

import unittest

from pipeline.validate import validate
from support import derived_fixtures, real_overrides


def valid_core() -> dict:
    return {
        "schema": 1,
        "gameVersion": "1.041",
        "limits": {
            "parts": ["head", "chest", "arms", "waist", "legs"],
            "res": ["fire", "water", "thunder", "ice", "dragon"],
            "maxSlotSize": 3,
            "talisman": {"maxSkills": 3, "maxArmorSlots": 3, "maxWeaponSlots": 1, "verified": False},
        },
        "skills": [
            {"id": "attack", "gameId": 1, "kind": "armor", "max": 3},
            {"id": "big-set", "gameId": 2, "kind": "set", "max": 2, "thresholds": [2, 4]},
            {"id": "crew", "gameId": 3, "kind": "group", "max": 1, "thresholds": [3]},
            {"id": "edge", "gameId": 4, "kind": "weapon", "max": 2},
        ],
        "series": [{"id": "cap-set", "gameId": 10, "rarity": 3}],
        "armor": [
            {
                "id": "cap",
                "series": "cap-set",
                "part": "head",
                "rarity": 3,
                "def": [10, 20],
                "res": [0, 1, -1, 0, 2],
                "slots": [2, 1],
                "skills": [["attack", 1], ["big-set", 1], ["crew", 1]],
            }
        ],
        "decorations": [
            {"id": "attack-jewel", "gameId": 20, "kind": "armor", "size": 1, "rarity": 4, "skills": [["attack", 1]]},
            {"id": "edge-jewel", "gameId": 21, "kind": "weapon", "size": 3, "rarity": 6, "skills": [["edge", 2]]},
        ],
        "charms": [
            {"id": "attack-charm", "gameId": 30, "rank": 1, "rarity": 4, "skills": [["attack", 1]], "armorSlots": [], "weaponSlots": []}
        ],
        "weapons": [{"id": "lance:spike", "gameIds": [1], "type": "lance", "rarity": 5, "series": "spike-tree", "slots": [3], "skills": [["edge", 1]]}],
    }


def valid_names(core: dict) -> dict:
    names = {}
    for locale in ("en", "es-419"):
        doc = {"locale": locale}
        doc["skills"] = {s["id"]: {"name": f"{s['id']} {locale}", "levels": ["x"] * s["max"]} for s in core["skills"]}
        for collection in ("series", "armor", "decorations", "charms", "weapons"):
            doc[collection] = {r["id"]: f"{r['id']} {locale}" for r in core[collection]}
        doc["weaponSeries"] = {"spike-tree": f"Spike Tree {locale}"}
        names[locale] = doc
    return names


def full_set(core: dict) -> dict:
    """Makes "cap-set" a full armor set: fullSet plus one piece in every other part."""
    core["series"][0]["fullSet"] = True
    for part in ("chest", "arms", "waist", "legs"):
        core["armor"].append({**core["armor"][0], "id": f"cap-{part}", "part": part, "skills": [["attack", 1]]})
    return core


def error_codes(core, names, counts=None):
    return sorted({i.code for i in validate(core, names, counts) if i.level == "error"})


class TestValidateRules(unittest.TestCase):
    def setUp(self):
        self.core = valid_core()
        self.names = valid_names(self.core)

    def assert_only(self, code, core=None, names=None):
        self.assertEqual(error_codes(core or self.core, names or self.names), [code])

    def test_valid_dataset_passes(self):
        self.assertEqual(validate(self.core, self.names), [])

    def test_bad_schema(self):
        self.core["schema"] = 2
        self.assert_only("bad-schema")

    def test_bad_limits(self):
        self.core["limits"]["talisman"]["maxSkills"] = -1
        self.assert_only("bad-limits")

    def test_bad_kind(self):
        for mutate in (
            lambda c: c["skills"][0].update(kind="hunter"),
            lambda c: c["armor"][0].update(part="tail"),
            lambda c: c["decorations"][0].update(kind="talisman"),
        ):
            with self.subTest():
                core = valid_core()
                mutate(core)
                self.assertIn("bad-kind", error_codes(core, valid_names(core)))

    def test_bad_number(self):
        for mutate in (
            lambda c: c["armor"][0].update({"def": [30, 20]}),
            lambda c: c["armor"][0].update(res=[0, 0]),
            lambda c: c["series"][0].update(rarity=9),
            lambda c: c["decorations"][0].update(size=4),
            lambda c: c["charms"][0].update(rank=0),
        ):
            with self.subTest():
                core = valid_core()
                mutate(core)
                self.assertEqual(error_codes(core, valid_names(core)), ["bad-number"])

    def test_bad_slots(self):
        for slots in ([1, 2], [4], [1, 1, 1, 1], [0]):
            with self.subTest(slots=slots):
                core = valid_core()
                core["armor"][0]["slots"] = slots
                self.assertEqual(error_codes(core, self.names), ["bad-slots"])

    def test_unknown_skill(self):
        self.core["armor"][0]["skills"].append(["?99", 1])
        self.assert_only("unknown-skill")

    def test_level_out_of_range(self):
        self.core["decorations"][0]["skills"] = [["attack", 4]]
        self.assert_only("level-out-of-range")

    def test_skill_repeated(self):
        self.core["armor"][0]["skills"].append(["attack", 1])
        self.assert_only("skill-repeated")

    def test_empty_skills(self):
        self.core["charms"][0]["skills"] = []
        self.assert_only("empty-skills")

    def test_kind_mismatch(self):
        for mutate in (
            lambda c: c["armor"][0]["skills"].append(["edge", 1]),
            lambda c: c["decorations"][0].update(skills=[["edge", 1]]),
            lambda c: c["charms"][0].update(skills=[["big-set", 1]]),
            lambda c: c["weapons"][0].update(skills=[["attack", 1]]),
        ):
            with self.subTest():
                core = valid_core()
                mutate(core)
                self.assertEqual(error_codes(core, valid_names(core)), ["kind-mismatch"])

    def test_bad_thresholds(self):
        for mutate in (
            lambda c: c["skills"][1].pop("thresholds"),
            lambda c: c["skills"][1].update(thresholds=[4, 2]),
            lambda c: c["skills"][1].update(thresholds=[2]),
            lambda c: c["skills"][0].update(thresholds=[1]),
        ):
            with self.subTest():
                core = valid_core()
                mutate(core)
                self.assertEqual(error_codes(core, valid_names(core)), ["bad-thresholds"])

    def test_unknown_series(self):
        self.core["armor"][0]["series"] = "nope"
        self.assert_only("unknown-series")
        core = valid_core()
        core["weapons"][0]["series"] = "nope-tree"
        self.assertEqual(error_codes(core, valid_names(core)), ["unknown-series"])

    def test_full_armor_set_fills_every_part(self):
        full_set(self.core)
        self.assertEqual(validate(self.core, valid_names(self.core)), [])

    def test_bad_full_set(self):
        for mutate in (
            lambda c: c["series"][0].update(fullSet=False),
            lambda c: c["series"][0].update(fullSet="yes"),
            lambda c: c["series"][0].update(fullSet=True),  # only the head
            lambda c: full_set(c)["armor"].pop(),  # no legs
            lambda c: full_set(c)["armor"][-1].update(part="arms"),  # two arms, no legs
        ):
            with self.subTest():
                core = valid_core()
                mutate(core)
                self.assertEqual(error_codes(core, valid_names(core)), ["bad-full-set"])

    def test_missing_name(self):
        self.names["es-419"]["armor"]["cap"] = " "
        self.assert_only("missing-name")
        names = valid_names(self.core)
        names["en"]["skills"]["attack"]["levels"] = ["x"]
        self.assertEqual(error_codes(self.core, names), ["missing-name"])

    def test_stray_name(self):
        self.names["en"]["decorations"]["ghost"] = "Ghost"
        self.assert_only("stray-name")

    def test_count_mismatch_is_a_warning(self):
        issues = validate(self.core, self.names, {"skills.armor": 2, "armor": 1})
        self.assertEqual([(i.level, i.code, i.where) for i in issues], [("warning", "count-mismatch", "skills.armor")])

    def test_series_full_set_count_counts_flagged_series(self):
        self.assertEqual(validate(self.core, self.names, {"series.fullSet": 0}), [])
        issues = validate(self.core, self.names, {"series.fullSet": 1})
        self.assertEqual([(i.code, i.detail) for i in issues], [("count-mismatch", "0 (expected 1)")])
        full_set(self.core)
        self.assertEqual(validate(self.core, valid_names(self.core), {"series.fullSet": 1}), [])


class TestValidateFixtures(unittest.TestCase):
    def test_derived_fixture_dataset_has_no_errors(self):
        output, _ = derived_fixtures()
        issues = validate(output.core, output.names, real_overrides().expected_counts)
        self.assertEqual([i for i in issues if i.level == "error"], [])


if __name__ == "__main__":
    unittest.main()
