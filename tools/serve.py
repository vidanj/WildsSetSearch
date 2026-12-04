# SPDX-License-Identifier: GPL-3.0-or-later
"""Local development server for the app (Python standard library only).

Developer tool. Serves app/ at http://127.0.0.1:<port>/WildsSetSearch/, the
same subpath GitHub Pages uses, so a stray absolute URL breaks here first
instead of after a deploy. "/" redirects to the app; anything outside the
subpath is a 404.

Why not plain `python -m http.server`: Windows can map .js to text/plain in
the registry, which breaks ES modules. This server forces correct MIME types
for every file type the app ships.

Usage::

    python tools/serve.py            # http://127.0.0.1:8000/WildsSetSearch/
    python tools/serve.py --open     # same, and open the browser
    python tools/serve.py --port 8080

It binds to 127.0.0.1 only. Loopback counts as a secure context, so the
service worker runs as it does on HTTPS. Responses carry
"Cache-Control: no-cache"; the service worker still serves from its own
cache, so see the README for the edit-reload loop.

Design: DOCS/PLAN.md "Tech stack" (Dev server), DOCS/IMPLEMENTATION.md M0.
"""

from __future__ import annotations

import argparse
import functools
import http.server
import pathlib
import webbrowser

BASE_PATH = "/WildsSetSearch/"
APP_DIR = pathlib.Path(__file__).resolve().parent.parent / "app"

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".txt": "text/plain; charset=utf-8",
}


class AppHandler(http.server.SimpleHTTPRequestHandler):
    """Serves APP_DIR under BASE_PATH with fixed MIME types."""

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **MIME_TYPES}

    def do_GET(self) -> None:  # noqa: N802 (http.server naming)
        if self._route():
            super().do_GET()

    def do_HEAD(self) -> None:  # noqa: N802
        if self._route():
            super().do_HEAD()

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _route(self) -> bool:
        """Maps BASE_PATH onto APP_DIR. Returns False when already answered."""
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if path in ("/", BASE_PATH.rstrip("/")):
            self.send_response(301)
            self.send_header("Location", BASE_PATH)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return False
        if not self.path.startswith(BASE_PATH):
            self.send_error(404, "Outside the app path " + BASE_PATH)
            return False
        self.path = self.path[len(BASE_PATH) - 1 :]
        return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve app/ locally under " + BASE_PATH)
    parser.add_argument("--port", type=int, default=8000, help="port (default 8000)")
    parser.add_argument("--open", action="store_true", help="open the app in the browser")
    args = parser.parse_args()

    handler = functools.partial(AppHandler, directory=str(APP_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), handler)
    url = f"http://127.0.0.1:{args.port}{BASE_PATH}"
    print(f"Serving {APP_DIR} at {url}  (Ctrl+C to stop)")
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
