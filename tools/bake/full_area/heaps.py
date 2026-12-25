# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "rasterio", "scipy", "shapely>=2", "mapbox-earcut", "pyproj", "pillow"]
# ///
"""Levels the ground under streets that are younger than the height data: heaps and pits of the building site.

  uv run tools/bake/full_area/heaps.py --world DIR --layers DIR [--dry]

Writes layers/{tile}/level.json (points [x, z, new, old] of the 2 m grid), which bake.py applies to the bare terrain. Run it on
a world, then bake ground, streets and bridges again. Only where a street rises or falls by more than STEEP over 4 m; bridges
and their ramps are left alone.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree
from shapely import STRtree

sys.path.insert(0, str(Path(__file__).parent.parent))
import common as c
import drive_check as dc
import osm_all

FAST = ("primary", "secondary", "tertiary", "residential", "unclassified", "living")
FIRST = shapely.box(0, -1000, 1000, 0)  # the first square is built by hand (bridges.py expects its ground)
STEEP, GRADE, REACH = 0.16, 0.07, 70


def links(w, every, edits, only=()):
    """Slip roads that lie on the edge of a bank: a bed of their own, level across, no steeper than 1 : 12 along, banks beside it."""
    cars = [(r, l) for r, l in every if dc.rc.base(r) in dc.rc.CAR and not r.get("tunnel")]
    tree = shapely.STRtree([l for _, l in cars])
    for r, l in cars:
        if not r["class"].endswith("_link") or r.get("bridge") or l.length < 20 or only and r["id"] not in only:
            continue
        s = np.arange(0, l.length + 1e-6, 0.5)
        q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        d = np.gradient(q, axis=0)
        n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None].clip(1e-6)
        lanes = [w.ground(q + n * v) for v in (-1.2, 0, 1.2)]
        if not all(np.isfinite(v).all() for v in lanes) or FIRST.contains(l.interpolate(0.5, normalized=True)):
            continue
        rough = max(np.abs(v[4:] - v[:-4]).max() for v in lanes)  # over 2 m
        if rough < 0.36 and not only:  # a named one: the bank may lie on its edge, beside the wheel tracks measured here
            continue
        top = dc.surfaces(w.near(l, 1), q)
        y = np.array([max([g, *[v for v in t if g < v < g + 0.4]]) for g, t in zip(lanes[1], top)])  # the end of a deck counts
        e = np.abs(s[:, None] - s[None]) / 12
        new = ((y[None] + e).min(1) + (y[None] - e).max(1)) / 2
        f = np.clip(np.minimum(s, s[-1] - s) / 6, 0, 1)
        new = y + (new - y) * f
        half = float(r.get("width") or 4) / 2 + 1.0
        x0, z0, x1, z1 = (int(v // 2 * 2) for v in l.bounds)
        X, Z = (v.ravel().astype(float) for v in np.meshgrid(np.arange(x0 - 14, x1 + 16, 2), np.arange(z0 - 14, z1 + 16, 2)))
        P = np.stack([X, Z], 1)
        dist, k = cKDTree(q).query(P)
        P, dist, k = P[dist < 12], dist[dist < 12], k[dist < 12]
        h = w.ground(P)
        other = shapely.union_all([cars[i][1].buffer(float(cars[i][0].get("width") or 6) / 2 + (2.2 if cars[i][0].get("bridge") else 1.0)) for i in tree.query(l, "dwithin", 25) if cars[i][0]["id"] != r["id"]])
        side = np.where(dist <= half + 1.4, new[k], np.clip(h, new[k] - (dist - half - 1.4) / 1.6, new[k] + (dist - half - 1.4) / 1.6))  # 1.4: the grid's triangles
        ch = np.isfinite(h) & (np.abs(side - h) > 0.02) & ~shapely.contains_xy(shapely.union(other, FIRST.buffer(6)), P[:, 0], P[:, 1])
        ch &= (dist <= half) | (np.abs(side - h) < 2.5)  # a wall or an underpass beside the lane stays
        if not ch.any():
            continue
        print(f"slip road {r['id']} at {np.round(q[len(q) // 2])}: {rough:.2f} m over 2 m; {ch.sum()} points, {float((side - h)[ch].min()):.2f} to {float((side - h)[ch].max()):+.2f} m")
        for (x, z), v, o in zip(P[ch], side[ch], h[ch]):
            for t in {f"{int((x - a) // 500)}_{int((z - b) // 500)}" for a in (0, 1) for b in (0, 1)}:
                if t in w.tiles:
                    edits.setdefault(t, {}).setdefault((x, z), [int(x), int(z), round(float(v), 3), round(float(o), 3)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, default=c.WORLD)
    ap.add_argument("--layers", type=Path, default=c.FULL / "layers")
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--rings", type=int, help="only tiles of the city's rings 1 to this one; the ground on their border to other tiles stays")
    ap.add_argument("--ways", type=lambda t: set(t.split(",")), default=set(), help="only the beds of these slip roads, smooth or not")
    a = ap.parse_args()
    w = dc.Solid(a.world)
    data = osm_all.load()
    every = [(r, l) for r, l in data["roads"] + data["rails"]]
    decks = shapely.union_all([l.buffer(22) for r, l in every if r.get("bridge") or r.get("tunnel")])
    shapely.prepare(decks)
    roads = [(r, l) for r, l in every if r["class"].split("_")[0] in FAST and not r.get("bridge") and not r.get("tunnel")]
    bad, far = [], []
    for r, l in roads if not a.ways else ():
        s = np.arange(0, l.length, 2.0)
        if len(s) < 4:
            continue
        q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        g = w.ground(q)
        k = np.flatnonzero(np.abs(g[2:] - g[:-2]) > STEEP * 4)
        for i in k:
            p = shapely.Point(q[i + 1])
            if np.isfinite(g[i:i + 3]).all() and not decks.contains(p) and not FIRST.buffer(80).contains(p):
                bad.append((q[i + 1], r["id"], r.get("name") or r["class"]))
                far.append(REACH)
        s = np.arange(0, l.length, 1.0)  # single points of the grid that stand out, and short steps
        q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        d = np.gradient(q, axis=0) if len(q) > 1 else q * 0
        n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None].clip(1e-6)
        for side in (-1.2, 0, 1.2):
            g = w.ground(q + n * side)
            hop, turn = np.abs(g[1:] - g[:-1]), np.abs(g[2:-2] - (g[:-4] + g[4:]) / 2)
            for i in {*np.flatnonzero(hop > 0.2), *(np.flatnonzero(turn > 0.14) + 2)}:
                p = shapely.Point(q[i])
                if not decks.contains(p) and not FIRST.buffer(80).contains(p):
                    bad.append((q[i], r["id"], r.get("name") or r["class"]))
                    far.append(22)
    area = shapely.union_all([shapely.Point(b[0]).buffer(f) for b, f in zip(bad, far)])
    edits = {}
    for g in shapely.get_parts(area) if bad else []:
        near = [(r, l.intersection(g)) for r, l in roads if l.intersects(g)]
        half = shapely.union_all([l.buffer((float(r.get("width") or 6)) / 2 + 2.6, cap_style="flat") for r, l in near])
        x0, z0, x1, z1 = (int(v // 2 * 2) for v in half.bounds)
        X, Z = (v.ravel().astype(float) for v in np.meshgrid(np.arange(x0 - 16, x1 + 18, 2), np.arange(z0 - 16, z1 + 18, 2)))
        P = np.stack([X, Z], 1)
        h = w.ground(P)
        ok = np.isfinite(h)
        P, h = P[ok], h[ok]
        on = shapely.contains_xy(half, P[:, 0], P[:, 1])
        R, y = P[on], h[on]
        d = np.hypot(*(R[:, None] - R[None]).transpose(2, 0, 1)) * GRADE
        new = ((y[None] + d).min(1) + (y[None] - d).max(1)) / 2  # the surface nearest to the ground that is nowhere steeper
        rim = g.exterior
        f = np.clip(shapely.distance(rim, shapely.points(R)) / 15, 0, 1)  # joins the untouched street at the rim
        new = y + (new - y) * f
        dist, k = cKDTree(R).query(P)
        side = np.where(on, new[k], np.clip(h, new[k] - dist / 1.6, new[k] + dist / 1.6))  # banks of 1 : 1.6 beside it
        ch = np.abs(side - h) > 0.02
        ch &= ~shapely.contains_xy(decks, P[:, 0], P[:, 1])
        print(f"{sorted({b[2] for b in bad if g.contains(shapely.Point(b[0]))})} at {np.round(g.centroid.coords[0])}: {ch.sum()} points, {float((side - h)[ch].min(initial=0)):.2f} to {float((side - h)[ch].max(initial=0)):+.2f} m")
        for (x, z), n, o in zip(P[ch], side[ch], h[ch]):
            for t in {f"{int((x - e) // 500)}_{int((z - v) // 500)}" for e in (0, 1) for v in (0, 1)}:  # points on a border belong to both tiles
                if t in w.tiles:
                    edits.setdefault(t, {})[x, z] = [int(x), int(z), round(float(n), 3), round(float(o), 3)]
    print(sum(map(len, edits.values())), "points in", len(edits), "tiles", *sorted(edits))
    links(w, every, edits, a.ways)
    if a.rings:
        own = {t["id"] for t in json.loads((c.FULL / "tiles.json").read_text())["tiles"] if t["ring"] <= a.rings}
        touch = lambda x, z: {f"{int((x - e) // 500)}_{int((z - v) // 500)}" for e in (0, 1) for v in (0, 1)} & w.tiles
        edits = {t: {q: p for q, p in v.items() if touch(*q) <= own} for t, v in edits.items() if t in own}
        edits = {t: v for t, v in edits.items() if v}
        print("kept:", sum(map(len, edits.values())), "points in", len(edits), "tiles of rings 1 to", a.rings)
    if not a.dry:
        for t, v in edits.items():
            f = a.layers / t / "level.json"
            old = {(p[0], p[1]): p for p in json.loads(f.read_text())["points"]} if f.exists() else {}
            for p in v.values():
                old[p[0], p[1]] = [*p[:3], old.get((p[0], p[1]), p)[3]]
            f.write_text(json.dumps({"about": "ground levelled under streets newer than the height data: [x, z, new, old]", "points": list(old.values())}))


main()
