# SPDX-License-Identifier: GPL-3.0-or-later
"""Polite, cached HTTP GET for the data pipeline (standard library only).

Edge module: the only place in the pipeline that touches the network. Every
source module (mhdb_data, kiranico) fetches through a Fetcher, so the
scraper etiquette in CLAUDE.md is enforced in one place:

  - at most one request per second per host (MIN_REQUEST_INTERVAL_S);
  - a generic project User-Agent, no personal details;
  - conditional requests (If-None-Match / If-Modified-Since); a 304 reuses
    the cached body;
  - raw responses cached on disk, so re-parsing never re-fetches.

Usage::

    fetcher = Fetcher(CACHE_DIR)
    response = fetcher.get(url, expect_type="text/plain")   # None on 404/soft-404
    fetcher = Fetcher(CACHE_DIR, offline=True)               # cache only

Cache layout: <cache_dir>/<host>/<sha256(url)>.body and .meta.json (url,
status, etag, last_modified, content_type, fetched_at). Writes are atomic.

`expect_type` turns a 200 with another content type into a soft-404 (None):
Kiranico answers missing `.txt` pages with an HTML page, not a 404.
`revalidate=False` skips the network when a cached copy exists; use it for
URLs whose content can never change (raw files addressed by a commit SHA).

Tests inject `opener`, `clock` and `sleep`, so no test touches the network
or waits (pipeline/tests/test_fetch.py).

Design: DOCS/PLAN.md §1 (Data pipeline), DOCS/IMPLEMENTATION.md M1a.
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone

from pipeline import MIN_REQUEST_INTERVAL_S, USER_AGENT

CACHE_DIR = pathlib.Path(__file__).resolve().parent / ".cache"
"""Default cache location (gitignored by the `.cache` pattern)."""

RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})


class FetchError(Exception):
    """A request failed for good (after retries), or offline with no cache."""


@dataclass(frozen=True)
class Response:
    url: str
    body: bytes
    content_type: str
    fetched_at: str
    """ISO-8601 UTC time the body was downloaded (not when it was revalidated)."""
    from_cache: bool
    """True when the body came from disk (offline, revalidate=False, or a 304)."""

    def text(self) -> str:
        return self.body.decode("utf-8")

    def json(self):
        return json.loads(self.body)


@dataclass(frozen=True)
class _Raw:
    status: int
    headers: dict[str, str]
    body: bytes


Opener = Callable[[urllib.request.Request, float], object]


def _default_opener(request: urllib.request.Request, timeout: float):
    return urllib.request.urlopen(request, timeout=timeout)  # noqa: S310 (https only, see get())


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _media_type(content_type: str) -> str:
    return content_type.split(";", 1)[0].strip().lower()


class Fetcher:
    """Rate-limited, conditional, disk-cached HTTP GET."""

    def __init__(
        self,
        cache_dir: pathlib.Path | str = CACHE_DIR,
        *,
        min_interval: float = MIN_REQUEST_INTERVAL_S,
        offline: bool = False,
        retries: int = 2,
        backoff: float = 2.0,
        timeout: float = 30.0,
        opener: Opener = _default_opener,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        now: Callable[[], str] = _utc_now,
    ) -> None:
        if min_interval < MIN_REQUEST_INTERVAL_S:
            raise ValueError(f"min_interval must be at least {MIN_REQUEST_INTERVAL_S}s (scraper etiquette)")
        self.cache_dir = pathlib.Path(cache_dir)
        self.min_interval = min_interval
        self.offline = offline
        self.retries = retries
        self.backoff = backoff
        self.timeout = timeout
        self._opener = opener
        self._clock = clock
        self._sleep = sleep
        self._now = now
        self._last_request: dict[str, float] = {}
        self.network_requests = 0
        """How many requests went to the network (for reports and tests)."""

    # -- public ---------------------------------------------------------

    def get(
        self,
        url: str,
        *,
        expect_type: str | None = None,
        revalidate: bool = True,
        accept: str | None = None,
    ) -> Response | None:
        """Fetches url. Returns None on 404 or soft-404; raises FetchError otherwise."""
        parts = urllib.parse.urlsplit(url)
        if parts.scheme != "https" or not parts.hostname:
            raise ValueError(f"only absolute https URLs are fetched: {url!r}")
        body_path, meta_path = self._cache_paths(parts.hostname, url)
        cached = self._read_cache(body_path, meta_path)

        if cached is not None and (self.offline or not revalidate):
            return self._checked(cached, expect_type)
        if self.offline:
            raise FetchError(f"offline and not cached: {url}")

        headers = {"User-Agent": USER_AGENT}
        if accept:
            headers["Accept"] = accept
        if cached is not None:
            meta = cached[1]
            if meta.get("etag"):
                headers["If-None-Match"] = meta["etag"]
            if meta.get("last_modified"):
                headers["If-Modified-Since"] = meta["last_modified"]

        raw = self._request_with_retries(parts.hostname, url, headers)

        if raw.status == 304:
            if cached is None:
                raise FetchError(f"304 Not Modified without a cached copy: {url}")
            return self._checked(cached, expect_type)
        if raw.status == 404:
            return None
        if raw.status != 200:
            raise FetchError(f"HTTP {raw.status} for {url}")

        meta = {
            "url": url,
            "status": raw.status,
            "etag": raw.headers.get("etag"),
            "last_modified": raw.headers.get("last-modified"),
            "content_type": raw.headers.get("content-type", ""),
            "fetched_at": self._now(),
        }
        if expect_type and _media_type(meta["content_type"]) != _media_type(expect_type):
            return None  # soft-404: do not cache a page we did not ask for
        self._write_cache(body_path, meta_path, raw.body, meta)
        return Response(url, raw.body, meta["content_type"], meta["fetched_at"], from_cache=False)

    # -- internals ------------------------------------------------------

    def _cache_paths(self, host: str, url: str) -> tuple[pathlib.Path, pathlib.Path]:
        key = hashlib.sha256(url.encode("utf-8")).hexdigest()
        folder = self.cache_dir / host
        return folder / f"{key}.body", folder / f"{key}.meta.json"

    @staticmethod
    def _read_cache(body_path: pathlib.Path, meta_path: pathlib.Path):
        if not (body_path.is_file() and meta_path.is_file()):
            return None
        return body_path.read_bytes(), json.loads(meta_path.read_text("utf-8"))

    @staticmethod
    def _write_cache(body_path: pathlib.Path, meta_path: pathlib.Path, body: bytes, meta: dict) -> None:
        body_path.parent.mkdir(parents=True, exist_ok=True)
        for path, data in ((body_path, body), (meta_path, json.dumps(meta, indent=2).encode("utf-8"))):
            tmp = path.with_suffix(path.suffix + ".tmp")
            tmp.write_bytes(data)
            os.replace(tmp, path)

    @staticmethod
    def _checked(cached, expect_type: str | None) -> Response | None:
        body, meta = cached
        content_type = meta.get("content_type", "")
        if expect_type and _media_type(content_type) != _media_type(expect_type):
            return None
        return Response(meta["url"], body, content_type, meta.get("fetched_at", ""), from_cache=True)

    def _wait_for_slot(self, host: str) -> None:
        last = self._last_request.get(host)
        if last is not None:
            wait = self.min_interval - (self._clock() - last)
            if wait > 0:
                self._sleep(wait)
        self._last_request[host] = self._clock()

    def _request_with_retries(self, host: str, url: str, headers: dict[str, str]) -> _Raw:
        attempt = 0
        while True:
            self._wait_for_slot(host)
            self.network_requests += 1
            try:
                raw = self._open(urllib.request.Request(url, headers=headers, method="GET"))
            except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
                if attempt >= self.retries:
                    raise FetchError(f"{url}: {error}") from error
            else:
                if raw.status not in RETRY_STATUSES or attempt >= self.retries:
                    return raw
            self._sleep(self.backoff * (2**attempt))
            attempt += 1

    def _open(self, request: urllib.request.Request) -> _Raw:
        try:
            response = self._opener(request, self.timeout)
        except urllib.error.HTTPError as error:
            headers = {k.lower(): v for k, v in (error.headers or {}).items()}
            try:
                body = error.read()
            except Exception:  # noqa: BLE001 (an error page body is optional)
                body = b""
            return _Raw(error.code, headers, body)
        with response:  # type: ignore[attr-defined]
            status = getattr(response, "status", None) or response.getcode()  # type: ignore[attr-defined]
            headers = {k.lower(): v for k, v in response.headers.items()}  # type: ignore[attr-defined]
            return _Raw(status, headers, response.read())  # type: ignore[attr-defined]
