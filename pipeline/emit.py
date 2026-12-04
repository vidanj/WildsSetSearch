# SPDX-License-Identifier: GPL-3.0-or-later
"""Write the data documents deterministically.

Edge module (writes files); the serializers themselves are pure.

Format: compact JSON with one record per line, so `git diff` shows exactly
which records changed, while the file stays valid JSON:

    {"schema":1,"gameVersion":"1.041","limits":{...},
    "skills":[
    {"id":"adrenaline-rush",...},
    ...
    ]}

UTF-8 without escaping, LF line endings, keys in a fixed order, records
sorted by id (derive.py). The same input always produces the same bytes:
no timestamps. The manifest's date is the pinned source commit's date.

Written per build (app/data/<gameVersion>/):
    core.json, names.en.json, names.es-419.json, manifest.json
and app/data/versions.json (the available versions and the default).

Entry points:
    dumps_lines(obj, expand) -> str
    write_dataset(out_dir, output, sources) -> manifest dict
    write_versions(data_dir, game_version)

Design: DOCS/PLAN.md §1 (Output), DOCS/IMPLEMENTATION.md M1b (emit.py).
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib

from pipeline import SCHEMA_VERSION
from pipeline.derive import Output
from pipeline.model import LOCALES

CORE_EXPAND = ("skills", "series", "armor", "decorations", "charms", "weapons")
NAMES_EXPAND = ("skills", "series", "armor", "decorations", "charms", "weapons", "weaponSeries")
NOTICE = (
    "Monster Hunter Wilds game text and data are (C) CAPCOM. Extracted by mhdb-wilds-data "
    "(GPL-3.0); this dataset is distributed under GPL-3.0-or-later as part of Wilds Set Search."
)


def _compact(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def dumps_lines(obj: dict, expand: tuple[str, ...]) -> str:
    """Serializes obj; each list or dict under a key in `expand` gets one item per line."""
    parts = []
    for key, value in obj.items():
        head = _compact(key) + ":"
        if key in expand and isinstance(value, list):
            body = "[\n" + ",\n".join(_compact(item) for item in value) + "\n]" if value else "[]"
        elif key in expand and isinstance(value, dict):
            body = "{\n" + ",\n".join(_compact(k) + ":" + _compact(v) for k, v in value.items()) + "\n}" if value else "{}"
        else:
            body = _compact(value)
        parts.append(head + body)
    return "{" + ",\n".join(parts) + "}\n"


def _write(path: pathlib.Path, text: str) -> dict:
    data = text.encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def write_dataset(out_dir: pathlib.Path, output: Output, sources: list[dict]) -> dict:
    """Writes core, names and manifest into out_dir; returns the manifest."""
    files = {"core.json": _write(out_dir / "core.json", dumps_lines(output.core, CORE_EXPAND))}
    for locale in LOCALES:
        name = f"names.{locale}.json"
        files[name] = _write(out_dir / name, dumps_lines(output.names[locale], NAMES_EXPAND))
    manifest = {
        "schema": SCHEMA_VERSION,
        "gameVersion": output.core["gameVersion"],
        "license": "GPL-3.0-or-later",
        "notice": NOTICE,
        "sources": sources,
        "files": files,
    }
    _write(out_dir / "manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    return manifest


def write_versions(data_dir: pathlib.Path, game_version: str) -> dict:
    """Adds game_version to data_dir/versions.json and makes it the default."""
    path = data_dir / "versions.json"
    current = json.loads(path.read_text("utf-8")) if path.is_file() else {"default": game_version, "available": []}
    available = sorted(set(current.get("available", [])) | {game_version}, key=_version_key)
    versions = {"default": game_version, "available": available}
    _write(path, json.dumps(versions, ensure_ascii=False, indent=2) + "\n")
    return versions


def _version_key(version: str):
    return tuple(int(p) if p.isdigit() else p for p in version.split("."))
