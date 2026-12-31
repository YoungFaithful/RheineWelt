# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["scipy", "numpy", "rasterio", "lxml", "mapbox-earcut", "pillow", "pyproj", "shapely"]
# ///
"""Facade generator: bare LoD2 building shapes -> believable German houses.

Writes per 500 m game tile, into --out/{tile id}/:
  near.glb       walls (with real window openings), roofs with eaves, trims; one node per
                 125 m chunk and material
  far.glb        plain walls carrying a window grid for a small shader, roofs; one node per chunk
  instances.bin  windows, doors, balconies, gutters, chimneys ... (32 bytes each)
  index.json     chunks, counts, ranges into instances.bin
and once, into --out/kit/: kit.glb (the instanced parts, facade_kit.py) and kit.json.
How the game uses them: docs/contracts/world.md, "Detailed houses".

    uv run tools/bake/facade_gen.py --raw data/raw --out $GAME_DATA/buildings-detail
"""
import argparse
import colorsys
import hashlib
import json
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFont
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).parent))
import old_town  # noqa: E402
from bake import E0, N0, TILE, Terrain, find, read_buildings, triangulate  # noqa: E402
from facade_kit import build_kit, write_glb  # noqa: E402

VERSION = 1
CHUNK = 125.0
NCH = int(TILE / CHUNK)
UP = np.array([0.0, 1.0, 0.0])
UV_UNIT = 256.0  # texture coordinates are int16 in 1/256 m (near) or 1/256 window cell (far)

KIT = build_kit()
WALLS = set(json.loads((Path(__file__).resolve().parents[2] / "public/textures/buildings/materials.json").read_text()))
PARTS = list(KIT)
PART_ID = {n: i for i, n in enumerate(PARTS)}
# seeds whose room, in the window shader, has no curtain: for shops
NO_CURTAIN = [i for i in range(256) if ((i / 255 + 0.003) * 7.31) % 1 > 0.77]
SIGNS = ["Bäckerei", "Apotheke", "Friseur", "Blumen", "Kiosk", "Café", "Restaurant", "Pizzeria", "Getränke", "Kosmetik", "Schreibwaren · Post",
         "Fahrräder", "Fahrschule", "Supermarkt", "Massage", "Fachgeschäft"]  # general words only, no real business names
MAIN = ("house", "block", "townhouse", "public", "work")
OBSERVED_MIN = 0.8  # observed walls below this confidence keep the invented layout (observed colour and storeys still count)
SIGN_OF = {"bakery": 0, "pharmacy": 1, "hairdresser": 2, "florist": 3, "kiosk": 4, "cafe": 5, "restaurant": 6, "fast_food": 7, "beverages": 8,
           "beauty": 9, "post_office": 10, "bicycle": 11, "driving_school": 12, "supermarket": 13, "convenience": 4, "massage": 14}
SERVICE = ("restaurant", "cafe", "fast_food", "hairdresser", "beauty", "massage", "driving_school")  # tables and chairs, not shelves
INST = np.dtype([
    ("x", "<f4"), ("y", "<f4"), ("z", "<f4"),
    ("yaw", "<i2"), ("part", "u1"), ("seed", "u1"),
    ("w", "<u2"), ("h", "<u2"), ("d", "<u2"),
    ("p", "u1"), ("flags", "u1"),
    ("tint1", "u1", 4), ("tint2", "u1", 4),
])
assert INST.itemsize == 32


def log(*a):
    print(*a, flush=True)


def srgb_to_linear(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def rng_of(text):
    return np.random.default_rng(int(hashlib.md5(text.encode()).hexdigest()[:15], 16))


def pick(rng, seq):
    return seq[int(rng.integers(len(seq)))]


def mix(a, b, t):
    return tuple(float(x) * (1 - t) + float(y) * t for x, y in zip(a, b))


def renormal(n, k):
    """Normal of a plane after squeezing heights by k."""
    m = np.array([n[0], n[1] / k, n[2]])
    return m / np.linalg.norm(m)


class Buf:
    """Triangles of one chunk and one material."""

    def __init__(self):
        self.pos, self.nrm, self.uv, self.col, self.win, self.idx, self.under, self.n = [], [], [], [], [], [], [], 0

    def add(self, pos, nrm, uv, idx, col, win=None, under=None):
        """under: metres below the eaves per vertex, for rain streaks (None = no eaves)."""
        m = len(pos)
        self.under.append(np.full(m, 20.0) if under is None else np.asarray(under, float))
        self.pos.append(np.asarray(pos, float))
        self.nrm.append(np.broadcast_to(np.asarray(nrm, float), (m, 3)))
        self.uv.append(np.asarray(uv, float))
        self.col.append(np.broadcast_to(np.asarray(col, float), (m, 3)))
        self.win.append(np.broadcast_to(np.asarray((0, 0, 0, 0) if win is None else win, float), (m, 4)))
        self.idx.append(np.asarray(idx, np.int64).reshape(-1, 3) + self.n)
        self.n += m

    def node(self, name, mat, far):
        pos = np.vstack(self.pos)
        lo, hi = pos.min(0), pos.max(0)
        mid = (lo + hi) / 2
        scale = max((hi - lo).max() / 2 / 32000, 1 / 512)
        n = len(pos)
        q = np.zeros((n, 4), "<i2")
        q[:, :3] = np.round((pos - mid) / scale)
        nr = np.zeros((n, 4), "i1")
        nr[:, :3] = np.round(np.vstack(self.nrm) * 127)
        c = np.zeros((n, 4), "u1")
        c[:, 3] = np.round(np.clip(np.concatenate(self.under) / 20, 0, 1) * 255)
        c[:, :3] = np.round(srgb_to_linear(np.clip(np.vstack(self.col), 0, 1)) * 255)
        uv = np.clip(np.round(np.vstack(self.uv) * UV_UNIT), -32768, 32767).astype("<i2")
        attrs = {"POSITION": (q, 5122, "VEC3", False), "NORMAL": (nr, 5120, "VEC3", True),
                 "COLOR_0": (c, 5121, "VEC4", True), "TEXCOORD_0": (uv, 5122, "VEC2", False)}
        if far:
            attrs["_WIN"] = (np.round(np.clip(np.vstack(self.win), 0, 1) * 255).astype("u1"), 5121, "VEC4", True)
        return (name, mat, attrs, np.vstack(self.idx), mid, scale)


# ================================================================== model of the square kilometre
class Building:
    pass


class HeightMap:
    """What stands where: highest roof at any point, rasterised from the LoD2 roofs (0.25 m)."""
    CELL = 0.25

    def __init__(self, buildings, x0, z0, size, pad=15):
        self.x0, self.z0 = x0 - pad, z0 - pad
        n = int((size + 2 * pad) / self.CELL)
        items = []
        for bi, b in enumerate(buildings):
            if b.kind == "canopy":
                continue  # open structure: does not hide what is behind it
            for rings, nn in b.roofs:
                if abs(nn[1]) < 0.12:
                    continue
                poly = Polygon(rings[0][:, [0, 2]], [r[:, [0, 2]] for r in rings[1:]])
                if poly.area < 0.05:
                    continue
                p = rings[0][0]
                items.append((rings[0][:, 1].max(), poly, (-nn[0] / nn[1], -nn[2] / nn[1], p @ nn / nn[1]), bi))
        items.sort(key=lambda t: t[0])  # higher roofs are burnt in last
        planes = np.array([(0, 0, 0)] + [t[2] for t in items], np.float32)
        owner = np.array([-1] + [t[3] for t in items], np.int32)
        shapes = [(Polygon([(x, -z) for x, z in t[1].exterior.coords], [[(x, -z) for x, z in h.coords] for h in t[1].interiors]), i + 1)
                  for i, t in enumerate(items)]
        r = rasterize(shapes, out_shape=(n, n), transform=from_origin(self.x0, -self.z0, self.CELL, self.CELL), fill=0, dtype="int32")
        gx, gz = np.meshgrid(self.x0 + (np.arange(n) + 0.5) * self.CELL, self.z0 + (np.arange(n) + 0.5) * self.CELL)
        self.h = planes[r, 0] * gx + planes[r, 1] * gz + planes[r, 2]
        self.h[r == 0] = -1e3
        self.owner = owner[r]
        self.n = n

    def _ix(self, x, z):
        i = np.clip(((np.asarray(x) - self.x0) / self.CELL).astype(int), 0, self.n - 1)
        j = np.clip(((np.asarray(z) - self.z0) / self.CELL).astype(int), 0, self.n - 1)
        return j, i

    def at(self, x, z):
        return self.h[self._ix(x, z)]

    def who(self, x, z):
        return self.owner[self._ix(x, z)]


# ---------------------------------------------------------------- styles
# function code -> kind. Meanings: ALKIS "Gebaeudefunktion" (31001) and structures (51xxx, 53xxx).
CODE_KIND = {
    "31001_1310": "shed", "31001_1313": "shed",
    "31001_2100": "hall", "31001_2400": "hall", "31001_2460": "garage", "31001_2463": "garage", "31001_2465": "garage",
    "31001_2500": "shed", "31001_2600": "shed", "31001_2700": "shed",
    "31001_3031": "landmark", "31001_3040": "landmark", "31001_3041": "landmark", "31001_3043": "landmark",
    "31001_3091": "landmark", "31001_3200": "hall", "31001_3211": "hall",
    "51001_1002": "landmark", "51009_1610": "canopy", "51009_1611": "canopy",
}


def kind_from_code(fn):
    if fn in CODE_KIND:
        return CODE_KIND[fn]
    if fn.startswith("osm_"):
        return fn[4:]
    return {"31001_1": "home", "31001_2": "work", "31001_3": "public"}.get(fn[:7], "plain")


# named buildings that must not get everyday windows
SPECIAL = re.compile(r"schloss|orangerie|torhaus|kapelle|kirche|museum", re.I)

RENDER = [(0.90, 0.88, 0.82), (0.93, 0.92, 0.89), (0.87, 0.83, 0.73), (0.92, 0.87, 0.74), (0.85, 0.84, 0.81),
          (0.88, 0.80, 0.70), (0.80, 0.79, 0.76), (0.90, 0.85, 0.79), (0.83, 0.80, 0.70)]
BRICK = [(0.56, 0.38, 0.31), (0.53, 0.35, 0.29), (0.60, 0.43, 0.35)]
CLINKER = [(0.45, 0.33, 0.30), (0.40, 0.31, 0.28), (0.50, 0.36, 0.31)]
DOORS = [(0.36, 0.20, 0.11), (0.88, 0.88, 0.87), (0.13, 0.24, 0.17), (0.20, 0.22, 0.25), (0.42, 0.10, 0.09), (0.16, 0.22, 0.36), (0.50, 0.32, 0.17)]
GARAGE_COL = [(0.88, 0.88, 0.86), (0.80, 0.80, 0.77), (0.42, 0.28, 0.18), (0.30, 0.32, 0.34), (0.20, 0.33, 0.25), (0.85, 0.82, 0.74)]
FRAMES = [(0.93, 0.93, 0.92)] * 7 + [(0.26, 0.27, 0.29)] * 2 + [(0.36, 0.23, 0.14)]
SHUTTERS = [(0.16, 0.30, 0.20), (0.86, 0.86, 0.84), (0.33, 0.20, 0.12), (0.26, 0.33, 0.42)]


def choose_style(b, g):
    """Fills b.st from kind, size and neighbours. g is shared by a terrace of equal houses."""
    r = b.rng
    s = b.st = {}
    if b.kind == "home":
        if b.area < 30 or b.height < 3.0:
            b.part = b.height > 4.5  # bay or stair tower: windows like the house, no door of its own
            b.kind = "house" if b.part else "annex"
        elif (b.eaves - b.ground) / 2.85 >= 2.7 or b.area > 240:
            old = b.attached and b.pitched and b.eaves - b.ground > 8.6 and b.area < 260 and g.random() < 0.55
            b.kind = "townhouse" if old else "block"
        else:
            b.kind = "house"
    k = b.kind
    s["frame"] = pick(r if k in ("house", "townhouse") else g, FRAMES)
    s["door"] = pick(r, ["door1", "door2", "door3"])
    s["door_col"], s["shutter_col"] = pick(r, DOORS), pick(r, SHUTTERS)
    s["bay"], s["storey"], s["sill"], s["win_h"] = 2.8, 2.8, 0.88, 1.36
    s["w_main"], s["w_small"], s["type"] = 1.4, 0.9, "win2"
    s["surround"] = s["shutters"] = s["cornice"] = False
    s["raise"], s["eave"], s["verge"], s["blinds"] = 0.3, 0.45, 0.18, r.random() < 0.75
    if k == "house":
        s["bay"] = g.uniform(2.5, 3.2)
        s["w_main"], s["w_small"] = pick(g, [1.26, 1.51, 1.76, 2.01]), pick(g, [0.76, 0.88, 1.01])
        s["win_h"], s["raise"] = pick(g, [1.26, 1.38, 1.51]), pick(g, [0.18, 0.35, 0.55, 0.8])
        s["eave"], s["verge"] = g.uniform(0.3, 0.6), pick(g, [0.12, 0.25, 0.35])
        # building age is not in the data; the roof tells most of it
        old = b.pitched and b.slope > 41  # 1920s to 1950s: upright windows, bars, shutters, bands
        modern = not b.pitched            # flat roof: wide openings, dark frames, no ornament
        s["type"] = "win2x" if old and g.random() < 0.35 else "win2"
        s["surround"] = b.mat == "render" and old and r.random() < 0.42
        s["shutters"] = b.mat == "render" and old and not s["surround"] and r.random() < 0.4
        if old:
            s["w_main"], s["win_h"], s["bay"] = pick(g, [1.14, 1.26, 1.38, 1.51]), pick(g, [1.38, 1.45, 1.51]), g.uniform(2.3, 2.8)
        elif modern:
            s["w_main"], s["w_small"], s["bay"] = pick(g, [1.76, 2.26, 2.6]), pick(g, [0.63, 0.88]), g.uniform(2.9, 3.7)
            s["frame"] = pick(r, [FRAMES[0], FRAMES[7], FRAMES[7]])
        else:  # 1960s to 1980s: broad living-room windows
            s["w_main"], s["bay"] = pick(g, [1.76, 2.01, 2.26]), g.uniform(2.7, 3.4)
    elif k == "townhouse":
        s["bay"], s["storey"], s["sill"], s["win_h"] = g.uniform(1.95, 2.35), 3.25, 0.75, g.uniform(1.85, 2.05)
        s["w_main"] = s["w_small"] = g.uniform(1.0, 1.15)
        s["type"], s["surround"], s["cornice"] = "win2t", b.mat == "render", True
        s["raise"], s["eave"], s["verge"], s["blinds"] = 0.6, 0.4, 0.06, False
    elif k == "block":
        s["bay"] = g.uniform(2.6, 3.3)
        s["w_main"], s["w_small"], s["win_h"] = pick(g, [1.51, 1.76, 2.01]), pick(g, [0.88, 1.01]), pick(g, [1.38, 1.44])
        s["raise"], s["eave"], s["verge"] = pick(g, [0.35, 0.8]), g.uniform(0.3, 0.5), 0.1
        if not b.pitched:  # 1970s and later: ribbon-like windows
            s["w_main"], s["w_small"], s["bay"] = pick(g, [2.01, 2.26, 2.5]), pick(g, [1.01, 1.26]), g.uniform(3.0, 3.6)
    elif k == "public":
        s["bay"], s["storey"], s["sill"], s["win_h"] = g.uniform(2.6, 3.4), 3.4, 0.9, 2.0
        s["w_main"] = s["w_small"] = s["bay"] - 0.75
        s["type"], s["raise"], s["blinds"] = "win3", 0.2, False
    elif k == "work":
        s["bay"], s["storey"], s["sill"], s["win_h"] = g.uniform(2.8, 3.4), 3.2, 0.9, 1.6
        s["w_main"] = s["w_small"] = s["bay"] - 0.8
        s["raise"], s["blinds"] = 0.15, False
    elif k == "annex":
        s["raise"], s["eave"], s["verge"] = 0.12, 0.2, 0.1
    else:
        s["raise"], s["eave"], s["verge"] = 0.05, 0.15, 0.08
    old_town.style(b, g)


# ================================================================== generator
class Generator:
    def __init__(self, raw, ek, nk, facades, layers, overrides, observed=None, streets=None, old=None, shapes=None):
        self.shapes = json.loads(shapes.read_text()) if shapes else {}  # id -> roofs, walls, foot in place of the state's
        self.reshaped = []
        self.old = old  # outline of the old town, whose houses follow old_town.py
        self.t0 = time.time()
        self.terrain = Terrain(raw, sorted({(int(m[1]), int(m[2])) for f in raw.glob("dgm1_32_*_1_nw_*.tif")
                                            if (m := re.match(r"dgm1_32_(\d+)_(\d+)_1_nw", f.name))}))
        self.x0, self.z0 = ek * 1000.0 - E0, -(nk * 1000.0 + 1000.0 - N0)
        cf = facades / f"{ek}_{nk}.json"
        self.colours = json.loads(cf.read_text()) if cf.exists() else {}
        self.over = json.loads(overrides.read_text()) if overrides.exists() else {}
        if bad := {k: v["material"] for k, v in self.over.items() if k[0] != "_" and v.get("material", "render") not in WALLS}:
            sys.exit(f"{overrides}: the game has no such wall material: {bad}")
        # OBSERVED FACADES (tools/observe): what photographs show per wall; {} = invent everything
        # Only houses of the streets in streets.json count; all others are built exactly as without the option.
        self.observed, self.notes = {}, {}
        if observed:
            names = json.loads((streets or observed / "streets.json").read_text())
            wanted = set(names["streets"] if isinstance(names, dict) else names)
            self.observed = {k: v for f in sorted(observed.glob("*_*.json")) for k, v in json.loads(f.read_text())["buildings"].items() if wanted & set(v.get("streets", []))}
            self.notes = json.loads((observed / "owner-notes.json").read_text())["buildings"] if (observed / "owner-notes.json").exists() else {}
            for k, v in self.notes.items():  # what the owner told us in words, for single houses; wins over the readings
                if wanted & set(v["streets"]):
                    self.observed[k] = {**self.observed.get(k, {}), **{i: v[i] for i in ("streets", "storeys", "material", "colour") if i in v}}
        self.load_osm(layers)
        with rasterio.open(find(raw, f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
            self.photo_px = np.moveaxis(r.read([1, 2, 3]), 0, -1)
        self.load_buildings(find(raw, f"LoD2_32_{ek}_{nk}_1_NW.gml"))
        self.near = defaultdict(Buf)  # (tile, chunk, material)
        self.far = defaultdict(Buf)
        self.inst = defaultdict(list)  # (tile, chunk) -> records
        self.stats = Counter()
        if self.reshaped:
            log(f"  {len(self.reshaped)} houses shaped after the city's model")

    # ------------------------------------------------------------ inputs
    def load_osm(self, layers):
        self.road_name, self.roads, self.road_cost, self.road_class, self.entrances, self.pois, self.names, self.missing, hedges = [], [], [], [], [], [], [], [], []
        self.surface = {}
        cost = {"footway": 9, "path": 14, "service": 6, "track": 16, "steps": 14, "cycleway": 12, "trunk": 60, "trunk_link": 60, "primary_link": 30}
        for dx in range(2):
            for dz in range(2):
                f = layers / f"{int(self.x0 // TILE) + dx}_{int(self.z0 // TILE) + dz}" / "osm.json"
                if not f.exists():
                    continue
                d = json.loads(f.read_text())
                for r in d.get("roads", []):
                    ln = np.array(r["line"], float).reshape(-1, 2)
                    if len(ln) > 1 and not r.get("tunnel") and not r.get("bridge"):
                        self.roads.append(LineString(ln))
                        self.road_cost.append(cost.get(r["class"], 0))
                        self.road_class.append(r["class"])
                        self.road_name.append(r.get("name"))
                self.entrances += [(e["x"], e["z"]) for e in d.get("entrances", [])]
                self.pois += [(p["x"], p["z"], p["group"], p["type"]) for p in d.get("pois", [])]
                self.names += [n for n in d.get("names", []) if n.get("kind") == "building"]
                self.missing += d.get("missingBuildings", [])
                hedges += [LineString(np.array(h["line"]).reshape(-1, 2)) for h in d.get("lines", []) if h["kind"] in ("hedge", "fence", "wall") and len(h["line"]) > 3]
                if (f.parent / "surface.png").exists():
                    self.surface[f.parent.name] = np.asarray(Image.open(f.parent / "surface.png"))
        self.road_tree = STRtree(self.roads) if self.roads else None
        self.hedges = hedges
        self.hedge_tree = STRtree(hedges) if hedges else None
        log(f"  streets {len(self.roads)}, entrances {len(self.entrances)}, places {len(self.pois)}, wall colours {len(self.colours)}")

    def surface_at(self, x, z):
        """Ground class from the map layers (1 asphalt, 2 paved, 3 gravel, 4 lawn ...), 0 = unknown."""
        ix, iz = int(np.floor(x / TILE)), int(np.floor(z / TILE))
        im = self.surface.get(f"{ix}_{iz}")
        if im is None:
            return 0
        n = im.shape[0]
        return int(im[min(int((z - iz * TILE) * n / TILE), n - 1), min(int((x - ix * TILE) * n / TILE), n - 1)])

    def missing_buildings(self):
        """Buildings the state file lacks: OpenStreetMap outline, measured height, flat roof."""
        kinds = {"sports_hall": "public", "apartments": "home", "house": "home", "school": "public"}
        for m in self.missing:
            if m["type"] == "construction" or m["area"] < 60 or m.get("measuredHeight", 0) < 2.5:
                continue
            r = np.array(m["rings"][0], float).reshape(-1, 2)
            if np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]) > 0:
                r = r[::-1]  # counter-clockwise seen from above
            g = float(np.median(self.ground(r[:, 0], r[:, 1])))
            top = g + m["measuredHeight"]
            walls = []
            for a, c in zip(r, np.roll(r, -1, 0)):
                e = c - a
                n = np.array([-e[1], 0, e[0]]) / max(np.hypot(*e), 1e-6)
                walls.append(([np.array([(a[0], g, a[1]), (c[0], g, c[1]), (c[0], top, c[1]), (a[0], top, a[1])])], n))
            roof = np.column_stack([r[:, 0], np.full(len(r), top), r[:, 1]])
            yield "osm-" + m["id"], "osm_" + kinds.get(m["type"], "work"), [([roof], UP)], walls, [r]

    def photo_colour(self, poly_xz):
        """Median sRGB colour of the aerial photo inside a polygon given in world x, z."""
        x0, z0, x1, z1 = poly_xz.bounds
        c0, c1 = int((x0 - self.x0) * 10), int((x1 - self.x0) * 10) + 1
        r0, r1 = int((z0 - self.z0) * 10), int((z1 - self.z0) * 10) + 1
        c0, r0, c1, r1 = max(c0, 0), max(r0, 0), min(c1, 10000), min(r1, 10000)
        if c1 - c0 < 3 or r1 - r0 < 3:
            return None
        g = Polygon([((x - self.x0) * 10 - c0, (z - self.z0) * 10 - r0) for x, z in poly_xz.exterior.coords])
        px = self.photo_px[r0:r1, c0:c1][rasterize([(g, 1)], out_shape=(r1 - r0, c1 - c0), dtype="uint8") == 1]
        return np.median(px, axis=0) / 255 if len(px) > 20 else None

    def load_buildings(self, gml):
        out = []
        for bid, fn, roofs, walls, foot in [*read_buildings(gml), *self.missing_buildings()]:
            if own := self.shapes.get(bid):  # the city's model knows this house better
                roofs, walls = ([([np.array(r, float) for r in rings], np.array(n, float)) for rings, n in own[k]] for k in ("roofs", "walls"))
                foot = [np.array(f, float) for f in own["foot"]]
                self.reshaped.append(bid)
            if not roofs and not walls:
                continue
            b = Building()
            b.id, b.fn, b.roofs = bid, fn, roofs
            wc = (self.colours.get(bid) or {}).get("walls") or []
            b.walls = [(rings, n, tuple(wc[i]) if i < len(wc) else None) for i, (rings, n) in enumerate(walls)]
            b.over = self.over.get(bid, {})
            if bid in self.observed and bid in self.notes:
                b.over = {**{i: self.notes[bid][i] for i in ("walls", "roof") if i in self.notes[bid]}, **b.over}
            b.kind = "landmark" if b.over.get("landmark") else b.over.get("kind", kind_from_code(fn))
            pts = np.vstack([r for rings, _ in roofs + walls for r in rings])
            b.centre = pts[:, [0, 2]].mean(0)
            b.base, b.top = pts[:, 1].min(), pts[:, 1].max()
            b.height = b.top - b.base
            polys = [Polygon(f).buffer(0) for f in foot if len(f) >= 3]
            b.foot = unary_union(polys) if polys else Polygon()
            b.name = next((m["name"] for m in self.names if b.foot.distance(Point(m["x"], m["z"])) < 2), None)
            if b.name and SPECIAL.search(b.name) and "landmark" not in b.over:
                b.kind = "landmark"
            b.area = b.foot.area
            b.rng = rng_of(bid)
            b.front, b.entr, b.shop, b.part = None, [], None, False
            # a building belongs to the tile holding the centre of its points: same rule as the bake
            ix = int(np.clip(np.floor(b.centre[0] / TILE), self.x0 // TILE, self.x0 // TILE + 1))
            iz = int(np.clip(np.floor(b.centre[1] / TILE), self.z0 // TILE, self.z0 // TILE + 1))
            b.tile, b.tx0, b.tz0 = f"{ix}_{iz}", ix * TILE, iz * TILE
            out.append(b)
        self.lowered = []
        tree = STRtree([b.foot for b in out])
        for i, b in enumerate(out):
            small = b.area < 60 if b.kind == "canopy" else b.area < 40 and b.kind in ("garage", "shed", "home", "work")
            if "lower" not in b.over and (not small or b.height < 4.2):
                continue
            if "lower" in b.over or b.kind == "canopy" or not any(j != i and out[j].area > 40 for j in tree.query(b.foot.buffer(0.5), predicate="intersects")):
                k = b.over.get("lower", 2.8 if b.kind == "canopy" else 2.6) / b.height
                for group in (b.roofs, b.walls):
                    for t in group:
                        for r in t[0]:
                            r[:, 1] = b.base + (r[:, 1] - b.base) * k
                b.roofs = [(rings, renormal(n, k)) for rings, n in b.roofs]
                b.height *= k
                b.top = b.base + b.height
                self.lowered.append(b.id)
        self.buildings = out
        self.hm = HeightMap(out, self.x0, self.z0, 1000)
        log(f"  {len(out)} buildings, height map done at {time.time() - self.t0:.1f}s")

    def ground(self, x, z):
        return self.terrain.sample(np.asarray(x) + E0, N0 - np.asarray(z)).astype(float)

    @staticmethod
    def straighten_curves(walls):
        """Round bays come as strips a hand wide. Joined into 1.4 m chords they can carry windows."""
        strips, rest = {}, []
        for w in walls:
            r = w[0][0]
            low, high = r[r[:, 1] < r[:, 1].mean()], r[r[:, 1] >= r[:, 1].mean()]
            if len(w[0]) == 1 and len(r) == 4 and len(low) == 2 and abs(w[1][1]) < 0.02 and np.ptp(high[:, 1]) < 0.05:
                t = np.array([w[1][2], 0, -w[1][0]])
                low = low[np.argsort(low @ t)]
                if np.linalg.norm(low[1] - low[0]) < 0.95 and high[:, 1].mean() - low[0][1] > 2:
                    strips[tuple(np.round(low[0][[0, 2]], 2))] = (w, low, high[:, 1].mean())
                    continue
            rest.append(w)
        ends = {tuple(np.round(v[1][1][[0, 2]], 2)) for v in strips.values()}
        while strips:
            k = next((k for k in strips if k not in ends), next(iter(strips)))
            chain = []
            while k in strips and (not chain or (abs(strips[k][2] - chain[0][2]) < 0.1 and strips[k][0][1] @ chain[-1][0][1] > 0.75)):
                chain.append(strips.pop(k))
                k = tuple(np.round(chain[-1][1][1][[0, 2]], 2))
            ends = {tuple(np.round(v[1][1][[0, 2]], 2)) for v in strips.values()}
            total = sum(np.linalg.norm(c[1][1] - c[1][0]) for c in chain)
            if len(chain) < 4 or total < 2:
                rest += [c[0] for c in chain]
                continue
            step, run, part = total / max(1, round(total / 1.5)), 0.0, []
            for i, c in enumerate(chain):
                part.append(c)
                run += np.linalg.norm(c[1][1] - c[1][0])
                if run >= step - 0.05 or i == len(chain) - 1:
                    a, q = part[0][1][0], part[-1][1][1]
                    e = q - a
                    n = np.array([-e[2], 0, e[0]]) / max(np.hypot(e[0], e[2]), 1e-6)
                    top = UP * (c[2] - a[1])
                    rest.append(([np.array([a, [q[0], a[1], q[2]], [q[0], c[2], q[2]], a + top])], n, part[len(part) // 2][0][2]))
                    run, part = 0.0, []
        return rest

    # ------------------------------------------------------------ analysis
    def facades_of(self, b):
        """Merge coplanar wall polygons of one building; each result is a facade."""
        groups = []
        for rings, n, col in b.walls:
            if abs(n[1]) > 0.05:
                continue
            n = np.array([n[0], 0, n[2]]) / np.hypot(n[0], n[2])
            d = float(np.mean(rings[0] @ n))
            for g in groups:
                if g[0] @ n > 0.9995 and abs(g[1] - float(np.mean(rings[0] @ g[0]))) < 0.05:  # measured along the group's direction: far from the origin two directions share a distance by chance
                    g[2].append((rings, col))
                    break
            else:
                groups.append((n, d, [(rings, col)]))
        for n, d, items in groups:
            t = np.array([n[2], 0, -n[0]])
            polys, cols = [], []
            for rings, col in items:
                q = [np.column_stack([r @ t, r[:, 1]]) for r in rings]
                p = Polygon(q[0], q[1:]).buffer(0)
                if p.area > 0.02:
                    polys.append(p)
                    cols.append((p.area, col))
            if not polys:
                continue
            u = unary_union([p.buffer(0.01, join_style="mitre") for p in polys]).buffer(-0.01, join_style="mitre").simplify(0.01)
            have = [(a, c) for a, c in cols if c]
            col = np.average([c for _, c in have], axis=0, weights=[a for a, _ in have]) if have else None
            for p in getattr(u, "geoms", [u]):
                if p.geom_type == "Polygon" and p.area > 0.05:
                    yield Facade(self, b, p, n, t, n * d, col)

    def analyse(self):
        for b in self.buildings:
            if b.kind != "landmark":
                b.walls = self.straighten_curves(b.walls)
            b.facades = list(self.facades_of(b))
            gs = [f.g_mid for f in b.facades if f.grounded]
            b.ground = float(np.median(gs)) if gs else float(b.base)
            num = sorted((f.flat_top, f.L) for f in b.facades if f.grounded and f.flat_top is not None and f.flat_top - b.ground > 1.8)
            if num:
                cum = np.cumsum([l for _, l in num])
                b.eaves = float(num[int(np.searchsorted(cum, cum[-1] / 2))][0])
                if b.id in self.shapes:
                    b.eaves = self.eaves_above_extension(b, num)
            else:
                b.eaves = float(b.top)
            areas = [(Polygon(r[0][:, [0, 2]]).area, np.degrees(np.arccos(min(1, abs(n[1]))))) for r, n in b.roofs]
            b.pitched = sum(a for a, s in areas if 12 < s < 75) > 0.5 * max(sum(a for a, _ in areas), 1e-6)
            b.attached = any(f.party for f in b.facades)
            steep = [(a, s) for a, s in areas if 12 < s < 75]
            b.slope = sum(a * s for a, s in steep) / max(sum(a for a, _ in steep), 1e-6)
            old_town.mark(b, self.old)
            if self.old is not None and b.over.get("old", b.old) != b.old:
                sys.exit(f"{b.id}: \"old\" has no effect, the house is of kind {b.kind} or outside the old town")
        # terraces: attached homes with the same eaves and size share proportions
        parent = list(range(len(self.buildings)))

        def root(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i
        for i, b in enumerate(self.buildings):
            for o in {o for f in b.facades for o in f.party}:
                q = self.buildings[o]
                if q.kind == b.kind == "home" and abs(q.eaves - b.eaves) < 0.35 and abs(q.area - b.area) < 0.35 * b.area:
                    parent[root(i)] = root(o)
        done = set()
        for i, b in enumerate(self.buildings):
            self.choose_material(b)
            if b.kind == "plain" and b.mat == "concrete":  # bridges, ramps: raw concrete, whatever the haze says
                m = float(np.mean(b.wall))
                b.wall = (m * 1.02, m, m * 0.95)
                for f in b.facades:
                    f.col = b.wall
            near = [self.buildings[o] for f in b.facades for o in f.party if o in done]
            kind = b.kind
            for attempt in range(6):
                # most houses of a terrace keep the row's proportions, some were rebuilt since
                own = b.rng.random() < 0.3 or attempt > 2
                b.kind = kind
                choose_style(b, rng_of(f"{b.id}{attempt}" if own else "g" + self.buildings[root(i)].id))
                if not any(self.look_alike(b, o) for o in near):
                    break
            for o in near:  # no two neighbours in the same paint
                if b.height > 18 and abs(b.height - o.height) < 1:
                    continue  # sections of one tower block
                if b.mat == o.mat == "render" and np.abs(np.array(b.wall) - o.wall).max() < 0.05:
                    k = np.array(pick(b.rng, [(1.03, 1.0, 0.90), (0.90, 0.90, 0.91), (1.04, 0.98, 0.93), (0.95, 0.97, 0.90)]))
                    if (c := self.colours.get(b.id)) and "roofs" in c and c.get("ok"):
                        continue  # its colour is known; the dice were thrown, so the rest of the house stays as it was
                    b.wall = tuple(np.clip(np.array(b.wall) * k, 0, 0.95))
                    for f in b.facades:
                        f.col = tuple(np.clip(np.array(f.col) * k, 0, 0.95))
            done.add(i)
            self.choose_front(b)
        self.places()

    def eaves_above_extension(self, b, num):
        """The many short walls of a low extension must not set the eaves of the house: where the registered storeys do not fit
        below them, the next level counts that a fifth of the walls reach and that the storeys fit."""
        seen = self.observed.get(b.id, {}).get("storeys")
        if not seen or (b.eaves - b.ground - 0.5) / seen >= 2.3:
            return b.eaves
        total = sum(l for _, l in num)
        for y in sorted({y for y, _ in num if y > b.eaves + 1}):
            if sum(l for q, l in num if q > y - 0.3) >= 0.2 * total and 2.3 < (y - b.ground - 0.5) / seen < 4.2:
                self.stats["(eaves taken above a low extension)"] += 1
                return y
        return b.eaves

    @staticmethod
    def look_alike(a, b):
        """Same door, frames and window size: too close for next-door neighbours."""
        if a.kind != b.kind or a.kind not in ("house", "townhouse", "block"):
            return False
        s, t = a.st, b.st
        same = [s["door"] == t["door"], s["door_col"] == t["door_col"], s["frame"] == t["frame"], abs(s["w_main"] - t["w_main"]) < 0.2,
                (s["surround"], s["shutters"], s["type"]) == (t["surround"], t["shutters"], t["type"])]
        return sum(same) >= 4

    def choose_material(self, b):
        c, r = self.colours.get(b.id), b.rng
        measured = bool(c and c.get("ok"))
        if measured:
            col = np.array(c["wall"], float)
            grey, spread = col.mean(), (col.max() - col.min()) / max(col.max(), 1e-3)
            warm = col[0] >= col[1] >= col[2]
            hue = colorsys.rgb_to_hsv(*col)[0]
            if warm and hue < 0.095 and spread > 0.15 and grey < 0.70 and b.kind in ("home", "public", "work", "garage", "annex"):
                # brick is washed out in the source: undo it, towards a real brick
                b.mat = "clinker" if grey < 0.50 else "brick"
                b.wall = mix(0.88 * grey * (col / grey) ** 1.25, pick(r, CLINKER if b.mat == "clinker" else BRICK), 0.45)
            else:
                b.mat = "render"
                # blue, violet and strong pink are sky light and haze in the source, not paint
                if not (col[0] >= col[1] - 0.01 and col[1] >= col[2] - 0.01):
                    col = grey + (col - grey) * 0.25
                elif hue < 0.06:
                    col = grey + (col - grey) * 0.6
                lift = 0.55 * float(np.interp(grey, [0.45, 0.62], [0.25, 1])) if b.kind == "home" else 0.3
                b.wall = tuple(np.clip(col * (1 + lift * max(0.90 - grey, 0) / grey), 0, 0.95))
        else:
            if b.kind in ("home", "garage") and r.random() < 0.14:
                b.mat = pick(r, ["brick", "brick", "clinker"])
                b.wall = pick(r, BRICK if b.mat == "brick" else CLINKER)
            else:
                b.mat, b.wall = "render", pick(r, RENDER)
            b.wall = tuple(np.clip(np.array(b.wall) * r.uniform(0.92, 1.03), 0, 1))
        old_town.paint(b, c)
        if b.kind == "plain" and b.fn.startswith("5"):
            b.mat, b.wall = "concrete", (0.70, 0.67, 0.61) if b.fn.startswith("51009") else (0.62, 0.62, 0.60)
        if b.fn == "31001_3031":  # Schloss: the sunlit fronts are burnt out in the source
            b.mat, b.wall, measured = "render", (0.90, 0.74, 0.69), False
        if "material" in b.over:
            b.mat = b.over["material"]
        if "colour" in b.over:
            b.wall, measured = tuple(b.over["colour"]), False
        # walls of one house differ a little; big jumps in the source are shade, not paint
        for f in b.facades:
            f.col = b.wall
            if measured and f.src is not None and b.mat == "render":
                ratio = np.clip(np.asarray(f.src) / np.maximum(c["wall"], 0.05), 0.88, 1.10)
                f.col = tuple(np.clip(np.array(b.wall) * (0.5 + 0.5 * ratio), 0, 0.95))
                if "roofs" in c:  # read wall by wall, the light already taken out: a white front with a pink back stays that
                    f.col = tuple(np.clip(np.array(b.wall) * np.clip(np.asarray(f.src) / np.maximum(c["wall"], 0.05), 0.6, 1.6), 0, 0.95))

    def choose_front(self, b):
        """The wall with the best mix of near street, facing it, being free and wide enough."""
        best = 1e9
        for f in b.facades:
            if not f.grounded or f.L < 1.9 or f.free_share < 0.35:
                continue
            m = f.point(f.free_mid, 0, 1.0)
            cost = max(0.0, 5 - f.L) * 1.5 + (1 - f.free_share) * 6
            if self.road_tree is not None:
                p, c2 = Point(m[0], m[2]), 80.0
                for i in self.road_tree.query(p.buffer(70)):
                    q = self.roads[i].interpolate(self.roads[i].project(p))
                    v = np.array([q.x - m[0], q.y - m[2]])
                    d = np.hypot(*v)
                    facing = (v @ f.n[[0, 2]]) / max(d, 0.1)
                    c2 = min(c2, d + self.road_cost[i] + (0 if facing > 0.75 else 14 if facing > 0.35 else 45))
                cost += c2
            else:
                cost += 40 - min(f.L, 20) - 6 * f.open_dist
            if b.kind == "garage":
                deep = b.area / max(f.L, 0.1)
                cost += (0 if f.L < 3.6 or 4.5 < deep < 8 else 25) + (0 if f.open_dist > 3.5 else 40)
                out = [self.surface_at(*f.point(f.free_mid, 0, d)[[0, 2]]) for d in (2.0, 3.5)]
                cost += 6 * sum(c in (4, 5, 6) for c in out)  # cars do not leave over the lawn
            if cost < best:
                best, b.front = cost, f
        for f in b.facades:
            c = f.n @ b.front.n if b.front else 0
            f.role = "front" if c > 0.7 else "back" if c < -0.7 else "side"

    def places(self):
        tree = STRtree([b.foot for b in self.buildings])
        for x, z in self.entrances:
            for i in tree.query(Point(x, z).buffer(1.5)):
                if self.buildings[i].foot.boundary.distance(Point(x, z)) < 1.5:
                    self.buildings[i].entr.append((x, z))
                    break
        food = ("restaurant", "cafe", "fast_food", "pharmacy", "bank", "bar", "pub", "post_office", "driving_school")
        for x, z, group, typ in self.pois:
            for i in tree.query(Point(x, z).buffer(1.0)):
                b = self.buildings[i]
                if b.area >= 40 and b.foot.distance(Point(x, z)) < 1.0 and (group == "shop" or typ in (old_town.TRADE_KINDS if b.old else food)):
                    b.shop = typ
                    break
        old_town.trades(self)

    # ------------------------------------------------------------ output helpers
    def cell(self, b, x, z):
        cx = int(np.clip((x - b.tx0) // CHUNK, 0, NCH - 1))
        cz = int(np.clip((z - b.tz0) // CHUNK, 0, NCH - 1))
        return b.tile, f"{cx}{cz}"

    def put(self, b, part, pos, n, w=0.0, h=0.0, d=0.0, p=0.0, tint1=None, tint2=(1, 1, 1), seed=None, flags=0):
        def rgba(c):
            return (*[round(float(np.clip(v, 0, 1)) * 255) for v in c], 255)
        if max(w, h, d) > 65:  # more than the record can hold: a fault of the model
            log(f"  part left out: {part} of {max(w, h, d):.0f} m at {b.id}")
            return
        self.inst[self.cell(b, pos[0], pos[2])].append((
            pos[0], pos[1], pos[2], round(float(np.arctan2(n[0], n[2])) * 10000), PART_ID[part], int(b.rng.integers(256)) if seed is None else seed,
            round(w * 1000), round(h * 1000), round(d * 1000), round(float(np.clip(p, 0, 1)) * 255), flags,
            rgba(b.wall if tint1 is None else tint1), rgba(tint2)))
        self.stats[part] += 1

    def quads(self, b, mat, quads, col, far=False):
        """quads: list of (4 corner points, normal). Texture coordinates run along the first edge."""
        for q, n in quads:
            q = np.asarray(q, float)
            c = np.cross(q[2] - q[0], q[3] - q[1])
            if np.linalg.norm(c) < 1e-9:
                continue
            idx = [(0, 1, 2), (0, 2, 3)] if c @ n > 0 else [(0, 2, 1), (0, 3, 2)]
            e = q[1] - q[0]
            le = np.linalg.norm(e)
            e = e / le if le > 1e-6 else np.array([1.0, 0, 0])
            uv = np.column_stack([(q - q[0]) @ e, q[:, 1] - b.ground if abs(n[1]) < 0.5 else (q - q[0]) @ np.cross(n, e)])
            key = self.cell(b, q[:, 0].mean(), q[:, 2].mean())
            self.near[(*key, mat)].add(q, n, uv, idx, col)
            if far:
                self.far[(*key, "far")].add(q, n, uv * 0, idx, col)

    def strip(self, f, u0, u1, y0, y1, proud, col, mat="trim"):
        """A band standing `proud` of a facade: plinth, cornice, string course."""
        P = f.point
        q = [([P(u0, y0, proud), P(u1, y0, proud), P(u1, y1, proud), P(u0, y1, proud)], f.n),
             ([P(u0, y1, proud), P(u1, y1, proud), P(u1, y1, 0), P(u0, y1, 0)], UP),
             ([P(u0, y0, 0), P(u0, y0, proud), P(u0, y1, proud), P(u0, y1, 0)], -f.t),
             ([P(u1, y0, proud), P(u1, y0, 0), P(u1, y1, 0), P(u1, y1, proud)], f.t)]
        if y0 > f.b.ground + 0.5:
            q.append(([P(u0, y0, 0), P(u1, y0, 0), P(u1, y0, proud), P(u0, y0, proud)], -UP))
        self.quads(f.b, mat, q, col)

    # ------------------------------------------------------------ one building
    def build(self, b):
        s = b.st
        if b.kind == "canopy":
            return self.build_canopy(b)
        if b.kind == "booth":
            return old_town.booth(self, b)
        s["floor0"] = b.ground + s["raise"]
        if b.id in self.observed:
            self.layout_twice(b)
        else:
            self.storeys(b)
        for f in b.facades:
            if f.hidden:
                self.stats["(hidden walls dropped)"] += 1
                continue
            if b.id not in self.observed:
                f.layout()
            f.emit()
        self.build_roofs(b)
        old_town.gables(self, b)
        if b.id in self.observed:
            for e in self.notes.get(b.id, {}).get("extras", []):
                self.build_extra(b, b.facades[e["wall"]], e)

    # OBSERVED FACADES: OWNER'S NOTES ---------------------------------------------------------
    def roof_at(self, b, p):
        """Height of the building's own roof above a point."""
        hits = [(r[0][0] @ n - n[0] * p[0] - n[2] * p[2]) / n[1] for r, n in b.roofs if abs(n[1]) > 0.1 and Polygon(np.asarray(r[0])[:, [0, 2]]).buffer(0.02).contains(Point(p[0], p[2]))]
        return max(hits) if hits else -999.0

    def build_extra(self, b, f, e):
        """One feature the state's model lacks: a band of panels or brick, a bay, a box dormer, a small gable.
        u, w along the wall and y above the ground in front of it, as in the readings."""
        u0, u1 = f.u0 + e["u"] - e["w"] / 2, f.u0 + e["u"] + e["w"] / 2
        y0, y1, col, P = f.g_mid + e["y"], f.g_mid + e["y"] + e["h"], tuple(e["colour"]), f.point
        self.stats[f"(owner's notes: {e['type']})"] += 1

        def sheet(a0, a1, b0, b1, out, mat, holes, far):
            us = sorted({a0, a1, *(v for h in holes for v in h[:2] if a0 < v < a1)})
            for l, r in zip(us, us[1:]):
                over = sorted(h[2:] for h in holes if h[0] < (l + r) / 2 < h[1])
                edges = [b0, *(min(max(v, b0), b1) for h in over for v in h), b1]
                for lo, hi in zip(edges[::2], edges[1::2]):
                    if hi - lo > 0.01:
                        self.quads(b, mat, [([P(l, lo, out), P(r, lo, out), P(r, hi, out), P(l, hi, out)], f.n)], col, far=far)

        def windows(out):
            holes = []
            for wu, wy, w, h in e.get("windows", []):
                c, a = f.u0 + wu, f.g_mid + wy
                self.put(b, "win3" if w > 1.9 else "win2" if w > 1.2 else "win1", P(c, a, out), f.n, w, h, tint1=col, tint2=(0.93, 0.93, 0.92))
                holes.append((c - w / 2, c + w / 2, a, a + h))
            return holes

        def back(u, y, d):
            """Depth at which a level line running into the roof disappears in it."""
            last = -999.0
            while d < 9 and last < (now := self.roof_at(b, P(u, 0, -d))) < y:
                last, d = now, d + 0.1
            return d

        if e["type"] == "band":
            sheet(u0, u1, y0, y1, 0.035, e.get("material", "trim"), f.cuts, True)
        elif e["type"] == "bay":
            d = e["depth"]
            sheet(u0, u1, y0, y1, d, b.mat, windows(d), True)
            self.quads(b, b.mat, [([P(u0, y0, 0), P(u0, y0, d), P(u0, y1, d), P(u0, y1, 0)], -f.t), ([P(u1, y0, d), P(u1, y0, 0), P(u1, y1, 0), P(u1, y1, d)], f.t)], col, far=True)
            self.quads(b, "trim", [([P(u0 - 0.08, y1, d + 0.08), P(u1 + 0.08, y1, d + 0.08), P(u1 + 0.08, y1 + 0.05, 0), P(u0 - 0.08, y1 + 0.05, 0)], UP)], (0.42, 0.43, 0.44), far=True)
        elif e["type"] == "dormer":
            d = e["depth"]
            low = min(self.roof_at(b, P(u, 0, -d - 0.05)) for u in (u0, u1)) - 0.1
            z = back((u0 + u1) / 2, y1, d)
            sheet(u0, u1, max(low, y0), y1, -d, "trim", windows(-d), True)
            for u, n in ((u0, -f.t), (u1, f.t)):
                self.quads(b, "trim", [([P(u, low, -d), P(u, y1, -z), P(u, y1, -z), P(u, y1, -d)], n)], col, far=True)
            lip, dark = 0.12, tuple(0.72 * v for v in col)
            self.quads(b, "trim", [([P(u0 - lip, y1, -d + lip), P(u1 + lip, y1, -d + lip), P(u1 + lip, y1 + 0.08, -z - 0.1), P(u0 - lip, y1 + 0.08, -z - 0.1)], UP),
                                   ([P(u0 - lip, y1 - 0.14, -d + lip), P(u1 + lip, y1 - 0.14, -d + lip), P(u1 + lip, y1, -d + lip), P(u0 - lip, y1, -d + lip)], f.n)], dark, far=True)
        elif e["type"] == "gable":
            c, top, o = (u0 + u1) / 2, y1 + e["w"] / 2 * e["rise"], 0.02
            sheet(u0, u1, y0, y1, o, b.mat, windows(o), True)
            self.quads(b, b.mat, [([P(u0, y1, o), P(c, y1, o), P(u1, y1, o), P(c, top, o)], f.n)], col, far=True)
            ze, zt, lip = back(c, y1, 0.05), back(c, top, 0.05), 0.2
            for u, sg in ((u0, -1), (u1, 1)):
                self.quads(b, b.mat, [([P(u, y0, o), P(u, y1, -ze), P(u, y1, -ze), P(u, y1, o)], f.t * sg)], col, far=True)
                out, drop = u + sg * lip, lip * e["rise"]
                n = np.cross(P(c, top, 0) - P(out, y1 - drop, 0), f.n)
                n = n / np.linalg.norm(n)
                self.quads(b, "tiles", [([P(out, y1 - drop + 0.06, lip), P(c, top + 0.06, lip), P(c, top + 0.06, -zt), P(out, y1 - drop + 0.06, -ze)], n if n[1] > 0 else -n)], tuple(b.over.get("roof", (0.3, 0.27, 0.26))), far=True)

    def storeys(self, b, seen=None):
        s, room, usual = b.st, b.eaves - b.st["floor0"], b.st["storey"]
        s["n"] = max(1, int(round(room / s["storey"])))
        if seen:  # OBSERVED FACADES: official number of storeys
            s["n"], s["storey"] = seen, room / seen
        if "storeys" in b.over:
            s["n"], s["storey"] = b.over["storeys"], room / b.over["storeys"]
        s["sh"] = float(np.clip(room / s["n"], s["storey"] * 0.88, s["storey"] * 1.10))
        if seen and b.id in self.shapes and not b.old:  # a parapet or a set-back storey makes the wall higher, not the storeys
            s["sh"] = min(s["sh"], usual * 1.05)
        head = s["sh"] - 0.28 - s["sill"]
        s["win_h"] = min(s["win_h"], head) if head > 0.9 else 1.0

    # OBSERVED FACADES ------------------------------------------------------------------------
    def layout_twice(self, b):
        """First the invented house, into the bin, only to learn where its dice stood at each wall. Then the real one, with
        the dice put back at each wall: everything photographs do not contradict (bins, frames, roof, chimneys) stays as it was."""
        state = lambda: b.rng.bit_generator.state  # noqa: E731
        walls, st, keep = [f for f in b.facades if not f.hidden], dict(b.st), (self.near, self.far, self.inst, self.stats)
        self.near, self.far, self.inst, self.stats = defaultdict(Buf), defaultdict(Buf), defaultdict(list), Counter()
        self.storeys(b)
        b.invented, invented_n = True, b.st["n"]
        for f in walls:
            f.dice = state()
            f.layout()
            f.old_doors, f.old_shop, f.holes, f.cuts, f.zones = f.done_doors, f.done_shop, [], [], []
        after, b.invented = state(), False
        self.near, self.far, self.inst, self.stats = keep
        b.st = st
        look = self.observed.get(b.id, {}) if b.over.get("observed", True) else {}
        if b.kind in MAIN and not b.part:
            self.stats["(main buildings)"] += 1
        self.storeys(b, self.official_storeys(b, look.get("storeys"), invented_n))
        if "material" in look and b.kind not in ("landmark", "plain", "canopy"):
            self.repaint(b, look)
        self.plan_doors(b, walls)
        for f in walls:
            b.rng.bit_generator.state = f.dice
            f.layout()
        b.rng.bit_generator.state = after

    def official_storeys(self, b, seen, invented_n):
        """The register counts storeys, the shape gives the wall height: the number to divide the wall by, or None."""
        if b.kind not in MAIN or b.part or not seen:
            self.stats["(storeys: no official number)"] += b.kind in MAIN and not b.part
            return None
        room = b.eaves - b.st["floor0"]
        if "storeys" in b.over:
            why = "set by hand"
        elif b.id in self.shapes and not b.old and room / seen > 3.7 and 2.6 < room / (seen + 1) < 3.5:
            seen, why = seen + 1, "official number, a set-back storey on top"
        elif 2.3 < room / seen < 4.6:
            why = "official number, same as invented" if seen == invented_n else "official number, invented was wrong"
        elif seen > 1 and b.pitched and 2.3 < room / (seen - 1) < 4.6:
            seen, why = seen - 1, "official number, top storey lies in the roof"
        else:
            seen, why = None, "official number does not fit the wall height"
        self.stats[f"(storeys: {why})"] += 1
        return seen

    def repaint(self, b, look):
        old, b.first_mat = b.wall, b.mat
        if "material" not in b.over:
            b.mat = look["material"]
        if "colour" not in b.over and b.mat == look["material"]:
            r = rng_of(b.id + "paint")
            b.wall = tuple(float(v) for v in np.clip(np.array(look["colour"]) * r.uniform(0.975, 1.02), 0, 0.95))
            self.stats[f"(colour from the city model: {b.mat})"] += 1
        if b.mat != "render":
            b.st["surround"] = b.st["shutters"] = False
        for f in b.facades:  # shades between the walls of one house stay
            shade = np.array(f.col) / np.maximum(old, 0.05) if b.mat == "render" else 1.0
            f.col = tuple(float(v) for v in np.clip(np.array(b.wall) * np.clip(shade, 0.92, 1.06), 0, 0.95))

    def plan_doors(self, b, walls):
        """Every main building keeps an entrance: the observed one, else the invented one in a gap of the observed windows."""
        for f in walls:
            f.plan, f.tight, f.drop, f.cut = None, False, set(), None
        obs = [f for f in walls if f.observation()]
        if not obs or b.part or b.kind not in MAIN:
            return
        for f in obs:
            f.plan = []
        count = lambda why: self.stats.update([f"(entrance: {why})"])  # noqa: E731
        seen = []
        for f in obs:
            for u in f.openings_of("door") if f.grounded else []:
                near = [v for v in f.door_spots(0.6, seen=True) if abs(v - u) < 1.2]  # porches hide the exact place: clear of the windows
                f.plan += [u] if f.room(u) > 0.6 and f.door_ok(u, 0.95, seen=True) else [min(near, key=lambda v: abs(v - u))] if near else [u] if f.door_ok(u, 0.95, seen=True) else []
            seen += f.plan
        if seen:
            if b.front is not None and b.front.plan is None and not b.entr:
                b.front.plan = []  # the invented one would be a second front door
            return count("observed")
        for f in obs:
            f.plan = [u for u in f.mapped_doors() if f.grounded and f.room(u) > 0.62 and f.door_ok(u, 0.95, seen=True)]
        if any(f.plan for f in obs):
            return count("surveyed in the map")
        front = b.front if b.front in walls else None
        if any(f.old_doors for f in walls if f not in obs):
            return count("as before, on a wall that was not read")
        wish = front.old_doors if front else []
        if front is not None:
            for tight in (False, True):
                spots = front.door_spots(0.62 if tight else 1.05)
                if spots:
                    many = b.kind in ("block", "public", "work")
                    front.tight = tight
                    if wish and many:
                        front.plan = sorted({min(spots, key=lambda u: abs(u - w)) for w in wish})
                        front.plan = [u for i, u in enumerate(front.plan) if i == 0 or u - front.plan[i - 1] > 4]
                    else:
                        front.plan = [max(spots, key=lambda u: (round(min(front.room(u), 2.0), 1), -abs(u - wish[0]) if wish else 0))]
                    return count("invented, in a narrow gap of the observed windows" if tight else "invented, in a gap of the observed windows")
            if not front.observation():
                return count("as before: none fits on the unread front")
            for guess in (True, False):  # no gap: a guessed window gives way first, then the outermost at ground level
                low = [i for i, p in enumerate(front.observation()["openings"]) if p["type"] in ("window", "balcony") and p["y"] < 2.4 and bool(p.get("guess")) == guess]
                ends = sorted(low, key=lambda i: min(front.observation()["openings"][i]["u"], front.L - front.observation()["openings"][i]["u"]))
                if not guess:  # better a real gap on another free wall
                    for f in sorted((f for f in walls if f is not front and f.grounded and f.L > 2), key=lambda f: ("side", "front", "back").index(f.role)):
                        spots = f.door_spots(0.62) if f.observation() else [u for u in (f.free_mid,) if f.door_ok(u, 0.95)]
                        if spots:
                            f.plan, f.tight = [max(spots, key=lambda u: round(f.room(u), 1))], True
                            return count("invented, on another wall")
                for i in ends:
                    front.drop = {i}
                    spots = front.door_spots(0.62)
                    if spots:
                        o = front.observation()["openings"][i]
                        front.plan, front.tight = [min(spots, key=lambda u: abs(u - front.u0 - o["u"]))], True
                        return count("invented, in place of a guessed window" if guess else "invented, in place of an outer window")
                front.drop = set()
            panes = [(p["w"], i, side) for i, p in enumerate(front.observation()["openings"]) if p["type"] == "shop" and p["w"] >= 2.2 for side in (-1, 1)]
            for _, i, side in sorted(panes, reverse=True):  # a closed shop front: the shop door takes one end of a pane
                front.cut = (i, side)
                spots = front.door_spots(0.62)
                if spots:
                    end = front.u0 + front.observation()["openings"][i]["u"] + side * front.observation()["openings"][i]["w"] / 2
                    front.plan, front.tight = [min(spots, key=lambda u: abs(u - end))], True
                    return count("invented, at the end of a shop pane")
            front.cut = None
        count("none, and none before either" if not any(f.old_doors for f in walls) else "none: walls blocked")

    def build_canopy(self, b):
        """Carports and canopies: a slab on posts instead of a solid block."""
        for rings, n in b.roofs:
            if abs(n[1]) < 0.3:
                continue
            col = (0.55, 0.55, 0.54)
            pts, idx = triangulate(rings, n)
            key = self.cell(b, *pts[:, [0, 2]].mean(0))
            uv = pts[:, [0, 2]] - pts[:, [0, 2]].min(0)
            self.near[(*key, "bitumen")].add(pts, n, uv, idx, (0.42, 0.42, 0.41))
            self.far[(*key, "far")].add(pts, n, uv * 0, idx, (0.42, 0.42, 0.41))
            self.near[(*key, "trim")].add(pts - UP * 0.2, -n, uv, idx[:, ::-1], col)
            r = rings[0]
            c = r.mean(0)
            for p, q in zip(r, np.roll(r, -1, 0)):
                m = np.cross(UP, q - p)
                if np.linalg.norm(m) < 0.05:
                    continue
                m = m / np.linalg.norm(m)
                self.quads(b, "trim", [([p - UP * 0.2, q - UP * 0.2, q, p], m if m @ (p - c) > 0 else -m)], col, far=True)
            rect = Polygon(r[:, [0, 2]]).minimum_rotated_rectangle
            if rect.geom_type != "Polygon":
                continue
            corners = np.array(rect.exterior.coords)[:4]
            for xz in corners:
                v = corners.mean(0) - xz
                x, z = xz + v / max(np.hypot(*v), 0.1) * 0.25
                g = float(self.ground(x, z))
                top = (r[0] @ n - n[0] * x - n[2] * z) / n[1] - 0.15
                th = 0.11 if top - g < 3.5 else 0.22
                if self.hm.at(x, z) < -100 and top - g > 0.5:
                    self.put(b, "post", (x, g, z), (0, 0, 1), th, top - g, th, tint2=(0.42, 0.40, 0.37))

    # ------------------------------------------------------------ roofs
    def split_ring(self, r, hole, pi, A, D, DD, owner):
        """Cut every roof edge where its neighbour changes.
        State 0 = open edge, 1 = shared with another roof face, 2 = against a neighbour."""
        seq = []
        ccw = np.sum(r[:, 0] * np.roll(r[:, 2], -1) - np.roll(r[:, 0], -1) * r[:, 2]) * (-1 if hole else 1)
        for i in range(len(r)):
            p, q = r[i], r[(i + 1) % len(r)]
            e = q - p
            lh = np.hypot(e[0], e[2])
            if lh < 0.02:
                continue
            out = np.array([e[2], 0, -e[0]]) / lh * (1 if ccw > 0 else -1)
            k = max(1, int(lh / 0.5))
            m = p + np.outer((np.arange(k) + 0.5) / k, e)
            w = m[:, None, :] - A[None]
            tt = np.clip((w * D[None]).sum(2) / DD, 0, 1)
            dist = np.linalg.norm(w - tt[..., None] * D[None], axis=2)
            dist[:, owner == pi] = 9
            mo = m + out * 0.45
            state = np.where(dist.min(1) < 0.07, 1, np.where(self.hm.at(mo[:, 0], mo[:, 2]) > m[:, 1] - 0.35, 2, 0))
            a = 0
            for j in range(1, k + 1):
                if j == k or state[j] != state[a]:
                    seq.append((p + e * (a / k), p + e * (j / k), out, int(state[a])))
                    a = j
        return seq

    @staticmethod
    def offset_ring(seq, od):
        """Push every edge out by its own overhang; corners meet where the moved edges cross."""
        m = len(seq)
        nr, starts, ends = [], [None] * m, [None] * m
        for i in range(m):
            h = (i - 1) % m
            v, n1, n2, d1, d2 = seq[i][0], seq[h][2], seq[i][2], od[h], od[i]
            cr = n1[0] * n2[2] - n1[2] * n2[0]
            if abs(cr) > 0.2:
                x, z = (d1 * n2[2] - d2 * n1[2]) / cr, (n1[0] * d2 - n2[0] * d1) / cr
                if np.hypot(x, z) < 3 * max(d1, d2) + 0.01:
                    starts[i] = ends[h] = v + np.array([x, 0, z])
                    nr.append(starts[i])
                    continue
            ends[h], starts[i] = v + n1 * d1, v + n2 * d2
            nr.append(ends[h])
            if np.linalg.norm(ends[h] - starts[i]) > 0.01:
                nr.append(starts[i])
        return nr, starts, ends

    def build_roofs(self, b):
        s, polys = b.st, b.roofs
        if not polys:
            return
        edges = [(r[i], r[(i + 1) % len(r)], pi) for pi, (rings, _) in enumerate(polys) for r in rings for i in range(len(r))]
        A = np.array([e[0] for e in edges])
        D = np.array([e[1] for e in edges]) - A
        DD = np.maximum((D * D).sum(1), 1e-9)
        owner = np.array([e[2] for e in edges])
        tile_col = tuple(b.over["roof"]) if "roof" in b.over else self.roof_colour(b, polys)
        ridges = set()
        flat_h = {"house": 0.18, "block": 0.35, "public": 0.35, "work": 0.35, "hall": 0.35, "landmark": 0.35, "townhouse": 0.35}.get(b.kind, 0) if b.height > 3.6 else 0
        gut = pick(b.rng, [(0.55, 0.57, 0.58), (0.55, 0.57, 0.58), (0.42, 0.33, 0.28), (0.40, 0.42, 0.44)])
        trim = pick(b.rng, [(0.88, 0.88, 0.86), (0.86, 0.85, 0.82), (0.36, 0.24, 0.16), (0.42, 0.42, 0.42)])
        for pi, (rings, n) in enumerate(polys):
            slope = np.degrees(np.arccos(np.clip(abs(n[1]), 0, 1)))
            key = self.cell(b, *rings[0][:, [0, 2]].mean(0))
            if slope > 85:
                pts, idx = triangulate(rings, n)
                if len(idx):
                    self.near[(*key, b.mat)].add(pts, n, np.zeros((len(pts), 2)), idx, b.wall)
                    self.far[(*key, "far")].add(pts, n, np.zeros((len(pts), 2)), idx, b.wall)
                continue
            n = n if n[1] > 0 else -n
            o0 = rings[0][0] @ n

            def plane(x, z, n=n, o0=o0):
                return (o0 - n[0] * x - n[2] * z) / n[1]
            flat, tiled = slope < 4, slope >= 14 and b.kind != "plain"
            area = Polygon(rings[0][:, [0, 2]]).area
            y_low = rings[0][:, 1].min()
            small = area < 14 or y_low > b.eaves + 0.8  # dormers, porches
            new_rings, outer = [], []
            for ri, r in enumerate(rings):
                seq = self.split_ring(r, ri > 0, pi, A, D, DD, owner)
                if len(seq) < 3:
                    new_rings.append(r)
                    continue
                od = []
                for p, q, _, st in seq:
                    if st:
                        d = 0.0
                    elif flat:
                        d = 0.0 if flat_h else 0.05
                    else:
                        d = s["eave"] if abs(p[1] - q[1]) < 0.12 * np.linalg.norm(q - p) else s["verge"]
                        d = min(d, 0.16 if small else 9, 0.35 if slope > 48 else 9, 0.12 if slope > 62 else 9)
                    od.append(d)
                nr, starts, ends = self.offset_ring(seq, od)
                nr = np.array(nr)
                nr[:, 1] = plane(nr[:, 0], nr[:, 2])
                new_rings.append(nr)
                for i in range(len(seq)):
                    a, c = starts[i].copy(), ends[i].copy()
                    a[1], c[1] = plane(a[0], a[2]), plane(c[0], c[2])
                    outer.append((a, c, seq[i], od[i]))
            pts, idx = triangulate(new_rings, n)
            if len(idx) == 0:
                continue
            hdir = np.array([1.0, 0, 0]) if flat else np.cross(UP, n) / np.linalg.norm(np.cross(UP, n))
            sdir = np.cross(n, hdir)  # up the slope
            uv = np.column_stack([pts @ hdir, pts @ sdir])
            uv -= uv.min(0)
            mat = "tiles" if tiled else "gravel" if flat and area > 60 and b.kind not in ("garage", "annex", "shed") else "bitumen" if b.kind != "plain" else "concrete"
            if b.kind == "landmark" and tiled:
                mat = "slate"
            col = tile_col if tiled else b.wall if b.kind == "plain" else self.flat_colour(b, rings, pi)
            self.near[(*key, mat)].add(pts, n, uv, idx, col)
            self.far[(*key, "far")].add(pts, n, uv * 0, idx, col)
            for a, c, (p, q, out, st), d in outer:
                if np.linalg.norm(c - a) < 0.05:
                    continue
                if st == 0 and flat and flat_h:
                    self.parapet(b, p, q, out, flat_h, gut)
                elif st == 0:
                    self.roof_edge(b, a, c, p, q, out, d, n, plane, slope, small, trim, gut, tile_col)
                elif st == 1 and tiled:
                    self.ridge(b, p, q, out, mix(tile_col, (0.1, 0.1, 0.1), 0.12), ridges, "slate" if b.kind == "landmark" else "tiles")
            if tiled and not small and b.kind in ("house", "block", "townhouse") and not old_town.dormers(self, b, rings[0], n, plane, slope, hdir, y_low, col):
                self.roof_extras(b, rings[0], n, plane, slope, hdir, y_low)
        if b.pitched and not b.part and b.kind in ("house", "block", "townhouse"):
            self.chimneys(b, max(r[:, 1].max() for rings, _ in polys for r in rings))

    def parapet(self, b, p, q, out, h, cap_col):
        """Raised rim of a flat roof with a sheet-metal cap."""
        up, cap, o, back = UP * h, UP * 0.035, out * 0.03, out * 0.24
        self.quads(b, b.mat, [([p, q, q + up, p + up], out)], b.wall, far=True)
        self.quads(b, "trim", [([p - back, q - back, q - back + up, p - back + up], -out)], mix(b.wall, (0.5, 0.5, 0.5), 0.4))
        self.quads(b, "trim", [([p + up + cap + o, q + up + cap + o, q - back + up + cap, p - back + up + cap], UP),
                               ([p + up - cap + o, q + up - cap + o, q + up + cap + o, p + up + cap + o], out)], cap_col)

    def roof_edge(self, b, a, c, p, q, out, d, n, plane, slope, small, trim, gut, tile_col):
        """Fascia, soffit, gutter and downpipe along an open roof edge."""
        ln = np.linalg.norm(c - a)
        level = abs(a[1] - c[1]) < 0.12 * ln
        flat = slope < 4
        t = UP * (0.16 if flat else 0.10 if level else 0.20)
        fc = gut if flat else trim
        if slope >= 14 and not level and b.kind != "house":
            fc = mix(tile_col, (0.2, 0.2, 0.2), 0.3)
        qs = [([a - t, c - t, c, a], out)]
        if d > 0.08:  # underside, back to the wall
            p2, q2 = p - out * 0.02, q - out * 0.02
            qs.append(([a - t, c - t, np.array([q2[0], plane(q2[0], q2[2]), q2[2]]) - t, np.array([p2[0], plane(p2[0], p2[2]), p2[2]]) - t], -n))
        self.quads(b, "trim", qs, fc, far=not level or flat)
        if level and slope > 7 and ln > 0.8 and d > 0.1:
            k = int(np.ceil(ln / 60))  # a record holds 65.5 m at most: long halls get several pieces
            for i in range(k):
                self.put(b, "gutter", a + (c - a) * (i + 0.5) / k, out, ln / k, tint2=gut)
            if not small and ln > 2.0 and p[1] > b.ground + 1.8:
                self.downpipe(b, p, q, out, d, gut, max(0.0, float(p[1] - a[1])))

    def ridge(self, b, p, q, out, col, done, mat):
        """Cap tiles where two faces fall away from a shared edge."""
        key = (*np.round(np.minimum(p, q), 1), *np.round(np.maximum(p, q), 1))
        mid = (p + q) / 2
        side = [float(self.hm.at(mid[0] + g * out[0] * 0.5, mid[2] + g * out[2] * 0.5)) for g in (1, -1)]
        if key in done or max(side) > mid[1] - 0.10 or min(side) < -100:
            return
        done.add(key)
        w, top, dn = out * 0.13, UP * 0.07, UP * 0.05
        a = [p - w - dn, p - w * 0.45 + top, p + w * 0.45 + top, p + w - dn]
        c = [x + (q - p) for x in a]
        self.quads(b, mat, [([a[0], c[0], c[1], a[1]], -out * 0.8 + UP * 0.6), ([a[1], c[1], c[2], a[2]], UP), ([a[2], c[2], c[3], a[3]], out * 0.8 + UP * 0.6)], col)

    def downpipe(self, b, p, q, out, d, col, fall):
        """fall: how much lower the gutter hangs than the top of the wall."""
        e = (q - p) / np.linalg.norm(q - p)
        ends = [p + e * 0.16, q - e * 0.16]
        if b.rng.random() < 0.5:
            ends.reverse()
        for w in ends:
            o, i = w + out * 0.4, w - out * 0.35
            low = float(self.hm.at(o[0], o[2]))
            foot = max(low, float(self.ground(o[0], o[2])))
            # it must run down this building's own wall, not hang in front of a recess
            if w[1] - foot < 1.8 or self.hm.at(i[0], i[2]) < w[1] - 0.6:
                continue
            self.put(b, "downpipe", (w[0], foot, w[2]), out, 0.1, w[1] - fall - foot, d, tint2=col)
            return

    def roof_colour(self, b, polys):
        """Tile colour: read from the city's model, or from the aerial photo: the best-lit slope, pulled to real tile colours."""
        read = self.colours.get(b.id) or {}
        if "roofs" in read and "roof" in read:
            self.stats["(roof colour from the city model)"] += 1
            return tuple(np.clip(np.array(read["roof"]) * b.rng.uniform(0.97, 1.03), 0.05, 0.9))
        best = None
        for rings, n in polys:
            if not 0.25 < abs(n[1]) < 0.985:
                continue
            g = Polygon(rings[0][:, [0, 2]]).buffer(-0.35)
            if g.is_empty or g.geom_type != "Polygon" or g.area < 3:
                continue
            c = self.photo_colour(g)
            if c is not None and (best is None or c.sum() > best.sum()):
                best = c
        if best is None:
            return pick(b.rng, [(0.28, 0.28, 0.29), (0.38, 0.31, 0.28), (0.40, 0.38, 0.37)])
        c = np.clip(best * np.array([1.04, 1.0, 0.95]), 0, 1)  # the 2025 photo has a blue haze
        v, warm = c.max(), c[0] - c[2]
        t = (0.56, 0.32, 0.24) if warm > 0.16 else (0.37, 0.29, 0.26) if warm > 0.075 else (0.23, 0.24, 0.26) if v < 0.45 else (0.33, 0.32, 0.32)
        k = float(np.clip(v / 0.55, 0.8, 1.2)) * b.rng.uniform(0.94, 1.06)
        return tuple(np.clip(np.array(mix(t, c * 0.75, 0.3)) * k, 0.05, 0.9))

    def flat_colour(self, b, rings, i=None):
        read = (self.colours.get(b.id) or {}).get("roofs") or []
        if i is not None and i < len(read) and read[i]:
            return tuple(np.clip(read[i], 0.16, 0.8))
        g = Polygon(rings[0][:, [0, 2]]).buffer(-0.4)
        c = self.photo_colour(g) if not g.is_empty and g.geom_type == "Polygon" else None
        if c is None:
            return (0.42, 0.42, 0.41)
        return mix(np.clip(c * np.array([1.05, 1.0, 0.95]), 0.16, 0.8), (0.45, 0.45, 0.44), 0.35)

    def roof_extras(self, b, ring_, n, plane, slope, hdir, y_low):
        """Roof windows and solar panels, only where they fit fully on the slope."""
        g, r = Polygon(ring_[:, [0, 2]]), b.rng
        if not 22 < slope < 58 or g.area < 18:
            return
        q = r.random()
        if q < 0.40:
            part, w, h, cols, rows, gap = "roofwin", 0.78, 1.18, int(r.integers(1, 4)), 1, 1.6
        elif q < 0.50:
            part, w, h, cols, rows, gap = "solar", 1.05, 1.72, int(r.integers(3, 7)), 2, 0.02
        else:
            return
        run = np.hypot(n[0], n[2])
        down = np.array([n[0], 0, n[2]]) / run  # horizontal, down the slope
        c = np.array(g.representative_point().coords[0])
        y_c = y_low + (ring_[:, 1].max() - y_low) * (0.5 if part == "solar" else r.uniform(0.42, 0.58))
        c = c + down[[0, 2]] * (plane(*c) - y_c) / (run / n[1])
        inside = g.buffer(-0.55)
        for i in range(cols):
            for j in range(rows):
                p = np.array([c[0], 0, c[1]]) + hdir * (i - (cols - 1) / 2) * (w + gap) - down * (j - rows / 2) * (h + 0.02) * n[1]
                cs = [p + hdir * sx * w / 2 - down * sy * h * n[1] for sx in (-1, 1) for sy in (0, 1)]
                if all(inside.contains(Point(k[0], k[2])) and abs(self.hm.at(k[0], k[2]) - plane(k[0], k[2])) < 0.3 for k in cs):
                    self.put(b, part, (p[0], plane(p[0], p[2]), p[2]), n, w, h, 0, np.arcsin(np.clip(n[1], 0, 1)) / (np.pi / 2), tint2=(0.30, 0.30, 0.31))

    def chimneys(self, b, ridge_y):
        r = b.rng
        rect = b.foot.minimum_rotated_rectangle
        if rect.geom_type != "Polygon":
            return
        c = np.array(rect.exterior.coords)[:4]
        long_, short = sorted((c[1] - c[0], c[2] - c[1]), key=lambda e: -np.hypot(*e))
        ln = np.hypot(*long_)
        n = np.array([long_[0], 0, long_[1]]) / max(ln, 0.1)
        inner = b.foot.buffer(-0.8)
        count = 1 if b.kind != "block" else max(1, int(ln / 14))
        for i in range(count):
            for _ in range(14):
                p = c.mean(0) + long_ * ((i + r.uniform(0.2, 0.8)) / count - 0.5) + short * r.uniform(-0.16, 0.16)
                y = float(self.hm.at(*p))
                if y > max(b.eaves + 0.6, ridge_y - 1.5) and self.buildings[self.hm.who(*p)] is b and inner.contains(Point(*p)):
                    wd = r.uniform(0.45, 0.62)
                    self.put(b, "chimney", np.array([p[0], y - 0.6, p[1]]) - n * wd / 2, n, r.uniform(0.5, 0.95), ridge_y + r.uniform(0.45, 0.8) - y + 0.6, wd,
                             tint2=pick(r, [(0.52, 0.32, 0.26), (0.40, 0.29, 0.26), (0.32, 0.33, 0.35), b.wall]))
                    break

    # ------------------------------------------------------------ files
    def write(self, out, tiles):
        # one mesh with a material the game does not know, and the game drops the whole tile
        if bad := {m for _, _, m in self.near} - WALLS - {"trim"}:
            sys.exit(f"the game has no such wall material: {sorted(bad)}")
        report = []
        for tid in tiles:
            d = out / tid
            d.mkdir(parents=True, exist_ok=True)
            near = [b.node(f"{c}_{m}", m, False) for (t, c, m), b in sorted(self.near.items()) if t == tid]
            far = [b.node(f"{c}_far", m, True) for (t, c, m), b in sorted(self.far.items()) if t == tid]
            write_glb(d / "near.glb", near)
            write_glb(d / "far.glb", far)
            recs, chunks, n = [], {}, 0
            for cx in range(NCH):
                for cz in range(NCH):
                    c = f"{cx}{cz}"
                    a = np.array(self.inst.get((tid, c), []), dtype=INST)
                    a = a[np.argsort(a["part"], kind="stable")]
                    parts = []
                    for pid, k in zip(*np.unique(a["part"], return_counts=True)):
                        parts.append([PARTS[pid], n, int(k)])
                        n += int(k)
                    recs.append(a)
                    ys = [nd for nd in near if nd[0].startswith(c + "_")]
                    box = [[round(float(v), 1) for v in fn([nd[4] + fn(nd[2]["POSITION"][0][:, :3], 0) * nd[5] for nd in ys], 0)] for fn in (np.min, np.max)] if ys else None
                    chunks[c] = {
                        "box": box, "nearTris": int(sum(len(nd[3]) for nd in ys)),
                        "farTris": int(sum(len(nd[3]) for nd in far if nd[0].startswith(c + "_"))),
                        "instTris": int(sum(k * len(KIT[p].idx) for p, _, k in parts)), "parts": parts,
                    }
            np.concatenate(recs).tofile(d / "instances.bin")
            idx = {
                "version": VERSION, "tile": tid, "chunkSize": CHUNK, "recordBytes": INST.itemsize, "instances": n,
                **{k: sum(c[k] for c in chunks.values()) for k in ("nearTris", "instTris", "farTris")},
                "files": {f: (d / f).stat().st_size for f in ("near.glb", "far.glb", "instances.bin")},
                "landmarks": [b.id for b in self.buildings if b.kind == "landmark" and b.tile == tid], "chunks": chunks,
            }
            if real := sorted({b.id for b in self.buildings if b.tile == tid and (c := self.colours.get(b.id)) and "roofs" in c and c.get("ok")}):
                idx["real"] = real  # read from pictures of these very houses: the game may leave their colours alone
            (d / "index.json").write_text(json.dumps(idx, separators=(",", ":")))
            report.append({k: idx[k] for k in ("tile", "instances", "nearTris", "instTris", "farTris", "files")})
        return report


# ================================================================== facades
class Facade:
    """One flat wall in (u to the right seen from outside, y up) coordinates."""
    DU = 0.1

    def __init__(self, gen, b, poly, n, t, org, src):
        self.gen, self.b, self.poly, self.n, self.t, self.org, self.src = gen, b, poly, n, t, org, src
        self.u0, self.y0, self.u1, self.y1 = poly.bounds
        self.L = self.u1 - self.u0
        self.us = np.arange(self.u0 + self.DU / 2, self.u1, self.DU)
        if len(self.us) == 0:
            self.us = np.array([(self.u0 + self.u1) / 2])
        ring_ = np.array(poly.exterior.coords)
        a, c = ring_[:-1], ring_[1:]
        U = self.us[:, None]
        lo, hi = np.minimum(a[:, 0], c[:, 0]), np.maximum(a[:, 0], c[:, 0])
        hit = (U >= lo) & (U <= hi) & (hi - lo > 1e-6)
        with np.errstate(divide="ignore", invalid="ignore"):
            y = a[:, 1] + (U - a[:, 0]) * (c[:, 1] - a[:, 1]) / (c[:, 0] - a[:, 0])
        self.top = np.where(hit, y, -np.inf).max(1)
        self.bot = np.where(hit, y, np.inf).min(1)
        P = self.points(self.us, 0.5)
        self.g = gen.ground(P[:, 0], P[:, 2])
        self.g_mid = float(np.median(self.g))
        # what stands directly in front: party walls, garages, the building's own lower roofs
        q, q2 = self.points(self.us, 0.35), self.points(self.us, 1.3)
        self.cov = gen.hm.at(q[:, 0], q[:, 2])
        who = gen.hm.who(q[:, 0], q[:, 2])
        self.low = np.maximum.reduce([self.bot, self.g + 0.05, self.cov, gen.hm.at(q2[:, 0], q2[:, 2])])
        self.grounded = bool(np.median(self.bot) < self.g_mid + 1.0)
        self.hidden = bool((self.cov > self.top - 0.12).all())
        party = Counter(int(w) for w, v in zip(who, self.cov > np.maximum(self.bot, self.g) + 1.5) if v and w >= 0)
        self.party = [o for o, k in party.items() if k * self.DU > 0.6 * self.L and gen.buildings[o] is not b]
        free = self.low < np.maximum(self.bot, self.g) + 0.8
        self.free_share = float(free.mean())
        self.free_mid = float(np.median(self.us[free])) if free.any() else (self.u0 + self.u1) / 2
        self.open_dist = 0.0  # metres of free space in front, up to 6
        for dist in (1.0, 2.0, 3.0, 4.0, 5.0, 6.0):
            p = self.point(self.free_mid, 0, dist)
            if gen.hm.at(p[0], p[2]) > self.g_mid + 1.0:
                break
            self.open_dist = dist
        vals, cnt = np.unique(np.round(self.top, 1), return_counts=True)
        i = int(np.argmax(cnt))
        self.flat_top = float(vals[i]) if cnt[i] > 0.4 * len(self.top) else None  # None for pure gables
        self.holes, self.cuts, self.zones, self.role, self.col = [], [], [], "side", (1, 1, 1)
        self.cut, self.plan, self.tight, self.drop, self.done_doors, self.done_shop, self.boxes = None, None, False, set(), [], False, []  # OBSERVED FACADES

    def point(self, u, y, out=0.0):
        return self.org + self.t * u + self.n * out + UP * y

    def points(self, us, out):
        return self.org + np.outer(us, self.t) + self.n * out

    def at(self, values, u):
        return float(np.interp(u, self.us, values))

    # -------------------------------------------------------- placing
    def fits(self, c, w, a, top, side=0.22, above=0.16, below=0.10):
        """Is the opening clear of corners, roof line, neighbours and other openings?"""
        if c - w / 2 - side < self.u0 or c + w / 2 + side > self.u1:
            return False
        m = (self.us > c - w / 2 - side) & (self.us < c + w / 2 + side)
        if not m.any() or (self.low[m] + below > a).any() or (self.top[m] - above < top).any():
            return False
        return not any(c - w / 2 - 0.12 < h[1] and c + w / 2 + 0.12 > h[0] and a - 0.12 < h[3] and top + 0.12 > h[2] for h in self.holes)

    def put(self, part, u, y, w, h, d=0.0, **kw):
        self.gen.put(self.b, part, self.point(u, y), self.n, w, h, d, tint1=self.col, **kw)

    def opening(self, part, c, w, a, h, **kw):
        self.holes.append((c - w / 2, c + w / 2, a, a + h))
        self.cuts.append((c - w / 2, c + w / 2, a, a + h))
        self.put(part, c, a, w, h, **kw)

    def zone(self, c, w, a, h, kind):
        """A single painted opening on the far level. kind 0 = glass, 0.5 = garage door."""
        self.zones.append((c - w / 2, c + w / 2, a, a + h, (1.0, 1.0, 0.5, kind), 1, 1))

    def win(self, c, w, a, h, main=True, zone=False, kind=None, box=None):
        s, b = self.b.st, self.b
        t = kind or s["type"]
        if t in ("win2", "win2x") and w < 1.02:
            t = "win1"
        elif t in ("win2", "win2x") and w > 2.1:
            t = "win3"
        elif t == "win2t" and h < 1.5:
            t = "win1"
        p = 0.0
        if s["blinds"] and h > 0.8:
            q = b.rng.random()
            p = 0.0 if q < 0.80 else b.rng.uniform(0.12, 0.5) if q < 0.95 else 0.97
        self.opening(t, c, w, a, h, tint2=s["frame"], p=p)
        if s["surround"] and h > 0.8:
            self.put("surround", c, a, w, h, tint2=mix(self.col, (0.97, 0.96, 0.93), 0.75))
        if s["shutters"] and main and h < 1.6 and w < 1.6 and (self.role != "side" or box is not None):
            lo, hi = c - w / 2 - 0.58, c + w / 2 + 0.58
            if lo > self.u0 + 0.1 and hi < self.u1 - 0.1 and not any(lo < x[1] and hi > x[0] and a < x[3] and a + h > x[2] for x in self.holes[:-1]):
                self.put("shutter", c, a, w, h, tint2=s["shutter_col"])
        r = b.rng
        if h > 0.8 and a > self.g_mid + 0.6 and r.random() < (0.75 if getattr(b, "first_mat", b.mat) == "render" else 0.35):
            self.put("stain", c, a, w, float(r.uniform(0.5, 1.3)), p=float(r.uniform(0.35, 1.0)))
        if box is None:
            box = b.kind in ("house", "block", "townhouse") and 0.9 < h < 1.7 and w > 0.8 and p < 0.5 and r.random() < 0.055
        if box:
            if getattr(b, "invented", None) is True:
                self.boxes.append((c, a))
            self.put("flowerbox", c, a, w, 0, tint2=pick(r, [(0.80, 0.14, 0.16), (0.88, 0.45, 0.62), (0.92, 0.88, 0.80), (0.86, 0.62, 0.12), (0.52, 0.30, 0.64)]))
        if zone:
            self.zone(c, w, a, h, 0)

    def runs(self):
        """Stretches of wall with an even top that are free above the ground floor."""
        s = self.b.st
        ok = self.low < s["floor0"] + s["sh"] * (s["n"] - 1) + s["sill"]
        jump = np.append(np.abs(np.diff(self.top)) > 0.7, True)
        out, a = [], None
        for i in range(len(self.us)):
            if ok[i] and a is None:
                a = i
            if a is not None and (jump[i] or not ok[i + 1]):
                out.append((self.us[a] - self.DU / 2, self.us[i] + self.DU / 2))
                a = None
        return out

    # -------------------------------------------------------- rules per kind
    def layout(self):
        self.layout_kind()
        if self.b.id in self.gen.shapes and self.b.kind in MAIN and not self.b.part:
            state = self.b.rng.bit_generator.state
            self.rows_above()
            if not self.grounded and not self.holes:
                self.front_on_roof()
            self.b.rng.bit_generator.state = state

    def rows_above(self):
        """The register leaves out a set-back top storey. Where a level wall of a house shaped after the city's model stands on
        above the counted storeys, the rows of windows go on."""
        b, s = self.b, self.b.st
        if self.grounded and not self.holes:
            return  # a wall without any window stays one
        cut = np.flatnonzero((np.abs(np.diff(self.top)) > 0.7) | (np.abs(np.diff(self.low)) > 0.7)) + 1
        for m in np.split(np.arange(len(self.us)), cut):
            u0, u1 = self.us[m[0]] - self.DU / 2, self.us[m[-1]] + self.DU / 2
            if u1 - u0 < 1.6 or np.ptp(self.top[m]) > 0.6:
                continue  # too narrow, or a gable, which has its own windows
            k = max(1, int(round((u1 - u0) / (s["bay"] * (1.35 if self.role == "side" else 1)))))
            sp, h = (u1 - u0) / k, min(s["win_h"], 1.4)
            for fl in range(s["n"], s["n"] + 4):
                a = s["floor0"] + fl * s["sh"] + s["sill"]
                for i, w in enumerate(self.widths(k, sp)):
                    c = u0 + sp * (i + 0.5)
                    if w >= 0.5 and self.fits(c, w, a, a + h):
                        self.win(c, w, a, h, main=False, zone=True)
                        self.gen.stats["(windows above the counted storeys)"] += 1

    def front_on_roof(self):
        """A dormer or bay that stands on the roof with a sloping top. Its cheeks, which run out to nothing at one end, stay blank."""
        free = self.top - self.low
        inner = free[len(free) // 10: len(free) - len(free) // 10]
        peak = int(np.argmax(free)) / max(len(free) - 1, 1)
        if self.party or not 1.6 <= self.L <= 6 or free.max() < 1.3 or (inner.min() < 1.0 and not 0.25 < peak < 0.75):
            return
        k = max(1, int((self.L - 0.3) / 1.75))
        for i in range(k):
            c = self.u0 + self.L * (i + 0.5) / k
            for w in (min(1.4, self.L / k - 0.5), 0.8):
                m = np.abs(self.us - c) < w / 2 + 0.14
                a, room = float(self.low[m].max()) + 0.35, float(self.top[m].min()) - 0.25
                h = min(1.35, room - a)
                if h < 0.7 or not self.fits(c, w, a, a + h, 0.14, 0.2, 0.05):
                    continue
                self.win(c, w, a, h, main=False, zone=True)
                self.gen.stats["(windows in sloping fronts on the roof)"] += 1
                b2 = a + 2.7
                if room - b2 > 0.7 and self.fits(c, w, b2, min(b2 + 1.35, room), 0.14, 0.2, 0.05):
                    self.win(c, w, b2, min(1.35, room - b2), main=False, zone=True)
                break

    def layout_kind(self):
        k = self.b.kind
        if k in ("plain", "landmark"):
            return
        if not getattr(self.b, "invented", True) and self.layout_observed():  # OBSERVED FACADES
            return
        if old_town.layout(self):
            return
        if k in ("garage", "shed", "hall"):
            return getattr(self, "layout_" + k)()
        if not self.grounded:
            return self.layout_upper()
        if k == "annex":
            return self.layout_annex()
        self.layout_rows()

    # OBSERVED FACADES ------------------------------------------------------------------------
    def observation(self):
        """What a photograph showed on this wall, or None. Hand-written `walls` in facade_overrides.json win; `"observed": false` there switches it off."""
        b, i = self.b, str(self.b.facades.index(self))
        hand = b.over.get("walls", {}).get(i)
        o = hand or (self.gen.observed.get(b.id, {}).get("walls", {}).get(i) if b.over.get("observed", True) else None)
        if not o or (not hand and o["confidence"] < OBSERVED_MIN):
            return None
        if not hand and (sum(bool(p.get("guess")) for p in o["openings"]) * 2 > len(o["openings"]) or not o["openings"] and o["confidence"] < 0.95):
            return None  # mostly guessed, or a bare wall that may only look bare
        turn = abs((np.degrees(np.arctan2(self.n[0], -self.n[2])) - o["compass"] + 180) % 360 - 180)
        return o if turn < 3 and abs(o["length"] - self.L) < 0.4 else None  # else the building data has changed since

    def openings_of(self, kind):
        return [self.u0 + p["u"] for p in self.observation()["openings"] if p["type"] == kind]

    def real(self):
        """Observed openings in wall coordinates: (centre, height above sea, width, height, type, shutters, guess)."""
        less = lambda i: 1.3 if self.cut and self.cut[0] == i else 0.0  # noqa: E731
        side = self.cut[1] if self.cut else 0
        return [(self.u0 + p["u"] - side * less(i) / 2, self.g_mid + p["y"], p["w"] - less(i), p["h"], p["type"], p.get("shutters", False), p.get("guess", False))
                for i, p in enumerate(self.observation()["openings"]) if i not in self.drop]

    def keeps_shop(self):
        """The invented shop front stays where a real business is mapped and nobody could see the ground floor well."""
        o = self.observation()
        low = [p for p in o["openings"] if p["y"] < 2.0 and p["type"] != "door"]
        sure = o.get("confidence", 1) >= 0.9 and any(not p.get("guess") for p in low)
        return self.old_shop and not sure

    def room(self, u):
        """Metres from u to the nearest observed opening at door height."""
        low = [] if not self.observation() or self.keeps_shop() else [p for p in self.real() if p[4] != "door" and p[1] < self.at(self.g, u) + 2.9]
        return min([abs(p[0] - u) - p[2] / 2 - 0.58 * p[5] for p in low] or [9.0])

    def door_ok(self, u, w, seen=False):
        """Could a door stand here: wall high and free, and (unless it was seen) someone can walk up to it."""
        g, gen = self.at(self.g, u), self.gen
        a = g + self.rise(g)
        if not self.fits(u, w, a + 0.05, a + 1.9, 0.12, 0.1, -0.2):
            return False
        return seen or not self.blocked(u, g)

    def rise(self, g):
        """Steps up to the door; in big houses half a flight of stairs lies inside."""
        return float(np.clip(min(self.b.st["floor0"] - g, 0.18 if self.b.kind in ("block", "public", "work") else 9), 0.05, 0.85))

    def blocked(self, c, g):
        """Something stands in front, or a mapped hedge or fence runs there."""
        gen = self.gen
        if any(gen.hm.at(*self.point(c + o, 0, d)[[0, 2]]) > g + 0.6 for d in (0.6, 1.2, 2.0) for o in (-0.3, 0.3)):
            return True
        p, q = self.point(c, 0, 0.1), self.point(c, 0, 2.2)
        way = LineString([(p[0], p[2]), (q[0], q[2])])
        return gen.hedge_tree is not None and any(gen.hedges[i].intersects(way) for i in gen.hedge_tree.query(way))

    def door_spots(self, need, seen=False):
        return [float(u) for u in np.arange(self.u0 + 0.75, self.u1 - 0.7, 0.1) if self.room(u) > need and self.door_ok(u, 0.95, seen)]

    def ground_floor_guess(self, real):
        """Upper windows seen, ground floor hidden by plants: repeat the row above rather than show a blank wall."""
        s, b = self.b.st, self.b
        rows = [p for p in real if p[4] in ("window", "balcony")]
        if s["n"] < 2 or not self.grounded or self.observation().get("confidence", 1) >= 0.9 or b.kind not in MAIN or not rows:
            return []
        if any(p[1] < self.g_mid + 2.9 and p[4] != "door" for p in real):
            return []
        y = min(p[1] for p in rows)
        if s["floor0"] + s["sill"] + 1.3 > y:
            return []
        return [(p[0], s["floor0"] + s["sill"], min(p[2], 2.2), min(p[3], 1.5), "window", p[5], True) for p in rows if p[1] < y + 0.7]

    def layout_observed(self):
        o, b, s = self.observation(), self.b, self.b.st
        if o is None:
            return False
        gen, dice, shop = self.gen, b.rng, self.keeps_shop()
        real = self.real()
        guessed = [] if shop else self.ground_floor_guess(real)
        gen.stats["(ground floor hidden, row above repeated)"] += bool(guessed)
        real += guessed
        ground = s["floor0"] + s["sh"] - 0.3
        if shop:
            gen.stats["(shop front kept, ground floor not seen well)"] += 1
            real = [p for p in real if p[1] > ground or p[4] == "door"]
        elif self.old_shop:
            gen.stats["(shop front replaced by an observed ground floor, sign kept)"] += 1
        main = self.grounded and not b.part and b.kind in MAIN
        doors = self.doors() if main and (self.plan or (self.plan is None and self is b.front)) else []
        b.rng = rng_of(f"{b.id}/{b.facades.index(self)}")
        if shop:
            self.shop_row(self.u0, self.u1)
        panes = [p for p in real if p[4] == "shop"]
        placed, own = 0, (s["shutters"], s["surround"])
        hazy, boxes = o.get("confidence", 1) < 0.9, self.box_places(real)
        for c, a, w, h, kind, s["shutters"], _ in real:
            box = (c, a) in boxes
            s["shutters"] = s["shutters"] or own[0] and hazy  # nobody could have seen that there are none
            b.rng = rng_of(f"{b.id}/{b.facades.index(self)}/{round(c - self.u0, 1)}/{round(a - self.g_mid, 1)}")  # own dice per window
            if kind == "garage":
                g = self.at(self.g, c)
                h = min(h, self.at(self.top, c) - g - 0.25)
                if h > 1.6 and self.fits(c, w, g + 0.08, g + 0.04 + h, 0.05, 0.1, -0.25):
                    self.opening("garage1", c, w, g + 0.04, h, tint2=tuple(o["garage"]) if "garage" in o else pick(b.rng, GARAGE_COL))
                    self.zone(c, w, g + 0.04, h, 0.5)
                    placed += 1
            elif kind == "shop":
                g = self.at(self.g, c)
                if self.fits(c, w, g + 0.12, g + 0.1 + h, 0.1, 0.1, -0.25):
                    named = b.shop and c == panes[(len(panes) - 1) // 2][0]
                    self.opening("shop", c, w, g + 0.1, h, tint2=(0.75, 0.75, 0.73), seed=pick(b.rng, NO_CURTAIN), flags=2 if b.shop in SERVICE else 1,
                                 p=SIGN_OF.get(b.shop, 15) / 255 if named else 1.0)
                    self.zone(c, w, g + 0.1, h, 0)
                    if self.shop_look()[1]:
                        self.put("awning", c, g + h - 0.42, w + 0.05, 0.5, 1.3, tint2=self.shop_look()[0])
                    placed += 1
            elif kind in ("window", "balcony"):
                if kind == "balcony":
                    a, h = a + 0.06, min(h, 2.14)
                    bw, bd = min(w + 1.0, 2 * min(c - self.u0, self.u1 - c) - 0.1), 1.3
                    if self.balcony_free(c, bw, bd, a):
                        r = rng_of(b.id + "bal2")  # one kind per house
                        part = pick(r, ["balcony_panel", "balcony_panel", "balcony_rail"])
                        self.put(part, c, a - 0.06, bw, 1.02, bd, tint2=(0.86, 0.86, 0.84) if part == "balcony_panel" else (0.55, 0.57, 0.58))
                        if bw > 2.3 and b.rng.random() < 0.75:
                            self.put("laundry" if b.rng.random() < 0.3 else "balcony_set", c, a - 0.06, bw, 1.0, bd,
                                     tint2=pick(b.rng, [(0.85, 0.85, 0.83), (0.30, 0.42, 0.34), (0.55, 0.40, 0.26), (0.62, 0.24, 0.20)]))
                c, w, a, h = self.squeezed(*self.trimmed(c, w, a, h))
                if w:
                    s["surround"] = own[1] and not s["shutters"]
                    self.win(c, w, a, h, main=s["shutters"], zone=True, box=box)
                    placed += 1
        s["shutters"], s["surround"] = own
        if self.old_shop and not shop:
            self.put("signarm", self.u0 + 0.2, self.at(self.g, self.u0 + 0.2) + 2.9, 0.1, 0.6, 0.85, tint2=self.shop_look()[0])
        b.rng = dice
        gen.stats["(observed openings placed)"] += placed
        gen.stats["(observed openings that did not fit)"] += len([p for p in real if p[4] != "door"]) - placed
        gen.stats["(observed walls)"] += 1
        self.plinth(doors)
        return True

    def box_places(self, real):
        """The flower boxes of the invented front move to the nearest real windows."""
        free, out = [(p[0], p[1]) for p in real if p[4] == "window" and p[2] >= 0.6 and 0.6 <= p[3] < 1.8 and p[1] > self.g_mid + 0.6], set()
        for u, y in self.boxes:
            if free:
                out.add(best := min(free, key=lambda q: abs(q[0] - u) + 2 * abs(q[1] - y)))
                free.remove(best)
        return out

    def squeezed(self, c, w, a, h):
        """A window that was seen is shown: a little smaller or a little to the side if the door or a neighbour is in the way."""
        for k in (1.0, 0.9, 0.78, 0.65):
            for d in (0.0, -0.12, 0.12, -0.25, 0.25):
                if w * k >= 0.4 and self.fits(c + d, w * k, a, a + h, 0.08, 0.08, 0.0):
                    return c + d, w * k, a, h
        return c, 0, a, h

    def trimmed(self, c, w, a, h):
        """The state's wall can be a few decimetres off the city's: trim a window to it rather than lose it."""
        l, r = max(c - w / 2, self.u0 + 0.09), min(c + w / 2, self.u1 - 0.09)
        if 0.4 < r - l < w:
            c, w = (l + r) / 2, r - l
        m = (self.us > c - w / 2 - 0.08) & (self.us < c + w / 2 + 0.08)
        if m.any():
            top, low = min(a + h, float(self.top[m].min()) - 0.09), max(a, float(self.low[m].max()) + 0.01)
            if top - low >= max(0.45, h - 0.6) and low - a < 0.45:
                a, h = low, top - low
        return c, w, a, h

    def shop_look(self):
        b = self.b
        return pick(rng_of(b.id + "s"), [(0.75, 0.75, 0.73), (0.15, 0.2, 0.3), (0.45, 0.1, 0.1), (0.12, 0.25, 0.18)]), rng_of(b.id + "aw").random() < 0.6

    def shop_row(self, ru0, ru1):
        """The invented shop front of layout_rows, for a wall whose upper floors are observed."""
        b, s = self.b, self.b.st
        k = max(1, int(round((ru1 - ru0) / s["bay"])))
        sp, (col, awning) = (ru1 - ru0) / k, self.shop_look()
        h = min(3.0, s["sh"] + s["raise"] - 0.25)
        for i in range(k):
            c = ru0 + sp * (i + 0.5)
            g = self.at(self.g, c)
            if not self.fits(c, sp - 0.4, g + 0.12, g + 0.1 + h, 0.15, 0.1, -0.25):
                continue
            self.opening("shop", c, sp - 0.4, g + 0.1, h, tint2=col, seed=pick(b.rng, NO_CURTAIN), flags=2 if b.shop in SERVICE else 1,
                         p=(SIGN_OF.get(b.shop, 15) if i == (k - 1) // 2 else 255) / 255)
            self.zone(c, sp - 0.4, g + 0.1, h, 0)
            if awning:
                self.put("awning", c, g + h - 0.42, sp - 0.35, 0.5, 1.3, tint2=col)
            if i == 0:
                self.put("signarm", ru0 + 0.2, g + h + 0.15, 0.1, 0.6, 0.85, tint2=col)

    def layout_garage(self):
        b, r = self.b, self.b.rng
        if self is not b.front:
            return
        k = max(1, int((self.L - 0.2) / 2.75))
        col, part = pick(r, GARAGE_COL), pick(r, ["garage1", "garage2", "garage2"])
        for i in range(k):
            c = self.u0 + self.L * (i + 0.5) / k
            g = self.at(self.g, c)
            w, h = min(2.5, self.L / k - 0.42), min(2.13, self.at(self.top, c) - g - 0.32)
            if w < 1.5 or h < 1.7 or not self.fits(c, w, g + 0.08, g + 0.08 + h, 0.12, 0.12, -0.25):
                continue
            if k > 2 and r.random() < 0.25:
                col = pick(r, GARAGE_COL)
            self.opening(part, c, w, g + 0.04, h, tint2=col)
            self.zone(c, w, g + 0.04, h, 0.5)

    def layout_shed(self):
        b, r = self.b, self.b.rng
        if self is not b.front or self.L < 1.6:
            return
        c = self.u0 + self.L * r.uniform(0.35, 0.65)
        g = self.at(self.g, c)
        h = min(2.0, self.at(self.top, c) - g - 0.2)
        if h > 1.6 and self.fits(c, 0.9, g + 0.08, g + 0.08 + h, 0.1, 0.05, -0.25):
            self.opening("door2", c, 0.9, g + 0.05, h, tint2=pick(r, DOORS[:4]))
        if self.L > 3.4:
            c = self.u0 + self.L * (0.82 if c < (self.u0 + self.u1) / 2 else 0.18)
            if self.fits(c, 0.8, g + 1.1, g + 1.8, 0.15, 0.1):
                self.win(c, 0.8, g + 1.1, 0.7, kind="win1")

    def layout_annex(self):
        r, c = self.b.rng, self.free_mid
        if self.L < 1.9 or self.free_share < 0.5:
            return
        g = self.at(self.g, c)
        avail = self.at(self.top, c) - g
        w = min(self.L - 0.9, 2.4)
        if self.role != "side" and avail > 2.35 and self.L > 2.6 and r.random() < 0.6 and self.fits(c, w, g + 0.12, g + 2.2, 0.2, 0.12, -0.2):
            return self.win(c, w, g + 0.12, 2.08, main=False, zone=True, kind="win2")
        w, h = min(1.3, self.L - 0.8), min(1.2, avail - 1.2)
        if avail > 2.2 and w > 0.5 and r.random() < 0.6 and self.fits(c, w, g + 0.95, g + 0.95 + h):
            self.win(c, w, g + 0.95, h, main=False, zone=True)

    def layout_hall(self):
        """Workshops, depot sheds, gyms: high strip windows, a roller door, a side door."""
        b, r = self.b, self.b.rng
        if not self.grounded or self.L < 4 or b.height < 3:
            return self.layout_shed()
        g, top = self.g_mid, float(np.percentile(self.top, 20))
        h = min(3.6, top - g - 0.8)
        if self is b.front and h > 2.2:
            k, w = max(1, int(self.L / 14)), min(3.6, self.L * 0.5)
            for i in range(k):
                c = self.u0 + self.L * (i + 0.5) / k
                gg = self.at(self.g, c)
                if self.fits(c, w, gg + 0.08, gg + 0.05 + h, 0.3, 0.2, -0.25):
                    self.opening("garage1", c, w, gg + 0.05, h, tint2=pick(r, GARAGE_COL[:4]))
                    self.zone(c, w, gg + 0.05, h, 0.5)
            c = self.u0 + 1.4
            gg = self.at(self.g, c)
            if self.fits(c, 1.0, gg + 0.08, gg + 2.15, 0.2, 0.2, -0.25):
                self.opening("door1", c, 1.0, gg + 0.05, 2.1, tint2=(0.45, 0.47, 0.49))
        a, k = max(top - 1.5, g + 1.6), int(self.L / 4.6)
        for i in range(k):
            c = self.u0 + self.L * (i + 0.5) / k
            if self.fits(c, 3.2, a, a + 0.9, 0.3, 0.25):
                self.win(c, 3.2, a, 0.9, main=False, zone=True, kind="strip")

    def layout_upper(self):
        """Dormer fronts and walls that rise out of a lower roof."""
        low, top = float(np.percentile(self.low, 60)), float(np.percentile(self.top, 40))
        avail = top - low
        if self.L < 1.0 or avail < 0.95:
            return
        if avail > 2.6 and self.L > 2.2:
            return self.layout_rows()
        k = max(1, int((self.L - 0.3) / 1.75))
        w, h = float(np.clip(self.L / k - 0.42, 0.6, 1.4)), min(1.3, avail - 0.38)
        a = min(low + 0.24, top - h - 0.16)
        for i in range(k):
            c = self.u0 + self.L * (i + 0.5) / k
            if self.fits(c, w, a, a + h, 0.14, 0.10, 0.05):
                self.win(c, w, a, h, main=False, zone=True)

    def widths(self, k, sp):
        """Window width per column; a mirrored rhythm looks planned, not random."""
        b, s, r = self.b, self.b.st, self.b.rng
        if b.kind in ("townhouse", "public", "work"):
            return [min(s["w_main"], sp - 0.45)] * k
        if self.role == "side":
            ws = [s["w_small"] if r.random() < 0.6 else 1.26 for _ in range(k)]
        else:
            pat = [s["w_main"], s["w_small"], s["w_main"]] if (k + int(s["w_main"] * 100)) % 2 else [s["w_main"], s["w_main"], s["w_small"]]
            half = [pat[i % 3] for i in range((k + 1) // 2)]
            ws = half + half[: k // 2][::-1]
        return [min(w, sp - 0.5) for w in ws]

    def layout_rows(self):
        b, s, r = self.b, self.b.st, self.b.rng
        nst, sh = s["n"], s["sh"]
        doors = self.doors() if self.grounded and not b.part and (self is b.front or b.entr or self.plan) else []
        shop = b.shop and self.role == "front" and self.grounded and self.L > 4
        shop_col = pick(rng_of(b.id + "s"), [(0.75, 0.75, 0.73), (0.15, 0.2, 0.3), (0.45, 0.1, 0.1), (0.12, 0.25, 0.18)])
        shop_awning = rng_of(b.id + "aw").random() < 0.6
        balcony_col = pick(rng_of(b.id + "b"), [(0.35, 0.37, 0.39), (0.85, 0.85, 0.84), (0.55, 0.62, 0.60), (0.72, 0.66, 0.52)])
        for ru0, ru1 in self.runs():
            Lr = ru1 - ru0
            if Lr < 1.35:
                continue
            side = self.role == "side"
            blank = side and (b.kind in ("block", "townhouse") and not (b.old and self.open_dist >= 4) or self.open_dist < 3 or r.random() < 0.15)
            k = max(1, int(round(Lr / (s["bay"] * (1.35 if side else 1)))))
            sp = Lr / k
            cs, ws = [ru0 + sp * (i + 0.5) for i in range(k)], self.widths(k, sp)
            keep = [not blank and (not side or k == 1 or r.random() < 0.7) for _ in range(k)]
            if blank and Lr > 5 and r.random() < 0.5:
                keep[k // 2], ws[k // 2] = True, 0.76
            balc = self.balcony_columns(cs, sp, nst)
            placed = np.zeros((nst, k), bool)
            for fl in range(nst):
                y = s["floor0"] + fl * sh
                for i, c in enumerate(cs):
                    if not keep[i] or ws[i] < 0.5:
                        continue
                    w, a, h = ws[i], y + s["sill"], s["win_h"]
                    door = next((d for d in doors if abs(d[0] - c) < (d[1] + w) / 2 + 0.25), None)
                    if fl == 0 and door:
                        placed[fl, i] = True
                        continue
                    g = self.at(self.g, c)
                    if door and door[2]:  # stair window, half a storey down
                        a, w, h, c = a - sh * 0.5, min(w, 1.13), min(h, 1.2), door[0]
                    elif fl == 0 and shop:
                        h2 = min(3.0, sh + s["raise"] - 0.25)
                        if self.fits(c, sp - 0.4, g + 0.12, g + 0.1 + h2, 0.15, 0.1, -0.25):
                            self.done_shop = True
                            self.opening("shop", c, sp - 0.4, g + 0.1, h2, tint2=shop_col, seed=pick(r, NO_CURTAIN), flags=2 if b.shop in SERVICE else 1,
                                         p=(SIGN_OF.get(b.shop, 15) if i == (k - 1) // 2 else 255) / 255)
                            if shop_awning:
                                self.put("awning", c, g + h2 - 0.42, sp - 0.35, 0.5, 1.3, tint2=shop_col)
                            if i == 0:
                                self.put("signarm", ru0 + 0.2, g + h2 + 0.15, 0.1, 0.6, 0.85, tint2=shop_col)
                            placed[fl, i] = True
                            continue
                    elif fl > 0 and i in balc:
                        part, bw, bd = balc[i]
                        dw = min(max(w, 1.76), bw - 0.4, sp - 0.4)
                        if self.balcony_free(c, bw, bd, y) and self.fits(c, dw, y + 0.06, y + 2.2):
                            self.win(c, dw, y + 0.06, 2.14, main=False, kind="win2" if dw < 2.1 else "win3")
                            self.put(part, c, y, bw, 1.02, bd, tint2=self.col if part == "balcony_solid" else balcony_col)
                            if bd > 1.2 and bw > 2.3 and r.random() < 0.75:
                                self.put("laundry" if r.random() < 0.3 else "balcony_set", c, y, bw, 1.0, bd,
                                         tint2=pick(r, [(0.85, 0.85, 0.83), (0.30, 0.42, 0.34), (0.55, 0.40, 0.26), (0.62, 0.24, 0.20)]))
                            placed[fl, i] = True
                            continue
                    elif fl == 0 and self.role == "back" and b.kind == "house" and i == k // 2 and sp > 2.2:
                        w3 = min(2.6, sp - 0.5)
                        if y - g < 0.95 and self.fits(c, w3, y + 0.04, y + 2.2, 0.2, 0.15, -0.2):
                            self.win(c, w3, y + 0.04, 2.14, main=False, kind="win3" if w3 > 2 else "win2")
                            if y - g > 0.2:
                                self.put("step1", c, g, w3 + 0.5, y - g, 0.6)
                            placed[fl, i] = True
                            continue
                    if self.fits(c, w, a, a + h):
                        self.win(c, w, a, h)
                        placed[fl, i] = True
            self.gable_windows(ru0, ru1)
            self.basement(cs, doors)
            self.far_grid(ru0, ru1, placed, float(np.mean(ws)) / sp, k)
        if self.role == "front" and s["cornice"]:
            self.bands()
        self.plinth(doors)

    def far_grid(self, u0, u1, placed, fw, k):
        """Far level: one regular grid over the rows that are nearly complete."""
        s = self.b.st
        sh, rows = s["sh"], [fl for fl in range(s["n"]) if placed[fl].mean() > 0.55]
        def single():  # no regular grid fits: paint each opening by itself
            for c in self.cuts:
                if c[0] >= u0 and c[1] <= u1 and c[3] - c[2] > 0.8:
                    self.zone((c[0] + c[1]) / 2, c[1] - c[0], c[2], c[3] - c[2], 0)

        if not rows:
            return single()
        f0 = f1 = rows[0]
        while f1 + 1 in rows:
            f1 += 1
        ya = s["floor0"] + f0 * sh
        yb = ya + (f1 - f0) * sh + s["sill"] + s["win_h"] + 0.12
        m = (self.us > u0) & (self.us < u1)
        if (self.top[m] > yb + 0.02).all() and (self.low[m] < ya + 0.7).all():
            self.zones.append((u0 + 0.02, u1 - 0.02, ya, yb, (fw, s["win_h"] / sh, (s["sill"] + s["win_h"] / 2) / sh, 0.0), k, (yb - ya) / sh))
        else:
            single()

    def balcony_columns(self, cs, sp, nst):
        b, g = self.b, rng_of(self.b.id + "bal")
        if not self.grounded or self.open_dist < 3 or nst < 2 or b.old:
            return {}
        front = b.kind == "block" and self.role == "front" and g.random() < 0.2
        p = self.point((self.u0 + self.u1) / 2, 0, 4.0)
        if self.role == "back" and self.gen.surface_at(p[0], p[2]) == 1 and g.random() < 0.6:
            return {}  # asphalt yard, not a garden
        if self.role != "back" and not front or g.random() > {"block": 0.75, "house": 0.22, "townhouse": 0.35}.get(b.kind, 0):
            return {}
        part = pick(g, ["balcony_rail", "balcony_solid", "balcony_panel"]) if b.kind != "townhouse" else "balcony_rail"
        depth = float(g.uniform(1.15, 1.6))
        if b.kind == "house":
            return {len(cs) // 2: (part, min(3.6, max(2.2, sp * 1.1)), depth)}
        bw = min(3.4, sp * 0.96)
        return {i: (part, bw, depth) for i in range(int(g.integers(0, 2)), len(cs), 2)} if bw > 2.0 else {}

    def balcony_free(self, c, w, d, y):
        if c - w / 2 < self.u0 + 0.02 or c + w / 2 > self.u1 - 0.02:
            return False
        for u in np.linspace(c - w / 2, c + w / 2, 5):
            for o in (0.4, d * 0.6, d + 0.6):
                p = self.point(u, 0, o)
                if self.gen.hm.at(p[0], p[2]) > y - 2.0:
                    return False
        m = (self.us > c - w / 2) & (self.us < c + w / 2)
        return bool((self.top[m] > y + 2.3).all())

    def mapped_doors(self):
        out = []
        for x, z in self.b.entr:
            v = np.array([x, 0, z]) - self.org
            if abs(v @ self.n) < 0.9 and self.u0 + 0.7 < v @ self.t < self.u1 - 0.7:
                out.append(float(v @ self.t))
        return out

    def door_positions(self):
        b, s = self.b, self.b.st
        if self.plan is not None:  # OBSERVED FACADES: decided in plan_doors
            b.rng.random()  # the die the rules below would have thrown
            return self.plan, True
        out = self.mapped_doors()  # surveyed entrances win over rules
        if out or self is not b.front:
            return out, True
        a, c = max(self.runs() or [(self.u0, self.u1)], key=lambda t: t[1] - t[0])
        k = max(1, int(round((c - a) / s["bay"])))
        sp = (c - a) / k
        if b.kind == "block":  # one staircase per 16 m or so
            nd = max(1, int(round((c - a) / 16)))
            return [a + sp * (min(int((i + 0.5) * k / nd), k - 1) + 0.5) for i in range(nd)], True
        if b.kind in ("public", "work"):
            return [a + sp * (k // 2 + 0.5)], True
        first = 0 if b.rng.random() < 0.5 else k - 1
        return [a + sp * (j + 0.5) for j in [first] + [j for j in range(k) if j != first]], False

    def doors(self):
        """Entrance doors. Returns (centre, width, has stair windows above) for each one placed."""
        b, s, r, gen = self.b, self.b.st, self.b.rng, self.gen
        out = []
        cands, many = self.door_positions()
        big = b.kind in ("block", "public", "work")
        for c in cands:
            g = self.at(self.g, c)
            if big:
                part, w, h = "door5", 1.75 if b.kind == "block" else 2.0, 2.25
            elif b.kind == "townhouse":
                part, w, h = "door4", 1.35, 2.75
            else:
                part = s["door"]
                w, h = (1.42, 2.15) if part == "door3" else (1.06, 2.12)
            if self.tight:  # OBSERVED FACADES: a plain single door between two windows
                part, w, h = s["door"] if s["door"] != "door3" and not big else "door1", 0.98, 2.1
            # in big houses half a flight of stairs lies inside
            rise = float(np.clip(min(s["floor0"] - g, 0.18 if big else 9), 0.05, 0.85))
            w, a = min(w, self.L - 0.5), g + rise
            h = min(h, self.at(self.top, c) - a - 0.15)
            if self.plan is not None and (self.room(c) < w / 2 + 0.12 or not self.fits(c, w, a + 0.05, a + h, 0.15, 0.1, -0.2)):
                part, w, h = part if w < 1.1 else "door1", 0.92, min(1.95, h)  # OBSERVED FACADES: narrow, but in the right place
            if h < 1.85 or w < 0.8 or not self.fits(c, w, a + 0.05, a + h, 0.15 if self.plan is None else 0.1, 0.1 if self.plan is None else 0.05, -0.2):
                continue
            # someone must be able to walk up to it
            seen = self.plan is not None
            if not seen and any(gen.hm.at(*self.point(c + o, 0, d)[[0, 2]]) > g + 0.6 for d in (0.6, 1.2, 2.0) for o in (-0.3, 0.3)):
                continue
            if not seen and gen.hedge_tree is not None:  # not behind a mapped hedge or fence
                p, q = self.point(c, 0, 0.1), self.point(c, 0, 2.2)
                way = LineString([(p[0], p[2]), (q[0], q[2])])
                if any(gen.hedges[i].intersects(way) for i in gen.hedge_tree.query(way)):
                    continue
            metal = [(0.75, 0.76, 0.77), (0.28, 0.29, 0.31), (0.86, 0.86, 0.85), (0.40, 0.27, 0.17)]
            self.opening(part, c, w, a, h, tint2=pick(rng_of(b.id + "dc"), metal) if big else s["door_col"])
            if rise > 0.42:
                self.put("step3", c, g, w + 0.5, rise, 1.05)
            elif rise > 0.1:
                self.put("step1", c, g, w + 0.35, rise, 0.55)
            if b.kind != "townhouse" and r.random() < 0.8:
                glass = b.kind == "house" and r.random() < 0.4
                cw = min(w + 0.7, 2 * min(c - self.u0, self.u1 - c) - 0.1)
                if self.plan is not None:  # OBSERVED FACADES: not in front of a real window
                    cw = max(w, min(cw, 2 * self.room(c) - 0.3))
                self.put("canopy_glass" if glass else "canopy", c, a + h + 0.14, cw, 0.1, 0.95 if b.kind == "house" else 1.3,
                         tint2=pick(r, [(0.82, 0.82, 0.80), (0.35, 0.36, 0.38), (0.45, 0.30, 0.20)]))
                cw = w + 0.7 if self.plan is None else cw
                self.holes.append((c - cw / 2, c + cw / 2, a + h + 0.14, a + h + 0.25))
            if c + w / 2 + 0.5 < self.u1:
                self.put("doorplate", c + w / 2 + 0.25, a + 1.15, 0.10, 0.22)
            if b.kind == "house" and c - w / 2 - 0.55 > self.u0:
                self.put("mailbox", c - w / 2 - 0.32, a + 1.0, 0.36, 0.34, 0.11, tint2=pick(r, [(0.7, 0.71, 0.72), (0.2, 0.21, 0.23), (0.87, 0.87, 0.85)]))
            if b.kind in ("house", "block", "townhouse"):
                self.entrance_things(c, w, g)
            out.append((c, w, b.kind in ("block", "townhouse")))
            if not many:
                break
        self.done_doors = [d[0] for d in out]
        return out

    def same_dice(self, what):
        """OBSERVED FACADES: a moved door keeps the tubs and bins the house had."""
        b = self.b
        if getattr(b, "invented", None) is True:
            b.__dict__.setdefault("door_dice", {}).setdefault(what, b.rng.bit_generator.state)
        elif what in getattr(b, "door_dice", {}):
            b.rng.bit_generator.state = b.door_dice[what]

    def entrance_things(self, c, w, g):
        """Bins and planted tubs beside a door, only where the wall is free down to the ground."""
        b, r = self.b, self.b.rng
        side = 1 if c < (self.u0 + self.u1) / 2 else -1
        self.same_dice("tubs")
        if r.random() < 0.55:
            for s in (-1, 1)[: int(r.integers(1, 3))]:
                u = c + s * (w / 2 + 0.55)
                if self.u0 + 0.3 < u < self.u1 - 0.3 and self.at(self.cov, u) < g:
                    self.put("planter", u, self.at(self.g, u), 0.4, 0.9, tint2=pick(b.rng, [(0.55, 0.32, 0.24), (0.32, 0.33, 0.35), (0.70, 0.68, 0.63)]))
        self.same_dice("bins")
        if not b.shop and not b.old and r.random() < (0.45 if b.kind == "house" else 0.7):
            lids = [(0.24, 0.25, 0.26), (0.12, 0.26, 0.52), (0.85, 0.70, 0.10), (0.36, 0.23, 0.14)]  # residual, paper, packaging, organic
            u = c + side * (w / 2 + 1.5)
            for i in range(int(r.integers(2, 5))):
                uu = u + side * i * 0.68
                if self.u0 + 0.35 < uu < self.u1 - 0.35 and self.at(self.cov, uu) < g:
                    self.put("bin", uu, self.at(self.g, uu), 0.6, 1.05, tint2=lids[i])

    def gable_windows(self, ru0, ru1):
        """Attic floors under a gable: one or two windows around the ridge axis."""
        s, r = self.b.st, self.b.rng
        m = (self.us > ru0) & (self.us < ru1)
        if not m.any() or self.b.kind not in ("house", "block", "townhouse"):
            return
        us, top = self.us[m], self.top[m]
        h = min(1.26, s["win_h"])
        for fl in range(s["n"], s["n"] + 3):
            a = s["floor0"] + fl * s["sh"] + s["sill"] - 0.05
            wide = us[top > a + h + 0.35]
            if len(wide) < 14:
                break
            span = wide[-1] - wide[0]
            c = (wide[0] + wide[-1]) / 2 if span < 5 else float(us[np.argmax(top)])
            w = min(1.01, span - 0.5)
            pair = span > 3.6 and fl == s["n"]
            if not pair and r.random() < 0.25:
                continue
            for cc in ((c - 0.95, c + 0.95) if pair else (c,)):
                if self.fits(cc, w, a, a + h, 0.25, 0.25):
                    self.win(cc, w, a, h, main=False, zone=True)

    def basement(self, cs, doors):
        """Small cellar windows in a high plinth."""
        s, b = self.b.st, self.b
        if b.kind not in ("house", "block", "townhouse") or s["raise"] < 0.5 or not self.grounded:
            return
        for c in cs:
            g = self.at(self.g, c)
            rise = s["floor0"] - g
            if rise < 0.5 or b.rng.random() < 0.25 or any(abs(d[0] - c) < 1.5 for d in doors):
                continue
            h = min(0.42, rise - 0.16)
            if self.fits(c, 0.75, g + 0.12, g + 0.12 + h, 0.2, 0.1, 0.0):
                self.opening("win1", c, 0.75, g + 0.12, h, tint2=(0.6, 0.6, 0.6))

    def bands(self):
        s = self.b.st
        light = mix(self.col, (0.95, 0.94, 0.90), 0.6)
        for ru0, ru1 in self.runs():
            m = (self.us > ru0) & (self.us < ru1)
            top = float(self.top[m].min())
            if ru1 - ru0 < 3 or top < s["floor0"] + 2 * s["sh"]:
                continue
            self.gen.strip(self, ru0, ru1, top - 0.42, top - 0.12, 0.14, light)
            y = s["floor0"] + s["sh"] - 0.05
            if (self.low[m] < y - 0.3).all():
                self.gen.strip(self, ru0, ru1, y, y + 0.16, 0.06, light)

    def plinth(self, doors):
        b, s = self.b, self.b.st
        if not self.grounded or b.kind == "work":
            return
        col = mix(self.col, (0.42, 0.41, 0.40), 0.62) if b.mat == "render" else mix(self.col, (0.25, 0.22, 0.20), 0.45)
        free = (self.cov < self.g + 0.3) & (self.bot < self.g + 0.95)
        y1 = s["floor0"] - 0.03 if s["raise"] > 0.25 else self.g_mid + 0.32
        for h in self.cuts:
            if h[2] < y1 + 0.04:
                free &= ~((self.us > h[0] - 0.03) & (self.us < h[1] + 0.03))
        a = None
        for i in range(len(self.us) + 1):
            on = i < len(self.us) and free[i]
            if on and a is None:
                a = i
            elif not on and a is not None:
                u0, u1 = self.us[a] - self.DU / 2 - 0.03 * (a == 0), self.us[i - 1] + self.DU / 2 + 0.03 * (i == len(self.us))
                g = float(self.g[a:i].min())
                if u1 - u0 > 0.2 and y1 > g + 0.08:
                    self.gen.strip(self, u0, u1, g - 0.6, y1, 0.03, col, "render")
                a = None

    # -------------------------------------------------------- triangles
    def emit(self):
        b, gen = self.b, self.gen
        drop = 1.0 if self.grounded else 0.12  # walls reach into the ground: no gaps on slopes
        ext = np.array(self.poly.exterior.coords)[:-1]
        ext[ext[:, 1] < self.y0 + 0.35, 1] -= drop
        inner = [np.array(h.coords)[:-1] for h in self.poly.interiors]
        mid = self.point((self.u0 + self.u1) / 2, 0)
        key = gen.cell(b, mid[0], mid[2])
        safe = Polygon(ext, inner).buffer(-0.005)

        def rect(z):
            return np.array([(z[0], z[2]), (z[1], z[2]), (z[1], z[3]), (z[0], z[3])])

        eaves = self.flat_top if self.flat_top is not None else float(self.top.max())

        def tri(rings, buf, win=None, uv=None):
            flat = np.vstack(rings)
            idx = earcut.triangulate_float64(np.ascontiguousarray(flat - flat.min(0)), np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
            if len(idx) == 0:
                return
            p, q, r = flat[idx[:, 0]], flat[idx[:, 1]], flat[idx[:, 2]]
            neg = (q[:, 0] - p[:, 0]) * (r[:, 1] - p[:, 1]) - (q[:, 1] - p[:, 1]) * (r[:, 0] - p[:, 0]) < 0
            idx[neg] = idx[neg][:, ::-1]
            pos = self.org + np.outer(flat[:, 0], self.t) + np.outer(flat[:, 1], UP)
            buf.add(pos, self.n, np.column_stack([flat[:, 0] - self.u0, flat[:, 1] - self.g_mid]) if uv is None else uv, idx, self.col, win, eaves - flat[:, 1])

        cuts = [rect(c) for c in self.cuts]
        bad = [c for c in cuts if not safe.contains(Polygon(c))]
        gen.stats["(openings outside their wall)"] += len(bad)
        tri([ext, *inner, *[c for c in cuts if safe.contains(Polygon(c))]], gen.near[(*key, b.mat)])
        zones, todo = [], list(self.zones)
        while todo:
            z = todo.pop(0)
            if safe.contains(Polygon(rect(z))) and not any(z[0] < o[1] and z[1] > o[0] and z[2] < o[3] and z[3] > o[2] for o in zones):
                zones.append(z)
            elif z[4][0] < 1:  # a whole window grid does not fit: paint its openings one by one
                todo += [(*c[:4], (1.0, 1.0, 0.5, 0), 1, 1) for c in self.cuts if c[0] >= z[0] and c[1] <= z[1] and c[2] >= z[2] - 0.1 and c[3] - c[2] > 0.8]
        far = gen.far[(*key, "far")]
        tri([ext, *inner, *[rect(z) for z in zones]], far, uv=np.zeros((len(ext) + sum(map(len, inner)) + 4 * len(zones), 2)))
        for z in zones:
            tri([rect(z)], far, z[4], np.array([(0, 0), (z[5], 0), (z[5], z[6]), (0, z[6])], float))


# ================================================================== main
def write_kit(out):
    d = out / "kit"
    d.mkdir(parents=True, exist_ok=True)
    nodes = [(name, "kit", {
        "POSITION": (np.array(p.pos, "<f4"), 5126, "VEC3", False), "NORMAL": (np.array(p.nrm, "<f4"), 5126, "VEC3", False),
        "COLOR_0": (np.where(np.isin(p.kind, (1, 2, 6))[:, None], p.col, srgb_to_linear(p.col)).astype("<f4"), 5126, "VEC3", False), "_ANCHOR": (np.array(p.anc, "<f4"), 5126, "VEC4", False),
        "_KIND": (np.array(p.kind, "<f4").reshape(-1, 1), 5126, "SCALAR", False),
    }, np.array(p.idx), None, None) for name, p in KIT.items()]
    write_glb(d / "kit.glb", nodes)
    im = Image.new("L", (1024, 64 * len(SIGNS)), 0)
    draw = ImageDraw.Draw(im)
    for i, word in enumerate(SIGNS):  # Pillow's built-in font (Aileron, CC0)
        font, plain = ImageFont.load_default(50), word.translate(str.maketrans("äöüé·", "aoue-"))  # it has no accents: drawn by hand
        x0 = 512 - font.getlength(plain) / 2
        draw.text((x0, 64 * i + 50), plain, fill=255, font=font, anchor="ls")
        for j, ch in enumerate(word):
            m = x0 + (font.getlength(plain[:j]) + font.getlength(plain[: j + 1])) / 2
            if ch in "äöü":
                for dx in (-6, 6):
                    draw.ellipse((m + dx - 3, 64 * i + 11, m + dx + 3, 64 * i + 17), fill=255)
            elif ch == "é":
                draw.line((m - 2, 64 * i + 19, m + 6, 64 * i + 9), fill=255, width=5)
    im.save(d / "signs.webp", quality=80)
    info = [{"id": PART_ID[n], "name": n, "tris": len(p.idx)} for n, p in KIT.items()]
    (d / "kit.json").write_text(json.dumps({"version": VERSION, "recordBytes": INST.itemsize, "kinds": ["own", "wall", "part", "glass", "blind", "dirt", "sign"], "signs": SIGNS, "parts": info}, indent=1))


def main():
    here = Path(__file__).parent
    sys.path.append(str(here.resolve().parent))
    from game_paths import GAME_DATA
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--state-tile", default="351_5669", help="km, south-west corner")
    ap.add_argument("--facades", type=Path, default=GAME_DATA / "facades", help="real wall colours (optional)")
    ap.add_argument("--layers", type=Path, default=GAME_DATA / "layers", help="streets and entrances (optional)")
    ap.add_argument("--overrides", type=Path, default=here / "facade_overrides.json")
    ap.add_argument("--observed", type=Path, help="folder with {tile}.json from tools/observe (optional): real window positions, "
                    "used for the houses of the streets named in its streets.json and for no others")
    ap.add_argument("--shapes", type=Path, help="houses whose shape comes from the city's model: {id: {roofs, walls, foot}} (optional)")
    ap.add_argument("--observed-streets", type=Path, help="another list of streets than <observed>/streets.json")
    ap.add_argument("--districts", type=Path, default=here.resolve().parents[1] / "regions/de-0211-duesseldorf/content/districts.json", help="outlines of the districts (optional)")
    ap.add_argument("--old-town", default="Altstadt", help="the district whose houses follow old_town.py; empty: none")
    ap.add_argument("--landmarks", type=Path, nargs="*", default=[], help="landmark folders (tools/bake/landmarks/build.py): "
                    "the buildings their manifest lists under `replaces` are left out completely")
    a = ap.parse_args()
    replaced = {i for d in a.landmarks for i in json.loads((d / "manifest.json").read_text())["replaces"]}
    ek, nk = (int(v) for v in a.state_tile.split("_"))
    t0 = time.time()
    g = Generator(a.raw, ek, nk, a.facades, a.layers, a.overrides, a.observed, a.observed_streets,
                  old_town.district_outline(a.districts, a.old_town) if a.old_town and a.districts.exists() else None, a.shapes)
    g.analyse()
    log(f"  analysed at {time.time() - t0:.1f}s")
    if replaced:  # they stay in the list (other buildings refer to it by position) but are not built
        log(f"  left out for landmark models: {sum(b.id in replaced for b in g.buildings)} of {len(replaced)} listed buildings")
    for b in g.buildings:
        if b.id not in replaced:
            g.build(b)
    write_kit(a.out)
    tx, tz = int(g.x0 // TILE), int(g.z0 // TILE)
    rep = g.write(a.out, [f"{tx + i}_{tz + j}" for j in range(2) for i in range(2)])
    marks = sorted((b for b in g.buildings if b.kind == "landmark"), key=lambda b: -b.area)
    (a.out / "landmarks.json").write_text(json.dumps([{
        "id": b.id, "fn": b.fn, "tile": b.tile, "x": round(float(b.centre[0]), 1), "z": round(float(b.centre[1]), 1), "area": round(b.area), "height": round(float(b.height), 1),
        "name": b.name} for b in marks], indent=1, ensure_ascii=False))
    (a.out / "lowered.json").write_text(json.dumps(g.lowered))
    for r in rep:
        log("  ", json.dumps(r))
    kinds = Counter(f"{b.fn} -> {b.kind}" for b in g.buildings)
    log("  codes:", json.dumps(dict(kinds.most_common())))
    log("  parts:", dict(g.stats.most_common()))
    log(f"  heights lowered (tree or roof above a small shed or canopy): {len(g.lowered)}")
    log("  materials:", dict(Counter(b.mat for b in g.buildings)))
    log(f"total near {sum(r['nearTris'] + r['instTris'] for r in rep):,} triangles ({sum(r['instances'] for r in rep):,} instances), far {sum(r['farTris'] for r in rep):,}, "
        f"{sum(sum(r['files'].values()) for r in rep) / 1e6:.1f} MB, {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
