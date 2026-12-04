# SPDX-License-Identifier: GPL-3.0-or-later
"""Shared helpers for the pipeline tests (not a test module itself).

  fixture_files()     the mhdb_data fixtures as {relative path: bytes},
                      the same shape source.download() returns
  kiranico_page(name) a Kiranico fixture page's text
  real_overrides()    pipeline/overrides/1.041.json, loaded and checked
  derived_fixtures()  the fixtures run through parse, filters and derive

Design: DOCS/IMPLEMENTATION.md M1b (tests).
"""

from __future__ import annotations

import functools
import pathlib

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"


def fixture_files() -> dict[str, bytes]:
    root = FIXTURES / "mhdb_data"
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*.json"))}


def kiranico_page(name: str) -> str:
    return (FIXTURES / "kiranico" / name).read_text("utf-8")


def real_overrides():
    from pipeline.overrides import load_overrides

    return load_overrides("1.041")


@functools.cache
def derived_fixtures():
    from pipeline.derive import derive
    from pipeline.filters import apply_filters
    from pipeline.mhdb_data.parse import parse

    filtered, drops = apply_filters(parse(fixture_files()), real_overrides())
    return derive(filtered, real_overrides()), drops
