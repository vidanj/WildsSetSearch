# SPDX-License-Identifier: GPL-3.0-or-later
"""Build the app's game data: python -m pipeline.build

Orchestrator (edge: network through Fetcher, files through emit/report).
Steps:

  1. pin      pipeline/sources.json (--update-source moves it to the newest data commit)
  2. source   download the pinned mhdb-wilds-data files (cached; --offline: cache only)
  3. parse    mhdb_data/parse.py -> model.Source
  4. filter   filters.py, by named rules and overrides/<ver>.json exclusions
  5. derive   derive.py -> core + names documents
  6. validate validate.py; any error stops here, before data is written
  7. check    Kiranico cross-check (crosscheck.py), unless --no-crosscheck
  8. write    app/data/<ver>/{core,names.en,names.es-419,manifest}.json,
              app/data/versions.json, pipeline/reports/<ver>.md (always)

The same inputs always give byte-identical output. After a build that
changed app/, run `node tools/precache.js` so the service worker caches the
new files (the tests fail until you do).

Usage::

    python -m pipeline.build                 # cached sources, Kiranico cache reused
    python -m pipeline.build --offline       # no network at all
    python -m pipeline.build --refresh       # revalidate cached Kiranico pages
    python -m pipeline.build --update-source # move the mhdb-wilds-data pin first
    python -m pipeline.build --no-crosscheck

Entry points: run(files, overrides, kiranico) -> Result (pure), main(argv)

Design: DOCS/PLAN.md §1, DOCS/IMPLEMENTATION.md M1b.
"""

from __future__ import annotations

import argparse
import pathlib
import sys
from dataclasses import dataclass

from pipeline.crosscheck import Finding, crosscheck
from pipeline.derive import Output, derive
from pipeline.emit import write_dataset, write_versions
from pipeline.fetch import CACHE_DIR, Fetcher, FetchError
from pipeline.filters import Drop, apply_filters
from pipeline.issues import Issue, errors
from pipeline.kiranico.pages import KiranicoData, fetch_kiranico
from pipeline.mhdb_data.parse import parse
from pipeline.mhdb_data.source import Pin, download, latest_pin, load_pin, save_pin
from pipeline.overrides import Overrides, OverridesError, load_overrides
from pipeline.report import render_report
from pipeline.validate import validate

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
APP_DATA_DIR = REPO_ROOT / "app" / "data"
REPORTS_DIR = pathlib.Path(__file__).resolve().parent / "reports"


@dataclass(frozen=True)
class Result:
    output: Output
    issues: list[Issue]
    drops: list[Drop]
    findings: list[Finding] | None
    skipped_files: tuple[str, ...]

    @property
    def ok(self) -> bool:
        return not errors(self.issues)


def run(files: dict[str, bytes], overrides: Overrides, kiranico: KiranicoData | None) -> Result:
    """Steps 3-7, without any I/O."""
    source = parse(files)
    filtered, drops = apply_filters(source, overrides)
    output = derive(filtered, overrides)
    issues = list(output.issues) + validate(output.core, output.names, overrides.expected_counts)
    findings = crosscheck(output, kiranico, overrides, drops) if kiranico is not None else None
    return Result(output, issues, drops, findings, source.skipped_files)


def sources_manifest(pin: Pin) -> list[dict]:
    return [
        {
            "name": "mhdb-wilds-data",
            "role": "primary",
            "url": f"https://github.com/{pin.repo}",
            "commit": pin.commit,
            "committedAt": pin.committedAt,
            "license": pin.license,
        },
        {"name": "Kiranico", "role": "cross-check", "url": "https://mhwilds.kiranico.com"},
    ]


def write_outputs(result: Result, pin: Pin, overrides: Overrides, kiranico_pages: list[str], data_dir: pathlib.Path, reports_dir: pathlib.Path) -> None:
    version = overrides.game_version
    if result.ok:
        write_dataset(data_dir / version, result.output, sources_manifest(pin))
        write_versions(data_dir, version)
    report = render_report(
        core=result.output.core,
        pin=pin,
        overrides=overrides,
        issues=result.issues,
        drops=result.drops,
        findings=result.findings,
        kiranico_pages=kiranico_pages,
        skipped_files=result.skipped_files,
    )
    reports_dir.mkdir(parents=True, exist_ok=True)
    (reports_dir / f"{version}.md").write_text(report, "utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build app/data/<gameVersion>/ from the pinned sources.")
    parser.add_argument("--offline", action="store_true", help="use cached sources only")
    parser.add_argument("--update-source", action="store_true", help="move the mhdb-wilds-data pin to the newest data commit")
    parser.add_argument("--refresh", action="store_true", help="revalidate cached Kiranico pages")
    parser.add_argument("--no-crosscheck", action="store_true", help="skip the Kiranico cross-check")
    args = parser.parse_args(argv)
    if args.offline and (args.update_source or args.refresh):
        parser.error("--update-source and --refresh need the network")

    fetcher = Fetcher(CACHE_DIR, offline=args.offline)
    try:
        pin = load_pin()
        if args.update_source:
            newer = latest_pin(fetcher, pin)
            if newer.commit != pin.commit:
                save_pin(newer)
                print(f"pin moved to {newer.commit[:12]} ({newer.committedAt}); check gameVersion {newer.gameVersion!r}")
            pin = newer
        if not pin.gameVersion:
            print("pipeline/sources.json: set mhdbData.gameVersion first", file=sys.stderr)
            return 2
        overrides = load_overrides(pin.gameVersion)
        files = download(fetcher, pin)
        kiranico = None if args.no_crosscheck else fetch_kiranico(fetcher, refresh=args.refresh)
    except (FetchError, OverridesError) as error:
        print(f"build stopped: {error}", file=sys.stderr)
        return 2

    result = run(files, overrides, kiranico)
    write_outputs(result, pin, overrides, kiranico.pages if kiranico else [], APP_DATA_DIR, REPORTS_DIR)

    version = pin.gameVersion
    found = result.findings or []
    unexplained = sum(1 for f in found if not f.explained)
    print(f"mhdb-wilds-data @ {pin.commit[:12]} -> game version {version}")
    print(f"issues: {len(errors(result.issues))} errors, {len(result.issues) - len(errors(result.issues))} warnings; dropped: {len(result.drops)}")
    if result.findings is not None:
        print(f"cross-check: {len(found)} differences, {unexplained} unexplained ({len(kiranico.pages)} Kiranico pages)")
    print(f"network requests: {fetcher.network_requests}; report: pipeline/reports/{version}.md")
    if not result.ok:
        for issue in errors(result.issues)[:20]:
            print(f"  error {issue.code}: {issue.where} {issue.detail}", file=sys.stderr)
        print("no data written", file=sys.stderr)
        return 1
    print(f"wrote app/data/{version}/ - now run: node tools/precache.js")
    return 0


if __name__ == "__main__":
    sys.exit(main())
