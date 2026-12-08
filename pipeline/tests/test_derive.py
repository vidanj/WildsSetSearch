# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.derive: ids, thresholds, references, weapon merging, limits.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md § Data formats ("Proposed core.json"), DOCS/IMPLEMENTATION.md M1b.
"""

import unittest
from dataclasses import replace

from pipeline.derive import derive, slugify
from pipeline.filters import apply_filters
from pipeline.mhdb_data.parse import parse
from pipeline.model import ArmorPiece, ArmorSeries, Bonus, Skill, Source, Weapon
from support import derived_fixtures, fixture_files, real_overrides


def text(en, es=None):
    return {"en": en, "es-419": es if es is not None else en + " (es)"}


class TestSlugify(unittest.TestCase):
    def test_examples(self):
        cases = {
            "Gore α": "gore-alpha",
            "Arkveld γ": "arkveld-gamma",
            "Rey Dau's Voltage": "rey-daus-voltage",
            "Attack Jewel [1]": "attack-jewel-1",
            "Guardian/Blaze Jwl [3]": "guardian-blaze-jwl-3",
            "Aquatic/Oilsilt Mobility": "aquatic-oilsilt-mobility",
            "Azure Star \"Dragon Dance\"": "azure-star-dragon-dance",
            "Écharpe Ñandú": "echarpe-nandu",
        }
        for name, slug in cases.items():
            self.assertEqual(slugify(name), slug, name)


class TestDeriveFixtures(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.output, cls.drops = derived_fixtures()
        cls.core = cls.output.core

    def test_top_level_shape(self):
        self.assertEqual(
            list(self.core),
            ["schema", "gameVersion", "limits", "skills", "series", "armor", "decorations", "charms", "weapons"],
        )
        self.assertEqual(self.core["gameVersion"], "1.041")

    def test_collections_sorted_by_unique_id(self):
        for name in ("skills", "series", "armor", "decorations", "charms", "weapons"):
            ids = [r["id"] for r in self.core[name]]
            self.assertEqual(ids, sorted(ids), name)
            self.assertEqual(len(ids), len(set(ids)), name)

    def test_set_and_group_thresholds_come_from_series(self):
        skills = {s["id"]: s for s in self.core["skills"]}
        self.assertEqual(skills["gogmapocalypse"]["thresholds"], [2, 4])
        self.assertEqual(skills["scaling-prowess"]["thresholds"], [3])
        self.assertNotIn("thresholds", skills["evade-window"])
        self.assertTrue(all("thresholds" in s for s in self.core["skills"] if s["kind"] in ("set", "group")))

    def test_armor_records_reference_series_and_skills_by_id(self):
        helm = next(a for a in self.core["armor"] if a["id"] == "gogmazios-helm-alpha")
        self.assertEqual(helm["series"], "gogmazios-alpha")
        self.assertEqual(helm["part"], "head")
        self.assertEqual(helm["def"], [68, 88])
        self.assertEqual(helm["slots"], [3, 1])
        skill_ids = [s for s, _ in helm["skills"]]
        self.assertEqual(skill_ids, sorted(skill_ids))
        self.assertIn(["gogmapocalypse", 1], helm["skills"])
        self.assertIn(["zoh-shias-pulse", 1], helm["skills"])

    def test_only_full_armor_sets_carry_full_set(self):
        flagged = {s["id"]: s.get("fullSet") for s in self.core["series"] if "fullSet" in s}
        self.assertEqual(flagged, {"akuma-alpha": True})

    def test_charms_are_craftable_ranks_without_slots(self):
        charms = {c["id"]: c for c in self.core["charms"]}
        self.assertEqual(sorted(charms), ["windproof-charm-i", "windproof-charm-ii", "windproof-charm-iii"])
        self.assertEqual(charms["windproof-charm-ii"]["rank"], 2)
        self.assertEqual((charms["windproof-charm-ii"]["armorSlots"], charms["windproof-charm-ii"]["weaponSlots"]), ([], []))

    def test_weapon_trio_merges_into_one_entry(self):
        weapons = {w["id"]: w for w in self.core["weapons"]}
        angel = weapons["bow:calamitous-angel"]
        self.assertEqual(len(angel["gameIds"]), 3)
        self.assertEqual(angel["slots"], [3, 3, 3])
        self.assertEqual(angel["type"], "bow")

    def test_limits(self):
        limits = self.core["limits"]
        self.assertEqual(limits["parts"], ["head", "chest", "arms", "waist", "legs"])
        self.assertEqual(limits["maxSlotSize"], 3)
        self.assertEqual(limits["talisman"]["verified"], False)

    def test_names_cover_both_locales(self):
        for locale in ("en", "es-419"):
            names = self.output.names[locale]
            self.assertEqual(names["locale"], locale)
            self.assertEqual(set(names["armor"]), {a["id"] for a in self.core["armor"]})
            self.assertEqual(names["skills"]["gogmapocalypse"]["levels"].__len__(), 2)
        self.assertEqual(self.output.names["es-419"]["armor"]["gogmazios-helm-alpha"], "Casco de Gogmazios α")


def tiny_source(**changes) -> Source:
    skills = (
        Skill(1, "armor", text("Attack"), text("d"), (text("l1"), text("l2"))),
        Skill(2, "set", text("Big Set"), None, (text("s1"), text("s2"))),
        Skill(3, "weapon", text("Edge"), text("d"), (text("w1"),)),
    )
    piece = ArmorPiece("head", text("Cap"), (10, 20), (0, 0, 0, 0, 0), (1,), ((1, 1), (2, 1)))
    series = (ArmorSeries(10, text("Cap Set"), 3, (Bonus(2, ((2, 1), (4, 2))),), (piece,)),)
    source = Source(skills=skills, series=series, decorations=(), talismans=(), weapon_series=(), weapons=())
    return replace(source, **changes)


class TestDeriveRules(unittest.TestCase):
    def test_conflicting_thresholds_are_an_error(self):
        base = tiny_source()
        other = ArmorSeries(11, text("Other Set"), 3, (Bonus(2, ((3, 1), (5, 2))),), (replace(base.series[0].pieces[0], name=text("Hat")),))
        output = derive(replace(base, series=base.series + (other,)), real_overrides())
        self.assertIn("threshold-conflict", [i.code for i in output.issues])

    def test_full_set_marker_on_every_piece_sets_full_set(self):
        cap = replace(tiny_source().series[0].pieces[0], full_set_marker=True)
        hat = replace(cap, part="chest", name=text("Hat"))
        series = (replace(tiny_source().series[0], pieces=(cap, hat)),)
        output = derive(tiny_source(series=series), real_overrides())
        self.assertEqual(output.core["series"][0].get("fullSet"), True)
        self.assertNotIn("mixed-full-set", [i.code for i in output.issues])

    def test_full_set_marker_on_some_pieces_is_an_error(self):
        cap = replace(tiny_source().series[0].pieces[0], full_set_marker=True)
        hat = replace(cap, part="chest", name=text("Hat"), full_set_marker=False)
        series = (replace(tiny_source().series[0], pieces=(cap, hat)),)
        output = derive(tiny_source(series=series), real_overrides())
        self.assertNotIn("fullSet", output.core["series"][0])
        self.assertIn("mixed-full-set", [i.code for i in output.issues if i.level == "error"])

    def test_unknown_skill_reference_is_kept_visible_for_validate(self):
        piece = replace(tiny_source().series[0].pieces[0], skills=((99, 1),))
        series = (replace(tiny_source().series[0], pieces=(piece,)),)
        output = derive(tiny_source(series=series), real_overrides())
        self.assertEqual(output.core["armor"][0]["skills"], [["?99", 1]])

    def test_same_name_weapons_that_differ_get_their_game_id(self):
        a = Weapon(1, "lance", text("Spike"), 5, None, (1,), ())
        b = replace(a, game_id=2, slots=(2,))
        output = derive(tiny_source(weapons=(a, b)), real_overrides())
        self.assertEqual(sorted(w["id"] for w in output.core["weapons"]), ["lance:spike-1", "lance:spike-2"])
        self.assertIn("weapon-name-variant", [i.code for i in output.issues])

    def test_merged_weapons_take_the_majority_translation(self):
        a = Weapon(1, "lance", text("Spike", "Púa Real"), 5, None, (1,), ())
        b = replace(a, game_id=2, name=text("Spike", "Púa real"))
        c = replace(a, game_id=3, name=text("Spike", "Púa real"))
        output = derive(tiny_source(weapons=(a, b, c)), real_overrides())
        self.assertEqual([w["id"] for w in output.core["weapons"]], ["lance:spike"])
        self.assertEqual(output.names["es-419"]["weapons"]["lance:spike"], "Púa real")
        self.assertIn("weapon-name-differs", [i.code for i in output.issues])

    def test_real_fixture_pipeline_has_no_derive_errors(self):
        filtered, _ = apply_filters(parse(fixture_files()), real_overrides())
        output = derive(filtered, real_overrides())
        self.assertEqual([i for i in output.issues if i.level == "error"], [])


if __name__ == "__main__":
    unittest.main()
