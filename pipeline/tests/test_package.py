# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for the pipeline package constants (scraper etiquette guards).

Run from the repo root::

    python -m unittest discover -s pipeline/tests

This file also keeps the suite non-empty: `unittest discover` exits with
code 5 when it finds no tests, which would fail CI.

Design: DOCS/PLAN.md §1, CLAUDE.md "Scraper etiquette".
"""

import unittest

import pipeline


class TestUserAgent(unittest.TestCase):
    def test_is_generic_project_name_and_version(self):
        self.assertRegex(pipeline.USER_AGENT, r"^WildsSetSearch-pipeline/\d+\.\d+(\.\d+)?$")

    def test_has_no_contact_details(self):
        ua = pipeline.USER_AGENT.lower()
        for marker in ("@", "http", "mailto", "github.com", "+"):
            self.assertNotIn(marker, ua)


class TestEtiquette(unittest.TestCase):
    def test_at_most_one_request_per_second(self):
        self.assertGreaterEqual(pipeline.MIN_REQUEST_INTERVAL_S, 1.0)

    def test_source_urls_are_https_without_trailing_slash(self):
        bases = {name: getattr(pipeline, name) for name in dir(pipeline) if name.endswith("_BASE")}
        self.assertGreaterEqual(len(bases), 3)
        for name, url in bases.items():
            self.assertTrue(url.startswith("https://"), name)
            self.assertFalse(url.endswith("/"), name)


class TestSchema(unittest.TestCase):
    def test_schema_version_is_positive_int(self):
        self.assertIsInstance(pipeline.SCHEMA_VERSION, int)
        self.assertGreaterEqual(pipeline.SCHEMA_VERSION, 1)


if __name__ == "__main__":
    unittest.main()
