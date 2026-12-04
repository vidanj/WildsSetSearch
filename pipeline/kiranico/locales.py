# SPDX-License-Identifier: GPL-3.0-or-later
"""Kiranico language maps: follow them, never guess a translated slug.

Pure. Every Kiranico link carries "hrefs", a {locale: path} map, and every
text node ("tx") carries {locale: text}. Translated page slugs cannot be
derived from the English ones (es-419 "j-guardianfuego-3" for en
"guardianblaze-jwl-3"), so a localized page is reached only through its map.

Entry points:
    localized_path(hrefs, locale) -> path        (KeyError if the map lacks it)
    localized_text(children, locale) -> str

Design: CLAUDE.md "Never guess a translated slug: follow the page's language
map", DOCS/PLAN.md § Data formats (Kiranico).
"""

from __future__ import annotations


def localized_path(hrefs: dict[str, str], locale: str) -> str:
    """The page path for locale, taken from a link's language map."""
    try:
        path = hrefs[locale]
    except KeyError:
        raise KeyError(f"language map has no {locale!r} entry: {sorted(hrefs)}") from None
    if not (isinstance(path, str) and path.startswith("/")):
        raise KeyError(f"language map entry for {locale!r} is not a site path: {path!r}")
    return path


def localized_text(children, locale: str) -> str:
    """Text of a tx node's children: the locale's entry, or the plain string."""
    if isinstance(children, dict):
        return str(children.get(locale) or "")
    return "" if children is None else str(children)
