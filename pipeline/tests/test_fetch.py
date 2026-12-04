# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests for pipeline.fetch.Fetcher, with no network and no waiting.

A fake opener plays scripted responses, and a fake clock and sleep record
the waits the rate limiter asks for. Covers: rate limiting per host, the
User-Agent, conditional requests, 304 reuse, soft-404, 404, retries with
backoff, offline mode, revalidate=False, and the https-only rule.

Run from the repo root::

    python -m unittest discover -s pipeline/tests

Design: DOCS/PLAN.md §1, CLAUDE.md "Scraper etiquette".
"""

import email.message
import io
import json
import tempfile
import unittest
import urllib.error

from pipeline import USER_AGENT
from pipeline.fetch import Fetcher, FetchError


def _headers(values):
    message = email.message.Message()
    for key, value in values.items():
        message[key] = value
    return message


class FakeResponse:
    def __init__(self, status, body=b"", headers=None):
        self.status = status
        self.headers = _headers(headers or {})
        self._body = body

    def read(self):
        return self._body

    def getcode(self):
        return self.status

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class FakeOpener:
    """Plays scripted outcomes in order; records every request it receives."""

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.requests = []

    def __call__(self, request, timeout):
        self.requests.append(request)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        status, body, headers = outcome
        if status >= 300:
            raise urllib.error.HTTPError(
                request.full_url, status, "scripted", _headers(headers or {}), io.BytesIO(body)
            )
        return FakeResponse(status, body, headers)


class FakeTime:
    """A clock that only moves when sleep() is called (or advance())."""

    def __init__(self):
        self.now = 1000.0
        self.sleeps = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

    def advance(self, seconds):
        self.now += seconds


TEXT = {"Content-Type": "text/plain; charset=utf-8", "ETag": '"v1"', "Last-Modified": "Wed, 01 Jan 2025 00:00:00 GMT"}
URL = "https://example.test/data/skills.txt"


class FetcherTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.cache_dir = self._tmp.name
        self.time = FakeTime()

    def fetcher(self, opener, **kwargs):
        return Fetcher(
            self.cache_dir,
            opener=opener,
            clock=self.time.clock,
            sleep=self.time.sleep,
            now=lambda: "2026-12-04T00:00:00+00:00",
            **kwargs,
        )


class TestBasics(FetcherTestCase):
    def test_get_returns_body_and_sends_user_agent(self):
        opener = FakeOpener((200, b"hello", TEXT))
        response = self.fetcher(opener).get(URL, expect_type="text/plain")
        self.assertEqual(response.body, b"hello")
        self.assertEqual(response.text(), "hello")
        self.assertFalse(response.from_cache)
        self.assertEqual(opener.requests[0].get_header("User-agent"), USER_AGENT)

    def test_404_returns_none(self):
        self.assertIsNone(self.fetcher(FakeOpener((404, b"", {}))).get(URL))

    def test_other_client_errors_raise(self):
        with self.assertRaises(FetchError):
            self.fetcher(FakeOpener((403, b"", {}))).get(URL)

    def test_only_https_urls(self):
        fetcher = self.fetcher(FakeOpener())
        for bad in ("http://example.test/x", "file:///etc/passwd", "relative/path"):
            with self.assertRaises(ValueError):
                fetcher.get(bad)

    def test_min_interval_below_one_second_is_refused(self):
        with self.assertRaises(ValueError):
            Fetcher(self.cache_dir, min_interval=0.5)

    def test_json_helper(self):
        opener = FakeOpener((200, json.dumps({"a": 1}).encode(), {"Content-Type": "application/json"}))
        self.assertEqual(self.fetcher(opener).get(URL).json(), {"a": 1})


class TestSoft404(FetcherTestCase):
    def test_unexpected_content_type_is_none_and_not_cached(self):
        opener = FakeOpener((200, b"<html>", {"Content-Type": "text/html"}), (200, b"ok", TEXT))
        fetcher = self.fetcher(opener)
        self.assertIsNone(fetcher.get(URL, expect_type="text/plain"))
        # Not cached: the next call goes to the network again, unconditionally.
        self.assertEqual(fetcher.get(URL, expect_type="text/plain").body, b"ok")
        self.assertIsNone(opener.requests[1].get_header("If-none-match"))

    def test_content_type_parameters_are_ignored(self):
        opener = FakeOpener((200, b"ok", {"Content-Type": "TEXT/PLAIN; charset=utf-8"}))
        self.assertIsNotNone(self.fetcher(opener).get(URL, expect_type="text/plain"))


class TestRateLimit(FetcherTestCase):
    def test_waits_between_requests_to_the_same_host(self):
        opener = FakeOpener((200, b"a", TEXT), (200, b"b", TEXT))
        fetcher = self.fetcher(opener)
        fetcher.get("https://example.test/a")
        self.time.advance(0.25)
        fetcher.get("https://example.test/b")
        self.assertEqual(self.time.sleeps, [0.75])

    def test_no_wait_when_enough_time_passed(self):
        opener = FakeOpener((200, b"a", TEXT), (200, b"b", TEXT))
        fetcher = self.fetcher(opener)
        fetcher.get("https://example.test/a")
        self.time.advance(5)
        fetcher.get("https://example.test/b")
        self.assertEqual(self.time.sleeps, [])

    def test_hosts_are_limited_independently(self):
        opener = FakeOpener((200, b"a", TEXT), (200, b"b", TEXT))
        fetcher = self.fetcher(opener)
        fetcher.get("https://one.test/a")
        fetcher.get("https://two.test/b")
        self.assertEqual(self.time.sleeps, [])


class TestConditionalRequests(FetcherTestCase):
    def test_sends_validators_and_reuses_body_on_304(self):
        opener = FakeOpener((200, b"body", TEXT), (304, b"", {}))
        fetcher = self.fetcher(opener)
        fetcher.get(URL)
        self.time.advance(5)
        again = fetcher.get(URL)
        second = opener.requests[1]
        self.assertEqual(second.get_header("If-none-match"), '"v1"')
        self.assertEqual(second.get_header("If-modified-since"), TEXT["Last-Modified"])
        self.assertEqual(again.body, b"body")
        self.assertTrue(again.from_cache)

    def test_200_on_revalidation_replaces_the_cache(self):
        opener = FakeOpener((200, b"old", TEXT), (200, b"new", {**TEXT, "ETag": '"v2"'}))
        fetcher = self.fetcher(opener)
        fetcher.get(URL)
        self.time.advance(5)
        self.assertEqual(fetcher.get(URL).body, b"new")
        offline = self.fetcher(FakeOpener(), offline=True)
        self.assertEqual(offline.get(URL).body, b"new")

    def test_revalidate_false_skips_the_network_when_cached(self):
        opener = FakeOpener((200, b"pinned", TEXT))
        fetcher = self.fetcher(opener)
        fetcher.get(URL, revalidate=False)
        again = fetcher.get(URL, revalidate=False)
        self.assertEqual(again.body, b"pinned")
        self.assertTrue(again.from_cache)
        self.assertEqual(fetcher.network_requests, 1)


class TestOffline(FetcherTestCase):
    def test_serves_cached_copy_without_network(self):
        self.fetcher(FakeOpener((200, b"cached", TEXT))).get(URL)
        offline = self.fetcher(FakeOpener(), offline=True)
        response = offline.get(URL, expect_type="text/plain")
        self.assertEqual(response.body, b"cached")
        self.assertTrue(response.from_cache)
        self.assertEqual(offline.network_requests, 0)

    def test_raises_when_not_cached(self):
        with self.assertRaises(FetchError):
            self.fetcher(FakeOpener(), offline=True).get(URL)


class TestRetries(FetcherTestCase):
    def test_retries_server_errors_with_backoff(self):
        opener = FakeOpener((503, b"", {}), (502, b"", {}), (200, b"ok", TEXT))
        response = self.fetcher(opener, backoff=2.0).get(URL)
        self.assertEqual(response.body, b"ok")
        self.assertEqual(len(opener.requests), 3)
        self.assertIn(2.0, self.time.sleeps)
        self.assertIn(4.0, self.time.sleeps)

    def test_retries_network_errors_then_gives_up(self):
        error = urllib.error.URLError("unreachable")
        opener = FakeOpener(error, error, error)
        with self.assertRaises(FetchError):
            self.fetcher(opener, retries=2).get(URL)
        self.assertEqual(len(opener.requests), 3)

    def test_persistent_server_error_raises(self):
        opener = FakeOpener((500, b"", {}), (500, b"", {}), (500, b"", {}))
        with self.assertRaises(FetchError):
            self.fetcher(opener).get(URL)


if __name__ == "__main__":
    unittest.main()
