# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.mhdb_data.parse against the committed fixtures.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md § Data formats, DOCS/IMPLEMENTATION.md M1b.
"""

import json
import unittest

from pipeline.mhdb_data.parse import ParseError, description_text, name_text, parse, skill_levels
from support import fixture_files


class TestTextNormalization(unittest.TestCase):
    def test_names_are_one_line_and_keep_only_shipped_locales(self):
        text = name_text({"en": " Gore\r\nHelm  α ", "es-419": "Casco", "ja": "x"})
        self.assertEqual(text, {"en": "Gore Helm α", "es-419": "Casco"})

    def test_missing_locale_is_empty(self):
        self.assertEqual(name_text({"en": "A"}), {"en": "A", "es-419": ""})
        self.assertEqual(name_text(None), {"en": "", "es-419": ""})

    def test_descriptions_keep_line_breaks_as_lf(self):
        text = description_text({"en": "Line one\r\nline  two\r\n", "es-419": "Uno"})
        self.assertEqual(text["en"], "Line one\nline two")

    def test_skill_levels_are_int_pairs_sorted_by_id(self):
        self.assertEqual(skill_levels({"30": 1, "-5": 2}), ((-5, 2), (30, 1)))


class TestParseFixtures(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = parse(fixture_files())

    def test_counts(self):
        raw = {k: json.loads(v) for k, v in fixture_files().items()}
        self.assertEqual(len(self.source.skills), len(raw["Skill.json"]))
        self.assertEqual(len(self.source.series), len(raw["Armor.json"]))
        self.assertEqual(len(self.source.decorations), len(raw["Accessory.json"]))
        ranks = sum(len(a["ranks"]) for a in raw["Amulet.json"])
        self.assertEqual(len(self.source.talismans), ranks, "one talisman per rank")
        self.assertEqual(len(self.source.weapons), len(raw["weapons/GreatSword.json"]) + len(raw["weapons/Bow.json"]))

    def test_non_weapon_files_are_skipped_and_reported(self):
        self.assertEqual(self.source.skipped_files, ("weapons/HuntingHornSongs.json",))

    def test_duplicated_set_ranks_are_deduplicated(self):
        gog = next(s for s in self.source.series if s.name["en"] == "Gogmazios α")
        set_bonus = next(b for b in gog.bonuses if len(b.ranks) == 2)
        self.assertEqual(set_bonus.ranks, ((2, 1), (4, 2)))

    def test_pieces_keep_every_set_and_group_plus_one(self):
        kinds = {s.game_id: s.kind for s in self.source.skills}
        gog = next(s for s in self.source.series if s.name["en"] == "Gogmazios α")
        helm = gog.pieces[0]
        self.assertEqual(sum(1 for skill_id, _ in helm.skills if kinds[skill_id] == "set"), 2)

    def test_piece_fields(self):
        gore = next(s for s in self.source.series if s.name["en"] == "Gore α")
        helm = next(p for p in gore.pieces if p.part == "head")
        self.assertEqual(helm.defense, (60, 82))
        self.assertEqual(helm.res, (-2, 3, -1, 2, -1))
        self.assertEqual(helm.slots, (2,))
        self.assertEqual(gore.rarity, 7)  # as the source says (checked against the pinned file)

    def test_full_armor_set_marker(self):
        akuma = next(s for s in self.source.series if s.name["en"] == "Akuma α")
        self.assertEqual([p.full_set_marker for p in akuma.pieces], [True] * 5)
        gore = next(s for s in self.source.series if s.name["en"] == "Gore α")
        self.assertFalse(any(p.full_set_marker for p in gore.pieces))

    def test_set_and_group_skills_have_no_description_but_level_texts(self):
        for skill in self.source.skills:
            if skill.kind in ("set", "group"):
                self.assertIsNone(skill.description)
            self.assertTrue(skill.levels)
            self.assertTrue(all(level["en"] for level in skill.levels))

    def test_talismans(self):
        appraised = [t for t in self.source.talismans if t.appraised]
        self.assertEqual([t.name["en"] for t in appraised], ["Unknown Charm"])
        windproof = sorted((t.rank, t.name["en"]) for t in self.source.talismans if t.name["en"].startswith("Windproof"))
        self.assertEqual(windproof, [(1, "Windproof Charm I"), (2, "Windproof Charm II"), (3, "Windproof Charm III")])

    def test_decoration_kind_and_size(self):
        deco = next(d for d in self.source.decorations if d.name["en"] == "Guardian/Blaze Jwl [3]")
        self.assertEqual((deco.kind, deco.size, len(deco.skills)), ("weapon", 3, 2))

    def test_weapons(self):
        trio = [w for w in self.source.weapons if w.name["en"] == "Calamitous Angel"]
        self.assertEqual(len(trio), 3)
        self.assertEqual({w.type for w in trio}, {"bow"})
        self.assertTrue(all(w.slots == (3, 3, 3) for w in trio))


class TestParseErrors(unittest.TestCase):
    def test_missing_file(self):
        files = fixture_files()
        del files["Accessory.json"]
        with self.assertRaisesRegex(ParseError, "Accessory.json"):
            parse(files)

    def test_malformed_record_is_named(self):
        files = fixture_files()
        decos = json.loads(files["Accessory.json"])
        del decos[0]["allowed_on"]
        files["Accessory.json"] = json.dumps(decos).encode()
        with self.assertRaisesRegex(ParseError, decos[0]["names"]["en"].replace("[", r"\[").replace("]", r"\]")):
            parse(files)


if __name__ == "__main__":
    unittest.main()
