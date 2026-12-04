# SPDX-License-Identifier: GPL-3.0-or-later
"""mhdb-wilds-data: the pipeline's primary source.

LartTyler/mhdb-wilds-data (GPL-3.0) publishes merged JSON files extracted
from the game files, under output/merged/. This package downloads them at a
pinned commit (source.py). From M1b it also parses them into the pipeline
model (parse.py).

Design: DOCS/PLAN.md §1 (Primary source), Decision 4.
"""
