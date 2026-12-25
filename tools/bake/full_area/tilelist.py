# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "pillow"]
# ///
"""Stage 0: the 500 m tiles that touch one of the four districts, their order, the raw files they need.

    uv run tools/bake/full_area/tilelist.py --full $GAME_DATA/full --picture docs/research/full-area/tiles.png

Reads the district outlines (OpenStreetMap relations), the OpenStreetMap cut and the state's file
listings (<full>/listings/*.json). Writes <full>/tiles.json. Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import osmium
from PIL import Image, ImageDraw, ImageFont
from pyproj import Transformer
from shapely.geometry import LineString, Point, box, shape
from shapely.ops import linemerge, transform, unary_union

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_DATA  # noqa: E402

E0, N0, TILE = 351000.0, 5669000.0, 500
DATA = GAME_DATA
DISTRICTS = ["Benrath", "Urdenbach", "Garath", "Hassels"]
EXISTING = ["0_-2", "1_-2", "0_-1", "1_-1"]
# the places the owner named (St. Cäcilia and market, Johannes-Hesse-Straße, Robert-Kratz-Weg, Corellistraße);
# 1_-3 closes the notch between them and the existing tiles
FRONT = ["0_-3", "1_-3", "2_-3", "2_-2", "2_-1", "1_0", "2_0"]
# U-See (Unterbacher See) with its shore, for the boat mission; 1_-9 of Hassels already holds its south-west corner.
# The other mission places lie inside the districts: the railway Benrath - Hassels - Reisholz yard and the A59.
MISSION = [f"{i}_{j}" for j in (-9, -10, -11) for i in range(1, 6)]
RAILWAY = ["1_-3", "0_-3", "0_-4", "0_-5", "-1_-5", "-1_-6", "-1_-7", "-2_-7", "-2_-8"]
PRODUCTS = {  # listing -> (folder, pattern)
    "dgm1_tiff": ("hm/dgm1_tiff/dgm1_tiff", r"dgm1_32_{e}_{n}_1_nw_(\d+)\.tif"),
    "lod2_gml": ("3dg/lod2_gml/lod2_gml", r"LoD2_32_{e}_{n}_1_NW()\.gml"),
    "dop_jp2_f10": ("lusat/akt/dop/dop_jp2_f10", r"dop10rgbi_32_{e}_{n}_1_nw_(\d+)\.jp2"),
    "ndom50_tiff": ("hm/ndom50_tiff/ndom50_tiff", r"ndom50_32{e}_{n}_1_nw_(\d+)\.tif"),
}
_tr = Transformer.from_crs(4326, 25832, always_xy=True)


def world(lon, lat):
    e, n = _tr.transform(lon, lat)
    return np.asarray(e) - E0, N0 - np.asarray(n)


def districts():
    out = {}
    for d in DISTRICTS:
        hit = next(h for h in json.loads((DATA / f"boundaries/nom_{d}.json").read_text()) if h["osm_type"] == "relation" and "geojson" in h)
        out[d] = transform(lambda x, y, z=None: world(x, y), shape(hit["geojson"])).buffer(0)
    return out


def places(pbf):
    """Streets, churches and waters the owner named, to order the tiles and to report where they are."""
    streets, waters, churches = {}, [], []
    want = {"Hauptstraße", "Johannes-Hesse-Straße", "Robert-Kratz-Weg", "Corellistraße", "Benrather Marktplatz", "Marktplatz"}
    for o in osmium.FileProcessor(str(pbf)).with_locations().with_areas():
        t = o.tags
        if o.is_way() and "highway" in t and t.get("name") in want:
            streets.setdefault(t["name"], []).append(LineString(np.column_stack(world([n.lon for n in o.nodes], [n.lat for n in o.nodes]))))
        if o.is_area() and (t.get("natural") == "water" or t.get("amenity") == "place_of_worship"):
            rings = [r for r in o.outer_rings()]
            pts = np.column_stack(world([n.lon for r in rings for n in r], [n.lat for r in rings for n in r]))
            c = pts.mean(0)
            size = np.ptp(pts, axis=0)
            (waters if t.get("natural") == "water" else churches).append({"id": ("w" if o.from_way() else "r") + str(o.orig_id()), "name": t.get("name", ""), "water": t.get("water", ""),
                                                                          "x": round(float(c[0])), "z": round(float(c[1])), "size": [round(float(v)) for v in size]})
    return streets, waters, churches


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", type=Path, required=True)
    ap.add_argument("--picture", type=Path, required=True)
    a = ap.parse_args()
    ds = districts()
    whole = unary_union(list(ds.values()))
    streets, waters, churches = places(DATA / "full/osm/area.osm.pbf")
    for name, ls in sorted(streets.items()):
        m = linemerge(ls) if len(ls) > 1 else ls[0]
        tiles = Counter()
        for g in getattr(m, "geoms", [m]):
            for s in np.arange(0, g.length, 5):
                p = g.interpolate(s)
                if whole.contains(p):
                    tiles[f"{int(p.x // TILE)}_{int(p.y // TILE)}"] += 5
        print("street", name, dict(tiles))
    for c in churches:
        if whole.contains(Point(c["x"], c["z"])):
            print("church", c)
    for w in sorted(waters, key=lambda w: -w["size"][0] * w["size"][1]):
        if min(w["size"]) > 60 and whole.distance(Point(w["x"], w["z"])) < 400:
            print("water", w)

    x0, z0, x1, z1 = whole.bounds
    rows = []
    for iz in range(min(int(z0 // TILE), -11), int(z1 // TILE) + 1):
        for ix in range(int(x0 // TILE), int(x1 // TILE) + 1):
            cell = box(ix * TILE, iz * TILE, (ix + 1) * TILE, (iz + 1) * TILE)
            area = {d: cell.intersection(g).area for d, g in ds.items()}
            area = {d: v for d, v in area.items() if v > 1}
            if area or f"{ix}_{iz}" in MISSION:
                rows.append({"id": f"{ix}_{iz}", "ix": ix, "iz": iz, "districts": sorted(area, key=lambda d: -area[d]), "share": round(sum(area.values()) / TILE**2, 3),
                             "stateTile": f"{(ix * TILE + int(E0)) // 1000}_{(int(N0) - (iz + 1) * TILE) // 1000}"})
    churchxz = next((c["x"], c["z"]) for c in churches if "cilia" in c["name"] and ds["Benrath"].contains(Point(c["x"], c["z"])))
    garath = linemerge(streets["Robert-Kratz-Weg"]).centroid if len(streets["Robert-Kratz-Weg"]) > 1 else streets["Robert-Kratz-Weg"][0].centroid
    anchor = {"Benrath": churchxz, "Urdenbach": churchxz, "Garath": (garath.x, garath.y), "Hassels": churchxz}

    def order(r):
        d = r["districts"][0] if r["districts"] else "Hassels"
        cx, cz = (r["ix"] + 0.5) * TILE, (r["iz"] + 0.5) * TILE
        return (r["id"] not in EXISTING, FRONT.index(r["id"]) if r["id"] in FRONT else 99, r["id"] not in RAILWAY + MISSION, DISTRICTS.index(d), np.hypot(cx - anchor[d][0], cz - anchor[d][1]))
    rows.sort(key=order)
    # raw data comes in square kilometres: the four tiles of one are baked together, at the first one's turn
    keys = list(dict.fromkeys(r["stateTile"] for r in rows))
    rows.sort(key=lambda r: keys.index(r["stateTile"]))
    for i, r in enumerate(rows, 1):
        r["priority"] = i
        r["group"] = "existing" if r["id"] in EXISTING else "front" if r["id"] in FRONT else "mission" if r["id"] in RAILWAY + MISSION else "rest"
    raw = {}
    listing = {p: (a.full / "listings" / f"{p}.json").read_text() for p in PRODUCTS}
    for k in keys:
        e, n = k.split("_")
        raw[k] = {}
        for p, (folder, pat) in PRODUCTS.items():
            hits = re.findall(r'"name":"(' + pat.format(e=e, n=n) + r')",\s*"size":"(\d+)"', listing[p])
            assert hits, (k, p)
            name, _, size = max(hits, key=lambda h: h[1])
            raw[k][p] = {"name": name, "size": int(size), "url": f"https://www.opengeodata.nrw.de/produkte/geobasis/{folder}/{name}"}
    doc = {"tileSize": TILE, "stateTiles": keys, "tiles": rows, "raw": raw,
           "districts": {d: [[round(float(v), 1) for xy in p.exterior.coords[:-1] for v in xy] for p in getattr(g, "geoms", [g])] for d, g in ds.items()},
           "credit": "District outlines © OpenStreetMap contributors, ODbL 1.0"}
    (a.full / "tiles.json").write_text(json.dumps(doc, ensure_ascii=False, indent=1))
    print(len(rows), "tiles,", len(keys), "state tiles", Counter((r["districts"] or ["outside"])[0] for r in rows), Counter(r["group"] for r in rows))
    print("raw MB", {p: round(sum(raw[k][p]["size"] for k in keys) / 1e6) for p in PRODUCTS})

    s = 0.16  # px per metre
    z0 = min(z0, -5500)
    bx = (x0 // TILE * TILE - 250, z0 // TILE * TILE - 250, (x1 // TILE + 1) * TILE + 250, (z1 // TILE + 1) * TILE + 250)
    im = Image.new("RGB", (int((bx[2] - bx[0]) * s), int((bx[3] - bx[1]) * s)), (245, 243, 238))
    d = ImageDraw.Draw(im)
    f = lambda c: [((x - bx[0]) * s, (z - bx[1]) * s) for x, z in c]
    font = lambda n: ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", n)
    col = {"Benrath": (214, 150, 132), "Urdenbach": (150, 190, 140), "Garath": (150, 175, 214), "Hassels": (224, 200, 130)}
    for n, g in ds.items():
        for p in getattr(g, "geoms", [g]):
            d.polygon(f(p.exterior.coords), fill=col[n], outline=(70, 60, 60))
    for w in waters:
        if w["name"] == "Unterbacher See":
            d.text(f([(w["x"], w["z"])])[0], "U-See", font=font(30), fill=(40, 90, 160), anchor="mm")
    for r in rows:
        q = f([(r["ix"] * TILE, r["iz"] * TILE), ((r["ix"] + 1) * TILE, (r["iz"] + 1) * TILE)])
        q[1] = (q[1][0] - 2, q[1][1] - 2)
        d.rectangle([*q[0], *q[1]], outline={"existing": (200, 30, 30), "front": (230, 120, 0), "mission": (40, 90, 160)}.get(r["group"], (90, 90, 90)), width=1 if r["group"] == "rest" else 4)
        d.text((q[0][0] + 6, q[0][1] + 5), f"{r['priority']}", font=font(22), fill=(20, 20, 20))
        d.text((q[0][0] + 6, q[1][1] - 19), r["id"], font=font(13), fill=(40, 40, 40))
    for n, g in ds.items():
        c = g.representative_point()
        d.text(f([(c.x, c.y)])[0], n, font=font(30), fill=(255, 255, 255), stroke_width=3, stroke_fill=(40, 40, 40), anchor="mm")
    d.text((12, 8), "Number = order of work, small = tile id, red = exists, orange = owner named, blue = mission places", font=font(16), fill=(20, 20, 20))
    a.picture.parent.mkdir(parents=True, exist_ok=True)
    im.save(a.picture, optimize=True)


if __name__ == "__main__":
    main()
