"""Shared helpers for osm_layer.py, trees.py, surface.py and layers_check.py.

Not a script. World frame and tile rules follow docs/contracts/world.md.
"""
import os
import re
import sys
from pathlib import Path

import numpy as np
import rasterio
from lxml import etree
from shapely import make_valid, shortest_line
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

sys.path.append(str(Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA, GAME_RAW  # noqa: E402

E0, N0 = 351000.0, 5669000.0
TILE = 500
# BAKE_RAW: one folder with all raw files instead of the three below (tools/bake/full_area/)
RAW_DIRS = [Path(os.environ["BAKE_RAW"])] if os.environ.get("BAKE_RAW") else [GAME_RAW, GAME_DATA / "raw-next", GAME_DATA / "raw-extra"]
OSM_CUT = GAME_DATA / "osm/duesseldorf-sued.osm.pbf"
LAYERS = GAME_DATA / "layers"
GML = "{http://www.opengis.net/gml}"
BLDG = "{http://www.opengis.net/citygml/building/1.0}"


def find(pattern, required=True):
    hits = sorted((p for d in RAW_DIRS for p in d.glob(pattern)), key=lambda p: p.name)
    if not hits and required:
        raise FileNotFoundError(f"{pattern} in {[str(d) for d in RAW_DIRS]}")
    return hits[-1] if hits else None


def parse_keys(text):
    return [tuple(int(v) for v in t.split("_")) for t in text.split(",")]


def game_tiles(ek, nk):
    """The four game tiles of a state tile: (id, x0, z0), (x0, z0) = north-west corner."""
    out = []
    for iz_off in (0, 1):
        for ix_off in (0, 1):
            x0 = ek * 1000 - int(E0) + ix_off * TILE
            z0 = -(nk * 1000 + 1000 - int(N0)) + iz_off * TILE
            out.append((f"{x0 // TILE}_{z0 // TILE}", x0, z0))
    return out


def tile_of(x, z):
    return f"{int(np.floor(x / TILE))}_{int(np.floor(z / TILE))}"


def state_origin(ek, nk):
    """World (x, z) of the north-west corner of a state tile."""
    return ek * 1000 - E0, -(nk * 1000 + 1000 - N0)


def mosaic(kind, ek, nk, res, margin):
    """Height raster of a state tile plus `margin` metres of its neighbours where
    their files exist (NaN elsewhere). kind: 'dgm1' or 'ndom50'. Row 0 = north."""
    n = int(round((1000 + 2 * margin) / res))
    m = int(round(margin / res))
    s = int(round(1000 / res))
    out = np.full((n, n), np.nan, np.float32)
    for de in (-1, 0, 1):
        for dn in (-1, 0, 1):
            sep = "_" if kind == "dgm1" else ""
            f = find(f"{kind}_32{sep}{ek + de}_{nk + dn}_1_nw_*.tif", required=(de == dn == 0))
            if f is None:
                continue
            r0, c0 = m - dn * s, m + de * s  # where the neighbour starts in `out`
            a, b = max(r0, 0), min(r0 + s, n)
            c, d = max(c0, 0), min(c0 + s, n)
            if a >= b or c >= d:
                continue
            with rasterio.open(f) as r:
                z = r.read(1, window=((a - r0, b - r0), (c - c0, d - c0))).astype(np.float32)
                if r.nodata is not None:
                    z[z == r.nodata] = np.nan
            out[a:b, c:d] = z
    return out


class Ground:
    """groundAt() exactly as the game computes it: 2 m grid, split along the
    diagonal (i+1, j)-(i, j+1). Heights sampled like bake.py does."""

    def __init__(self, ek, nk):
        self.x0, self.z0 = state_origin(ek, nk)
        g = mosaic("dgm1", ek, nk, 1.0, 2)
        bad = np.isnan(g)
        if bad.any():
            from scipy.ndimage import distance_transform_edt
            i = distance_transform_edt(bad, return_distances=False, return_indices=True)
            g = g[tuple(i)]
        # grid corners lie between four pixels: their mean is the bilinear value
        k = 2 + np.arange(501) * 2
        r, c = np.meshgrid(k, k, indexing="ij")
        self.h = (g[r - 1, c - 1] + g[r - 1, c] + g[r, c - 1] + g[r, c]) / 4

    def at(self, x, z):
        fx = np.clip((np.asarray(x, float) - self.x0) / 2, 0, 499.9999)
        fz = np.clip((np.asarray(z, float) - self.z0) / 2, 0, 499.9999)
        i, j = np.floor(fx).astype(int), np.floor(fz).astype(int)
        u, v = fx - i, fz - j
        h = self.h
        a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
        return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))


def buildings(ek, nk):
    """[(id, function, height, shapely footprint in world x/z)] of a state tile's LoD2 file."""
    out = []
    for _, b in etree.iterparse(str(find(f"LoD2_32_{ek}_{nk}_1_NW.gml")), tag=[BLDG + "Building"]):
        fn = b.find(BLDG + "function")
        zs, polys = [], []
        for pl in b.iter(GML + "posList"):
            zs += [float(v) for v in pl.text.split()[2::3]]
        for s in b.iter(BLDG + "GroundSurface"):
            for ring in s.iter(GML + "LinearRing"):
                pl = ring.find(GML + "posList")
                if pl is None:
                    continue
                c = np.array(pl.text.split(), float).reshape(-1, 3)
                if len(c) >= 4:
                    polys.append(make_valid(Polygon(np.column_stack([c[:, 0] - E0, N0 - c[:, 1]]))))
        if polys and zs:
            out.append((b.get(GML + "id") or "", fn.text if fn is not None else "", max(zs) - min(zs), unary_union(polys)))
        b.clear()
    return out


CARRIAGE = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
            "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}


def carriageways(roads):
    """Union of the car lanes on the ground. roads: [(properties, LineString)]."""
    return unary_union([g.buffer(p["width"] / 2, cap_style="flat") for p, g in roads
                        if p["class"] in CARRIAGE and not p.get("tunnel") and not p.get("bridge")])


def push_out(x, z, poly, gap=0.5):
    """Nearest position `gap` metres outside `poly` for a point inside it."""
    p = Point(x, z)
    e = shortest_line(p, poly.boundary).coords[-1]
    d = p.distance(Point(e)) or 1e-6
    k = (d + gap) / d if d > 1e-3 else 1
    return x + (e[0] - x) * k, z + (e[1] - z) * k


def is_bridge(fn):
    return fn.startswith("53001")


def keys_with_data():
    keys = set()
    for d in RAW_DIRS:
        for f in d.glob("dgm1_32_*_1_nw_*.tif"):
            m = re.match(r"dgm1_32_(\d+)_(\d+)_1_nw", f.name)
            keys.add((int(m[1]), int(m[2])))
    return sorted(keys)
