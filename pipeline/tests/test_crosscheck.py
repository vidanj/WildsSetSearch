# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.crosscheck.

A Kiranico stand-in is built from the derived fixture data itself, so the
two agree exactly (no findings). Each test then changes one thing and checks
that exactly the expected finding appears, and that explanations (overrides,
dropped records, placeholders) are applied.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1 (Cross-check), DOCS/IMPLEMENTATION.md M1b.
"""

import unittest
from dataclasses import replace

from pipeline.crosscheck import PLACEHOLDER_REASON, crosscheck, match_key
from pipeline.kiranico.pages import KiranicoData
from pipeline.kiranico.parse import IndexRow, PieceRow, SkillRow, WeaponRow
from pipeline.overrides import parse_overrides
from support import derived_fixtures

KIND_TABLE = {"armor": 0, "weapon": 1, "set": 2, "group": 3}


def mirror(output) -> KiranicoData:
    """A KiranicoData that agrees with the output on every checked field."""
    core, en, es = output.core, output.names["en"], output.names["es-419"]
    text = lambda section, record_id: {
        "en": en[section][record_id] if isinstance(en[section][record_id], str) else en[section][record_id]["name"],
        "es-419": es[section][record_id] if isinstance(es[section][record_id], str) else es[section][record_id]["name"],
    }
    skill_name = lambda skill_id: en["skills"][skill_id]["name"]
    data = KiranicoData(
        skills=[SkillRow(text("skills", s["id"]), KIND_TABLE[s["kind"]], tuple(s.get("thresholds", ()))) for s in core["skills"]],
        series=[IndexRow(text("series", s["id"]), {"en": f"/data/armor-series/{s['id']}"}, 0) for s in core["series"]],
        decorations=[IndexRow(text("decorations", d["id"]), {"en": f"/data/decorations/{d['id']}"}, 0) for d in core["decorations"]],
        weapons=[WeaponRow(text("weapons", w["id"]), 0, tuple(w["slots"]), tuple((skill_name(s), l) for s, l in w["skills"])) for w in core["weapons"]],
    )
    for s in core["series"]:
        data.series_details[en["series"][s["id"]]] = [
            PieceRow(a["part"], text("armor", a["id"]), a["def"][0], tuple(a["res"]), tuple(a["slots"]), tuple((skill_name(k), l) for k, l in a["skills"]))
            for a in core["armor"]
            if a["series"] == s["id"]
        ]
    for d in core["decorations"]:
        data.decoration_details[en["decorations"][d["id"]]] = [({"en": skill_name(k), "es-419": ""}, l) for k, l in d["skills"]]
    return data


NO_OVERRIDES = parse_overrides(
    {
        "gameVersion": "1.041",
        "limits": {"talisman": {"maxSkills": 3, "maxArmorSlots": 3, "maxWeaponSlots": 1}, "verified": False, "source": "t"},
        "expectedCounts": {},
        "exclude": [],
        "crosscheckExplained": [],
    },
    "1.041",
)


class TestCrosscheck(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.output, cls.drops = derived_fixtures()

    def setUp(self):
        self.k = mirror(self.output)

    def findings(self, overrides=NO_OVERRIDES, drops=()):
        return [(f.section, f.kind, f.key) for f in crosscheck(self.output, self.k, overrides, drops)]

    def test_mirror_agrees(self):
        self.assertEqual(self.findings(), [])

    def test_match_key_ignores_punctuation_and_case(self):
        self.assertEqual(match_key("Guardianblaze Jwl [3]"), match_key("Guardian/Blaze Jwl [3]"))
        self.assertEqual(match_key("Gore α"), "gorealpha")

    def test_only_in_data_and_only_in_kiranico(self):
        removed = self.k.series.pop(0)
        self.k.series.append(IndexRow({"en": "Mystery Set", "es-419": "Misterio"}, {"en": "/x"}, 0))
        self.assertEqual(
            sorted(self.findings()),
            sorted([("series", "only-in-data", next(s["id"] for s in self.output.core["series"] if self.output.names["en"]["series"][s["id"]] == removed.name["en"])), ("series", "only-in-kiranico", "mysteryset")]),
        )

    def test_es_419_name_difference(self):
        row = self.k.decorations[0]
        self.k.decorations[0] = replace(row, name={**row.name, "es-419": "Otro nombre"})
        self.assertEqual([f[:2] for f in self.findings()], [("decorations", "name-es-419")])

    def test_threshold_and_kind_differences(self):
        index = next(i for i, r in enumerate(self.k.skills) if r.thresholds == (2, 4))
        self.k.skills[index] = replace(self.k.skills[index], thresholds=(3, 5))
        self.assertEqual([f[:2] for f in self.findings()], [("thresholds", "value")])
        self.setUp()
        index = next(i for i, r in enumerate(self.k.skills) if r.table == KIND_TABLE["armor"])
        self.k.skills[index] = replace(self.k.skills[index], table=KIND_TABLE["set"])
        self.assertEqual([f[:2] for f in self.findings()], [("skills", "kind")])

    def test_armor_value_differences(self):
        name, pieces = next(iter(self.k.series_details.items()))
        pieces[0] = replace(pieces[0], slots=(1,), defense=pieces[0].defense + 1)
        found = self.findings()
        self.assertEqual({f[:2] for f in found}, {("armor", "value")})
        self.assertEqual(len(found), 2, "base defense and slots")

    def test_weapon_and_decoration_values(self):
        self.k.weapons[0] = replace(self.k.weapons[0], slots=(1, 1))
        name = next(iter(self.k.decoration_details))
        names, level = self.k.decoration_details[name][0]
        self.k.decoration_details[name][0] = (names, level + 1)
        self.assertEqual(sorted(f[:2] for f in self.findings()), [("decoration-skills", "value"), ("weapons", "value")])

    def test_explanations(self):
        self.k.weapons.append(WeaponRow({"en": "#Rejected# Bow_93", "es-419": "x"}, 0, (), ()))
        self.k.series.append(IndexRow({"en": "Fluffy Tail", "es-419": "Cola"}, {"en": "/y"}, 0))
        self.k.series.append(IndexRow({"en": "Brand New", "es-419": "Nuevo"}, {"en": "/z"}, 0))
        overrides = parse_overrides(
            {
                "gameVersion": "1.041",
                "limits": {"talisman": {"maxSkills": 3, "maxArmorSlots": 3, "maxWeaponSlots": 1}, "verified": False, "source": "t"},
                "expectedCounts": {},
                "exclude": [],
                "crosscheckExplained": [{"section": "series", "key": "brandnew", "kind": "only-in-kiranico", "reason": "known"}],
            },
            "1.041",
        )
        found = {f.key: f.explained for f in crosscheck(self.output, self.k, overrides, self.drops)}
        self.assertEqual(found["rejectedbow93"], PLACEHOLDER_REASON)
        self.assertIn("no-pieces", found["fluffytail"])
        self.assertEqual(found["brandnew"], "known")


if __name__ == "__main__":
    unittest.main()
