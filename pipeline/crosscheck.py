# SPDX-License-Identifier: GPL-3.0-or-later
"""Cross-check the generated data against Kiranico.

Pure: the derived Output, parsed KiranicoData and Overrides in, Findings out.
Findings never stop the build (Kiranico is a 1.040 reference, not the
source of truth); the report lists them, and every expected difference is
explained in overrides/<ver>.json "crosscheckExplained" (with a reason).
"No unexplained differences" is the bar for accepting a dataset.

Names are matched on letters and digits only (match_key), because the two
sources sometimes differ in punctuation ("Guardianblaze Jwl [3]" vs
"Guardian/Blaze Jwl [3]").

Two kinds of difference are explained automatically, because they are
systematic rather than case by case:
  - a Kiranico record that the pipeline dropped on purpose (filters.py);
    the explanation names the filter rule;
  - Kiranico placeholder records named "#Rejected# ..." (unused game slots
    that Kiranico lists and the primary source omits).
Everything else needs an entry in overrides "crosscheckExplained".

Sections and kinds:
  skills, series, decorations, weapons  only-in-data, only-in-kiranico, name-es-419
  skills                                 kind (a skill in another kind's table)
  thresholds                             value (set/group piece counts)
  weapons                                value (slots, skills)
  armor                                  value (part, base defense, res, slots, skills)
  decoration-skills                      value (skills and levels)

Entry points: match_key(name), crosscheck(output, kiranico, overrides, drops) -> [Finding]

Design: DOCS/PLAN.md §1 (Cross-check), § Data formats (Kiranico).
"""

from __future__ import annotations

import collections
import re
from dataclasses import dataclass, replace

from pipeline.derive import Output, slugify
from pipeline.kiranico.pages import KiranicoData
from pipeline.overrides import Overrides


@dataclass(frozen=True)
class Finding:
    section: str
    key: str
    """Our id when the record is in the data, else Kiranico's match key."""
    kind: str
    detail: str
    explained: str | None = None


def match_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", slugify(name))


def _fmt_skills(skills) -> str:
    return ", ".join(f"{name} +{level}" for name, level in sorted(skills)) or "none"


PLACEHOLDER_PREFIX = "#Rejected#"
PLACEHOLDER_REASON = "Kiranico lists an unused placeholder ('#Rejected#') entry that the primary source omits"


def crosscheck(output: Output, kiranico: KiranicoData, overrides: Overrides, drops=()) -> list[Finding]:
    core, en, es = output.core, output.names["en"], output.names["es-419"]
    findings: list[Finding] = []
    add = lambda section, key, kind, detail: findings.append(Finding(section, key, kind, detail))

    skill_by_key = {match_key(en["skills"][s["id"]]["name"]): s for s in core["skills"]}

    def our_skill_list(refs) -> list[tuple[str, int]]:
        return [(en["skills"][skill_id]["name"], level) for skill_id, level in refs if skill_id in en["skills"]]

    def their_skill_list(skills) -> list[tuple[str, int]]:
        out = []
        for name, level in skills:
            skill = skill_by_key.get(match_key(name))
            out.append((en["skills"][skill["id"]]["name"] if skill else name, level))
        return out

    def compare_names(section: str, ours: dict[str, str], theirs: list) -> dict[str, object]:
        """ours: {id: English name}; theirs: rows with .name. Returns {id: their row} for matches."""
        by_key = {match_key(name): record_id for record_id, name in ours.items()}
        matched: dict[str, object] = {}
        seen: set[str] = set()
        for row in theirs:
            key = match_key(row.name["en"])
            if key in seen:
                continue  # same-name rows (e.g. weapon trios) count once
            seen.add(key)
            record_id = by_key.get(key)
            if record_id is None:
                add(section, key, "only-in-kiranico", row.name["en"])
                continue
            matched[record_id] = row
            ours_es = es[section][record_id]
            ours_es = ours_es["name"] if isinstance(ours_es, dict) else ours_es
            if ours_es != row.name["es-419"]:
                add(section, record_id, "name-es-419", f"data {ours_es!r} / kiranico {row.name['es-419']!r}")
        for record_id in sorted(set(ours) - set(matched)):
            add(section, record_id, "only-in-data", ours[record_id])
        return matched

    # Skills: names, kinds (by table), thresholds.
    matched_skills = compare_names("skills", {s["id"]: en["skills"][s["id"]]["name"] for s in core["skills"]}, kiranico.skills)
    skills = {s["id"]: s for s in core["skills"]}
    table_kinds = collections.defaultdict(collections.Counter)
    for skill_id, row in matched_skills.items():
        table_kinds[row.table][skills[skill_id]["kind"]] += 1
    for skill_id, row in sorted(matched_skills.items()):
        skill = skills[skill_id]
        expected_kind = table_kinds[row.table].most_common(1)[0][0]
        if skill["kind"] != expected_kind:
            add("skills", skill_id, "kind", f"data {skill['kind']!r} / kiranico lists it with {expected_kind} skills")
        if skill["kind"] in ("set", "group") and row.thresholds and list(row.thresholds) != skill.get("thresholds"):
            add("thresholds", skill_id, "value", f"data {skill.get('thresholds')} / kiranico {list(row.thresholds)}")

    # Series and decorations: names.
    compare_names("series", en["series"], kiranico.series)
    compare_names("decorations", en["decorations"], kiranico.decorations)

    # Weapons: names, slots and skills.
    weapons = {w["id"]: w for w in core["weapons"]}
    matched_weapons = compare_names("weapons", en["weapons"], kiranico.weapons)
    for weapon_id, row in sorted(matched_weapons.items()):
        ours = weapons[weapon_id]
        if tuple(ours["slots"]) != row.slots:
            add("weapons", weapon_id, "value", f"slots data {ours['slots']} / kiranico {list(row.slots)}")
        if sorted(our_skill_list(ours["skills"])) != sorted(their_skill_list(row.skills)):
            add("weapons", weapon_id, "value", f"skills data [{_fmt_skills(our_skill_list(ours['skills']))}] / kiranico [{_fmt_skills(their_skill_list(row.skills))}]")

    # Armor detail sample.
    armor = {a["id"]: a for a in core["armor"]}
    armor_by_key = {match_key(name): armor_id for armor_id, name in en["armor"].items()}
    for series_name, pieces in sorted(kiranico.series_details.items()):
        for piece in pieces:
            armor_id = armor_by_key.get(match_key(piece.name["en"]))
            if armor_id is None:
                add("armor", match_key(piece.name["en"]), "only-in-kiranico", f"{piece.name['en']} ({series_name})")
                continue
            ours = armor[armor_id]
            checks = [
                ("part", ours["part"], piece.part),
                ("base defense", ours["def"][0], piece.defense),
                ("res", list(ours["res"]), list(piece.res) if piece.res is not None else None),
                ("slots", list(ours["slots"]), list(piece.slots) if piece.slots is not None else None),
            ]
            for label, mine, theirs in checks:
                if theirs is not None and mine != theirs:
                    add("armor", armor_id, "value", f"{label} data {mine} / kiranico {theirs}")
            if piece.skills is not None and sorted(our_skill_list(ours["skills"])) != sorted(their_skill_list(piece.skills)):
                add("armor", armor_id, "value", f"skills data [{_fmt_skills(our_skill_list(ours['skills']))}] / kiranico [{_fmt_skills(their_skill_list(piece.skills))}]")

    # Decoration detail sample.
    decorations = {d["id"]: d for d in core["decorations"]}
    deco_by_key = {match_key(name): deco_id for deco_id, name in en["decorations"].items()}
    for deco_name, skill_rows in sorted(kiranico.decoration_details.items()):
        deco_id = deco_by_key.get(match_key(deco_name))
        if deco_id is None:
            continue  # already reported by the decorations name check
        theirs = sorted(their_skill_list([(names["en"], level) for names, level in skill_rows]))
        mine = sorted(our_skill_list(decorations[deco_id]["skills"]))
        if mine != theirs:
            add("decoration-skills", deco_id, "value", f"data [{_fmt_skills(mine)}] / kiranico [{_fmt_skills(theirs)}]")

    dropped = {(d.collection, match_key(d.name)): d.rule for d in drops}

    def explain(f: Finding) -> str | None:
        if f.kind == "only-in-kiranico":
            if f.detail.startswith(PLACEHOLDER_PREFIX):
                return PLACEHOLDER_REASON
            rule = dropped.get((f.section, f.key))
            if rule:
                return f"Dropped on purpose by the pipeline's '{rule}' filter"
        return overrides.explanation(f.section, f.key, f.kind)

    explained = [replace(f, explained=explain(f)) for f in findings]
    return sorted(explained, key=lambda f: (f.section, f.kind, f.key, f.detail))
