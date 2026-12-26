# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "rasterio", "lxml", "mapbox-earcut", "pillow", "pyproj", "scipy", "shapely>=2"]
# ///
"""Bake: NRW open data -> game world tiles.

Reads state tiles (1 km, EPSG:25832) from --raw and writes 500 m game tiles to
--out, in the layout of docs/contracts/world.md. Run with:

    uv run tools/bake/bake.py --raw data/raw --out worlds/my-bake \\
        --layers $GAME_DATA/layers --facades $GAME_DATA/facades

--out is a folder of your own: the bake replaces files in place, so never name
one that was downloaded or is served. If it already has houses, roads, bridges or
landmarks, name their folders again or give --parts-later; else the run stops.

--layers (osm_layer.py, trees.py, surface.py, fill_gaps.py) and --facades
(facades.py) are optional; without them the tiles lack trees, map layer and
measured wall colours.

Needs per state tile: dgm1_32_{E}_{N}_1_nw_*.tif, dop10rgbi_32_{E}_{N}_1_nw_*.jp2,
LoD2_32_{E}_{N}_1_NW.gml. Tiles are named by their south-west corner in km.
"""
import argparse
import ctypes
import functools
import hashlib
import json
import os
import re
import shutil
import struct
import sys
import time
from collections import Counter
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import rasterio
from lxml import etree
from PIL import Image
from pyproj import Transformer

import barriers
import tree_clearance

# 2: wall colour and windows depend on the building's function
# 3: COLOR_0 in linear light, measured wall colours, map layer, trees, ground classes
BAKE_VERSION = 3
E0, N0 = 351000.0, 5669000.0  # world origin (contract rule 1)
TILE = 500  # metres
STEP = 2  # metres between height samples
NS = TILE // STEP + 1  # 251 samples per side, edges shared
GML = "{http://www.opengis.net/gml}"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"

# All colours in this file and in its JSON inputs and outputs are sRGB 0..1; only
# COLOR_0 in buildings.glb is linear (to_linear).
# wall colours: renders, bricks and clinker of the Rhineland
PALETTE = [
    (0.93, 0.90, 0.82), (0.90, 0.88, 0.84), (0.85, 0.82, 0.74), (0.96, 0.94, 0.90),
    (0.80, 0.76, 0.66), (0.62, 0.36, 0.28), (0.55, 0.30, 0.24), (0.70, 0.45, 0.33),
    (0.88, 0.80, 0.60), (0.74, 0.72, 0.70), (0.48, 0.33, 0.28), (0.83, 0.70, 0.62),
]

# Colours by function code (ALKIS "Gebäudefunktion" / "Bauwerksfunktion") where the
# random palette would be plainly wrong.
SCHLOSS_PINK = (0.90, 0.71, 0.68)  # 31001_3031 Schloss: Schloss Benrath is pink
OPEN_CANOPY = ("51009_1610", "51009_1611")  # roofs on posts: carports, shelters
LOWERED_HEIGHT = 2.7  # metres, as in facade_gen.py
STONE = (0.74, 0.72, 0.68)  # 51009_*: walls, monuments, canopies
CONCRETE = (0.62, 0.62, 0.60)  # 53001_*: bridges, 51002/51003/51006: towers, tanks, stands


def is_house(fn: str, height: float) -> bool:
    """True for buildings that get windows; garages, sheds, walls and bridges do not."""
    if not fn.startswith("31001_") or height < 3.2:
        return False
    code = fn[6:]
    return not (code.startswith("246") or code.startswith("27"))


def function_colour(fn: str):
    """Colour that follows from the function code alone, or None."""
    if fn == "31001_3031":
        return np.array(SCHLOSS_PINK)
    if fn.startswith("51009_"):
        return np.array(STONE)
    if fn.startswith("5"):
        return np.array(CONCRETE)
    return None


def wall_colour(bid: str, fn: str):
    fixed = function_colour(fn)
    if fixed is not None:
        return fixed
    h = int(hashlib.md5(bid.encode()).hexdigest()[:8], 16)
    return np.array(PALETTE[h % len(PALETTE)]) * (0.92 + 0.16 * ((h >> 8) % 100) / 100)


def to_linear(srgb):
    """Exact sRGB transfer function, sRGB 0..1 -> linear 0..1. The only place where colours are converted."""
    c = np.clip(np.asarray(srgb, np.float64), 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


HERE = Path(__file__).resolve().parent
COLOUR_OVERRIDES = json.loads((HERE / "colour_overrides.json").read_text())
OUTLINE_OVERRIDES = json.loads((HERE / "outline_overrides.json").read_text())


def pick_colours(bid: str, fn: str, n_walls: int, rec):
    """(building colour, one colour per wall polygon, roof colour or None, where from), sRGB.
    `rec` is the building's entry in the facades file or None. Order: hand-set colour,
    measured colour, function code, palette. An entry with ok = false holds the colour of the
    neighbouring houses: fine for a house, wrong for a wall or bridge, so there the function
    code wins."""
    hand = COLOUR_OVERRIDES.get(bid, {})
    roof = hand.get("roof") or (rec or {}).get("roof")
    if "wall" in hand:
        return hand["wall"], [hand["wall"]] * n_walls, roof, "override"
    if rec and (rec["ok"] or function_colour(fn) is None):
        walls = rec["walls"] if len(rec["walls"]) == n_walls else [rec["wall"]] * n_walls
        return rec["wall"], walls, roof, "measured" if rec["ok"] else "neighbours"
    base = np.clip(wall_colour(bid, fn), 0, 1)
    return base, [base] * n_walls, roof, "rule"


Image.MAX_IMAGE_PIXELS = None


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- coordinates
_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:25832", always_xy=True)


def latlon_to_world(lat, lon):
    e, n = _to_utm.transform(lon, lat)
    return e - E0, -(n - N0)


# ---------------------------------------------------------------- terrain
class Terrain:
    """Mosaic of all DGM1 state tiles found, sampled with bilinear interpolation."""

    def __init__(self, raw: Path, keys):
        self.tiles = {}
        for ek, nk in keys:
            f = find(raw, f"dgm1_32_{ek}_{nk}_1_nw_*.tif")
            with rasterio.open(f) as r:
                z = r.read(1).astype(np.float32)
                if r.nodata is not None:
                    bad = z == r.nodata
                    if bad.any():
                        z[bad] = z[~bad].min() if (~bad).any() else 0.0
            assert z.shape == (1000, 1000), f"{f}: unexpected size {z.shape}"
            self.tiles[(ek, nk)] = z
        eks = [k[0] for k in self.tiles]
        nks = [k[1] for k in self.tiles]
        self.e_min, self.n_min = min(eks) * 1000.0, min(nks) * 1000.0
        w, h = (max(eks) - min(eks) + 1) * 1000, (max(nks) - min(nks) + 1) * 1000
        self.grid = np.full((h, w), np.nan, np.float32)  # row 0 = north
        self.n_top = self.n_min + h
        for (ek, nk), z in self.tiles.items():
            c = int(ek * 1000 - self.e_min)
            r = int(self.n_top - (nk + 1) * 1000)
            self.grid[r : r + 1000, c : c + 1000] = z
        self.have = ~np.isnan(self.grid)
        # where a square beside known ground is missing, its first metres continue that ground: points on the
        # border lie between both, and the low filling would pull them down
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            for _ in range(2):
                near = np.roll(self.grid, step, axis)
                near[(0 if step > 0 else -1,) if axis == 0 else (slice(None), 0 if step > 0 else -1)] = np.nan
                gap = np.isnan(self.grid) & ~np.isnan(near)
                self.grid[gap] = near[gap]
        self.grid[np.isnan(self.grid)] = np.nanmin(self.grid)

    def sample(self, e, n):
        """Heights at ETRS89/UTM32 points (arrays). Pixel centres sit at +0.5 m."""
        fx = np.clip(np.asarray(e, np.float64) - self.e_min - 0.5, 0, self.grid.shape[1] - 1)
        fy = np.clip(self.n_top - np.asarray(n, np.float64) - 0.5, 0, self.grid.shape[0] - 1)
        x0 = np.floor(fx).astype(int)
        y0 = np.floor(fy).astype(int)
        x1 = np.minimum(x0 + 1, self.grid.shape[1] - 1)
        y1 = np.minimum(y0 + 1, self.grid.shape[0] - 1)
        tx, ty = fx - x0, fy - y0
        g = self.grid
        top = g[y0, x0] * (1 - tx) + g[y0, x1] * tx
        bot = g[y1, x0] * (1 - tx) + g[y1, x1] * tx
        return (top * (1 - ty) + bot * ty).astype(np.float32)


def find(raw: Path, pattern: str) -> Path:
    hits = sorted(raw.glob(pattern))
    if not hits:
        raise FileNotFoundError(f"{raw}/{pattern}")
    return hits[-1]  # newest year


# ---------------------------------------------------------------- buildings
def ring_coords(ring):
    pl = ring.find(GML + "posList")
    text = pl.text if pl is not None else " ".join(p.text for p in ring.findall(GML + "pos"))
    c = np.array(text.split(), np.float64).reshape(-1, 3)
    return c[:-1] if len(c) > 1 and np.allclose(c[0], c[-1]) else c


def to_world(c):
    """(E, N, H) -> (x, y, z). A proper rotation, so polygon winding is kept."""
    return np.column_stack([c[:, 0] - E0, c[:, 2], -(c[:, 1] - N0)])


def newell(p):
    q = np.roll(p, -1, axis=0)
    return np.array([
        np.sum((p[:, 1] - q[:, 1]) * (p[:, 2] + q[:, 2])),
        np.sum((p[:, 2] - q[:, 2]) * (p[:, 0] + q[:, 0])),
        np.sum((p[:, 0] - q[:, 0]) * (p[:, 1] + q[:, 1])),
    ])


def triangulate(rings, normal):
    """Earcut in the polygon's dominant plane; triangles wound to match `normal`."""
    pts = np.vstack(rings)
    drop = int(np.argmax(np.abs(normal)))
    keep = [a for a in range(3) if a != drop]
    flat = np.ascontiguousarray(pts[:, keep] - pts[:, keep].min(axis=0))
    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    idx = earcut.triangulate_float64(flat, ends).reshape(-1, 3)
    if len(idx) == 0:
        return pts, idx
    a, b, c = pts[idx[:, 0]], pts[idx[:, 1]], pts[idx[:, 2]]
    flip = np.einsum("ij,j->i", np.cross(b - a, c - a), normal) < 0
    idx[flip] = idx[flip][:, ::-1]
    return pts, idx


class MeshBuf:
    def __init__(self, with_color=False):
        self.pos, self.nrm, self.uv, self.col, self.idx = [], [], [], [], []
        self.n = 0
        self.with_color = with_color

    def add(self, pos, nrm, uv, idx, col=None):
        self.pos.append(pos)
        self.nrm.append(np.broadcast_to(nrm, pos.shape))
        self.uv.append(uv)
        if self.with_color:
            self.col.append(np.broadcast_to(col, pos.shape))
        self.idx.append(idx + self.n)
        self.n += len(pos)

    def arrays(self):
        if not self.pos:
            return None
        out = {
            "POSITION": np.vstack(self.pos).astype(np.float32),
            "NORMAL": np.vstack(self.nrm).astype(np.float32),
            "TEXCOORD_0": np.vstack(self.uv).astype(np.float32),
        }
        if self.with_color:
            out["COLOR_0"] = np.vstack(self.col).astype(np.float32)
        return out, np.vstack(self.idx).astype(np.uint32).reshape(-1)


def read_buildings(gml: Path):
    """Yields (id, function, roofs, walls, footprint) per building, in world coordinates.
    roofs/walls: lists of (rings, normal). footprint: list of outer rings as (x, z)."""
    for _, b in etree.iterparse(str(gml), tag=[BLDG + "Building"]):
        bid = b.get(GML + "id") or ""
        fn = b.find(BLDG + "function")
        surfaces = {"RoofSurface": [], "WallSurface": [], "GroundSurface": []}
        for kind, out in surfaces.items():
            for s in b.iter(BLDG + kind):
                for poly in s.iter(GML + "Polygon"):
                    rings = [to_world(ring_coords(r)) for r in poly.iter(GML + "LinearRing")]
                    rings = [r for r in rings if len(r) >= 3]
                    if not rings:
                        continue
                    n = newell(rings[0])
                    ln = np.linalg.norm(n)
                    if ln < 1e-9:
                        continue
                    out.append((rings, n / ln))
        yield bid, (fn.text if fn is not None else ""), surfaces["RoofSurface"], surfaces["WallSurface"], [
            r[0][:, [0, 2]] for r, _ in surfaces["GroundSurface"]
        ]
        b.clear()


def add_building(buf, tile_origin, roofs, walls, colours, house: bool):
    """Appends one building to a tile's meshes. colours: sRGB, one per entry of `walls`."""
    x0, z0 = tile_origin
    y_min = min(r[:, 1].min() for rings, _ in roofs + walls for r in rings)
    for rings, n in roofs:
        pts, idx = triangulate(rings, n)
        if len(idx) == 0:
            continue
        uv = np.column_stack([(pts[:, 0] - x0) / TILE, 1 - (pts[:, 2] - z0) / TILE])
        buf["roofs"].add(pts, n, uv, idx)
    for (rings, n), colour in zip(walls, colours, strict=True):
        pts, idx = triangulate(rings, n)
        if len(idx) == 0:
            continue
        pts = pts.copy()
        tang = np.array([n[2], 0.0, -n[0]])
        lt = np.linalg.norm(tang)
        tang = tang / lt if lt > 1e-6 else np.array([1.0, 0.0, 0.0])
        u = pts @ tang
        # metres along the wall, metres above the base; v = -1 marks "not a house: no windows"
        uv = np.column_stack([u - u.min(), pts[:, 1] - y_min if house else np.full(len(pts), -1.0)])
        low = pts[:, 1] <= pts[:, 1].min() + 0.05
        pts[low, 1] -= 1.0  # walls reach 1 m into the ground: no gaps on slopes
        buf["walls"].add(pts, n, uv, idx, to_linear(colour))


def footprint(bid, fn, height, ring, wall, roof, colour_from, **extra):
    entry = {
        "id": bid, "fn": fn, "h": round(float(height), 1),
        "ring": [round(float(v), 1) for v in np.reshape(ring, -1)],
        "wall": [round(float(v), 3) for v in wall], "wallFrom": colour_from, **extra,
    }
    if roof is not None:
        entry["roof"] = [round(float(v), 3) for v in roof]
    return entry


def raise_outline(rings, base, height):
    """Plain block with a flat roof over an outline: (roofs, walls) as read_buildings gives them."""
    top = base + height
    at = lambda ring, y: np.column_stack([ring[:, 0], np.full(len(ring), y), ring[:, 1]])
    rings = [np.reshape(r, (-1, 2)).astype(np.float64) for r in rings]
    walls = []
    for k, ring in enumerate(rings):
        nxt = np.roll(ring, -1, axis=0)
        area = np.sum(ring[:, 0] * nxt[:, 1] - nxt[:, 0] * ring[:, 1])
        side = (1 if area > 0 else -1) * (1 if k == 0 else -1)  # walls face away from the solid, into holes
        for p, q in zip(ring, nxt):
            d = q - p
            length = np.hypot(*d)
            if length < 0.01:
                continue
            quad = np.array([[p[0], base, p[1]], [q[0], base, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]])
            walls.append(([quad], np.array([d[1], 0.0, -d[0]]) * side / length))
    return [([at(r, top) for r in rings], np.array([0.0, 1.0, 0.0]))], walls


# ---------------------------------------------------------------- map layer
TREE = np.dtype([("x", "<u2"), ("z", "<u2"), ("y", "<f4"), ("h", "<u2"), ("r", "<u2"),
                 ("kind", "u1"), ("species", "u1"), ("flags", "u1"), ("seed", "u1")])
SHRUB = np.dtype([("x", "<u2"), ("z", "<u2"), ("h", "<u2"), ("hedge", "u1"), ("seed", "u1")])
CREDITS = ["Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0", "© OpenStreetMap contributors, ODbL 1.0"]
TREE_KIND = {"broadleaf": 0, "conifer": 1, "unknown": 2}
TILE_FILES = ["height.bin", "ground.webp", "ground_far.webp", "buildings.glb", "buildings_col.bin", "data.json",
              "trees.bin", "shrubs.bin", "surface.png", "furniture.json"]


def load_layer(layers, tid):
    """The layer files of a game tile, or None if there is no folder for it."""
    if layers is None or not (layers / tid).is_dir():
        return None
    read = lambda name: json.loads((layers / tid / name).read_text())
    return {"osm": read("osm.json"), "trees": read("trees.json"), "generated": read("generated.json"),
            "surface": read("surface.json"), "png": layers / tid / "surface.png"}


def ground_at(heights, x0, z0, x, z):
    """groundAt() of the game: cells split along the diagonal (i+1, j)-(i, j+1)."""
    fx = np.clip((np.asarray(x, np.float64) - x0) / STEP, 0, NS - 1 - 1e-9)
    fz = np.clip((np.asarray(z, np.float64) - z0) / STEP, 0, NS - 1 - 1e-9)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    a, b, c, d = heights[j, i], heights[j, i + 1], heights[j + 1, i], heights[j + 1, i + 1]
    return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))


def seed(text: str) -> int:
    return hashlib.md5(text.encode()).digest()[0]


def write_greenery(d: Path, doc, heights, x0, z0):
    """trees.bin and shrubs.bin. Returns the tile's species list (index 1 = first entry)."""
    cm = lambda rows, key, origin=0: [round((t[key] - origin) * 100) for t in rows]
    trees, shrubs = doc["trees"], doc["shrubs"]
    species = sorted({(t["species"], t.get("speciesDe", "")) for t in trees if t.get("species")})
    assert len(species) < 256
    a = np.zeros(len(trees), TREE)
    a["x"], a["z"], a["h"], a["r"] = cm(trees, "x", x0), cm(trees, "z", z0), cm(trees, "h"), cm(trees, "r")
    a["y"] = ground_at(heights, x0, z0, [t["x"] for t in trees], [t["z"] for t in trees])
    a["kind"] = [TREE_KIND[t["kind"]] for t in trees]
    a["species"] = [species.index((t["species"], t.get("speciesDe", ""))) + 1 if t.get("species") else 0 for t in trees]
    a["flags"] = [(1 if t.get("row") else 0) | (2 if t.get("guess") else 0) | t.get("room", 0) << 2 for t in trees]
    a["seed"] = [seed(t["id"]) for t in trees]
    b = np.zeros(len(shrubs), SHRUB)
    b["x"], b["z"], b["h"] = cm(shrubs, "x", x0), cm(shrubs, "z", z0), cm(shrubs, "h")
    b["hedge"] = [bool(s.get("hedge")) for s in shrubs]
    b["seed"] = [seed(f"{s['x']}_{s['z']}") for s in shrubs]
    for name, arr in (("trees.bin", a), ("shrubs.bin", b)):
        (d / name).write_bytes(struct.pack("<I", len(arr)) + arr.tobytes())
    return [{"name": n, "de": de} for n, de in species]


def clear_streets(tid, layer, roads, bridges, layers, rings):
    """Moves trunks out of the streets as they are drawn (tree_clearance.py). Changes `layer`; returns what was done."""
    osm = {}
    def osm_of(t):
        if t not in osm:
            f = layers / t / "osm.json"
            osm[t] = json.loads(f.read_text()) if f.exists() else None
        return osm[t]
    ground = tree_clearance.Ground(tid, roads, bridges, osm_of, rings, [(p["x"], p["z"]) for p in layer["generated"]["points"]])
    doc = layer["trees"]
    trees, report = tree_clearance.settle_tile(ground, doc["trees"])
    shrubs, cut, lines = tree_clearance.clear_hedges(ground, doc["shrubs"], layer["osm"]["lines"])
    layer["trees"] = doc | {"trees": trees, "shrubs": shrubs}
    layer["osm"] = layer["osm"] | {"lines": lines}
    log(f"  {tid}: {report['offending']} of {report['trees']} trees too close to a street, {len(report['moved'])} moved, "
        f"{len(report['removed'])} left out, {len(cut)} cells of low green left out")
    return report | {"shrubsRemoved": cut}


def map_lists(osm):
    """osm.json -> the lists of data.json (docs/contracts/world.md)."""
    points = []
    for p in osm["points"]:
        if p["kind"] == "tree":  # already in trees.bin
            continue
        p = dict(p)
        if "place" in p:  # the mapped spot lies on the car lanes
            p["x"], p["z"] = p.pop("place")
        points.append(p)
    wet = ("water", "pool")
    return {
        "roads": osm["roads"],
        "rails": [r for r in osm["rails"] if r["class"] != "abandoned"],
        "water": [{"id": w["id"], "kind": w["class"], **{k: v for k, v in w.items() if k not in ("id", "class")}} for w in osm["waterways"]]
        + [a for a in osm["areas"] if a["kind"] in wet],
        "barriers": [b for b in osm["lines"] if b["kind"] not in ("tree_row", "embankment")],
        "areas": [a for a in osm["areas"] if a["kind"] not in wet],
        "points": points, "pois": osm["pois"], "entrances": osm["entrances"], "names": osm["names"],
    }


# ---------------------------------------------------------------- GLB writer
def write_glb(path: Path, meshes):
    """meshes: list of (name, attrs dict, uint32 indices). Minimal glTF 2.0 binary."""
    chunks, views, accessors, gl_meshes, nodes = [], [], [], [], []
    offset = 0

    def add(arr, target, type_, comp, minmax=False):
        nonlocal offset
        b = arr.tobytes()
        pad = (-len(b)) % 4
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(b), "target": target})
        chunks.append(b + b"\0" * pad)
        offset += len(b) + pad
        acc = {"bufferView": len(views) - 1, "componentType": comp, "count": int(len(arr)), "type": type_}
        if minmax:
            acc["min"] = [float(v) for v in arr.min(axis=0)]
            acc["max"] = [float(v) for v in arr.max(axis=0)]
        accessors.append(acc)
        return len(accessors) - 1

    types = {"POSITION": "VEC3", "NORMAL": "VEC3", "TEXCOORD_0": "VEC2", "COLOR_0": "VEC3"}
    for name, attrs, idx in meshes:
        prim = {"attributes": {}, "mode": 4}
        for k, a in attrs.items():
            prim["attributes"][k] = add(a, 34962, types[k], 5126, minmax=(k == "POSITION"))
        prim["indices"] = add(idx, 34963, "SCALAR", 5125)
        gl_meshes.append({"name": name, "primitives": [prim]})
        nodes.append({"name": name, "mesh": len(gl_meshes) - 1})
    doc = {
        "asset": {"version": "2.0", "generator": "suedwaerts-bake"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": gl_meshes,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": offset}],
    }
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    binb = b"".join(chunks)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(binb)))
        f.write(struct.pack("<I4s", len(js), b"JSON") + js)
        f.write(struct.pack("<I4s", len(binb), b"BIN\0") + binb)


# ---------------------------------------------------------------- one state tile
def dump(path: Path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def tile_id(ix, iz):
    return f"{ix}_{iz}"


def cut_stretch(line, part):
    """A barrier's line (flat x, z) without the stretch "from (x, z) to (x, z)" of a landmark's manifest:
    the pieces before and after it that still have two points."""
    import re
    nums = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", part.split(";")[0])]
    assert len(nums) == 4, f"cannot read the stretch: {part}"
    pts = np.asarray(line, float).reshape(-1, 2)
    ia, ib = sorted(int(np.argmin(np.hypot(*(pts - np.array(p)).T))) for p in (nums[:2], nums[2:]))
    found = [bool(np.hypot(*(pts - np.array(p)).T).min() < 1.0) for p in (nums[:2], nums[2:])]
    if not any(found):  # a line is cut at tile borders: this piece lies in another tile, beside the stretch
        return [[round(float(v), 1) for v in pts.ravel()]]
    assert all(found), f"only one end of the stretch is a point of this piece of the line: {part}"
    return [[round(float(v), 1) for v in piece.ravel()] for piece in (pts[: ia + 1], pts[ib:]) if len(piece) >= 2]


def raise_missing(tid, layer, buf, tile_origin, terrain, baked):
    """Buildings that only OpenStreetMap has, as plain blocks. Returns how many were raised."""
    raised = 0
    for m in layer["osm"]["missingBuildings"]:
        hand = OUTLINE_OVERRIDES.get(m["id"], {})
        if hand.get("skip") or hand.get("stateTile") in baked:
            log(f"  {tid}: outline {m['id']} not raised: {hand['note']}")
            continue
        height = hand.get("height", m["measuredHeight"])
        outline = np.reshape(m["rings"][0], (-1, 2))
        base = float(terrain.sample(outline[:, 0] + E0, N0 - outline[:, 1]).min())
        roofs, walls = raise_outline(m["rings"], base, height)
        fn = f"osm:{m['type']}"
        house = height >= 3.2 and m["type"] not in ("garage", "garages", "shed", "roof", "carport", "hut")
        wall, colours, roof, colour_from = pick_colours(m["id"], fn, len(walls), None)
        add_building(buf, tile_origin, roofs, walls, colours, house)
        buf["foot"].append(footprint(m["id"], fn, height, outline, wall, roof, colour_from, source="outline"))
        raised += 1
    return raised


@functools.lru_cache(1)
def ring_tiles():
    f = Path(os.environ.get("AREA_HOME", "")) / "tiles.json" if os.environ.get("AREA_HOME") else None
    return {t["id"] for t in json.loads(f.read_text())["tiles"] if t.get("ring")} if f and f.exists() else set()


def meet_kept(heights, ix, iz, out, kept):
    """Border samples shared with a tile that this run leaves as it is take its values: an earlier bake
    without the neighbour's terrain file is up to a few centimetres off there."""
    for dx, dz, mine, theirs in ((1, 0, np.s_[:, -1], np.s_[:, 0]), (-1, 0, np.s_[:, 0], np.s_[:, -1]), (0, 1, np.s_[-1], np.s_[0]), (0, -1, np.s_[0], np.s_[-1]),
                                 (1, 1, np.s_[-1, -1], np.s_[0, 0]), (1, -1, np.s_[0, -1], np.s_[-1, 0]), (-1, 1, np.s_[-1, 0], np.s_[0, -1]), (-1, -1, np.s_[0, 0], np.s_[-1, -1])):
        tid = tile_id(ix + dx, iz + dz)
        if tid in kept and (out / "tiles" / tid / "height.bin").exists():  # missing after a bake that stopped: that tile is baked again and meets this one
            theirs_h = np.fromfile(out / "tiles" / tid / "height.bin", "<f4").reshape(NS, NS)[theirs]
            log(f"  border with {tid}: moved by at most {np.abs(heights[mine] - theirs_h).max():.3f} m to meet it")
            # between two tiles of the city's rings a larger difference is an older run of the levelling or the bridges there: that tile
            # is baked again and has the same source on the border
            heights[mine] = np.where(np.abs(heights[mine] - theirs_h) > 0.06, heights[mine], theirs_h) if {tid, tile_id(ix, iz)} <= ring_tiles() else theirs_h


def clone(src, dst):
    """Copy that takes no space on the Mac's file system until one of the two changes; a plain copy elsewhere."""
    try:
        if ctypes.CDLL(None).clonefile(os.fsencode(src), os.fsencode(dst), 0) == 0:
            return dst
    except AttributeError:
        pass
    return shutil.copyfile(src, dst)


ROAD_FILES = ["roads.glb", "markings.glb", "collision.bin", "edges.json", "terrain_hide.bin"]  # what the game reads of --roads


def patch_surface(src, patch, dst):
    """surface.png with the ground classes of the real streets laid over it (0 = keep)."""
    base, over = np.array(Image.open(src)), np.array(Image.open(patch))
    assert base.shape == over.shape and base.dtype == over.dtype == np.uint8, f"{patch} does not fit {src}"
    Image.fromarray(np.where(over > 0, over, base)).save(dst, optimize=True)


def cut_boxes(pos, idx, boxes):
    """Takes the part of every triangle that lies inside one of the upright boxes of carve.json away."""
    tris = [pos[idx[k : k + 3]].astype(np.float64) for k in range(0, len(idx), 3)]
    for b in boxes:
        c, a, (hu, hv), (y0, y1) = np.array(b["centre"]), np.array(b["along"]), b["half"], b["y"]
        u, v = np.array([a[0], 0.0, a[1]]), np.array([-a[1], 0.0, a[0]])
        c3 = np.array([c[0], 0.0, c[1]])
        up = np.array([0.0, 1.0, 0.0])
        # inside the box: n . p <= d for all six
        planes = [(u, u @ c3 + hu), (-u, -(u @ c3) + hu), (v, v @ c3 + hv), (-v, -(v @ c3) + hv), (up, y1), (-up, -y0)]
        reach = float(np.hypot(hu, hv))
        out = []
        for t in tris:
            lo, hi = t.min(axis=0), t.max(axis=0)
            if hi[0] < c[0] - reach or lo[0] > c[0] + reach or hi[2] < c[1] - reach or lo[2] > c[1] + reach or hi[1] < y0 or lo[1] > y1:
                out.append(t)
                continue
            rest = [p for p in t]
            for n, d in planes:
                outside, inside = [], []
                for i in range(len(rest)):
                    p, q = rest[i], rest[(i + 1) % len(rest)]
                    dp, dq = n @ p - d, n @ q - d
                    (inside if dp <= 0 else outside).append(p)
                    if (dp <= 0) != (dq <= 0):
                        m = p + (q - p) * (dp / (dp - dq))
                        inside.append(m)
                        outside.append(m)
                for k in range(1, len(outside) - 1):
                    out.append(np.array([outside[0], outside[k], outside[k + 1]]))
                rest = inside
                if len(rest) < 3:
                    break
        tris = [t for t in out if np.linalg.norm(np.cross(t[1] - t[0], t[2] - t[0])) > 1e-6]
    cp = np.array(tris, np.float32).reshape(-1, 3)
    return cp, np.arange(len(cp), dtype=np.uint32)


def show_edited_ground(path: Path, points, tile):
    """terrain_hide.bin marks ground triangles below streets; one with an edited corner is drawn again."""
    bits = np.fromfile(path, np.uint8)
    n = NS - 1
    shown = 0
    for px, pz, _new, _old in points:
        i, j = round((px - tile["x0"]) / STEP), round((pz - tile["z0"]) / STEP)
        for ci, cj in ((i - 1, j - 1), (i, j - 1), (i - 1, j), (i, j)):  # the cells around the point
            if not (0 <= ci < n and 0 <= cj < n):
                continue
            a, b, c, d = (ci, cj), (ci + 1, cj), (ci, cj + 1), (ci + 1, cj + 1)
            for k, corners in ((2 * (cj * n + ci), (a, c, b)), (2 * (cj * n + ci) + 1, (b, c, d))):  # as buildGroundGeometry
                if (i, j) in corners and bits[k >> 3] >> (k & 7) & 1:
                    bits[k >> 3] &= ~(1 << (k & 7)) & 0xFF
                    shown += 1
    bits.tofile(path)
    log(f"  {tile['id']}: {shown} ground triangles below streets shown again (edited for bridges)")


def bake_state_tile(raw: Path, out: Path, ek: int, nk: int, terrain: Terrain, layers=None, facades=None, baked=(), lowered=None, landmarks=(), roads=None, bridges=None, tree_log=None, kept=()):
    t0 = time.time()
    e_min, n_min = ek * 1000.0, nk * 1000.0
    n_top = n_min + 1000.0
    made = []

    with rasterio.open(find(raw, f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
        photo = np.moveaxis(r.read([1, 2, 3]), 0, -1)
    assert photo.shape[:2] == (10000, 10000), photo.shape
    log(f"  photo read {time.time() - t0:.1f}s")

    # game tiles inside this state tile
    subs = []
    for sx in (0, 1):
        for sn in (0, 1):
            x0 = e_min - E0 + sx * TILE
            z0 = -(n_min + (sn + 1) * TILE - N0)  # north edge of the game tile
            subs.append((int(round(x0 / TILE)), int(round(z0 / TILE)), x0, z0))

    # "open": canopies on posts (carports, shelters). The detailed houses draw them open, so with
    # --houses they are kept out of the collision mesh; the plain meshes still show them.
    bufs = {tile_id(ix, iz): {"roofs": MeshBuf(), "walls": MeshBuf(True), "open": {"roofs": MeshBuf(), "walls": MeshBuf(True)}, "foot": []} for ix, iz, _, _ in subs}
    origin = {tile_id(ix, iz): (x0, z0) for ix, iz, x0, z0 in subs}

    measured = {}
    if facades is not None:
        f = facades / f"{ek}_{nk}.json"
        if f.exists():
            measured = json.loads(f.read_text())
        else:
            log(f"  no wall colours: {f} is missing")
    stats = Counter()
    replaced = {i for m in landmarks for i in m["replaces"]}
    # solids of the state file that stand where a bridge model stands: parapets drawn as walls down
    # to the ground, decks as blocks. They get neither picture, collision nor outline.
    bridged = set(json.loads((bridges / "manifest.json").read_text())["replaces"]) if bridges else set()

    nb = 0
    for bid, fn, roofs, walls, foot in read_buildings(find(raw, f"LoD2_32_{ek}_{nk}_1_NW.gml")):
        if not roofs and not walls:
            continue
        allp = np.vstack([r for rings, _ in roofs + walls for r in rings])
        cx, cz = allp[:, 0].mean(), allp[:, 2].mean()
        # each building is in one state file only: a centre just outside still counts for the nearest tile of this file
        ix = int(np.clip(np.floor(cx / TILE), (e_min - E0) // TILE, (e_min - E0) // TILE + 1))
        iz = int(np.clip(np.floor(cz / TILE), (N0 - n_top) // TILE, (N0 - n_top) // TILE + 1))
        tid = tile_id(ix, iz)
        if bid in bridged:
            stats["bridge", "solids"] += 1
            continue
        if bid in replaced:  # a landmark model stands here instead; the outline stays in data.json
            height = allp[:, 1].max() - allp[:, 1].min()
            for ring in foot:
                bufs[tid]["foot"].append(footprint(bid, fn, height, ring, STONE, STONE, "landmark", source="landmark"))
            stats["landmark", "buildings"] += 1
            continue
        nb += 1
        height = allp[:, 1].max() - allp[:, 1].min()
        rec = measured.get(bid)
        if rec and len(rec["walls"]) != len(walls):
            log(f"  {bid}: {len(rec['walls'])} wall colours for {len(walls)} walls, using the building's colour")
        wall, colours, roof, colour_from = pick_colours(bid, fn, len(walls), rec)
        stats[colour_from, "buildings"] += 1
        stats[colour_from, "walls"] += len(walls)
        if lowered is not None and bid in lowered:  # recorded height was the tree above a small shed
            top = allp[:, 1].min() + LOWERED_HEIGHT
            for rings, _ in roofs + walls:
                for r in rings:
                    r[:, 1] = np.minimum(r[:, 1], top)
            height = min(height, LOWERED_HEIGHT)
            stats["lowered", "buildings"] += 1
        is_open = lowered is not None and fn.startswith(OPEN_CANOPY)
        stats["open", "buildings"] += is_open
        add_building(bufs[tid]["open"] if is_open else bufs[tid], origin[tid], roofs, walls, colours, is_house(fn, height))
        for ring in foot:
            bufs[tid]["foot"].append(footprint(bid, fn, height, ring, wall, roof, colour_from))
    log(f"  buildings: {nb} in {time.time() - t0:.1f}s")
    for k in ("override", "measured", "neighbours", "rule"):
        log(f"  wall colour {k}: {stats[k, 'buildings']} buildings, {stats[k, 'walls']} wall polygons")

    if lowered is not None:
        log(f"  detailed houses: {stats['open', 'buildings']} open canopies without collision, {stats['lowered', 'buildings']} sheds lowered")

    surface_classes = None
    for ix, iz, x0, z0 in subs:
        tid = tile_id(ix, iz)
        d = out / "tiles" / tid
        d.mkdir(parents=True, exist_ok=True)
        for name in TILE_FILES:  # nothing may survive from an earlier bake with other options
            (d / name).unlink(missing_ok=True)
        layer = load_layer(layers, tid)
        if layers is not None and layer is None:
            log(f"  {tid}: no folder in {layers}, tile gets no map layer")

        # height.bin: row j runs south (+z), column i runs east (+x)
        xs = x0 + np.arange(NS) * STEP
        zs = z0 + np.arange(NS) * STEP
        gx, gz = np.meshgrid(xs, zs)
        heights = terrain.sample(gx + E0, N0 - gz)
        if layers is not None and (layers / tid / "level.json").exists():  # heaps and pits of building sites on today's streets (full_area/heaps.py)
            for px, pz, new, _ in json.loads((layers / tid / "level.json").read_text())["points"]:
                heights[round((pz - z0) / STEP), round((px - x0) / STEP)] = new
        edit = json.loads((bridges / tid / "terrain_edit.json").read_text()) if bridges and (bridges / tid / "terrain_edit.json").exists() else None
        if edit:  # the ground below and beside bridges: sunk roads, pits, banks. Before the landmarks: where
            # both set a point (the passage through the school), the landmark's own floor counts
            set_points, off = 0, 0.0
            for px, pz, new, old in edit["points"]:
                i, j = (px - x0) / STEP, (pz - z0) / STEP
                if 0 <= i <= NS - 1 and 0 <= j <= NS - 1 and abs(i - round(i)) < 1e-6 and abs(j - round(j)) < 1e-6:
                    off = max(off, abs(float(heights[int(round(j)), int(round(i))]) - old))
                    heights[int(round(j)), int(round(i))] = new
                    set_points += 1
            if off > 0.005:  # the bridges were made for another terrain: bake them again (tools/bake/bridges.py)
                sys.exit(f"{tid}: the bridges expect another ground (up to {off:.3f} m off); bake the bridges again")
            log(f"  {tid}: {set_points} height samples set for bridges")
        meet_kept(heights, ix, iz, out, kept)
        if edit:  # what the bridges set also counts on the border: the neighbour may still carry the ground from before them
            for px, pz, new, old in edit["points"]:
                i, j = (px - x0) / STEP, (pz - z0) / STEP
                if 0 <= i <= NS - 1 and 0 <= j <= NS - 1 and abs(i - round(i)) < 1e-6 and abs(j - round(j)) < 1e-6:
                    heights[int(round(j)), int(round(i))] = new
        lowered_points = 0
        for m in landmarks:  # ground that would stick out of a landmark's steps and floors
            for px, pz, new, _old in m.get("terrain", {}).get("points", []):
                i, j = (px - x0) / STEP, (pz - z0) / STEP
                if 0 <= i <= NS - 1 and 0 <= j <= NS - 1 and abs(i - round(i)) < 1e-6 and abs(j - round(j)) < 1e-6:
                    heights[int(round(j)), int(round(i))] = new
                    lowered_points += 1
        if lowered_points:
            log(f"  {tid}: {lowered_points} height samples set for landmarks")
        heights.astype("<f4").tofile(d / "height.bin")

        # ground pictures
        c0 = int(round((x0 + E0 - e_min) * 10))
        r0 = int(round((n_top - (N0 - z0)) * 10))
        crop = Image.fromarray(photo[r0 : r0 + TILE * 10, c0 : c0 + TILE * 10])
        crop.resize((2048, 2048), Image.LANCZOS).save(d / "ground.webp", quality=82, method=4)
        crop.resize((512, 512), Image.LANCZOS).save(d / "ground_far.webp", quality=80, method=4)

        # buildings
        raised = raise_missing(tid, layer, bufs[tid], origin[tid], terrain, baked) if layer else 0
        meshes, col_pos, col_idx, nv = [], [], [], 0
        for name in ("roofs", "walls"):
            arr = bufs[tid][name].arrays()
            more = bufs[tid]["open"][name].arrays()
            if arr is not None:  # collision: solid buildings only
                col_pos.append(arr[0]["POSITION"])
                col_idx.append(arr[1] + nv)
                nv += len(arr[0]["POSITION"])
            if arr is not None and more is not None:
                arr = ({k: np.vstack([v, more[0][k]]) for k, v in arr[0].items()}, np.concatenate([arr[1], more[1] + len(arr[0]["POSITION"])]))
            arr = arr or more
            if arr is None:
                continue
            meshes.append((name, *arr))
        if meshes:
            write_glb(d / "buildings.glb", meshes)
        for m in landmarks:  # a landmark's own collision joins the tile its anchor lies in
            ax, ay, az = m["anchor"]
            if not (x0 <= ax < x0 + TILE and z0 <= az < z0 + TILE):
                continue
            for f in sorted(m["dir"].glob("*collision.bin")):
                lv, lt = (int(v) for v in np.fromfile(f, "<u4", 2))
                pos = np.fromfile(f, "<f4", lv * 3, offset=8).reshape(-1, 3) + np.array([ax, ay, az], np.float32)
                col_pos.append(pos.astype(np.float32))
                col_idx.append(np.fromfile(f, "<u4", lt * 3, offset=8 + 12 * lv) + nv)
                nv += lv
        carve = json.loads((bridges / tid / "carve.json").read_text())["boxes"] if bridges and (bridges / tid / "carve.json").exists() else []
        if carve and col_pos:  # passages through houses: the walls inside the boxes go
            cp, ci = np.vstack(col_pos), np.concatenate(col_idx)
            before = len(ci) // 3
            cp, ci = cut_boxes(cp, ci, carve)
            col_pos, col_idx, nv = [cp], [ci], len(cp)
            log(f"  {tid}: {len(carve)} passages cut, collision triangles {before} -> {len(ci) // 3}")
        f = bridges / tid / "collision.bin" if bridges else None
        if f and f.exists():  # the structures themselves, in world metres
            lv, lt = (int(v) for v in np.fromfile(f, "<u4", 2))
            if lt:
                col_pos.append(np.fromfile(f, "<f4", lv * 3, offset=8).reshape(-1, 3))
                col_idx.append(np.fromfile(f, "<u4", lt * 3, offset=8 + 12 * lv) + nv)
                nv += lv
        if col_pos:
            cp, ci = np.vstack(col_pos), np.concatenate(col_idx)
            with open(d / "buildings_col.bin", "wb") as f:
                f.write(struct.pack("<II", len(cp), len(ci) // 3))
                f.write(cp.astype("<f4").tobytes())
                f.write(ci.astype("<u4").tobytes())

        # map layer
        data = {"buildings": bufs[tid]["foot"], "roads": [], "water": [], "barriers": [], "trees": 0}
        extra = {}
        if layer:
            if roads:
                rings = [f["ring"] for b in bufs.values() for f in b["foot"]]
                tree_log[tid] = clear_streets(tid, layer, roads, bridges, layers, rings)
            data |= map_lists(layer["osm"]) | {"trees": len(layer["trees"]["trees"]), "credit": layer["osm"]["credit"]}
            listed = [i for m in landmarks for i in m.get("mapBarriersModelled", [])]
            modelled = {i for i in listed if isinstance(i, str)}
            parts = {i["id"]: i["part"] for i in listed if isinstance(i, dict)}  # only a stretch of the line is modelled
            if modelled or parts:  # walls and fences that a landmark model brings itself
                kept = []
                for b in data["barriers"]:
                    if b.get("id") in modelled:
                        continue
                    if b.get("id") in parts:
                        rest = cut_stretch(b["line"], parts[b["id"]])
                        kept += [b | {"line": line} | ({"id": f"{b['id']}-{n + 1}"} if n else {}) for n, line in enumerate(rest)]
                        log(f"  {tid}: barrier {b['id']}: the stretch a landmark models is cut out, {len(rest)} piece(s) stay")
                        continue
                    kept.append(b)
                if len(kept) != len(data["barriers"]):
                    log(f"  {tid}: {len(data['barriers']) - len(kept)} mapped barriers left to a landmark model")
                data["barriers"] = kept
            marked = {i for m in landmarks for k in ("mapWaterModelled", "mapPointsModelled") for i in m.get(k, [])}
            n_marked = 0
            for k in ("water", "points"):  # they stay for the map; the game draws nothing of its own there
                for e in data.get(k, []):
                    if e.get("id") in marked:
                        e["modelled"] = True
                        n_marked += 1
            if n_marked:
                log(f"  {tid}: {n_marked} mapped waters and points marked as part of a landmark model")
            top = heights
            if edit and edit.get("covered"):  # over a tunnel the ground is sunk and a solid cover lies at the old height: trees stand on it
                top = heights.copy()
                for px, pz, y in edit["covered"]:
                    top[round((pz - z0) / STEP), round((px - x0) / STEP)] = y
                deep = ground_at(top, x0, z0, [s["x"] for s in layer["trees"]["shrubs"]], [s["z"] for s in layer["trees"]["shrubs"]]) - ground_at(heights, x0, z0, [s["x"] for s in layer["trees"]["shrubs"]], [s["z"] for s in layer["trees"]["shrubs"]]) if layer["trees"]["shrubs"] else []
                layer["trees"] = layer["trees"] | {"shrubs": [s for s, q in zip(layer["trees"]["shrubs"], deep) if q < 0.3]}  # shrubs have no height of their own
            species = write_greenery(d, layer["trees"], top, x0, z0)
            patch = roads / tid / "surface_patch.png" if roads else None
            if patch and patch.exists():
                patch_surface(layer["png"], patch, d / "surface.png")
            else:
                shutil.copyfile(layer["png"], d / "surface.png")
            furniture = {"invented": True, "points": layer["generated"]["points"]}
            dump(d / "furniture.json", furniture)
            extra = {
                "treeSpecies": species,
                "counts": {k: len(v) for k, v in data.items() if isinstance(v, list) and k != "buildings"}
                | {"trees": data["trees"], "shrubs": len(layer["trees"]["shrubs"]), "furniture": len(furniture["points"]), "raised": raised},
            }
            classes = [{k: c[k] for k in ("value", "name", "debugColour")} for c in layer["surface"]["classes"]]
            assert surface_classes in (None, classes), f"{tid}: surface classes differ between tiles"
            surface_classes = classes
        dump(d / "data.json", data)

        files = {p.name: p.stat().st_size for p in sorted(d.iterdir()) if p.is_file()}
        made.append({
            "id": tid, "ix": ix, "iz": iz, "x0": x0, "z0": z0,
            "minY": round(float(heights.min()), 2), "maxY": round(float(heights.max()), 2),
            "buildings": len({b["id"] for b in bufs[tid]["foot"]}),
            "tris": int(sum(len(i) // 3 for _, _, i in meshes)),
            "files": files, **extra,
        })
    log(f"  state tile {ek}_{nk} done in {time.time() - t0:.1f}s")
    return made, surface_classes


# ---------------------------------------------------------------- spawn check
def point_in_ring(x, z, ring):
    xs, zs = ring[0::2], ring[1::2]
    inside = False
    j = len(xs) - 1
    for i in range(len(xs)):
        if (zs[i] > z) != (zs[j] > z) and x < (xs[j] - xs[i]) * (z - zs[i]) / (zs[j] - zs[i]) + xs[i]:
            inside = not inside
        j = i
    return inside


NO_SPAWN = {8: "water", 10: "railway ballast"}  # classes of surface.png


def spawn_spots(places_dir: Path):
    """(label, world x, world z) of every place, and of every spot in the pick-ups folder next to it."""
    for f in sorted(places_dir.glob("*.json")):
        p = json.loads(f.read_text())
        yield f"place {p['id']}", *latlon_to_world(*p["spawn"])
    for f in sorted((places_dir.parent / "pickups").glob("*.json")):
        p = json.loads(f.read_text())
        for i, s in enumerate(p["spots"]):
            yield f"pickup {p['id']} spot {i}", *latlon_to_world(*s)


def check_places(out: Path, places_dir: Path):
    manifest = json.loads((out / "manifest.json").read_text())
    tiles = {t["id"]: t for t in manifest["tiles"]}
    bad = 0
    for name, x, z in spawn_spots(places_dir):
        tid = tile_id(int(np.floor(x / TILE)), int(np.floor(z / TILE)))
        if tid not in tiles:
            log(f"  {name}: outside the baked area (tile {tid}) - skipped")
            continue
        data = json.loads((out / "tiles" / tid / "data.json").read_text())
        hit = next((b["id"] for b in data["buildings"] if point_in_ring(x, z, b["ring"])), None)
        ground = None
        if "surface.png" in tiles[tid]["files"]:
            px = Image.open(out / "tiles" / tid / "surface.png")
            ground = px.getpixel((int((x - tiles[tid]["x0"]) * px.width / TILE), int((z - tiles[tid]["z0"]) * px.height / TILE)))
        if not hit and ground in NO_SPAWN:  # no failure: the class can be wrong (dry basins are "water")
            log(f"  {name}: WARNING, spawn ({x:.1f}, {z:.1f}) is on ground class {NO_SPAWN[ground]}")
        elif hit:
            bad += 1
            log(f"  {name}: spawn ({x:.1f}, {z:.1f}) is INSIDE building {hit}")
        else:
            log(f"  {name}: ok at world ({x:.1f}, {z:.1f})")
    return bad


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, help="needed, except with --check-only: then GAME_RAW (tools/game_paths.py)")
    ap.add_argument("--out", type=Path, help="needed, except with --check-only: then GAME_WORLD")
    ap.add_argument("--tiles", help="state tiles as E_N,E_N (km); default: all complete ones in --raw")
    ap.add_argument("--layers", type=Path, help="folder with {tile}/osm.json, trees.json, surface.png, generated.json")
    ap.add_argument("--facades", type=Path, help="folder with {E}_{N}.json: measured wall colours")
    ap.add_argument("--houses", type=Path, help="output folder of facade_gen.py: detailed houses, copied to <out>/houses; "
                    "open canopies then get no collision and lowered sheds are lowered here too")
    ap.add_argument("--landmarks", type=Path, nargs="*", default=[], help="landmark folders (tools/bake/landmarks/build.py), copied to "
                    "<out>/landmarks/<name>: their `replaces` buildings are left out, their terrain points lower the "
                    "ground and their collision joins the tile of their anchor")
    ap.add_argument("--roads", type=Path, help="output folder of roads_geom.py: real street geometry, copied to <out>/roads; "
                    "its ground classes are laid over surface.png")
    ap.add_argument("--bridges", type=Path, help="output folder of bridges.py: bridges, flyover, underpasses and passages, copied to "
                    "<out>/bridges; the solids they replace are left out, their terrain points set and their collision added")
    ap.add_argument("--places", type=Path, help="folder of place files to check spawn points")
    ap.add_argument("--no-barriers", dest="barriers", action="store_false", help="leave out fences, walls, guard rails and gates (barriers.py)")
    ap.add_argument("--check-only", action="store_true")
    ap.add_argument("--parts-later", action="store_true", help="for a long row of runs: bake the tiles, leave <out>/houses, roads and landmarks as they are; end with --attach")
    ap.add_argument("--attach", action="store_true", help="bake no tile: only copy --houses, --roads and --landmarks and lay the streets' ground classes over surface.png of all tiles")
    a = ap.parse_args()
    if a.check_only:
        sys.path.append(str(HERE.parent))
        import game_paths
        a.raw, a.out = a.raw or game_paths.GAME_RAW, a.out or game_paths.GAME_WORLD
    elif a.raw is None or a.out is None:
        ap.error("the following arguments are required: --raw, --out")

    if not a.check_only:
        gone = [k for k in ("houses", "roads", "bridges", "landmarks") if not getattr(a, k) and (a.out / k).exists()]
        if gone and not a.parts_later:
            sys.exit(f"{a.out} has {', '.join(gone)}, and this run would remove them: nothing written or removed. "
                     f"Bake into a new folder, or name what they are made from ({', '.join('--' + k for k in gone)}), or keep them as they are "
                     "with --parts-later. If they are to go, remove them by hand first")
        keys = []
        if a.attach:
            pass
        elif a.tiles:
            keys = [tuple(int(v) for v in t.split("_")) for t in a.tiles.split(",")]
        else:
            for f in sorted(a.raw.glob("LoD2_32_*_1_NW.gml")):
                m = re.match(r"LoD2_32_(\d+)_(\d+)_1_NW", f.name)
                ek, nk = int(m[1]), int(m[2])
                if list(a.raw.glob(f"dgm1_32_{ek}_{nk}_1_nw_*.tif")) and list(a.raw.glob(f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")):
                    keys.append((ek, nk))
        if not keys and not a.attach:
            sys.exit("no complete state tiles in --raw")
        for folder in (a.layers, a.facades, a.roads, a.bridges):
            if folder is not None and not folder.is_dir():
                sys.exit(f"{folder} is not a folder")
        # tiles baked earlier that are not redone now stay, but only from the same bake version
        mf = a.out / "manifest.json"
        before = json.loads(mf.read_text()) if mf.exists() else {"version": BAKE_VERSION, "tiles": []}
        redone = {tile_id(int(ek * 1000 - E0) // TILE + i, int(N0 - (nk + 1) * 1000) // TILE + j) for ek, nk in keys for i in (0, 1) for j in (0, 1)}
        kept = [t for t in before["tiles"] if t["id"] not in redone]
        if kept and before["version"] != BAKE_VERSION:
            sys.exit(f"{a.out} holds tiles of bake version {before['version']} that this run would keep "
                     f"({', '.join(t['id'] for t in kept)}): bake all state tiles, or use an empty folder")
        log(f"baking {len(keys)} state tile(s): {keys}")
        # terrain also from neighbours, if their height file is present, so edges match
        dgm_keys = set()
        for f in a.raw.glob("dgm1_32_*_1_nw_*.tif"):
            m = re.match(r"dgm1_32_(\d+)_(\d+)_1_nw", f.name)
            k = (int(m[1]), int(m[2]))
            if not a.tiles or any(max(abs(k[0] - ek), abs(k[1] - nk)) <= 1 for ek, nk in keys):  # a whole city does not fit into memory
                dgm_keys.add(k)
        terrain = Terrain(a.raw, sorted(dgm_keys))
        a.out.mkdir(parents=True, exist_ok=True)
        tiles, classes = kept, before.get("surfaceClasses")
        marks = []
        moved_file = a.out / "trees-moved.json"  # what tree_clearance.py did, per tile; for check_world.py and for people
        tree_log = {t: r for t, r in (json.loads(moved_file.read_text()) if moved_file.exists() else {}).items() if t in {k["id"] for k in kept}}
        for folder in a.landmarks:
            marks.append(json.loads((folder / "manifest.json").read_text()) | {"dir": folder})
        lowered = None
        if a.houses is not None:
            if not (a.houses / "kit" / "kit.glb").exists():
                sys.exit(f"{a.houses} is not an output folder of facade_gen.py (kit/kit.glb is missing)")
            lowered = set(json.loads((a.houses / "lowered.json").read_text()))
        baked = {f"{ek}_{nk}" for ek, nk in keys} | {f"{(t['ix'] * TILE + int(E0)) // 1000}_{(int(N0) - (t['iz'] + 1) * TILE) // 1000}" for t in kept}
        for ek, nk in keys:
            log(f"state tile {ek}_{nk}")
            made, c = bake_state_tile(a.raw, a.out, ek, nk, terrain, a.layers, a.facades, baked, lowered, marks, a.roads, a.bridges, tree_log, {t["id"] for t in kept})
            tiles += made
            classes = c or classes
        moved_file.unlink(missing_ok=True)
        if tree_log:
            dump(moved_file, tree_log)
        for t in tiles if a.attach else []:
            png, patch = a.layers / t["id"] / "surface.png", a.roads / t["id"] / "surface_patch.png"
            if "surface.png" in t["files"] and png.exists() and patch.exists():
                patch_surface(png, patch, a.out / "tiles" / t["id"] / "surface.png")
                t["files"]["surface.png"] = (a.out / "tiles" / t["id"] / "surface.png").stat().st_size
        tiles.sort(key=lambda t: (t["iz"], t["ix"]))
        manifest = {
            "version": BAKE_VERSION,
            "origin": {"epsg": 25832, "e": E0, "n": N0},
            "tileSize": TILE, "step": STEP, "samples": NS,
            "bounds": {
                "x0": min(t["x0"] for t in tiles), "x1": max(t["x0"] for t in tiles) + TILE,
                "z0": min(t["z0"] for t in tiles), "z1": max(t["z0"] for t in tiles) + TILE,
            },
            "tiles": tiles,
        }
        if any("surface.png" in t["files"] for t in tiles):
            manifest["surfaceClasses"] = classes
            manifest["credits"] = CREDITS
        if a.parts_later:
            manifest |= {k: before[k] for k in ("houses", "roads", "bridges", "landmarks") if k in before}
            mf.write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
            log(f"manifest: {len(tiles)} game tiles; houses, streets and landmarks left as they were")
            return
        shutil.rmtree(a.out / "houses", ignore_errors=True)
        if a.houses is not None:  # detailed houses: copied as they are, formats in docs/contracts/world.md
            have = [t["id"] for t in tiles if (a.houses / t["id"] / "index.json").exists()]
            for sub in ["kit", *have]:
                shutil.copytree(a.houses / sub, a.out / "houses" / sub, copy_function=clone)
            size = sum(f.stat().st_size for f in (a.out / "houses").rglob("*") if f.is_file())
            manifest["houses"] = {"path": "houses", "tiles": have, "bytes": size}
            log(f"detailed houses: {len(have)} tiles, {size / 1e6:.1f} MB")
        shutil.rmtree(a.out / "roads", ignore_errors=True)
        if a.roads is not None:  # real streets: copied as they are, what they are for: docs/contracts/world.md, "Real streets"
            have = [t["id"] for t in tiles if (a.roads / t["id"] / "roads.glb").exists()]
            for tid in have:
                (a.out / "roads" / tid).mkdir(parents=True)
                for name in ROAD_FILES:
                    clone(a.roads / tid / name, a.out / "roads" / tid / name)
                settled = a.bridges / tid / "roads_collision.bin" if a.bridges else None
                if settled and settled.exists():  # pavements and kerbs on the ground as the bridges edited it
                    shutil.copyfile(settled, a.out / "roads" / tid / "collision.bin")
                    edit = json.loads((a.bridges / tid / "terrain_edit.json").read_text())
                    if "settleRoads" in edit:  # else only the pieces above tunnels are gone, and the tunnel has its own floor
                        show_edited_ground(a.out / "roads" / tid / "terrain_hide.bin", edit["points"], next(t for t in tiles if t["id"] == tid))
            size = sum(f.stat().st_size for f in (a.out / "roads").rglob("*") if f.is_file())
            manifest["roads"] = {"path": "roads", "tiles": have, "bytes": size}
            log(f"real streets: {len(have)} tiles, {size / 1e6:.1f} MB")
        shutil.rmtree(a.out / "bridges", ignore_errors=True)
        if a.bridges is not None:  # docs/contracts/world.md, "Bridges, flyover, underpasses and passages"
            have = []
            for t in tiles:
                src = a.bridges / t["id"]
                if not (src / "bridges.glb").exists():
                    continue
                edit = json.loads((src / "terrain_edit.json").read_text())
                carve = json.loads((src / "carve.json").read_text())["boxes"]
                shown = (src / "bridges.glb").stat().st_size > 2000
                if not (shown or carve or edit["hideRoadTriangles"]["polygons"]):
                    continue
                (a.out / "bridges" / t["id"]).mkdir(parents=True)
                if shown:
                    shutil.copyfile(src / "bridges.glb", a.out / "bridges" / t["id"] / "bridges.glb")
                settle = edit.get("settleRoads") or {"minDrop": 1e9, "radius": 0, "keep": []}
                dump(a.out / "bridges" / t["id"] / "edit.json", {
                    "carve": carve, "hideRoads": edit["hideRoadTriangles"]["polygons"],
                    "settle": settle | {"drops": [[x, z, round(old - new, 3)] for x, z, new, old in edit["points"] if abs(old - new) > 0.0005]},
                })
                have.append({"id": t["id"], "model": shown})
            shutil.copyfile(a.bridges / "crossings.json", a.out / "bridges" / "crossings.json")
            size = sum(f.stat().st_size for f in (a.out / "bridges").rglob("*") if f.is_file())
            manifest["bridges"] = {"path": "bridges", "tiles": have, "bytes": size, "credit": json.loads((a.bridges / "manifest.json").read_text())["credit"]}
            log(f"bridges: {len(have)} tiles, {size / 1e6:.1f} MB")
        shutil.rmtree(a.out / "landmarks", ignore_errors=True)
        for m in marks:  # models as they are, without the comparison pictures; formats in docs/contracts/world.md
            dst = a.out / "landmarks" / m["name"]
            dst.mkdir(parents=True)
            for f in sorted(m["dir"].iterdir()):
                if f.suffix in (".glb", ".json", ".txt"):
                    shutil.copyfile(f, dst / f.name)
            manifest.setdefault("landmarks", []).append({
                "name": m["name"], "path": f"landmarks/{m['name']}", "anchor": m["anchor"], "farDistance": m["farDistance"],
                "near": sorted(f.name for f in dst.glob("*near.glb")), "far": sorted(f.name for f in dst.glob("*far.glb")),
                "bytes": {"near": sum(f.stat().st_size for f in dst.glob("*near.glb")), "far": sum(f.stat().st_size for f in dst.glob("*far.glb"))},
            })
            log(f"landmark {m['name']}: {len(m['replaces'])} buildings replaced")
        mf.write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
        if a.barriers and a.layers is not None:  # fences, walls, guard rails: made from the finished world
            log("barriers")
            barriers.bake(a.out, places=a.places, log=log)
        total = sum(sum(t["files"].values()) for t in tiles)
        log(f"manifest: {len(tiles)} game tiles, {total / 1e6:.1f} MB, {sum(t['tris'] for t in tiles)} building triangles")

    if a.places:
        log("checking spawn points")
        if check_places(a.out, a.places):
            sys.exit("spawn check failed")


if __name__ == "__main__":
    main()
