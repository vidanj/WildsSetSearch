# SPDX-License-Identifier: GPL-3.0-or-later
"""Download the mhdb-wilds-data merged files at a pinned commit.

Edge module (network through pipeline.fetch.Fetcher only). The pin lives in
pipeline/sources.json, so a build is reproducible and a data update is a
deliberate, reviewable change:

    python -m pipeline.mhdb_data.source                  # download the pinned files (cached)
    python -m pipeline.mhdb_data.source --offline        # cache only, no network
    python -m pipeline.mhdb_data.source --update-source  # move the pin to the newest
                                                         # commit touching output/merged

Files under a commit SHA never change, so they are fetched with
revalidate=False: after the first download, re-runs need no network. Only
--update-source and the weapons folder listing use the GitHub REST API (2
unauthenticated requests).

Entry points:
    load_pin(path)            -> Pin
    save_pin(pin, path)
    latest_pin(fetcher, pin)  -> Pin   newest commit touching pin.path
    file_list(fetcher, pin)   -> [relative paths]   MERGED_FILES + weapons/*.json
    download(fetcher, pin)    -> {relative path: bytes}

Design: DOCS/PLAN.md §1 (Primary source), DOCS/IMPLEMENTATION.md M1a.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys
import urllib.parse
from dataclasses import asdict, dataclass, replace

from pipeline import GITHUB_API_BASE, GITHUB_RAW_BASE
from pipeline.fetch import CACHE_DIR, Fetcher, FetchError

SOURCES_PATH = pathlib.Path(__file__).resolve().parent.parent / "sources.json"

MERGED_FILES = (
    "Skill.json",
    "Armor.json",
    "Accessory.json",
    "Amulet.json",
    "WeaponSeries.json",
)
"""Top-level merged files the pipeline reads. Weapons come from WEAPONS_DIR.

Not read (checked in M1a, see DOCS/PLAN.md § Data formats): Charm.json
(cosmetic weapon charms, not talismans), PartNames.json (monster parts),
ArmorUpgrade.json (redundant with each piece's defense.max)."""

WEAPONS_DIR = "weapons"

GITHUB_JSON = "application/vnd.github+json"


@dataclass(frozen=True)
class Pin:
    repo: str
    path: str
    commit: str
    committedAt: str  # noqa: N815 (mirrors the JSON key)
    license: str
    gameVersion: str = ""  # noqa: N815
    """The game version the pinned data represents. A human judgment, recorded in
    DOCS/PLAN.md § Data formats; --update-source keeps it and asks to re-check it."""


DEFAULT_PIN = Pin(repo="LartTyler/mhdb-wilds-data", path="output/merged", commit="", committedAt="", license="GPL-3.0")


def load_pin(path: pathlib.Path = SOURCES_PATH) -> Pin:
    data = json.loads(path.read_text("utf-8"))["mhdbData"]
    return Pin(**data)


def save_pin(pin: Pin, path: pathlib.Path = SOURCES_PATH) -> None:
    data = json.loads(path.read_text("utf-8")) if path.is_file() else {}
    data["mhdbData"] = asdict(pin)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", "utf-8", newline="\n")


def latest_pin(fetcher: Fetcher, pin: Pin) -> Pin:
    """The newest commit that touches pin.path (asks the GitHub API)."""
    query = urllib.parse.urlencode({"path": pin.path, "per_page": "1"})
    url = f"{GITHUB_API_BASE}/repos/{pin.repo}/commits?{query}"
    response = fetcher.get(url, expect_type="application/json", accept=GITHUB_JSON)
    if response is None:
        raise FetchError(f"no commit list for {pin.repo}")
    commits = response.json()
    if not commits:
        raise FetchError(f"{pin.repo} has no commits touching {pin.path}")
    newest = commits[0]
    return replace(pin, commit=newest["sha"], committedAt=newest["commit"]["committer"]["date"])


def raw_url(pin: Pin, relpath: str) -> str:
    return f"{GITHUB_RAW_BASE}/{pin.repo}/{pin.commit}/{pin.path}/{relpath}"


def file_list(fetcher: Fetcher, pin: Pin) -> list[str]:
    """MERGED_FILES plus every weapons/*.json at the pinned commit."""
    url = f"{GITHUB_API_BASE}/repos/{pin.repo}/contents/{pin.path}/{WEAPONS_DIR}?ref={pin.commit}"
    response = fetcher.get(url, expect_type="application/json", accept=GITHUB_JSON, revalidate=False)
    if response is None:
        raise FetchError(f"no {WEAPONS_DIR}/ folder at {pin.commit}")
    weapons = sorted(
        f"{WEAPONS_DIR}/{entry['name']}"
        for entry in response.json()
        if entry.get("type") == "file" and entry["name"].endswith(".json")
    )
    return [*MERGED_FILES, *weapons]


def download(fetcher: Fetcher, pin: Pin) -> dict[str, bytes]:
    """Downloads (or reads from cache) every file of file_list(); fails on a missing one."""
    if not pin.commit:
        raise FetchError("sources.json has no pinned commit; run with --update-source")
    files: dict[str, bytes] = {}
    for relpath in file_list(fetcher, pin):
        response = fetcher.get(raw_url(pin, relpath), revalidate=False)
        if response is None:
            raise FetchError(f"missing at {pin.commit[:12]}: {pin.path}/{relpath}")
        files[relpath] = response.body
    return files


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Download the pinned mhdb-wilds-data merged files.")
    parser.add_argument("--update-source", action="store_true", help="move the pin to the newest data commit")
    parser.add_argument("--offline", action="store_true", help="use the cache only")
    args = parser.parse_args(argv)
    if args.update_source and args.offline:
        parser.error("--update-source needs the network")

    fetcher = Fetcher(CACHE_DIR, offline=args.offline)
    pin = load_pin() if SOURCES_PATH.is_file() else DEFAULT_PIN
    if args.update_source:
        newer = latest_pin(fetcher, pin)
        if newer.commit != pin.commit:
            save_pin(newer)
            print(f"pin moved: {pin.commit[:12] or '(none)'} -> {newer.commit[:12]} ({newer.committedAt})")
            print(f"check that gameVersion {newer.gameVersion!r} in pipeline/sources.json still matches the data")
        else:
            print(f"pin already at the newest data commit {pin.commit[:12]}")
        pin = newer

    files = download(fetcher, pin)
    total = sum(len(body) for body in files.values())
    print(f"{pin.repo}@{pin.commit[:12]} ({pin.committedAt}), {len(files)} files, {total / 1e6:.1f} MB")
    for relpath, body in files.items():
        print(f"  {relpath:32} {len(body):>10,} bytes")
    print(f"network requests: {fetcher.network_requests}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
