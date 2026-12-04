# SPDX-License-Identifier: GPL-3.0-or-later
"""The Issue record shared by derive.py and validate.py.

Pure. Issues are structured (level, code, where, detail), never prose meant
for app users: the build report prints them, and any "error" stops the build
before data is written.

Design: DOCS/IMPLEMENTATION.md "Errors as codes".
"""

from __future__ import annotations

from dataclasses import dataclass

ERROR = "error"
WARNING = "warning"


@dataclass(frozen=True)
class Issue:
    level: str
    """ERROR stops the build; WARNING is reported only."""
    code: str
    """Stable kebab-case code, e.g. "unknown-skill"."""
    where: str
    """Which record: "armor gore-helm-alpha", "skills", ..."""
    detail: str = ""


def errors(issues) -> list[Issue]:
    return [i for i in issues if i.level == ERROR]
