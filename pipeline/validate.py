# SPDX-License-Identifier: GPL-3.0-or-later
"""Check the generated data documents against the data rules.

Pure: core + names documents (and the expected counts) in, Issues out. It
checks the output itself, not the source, so the rules are the same ones the
app's loader applies at load time (app/core/validate-data.js mirrors them in
M2a). Any ERROR stops the build before anything is written.

Rules (codes):
  bad-schema            top-level keys, schema or gameVersion wrong
  bad-limits            limits missing or malformed
  duplicate-id          (from derive) two records share an id
  bad-kind              unknown skill kind, decoration kind or armor part
  bad-number            rarity, size, defense, resistances or rank out of shape
  bad-slots             not 0-3 sizes in 1..maxSlotSize, largest first
  unknown-skill         a reference to a skill id that does not exist
  level-out-of-range    a skill level outside 1..max
  skill-repeated        the same skill twice on one item
  empty-skills          a decoration or craftable talisman with no skill
  kind-mismatch         a skill of the wrong kind for the item: armor carries
                        armor/set/group only, decorations their own kind,
                        talismans armor only, weapons weapon only
  bad-thresholds        a set/group skill whose thresholds are missing, not
                        increasing, or not one per level; or thresholds on
                        another kind
  unknown-series        armor or weapon pointing at a missing series
  bad-full-set          a series fullSet that is not true, or a full armor set
                        whose pieces do not fill every part exactly once
  missing-name          an id without a non-empty name in a locale
  stray-name            a name for an id that does not exist
  count-mismatch        (warning) a count differs from overrides expectedCounts;
                        "series.fullSet" counts the series with fullSet

Entry point: validate(core, names, expected_counts) -> [Issue]

Design: DOCS/PLAN.md §1 (Validation), CLAUDE.md "Reject invalid references
at build and load time".
"""

from __future__ import annotations

import collections

from pipeline import SCHEMA_VERSION
from pipeline.issues import ERROR, WARNING, Issue
from pipeline.model import DECORATION_KINDS, LOCALES, PARTS, SKILL_KINDS

CORE_KEYS = ("schema", "gameVersion", "limits", "skills", "series", "armor", "decorations", "charms", "weapons")
NAME_COLLECTIONS = ("skills", "series", "armor", "decorations", "charms", "weapons", "weaponSeries")
ALLOWED_SKILL_KINDS = {
    "armor": {"armor", "set", "group"},
    "charms": {"armor"},
    "weapons": {"weapon"},
}
FLAG_COUNTS = ("fullSet",)
"""expectedCounts keys "<collection>.<flag>" that count records with that flag true."""


def _is_int(value, low=None, high=None) -> bool:
    if not isinstance(value, int) or isinstance(value, bool):
        return False
    return (low is None or value >= low) and (high is None or value <= high)


def validate(core: dict, names: dict[str, dict], expected_counts: dict[str, int] | None = None) -> list[Issue]:
    issues: list[Issue] = []

    def error(code: str, where: str, detail: str = "") -> None:
        issues.append(Issue(ERROR, code, where, detail))

    if list(core) != list(CORE_KEYS) or core.get("schema") != SCHEMA_VERSION or not core.get("gameVersion"):
        error("bad-schema", "core", f"keys {list(core)}, schema {core.get('schema')!r}")
        return issues

    limits = core["limits"]
    talisman = limits.get("talisman") if isinstance(limits, dict) else None
    max_slot = limits.get("maxSlotSize") if isinstance(limits, dict) else None
    if (
        not isinstance(limits, dict)
        or limits.get("parts") != list(PARTS)
        or not _is_int(max_slot, 1)
        or not isinstance(talisman, dict)
        or not all(_is_int(talisman.get(k), 0) for k in ("maxSkills", "maxArmorSlots", "maxWeaponSlots"))
        or not isinstance(talisman.get("verified"), bool)
        or not (isinstance(limits.get("res"), list) and len(limits["res"]) == 5)
    ):
        error("bad-limits", "limits", repr(limits))
        return issues

    skills = {s["id"]: s for s in core["skills"]}
    for s in core["skills"]:
        where = f"skills {s['id']}"
        if s.get("kind") not in SKILL_KINDS:
            error("bad-kind", where, f"kind {s.get('kind')!r}")
            continue
        if not _is_int(s.get("max"), 1):
            error("bad-number", where, f"max {s.get('max')!r}")
        thresholds = s.get("thresholds")
        if s["kind"] in ("set", "group"):
            ok = (
                isinstance(thresholds, list)
                and len(thresholds) == s.get("max")
                and all(_is_int(t, 1, len(PARTS)) for t in thresholds)
                and all(a < b for a, b in zip(thresholds, thresholds[1:]))
            )
            if not ok:
                error("bad-thresholds", where, f"thresholds {thresholds!r} for max {s.get('max')!r}")
        elif thresholds is not None:
            error("bad-thresholds", where, f"{s['kind']} skill must not have thresholds")

    def check_slots(slots, where: str) -> None:
        ok = (
            isinstance(slots, list)
            and len(slots) <= 3
            and all(_is_int(x, 1, max_slot) for x in slots)
            and slots == sorted(slots, reverse=True)
        )
        if not ok:
            error("bad-slots", where, repr(slots))

    def check_skill_refs(refs, where: str, allowed: set[str]) -> None:
        seen = collections.Counter(ref[0] for ref in refs if isinstance(ref, list) and len(ref) == 2)
        for skill_id, n in seen.items():
            if n > 1:
                error("skill-repeated", where, skill_id)
        for ref in refs:
            if not (isinstance(ref, list) and len(ref) == 2):
                error("unknown-skill", where, repr(ref))
                continue
            skill_id, level = ref
            skill = skills.get(skill_id)
            if skill is None:
                error("unknown-skill", where, str(skill_id))
            elif skill["kind"] not in allowed:
                error("kind-mismatch", where, f"{skill['kind']} skill {skill_id}")
            elif not _is_int(level, 1, skill["max"]):
                error("level-out-of-range", where, f"{skill_id} level {level!r} (max {skill['max']})")

    series_ids = {s["id"] for s in core["series"]}
    full_sets = {}
    for s in core["series"]:
        if not _is_int(s.get("rarity"), 1, 8):
            error("bad-number", f"series {s['id']}", f"rarity {s.get('rarity')!r}")
        if "fullSet" in s:
            if s["fullSet"] is True:
                full_sets[s["id"]] = []
            else:
                error("bad-full-set", f"series {s['id']}", f"fullSet {s['fullSet']!r}")

    for a in core["armor"]:
        where = f"armor {a['id']}"
        if a.get("part") not in PARTS:
            error("bad-kind", where, f"part {a.get('part')!r}")
        if a.get("series") not in series_ids:
            error("unknown-series", where, str(a.get("series")))
        defense = a.get("def")
        if not (isinstance(defense, list) and len(defense) == 2 and all(_is_int(x, 0) for x in defense) and defense[0] <= defense[1]):
            error("bad-number", where, f"def {defense!r}")
        if not (isinstance(a.get("res"), list) and len(a["res"]) == 5 and all(_is_int(x) for x in a["res"])):
            error("bad-number", where, f"res {a.get('res')!r}")
        if not _is_int(a.get("rarity"), 1, 8):
            error("bad-number", where, f"rarity {a.get('rarity')!r}")
        check_slots(a.get("slots"), where)
        check_skill_refs(a.get("skills", []), where, ALLOWED_SKILL_KINDS["armor"])
        if a.get("series") in full_sets:
            full_sets[a["series"]].append(a.get("part"))

    # A full armor set is equipped whole, so it needs exactly one piece per part.
    for series_id, parts in sorted(full_sets.items()):
        if sorted(map(str, parts)) != sorted(PARTS):
            error("bad-full-set", f"series {series_id}", f"parts {sorted(map(str, parts))}")

    for d in core["decorations"]:
        where = f"decorations {d['id']}"
        if d.get("kind") not in DECORATION_KINDS:
            error("bad-kind", where, f"kind {d.get('kind')!r}")
            continue
        if not _is_int(d.get("size"), 1, max_slot):
            error("bad-number", where, f"size {d.get('size')!r}")
        if not _is_int(d.get("rarity"), 1, 8):
            error("bad-number", where, f"rarity {d.get('rarity')!r}")
        if not d.get("skills"):
            error("empty-skills", where)
        check_skill_refs(d.get("skills", []), where, {d["kind"]})

    for c in core["charms"]:
        where = f"charms {c['id']}"
        if not (_is_int(c.get("rarity"), 1, 8) and _is_int(c.get("rank"), 1)):
            error("bad-number", where, f"rarity {c.get('rarity')!r}, rank {c.get('rank')!r}")
        if not c.get("skills"):
            error("empty-skills", where)
        check_skill_refs(c.get("skills", []), where, ALLOWED_SKILL_KINDS["charms"])
        check_slots(c.get("armorSlots"), where)
        check_slots(c.get("weaponSlots"), where)

    weapon_series = set(names.get("en", {}).get("weaponSeries", {}))
    for w in core["weapons"]:
        where = f"weapons {w['id']}"
        if not _is_int(w.get("rarity"), 1, 8):
            error("bad-number", where, f"rarity {w.get('rarity')!r}")
        if w.get("series") is not None and w["series"] not in weapon_series:
            error("unknown-series", where, str(w.get("series")))
        check_slots(w.get("slots"), where)
        check_skill_refs(w.get("skills", []), where, ALLOWED_SKILL_KINDS["weapons"])

    # Names: every id named (non-empty) in every locale, and nothing extra.
    expected_ids = {c: {r["id"] for r in core[c]} for c in ("skills", "series", "armor", "decorations", "charms", "weapons")}
    expected_ids["weaponSeries"] = weapon_series
    for locale in LOCALES:
        doc = names.get(locale)
        if not isinstance(doc, dict) or doc.get("locale") != locale:
            error("missing-name", f"names {locale}", "names document missing")
            continue
        for collection in NAME_COLLECTIONS:
            entries = doc.get(collection, {})
            for record_id in sorted(expected_ids[collection]):
                entry = entries.get(record_id)
                text = entry.get("name") if isinstance(entry, dict) else entry
                if not (isinstance(text, str) and text.strip()):
                    error("missing-name", f"{collection} {record_id}", locale)
            for record_id in sorted(set(entries) - expected_ids[collection]):
                error("stray-name", f"{collection} {record_id}", locale)
        for skill_id, entry in doc.get("skills", {}).items():
            skill = skills.get(skill_id)
            if skill and len(entry.get("levels", [])) != skill["max"]:
                error("missing-name", f"skills {skill_id}", f"{locale}: {len(entry.get('levels', []))} level texts for max {skill['max']}")

    for key, expected in sorted((expected_counts or {}).items()):
        collection, _, kind = key.partition(".")
        records = core.get(collection, [])
        if kind in FLAG_COUNTS:
            actual = sum(1 for r in records if r.get(kind) is True)
        else:
            actual = sum(1 for r in records if not kind or r.get("kind") == kind)
        if actual != expected:
            issues.append(Issue(WARNING, "count-mismatch", key, f"{actual} (expected {expected})"))

    return issues
