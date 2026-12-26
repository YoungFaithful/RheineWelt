# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "rasterio", "pillow", "shapely>=2", "lxml"]
# ///
"""Ground-class picture -> surface.png per game tile (classes: docs/contracts/world.md, "surface.png").

    uv run tools/bake/surface.py --tiles 351_5669      (after osm_layer.py)

1024 x 1024, one byte per pixel (value = class), north up, framed like ground.webp.
Says what lies on the ground as the photo shows it, looking through tree crowns.
"""
import argparse
import json
import time

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize
from scipy import ndimage as ndi
from shapely.geometry import LineString, Polygon

import layers_common as lc

PX = 1024
CLASSES = [
    (0, "unknown", [255, 0, 255]), (1, "asphalt", [70, 70, 78]), (2, "paved", [190, 180, 170]),
    (3, "gravel", [222, 184, 110]), (4, "lawn", [110, 200, 80]), (5, "meadow", [170, 205, 60]),
    (6, "forest_floor", [40, 100, 50]), (7, "soil", [150, 95, 55]), (8, "water", [50, 110, 220]),
    (9, "sports", [235, 90, 60]), (10, "ballast", [120, 60, 140]), (11, "building", [30, 30, 30]),
]
ASPHALT, PAVED, GRAVEL, LAWN, MEADOW, FOREST, SOIL, WATER, SPORT, BALLAST, HOUSE = range(1, 12)
BY_SURFACE = {"asphalt": ASPHALT, "concrete": PAVED, "paving_stones": PAVED, "sett": PAVED, "gravel": GRAVEL,
              "compacted": GRAVEL, "grass": LAWN, "grass_paver": LAWN, "dirt": SOIL, "sand": SOIL, "woodchips": SOIL,
              "wood": PAVED, "metal": PAVED, "tartan": SPORT, "clay": SPORT, "artificial_turf": SPORT}
# drawing order of areas: large and vague first, small and certain last
AREAS = [
    ("nature_reserve", None), ("residential", None), ("industrial", None), ("school_ground", None), ("sports_ground", None),
    ("park", None), ("railway_land", BALLAST), ("farmland", MEADOW), ("farmyard", None), ("construction", None),
    ("cemetery", LAWN), ("allotments", LAWN), ("garden", None), ("orchard", MEADOW), ("meadow", MEADOW), ("grass", LAWN),
    ("forest", FOREST), ("scrub", FOREST), ("wetland", MEADOW), ("flowerbed", SOIL), ("hedge_area", SOIL),
    ("playground", None), ("gravel", GRAVEL), ("pitch", SPORT), ("sports_track", SPORT), ("sand", SOIL),
    ("square", PAVED), ("parking", ASPHALT), ("bicycle_parking", PAVED), ("platform", PAVED), ("road_area", ASPHALT),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", default="351_5669")
    ap.add_argument("--out", type=lc.Path, default=lc.LAYERS)
    a = ap.parse_args()
    for ek, nk in lc.parse_keys(a.tiles):
        bake(ek, nk, a.out)


def pairs(f):
    return np.reshape(f, (-1, 2))


def poly(ar):
    return Polygon(pairs(ar["rings"][0]), [pairs(r) for r in ar["rings"][1:]]).buffer(0)


def bake(ek, nk, outdir):
    t0 = time.time()
    x0, z0 = lc.state_origin(ek, nk)
    n = 2 * PX
    res = 1000 / n
    tf = rasterio.Affine(res, 0, x0, 0, res, z0)  # row 0 = north
    docs = [json.loads((outdir / tid / "osm.json").read_text()) for tid, _, _ in lc.game_tiles(ek, nk)]

    def burn(shapes, grid, value=None, touched=False):
        shapes = [(s, value) if value is not None else s for s in shapes]
        shapes = [s for s in shapes if not s[0].is_empty]
        if shapes:
            rasterize(shapes, out=grid, transform=tf, all_touched=touched)

    with rasterio.open(lc.find(f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
        red, grn, blu, nir = r.read(out_shape=(4, n, n), resampling=Resampling.average).astype(np.float32)
    ndvi = ndi.uniform_filter((nir - red) / (nir + red + 1), 3)
    val = (red + grn + blu) / 3
    warm = (red - blu) / (val + 1)
    ndom = np.nan_to_num(lc.mosaic("ndom50", ek, nk, 0.5, 0), nan=0)
    k = (np.arange(n) * (2000 / n)).astype(int)
    ndom = ndom[np.ix_(k, k)]

    # ---- 1. what the photo alone says
    photo = np.full((n, n), PAVED, np.uint8)
    photo[ndvi > 0.02] = LAWN
    photo[(ndvi <= 0.02) & (ndvi > -0.32) & (warm > 0.14) & (val > 75)] = SOIL
    photo = ndi.median_filter(photo, 5)
    # deep shade: colours mean little, so treat it as not seen (unless clearly green)
    shade = ndi.uniform_filter(val, 5) < 50
    # under tree crowns the photo shows leaves or branches: take the nearest open ground instead
    houses = [g for _, fn, _, g in lc.buildings(ek, nk) if not lc.is_bridge(fn) and not fn.startswith("51009")]  # 51009: walls, canopies
    houses += [poly(b) for d in docs for b in d["missingBuildings"]]
    house = np.zeros((n, n), np.uint8)
    burn(houses, house, 1)
    hidden = (ndom > 2.0) | (house > 0) | (shade & (ndvi < 0.05))
    idx = ndi.distance_transform_edt(hidden, return_distances=False, return_indices=True)
    seen = photo[tuple(idx)]
    # a leafing or evergreen crown stands on something green far more often than on paving
    grid = np.where(hidden & (ndvi > 0.05) & (house == 0), LAWN, np.where(hidden, seen, photo)).astype(np.uint8)
    base = grid.copy()
    # inside parks and gardens bare ground is a gravel edge or a planted bed, not paving
    green_land = np.zeros((n, n), np.uint8)
    burn([poly(ar) for d in docs for ar in d["areas"] if ar["kind"] in ("park", "garden")], green_land, 1)
    bare = (green_land > 0) & (grid == PAVED)
    lit = ndi.uniform_filter(val, 5)
    beds = np.zeros((n, n), np.uint8)
    burn([poly(ar) for d in docs for ar in d["areas"] if ar["kind"] == "garden"], beds, 1)
    soil = (lit < 150) & ((beds > 0) | ((warm > 0.12) & (val > 60)))
    grid[bare] = np.where(soil[bare], SOIL, GRAVEL)
    sunny = (val > 175) & (ndvi < 0)

    # ---- 2. mapped areas
    areas = [ar for d in docs for ar in d["areas"] if ar.get("layer", 0) >= 0]
    for kind, cls in AREAS:
        for ar in areas:
            if ar["kind"] != kind:
                continue
            c = cls
            s = ar.get("surface")
            if kind in ("pitch", "sports_track"):
                c = LAWN if s == "grass" else SOIL if s == "sand" else SPORT
            elif kind == "road_area" and ar.get("class") in ("footway", "cycleway", "pedestrian", "path") and not s:
                c = PAVED
            elif s in BY_SURFACE and kind not in ("grass", "meadow", "forest", "scrub", "park"):
                c = BY_SURFACE[s]
            if kind == "construction":
                m = np.zeros((n, n), np.uint8)
                burn([poly(ar)], m, 1)
                grid[(m > 0) & (grid == PAVED)] = SOIL
            if c is None:
                continue
            if kind in ("grass", "meadow", "orchard", "cemetery", "allotments", "railway_land"):
                # mapped as green, but clearly bare in the photo (paths, car parks): keep the photo there
                m = np.zeros((n, n), np.uint8)
                burn([poly(ar)], m, 1)
                bare = ndi.binary_opening((ndvi < -0.25) & (val > 90) & (ndom < 1), np.ones((5, 5)))
                if kind == "railway_land":
                    grid[(m > 0) & (ndvi < 0.02)] = BALLAST
                else:
                    grid[(m > 0) & ~bare] = c
            else:
                m = np.zeros((n, n), np.uint8)
                burn([poly(ar)], m, 1)
                m = m > 0
                if c == ASPHALT and kind == "square" and m.any() and (sunny & m).sum() > 0.4 * m.sum():
                    c = GRAVEL  # tagged asphalt, but as pale as the gravel next to it (palace forecourt)
                grid[m] = c
                if c == SPORT and s != "artificial_turf":
                    grid[m & (ndi.uniform_filter(ndvi, 9) > -0.02)] = LAWN  # grass infield of a running track

    # ---- 3. water, railway, ways, buildings
    water = np.zeros((n, n), np.uint8)
    burn([poly(ar) for ar in areas if ar["kind"] in ("water", "pool", "fountain")], water, 1)
    burn([LineString(pairs(w["line"])).buffer(w["width"] / 2, cap_style="flat") for d in docs for w in d["waterways"] if not w.get("tunnel")], water, 1)
    grid[water > 0] = WATER

    rails = [r for d in docs for r in d["rails"] if not r.get("tunnel") and r["class"] in ("rail", "light_rail", "tram")]
    burn([LineString(pairs(r["line"])).buffer(2.6, cap_style="flat") for r in rails if r["class"] == "rail"], grid, BALLAST)
    # gaps between parallel main tracks are ballast too
    m = np.zeros((n, n), np.uint8)
    burn([LineString(pairs(r["line"])).buffer(2.6) for r in rails if r["class"] == "rail"], m, 1)
    closed = ndi.binary_closing(np.pad(m > 0, 10), np.ones((9, 9)))[10:-10, 10:-10]
    grid[closed & (grid != WATER) & (ndvi < 0.02)] = BALLAST
    # trams run in paving or grass here, never on ballast
    m = np.zeros((n, n), np.uint8)
    burn([LineString(pairs(r["line"])).buffer(1.6, cap_style="flat") for r in rails if r["class"] != "rail"], m, 1)
    grid[m > 0] = np.where(ndvi > 0.05, LAWN, PAVED)[m > 0]

    order = ["path", "track", "footway", "steps", "cycleway", "pedestrian", "service", "living_street", "residential",
             "unclassified", "tertiary", "secondary", "primary", "trunk", "motorway"]
    ways = [r for d in docs for r in d["roads"] if not r.get("tunnel") and r.get("layer", 0) >= 0 and r["class"] != "construction"]

    def rank(r):
        c = r["class"].replace("_link", "")
        return (r.get("layer", 0), order.index(c) if c in order else 0)

    for r in sorted(ways, key=rank):
        g = LineString(pairs(r["line"])).buffer(max(r["width"], 1.0) / 2, cap_style="round" if not r.get("bridge") else "flat")
        burn([g], grid, BY_SURFACE.get(r["surface"], ASPHALT))
    burn(houses, grid, HOUSE)

    for tid, tx, tz in lc.game_tiles(ek, nk):
        c, r = int(round((tx - x0) / res)), int(round((tz - z0) / res))
        t = grid[r:r + PX, c:c + PX]
        Image.fromarray(t, "L").save(outdir / tid / "surface.png", optimize=True)
        (outdir / tid / "surface.json").write_text(json.dumps({
            "version": 1, "tile": tid, "x0": tx, "z0": tz, "size": PX, "metresPerPixel": lc.TILE / PX,
            "classes": [{"value": v, "name": nm, "debugColour": col, "share": round(float((t == v).mean()), 4)} for v, nm, col in CLASSES],
            "credit": "Geobasis NRW DOP10 2025, nDOM50 2023, LoD2 (dl-de/zero-2-0); © OpenStreetMap contributors, ODbL 1.0"}, ensure_ascii=False, indent=1))
        print(tid, {nm: f"{(t == v).mean():.1%}" for v, nm, _ in CLASSES if (t == v).any()})
    print(f"  photo alone vs final, same class: {(base == grid).mean():.0%}; {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
