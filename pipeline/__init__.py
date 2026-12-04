# SPDX-License-Identifier: GPL-3.0-or-later
"""Data pipeline for Wilds Set Search (Python standard library only).

Runs on the developer machine only, never in the app. It builds
app/data/<gameVersion>/ from mhdb-wilds-data (the primary source, pinned to a
commit SHA) and cross-checks the result against Kiranico.

This module holds the package-wide constants only. The fetcher, the parsers
and the build arrive in M1 (DOCS/IMPLEMENTATION.md).

Scraper etiquette (CLAUDE.md): at most one request per second, a generic
project User-Agent with no personal details, conditional requests, and raw
responses cached under pipeline/.cache/.

Design: DOCS/PLAN.md §1 (Data pipeline).
"""

USER_AGENT = "WildsSetSearch-pipeline/0.1"
"""Generic project User-Agent: no names, e-mail addresses or URLs."""

MIN_REQUEST_INTERVAL_S = 1.0
"""Minimum seconds between two requests to the same host."""

GITHUB_RAW_BASE = "https://raw.githubusercontent.com"
"""Raw file host for the primary source (mhdb-wilds-data, GPL-3.0), addressed by commit SHA."""

GITHUB_API_BASE = "https://api.github.com"
"""GitHub REST API: used only to find the latest data commit and list a folder."""

KIRANICO_BASE = "https://mhwilds.kiranico.com"
"""Cross-check source: Kiranico page data (append .txt to a page URL)."""

SCHEMA_VERSION = 1
"""Version of the app/data JSON schema the pipeline writes."""
