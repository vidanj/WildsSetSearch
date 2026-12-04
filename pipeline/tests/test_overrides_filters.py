# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.overrides (strict loading) and pipeline.filters (named drops).

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1 (Filters and overrides), DOCS/IMPLEMENTATION.md M1b.
"""

import copy
import json
import unittest

from pipeline.filters import apply_filters
from pipeline.mhdb_data.parse import parse
from pipeline.overrides import OVERRIDES_DIR, OverridesError, parse_overrides
from support import fixture_files, real_overrides

VALID = {
    "gameVersion": "9.9",
    "limits": {"talisman": {"maxSkills": 3, "maxArmorSlots": 3, "maxWeaponSlots": 1}, "verified": False, "source": "test"},
    "expectedCounts": {"_source": "test", "armor": 1},
    "exclude": [],
    "crosscheckExplained": [],
}


def variant(**changes):
    data = copy.deepcopy(VALID)
    data.update(changes)
    return data


class TestOverrides(unittest.TestCase):
    def test_real_file_loads(self):
        overrides = real_overrides()
        self.assertEqual(overrides.game_version, "1.041")
        self.assertFalse(overrides.limits_verified, "talisman limits stay unverified until checked in-game")

    def test_valid_minimal(self):
        overrides = parse_overrides(VALID, "9.9")
        self.assertEqual(overrides.expected_counts, {"armor": 1}, "keys starting with _ are comments")

    def test_unknown_and_missing_keys(self):
        with self.assertRaisesRegex(OverridesError, "unknown key 'typo'"):
            parse_overrides(variant(typo=1), "9.9")
        data = copy.deepcopy(VALID)
        del data["exclude"]
        with self.assertRaisesRegex(OverridesError, "missing key 'exclude'"):
            parse_overrides(data, "9.9")

    def test_game_version_must_match(self):
        with self.assertRaisesRegex(OverridesError, "does not match"):
            parse_overrides(VALID, "1.0")

    def test_limits_need_a_source_and_all_fields(self):
        with self.assertRaisesRegex(OverridesError, "source"):
            parse_overrides(variant(limits={**VALID["limits"], "source": " "}), "9.9")
        with self.assertRaisesRegex(OverridesError, "exactly"):
            parse_overrides(variant(limits={**VALID["limits"], "talisman": {"maxSkills": 3}}), "9.9")

    def test_exclusions_need_reason_source_and_weapon_type(self):
        entry = {"collection": "weapons", "gameId": 5, "reason": "r", "source": "s"}
        with self.assertRaisesRegex(OverridesError, "need a type"):
            parse_overrides(variant(exclude=[entry]), "9.9")
        with self.assertRaisesRegex(OverridesError, "reason is required"):
            parse_overrides(variant(exclude=[{"collection": "series", "gameId": 5, "source": "s"}]), "9.9")
        with self.assertRaisesRegex(OverridesError, "collection must be"):
            parse_overrides(variant(exclude=[{"collection": "armor", "gameId": 5, "reason": "r", "source": "s"}]), "9.9")

    def test_explanations_match_with_wildcards(self):
        entry = {"section": "series", "key": "*", "kind": "only-in-data", "reason": "why"}
        overrides = parse_overrides(variant(crosscheckExplained=[entry]), "9.9")
        self.assertEqual(overrides.explanation("series", "any-id", "only-in-data"), "why")
        self.assertIsNone(overrides.explanation("series", "any-id", "name-es-419"))
        with self.assertRaisesRegex(OverridesError, "exactly section"):
            parse_overrides(variant(crosscheckExplained=[{"section": "s", "key": "k", "reason": "r"}]), "9.9")

    def test_every_overrides_file_is_valid(self):
        for path in sorted(OVERRIDES_DIR.glob("*.json")):
            with self.subTest(path=path.name):
                parse_overrides(json.loads(path.read_text("utf-8")), path.stem)


class TestFilters(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = parse(fixture_files())

    def test_rules_drop_cosmetic_series_and_appraised_talismans(self):
        filtered, drops = apply_filters(self.source, real_overrides())
        by_rule = {(d.rule, d.name) for d in drops}
        self.assertIn(("no-pieces", "Fluffy Tail"), by_rule)
        self.assertIn(("appraised-talisman", "Unknown Charm"), by_rule)
        self.assertEqual(len(drops), 2)
        self.assertNotIn("Fluffy Tail", [s.name["en"] for s in filtered.series])
        self.assertTrue(all(not t.appraised for t in filtered.talismans))

    def test_override_exclusion_is_reported_with_reason(self):
        gore = next(s for s in self.source.series if s.name["en"] == "Gore α")
        bow = next(w for w in self.source.weapons if w.type == "bow")
        exclude = [
            {"collection": "series", "gameId": gore.game_id, "reason": "test reason", "source": "test source"},
            {"collection": "weapons", "gameId": bow.game_id, "type": "great-sword", "reason": "wrong type", "source": "s"},
        ]
        overrides = parse_overrides(variant(exclude=exclude), "9.9")
        filtered, drops = apply_filters(self.source, overrides)
        self.assertNotIn("Gore α", [s.name["en"] for s in filtered.series])
        override_drops = [d for d in drops if d.rule == "override"]
        self.assertEqual([d.name for d in override_drops], ["Gore α"])
        self.assertIn("test reason", override_drops[0].detail)
        self.assertEqual(len(filtered.weapons), len(self.source.weapons), "type must match too")


if __name__ == "__main__":
    unittest.main()
