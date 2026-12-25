# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "pillow", "rasterio", "lxml", "scipy"]
# ///
"""The whole city of Düsseldorf outside the four southern districts: square kilometres in four rings, tiles, raw files.

    AREA_HOME=<home> uv run tools/bake/full_area/city.py --south <tiles.json of the southern area> [--picture out.png]

Reads <home>/boundaries/city.json (city and Stadtteile, EPSG:25832, from OpenStreetMap), <home>/osm/area.osm.pbf and the
state's listings. In are tiles that touch the city, and the far bank of the Rhine up to BANK metres. Writes <home>/tiles.json
in the format of tilelist.py plus `rings` {ring: [square]} and `window`. Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import json
import re
from collections import Counter

from PIL import Image, ImageDraw
from shapely.geometry import box, shape
from shapely.affinity import affine_transform
from shapely.ops import unary_union

import common as c
from tilelist import PRODUCTS

BANK = 450  # metres of the far bank
WINDOW = (-13600, -24000, 6900, 4900)  # world x, z: what is read of the map
RINGS = {
    1: "Reisholz Holthausen Itter Himmelgeist Hellerhof",
    2: "Wersten Eller Lierenfeld Vennhausen Unterbach Oberbilk Bilk Flehe Volmerswerth Hamm Hafen Unterbilk Friedrichstadt",
    3: "Stadtmitte Altstadt Carlstadt Pempelfort Derendorf Golzheim Düsseltal Flingern_Nord Flingern_Süd Grafenberg Gerresheim Ludenberg Hubbelrath Knittkuhl Oberkassel Niederkassel Lörick Heerdt",
    4: "Mörsenbroich Rath Unterrath Lichtenbroich Stockum Lohausen Kaiserswerth Wittlaer Angermund Kalkum",
}
EXTRA = {"344_5670": 2, "343_5670": 2, "344_5669": 2, "344_5671": 1, "343_5671": 2,  # far bank without city: the roads from the Fleher Bruecke to Uedesheim, Sankt Peter and Stuerzelberg
         "354_5670": 2, "354_5669": 2}  # Hilden between the south and ring 1: gaps inside the outline
RING = {n.replace("_", " "): r for r, names in RINGS.items() for n in names.split()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--south", required=True)
    ap.add_argument("--picture")
    a = ap.parse_args()
    south = json.loads(open(a.south).read())
    shapes = json.loads((c.FULL / "boundaries/city.json").read_text())
    flat = lambda g: affine_transform(shape(g), [1, 0, 0, -1, -351000, 5669000]).buffer(0)
    city, parts = flat(shapes["city"]), {k: flat(g) for k, g in shapes["parts"].items()}
    assert set(parts) - set(RING) == set(south["districts"]), set(parts) ^ set(RING)
    if not (c.FULL / "tiles.json").exists():
        (c.FULL / "tiles.json").write_text(json.dumps({"window": WINDOW}))
    import osm_all
    river = unary_union([g for p, g in osm_all.load()["areas"] if p["kind"] == "water" and p.get("water") == "river" and g.area > 2e6]).intersection(city.buffer(700))
    zone = city.union(river.buffer(BANK))
    x0, z0, x1, z1 = zone.bounds
    rows = []
    for iz in range(int(z0 // 500), int(z1 // 500) + 1):
        for ix in range(int(x0 // 500), int(x1 // 500) + 1):
            cell = box(ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500)
            k = f"{(ix * 500 + 351000) // 1000}_{(5669000 - (iz + 1) * 500) // 1000}"
            if cell.intersection(zone).area < 1 and k not in EXTRA:
                continue
            area = {d: cell.intersection(g).area for d, g in parts.items() if g.intersects(cell)}
            here = sorted((d for d, v in area.items() if v > 1), key=lambda d: -area[d])
            rows.append({"id": f"{ix}_{iz}", "ix": ix, "iz": iz, "districts": here, "share": round(cell.intersection(city).area / 250000, 3), "stateTile": k})
    done = set(south["stateTiles"])
    keys = {r["stateTile"] for r in rows} - done
    ring = {k: min((RING[d] for r in rows if r["stateTile"] == k for d in r["districts"] if d in RING), default=0) for k in keys}
    ring |= {k: v for k, v in EXTRA.items() if k in keys}
    near = lambda p, q: max(abs(int(u) - int(v)) for u, v in zip(p.split("_"), q.split("_")))
    for k in keys:  # only far bank, or only a corner of a southern district: goes with its neighbours
        if not ring[k]:
            ring[k] = min((near(k, q), v) for q, v in {**{q: v for q, v in ring.items() if v}, **dict.fromkeys(done, 1)}.items())[1]
    have = {r["id"] for r in rows}
    for k in keys:  # a baked square goes along with all four tiles: a road over the city border must not end in a hole
        e, n = map(int, k.split("_"))
        for ix in ((e - 351) * 2, (e - 351) * 2 + 1):
            for iz in ((5669 - n) * 2 - 2, (5669 - n) * 2 - 1):
                if f"{ix}_{iz}" not in have:
                    rows.append({"id": f"{ix}_{iz}", "ix": ix, "iz": iz, "districts": [], "share": 0.0, "stateTile": k})
    rows = [r | {"ring": ring[r["stateTile"]]} for r in rows if r["stateTile"] in keys]
    order = sorted(keys, key=lambda k: (ring[k], min(near(k, q) for q in done), k))
    rows.sort(key=lambda r: order.index(r["stateTile"]))
    listing = {p: (c.FULL / "listings" / f"{p}.json").read_text() for p in PRODUCTS}
    raw = {}
    for k in order:
        e, n = k.split("_")
        raw[k] = {}
        for p, (folder, pat) in PRODUCTS.items():
            hits = re.findall(r'"name":"(' + pat.format(e=e, n=n) + r')",\s*"size":"(\d+)"', listing[p])
            assert hits, (k, p)
            name, _, size = max(hits, key=lambda h: h[1])
            raw[k][p] = {"name": name, "size": int(size), "url": f"https://www.opengeodata.nrw.de/produkte/geobasis/{folder}/{name}"}
    rings = {r: [k for k in order if ring[k] == r] for r in RINGS}
    fl = lambda g: [[round(float(v), 1) for xy in p.exterior.coords[:-1] for v in xy] for p in getattr(g, "geoms", [g])]
    (c.FULL / "tiles.json").write_text(json.dumps({"tileSize": 500, "window": WINDOW, "stateTiles": order, "rings": rings, "tiles": rows, "raw": raw, "south": sorted(done),
                                                  "districts": {d: fl(g) for d, g in parts.items()}, "credit": "District outlines © OpenStreetMap contributors, ODbL 1.0"}, ensure_ascii=False, indent=1))
    for r, ks in rings.items():
        ts = [t for t in rows if t["ring"] == r]
        print(f"ring {r}: {len(ks)} squares, {len(ts)} tiles, raw {sum(v['size'] for k in ks for v in raw[k].values()) / 1e9:.2f} GB")
    print(Counter(r["ring"] for r in rows), "tiles without city", sum(not r["share"] for r in rows))
    if a.picture:
        s = 0.045
        im = Image.new("RGB", (int((x1 - x0 + 1000) * s), int((z1 - z0 + 1000) * s)), "white")
        d = ImageDraw.Draw(im)
        f = lambda xs: [((x - x0 + 500) * s, (z - z0 + 500) * s) for x, z in xs]
        col = {1: (240, 150, 120), 2: (240, 210, 120), 3: (150, 200, 150), 4: (150, 180, 230)}
        for t in rows:
            d.rectangle([*f([(t["ix"] * 500, t["iz"] * 500)])[0], *f([(t["ix"] * 500 + 480, t["iz"] * 500 + 480)])[0]], fill=col[t["ring"]])
        for g in parts.values():
            for p in getattr(g, "geoms", [g]):
                d.line(f(p.exterior.coords), fill=(40, 40, 40))
        for p in getattr(river, "geoms", [river]):
            d.line(f(p.exterior.coords), fill=(20, 60, 200), width=2)
        im.save(a.picture)


if __name__ == "__main__":
    main()
