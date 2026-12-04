# SPDX-License-Identifier: GPL-3.0-or-later
"""End-to-end build on the fixtures, into temporary folders (no network).

Covers pipeline.build.run and write_outputs: a clean build writes the
dataset, versions.json and the report; a rerun is byte-identical; a build
with an error writes the report but no data. The cross-check is exercised
with Kiranico data parsed from the Kiranico fixtures.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1, DOCS/IMPLEMENTATION.md M1b (test_build_offline).
"""

import json
import pathlib
import tempfile
import unittest

from pipeline.build import run, write_outputs
from pipeline.kiranico import parse as kp
from pipeline.kiranico.pages import KiranicoData
from pipeline.mhdb_data.source import load_pin
from support import fixture_files, kiranico_page, real_overrides


def fixture_kiranico() -> KiranicoData:
    data = KiranicoData(
        skills=kp.parse_skills_index(kiranico_page("data__skills.txt")),
        series=kp.parse_index(kiranico_page("data__armor-series.txt")),
        decorations=kp.parse_index(kiranico_page("data__decorations.txt")),
        weapons=kp.parse_weapons_index(kiranico_page("data__weapons.txt")),
    )
    data.series_details["Gore α"] = kp.parse_armor_series(kiranico_page("data__armor-series__gore-a.txt"))
    data.series_details["Gogmazios α"] = kp.parse_armor_series(kiranico_page("data__armor-series__gogmazios-a.txt"))
    data.decoration_details["Guardianblaze Jwl [3]"] = kp.parse_decoration(kiranico_page("data__decorations__guardianblaze-jwl-3.txt"))
    data.pages = ["fixture"] * 7
    return data


def snapshot(root: pathlib.Path) -> dict[str, bytes]:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*")) if p.is_file()}


class TestBuildOffline(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = pathlib.Path(self._tmp.name)
        self.data_dir, self.reports_dir = self.root / "data", self.root / "reports"

    def build(self, files, kiranico=None):
        overrides = real_overrides()
        result = run(files, overrides, kiranico)
        write_outputs(result, load_pin(), overrides, kiranico.pages if kiranico else [], self.data_dir, self.reports_dir)
        return result

    def test_clean_build_writes_everything_and_reruns_identically(self):
        result = self.build(fixture_files())
        self.assertTrue(result.ok, [i for i in result.issues if i.level == "error"])
        names = sorted(snapshot(self.root))
        self.assertEqual(
            names,
            ["data/1.041/core.json", "data/1.041/manifest.json", "data/1.041/names.en.json", "data/1.041/names.es-419.json", "data/versions.json", "reports/1.041.md"],
        )
        report = (self.reports_dir / "1.041.md").read_text("utf-8")
        self.assertIn("**Result:** OK", report)
        first = snapshot(self.root)
        self.build(fixture_files())
        self.assertEqual(snapshot(self.root), first, "same inputs, same bytes")

    def test_crosscheck_runs_on_fixture_pages_without_value_differences(self):
        result = self.build(fixture_files(), fixture_kiranico())
        self.assertTrue(result.ok)
        values = [f for f in result.findings if f.kind in ("value", "kind")]
        self.assertEqual(values, [], "Gore α, Gogmazios α and Guardian/Blaze Jwl [3] agree with Kiranico")
        report = (self.reports_dir / "1.041.md").read_text("utf-8")
        self.assertIn("## Cross-check", report)

    def test_errors_stop_the_build_before_data_is_written(self):
        files = fixture_files()
        decos = json.loads(files["Accessory.json"])
        decos[0]["skills"] = {"123456789": 1}
        files["Accessory.json"] = json.dumps(decos).encode()
        result = self.build(files)
        self.assertFalse(result.ok)
        self.assertIn("unknown-skill", [i.code for i in result.issues])
        self.assertFalse((self.data_dir / "1.041").exists())
        self.assertIn("FAILED", (self.reports_dir / "1.041.md").read_text("utf-8"))


if __name__ == "__main__":
    unittest.main()
