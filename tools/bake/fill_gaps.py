# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "rasterio", "lxml", "pillow", "scipy"]
# ///
"""Rule-based street furniture where OpenStreetMap has none -> generated.json per game tile.

    uv run tools/bake/fill_gaps.py --tiles 351_5669    (after osm_layer.py, trees.py, surface.py)

These objects are INVENTED by rule. They are kept apart from the mapped data on
purpose; every entry names its rule. Real objects always win.
"""
import argparse
import json
import math
from collections import Counter

import numpy as np
import shapely
from PIL import Image
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon

import layers_common as lc

CAR = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "tertiary_link", "secondary_link"}
WALK = {"footway", "path", "cycleway", "pedestrian"}


def pairs(f):
    return np.reshape(f, (-1, 2))


def r1(v):
    return round(float(v), 1)


class Placed:
    """Points with 'how far is the nearest one'."""

    def __init__(self, pts):
        self.p = [tuple(q) for q in pts]
        self.kd = cKDTree(self.p) if self.p else None
        self.new = []

    def dist(self, x, z):
        d = self.kd.query((x, z))[0] if self.kd else math.inf
        return min([d] + [math.hypot(a - x, b - z) for a, b in self.new])

    def add(self, x, z):
        self.new.append((x, z))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", default="351_5669")
    ap.add_argument("--out", type=lc.Path, default=lc.LAYERS)
    a = ap.parse_args()
    for ek, nk in lc.parse_keys(a.tiles):
        run(ek, nk, a.out)


def run(ek, nk, outdir):
    x0, z0 = lc.state_origin(ek, nk)
    tiles = lc.game_tiles(ek, nk)
    docs = [json.loads((outdir / t / "osm.json").read_text()) for t, _, _ in tiles]
    trees = [(t["x"], t["z"]) for tid, _, _ in tiles for t in json.loads((outdir / tid / "trees.json").read_text())["trees"]]
    surf = np.zeros((2048, 2048), np.uint8)
    for t, tx, tz in tiles:
        r, c = int((tz - z0) / 500) * 1024, int((tx - x0) / 500) * 1024
        surf[r:r + 1024, c:c + 1024] = np.array(Image.open(outdir / t / "surface.png"))
    points = [p for d in docs for p in d["points"] if not p.get("underground")]
    by = lambda *k: Placed([(p["x"], p["z"]) for p in points if p["kind"] in k])
    lamps, bins, benches, tree_kd = by("lamp"), by("bin"), by("bench"), cKDTree(trees)
    out = []

    def cls(x, z):
        c, r = int((x - x0) * 2.048), int((z - z0) * 2.048)
        return int(surf[r, c]) if 0 <= r < 2048 and 0 <= c < 2048 else -1

    carriage = shapely.unary_union([LineString(pairs(r["line"])).buffer(r["width"] / 2) for d in docs for r in d["roads"]
                                    if r["class"] in CAR | {"service", "trunk", "primary_link", "trunk_link"} and not r.get("tunnel")])
    tracks = shapely.unary_union([LineString(pairs(r["line"])).buffer(2.2) for d in docs for r in d["rails"] if r["class"] not in ("abandoned", "disused")])
    shapely.prepare(carriage)
    shapely.prepare(tracks)

    def free(x, z, allowed, clear=0.7):
        p = Point(x, z)
        return cls(x, z) in allowed and not carriage.contains(p) and not tracks.contains(p) and tree_kd.query((x, z))[0] > clear

    def put(kind, x, z, dir_, rule, near):
        out.append({"kind": kind, "x": r1(x), "z": r1(z), "dir": round(dir_ % 360), "rule": rule, "near": near})

    def bearing(dx, dz):
        return math.degrees(math.atan2(dx, -dz))  # clockwise from north; north = -z

    # ---- lamps along lit streets and lit paths
    # join the pieces of a street first, so the rhythm does not restart at every junction
    groups = {}
    for d in docs:
        for r in d["roads"]:
            if r.get("bridge") or r.get("tunnel") or r.get("lit") == "no":
                continue
            if r["class"] in CAR:
                groups.setdefault(("street", r.get("name", r["id"]), r["width"]), []).append(r)
            elif r["class"] in WALK and r.get("lit") == "yes" and r.get("footway") not in ("sidewalk", "crossing"):
                groups.setdefault(("path", r.get("name", ""), r["width"]), []).append(r)
    for (what, name, width), rs in sorted(groups.items(), key=lambda g: (g[0][0] != "street", str(g[0][1]))):
        merged = shapely.line_merge(shapely.multilinestrings([LineString(pairs(r["line"])) for r in rs]))
        step, gap = (33.0, 25.0) if what == "street" else (30.0, 24.0)
        for line in shapely.get_parts(merged):
            if line.length < 20:
                continue
            n = max(1, round(line.length / step))
            for i in range(n):
                s0 = (i + 0.5) * line.length / n
                done = False
                for ds in (0, 3, -3, 6, -6):  # slide along the kerb if a tree or a drive is in the way
                    s = min(max(s0 + ds, 0.5), line.length - 0.5)
                    p, q = line.interpolate(s - 0.4), line.interpolate(s + 0.4)
                    tx, tz = (q.x - p.x) / 0.8, (q.y - p.y) / 0.8
                    ln = math.hypot(tx, tz) or 1
                    tx, tz = tx / ln, tz / ln
                    for side in (1, -1):
                        off = width / 2 + 0.7
                        x, z = (p.x + q.x) / 2 - tz * off * side, (p.y + q.y) / 2 + tx * off * side
                        if lamps.dist(x, z) >= gap and free(x, z, {2, 3, 4, 5, 6, 7}):
                            put("lamp", x, z, bearing(tz * side, -tx * side), f"lit {what}, one per {step:.0f} m", name or rs[0]["id"])
                            lamps.add(x, z)
                            done = True
                            break
                    if done:
                        break

    # ---- bus and tram stops: a bin and a bench
    for p in points:
        if p["kind"] not in ("bus_stop", "tram_stop"):
            continue
        spots = [(p["x"] + math.cos(k) * rr, p["z"] + math.sin(k) * rr) for rr in (1.2, 2, 3) for k in np.arange(0, 6.28, 0.52)]
        for kind, have, reach, skip in (("bin", bins, 15, p.get("bin") == "no"), ("bench", benches, 12, p.get("bench") != "yes")):
            if skip or have.dist(p["x"], p["z"]) < reach:
                continue
            for x, z in spots:
                if free(x, z, {2, 3, 4}) and min([9] + [math.hypot(o["x"] - x, o["z"] - z) for o in out]) > 1.0:
                    road = shapely.shortest_line(Point(x, z), carriage)
                    (ax, az), (bx, bz) = road.coords[0], road.coords[-1]
                    put(kind, x, z, bearing(bx - ax, bz - az), "bus or tram stop", p.get("name", p["id"]))
                    have.add(x, z)
                    break

    # ---- bins where a path enters a park or playground
    ways = [(r, LineString(pairs(r["line"]))) for d in docs for r in d["roads"] if r["class"] in WALK and not r.get("tunnel") and not r.get("bridge")]
    for d in docs:
        cell = Polygon([(d["x0"], d["z0"]), (d["x0"] + 500, d["z0"]), (d["x0"] + 500, d["z0"] + 500), (d["x0"], d["z0"] + 500)])
        for ar in d["areas"]:
            if ar["kind"] not in ("park", "playground"):
                continue
            edge = LineString(pairs(ar["rings"][0] + ar["rings"][0][:2])).difference(cell.exterior.buffer(0.5))
            for r, line in ways:
                hit = line.intersection(edge)
                for h in shapely.get_parts(hit):
                    c = h.centroid
                    if h.is_empty or bins.dist(c.x, c.y) < 45:
                        continue
                    s = line.project(c)
                    p, q = line.interpolate(max(0, s - 0.5)), line.interpolate(s + 0.5)
                    ln = math.hypot(q.x - p.x, q.y - p.y) or 1
                    tx, tz = (q.x - p.x) / ln, (q.y - p.y) / ln
                    for side in (1, -1):
                        off = r["width"] / 2 + 0.5
                        x, z = c.x - tz * off * side, c.y + tx * off * side
                        if free(x, z, {2, 3, 4, 5, 6, 7}):
                            put("bin", x, z, bearing(tz * side, -tx * side), f"{ar['kind']} entrance", ar.get("name", ar["id"]))
                            bins.add(x, z)
                            break

    # ---- one bin per group of benches
    for p in points:
        if p["kind"] == "bench" and bins.dist(p["x"], p["z"]) > 35:
            for k in np.arange(0, 6.28, 0.39):
                x, z = p["x"] + 1.8 * math.cos(k), p["z"] + 1.8 * math.sin(k)
                if free(x, z, {2, 3, 4, 5, 7}):
                    put("bin", x, z, p.get("dir", 0), "bench without a bin within 35 m", p["id"])
                    bins.add(x, z)
                    break

    for tid, tx, tz in tiles:
        rows = [o for o in out if lc.tile_of(o["x"], o["z"]) == tid]
        rows = [{"id": f"g-{o['kind']}-{round(o['x'] * 10)}_{round(o['z'] * 10)}", **o} for o in rows]
        (outdir / tid / "generated.json").write_text(json.dumps({
            "version": 1, "tile": tid, "x0": tx, "z0": tz, "invented": True,
            "note": "Placed by rule, not observed. Never merge into osm.json.",
            "points": rows}, ensure_ascii=False, separators=(",", ":")))
        real = Counter(p["kind"] for d in docs if d["tile"] == tid for p in d["points"])
        print(tid, "generated", dict(Counter(r["kind"] for r in rows)), "| mapped", {k: real[k] for k in ("lamp", "bin", "bench")})


if __name__ == "__main__":
    main()
