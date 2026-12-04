# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.emit: the one-record-per-line format, checksums, determinism.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1 (Output), DOCS/IMPLEMENTATION.md M1b.
"""

import hashlib
import json
import pathlib
import tempfile
import unittest

from pipeline.emit import dumps_lines, write_dataset, write_versions
from support import derived_fixtures

SOURCES = [{"name": "test", "role": "primary"}]


class TestDumpsLines(unittest.TestCase):
    def test_round_trips_and_puts_each_record_on_its_own_line(self):
        obj = {"schema": 1, "limits": {"a": [1, 2]}, "items": [{"id": "a"}, {"id": "ß", "x": [1]}], "empty": []}
        text = dumps_lines(obj, ("items", "empty"))
        self.assertEqual(json.loads(text), obj)
        self.assertEqual(text.splitlines(), ['{"schema":1,', '"limits":{"a":[1,2]},', '"items":[', '{"id":"a"},', '{"id":"ß","x":[1]}', "],", '"empty":[]}'])
        self.assertTrue(text.endswith("\n") and "\r" not in text)

    def test_expanded_dicts(self):
        obj = {"locale": "en", "armor": {"a": "A", "b": {"name": "B"}}}
        text = dumps_lines(obj, ("armor",))
        self.assertEqual(json.loads(text), obj)
        self.assertIn('\n"a":"A",\n', text)


class TestWriteDataset(unittest.TestCase):
    def test_files_checksums_and_byte_identical_rewrite(self):
        output, _ = derived_fixtures()
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "1.041"
            manifest = write_dataset(out, output, SOURCES)
            self.assertEqual(sorted(p.name for p in out.iterdir()), ["core.json", "manifest.json", "names.en.json", "names.es-419.json"])
            for name, info in manifest["files"].items():
                data = (out / name).read_bytes()
                self.assertEqual(info, {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}, name)
                self.assertEqual(json.loads(data), output.core if name == "core.json" else output.names[name[6:-5]])
            first = {p.name: p.read_bytes() for p in out.iterdir()}
            write_dataset(out, output, SOURCES)
            self.assertEqual({p.name: p.read_bytes() for p in out.iterdir()}, first)
            self.assertEqual(json.loads((out / "manifest.json").read_text("utf-8"))["license"], "GPL-3.0-or-later")

    def test_versions_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            data_dir = pathlib.Path(tmp)
            self.assertEqual(write_versions(data_dir, "1.041"), {"default": "1.041", "available": ["1.041"]})
            self.assertEqual(write_versions(data_dir, "1.100"), {"default": "1.100", "available": ["1.041", "1.100"]})
            self.assertEqual(write_versions(data_dir, "1.041")["available"], ["1.041", "1.100"])


if __name__ == "__main__":
    unittest.main()
