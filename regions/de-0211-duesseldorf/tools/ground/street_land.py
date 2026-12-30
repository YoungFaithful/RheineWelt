#!/usr/bin/env python3
"""Whose ground is it? Cuts the land of the streets out of the land register, for src/world/street-land.ts.

  python3 street_land.py <register.gpkg> [--blocks=-4_-9,-1_-3]

The register: "ALKIS NW Grundrissdaten vereinfacht (gpkg)" of the city (CREDITS.md). Only the standard library is needed.
Kept are streets, ways and squares. The green beside a street has a use of its own there and is left out, so it stays green.
One file per block of 2 km, named after its corner: {"shapes": [[outline, hole, ...], ...]}, an outline being x, z of its first
corner and then the steps to the next, in decimetres of the game's metres. A shape is in every block it touches.
"""
import json
import math
import sqlite3
import struct
import sys
from pathlib import Path

BLOCK = 2000
# corner of the game's metres in EPSG:25832
EAST, NORTH = 351000, 5669000
# corners closer than this to the line without them go, metres
FINE = 0.15
OUT = Path(__file__).resolve().parents[2] / "content/ground/street-land"
WHICH = """select geometrie from Nutzung where nutzart in ('Straßenverkehr', 'Weg', 'Platz')
  and coalesce(bez, '') not like 'Begleitfläche%' order by oid"""


def rings(blob):
    """The outlines of a GeoPackage multipolygon, one list per polygon."""
    at = 8 + (0, 32, 48, 48, 64)[(blob[3] >> 1) & 7]

    def take(form):
        nonlocal at
        v = struct.unpack_from(form, blob, at)
        at += struct.calcsize(form)
        return v

    def head(kind):
        end = "<" if take("B")[0] else ">"
        got = take(end + "I")[0]
        if got != kind:
            raise SystemExit(f"a shape of type {got}, not {kind}")
        return end

    end = head(6)
    for _ in range(take(end + "I")[0]):
        e = head(3)
        out = []
        for _ in range(take(e + "I")[0]):
            n = take(e + "I")[0]
            v = take(f"{e}{2 * n}d")
            out.append([(v[i] - EAST, NORTH - v[i + 1]) for i in range(0, 2 * n - 2, 2)])
        yield out


def thinned(ring):
    """Douglas and Peucker, begun at two corners far from each other."""
    far = max(range(len(ring)), key=lambda i: math.dist(ring[0], ring[i]))
    line = ring + ring[:1]
    keep = {0, far, len(ring)}
    todo = [(0, far), (far, len(ring))]
    while todo:
        a, b = todo.pop()
        (ax, az), (bx, bz) = line[a], line[b]
        long = math.hypot(bx - ax, bz - az)
        best, where = FINE, None
        for i in range(a + 1, b):
            px, pz = line[i]
            d = abs((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / long if long > 0.01 else math.dist(line[i], line[a])
            if d > best:
                best, where = d, i
        if where:
            keep.add(where)
            todo += [(a, where), (where, b)]
    return [ring[i] for i in sorted(keep) if i < len(ring)]


def steps(ring):
    out, last = [], (0, 0)
    for p in ring:
        q = (round(p[0] * 10), round(p[1] * 10))
        if q != last or not out:
            out += [q[0] - last[0], q[1] - last[1]]
        last = q
    return out


def main():
    paths = [a for a in sys.argv[1:] if not a.startswith("--")]
    only = next((set(a[9:].split(",")) for a in sys.argv[1:] if a.startswith("--blocks=")), None)
    if len(paths) != 1:
        raise SystemExit(__doc__)
    blocks = {}
    for (blob,) in sqlite3.connect(f"file:{paths[0]}?mode=ro", uri=True).execute(WHICH):
        for shape in rings(blob):
            xs, zs = [p[0] for p in shape[0]], [p[1] for p in shape[0]]
            flat = [s for s in (steps(thinned(r)) for r in shape) if len(s) >= 6]
            if not flat:
                continue
            for i in range(math.floor(min(xs) / BLOCK), math.floor(max(xs) / BLOCK) + 1):
                for j in range(math.floor(min(zs) / BLOCK), math.floor(max(zs) / BLOCK) + 1):
                    blocks.setdefault(f"{i}_{j}", []).append(flat)
    OUT.mkdir(parents=True, exist_ok=True)
    total = 0
    for name, shapes in sorted(blocks.items()):
        if only and name not in only:
            continue
        text = json.dumps({"shapes": shapes}, separators=(",", ":")) + "\n"
        (OUT / f"{name}.json").write_text(text)
        total += len(text)
    print(f"{len(only or blocks)} blocks, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
