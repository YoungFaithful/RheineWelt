# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely>=2", "numpy>=2", "osmium", "pyproj"]
# ///
"""What stands and grows beside the S-Bahn tracks, for src/world/trackside/: signals and kilometre boards where the map
has them, the concrete trough for the cables, bushes, brambles and young birches on the banks.

  uv run tools/traffic/trackside.py <OpenStreetMap extract .pbf> <joined world> <rails folder of the region>

Reads lines.json, stations.json and ways-in.json of that folder and writes trackside.json there. Nothing stands nearer to
the middle of any track than a train needs, on a platform, in a way into a station, on a street or in a house. The same
input gives the same places.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import osmium
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

pbf, world, folder = sys.argv[1:]
rails_dir = Path(folder)
REACH = 14.0  # metres from the middle of an S-Bahn track that are looked at
PROFILE = 2.25  # metres from the middle of any track that stay free
to_metres = Transformer.from_crs(4326, 25832, always_xy=True)


def frame(lon, lat):
    e, n = to_metres.transform(lon, lat)
    return e - 351000, 5669000 - n


def pts(v):
    return [(v[i], v[i + 1]) for i in range(0, len(v) - 1, 2)]


def noise(*v):
    s = math.sin(sum(a * b for a, b in zip(v, (12.9898, 78.233, 37.719)))) * 43758.5453
    return s - math.floor(s)


lines = [[(l["line"][i], l["line"][i + 2]) for i in range(0, len(l["line"]), 3)] for l in json.load(open(rails_dir / "lines.json"))["lines"] if l["kind"] == "sbahn"]
own = [LineString(l) for l in lines]
corridor = unary_union([l.buffer(REACH + 8) for l in own])
tiles = {(math.floor(x / 500) + i, math.floor(z / 500) + j) for l in lines for x, z in l for i in (0, 1, -1) for j in (0, 1, -1)}

tracks, busy, built, covered = [], [], [], []
for i, j in sorted(tiles):
    f = Path(world) / "tiles" / f"{i}_{j}" / "data.json"
    if not f.exists():
        continue
    d = json.load(open(f))
    for r in d.get("rails", []):
        if len(r["line"]) >= 4:
            q = LineString(pts(r["line"]))
            if r["class"] != "tram":
                tracks.append(q)
            else:
                busy.append(q.buffer(2.5))
            if r.get("bridge") or r.get("tunnel"):
                covered.append(q.buffer(7))
    for r in d.get("roads", []):
        if len(r["line"]) >= 4:
            q = LineString(pts(r["line"]))
            busy.append(q.buffer(r.get("width", 3) / 2 + 1.0))
            if r.get("bridge") or r.get("tunnel"):
                covered.append(q.buffer(r.get("width", 3) / 2 + 2))
    built += [Polygon(pts(b["ring"])).buffer(0.8) for b in d.get("buildings", []) if len(b["ring"]) >= 6]
    busy += [Polygon(pts(a["rings"][0])).buffer(0.5) for a in d.get("areas", []) if a["kind"] in ("parking", "platform", "pitch", "playground") and len(a["rings"][0]) >= 6]
for s in json.load(open(rails_dir / "stations.json"))["stations"]:
    for p in s["platforms"]:
        v = [(p["x"] + p["dx"] * t - p["dz"] * u, p["z"] + p["dz"] * t + p["dx"] * u) for t, u in pts(p["ring"])]
        busy.append(Polygon(v).buffer(1.2))
for w in json.load(open(rails_dir / "ways-in.json"))["ways"]:
    busy += [Polygon(pts(p["ring"])).buffer(1.5) for p in w["parts"]]
    for r in w["routes"]:
        busy.append(LineString(pts(r["line"])).buffer(2.0))

track_tree, busy_tree, built_tree, covered_tree = STRtree(tracks), STRtree(busy), STRtree(built), STRtree(covered)


def nearest_track(p):
    return tracks[track_tree.nearest(p)].distance(p) if tracks else 99


def hits(tree, shapes, p):
    return any(shapes[i].contains(p) for i in tree.query(p))


def free(x, z, profile=PROFILE, bridges=False):
    p = Point(x, z)
    return nearest_track(p) >= profile and not hits(busy_tree, busy, p) and not hits(built_tree, built, p) and (bridges or not hits(covered_tree, covered, p))


# ── signals and kilometre boards, where the map has them ─────────────────────────────
class Ways(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.at = {}

    def way(self, w):
        if w.tags.get("railway") not in ("rail", "light_rail"):
            return
        q = [(n.ref, *frame(n.lon, n.lat)) for n in w.nodes if n.location.valid()]
        for k, (ref, x, z) in enumerate(q):
            a, b = q[max(0, k - 1)], q[min(len(q) - 1, k + 1)]
            n = math.hypot(b[1] - a[1], b[2] - a[2])
            if n:
                self.at.setdefault(ref, ((b[1] - a[1]) / n, (b[2] - a[2]) / n))


on_way = Ways()
on_way.apply_file(pbf, locations=True)
signals, boards = [], []
for o in osmium.FileProcessor(pbf).with_filter(osmium.filter.EntityFilter(osmium.osm.NODE)).with_filter(osmium.filter.KeyFilter("railway")):
    t = dict(o.tags)
    if t["railway"] not in ("signal", "milestone"):
        continue
    x, z = frame(o.lon, o.lat)
    if not corridor.contains(Point(x, z)):
        continue
    dx, dz = on_way.at.get(o.id, (None, None))
    if dx is None:  # beside the track in the map: along the nearest one
        q = tracks[track_tree.nearest(Point(x, z))]
        s = q.project(Point(x, z))
        a, b = q.interpolate(max(0, s - 1)), q.interpolate(s + 1)
        n = math.hypot(b.x - a.x, b.y - a.y) or 1
        dx, dz = (b.x - a.x) / n, (b.y - a.y) / n
    if t["railway"] == "milestone":
        km = t.get("railway:position", "").split(";")[0].replace(",", ".")
        try:
            km = f"{float(km):.1f}"
        except ValueError:
            continue
        spot = next(((x - dz * u, z + dx * u) for u in (3.1, -3.1, 3.6, -3.6, 2.5, -2.5) if free(x - dz * u, z + dx * u, 2.4)), None)
        if spot and all(math.dist(spot, b[:2]) > 30 for b in boards):
            boards.append([round(spot[0], 1), round(spot[1], 1), round(dx, 3), round(dz, 3), km])
        continue
    if t.get("railway:signal:main") or t.get("railway:signal:combined"):
        kind = "main"
    elif t.get("railway:signal:distant"):
        kind = "distant"
    elif t.get("railway:signal:speed_limit:speed", "").isdigit():
        kind = "speed"
    else:
        continue
    way = -1 if t.get("railway:signal:direction") == "backward" else 1
    dx, dz = dx * way, dz * way
    right = -1 if t.get("railway:signal:position") == "left" else 1
    # it stands beside its track; between two tracks there may be no room
    spot = next(((x - dz * u, z + dx * u) for u in (2.6 * right, 2.3 * right, -2.6 * right, 3.2 * right) if free(x - dz * u, z + dx * u, 2.2)), None)
    if spot and all(math.dist(spot, s[:2]) > 3 for s in signals):
        signals.append([round(spot[0], 1), round(spot[1], 1), round(dx, 3), round(dz, 3), kind, int(t["railway:signal:speed_limit:speed"]) // 10 if kind == "speed" else 0])

# ── the trough for the cables: on the outer side of the outer S-Bahn track ───────────
troughs = []
for q in own:
    run = []

    def end():
        if len(run) > 4:
            g = LineString(run).simplify(0.06)
            troughs.append([round(v, 2) for c in g.coords for v in c])
        run.clear()

    for i in range(int(q.length / 3)):
        a, b = q.interpolate(i * 3), q.interpolate(i * 3 + 1)
        dx, dz = b.x - a.x, b.y - a.y
        n = math.hypot(dx, dz) or 1
        x, z = a.x - dz / n * 2.75, a.y + dx / n * 2.75
        if free(x, z, 2.3) and not any(LineString(pts(o)).distance(Point(x, z)) < 4 for o in troughs):
            if run and math.dist(run[-1], (x, z)) > 6:
                end()
            run.append((x, z))
        else:
            end()
    end()

# ── bushes, brambles, young birches ──────────────────────────────────────────────────
trough_tree = STRtree([LineString(pts(o)).buffer(0.7) for o in troughs])
trough_shapes = list(trough_tree.geometries)
signs = STRtree([Point(s[0], s[1]).buffer(2.2) for s in signals + boards])
sign_shapes = list(signs.geometries)
shrubs, trees, taken = [], [], {}


def room(x, z, r):
    k = (int(x // 6), int(z // 6))
    if any(math.dist((x, z), o[:2]) < r + o[2] for i in (-1, 0, 1) for j in (-1, 0, 1) for o in taken.get((k[0] + i, k[1] + j), [])):
        return False
    taken.setdefault(k, []).append((x, z, r))
    return True


for q in own:
    for i in range(int(q.length / 2.2)):
        s = i * 2.2
        a, b = q.interpolate(s), q.interpolate(s + 1)
        n = math.hypot(b.x - a.x, b.y - a.y) or 1
        dx, dz = (b.x - a.x) / n, (b.y - a.y) / n
        for side in (-1, 1):
            # thickets some thirty metres long, with bare stretches between them
            thick = 0.5 + 0.5 * math.sin(s / 17 + side * 2 + 3 * math.sin(s / 71))
            for row in range(3):
                h = noise(a.x * 0.37, a.y * 0.41, side * 3 + row)
                if h > 0.1 + 0.5 * thick:
                    continue
                off = side * (3.9 + row * 2.6 + 2.2 * noise(a.y, a.x, row))
                x, z = a.x - dz * off + dx * h, a.y + dx * off + dz * h
                tall = noise(z, x, 5)
                birch = tall > 0.9 and row
                # what is higher keeps farther from the trains
                if not free(x, z, 4.6 if birch else 3.5) or hits(trough_tree, trough_shapes, Point(x, z)) or hits(signs, sign_shapes, Point(x, z)) or not room(x, z, 1.1 if birch else 0.55):
                    continue
                if birch:
                    trees.append([round(x, 1), round(z, 1), round(2.4 + 3.4 * noise(x, z, 9), 1)])
                else:
                    shrubs.append([round(x, 1), round(z, 1), round(0.45 + 1.25 * tall * tall, 1)])

flat = lambda rows: [v for r in rows for v in r]
json.dump({"credit": "© OpenStreetMap contributors, ODbL 1.0: signals, kilometre boards; the rest is laid out by rule", "signals": signals, "boards": boards, "troughs": troughs, "shrubs": flat(shrubs), "trees": flat(trees)}, open(rails_dir / "trackside.json", "w"), ensure_ascii=False, separators=(",", ":"))
kinds = {k: sum(s[4] == k for s in signals) for k in ("main", "distant", "speed")}
print(f"signals {kinds}, boards {len(boards)}, troughs {len(troughs)} pieces, {sum(LineString(pts(o)).length for o in troughs) / 1000:.1f} km, shrubs {len(shrubs)}, birches {len(trees)}, {(rails_dir / 'trackside.json').stat().st_size // 1024} KB")
