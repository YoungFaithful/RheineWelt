# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2"]
# ///
"""Ways into the railway stations for src/world/stations/ways.ts: underpasses, stairs up to the platforms, lifts.

  uv run tools/traffic/ways_in.py <joined world> <rails/stations.json> <out: rails/ways-in.json>

Where they lie is mapped (OpenStreetMap, the way numbers stand beside each entry below); the map has no heights. Those
come from the ground of the world and the platforms of stations.json, with 2.3 m of room under the tracks, so the number
of steps follows from the heights and not from the map. Run it again after stations.py.

A way consists of convex parts. A part has a floor and a top at every corner; the top is a ceiling (`roof`) or the rim of
an open cut. Walls stand wherever no other part goes on: the game works that out, for the picture and for what is solid.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

world, stations_file, out = sys.argv[1:]
STATIONS = {s["name"]: s for s in json.load(open(stations_file))["stations"]}
RISE = 0.165  # metres per step
LINTEL = 0.12  # a ceiling under a platform lies so far below its top

GROUND = {}


def ground(x, z):
    """As the game has it: the grid cell is split from its north-east to its south-west corner."""
    k = math.floor(x / 500), math.floor(z / 500)
    if k not in GROUND:
        GROUND[k] = np.fromfile(Path(world) / "tiles" / f"{k[0]}_{k[1]}" / "height.bin", "<f4").reshape(251, 251)
    h = GROUND[k]
    gx, gz = (x - k[0] * 500) / 2, (z - k[1] * 500) / 2
    i, j = min(249, int(gx)), min(249, int(gz))
    fx, fz = gx - i, gz - j
    a, b, c, d = (float(h[j + q, i + p]) for q, p in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return a + fx * (b - a) + fz * (c - a) if fx + fz <= 1 else d + (1 - fx) * (c - d) + (1 - fz) * (b - d)


def platform_top(p, x, z):
    t = (x - p["x"]) * p["dx"] + (z - p["z"]) * p["dz"]
    k = min(len(p["y"]) - 1.001, max(0, t / p["step"]))
    i = int(k)
    return p["y"][i] + (p["y"][i + 1] - p["y"][i]) * (k - i)


def highest(ring):
    n = len(ring)
    return max(ground(*lerp(ring[i], ring[(i + 1) % n], f / 8)) for i in range(n) for f in range(8))


# sides of a strip from a to b: its end at b, and its beginning at a
END, START = 1, 3


def lerp(a, b, f):
    return tuple(p + (q - p) * f for p, q in zip(a, b))


def openings(p):
    """Where the room below reaches up to the ground: the whole part under the sky, else those slices of it."""
    ring = p["ring"]
    if p["u"] and not p["cut"]:
        return []
    if not p["roof"] or len(ring) != 4:
        return [ring] if not p["roof"] or min(ground(*q) for q in ring) < max(p["t"]) + 0.1 else []
    a, b, c, d = ring
    n = max(1, round(math.dist(a, b)))
    low = []
    for i in range(n):
        spots = [lerp(lerp(a, b, u), lerp(d, c, u), v) for u in (i / n, (i + 0.5) / n, (i + 1) / n) for v in (0, 0.25, 0.5, 0.75, 1)]
        low.append(min(ground(*q) for q in spots) < max(p["t"]) + 0.1)
    out, i = [], 0
    while i < n:
        j = i
        while j < n and low[j]:
            j += 1
        if j > i:
            out.append([lerp(a, b, i / n), lerp(a, b, j / n), lerp(d, c, j / n), lerp(d, c, i / n)])
        i = max(j, i + 1)
    return out


def fronts(p, slices):
    """The room looks out of the bank there, and the ground round the opening may be higher than its roof: a wall from
    the roof up to the ground closes that. [ax, az, bx, bz, foot, top at a, top at b]"""
    if not p["roof"]:
        return []
    out, foot = [], max(p["t"])
    for ring in slices:
        mx, mz = (sum(q[i] for q in ring) / len(ring) for i in (0, 1))
        for a, b in zip(ring, ring[1:] + ring[:1]):
            n = max(1, round(math.dist(a, b)))
            for i in range(n):
                q, r = lerp(a, b, i / n), lerp(a, b, (i + 1) / n)
                m = lerp(q, r, 0.5)
                far = math.dist(m, (mx, mz))
                beyond = (m[0] + (m[0] - mx) / far * 0.05, m[1] + (m[1] - mz) / far * 0.05)
                if any(o is not ring and holds(o, *beyond) for o in slices):
                    continue
                y = [ground(*q), ground(*r)]
                if max(y) > foot + 0.02:
                    out.append([*q, *r, foot, max(foot, y[0]) + 0.03, max(foot, y[1]) + 0.03])
    return out


def sills(p):
    """Where one walks in, the floor is level and the ground is not: what closes the gap between them. Same form."""
    out = []
    for i in p["gate"] if not p["u"] else []:
        k = (i + 1) % len(p["ring"])
        a, b, n = p["ring"][i], p["ring"][k], 6
        for j in range(n):
            q, r = lerp(a, b, j / n), lerp(a, b, (j + 1) / n)
            y = p["f"][i] + (p["f"][k] - p["f"][i]) * (j + 0.5) / n
            g = [ground(*q), ground(*r)]
            if max(abs(v - y) for v in g) < 0.4:
                out.append([*q, *r, min(y, *g) - 0.03, max(y, g[0]), max(y, g[1])])
    return out


def holds(ring, x, z):
    side = [(b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) for a, b in zip(ring, ring[1:] + ring[:1])]
    return min(side) >= 0 or max(side) <= 0


def wider(ring, by=0.015):
    """A finger's breadth more on every side: between two openings that meet no sliver of ground stays."""
    x, z = (sum(q[i] for q in ring) / len(ring) for i in (0, 1))
    return [(a + math.copysign(by, a - x), b + math.copysign(by, b - z)) for a, b in ring]


class Way:
    def __init__(self, station, name):
        self.station, self.name = station, name
        self.parts, self.stairs, self.lifts, self.open, self.routes = [], [], [], [], []
        self.clear, self.gone, self.covers, self.doors = [], [], [], []

    def part(self, ring, floor, top, roof=False, rail=0.0, gate=(), under=None, cut=False):
        """floor, top: one height, or one for every corner; top "ground" = the highest ground there, for all corners.
        gate: sides (corner i to i + 1) without a wall. under: underside of a way above the ground; it opens no ground,
        unless `cut`."""
        n = len(ring)
        f = [floor] * n if isinstance(floor, (int, float)) else list(floor)
        t = [highest(ring) + 0.05] * n if top == "ground" else [top] * n if isinstance(top, (int, float)) else list(top)
        t = [max(a, b) for a, b in zip(f, t)]
        self.parts.append({"ring": ring, "f": f, "t": t, "roof": roof, "rail": rail, "gate": list(gate), "cut": cut,
                           "u": None if under is None else [under] * n if isinstance(under, (int, float)) else list(under)})

    def strip(self, a, b, wide, fa, fb, ta, tb, **more):
        """From a to b; heights at both ends."""
        n = math.dist(a, b)
        nx, nz = -(b[1] - a[1]) / n * wide / 2, (b[0] - a[0]) / n * wide / 2
        ring = [(a[0] + nx, a[1] + nz), (b[0] + nx, b[1] + nz), (b[0] - nx, b[1] - nz), (a[0] - nx, a[1] - nz)]
        u = more.pop("under", None)
        if isinstance(u, tuple):
            u = [u[0], u[1], u[1], u[0]]
        self.part(ring, [fa, fb, fb, fa], ta if ta == "ground" else [ta, tb, tb, ta], under=u, **more)

    def flight(self, a, b, wide, ya, yb):
        """Steps, drawn and counted: from a to b, ya to yb."""
        n = max(1, round(abs(yb - ya) / RISE))
        self.stairs.append([*a, *b, wide, ya, yb, n])

    def joint(self, a, b, wide, floor, top, back=0.5):
        """The first bit of a way lies inside the room it leaves, so that no gap stays between them."""
        n = math.dist(a, b)
        self.strip(lerp(a, b, -back / n), a, wide, floor, floor, top, top, roof=True)

    def up_and_over(self, a, b, wide, ya, yb, hollow=2.3):
        """An open stair that stands on the platform: closed below up to `hollow` metres, so that nobody gets stuck there."""
        n = math.dist(a, b)
        k = min(0.9, hollow / (yb - ya))
        m, y = lerp(a, b, k), ya + (yb - ya) * k
        self.strip(a, m, wide, ya, y, ya, y, rail=1.0, gate=(START,), under=(ya - 0.05, ya - 0.05))
        self.strip(m, b, wide, y, yb, y, yb, rail=1.0, under=(y - 0.3, yb - 0.3))
        self.flight(a, b, wide, ya, yb)

    def deck(self, a, b, wide, ya, yb, gate=()):
        self.strip(a, b, wide, ya, yb, ya, yb, rail=1.0, gate=gate, under=(ya - 0.3, yb - 0.3))

    def cover(self, a, b, wide, y):
        """A flat roof on four posts."""
        n = math.dist(a, b)
        nx, nz = -(b[1] - a[1]) / n * wide / 2, (b[0] - a[0]) / n * wide / 2
        ring = [(a[0] + nx, a[1] + nz), (b[0] + nx, b[1] + nz), (b[0] - nx, b[1] - nz), (a[0] - nx, a[1] - nz)]
        self.covers.append({"ring": [round(v, 2) for q in ring for v in q], "y": round(y, 2), "foot": [round(ground(*q) - 0.1, 2) for q in ring]})

    def door(self, a, b, wide, y0, y1):
        """From a to b a way leads through the wall of a house of the world: open from y0 to y1, for picture and solids."""
        n = math.dist(a, b)
        u = ((b[0] - a[0]) / n, (b[1] - a[1]) / n)
        self.doors.append([round(v, 3) for v in (*lerp(a, b, 0.5), *u, n / 2, wide / 2, y0, y1)])

    def to_platform(self, p, a, b, wide, floor, ceiling, covered=0.0, notch=False):
        """A stair from the tunnel up through a platform; `covered` metres of it lie under the paving.
        notch: the paving ends beside the stair instead of having a hole, so the stair brings its own parapet."""
        # the hole in the paving says where the stair comes into the open, where it ends and how wide it is
        n = math.dist(a, b)
        ex, ez = (b[0] - a[0]) / n, (b[1] - a[1]) / n
        holes = [[(p["x"] + p["dx"] * h[i] - p["dz"] * h[i + 1], p["z"] + p["dz"] * h[i] + p["dx"] * h[i + 1]) for i in range(0, len(h), 2)] for h in p["holes"]]
        for h in holes:
            along = [(x - a[0]) * ex + (z - a[1]) * ez for x, z in h]
            across = [(z - a[1]) * ex - (x - a[0]) * ez for x, z in h]
            if min(along) < n - 0.5 < max(along) + 0.5 and min(across) < 0 < max(across):
                m = (min(across) + max(across)) / 2
                a = (a[0] - ez * m, a[1] + ex * m)
                b = (a[0] + ex * max(along), a[1] + ez * max(along))
                wide, covered, n = max(across) - min(across), max(0.0, min(along)), max(along)
        top = platform_top(p, *b)
        self.joint(a, b, wide, floor, ceiling)
        m = lerp(a, b, covered / n)
        y = floor + (top - floor) * covered / n
        if covered > 0.1:
            self.strip(a, m, wide, floor, y, platform_top(p, *a) - LINTEL, platform_top(p, *m) - LINTEL, roof=True)
        self.strip(m, b, wide, y, top, platform_top(p, *m), top, rail=1.0 if notch else 0.0, gate=(END,))
        self.flight(a, b, wide, floor, top)

    def lift(self, x, z, dx, dz, size, y0, y1, low):
        """Housing of a lift: its door looks along dx, dz; from the platform y0 up to y1; `low` is the floor of the tunnel."""
        n = math.hypot(dx, dz)
        self.lifts.append([x, z, dx / n, dz / n, size, y0, y1, low])

    def route(self, start, to, *line):
        """How one walks in, from the street to a platform; the tests go this way."""
        self.routes.append({"from": start, "to": to, "line": [round(v, 2) for q in line for v in q]})

    def data(self):
        cx, cz = (sum(q[i] for p in self.parts for q in p["ring"]) / sum(len(p["ring"]) for p in self.parts) for i in (0, 1))
        walls, low = [], []
        for p in self.parts:
            slices = openings(p)
            self.open += slices
            walls += fronts(p, slices)
            low += sills(p)
        # where another part of the way opens the ground as well, there is nothing to close
        walls = [w for w in walls if sum(holds(o, (w[0] + w[2]) / 2, (w[1] + w[3]) / 2) for o in self.open) < 2]
        r = lambda v: round(v, 3)
        return {
            "station": self.station, "name": self.name, "x": r(cx), "z": r(cz),
            "parts": [{"ring": [r(v) for q in p["ring"] for v in q], "f": [r(v) for v in p["f"]], "t": [r(v) for v in p["t"]],
                       **({"roof": True} if p["roof"] else {}), **({"rail": p["rail"]} if p["rail"] else {}), **({"gate": p["gate"]} if p["gate"] else {}), **({"u": [r(v) for v in p["u"]]} if p["u"] else {})} for p in self.parts],
            "stairs": [[r(v) for v in s] for s in self.stairs],
            "lifts": [[r(v) for v in s] for s in self.lifts],
            "fronts": [[r(v) for v in w] for w in walls], "sills": [[r(v) for v in w] for w in low],
            "clear": [[r(v) for q in o for v in q] for o in self.clear],
            "doors": self.doors, "gone": self.gone, "covers": self.covers, "routes": self.routes,
            "open": [[r(v) for q in wider(o) for v in q] for o in self.open],
        }


def platform(station, tracks):
    return next(p for p in STATIONS[station]["platforms"] if p["tracks"] == tracks)


def rings_near(station, *spots, fn=None):
    """Outlines of the world's buildings in which these places lie."""
    out = []
    for x, z in spots:
        k = math.floor(x / 500), math.floor(z / 500)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                f = Path(world) / "tiles" / f"{k[0] + i}_{k[1] + j}" / "data.json"
                for b in json.load(open(f)).get("buildings", []) if f.exists() else []:
                    v = b["ring"]
                    q = [(v[n], v[n + 1]) for n in range(0, len(v), 2)]
                    odd = False
                    for (ax, az), (bx, bz) in zip(q, q[1:] + q[:1]):
                        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
                            odd = not odd
                    if odd and b["fn"] == fn and v not in out:
                        out.append(v)
    assert out, (station, spots)
    return out


def benrath():
    w = Way("Düsseldorf-Benrath", "underpass")
    f, c = 42.4, 44.75
    # tunnel 230112119, from the hall to the far side of the tracks
    w.part([(668.0, -1007.1), (694.3, -1022.1), (696.8, -1017.6), (670.0, -1002.3)], f, c, roof=True)
    w.part([(668.0, -1007.1), (670.0, -1002.3), (668.6, -1001.5), (667.3, -1003.7)], f, c, roof=True)
    # night entrance 111453693: down from the forecourt beside the hall
    a, b = (669.3, -1001.9), (671.3, -997.9)
    w.joint(a, b, 1.6, f, c)
    w.strip(a, b, 1.6, f, ground(*b), "ground", None, rail=1.0, gate=(END,))
    # the hall's walls reach down into it
    w.door((670.3, -1005.4), (672.5, -1006.6), 5.6, f - 0.3, c)
    w.door((669.75, -1001.1), (669.1, -1003.2), 1.7, f - 0.3, c)
    # stairs 230112126 (tracks 1 and 2) and 230112124 (3 and 4)
    w.to_platform(platform(w.station, "1;2"), (694.7, -1016.5), (699.4, -1008.4), 2.9, f, c)
    w.to_platform(platform(w.station, "3;4"), (679.8, -1008.0), (684.4, -1000.1), 2.9, f, c)
    # Max-Schmeling-Straße 90187102, 90187103, 90187101: covered as far as the bank reaches, then open
    a, b, d = (695.5, -1019.9), (709.0, -1027.8), (712.6, -1029.9)
    up = ground(*d)
    w.joint(a, b, 4.0, f, c, 1.5)
    w.strip(a, b, 4.0, f, f, c, c, roof=True)
    w.strip(b, d, 4.0, f, up, "ground", None, rail=1.0, gate=(END,))
    w.flight(b, d, 4.0, f, up)
    for tracks, x, z, dx, dz in (("3;4", 676.7, -1013.5, 0.6, 1.0), ("1;2", 691.6, -1022.0, 0.6, 1.0)):
        y = platform_top(platform(w.station, tracks), x, z)
        w.lift(x, z, dx, dz, 2.3, y, y + 2.7, f)
    west = ("Bahnhofsvorplatz, Nachteingang neben der Halle", [(679.3, -979.0), (679.2, -986.0), (677.7, -991.2), (674.6, -994.9), (671.2, -998.1), (669.3, -1001.9), (669.4, -1004.6)])
    east = ("Max-Schmeling-Straße", [(717.0, -1032.4), (712.6, -1029.9), (709.0, -1027.8), (695.5, -1019.9)])
    for name, line in (west, east):
        w.route(name, "1;2", *line, (693.2, -1019.0), (694.7, -1016.5), (699.4, -1008.4), (700.6, -1006.4))
        w.route(name, "3;4", *line, (678.5, -1010.3), (679.8, -1008.0), (684.4, -1000.1), (685.6, -998.0))
    return [w]


def reisholz():
    """No tunnel: both stairs begin at the pavement of the street under the railway bridge and go up inside the bank."""
    f = 38.75
    a = Way("Düsseldorf-Reisholz", "stair to track 4")
    p = platform(a.station, "4")
    # hall 887878533, stair 344499396, lift 3512319950
    foot, top = (-465.2, -3014.7), (-471.05, -3025.7)
    a.strip((-464.0, -3012.4), foot, 2.3, f, f, 45.0, 45.0, roof=True, gate=(START,))
    a.to_platform(p, foot, top, 2.3, f, 45.0, covered=6.0, notch=True)
    y = platform_top(p, *top)
    a.lift(-463.4, -3017.0, 0.55, 0.9, 2.0, f, y + 2.7, f)
    a.route("Straße unter der Bahnbrücke", "4", (-458.0, -3011.0), (-463.3, -3011.2), (-464.0, -3012.4), foot, top, (-472.2, -3027.9))
    b = Way("Düsseldorf-Reisholz", "stair to track 3")
    p = platform(b.station, "3")
    # hall 887878534, stair 344499395, lift 3512319959
    c = 41.6
    b.strip((-450.0, -3019.6), (-456.7, -3031.95), 3.2, f, f, c, c, roof=True, gate=(START,))
    foot, top = (-456.0, -3032.3), (-462.95, -3044.9)
    b.to_platform(p, foot, top, 2.8, f, c, covered=6.9, notch=True)
    b.route("Straße unter der Bahnbrücke", "3", (-446.0, -3014.0), (-450.0, -3019.6), (-455.4, -3030.2), foot, top, (-464.0, -3046.8))
    y = platform_top(p, -452.5, -3028.6)
    b.lift(-452.5, -3028.6, -0.9, 0.5, 2.0, y, y + 2.7, f)
    return [a, b]


def eller_sued():
    w = Way("Düsseldorf-Eller Süd", "underpass")
    f, c = 39.6, 42.2
    # tunnel 23722526, corridor 341764139, stair 543179230, lift 4243101469
    a, b = (-2181.0, -5107.5), (-2212.0, -5075.8)
    w.strip(a, b, 3.0, ground(*a), ground(*b), c, c, roof=True, gate=(START, END))
    m = lambda x, z: ground(*a) + (ground(*b) - ground(*a)) * math.dist(a, (x, z)) / math.dist(a, b)
    y = m(-2198.0, -5090.1)
    w.strip((-2198.0, -5090.1), (-2191.9, -5084.2), 2.7, y, y, c, c, roof=True)
    p = platform(w.station, "3;4")
    w.to_platform(p, (-2191.9, -5084.2), (-2184.7, -5077.2), 2.7, y, c)
    w.strip((-2198.0, -5090.1), (-2201.0, -5093.1), 2.0, y, y, c, c, roof=True)
    t = platform_top(p, -2201.9, -5094.0)
    w.lift(-2201.9, -5094.0, 0.7, 0.7, 2.3, t, t + 2.7, y)
    w.gone = rings_near(w.station, (-2201.9, -5094.0), fn="31001_3095") + rings_near(w.station, (-2188.0, -5080.4), fn="osm:roof")
    w.cover((-2192.0, -5084.3), (-2184.0, -5076.5), 3.4, platform_top(p, -2188.0, -5080.4) + 2.7)
    ends = (("Südostseite", (-2178.5, -5110.0), a), ("Nordwestseite", (-2214.0, -5073.6), b))
    for name, out, door in ends:
        w.route(name, "3;4", out, door, (-2198.0, -5090.1), (-2191.9, -5084.2), (-2184.7, -5077.2), (-2182.9, -5075.4))
    return [w]


def garath():
    w = Way("Düsseldorf-Garath", "underpass")
    # passage 869046464 under the tracks (Fritz-Erler-Straße), corridor 869046461, stair 57941348, lift 8100303145
    f, c = 41.3, 43.95
    a, b = (1929.6, 1099.5), (1954.2, 1085.2)
    w.strip(a, b, 8.0, f, f, c, c, roof=True, gate=(START, END))
    # both mouths lie in the bank: its foot is cut away in front of them
    far = lambda q, r, m: lerp(q, r, -m / math.dist(q, r))
    w.strip(far(a, b, 3.2), a, 8.0, ground(*far(a, b, 3.2)), f, "ground", None, rail=0.9, gate=(START,))
    w.strip(b, far(b, a, 2.2), 8.0, f, ground(*far(b, a, 2.2)), "ground", None, rail=0.9, gate=(END,))
    p = platform(w.station, "3;4")
    foot, top = (1947.3, 1111.5), (1953.5, 1122.2)
    w.strip((1939.6, 1098.2), foot, 3.0, f, f, c, c, roof=True)
    w.to_platform(p, foot, top, 3.0, f, c)
    t = platform_top(p, 1932.8, 1087.2)
    w.strip((1935.3, 1091.5), (1933.5, 1088.4), 2.0, f, f, c, c, roof=True)
    w.lift(1932.8, 1087.2, 0.5, 0.87, 2.3, t, t + 2.7, f)
    for name, out, door in (("Fritz-Erler-Straße, Westseite", (1925.5, 1101.8), a), ("Fritz-Erler-Straße, Ostseite", (1958.5, 1082.8), b)):
        w.route(name, "3;4", out, door, (1938.6, 1094.5), (1940.4, 1099.7), foot, top, (1954.6, 1124.0))
    return [w]


def hellerhof():
    w = Way("Düsseldorf-Hellerhof", "stairs from the street")
    p = platform(w.station, "3;4")
    f = 38.6
    # stair 55509954 with the footway 1354174083: up inside the bank, on the south side of the bridge
    foot, top = (2653.9, 2315.1), (2646.3, 2301.8)
    a = (2656.4, 2319.5)
    w.strip(a, foot, 2.9, f, f, "ground", None, rail=1.0, gate=(START,))
    w.to_platform(p, foot, top, 3.0, f, 42.0, covered=6.4)
    w.route("Straße unter der Bahnbrücke, Südseite", "3;4", (2658.6, 2323.4), a, foot, top, (2645.2, 2299.8))
    # stair 232635318: up beside the bridge, round, and onto the end of the platform
    a, b, d, e = (2670.9, 2341.3), (2677.1, 2351.8), (2674.8, 2353.2), (2670.75, 2346.35)
    y0, y2 = ground(*a), platform_top(p, *e)
    y1 = y0 + (y2 - y0) * 0.6
    end = lerp(a, b, 1.13)
    w.strip(a, b, 2.0, y0, y1, max(y0, ground(*a)) + 0.05, max(y1, ground(*b)) + 0.4, rail=0.9, gate=(START,))
    w.flight(a, b, 2.0, y0, y1)
    far = (d[0] + (b[0] - a[0]) * 0.13, d[1] + (b[1] - a[1]) * 0.13)
    rim = max(y1, ground(*b), ground(*d)) + 0.4
    q = lambda c, s: (c[0] + s * 0.86, c[1] - s * 0.51)
    w.part([q(b, 1.0), q(end, 1.0), q(far, -1.0), q(d, -1.0)], y1, rim, rail=0.9)
    w.strip(d, e, 2.0, y1, y2, y1, y2, rail=1.0, gate=(END,), under=(40.0, 40.0), cut=True)
    w.flight(d, e, 2.0, y1, y2)
    # the roof the map puts before the southern stair lies at the height of a head
    w.gone = rings_near(w.station, (2675.0, 2350.0), fn="31001_3095") + rings_near(w.station, (2656.8, 2318.8), fn="51009_1610")
    w.cover(lerp(a, b, 0.45), end, 5.2, y2 + 2.7)
    t = platform_top(p, 2666.9, 2337.2)
    y = ground(2667.6, 2338.6)
    w.lift(2666.9, 2337.2, 0.5, 0.87, 2.2, y, t + 2.7, y)
    w.route("Straße unter der Bahnbrücke, Nordseite", "3;4", (2668.4, 2336.8), (2670.3, 2340.2), a, b, lerp(b, end, 0.5), lerp(d, far, 0.5), d, e, (2669.6, 2344.4))
    return [w]


def oberbilk():
    w = Way("Düsseldorf-Oberbilk", "underpass")
    # tunnel 303794331, corridor 29030431, stair 303794353
    c = 41.5
    a, m, b = (-4153.2, -6219.0), (-4147.6, -6254.4), (-4145.2, -6279.5)
    fa, fm, fb = 38.4, 38.8, ground(*b)
    out = (-4155.4, -6215.6)
    w.strip(out, a, 4.0, ground(*out), fa, "ground", None, rail=1.0, gate=(START,))
    w.strip(a, m, 4.0, fa, fm, c, c, roof=True)
    w.strip(lerp(m, a, 0.03), b, 3.6, fm, fb, c, c, roof=True, gate=(END,))
    foot, top = (-4139.1, -6253.2), (-4127.75, -6251.9)
    w.strip((-4146.6, -6254.05), foot, 2.7, fm, fm, c, c, roof=True)
    p = next(q for q in STATIONS[w.station]["platforms"] if math.dist((q["x"], q["z"]), (-4085.4, -6246.6)) < 3)
    w.to_platform(p, foot, top, 2.7, fm, c, notch=True)
    w.gone = rings_near(w.station, (-4133.0, -6252.8), fn="31001_3095")
    w.cover(foot, top, 3.6, platform_top(p, *top) + 2.6)
    for name, line in (("Durchgang, Nordseite", ((-4157.0, -6213.0), out, a)), ("Durchgang, Südseite", ((-4144.8, -6283.5), b))):
        w.route(name, "1;2", *line, (-4147.0, -6254.1), foot, top, (-4125.4, -6251.6))
    return [w]


def volksgarten():
    p = platform("Düsseldorf Volksgarten", "1;2")
    s = Way("Düsseldorf Volksgarten", "stair from Auf'm Hennekamp")
    # stair 337631251, in two flights with a landing
    a, b = (-5133.8, -6414.8), (-5155.5, -6430.28)
    y0, y2 = 35.5, platform_top(p, *b)
    m, k = lerp(a, b, 0.44), lerp(a, b, 0.52)
    y1 = (y0 + y2) / 2
    out = (-5130.9, -6412.75)
    s.strip(out, a, 3.0, y0, y0, "ground", None, rail=0.9, gate=(START,))
    for q, r, u, v in ((a, m, y0, y1), (m, k, y1, y1), (k, b, y1, y2)):
        s.strip(q, r, 3.0, u, v, "ground", None, rail=0.9, gate=(END,) if r is b else ())
        if u != v:
            s.flight(q, r, 3.0, u, v)
    s.route("Auf'm Hennekamp", "1;2", (-5128.6, -6411.0), out, a, m, k, b, (-5157.6, -6431.8))
    n = Way("Düsseldorf Volksgarten", "stair from Oberbilker Allee")
    # stair 301476831
    a, b, out = (-5301.2, -6619.1), (-5294.75, -6604.15), (-5303.0, -6623.4)
    y0, y1 = ground(*out), platform_top(p, *b)
    n.strip(out, a, 2.6, y0, y0, "ground", None, rail=0.9, gate=(START,))
    n.strip(a, b, 2.6, y0, y1, "ground", None, rail=0.9, gate=(END,))
    n.flight(a, b, 2.6, y0, y1)
    n.gone = rings_near(n.station, (-5301.1, -6618.9), fn="51009_1610")
    n.route("Oberbilker Allee", "1;2", (-5304.0, -6625.8), out, a, b, (-5293.6, -6601.6))
    return [s, n]


def zoo():
    """The platform lies in a cutting: its stair goes up to the road bridge."""
    w = Way("Düsseldorf Zoo", "stair to the bridge")
    p = platform(w.station, "1;2")
    # stair 496324658, footway 496324656, lift 3084328507
    a, b, d, e = (-4792.9, -9460.4), (-4793.6, -9446.6), (-4793.9, -9443.4), (-4794.0, -9418.75)
    y0, y1 = platform_top(p, *a) + 0.02, 45.1
    w.up_and_over(a, b, 2.0, y0, y1)
    w.deck(b, d, 2.0, y1, y1)
    w.deck(d, e, 2.6, y1, y1, gate=(END,))
    w.deck((-4796.4, -9444.6), (-4793.6, -9444.6), 1.9, y1, y1)
    w.lift(-4796.2, -9446.7, 0.0, 1.0, 1.9, platform_top(p, -4796.0, -9449.0), y1 + 2.7, y1)
    w.clear = [[(-4795.4, -9420.2), (-4792.6, -9420.2), (-4792.6, -9418.85), (-4795.4, -9418.85)], [(-4797.6, -9451.0), (-4792.5, -9451.0), (-4792.5, -9419.8), (-4797.6, -9419.8)]]
    w.gone = rings_near(w.station, (-4793.5, -9425.0), fn="31001_3095") + rings_near(w.station, (-4793.3, -9455.5), fn="osm:roof") + rings_near(w.station, (-4795.0, -9440.0), fn="51009_1610")
    w.cover(a, d, 2.6, y1 + 2.6)
    w.cover(d, (-4793.95, -9430.0), 2.9, y1 + 2.6)
    w.route("Straßenbrücke am Zoo", "1;2", (-4794.0, -9416.9), e, d, b, a, (-4792.8, -9462.6))
    return [w]


def wehrhahn():
    """As at the zoo; the way along the station building lies beside it here, not inside."""
    w = Way("Düsseldorf Wehrhahn", "stair to the bridge")
    p = platform(w.station, "1;2")
    # stair 52491386, footways 496321209, 303757279, 145970061, lift 3081550636
    a, b = (-4753.8, -8622.9), (-4756.6, -8637.4)
    y0, y1, y2 = platform_top(p, *a) + 0.02, 44.6, 44.7
    d, e, g = (-4757.0, -8640.0), (-4755.3, -8666.6), (-4757.3, -8674.0)
    w.up_and_over(a, b, 1.9, y0, y1)
    w.deck(b, d, 1.9, y1, y1)
    # round the corner of the station building, which stays
    k = (-4754.3, -8655.2)
    w.deck(d, k, 2.2, y1, y1)
    w.deck(lerp(k, d, 0.05), e, 2.2, y1, y1)
    w.deck(lerp(e, g, -0.08), g, 2.2, y1, y2, gate=(END,))
    w.clear = [[(-4759.0, -8674.1), (-4755.6, -8674.1), (-4755.6, -8673.2), (-4759.0, -8673.2)]]
    w.gone = rings_near(w.station, (-4757.0, -8645.0), fn="31001_3095") + rings_near(w.station, (-4755.2, -8630.2), fn="osm:roof")
    w.cover(a, b, 2.5, y1 + 2.6)
    w.route("Brücke Am Wehrhahn", "1;2", (-4757.8, -8676.0), g, e, k, d, b, a, (-4753.4, -8620.6))
    return [w]


def derendorf():
    w = Way("Düsseldorf-Derendorf", "stair to the bridge")
    p = platform(w.station, "1;2")
    # stair 466167583, footway 466167584, lift 3586185896
    a, b, e = (-4921.6, -10672.9), (-4919.4, -10661.8), (-4918.11, -10654.3)
    y0, y1 = platform_top(p, *a) + 0.02, 44.83
    w.up_and_over(a, b, 1.9, y0, y1)
    w.deck(b, e, 2.2, y1, y1, gate=(END,))
    w.deck((-4922.6, -10659.6), (-4919.2, -10660.2), 1.8, y1, y1)
    w.lift(-4922.9, -10661.7, 0.17, 1.0, 1.9, platform_top(p, -4922.9, -10661.7), y1 + 2.7, y1)
    w.clear = [[(-4919.65, -10657.5), (-4917.7, -10657.05), (-4917.05, -10654.25), (-4919.1, -10654.45)]]
    w.gone = rings_near(w.station, (-4920.5, -10667.5), fn="osm:roof")
    w.cover(a, b, 2.5, y1 + 2.6)
    w.route("Münsterstraße, Brücke", "1;2", (-4917.75, -10652.6), e, b, a, (-4922.2, -10675.2))
    return [w]


ways = [w.data() for make in (benrath, reisholz, eller_sued, garath, hellerhof, oberbilk, volksgarten, zoo, wehrhahn, derendorf) for w in make()]
json.dump({"source": "OpenStreetMap contributors (ODbL); heights: ground of the world", "ways": ways}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
for w in ways:
    print(w["station"], w["name"], len(w["parts"]), "parts,", [s[7] for s in w["stairs"]], "steps,", len(w["lifts"]), "lifts,", len(w["open"]), "openings")
