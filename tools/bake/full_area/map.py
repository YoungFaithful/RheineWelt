# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "pillow", "rasterio", "lxml"]
# ///
"""Stage 2: vector data for the game's map screen and radar -> <full>/map/ (format: map_format.md in this folder).

    uv run tools/bake/full_area/map.py [--preview]

map.json (streets, paths, tracks, water, green, buildings, districts), pois.json + pois.csv (places with
today's real names). Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import csv
import json
import re
import shutil
from collections import Counter, defaultdict

import numpy as np
import osmium
import shapely
from PIL import Image, ImageDraw, ImageFont
from shapely.affinity import affine_transform
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

import common as c
import osm_all
from tilelist import districts, world

OUT = c.FULL / "map"
STREET = {"motorway": 1, "motorway_link": 1, "trunk": 2, "trunk_link": 2, "primary": 2, "primary_link": 2, "secondary": 2, "secondary_link": 2,
          "tertiary": 3, "tertiary_link": 3, "residential": 3, "unclassified": 3, "living_street": 3, "road": 3, "service": 4}
PATHS = {"footway", "path", "cycleway", "pedestrian", "steps", "track", "bridleway"}
GREEN = {"park": "park", "garden": "park", "grass": "grass", "meadow": "grass", "orchard": "grass", "forest": "wood", "scrub": "wood", "cemetery": "cemetery",
         "allotments": "allotments", "farmland": "field", "wetland": "grass", "pitch": "sport", "sports_track": "sport", "sports_ground": "sport"}
# (category, key, values): first match wins
CATEGORY = [
    ("bakery", "shop", {"bakery", "pastry"}), ("kiosk", "shop", {"kiosk", "newsagent", "convenience", "tobacco", "newsagent;dry_cleaning"}), ("kiosk", "amenity", {"kiosk"}),
    ("ice_cream", "amenity", {"ice_cream"}), ("ice_cream", "shop", {"ice_cream"}), ("supermarket", "shop", {"supermarket", "department_store", "variety_store"}),
    ("petrol", "amenity", {"fuel"}), ("pub", "amenity", {"pub", "bar", "biergarten", "nightclub", "hookah_lounge"}), ("restaurant", "amenity", {"restaurant"}),
    ("snack", "amenity", {"fast_food", "food_court"}), ("cafe", "amenity", {"cafe"}), ("school", "amenity", {"school", "college", "music_school"}),
    ("kindergarten", "amenity", {"kindergarten", "childcare"}), ("church", "amenity", {"place_of_worship"}), ("pharmacy", "amenity", {"pharmacy"}),
    ("doctor", "amenity", {"doctors", "dentist", "clinic", "hospital", "veterinary"}), ("bank", "amenity", {"bank", "atm"}), ("post", "amenity", {"post_office", "post_depot"}),
    ("police", "amenity", {"police"}), ("fire_station", "amenity", {"fire_station"}), ("garage", "shop", {"car_repair", "tyres", "car_parts", "motorcycle", "motorcycle_repair"}),
    ("garage", "amenity", {"car_wash", "vehicle_inspection"}), ("car_dealer", "shop", {"car", "truck"}), ("drinks", "shop", {"beverages", "wine", "alcohol"}),
    ("arcade", "leisure", {"adult_gaming_centre", "amusement_arcade", "bowling_alley"}), ("arcade", "amenity", {"gambling", "casino"}), ("arcade", "shop", {"bookmaker", "lottery"}),
    ("swimming", "leisure", {"water_park", "beach_resort", "swimming_area"}), ("sports", "leisure", {"sports_centre", "stadium", "sports_hall", "fitness_centre", "horse_riding", "ice_rink"}),
    ("sports", "leisure", {"pitch"}), ("playground", "leisure", {"playground"}), ("park", "leisure", {"park", "nature_reserve"}), ("boat", "amenity", {"boat_rental", "ferry_terminal"}),
    ("boat", "leisure", {"marina", "slipway"}), ("hotel", "tourism", {"hotel", "guest_house", "hostel", "camp_site"}), ("sight", "historic", {"castle", "monument", "ruins", "manor"}),
    ("sight", "tourism", {"museum", "attraction", "gallery", "viewpoint", "zoo"}), ("culture", "amenity", {"library", "theatre", "cinema", "community_centre", "events_venue", "social_centre", "arts_centre", "music_venue", "marketplace", "townhall"}),
    ("allotments", "landuse", {"allotments"}), ("cemetery", "landuse", {"cemetery"}), ("shop", "shop", None),
]
NAMED_ONLY = {"sports", "park", "shop", "allotments", "bank", "hotel", "sight", "culture"}
GERMAN = {"bakery": "Bäckerei", "kiosk": "Kiosk / Büdchen", "ice_cream": "Eisdiele", "supermarket": "Supermarkt / Kaufhaus", "petrol": "Tankstelle", "pub": "Kneipe / Bar",
          "restaurant": "Restaurant", "snack": "Imbiss", "cafe": "Café", "school": "Schule", "kindergarten": "Kindergarten", "church": "Kirche / Gebetshaus", "pharmacy": "Apotheke",
          "doctor": "Arzt", "bank": "Bank", "post": "Post", "police": "Polizei", "fire_station": "Feuerwehr", "garage": "Werkstatt / Autoteile", "car_dealer": "Autohändler",
          "drinks": "Getränke", "arcade": "Spielhalle / Wetten", "swimming": "Bad / Strandbad", "sports": "Sport", "playground": "Spielplatz", "park": "Park", "boat": "Boote / Fähre",
          "hotel": "Hotel / Camping", "sight": "Sehenswürdigkeit", "culture": "Treffpunkt / Kultur", "allotments": "Kleingärten", "cemetery": "Friedhof", "shop": "Laden",
          "bus_stop": "Bushaltestelle", "tram_stop": "Straßenbahn-Haltestelle", "station": "Bahnhof"}
CHAINS = re.compile(r"\b(aldi|lidl|netto|penny|rewe|edeka|kaufland|real|rossmann|dm|kik|takko|tedi|action|woolworth|mcdonald|burger king|subway|kfc|domino|shell|aral|esso|jet|total|star|hem|"
                    r"sparkasse|commerzbank|deutsche bank|volksbank|postbank|targobank|oebel|kamps|backwerk|bäckerei busch|schüren|terbuyken|deichmann|fielmann|apollo|vodafone|telekom|o2|obi|"
                    r"hornbach|bauhaus|toom|fressnapf|dhl|hermes|dpd|mcfit|fitx|clever fit|euromaster|atu|a\.t\.u|ernsting|c&a|h&m|nkd|denn'?s|alnatura|trinkgut|dursty|getränke hoffmann|nordsee|pitstop|decathlon|ikea|roller|poco|tchibo|depot|thalia|mayersche|sixt|europcar|dekra|tüv|payback|mister minit|gls|ups|tipico|santander|hunkemöller|starbucks)\b", re.I)


def lines(pairs):
    """[(properties, line)] -> merged lines, one entry per name, class and level."""
    by = defaultdict(list)
    for p, g in pairs:
        by[tuple(sorted(p.items()))].append(g)
    out = []
    for k, gs in by.items():
        m = linemerge(gs) if len(gs) > 1 else gs[0]
        for g in getattr(m, "geoms", [m]):
            if g.length > 2:
                out.append((dict(k), g))
    return out


def flat(g, tol, digits=1):
    v = np.round(np.array(g.simplify(tol).coords), digits)
    return [float(x) for x in v.ravel()]


def rings(p, tol, hole=60):
    p = p.simplify(tol)
    return [[float(x) for x in np.round(np.array(r.coords)[:-1], 1).ravel()] for r in (p.exterior, *(h for h in p.interiors if Polygon(h).area > hole))]


def areas(shapes, tol, least, close=0.0):
    g = unary_union([s.buffer(close, join_style="mitre") if close else s for s in shapes])
    g = g.buffer(-close, join_style="mitre") if close else g
    return [rings(p, tol) for p in shapely.get_parts(g) if p.geom_type == "Polygon" and p.area >= least and not p.simplify(tol).is_empty]


def read_places(zone):
    """Everything with a category, straight from the map file: (id, tags, x, z, is stop)."""
    out, extra = [], []
    for o in osmium.FileProcessor(str(osm_all.PBF)).with_locations().with_areas():
        t = dict(o.tags)
        if not t:
            continue
        if o.is_node():
            x, z = (float(v) for v in world(o.lon, o.lat))
            oid, g = f"n{o.id}", Point(x, z)
        elif o.is_area():
            rs = [np.column_stack(world([n.lon for n in r], [n.lat for n in r])) for r in o.outer_rings()]
            rs = [r for r in rs if len(r) >= 4]
            if not rs:
                continue
            g = max((Polygon(r) for r in rs), key=lambda q: q.area).buffer(0)
            if g.is_empty:
                continue
            q = g.representative_point()
            oid, x, z = ("w" if o.from_way() else "r") + str(o.orig_id()), q.x, q.y
        elif o.is_way() and t.get("man_made") == "pier":
            try:
                g = LineString(np.column_stack(world([n.lon for n in o.nodes], [n.lat for n in o.nodes])))
            except osmium.InvalidLocationError:
                continue
            q = g.interpolate(0.5, normalized=True)
            oid, x, z = f"w{o.id}", q.x, q.y
        else:
            continue
        if zone.contains(Point(x, z)):
            (extra if t.get("man_made") == "pier" or t.get("place") in ("islet", "island") else out).append((oid, t, x, z, g))
    return out, extra


def pois(found, ds, streets):
    names = [(p["name"], g) for p, g in streets if p.get("name")]
    tree = shapely.STRtree([g for _, g in names])
    rows = []
    for oid, t, x, z, g in found:
        kind = next((k for k, key, vals in CATEGORY if t.get(key) and t[key] not in ("no", "vacant") and (vals is None or t[key] in vals)), None)
        name = t.get("name") or ""
        if t.get("highway") == "bus_stop" and name:
            kind = "bus_stop"
        elif t.get("railway") == "tram_stop" and name:
            kind = "tram_stop"
        elif t.get("railway") in ("station", "halt") and name:
            kind = "tram_stop" if t.get("station") in ("light_rail", "subway") or t.get("light_rail") == "yes" else "station"
        if not kind or (kind in NAMED_ONLY and not name) or t.get("access") == "private" and not name or t.get("highway") == "corridor":
            continue
        p = Point(x, z)
        d = next((k for k, q in ds.items() if q.contains(p)), "")
        street, near = t.get("addr:street") or "", ""
        if not street:
            k = tree.nearest(p)
            near = names[k][0] if names[k][1].distance(p) < 120 else ""
        rows.append({"id": oid, "category": kind, "type": t.get("shop") or t.get("amenity") or t.get("leisure") or t.get("tourism") or t.get("historic") or kind, "name": name,
                     "street": street or near, "streetFrom": "map" if street else "nearest" if near else "", "number": t.get("addr:housenumber") or "", "district": d,
                     "x": round(x, 1), "z": round(z, 1), "chain": kind not in ("bus_stop", "tram_stop", "station") and bool(t.get("brand") or t.get("brand:wikidata") or CHAINS.search(name) or name == "Müller"), "brand": t.get("brand") or "", "area": round(g.area) if g.geom_type != "Point" else 0})
    # one entry per place: a school is often mapped as ground, building and point; a stop as several masts
    rows.sort(key=lambda r: -r["area"])
    kept, by = [], defaultdict(list)
    for r in rows:
        reach = 170 if r["category"] in ("school", "bus_stop", "tram_stop", "station", "sports", "park", "sight", "swimming", "boat") else 60
        key = (r["category"], r["name"].lower())
        if r["name"] and any(np.hypot(q["x"] - r["x"], q["z"] - r["z"]) < reach for q in by[key]):
            continue
        by[key].append(r)
        kept.append(r)
    return sorted(kept, key=lambda r: (r["district"] or "~", r["category"], r["name"], r["id"]))


def rhine(osm):
    """Places for the river's name: its middle line every 3 km."""
    l = linemerge([g for p, g in osm["waterways"] if p.get("name") == "Rhein"])
    l = max(shapely.get_parts(l), key=lambda q: q.length)
    return [tuple(round(v) for v in l.interpolate(s).coords[0][:2]) for s in np.arange(1500, l.length, 3000)]


def city():
    """The 50 Stadtteile of the whole city (city.py), in world metres."""
    parts = json.loads((c.FULL / "boundaries/city.json").read_text())["parts"]
    return {k: affine_transform(shape(g), [1, 0, 0, -1, -351000, 5669000]).buffer(0) for k, g in (parts.items() if isinstance(parts, dict) else ((p["name"], p.get("geometry", p.get("shape"))) for p in parts))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-preview", action="store_true")
    ap.add_argument("--city", action="store_true", help="the whole city with the southern districts")
    a = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    c.guard(5e7)
    osm = osm_all.load()
    ds = city() if a.city else {k: g for k, g in districts().items()}
    tiles = c.tiles_doc()["tiles"]
    if a.city:  # the southern squares belong to the picture
        tiles = tiles + [{"ix": (int(k[:3]) - 351) * 2 + i, "iz": (5669 - int(k[4:])) * 2 - 2 + j} for k in c.tiles_doc()["south"] for i in (0, 1) for j in (0, 1)]
    zone = unary_union([box(t["ix"] * 500, t["iz"] * 500, t["ix"] * 500 + 500, t["iz"] * 500 + 500) for t in tiles]).buffer(400, join_style="mitre")
    zone = Polygon(max(shapely.get_parts(zone), key=lambda q: q.area).exterior)
    shapely.prepare(zone)
    cut = lambda rows: [(p, q) for p, g in rows if g.intersects(zone) for q in shapely.get_parts(g.intersection(zone)) if q.geom_type == "LineString"]
    level = lambda p: {k: 1 for k in ("bridge", "tunnel") if p.get(k)}
    roads = cut([(p, g) for p, g in osm["roads"] if p.get("access") != "private" or p["class"] in STREET and p.get("name")])
    st = lines([({"rank": STREET[p["class"]], "name": p.get("name", ""), "ref": p.get("ref", ""), **({"oneway": 1} if p.get("oneway") and STREET[p["class"]] < 3 else {}), **level(p)}, g)
                for p, g in roads if p["class"] in STREET and (p["class"] != "service" or p.get("service") not in ("driveway", "parking_aisle") and g.length > 25 or p.get("name"))])
    # a named shopping street without cars is a street on a map, not a thin path
    mall = lambda p: p["class"] == "pedestrian" and bool(p.get("name"))
    st += lines([({"rank": 3, "name": p["name"], "pedestrian": 1, **level(p)}, g) for p, g in roads if mall(p)])
    walk = lines([({"name": p.get("name", ""), **level(p)}, g) for p, g in roads if p["class"] in PATHS and not mall(p) and p.get("footway") not in ("sidewalk", "crossing", "traffic_island")])
    rail = lines([({"kind": "tram" if p["class"] in ("tram", "light_rail") else "train", "ref": p.get("ref", ""), "use": p.get("usage") or p.get("service") or ""}, g)
                  for p, g in cut(osm["rails"]) if p["class"] in ("rail", "tram", "light_rail")])
    tracks = [{**p, "line": flat(g, 0.4), "length": round(g.length)} for p, g in sorted(rail, key=lambda r: -r[1].length)]
    by = defaultdict(list)
    for p, g in osm["areas"]:
        if g.intersects(zone):
            by["water" if p["kind"] in ("water", "pool") else GREEN.get(p["kind"], "")].append(g.intersection(zone))
    lake = unary_union(by["water"])
    green = {k: areas([g.difference(lake) for g in by[k]], 2.0, 250) for k in ("field", "grass", "park", "allotments", "cemetery", "sport", "wood")}
    houses = [g.intersection(zone) for p, g in osm["osmBuildings"] if g.intersects(zone) and g.area > 25]
    doc = {
        "version": 1, "credit": "© OpenStreetMap contributors, ODbL 1.0", "bounds": [round(v) for v in zone.bounds],
        "districts": [{"name": k, "label": [round(g.representative_point().x), round(g.representative_point().y)], "rings": [r for q in shapely.get_parts(g) for r in rings(q, 2)]} for k, g in ds.items()],
        "streets": [{k: v for k, v in p.items() if v != ""} | {"line": flat(g, 0.8)} for p, g in sorted(st, key=lambda r: -r[0]["rank"])],
        "paths": [{k: v for k, v in p.items() if v != ""} | {"line": flat(g, 1.2)} for p, g in walk if g.length > 12],
        "tracks": [{k: v for k, v in t.items() if v != ""} for t in tracks],
        "water": [{"rings": r} for r in areas(by["water"], 1.5, 120)],
        "streams": [{"name": p.get("name", ""), "width": p["width"], "line": flat(g, 1.0)} for p, g in cut(osm["waterways"]) if not p.get("tunnel")],
        "green": [{"kind": k, "rings": r} for k, rs in green.items() for r in rs],
        "buildings": areas(houses, 1.2, 40, close=1.5),
    }
    doc["waterNames"] = [{"name": p["name"], "x": round(g.representative_point().x), "z": round(g.representative_point().y)} for p, g in osm["areas"] if p["kind"] == "water" and p.get("name") and g.intersects(zone)] \
        + ([{"name": "Rhein", "x": -1350, "z": 700}] if not a.city else [{"name": "Rhein", "x": x, "z": z} for x, z in rhine(osm)])
    dump = lambda name, d: (OUT / name).write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    dump("map.json", doc)
    found, _ = read_places(zone)
    ps = pois(found, ds, [(p, g) for p, g in osm["roads"] if p["class"] in STREET])
    dump("pois.json", {"version": 1, "credit": doc["credit"], "note": "names as mapped today, not 2005", "categories": GERMAN, "pois": [{k: v for k, v in r.items() if v not in ("", False, 0)} for r in ps]})
    with open(OUT / "pois.csv", "w", encoding="utf-8-sig", newline="") as f:  # utf-8-sig and ';' so that Excel in German opens it right
        w = csv.writer(f, delimiter=";")
        w.writerow(["Kategorie", "Name heute", "Name 2005", "Straße", "Nummer", "Stadtteil", "x", "z", "Kette", "id"])
        for r in ps:
            w.writerow([GERMAN[r["category"]], r["name"], "", r["street"], r["number"], r["district"] or "außerhalb", str(r["x"]).replace(".", ","), str(r["z"]).replace(".", ","), "ja" if r["chain"] else "", r["id"]])
    shutil.copyfile(c.HERE / "map_format.md", OUT / "FORMAT.md")
    print({k: len(v) for k, v in doc.items() if isinstance(v, list)}, {f.name: f"{f.stat().st_size / 1e3:.0f} kB" for f in OUT.iterdir()})
    print("places", len(ps), Counter(r["category"] for r in ps).most_common(), "chains", sum(r["chain"] for r in ps), "in the districts", sum(bool(r["district"]) for r in ps))
    if not a.no_preview:
        preview(doc, ps, OUT / "preview.jpg")


LOOK = {"petrol": ((230, 80, 60), "T"), "supermarket": ((240, 170, 40), "S"), "kiosk": ((250, 215, 60), "K"), "bakery": ((214, 160, 100), "B"), "pub": ((200, 120, 220), "P"),
        "restaurant": ((235, 110, 90), "R"), "snack": ((235, 140, 70), "I"), "ice_cream": ((250, 170, 200), "E"), "school": ((90, 160, 240), "S"), "church": ((235, 235, 240), "+"),
        "sports": ((100, 200, 120), "S"), "playground": ((130, 220, 140), "o"), "station": ((255, 60, 60), "S"), "tram_stop": ((255, 120, 60), "U"), "police": ((70, 110, 255), "P"),
        "garage": ((170, 170, 180), "W"), "boat": ((90, 210, 235), "~"), "swimming": ((90, 210, 235), "~"), "sight": ((240, 220, 160), "*")}


def preview(doc, ps, path, s=0.42):
    x0, z0, x1, z1 = doc["bounds"]
    k = 2  # drawn double size, then reduced
    im = Image.new("RGB", (int((x1 - x0) * s * k), int((z1 - z0) * s * k)), (31, 34, 40))
    d = ImageDraw.Draw(im)
    P = lambda f: [((f[i] - x0) * s * k, (f[i + 1] - z0) * s * k) for i in range(0, len(f), 2)]

    def area(rs, col):
        b = np.array(P(rs[0]))
        lo, hi = np.floor(b.min(0)).astype(int), np.ceil(b.max(0)).astype(int) + 1
        m = Image.new("L", tuple(int(v) for v in hi - lo), 0)
        q = ImageDraw.Draw(m)
        for i, r in enumerate(rs):
            q.polygon([(x - lo[0], y - lo[1]) for x, y in P(r)], fill=0 if i else 255)
        im.paste(col, (int(lo[0]), int(lo[1])), m)

    green = {"field": (46, 50, 44), "grass": (45, 60, 47), "park": (47, 70, 50), "allotments": (52, 64, 46), "cemetery": (50, 66, 56), "sport": (58, 78, 58), "wood": (36, 56, 42)}
    for g in doc["green"]:
        area(g["rings"], green[g["kind"]])
    for w in doc["water"]:
        area(w["rings"], (44, 82, 122))
    for w in doc["streams"]:
        d.line(P(w["line"]), fill=(44, 82, 122), width=max(2, int(w["width"] * s * k)))
    for b in doc["buildings"]:
        area(b, (62, 66, 76))

    def line(f, col, w):
        q = P(f)
        d.line(q, fill=col, width=w, joint="curve")
        for x, y in (q[0], q[-1]):
            d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=col)
    for p in doc["paths"]:
        d.line(P(p["line"]), fill=(84, 82, 74), width=1)
    for rank, w, col in ((4, 3, (112, 114, 120)), (3, 6, (168, 170, 174)), (2, 10, (232, 214, 160)), (1, 13, (238, 170, 84))):
        for r in doc["streets"]:
            if r["rank"] == rank and not r.get("tunnel"):
                line(r["line"], col, w)
    for t in doc["tracks"]:
        d.line(P(t["line"]), fill=(18, 18, 22) if t["kind"] == "train" else (200, 96, 86), width=4 if t["kind"] == "train" else 3)
    for q in doc["districts"]:
        for r in q["rings"]:
            d.line(P(r + r[:2]), fill=(250, 250, 250), width=3)
    font = lambda n: ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", n)
    for r in ps:
        if r["category"] in LOOK:
            col, ch = LOOK[r["category"]]
            x, y = P([r["x"], r["z"]])[0]
            h = 11
            d.rounded_rectangle([x - h, y - h, x + h, y + h], 5, fill=col, outline=(20, 20, 24), width=2)
            d.text((x, y), ch, font=font(16), fill=(20, 20, 24), anchor="mm")
    for q in doc["districts"]:
        d.text(P(q["label"])[0], q["name"].upper(), font=font(64), fill=(255, 255, 255), stroke_width=6, stroke_fill=(20, 22, 28), anchor="mm")
    for q in doc["waterNames"]:
        d.text(P([q["x"], q["z"]])[0], q["name"], font=font(26), fill=(170, 205, 240), stroke_width=3, stroke_fill=(20, 40, 60), anchor="mm")
    im.resize((im.width // k, im.height // k), Image.LANCZOS).save(path, quality=86)
    im.crop([int(v) for v in (*P([-450, -1750])[0], *P([1350, -550])[0])]).save(path.with_name("preview-centre.jpg"), quality=88)


if __name__ == "__main__":
    main()
