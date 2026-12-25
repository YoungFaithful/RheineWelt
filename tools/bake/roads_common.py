"""Shared by roads_measure.py and roads_geom.py: map layer, terrain, small geometry helpers."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import linemerge

sys.path.append(str(Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA, GAME_WORLD  # noqa: E402

LAYERS = GAME_DATA / "layers"
WORLD = GAME_WORLD / "tiles"
OUT = GAME_DATA / "roads"
TILES = ["0_-2", "1_-2", "0_-1", "1_-1"]
X0, Z0, X1, Z1 = 0.0, -1000.0, 1000.0, 0.0
KM = None  # state tile, set by configure(); None = the first square kilometre as it was built originally
SHIFT = (0.0, 0.0)  # added to everything that is read or written: the code always works on x 0..1000, z -1000..0
MARGIN = 150.0  # metres of streets planned beyond the square kilometre, so that both sides of its border agree
CAR = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service"}


def configure(km, layers, world, out):
    """Work on another square kilometre: its origin is moved onto that of the first one."""
    global KM, LAYERS, WORLD, OUT, SHIFT
    KM, LAYERS, WORLD, OUT = km, Path(layers), Path(world), Path(out)
    e, n = (int(v) for v in km.split("_"))
    SHIFT = (e * 1000.0 - 351000, 5669000.0 - n * 1000)


def real(t):
    """Name of a tile in the world, from its name in the shifted frame."""
    i, j = map(int, t.split("_"))
    return f"{i + round(SHIFT[0] / 500)}_{j + round(SHIFT[1] / 500)}"


def moved(v, sign=-1):
    """Flat list x, z, x, z ... from the world into the shifted frame (sign 1: back)."""
    return (np.reshape(np.asarray(v, float), (-1, 2)) + np.multiply(SHIFT, sign)).ravel().tolist()


def read_osm(t):
    doc = json.loads((LAYERS / real(t) / "osm.json").read_text())
    if SHIFT == (0.0, 0.0):
        return doc
    for k in ("roads", "rails", "waterways"):
        for r in doc[k]:
            r["line"] = moved(r["line"])
    for k in ("areas", "missingBuildings"):
        for r in doc[k]:
            r["rings"] = [moved(q) for q in r["rings"]]
    for p in doc["points"]:
        p["x"], p["z"] = p["x"] - SHIFT[0], p["z"] - SHIFT[1]
    return doc


def base(r):
    return r["class"].replace("_link", "")


def is_car(r):
    return base(r) in CAR


def way_key(r):
    return f"{r['id']}/{r['part']}"


def pairs(f):
    return np.reshape(np.asarray(f, float), (-1, 2))


def poly(rings):
    return Polygon(pairs(rings[0]), [pairs(r) for r in rings[1:]]).buffer(0)


def join_parts(items):
    """Pieces of one way (cut at tile borders) back to whole lines, direction kept."""
    by = defaultdict(list)
    for r in items:
        by[r["id"]].append(r)
    out = []
    for rs in by.values():
        ls = [LineString(pairs(r["line"])) for r in rs if len(r["line"]) >= 4]
        ls = [l for l in ls if l.length > 0.05]
        if not ls:
            continue
        m = linemerge(ls, directed=True) if len(ls) > 1 else ls[0]
        for k, g in enumerate(getattr(m, "geoms", [m])):
            out.append({**{k2: v for k2, v in rs[0].items() if k2 not in ("line", "piece", "cut")}, "geom": g, "part": k})
    return out


def load_world(tiles=TILES):
    if KM:  # with the tiles around it, as far as they have a map layer
        tiles = [f"{i}_{j}" for j in range(-3, 1) for i in range(-1, 3) if (LAYERS / real(f"{i}_{j}") / "osm.json").exists()]
    docs = {t: read_osm(t) for t in tiles}
    w = {k: join_parts([r for d in docs.values() for r in d[k]]) for k in ("roads", "rails")}
    w["roads"] = [r for r in w["roads"] if r["class"] != "construction"]
    w["areas"] = [a for d in docs.values() for a in d["areas"]]
    w["points"] = [p for d in docs.values() for p in d["points"]]
    w["missing"] = [b for d in docs.values() for b in d["missingBuildings"]]
    w["water"] = join_parts([r for d in docs.values() for r in d["waterways"]])
    if KM:
        zone = Polygon([(X0 - MARGIN, Z0 - MARGIN), (X1 + MARGIN, Z0 - MARGIN), (X1 + MARGIN, Z1 + MARGIN), (X0 - MARGIN, Z1 + MARGIN)])
        for k in ("roads", "rails", "water"):
            w[k] = [r for r in w[k] if r["geom"].intersects(zone)]
        for k in ("areas", "missing"):
            w[k] = [q for q in w[k] if poly(q["rings"]).intersects(zone)]
        w["points"] = [p for p in w["points"] if zone.contains(Point(p["x"], p["z"]))]
    seen, w["buildings"] = set(), []
    for t in tiles:
        if not (WORLD / real(t) / "data.json").exists():
            continue
        for b in json.loads((WORLD / real(t) / "data.json").read_text())["buildings"]:
            b["ring"] = moved(b["ring"]) if KM else b["ring"]
            k = (b["id"], tuple(b["ring"][:2]))
            if k not in seen:
                seen.add(k)
                w["buildings"].append(b)
    return w


def key(p):
    return (round(float(p[0]), 1), round(float(p[1]), 1))


def degrees(roads, use=is_car):
    deg = Counter()
    for r in roads:
        if use(r):
            c = [key(p) for p in r["geom"].coords]
            for i, p in enumerate(c):
                deg[p] += (i > 0) + (i < len(c) - 1)
    return deg


def junctions(roads, use=is_car):
    return [p for p, d in degrees(roads, use).items() if d >= 3]


def points_normals(line, ss):
    """Points on a line and unit normals to the RIGHT of its direction (x east, z south)."""
    c = np.asarray(line.coords)
    seg = np.diff(c, axis=0)
    ln = np.hypot(*seg.T)
    keep = ln > 1e-6
    seg, ln, st = seg[keep], ln[keep], c[:-1][keep]
    cum = np.concatenate([[0], np.cumsum(ln)])
    ss = np.clip(np.asarray(ss, float), 0, cum[-1])
    i = np.clip(np.searchsorted(cum, ss, "right") - 1, 0, len(ln) - 1)
    d = seg[i] / ln[i][:, None]
    return st[i] + d * (ss - cum[i])[:, None], np.stack([-d[:, 1], d[:, 0]], 1)


class Terrain:
    """The game's ground: 2 m grid, cell diagonal from (i+1, j) to (i, j+1)."""

    def __init__(self, tiles=TILES):
        self.h = np.zeros((501, 501), np.float32)
        for t in tiles:
            ix, iz = map(int, t.split("_"))
            g = np.fromfile(WORLD / real(t) / "height.bin", "<f4").reshape(251, 251)
            i, j = ix * 250, (iz + 2) * 250
            self.h[j:j + 251, i:i + 251] = g

    def at(self, x, z):
        u = np.clip((np.asarray(x, float) - X0) / 2, 0, 500 - 1e-9)
        v = np.clip((np.asarray(z, float) - Z0) / 2, 0, 500 - 1e-9)
        i, j = u.astype(int), v.astype(int)
        fx, fz = u - i, v - j
        a, b, c, d = self.h[j, i], self.h[j, i + 1], self.h[j + 1, i], self.h[j + 1, i + 1]
        return np.where(fx + fz <= 1, a + (b - a) * fx + (c - a) * fz, d + (c - d) * (1 - fx) + (b - d) * (1 - fz))

    def normal(self, x, z):
        if not hasattr(self, "gx"):
            gz, gx = np.gradient(self.h.astype(float), 2.0)
            self.gx, self.gz = gx, gz
        i = np.clip(np.rint((np.asarray(x) - X0) / 2).astype(int), 0, 500)
        j = np.clip(np.rint((np.asarray(z) - Z0) / 2).astype(int), 0, 500)
        n = np.stack([-self.gx[j, i], np.ones(len(i)), -self.gz[j, i]], 1)
        return n / np.linalg.norm(n, axis=1, keepdims=True)
