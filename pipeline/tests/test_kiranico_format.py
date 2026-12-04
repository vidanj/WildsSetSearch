# SPDX-License-Identifier: GPL-3.0-or-later
"""Source-format contract for Kiranico `.txt` pages (the cross-check source).

Kiranico's `<page>.txt` is not plain JSON. It is a Next.js React Server
Components payload: one `<hex id>:<value>` record per line. The page data is
the longest line's value, a JSON tree of rendered elements. The data sits in
tables (lists of {"type": "tr"} rows) whose cells hold:

  - an "a" element with "hrefs": the language map, page path per locale (follow
    it for es-419; never guess a translated slug);
  - "tx" elements whose children map every locale (en, es-419, ...) to text.

These tests pin that structure down on the committed fixtures (see
DOCS/PLAN.md § Data formats). The cross-check parser arrives in M1b.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md § Data formats, DOCS/IMPLEMENTATION.md M1a.
"""

import json
import pathlib
import re
import unittest

FIXTURE_DIR = pathlib.Path(__file__).resolve().parent / "fixtures" / "kiranico"


def payload_tree(name: str):
    text = (FIXTURE_DIR / name).read_text("utf-8")
    lines = text.split("\n")
    bad = [line[:40] for line in lines if line and not re.match(r"^[0-9a-f]+:", line)]
    if bad:
        raise AssertionError(f"{name}: lines without an <id>: prefix: {bad[:3]}")
    return json.loads(max(lines, key=len).split(":", 1)[1])


def tables(node):
    if isinstance(node, dict):
        for value in node.values():
            yield from tables(value)
    elif isinstance(node, list):
        if node and all(isinstance(x, dict) and x.get("type") == "tr" for x in node):
            yield node
        for value in node:
            yield from tables(value)


def find(node, predicate):
    if isinstance(node, dict):
        if predicate(node):
            yield node
        for value in node.values():
            yield from find(value, predicate)
    elif isinstance(node, list):
        for value in node:
            yield from find(value, predicate)


def tx_en(node) -> str:
    """English text of a rendered node: tx nodes give their en text (or their
    plain string), other elements their children, numbers and strings themselves."""
    if isinstance(node, (str, int, float)):
        return str(node)
    if isinstance(node, list):
        return " ".join(t for t in (tx_en(x) for x in node) if t)
    if isinstance(node, dict):
        if node.get("type") == "tx":
            children = node["props"]["children"]
            return children.get("en", "") if isinstance(children, dict) else tx_en(children)
        return tx_en((node.get("props") or {}).get("children"))
    return ""


class TestIndexPages(unittest.TestCase):
    def test_rows_link_with_a_language_map_and_names_in_every_locale(self):
        for name in ("data__skills.txt", "data__armor-series.txt", "data__decorations.txt"):
            with self.subTest(page=name):
                found = list(tables(payload_tree(name)))
                self.assertTrue(found, "no data tables")
                for row in (r for t in found for r in t):
                    links = list(find(row, lambda n: n.get("type") == "a" and "hrefs" in n.get("props", {})))
                    if not links:
                        continue  # e.g. armor-series rows that hold only thumbnails
                    hrefs = links[0]["props"]["hrefs"]
                    self.assertTrue(hrefs["en"].startswith("/data/"))
                    self.assertTrue(hrefs["es-419"].startswith("/es-419/data/"))
                    names = links[0]["props"]["children"]["props"]["children"]
                    self.assertTrue(names["en"] and names["es-419"])

    def test_skills_index_has_one_table_per_kind_with_threshold_text(self):
        found = list(tables(payload_tree("data__skills.txt")))
        self.assertEqual(len(found), 4, "armor, weapon, set and group tables")
        texts = [tx_en(row) for t in found for row in t]
        self.assertTrue(any(re.search(r"\b2 → .*\b4 → ", t) for t in texts), "set skill thresholds as text")
        self.assertTrue(any(re.search(r"\b3 → ", t) for t in texts), "group skill threshold as text")


class TestDetailPages(unittest.TestCase):
    def test_armor_series_has_slots_and_skills_per_piece(self):
        found = list(tables(payload_tree("data__armor-series__gogmazios-a.txt")))
        rows = [[tx_en(c) or json.dumps(c, ensure_ascii=False) for c in row["props"]["children"]] for t in found for row in t]
        flat = [" | ".join(r) for r in rows]
        slot_rows = [r for r in flat if re.search(r"\[\d\] \[\d\] \[\d\]|\[\d\]", r) and "Gogmapocalypse +1" in r]
        self.assertEqual(len(slot_rows), 5, "one slots-and-skills row per piece")
        self.assertTrue(all(re.search(r"\+1 .*\+1", r) for r in slot_rows), "two set +1s on every piece")

    def test_decoration_detail_lists_skill_levels(self):
        found = list(tables(payload_tree("data__decorations__guardianblaze-jwl-3.txt")))
        cells = [" ".join(json.dumps(c, ensure_ascii=False) for c in row["props"]["children"]) for t in found for row in t]
        self.assertEqual(len(cells), 2, "a two-skill weapon decoration")
        self.assertTrue(all(re.search(r'"Lv\d"', c) for c in cells))

    def test_es_419_page_carries_the_same_multilingual_nodes(self):
        en = payload_tree("data__decorations__guardianblaze-jwl-3.txt")
        es = payload_tree("es-419__data__decorations__j-guardianfuego-3.txt")
        names = lambda tree: sorted(json.dumps(t["props"]["children"], ensure_ascii=False, sort_keys=True) for t in find(tree, lambda n: n.get("type") == "tx"))
        self.assertEqual(names(en)[:10], names(es)[:10])


if __name__ == "__main__":
    unittest.main()
