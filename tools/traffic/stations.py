# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely>=2", "numpy>=2"]
# ///
"""Platforms of the railway stations for src/world/stations/: the mapped outlines, cut clear of every track, with the height
of the rail beside them and the mapped height of the platform above it. What stands on them (boards, clocks, benches,
shelters, timetable cases, lamps) is laid out here by rule: the map has only a part of it.

  uv run tools/traffic/stations.py <folder of tools/bake/transit.py> <joined world> <rails/lines.json> <out: rails/stations.json>

A station is a stop of an S-Bahn line in lines.json. Heights come from that line, so run this again after rails.py.
SKIP: stations whose surroundings are not ready for raised platforms.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

transit, world, lines_file, out = sys.argv[1:]
SKIP = {"Düsseldorf Hauptbahnhof"}  # a bridge deck of the world files lies over its tracks
CLEAR = 1.72  # metres from the middle of a track to the edge of a platform
HEIGHT = 0.76  # where the map says nothing
NEAR = 170.0  # metres from the stop to a platform of the station


def pts(v):
    return [(v[i], v[i + 1]) for i in range(0, len(v), 2)]


lines = [l for l in json.load(open(lines_file))["lines"] if l["kind"] == "sbahn"]
rails = []
for l in lines:
    v = l["line"]
    p = [tuple(v[i : i + 3]) for i in range(0, len(v), 3)]
    rails.append((LineString([(q[0], q[2]) for q in p]), p, l))


def rail_height(x, z):
    """Of the nearest S-Bahn track."""
    line, p, _ = min(rails, key=lambda r: r[0].distance(Point(x, z)))
    s = line.project(Point(x, z))
    n = 0.0
    for a, b in zip(p, p[1:]):
        d = math.hypot(b[0] - a[0], b[2] - a[2])
        if n + d >= s and d:
            return a[1] + (b[1] - a[1]) * (s - n) / d
        n += d
    return p[-1][1]


GROUND = {}


def ground(x, z):
    k = math.floor(x / 500), math.floor(z / 500)
    if k not in GROUND:
        f = Path(world) / "tiles" / f"{k[0]}_{k[1]}" / "height.bin"
        GROUND[k] = np.fromfile(f, "<f4").reshape(251, 251) if f.exists() else None
    h = GROUND[k]
    return None if h is None else float(h[round((z - k[1] * 500) / 2), round((x - k[0] * 500) / 2)])


class Axis:
    """Along a platform: t metres from its first end, u metres to the right of its middle line."""

    def __init__(self, q):
        c = list(q.minimum_rotated_rectangle.exterior.coords)
        a, b = sorted(((c[0], c[1]), (c[1], c[2])), key=lambda e: -math.dist(*e))[0]
        n = math.dist(a, b)
        self.dx, self.dz = (b[0] - a[0]) / n, (b[1] - a[1]) / n
        m = q.centroid
        t = [self.dx * (x - m.x) + self.dz * (z - m.y) for x, z in q.exterior.coords]
        self.x, self.z, self.n = m.x + self.dx * min(t), m.y + self.dz * min(t), max(t) - min(t)

    def at(self, t, u=0.0):
        return self.x + self.dx * t - self.dz * u, self.z + self.dz * t + self.dx * u

    def local(self, x, z):
        return (x - self.x) * self.dx + (z - self.z) * self.dz, -(x - self.x) * self.dz + (z - self.z) * self.dx

    def band(self, t0, t1):
        return Polygon([self.at(t0, -60), self.at(t1, -60), self.at(t1, 60), self.at(t0, 60)])


STEP = 8.0  # metres between the places where the height of a platform is given


def lay_out(q, h, name, flags, tracks, roofs, houses):
    """Everything about one platform in the frame of its axis."""
    ax = Axis(q)
    knots = [ax.n * i / math.ceil(ax.n / STEP) for i in range(math.ceil(ax.n / STEP) + 1)]
    y = [round(rail_height(*ax.at(t)) + h, 2) for t in knots]
    # the ground model has the real platform in it: where it lies a little higher, it is right
    for i, t in enumerate(knots):
        g = [v for d in range(-8, 9, 2) for u in range(-12, 13, 2) if 0 <= t + d <= ax.n and q.contains(Point(ax.at(t + d, u))) and (v := ground(*ax.at(t + d, u))) is not None]
        if g and y[i] - 0.03 < max(g) < y[i] + 0.25:
            y[i] = round(max(g) + 0.03, 2)
    local = lambda c: [round(v, 2) for p in list(c.coords)[:-1] for v in ax.local(*p)]
    pieces = []
    for a, b in zip(knots, knots[1:]):
        g = q.intersection(ax.band(a, b))
        pieces += [[local(p.exterior), *(local(i) for i in p.interiors)] for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 0.02]

    def free(t):
        """The widest open stretch across the platform at t: from, to."""
        g = LineString([ax.at(t, -40), ax.at(t, 40)]).intersection(q)
        got = [sorted(ax.local(*c)[1] for c in p.coords) for p in getattr(g, "geoms", [g]) if p.length > 0]
        return max(got, key=lambda p: p[1] - p[0], default=None)

    # lines beside the tracks: only where the edge runs along one
    edges = []
    for side in (-1, 1):
        run = []
        for t in [*(i * 2.0 for i in range(1, int(ax.n / 2))), ax.n]:
            hit = LineString([ax.at(t, -40), ax.at(t, 40)]).intersection(q)
            us = [ax.local(*c)[1] for p in getattr(hit, "geoms", [hit]) if p.length > 0 for c in p.coords]
            u = (max(us) if side > 0 else min(us)) if us and t < ax.n - 1 else None
            on = u is not None and min((k.distance(Point(ax.at(t, u))) for k in tracks), default=9) < CLEAR + 0.9
            if on and (not run or abs(run[-1][1] - u) < 0.6):
                run.append((round(t, 2), round(u, 2)))
                continue
            if len(run) > 5:
                edges.append({"side": side, "line": [v for p in run for v in p]})
            run = [(round(t, 2), round(u, 2))] if on else []

    items, taken = [], []

    stairs = [Polygon(i) for i in q.interiors]

    def put(kind, t, u, turn=0, room=1.2):
        """turn: 0 = looks along the axis, 90 = to the right of it."""
        x, z = ax.at(t, u)
        # who comes up the stairs needs room
        if kind in ("bench", "shelter", "case", "bin") and any(h.distance(Point(x, z)) < 3.0 for h in stairs):
            return False
        if not q.buffer(-0.9).contains(Point(x, z)) or any(b.distance(Point(x, z)) < room for b in houses) or any(math.hypot(t - a, u - b) < room + r for a, b, r in taken):
            return False
        items.append([kind, round(t, 2), round(u, 2), turn])
        taken.append((t, u, room))
        return True

    def row(kind, first, every, turn=0, room=1.2, most=99, off=0.0):
        t, n = first, 0
        while t < ax.n - 4 and n < most:
            for d in (0, 3, -3, 6, -6):
                w = free(t + d)
                if w and w[1] - w[0] > 2.6 and put(kind, t + d, (w[0] + w[1]) / 2 + off, turn, room):
                    n += 1
                    break
            t += every

    m = ax.n / 2
    if ax.n > 70:
        row("board", m % 45 or 45, 45, 90, 2.0)
        row("clock", m - 12, 1e9, 0, 0.8)
        row("case", m + 9, 1e9, 0, 1.4)
        if flags.get("shelter") == "yes":
            row("shelter", m - 34, 1e9, 90, 3.2)
        row("bench", 14, 26, 90, 1.5)
        row("bin", 21, 52, 0, 0.6)
    row("lamp", 9, 22, 90, 0.7)
    for i in items:
        if i[0] == "lamp" and any(r.contains(Point(ax.at(i[1], i[2]))) for r in roofs):
            i[0] = "low"  # it hangs under the roof
    # a way down at both ends, clear of the tracks
    ramps = []
    for t, out in ((0.6, -1), (ax.n - 0.6, 1)):
        w = free(t)
        if not w:
            continue
        for wide in (2.4, 1.6, 1.2):
            u = (w[0] + w[1]) / 2
            if w[1] - w[0] < wide:
                continue
            top = float(np.interp(t, knots, y))
            # as long as the ground at its foot asks for, no steeper than one in seven
            for long in np.arange(2, 17, 0.5):
                foot_y = ground(*ax.at(t + out * long, u))
                if foot_y is not None and abs(top - foot_y) * 7 <= long:
                    break
            else:
                break  # the bank falls away there: no way down
            foot = Polygon([ax.at(t, u - wide / 2), ax.at(t, u + wide / 2), ax.at(t + out * (long + 0.6), u + wide / 2), ax.at(t + out * (long + 0.6), u - wide / 2)])
            if all(k.distance(foot) > 1.5 for k in tracks) and not any(b.intersects(foot.buffer(1)) for b in houses):
                ramps.append([round(t, 2), round(u, 2), out, wide, float(long), round(foot_y, 2)])
                break
    over = [ground(x, z) - np.interp(ax.local(x, z)[0], knots, y) for t in range(1, int(ax.n), 2) for u in range(-12, 13, 2) for x, z in [ax.at(t, u)] if q.contains(Point(x, z)) and ground(x, z) is not None]
    return {"x": round(ax.x, 2), "z": round(ax.z, 2), "dx": round(ax.dx, 5), "dz": round(ax.dz, 5), "step": round(knots[1], 4), "y": y, "pieces": pieces,
            "ring": local(q.exterior), "holes": [local(i) for i in q.interiors], "edges": edges, "items": items, "ramps": ramps}, max(over, default=-9)


areas, facts, roofs, houses = {}, {}, [], []
for t in json.load(open(f"{world}/manifest.json"))["tiles"]:
    f = Path(f"{world}/tiles/{t['id']}/data.json")
    tile = json.load(open(f)) if f.exists() else {}
    roofs += [Polygon(pts(b["ring"])) for b in tile.get("buildings", []) if b.get("fn") == "51009_1610"]  # a roof on columns
    houses += [Polygon(pts(b["ring"])).buffer(0) for b in tile.get("buildings", []) if b.get("fn") != "51009_1610"]
    for a in tile.get("areas", []):
        if a["kind"] == "platform":
            areas.setdefault(a["id"], []).append(Polygon(pts(a["rings"][0]), [pts(h) for h in a["rings"][1:]]).buffer(0))
            facts.setdefault(a["id"], {}).update({k: a[k] for k in ("height", "surface", "name") if k in a})
for st in json.load(open(f"{transit}/stops.json"))["stops"]:
    for q in st["platforms"]:
        facts.setdefault(q["id"], {}).update({k: q[k] for k in ("ref", "height", "shelter", "bench", "tactile_paving") if k in q} | {"station": st["name"]})
        if q["id"] not in areas and len(q.get("outline") or []) >= 8:
            areas[q["id"]] = [Polygon(pts(q["outline"])).buffer(0)]
# pieces of the same platform meet at the edge of a tile
shapes = {k: unary_union([p.buffer(0.02) for p in v]).buffer(-0.02) for k, v in areas.items()}

tracks = [LineString(pts(t["line"])) for t in json.load(open(f"{transit}/tracks.json"))["tracks"] if len(t["line"]) >= 4]
tree = STRtree(tracks)

stations = []
for name in dict.fromkeys(s["name"] for _, _, l in rails for s in l["stops"]):
    if name in SKIP:
        print("left out:", name)
        continue
    stops = [line.interpolate(s["s"]) for line, _, l in rails for s in l["stops"] if s["name"] == name]
    mid = Point(sum(p.x for p in stops) / len(stops), sum(p.y for p in stops) / len(stops))
    platforms = []
    for k, g in shapes.items():
        f = facts.get(k, {})
        # beside a railway track that is not a tram's: the S-Bahn runs along it, or the map gives it to this station
        beside = min(line.distance(g) for line, _, _ in rails) < 3
        if g.distance(mid) > NEAR or f.get("station", name) != name or not (beside or "station" in f) or g.area < 60:
            continue
        near = [tracks[i] for i in tree.query(g.buffer(3))] + [line for line, _, _ in rails]
        g = g.difference(unary_union([t.intersection(g.buffer(20).envelope).buffer(CLEAR, cap_style="flat") for t in near])).buffer(-0.3).buffer(0.3, join_style="mitre").simplify(0.05)
        for q in getattr(g, "geoms", [g]):
            if q.area < 60:
                continue
            h = float(str(f.get("height", HEIGHT)).split()[0])
            laid, over = lay_out(q, h, name, f, near, [r for r in roofs if r.distance(q) < 1], [b for b in houses if b.distance(q) < 20])
            platforms.append({"id": k, "tracks": str(f.get("ref", "")), "height": h} | ({"tactile": True} if f.get("tactile_paving") == "yes" else {}) | laid)
            kinds = {i[0]: sum(j[0] == i[0] for j in laid["items"]) for i in laid["items"]}
            print(f"  {name}: {k} tracks {platforms[-1]['tracks'] or '?'}, {laid['step'] * (len(laid['y']) - 1):.0f} m, {h} m over the rail, ground at most {over:+.2f} m over it, holes {len(laid['holes'])}, edges {len(laid['edges'])}, ramps {len(laid['ramps'])}, {kinds}")
    stations.append({"name": name, "x": round(mid.x, 1), "z": round(mid.y, 1), "platforms": platforms})
json.dump({"credit": "© OpenStreetMap contributors, ODbL 1.0; heights: Geobasis NRW, dl-de/zero-2-0", "stations": stations}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
