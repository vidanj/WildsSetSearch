# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.kiranico.parse and .locales against the committed fixtures.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md § Data formats (Kiranico), DOCS/IMPLEMENTATION.md M1b.
"""

import unittest

from pipeline.kiranico import parse as kp
from pipeline.kiranico.locales import localized_path, localized_text
from pipeline.kiranico.pages import sample
from support import kiranico_page


class TestLocales(unittest.TestCase):
    def test_follow_the_language_map(self):
        hrefs = {"en": "/data/decorations/guardianblaze-jwl-3", "es-419": "/es-419/data/decorations/j-guardianfuego-3"}
        self.assertEqual(localized_path(hrefs, "es-419"), "/es-419/data/decorations/j-guardianfuego-3")

    def test_never_guess_a_missing_locale(self):
        with self.assertRaises(KeyError):
            localized_path({"en": "/data/x"}, "es-419")
        with self.assertRaises(KeyError):
            localized_path({"es-419": "https://elsewhere"}, "es-419")

    def test_text(self):
        self.assertEqual(localized_text({"en": "A", "es-419": "B"}, "es-419"), "B")
        self.assertEqual(localized_text("plain", "en"), "plain")
        self.assertEqual(localized_text(None, "en"), "")


class TestPayload(unittest.TestCase):
    def test_rejects_non_rsc_text(self):
        with self.assertRaises(kp.KiranicoParseError):
            kp.payload_tree("<html>not a payload</html>")

    def test_skill_link_text_must_read_name_plus_level(self):
        link = {"type": "a", "props": {"hrefs": {"en": "/data/skills/x"}, "children": "No level here"}}
        with self.assertRaises(kp.KiranicoParseError):
            kp.skill_links(link)


class TestPages(unittest.TestCase):
    def test_skills_index_tables_and_thresholds(self):
        rows = kp.parse_skills_index(kiranico_page("data__skills.txt"))
        self.assertEqual(len({r.table for r in rows}), 4)
        by_name = {r.name["en"]: r for r in rows}
        self.assertEqual(by_name["Rathalos's Flare"].thresholds, (2, 4))
        self.assertEqual(by_name["Scaling Prowess"].thresholds, (3,))
        self.assertEqual(by_name["Attack Boost"].thresholds, ())
        self.assertTrue(all(r.name["es-419"] for r in rows))

    def test_index_rows_carry_names_and_language_maps(self):
        rows = kp.parse_index(kiranico_page("data__armor-series.txt"))
        self.assertEqual([r.name["en"] for r in rows], ["Hope", "Leather"])
        self.assertEqual(rows[0].name["es-419"], "Esperanza")
        self.assertTrue(rows[0].hrefs["es-419"].startswith("/es-419/"))

    def test_armor_series_detail(self):
        pieces = kp.parse_armor_series(kiranico_page("data__armor-series__gogmazios-a.txt"))
        self.assertEqual([p.part for p in pieces], ["head", "chest", "arms", "waist", "legs"])
        helm = pieces[0]
        self.assertEqual((helm.defense, helm.res, helm.slots), (68, (-4, 3, 0, 3, -5), (3, 1)))
        self.assertIn(("Gogmapocalypse", 1), helm.skills)
        self.assertIn(("Zoh Shia's Pulse", 1), helm.skills)
        self.assertEqual(helm.name["es-419"], "Casco de Gogmazios α")

    def test_decoration_detail(self):
        skills = kp.parse_decoration(kiranico_page("data__decorations__guardianblaze-jwl-3.txt"))
        self.assertEqual([(n["en"], level) for n, level in skills], [("Offensive Guard", 3), ("Fire Attack", 1)])
        es = kp.parse_decoration(kiranico_page("es-419__data__decorations__j-guardianfuego-3.txt"))
        self.assertEqual([level for _, level in es], [3, 1])

    def test_weapons_index(self):
        rows = kp.parse_weapons_index(kiranico_page("data__weapons.txt"))
        self.assertEqual(len({r.table for r in rows}), 14, "one table per weapon type")
        blade = next(r for r in rows if r.name["en"] == "Hope Blade II")
        self.assertEqual((blade.slots, blade.skills), ((), (("Speed Sharpening", 1),)))


class TestSample(unittest.TestCase):
    def test_even_and_deterministic(self):
        self.assertEqual(sample(list(range(10)), 3), [0, 3, 6])
        self.assertEqual(sample([1, 2], 5), [1, 2])


if __name__ == "__main__":
    unittest.main()
