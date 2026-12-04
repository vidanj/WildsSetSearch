# SPDX-License-Identifier: GPL-3.0-or-later
"""Kiranico: the pipeline's cross-check source (never a data source).

Kiranico is stuck at game version 1.040, so it cannot be the primary source.
Its pages are used only to cross-check the generated data (crosscheck.py):
pages.py fetches them, parse.py reads them, and locales.py follows their
language maps.

Design: DOCS/PLAN.md §1 (Cross-check), § Data formats (Kiranico).
"""
