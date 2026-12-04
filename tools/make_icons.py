# SPDX-License-Identifier: GPL-3.0-or-later
"""Generate the app icons as PNG files (Python standard library only).

Developer tool. Draws our own simple mark (a shield with a gem, for "armor
plus decorations") and writes the icons the web app manifest needs:

    app/icons/icon-192.png           purpose "any"      (rounded square)
    app/icons/icon-512.png           purpose "any"      (rounded square)
    app/icons/icon-maskable-512.png  purpose "maskable" (full-bleed background;
                                     the mark stays inside the 80% safe circle)

Android requires PNG icons (not SVG) to install the app. No Capcom images:
CLAUDE.md allows text and our own simple icons only. The output is
deterministic, so re-running without changes produces identical files. To
use your own art instead, replace the three PNGs (same names and sizes).

How it draws: each shape is a polygon (curves are flattened into short
segments). Each pixel row is sampled at 4 sub-rows. On each sub-row the
polygon's even-odd spans are intersected exactly with the pixel columns, so
edges come out anti-aliased without per-pixel supersampling. Layers are
composited back to front with premultiplied alpha.

Usage::

    python tools/make_icons.py

Design: DOCS/PLAN.md §5 (PWA install), DOCS/IMPLEMENTATION.md M0.
"""

from __future__ import annotations

import pathlib
import struct
import zlib

OUT_DIR = pathlib.Path(__file__).resolve().parent.parent / "app" / "icons"

BACKGROUND = (27, 36, 48)  # #1b2430, the manifest's background/theme color
ACCENT = (232, 169, 58)  # #e8a93a, the dark theme's accent
SUBROWS = 4

Point = tuple[float, float]
Polygon = list[Point]
Color = tuple[int, int, int]


def quadratic(p0: Point, control: Point, p1: Point, steps: int = 24) -> Polygon:
    """Points along a quadratic Bezier curve, excluding p0 and including p1."""
    points = []
    for i in range(1, steps + 1):
        t = i / steps
        u = 1 - t
        x = u * u * p0[0] + 2 * u * t * control[0] + t * t * p1[0]
        y = u * u * p0[1] + 2 * u * t * control[1] + t * t * p1[1]
        points.append((x, y))
    return points


def shield() -> Polygon:
    """The outer shield outline, in unit coordinates (0..1, y down)."""
    points: Polygon = [(0.26, 0.23), (0.50, 0.18), (0.74, 0.23), (0.74, 0.50)]
    points += quadratic((0.74, 0.50), (0.74, 0.72), (0.50, 0.85))
    points += quadratic((0.50, 0.85), (0.26, 0.72), (0.26, 0.50))
    return points


def gem() -> Polygon:
    return [(0.50, 0.33), (0.61, 0.49), (0.50, 0.65), (0.39, 0.49)]


def scaled(polygon: Polygon, factor: float, cx: float = 0.5, cy: float = 0.5) -> Polygon:
    return [(cx + (x - cx) * factor, cy + (y - cy) * factor) for x, y in polygon]


def rounded_square(radius: float, steps: int = 12) -> Polygon:
    """A unit square with rounded corners (corner arcs flattened).

    Walks the corners clockwise: top-right, bottom-right, bottom-left,
    top-left. The straight sides are the gaps between consecutive arcs.
    """
    r = radius
    arcs = [
        ((1 - r, 0.0), (1.0, 0.0), (1.0, r)),
        ((1.0, 1 - r), (1.0, 1.0), (1 - r, 1.0)),
        ((r, 1.0), (0.0, 1.0), (0.0, 1 - r)),
        ((0.0, r), (0.0, 0.0), (r, 0.0)),
    ]
    points: Polygon = []
    for start, control, end in arcs:
        points.append(start)
        points += quadratic(start, control, end, steps)
    return points


def full_square() -> Polygon:
    return [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]


def coverage(polygon: Polygon, size: int) -> list[float]:
    """Fraction of each pixel inside the polygon (even-odd rule), row-major."""
    pts = [(x * size, y * size) for x, y in polygon]
    edges = [(pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]
    cover = [0.0] * (size * size)
    weight = 1.0 / SUBROWS
    for row in range(size):
        base = row * size
        for sub in range(SUBROWS):
            y = row + (sub + 0.5) / SUBROWS
            crossings = []
            for (x0, y0), (x1, y1) in edges:
                if (y0 <= y < y1) or (y1 <= y < y0):
                    crossings.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
            crossings.sort()
            for i in range(0, len(crossings) - 1, 2):
                a = max(crossings[i], 0.0)
                b = min(crossings[i + 1], float(size))
                if b <= a:
                    continue
                ia, ib = int(a), int(b)
                if ia == ib:
                    cover[base + ia] += (b - a) * weight
                    continue
                cover[base + ia] += (ia + 1 - a) * weight
                for col in range(ia + 1, ib):
                    cover[base + col] += weight
                if ib < size:
                    cover[base + ib] += (b - ib) * weight
    return [min(1.0, max(0.0, c)) for c in cover]


def render(size: int, layers: list[tuple[Polygon, Color]]) -> bytes:
    """Composites the layers back to front; returns raw RGBA rows."""
    n = size * size
    red, green, blue, alpha = [0.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    for polygon, (r, g, b) in layers:
        cov = coverage(polygon, size)
        for i, a in enumerate(cov):
            if a == 0.0:
                continue
            keep = 1.0 - a
            red[i] = r * a + red[i] * keep
            green[i] = g * a + green[i] * keep
            blue[i] = b * a + blue[i] * keep
            alpha[i] = a + alpha[i] * keep
    out = bytearray()
    for row in range(size):
        out.append(0)  # PNG filter type 0 (None) for this row
        for i in range(row * size, (row + 1) * size):
            a = alpha[i]
            if a <= 0.0:
                out += b"\x00\x00\x00\x00"
                continue
            out += bytes(
                (
                    round(min(255.0, red[i] / a)),
                    round(min(255.0, green[i] / a)),
                    round(min(255.0, blue[i] / a)),
                    round(a * 255),
                )
            )
    return bytes(out)


def png(size: int, raw_rows: bytes) -> bytes:
    """Encodes filtered RGBA rows as an 8-bit RGBA PNG."""

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw_rows, 9))
        + chunk(b"IEND", b"")
    )


def mark_layers() -> list[tuple[Polygon, Color]]:
    outer = shield()
    return [(outer, ACCENT), (scaled(outer, 0.8), BACKGROUND), (gem(), ACCENT)]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    icons = {
        "icon-192.png": (192, [(rounded_square(0.2), BACKGROUND), *mark_layers()]),
        "icon-512.png": (512, [(rounded_square(0.2), BACKGROUND), *mark_layers()]),
        "icon-maskable-512.png": (512, [(full_square(), BACKGROUND), *mark_layers()]),
    }
    for name, (size, layers) in icons.items():
        path = OUT_DIR / name
        path.write_bytes(png(size, render(size, layers)))
        print(f"wrote {path.relative_to(OUT_DIR.parent.parent)} ({size}x{size})")


if __name__ == "__main__":
    main()
