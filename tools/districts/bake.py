# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "shapely>=2.1", "pyproj"]
# ///
"""Names and outlines of the districts of Düsseldorf, the quarters inside them and the towns around.

    $GAME_DATA/tools/heavy-slot.sh uv run tools/districts/bake.py \
        --pbf $GAME_DATA/osm/duesseldorf-regbez-latest.osm.pbf --out regions/de-0211-duesseldorf/content/districts.json [--cache <file>]

--cache keeps what was read from the large file, so that a change of the rules below needs no second reading.
`--list` prints all names, to be corrected in NOT_HERE, RENAME and SKIP.

Data (c) OpenStreetMap contributors, ODbL 1.0; the result is a derived database under the same licence.

What becomes what (frame: x = E - 351000, z = -(N - 5669000), EPSG:25832, whole metres; docs/contracts/world.md)
  districts  the 49 official Stadtteile of 2005: boundary=administrative, admin_level 10 inside the city (today 50,
             see PART_OF_2005); the number of their Stadtbezirk from the admin_level 9 around them
  towns      admin_level 8 (6 for cities that are no part of a Kreis) around the city, cut to a frame
  landscapes parks, woods and lakes of the list LANDSCAPES, their mapped outline moved a little (EDGE, SHORE)
  waters     the Rhine as mapped water
  quarters   named parts of a district or a town; `source` = the object in OpenStreetMap (n, w, r and its number).
                                                   real: true  = mapped as an area with this name
                                                   real: false = only a point is mapped: the cell of that point among
             (or the middle of several objects that carry the name, see SHARED) among
             its neighbours (the point of the parent itself is one of them), cut to the parent, at most RADIUS around it, and not across a main railway line or a motorway
"""
import argparse
import json
import math
import pickle
import re
from pathlib import Path

import shapely
from shapely import wkb
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import unary_union

E0, N0 = 351000, 5669000
# How far a derived quarter reaches from its point, by the kind of place.
RADIUS = {"suburb": 900, "quarter": 800, "village": 900, "hamlet": 500, "neighbourhood": 600, "locality": 600}
# How far around the city the towns are kept.
RIM = 3500
# Smallest quarter worth a name, square metres.
LEAST = 40_000
SIMPLE = {"district": 5, "quarter": 6, "town": 12, "water": 8}

# Names to leave out: building projects newer than 2005 (Grafental, Paulshöfe), the others are
# administrative groups of quarters that have names of their own (as every name with a "/").
SKIP = {"Grafental", "Paulshöfe", "Duisburg-Süd", "Krefeld-Uerdingen"}
RENAME = {"Langenfeld (Rheinland)": "Langenfeld"}
# Districts of today that were a part of another one in 2005: they become a quarter of it.
PART_OF_2005 = {"Knittkuhl": "Hubbelrath"}
# Estates that are mapped as residential or waste land only; the Glashütte closed in 2005 and has a new name on the map.
ESTATES = {"Wersten-West": "Wersten-West", "Wersten-Mitte/Ost": "Wersten-Mitte/Ost", "Glasmacherviertel": "Gerresheimer Glashütte"}
# Quarters no place object names: the name stands on stops, streets, stations … Each one: what those objects are called
# and how far the quarter reaches; it lies in their middle. A name nothing on the map carries does not belong here.
SHARED = {
    "Niederheid": (r"Niederheid|(Industrie|Sport)park Niederheid|Niederheider (Straße|Wäldchen)", 600),
    "Alt-Himmelgeist": (r"Alt-Himmelgeist", 400),
    "Alt Eller": (r"Alt Eller", 350),
    "Eller Mitte": (r"(Düsseldorf-)?Eller Mitte( S)?", 500),
    "Eller Süd": (r"(Düsseldorf-)?Eller Süd( S)?", 500),
    "Rath Mitte": (r"(D(üsseldorf)?-)?Rath Mitte( S)?", 500),
    "Oberrath": (r"Oberrath", 500),
    "Neu Lichtenbroich": (r"Neu Lichtenbroich", 400),
    "Medienhafen": (r".*\bMedienhafen\b.*", 500),
    "Ostparksiedlung": (r"Ostparksiedlung", 300),
    "Siedlung Höherweg": (r"Siedlung Höherweg", 300),
    "Siedlung Kürtenstraße": (r"Siedlung Kürtenstraße", 300),
    "Messe": (r"Messe (Süd|Nord|Congress).*", 600),
    "Flughafen": (r"(D-|Düsseldorf )?Flughafen( Terminal.*| Bahnhof)?", 900),
    "Universität": (r"Universität (Ost|West|Mensa|Nord|Süd|Mitte).*", 500),
}
# Parks, woods, lakes: no part of a district, told only to the one who is inside and not in a hurry.
LANDSCAPES = {
    "Urdenbacher Kämpe", "Schlosspark Benrath", "Forst Benrath", "Garather Schlosspark", "Garather Forst", "Hasseler Forst", "Eller Forst",
    "Himmelgeister Rheinbogen", "Unterbacher See", "Elbsee", "Menzelsee", "Schlupkotensee", "Park Elbroich", "Niederheider Wäldchen",
    "Schlosspark Eller", "Südpark", "Volksgarten", "Botanischer Garten", "Freizeitpark Ulenbergstraße", "Deichsee", "Hofgarten", "Rheinpark",
    "Nordpark", "Zoopark", "Ostpark", "Ständehauspark", "Spee'scher Graben", "Grafenberger Wald", "Aaper Wald", "Kittelbachpark",
    "Lantz'scher Park", "Schlosspark Kalkum", "Schlosspark Heltorf", "Überanger Mark", "Heltorfer Mark", "Angermunder See", "Rotthäuser Bachtal",
    "Nordfriedhof", "Südfriedhof", "Zonser Grind", "Uedesheimer Rheinbogen", "Ilvericher Altrheinschlinge",
}
# A road along the edge is not in the park (metres inwards); a lake is told on its shore (metres outwards).
EDGE, SHORE = 12, 40
# `locality` is mostly field names; only these are known well enough to be told.
LOCALITIES: set[str] = set()


def read(pbf):
    import osmium
    from osmium.filter import KeyFilter, TagFilter
    from pyproj import Transformer

    to_utm = Transformer.from_crs(4326, 25832, always_xy=True).transform
    fab = osmium.geom.WKBFactory()
    out = []
    near = box(6.55, 51.03, 7.1, 51.38)

    def area(o):
        try:
            g = wkb.loads(fab.create_multipolygon(o), hex=True)
        except RuntimeError as e:
            print("broken outline left out:", o.tags.get("name"), e)
            return
        if g.intersects(near):
            out.append({"id": ("w" if o.from_way() else "r") + str(o.orig_id()), "tags": dict(o.tags), "shape": shapely.make_valid(shapely.transform(g, lambda x, y: world(to_utm(x, y)), interleaved=False))})

    def world(en):
        e, n = en
        return e - E0, -(n - N0)

    names = KeyFilter("boundary", "place")
    for o in osmium.FileProcessor(pbf).with_areas(names).with_filter(names):
        if "name" not in o.tags or not ("place" in o.tags or o.tags.get("boundary") in ("administrative", "place")):
            continue
        if o.is_area():
            area(o)
        elif o.is_node() and near.contains(Point(o.lon, o.lat)):
            out.append({"id": f"n{o.id}", "tags": dict(o.tags), "shape": Point(world(to_utm(o.lon, o.lat)))})
    river = TagFilter(("water", "river"), ("waterway", "riverbank"))
    for o in osmium.FileProcessor(pbf).with_areas(river).with_filter(river):
        if o.is_area():
            area(o)
    # what separates quarters: main railway lines and motorways
    lines = TagFilter(("highway", "motorway"), ("usage", "main"), ("usage", "branch"))
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(lines):
        if o.is_way() and "tunnel" not in o.tags:
            line = LineString([(n.lon, n.lat) for n in o.nodes if n.location.valid()])
            if line.intersects(near):
                out.append({"id": f"w{o.id}", "tags": dict(o.tags), "shape": shapely.transform(line, lambda x, y: world(to_utm(x, y)), interleaved=False)})
    # estates, parks, woods with a name
    named = KeyFilter("name")
    for o in osmium.FileProcessor(pbf).with_areas(named).with_filter(named):
        if o.is_area() and not {"building", "place"} & {t.k for t in o.tags} and o.tags.get("boundary") != "administrative" and {"landuse", "leisure", "natural", "boundary"} & {t.k for t in o.tags}:
            area(o)
    # streets, stops, schools, churches … with a name: evidence for quarters that no place object names
    keys = {"highway", "public_transport", "railway", "amenity", "leisure", "tourism", "historic", "shop", "office", "natural", "man_made", "club", "sport"}
    city = box(6.68, 51.12, 6.95, 51.36)
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(named):
        kind = next((t for t in o.tags if t.k in keys), None)
        if kind is None:
            continue
        at = [(o.lon, o.lat)] if o.is_node() else [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if not at or not city.contains(Point(at[len(at) // 2])):
            continue
        at = [world(to_utm(*p)) for p in at]
        out.append({"id": ("n" if o.is_node() else "w") + str(o.id), "tags": dict(o.tags), "feature": f"{kind.k}={kind.v}", "shape": Point(at[0]) if len(at) == 1 else LineString(at)})
    return out


def coded(shape):
    """Rings as [x, z, dx, dz, …] in whole metres, without the closing corner."""
    rings = []
    for p in getattr(shape, "geoms", [shape]):
        if p.geom_type != "Polygon":
            continue
        for ring in [p.exterior, *p.interiors]:
            pts = []
            for x, z in ring.coords[:-1]:
                q = (round(x), round(z))
                if not pts or pts[-1] != q:
                    pts.append(q)
            if len(pts) < 3:
                continue
            rings.append([*pts[0], *(v for a, b in zip(pts, pts[1:]) for v in (b[0] - a[0], b[1] - a[1]))])
    return rings


def build(found):
    def admin(level):
        return [f for f in found if f["shape"].area > 0 and f["tags"].get("boundary") == "administrative" and f["tags"].get("admin_level") == level]

    city = next(f for f in admin("6") if f["tags"]["name"] == "Düsseldorf")["shape"]
    inside = lambda s: city.contains(s.representative_point())
    boroughs = [(int(re.search(r"\d+", f["tags"]["name"] + " " + f["tags"].get("ref", "0")).group()), f["shape"]) for f in admin("9") if inside(f["shape"])]
    districts = {}
    for f in admin("10"):
        if inside(f["shape"]):
            p = f["shape"].representative_point()
            districts[f["tags"]["name"]] = {"shape": f["shape"], "borough": next(n for n, b in boroughs if b.contains(p))}
    joined = []
    for name, whole in PART_OF_2005.items():
        d = districts.pop(name)
        districts[whole]["shape"] = districts[whole]["shape"].union(d["shape"])
        joined.append((whole, name, d["shape"]))
    frame = box(*city.bounds).buffer(RIM, join_style="mitre")
    towns = {}
    for f in admin("8") + admin("6"):
        t = f["tags"]
        if t["name"] == "Düsseldorf" or re.search(r"[Kk]reis", t["name"]) or not f["shape"].intersects(frame):
            continue
        cut = f["shape"].intersection(frame)
        if cut.area > LEAST:
            towns.setdefault(RENAME.get(t["name"], t["name"]), {"shape": cut})
    parents = districts | towns
    walls = unary_union([f["shape"] for f in found if f["shape"].geom_type == "LineString" and "feature" not in f]).buffer(8)
    def middle(points):
        xs, zs = sorted(p.x for p in points), sorted(p.y for p in points)
        return Point(xs[len(xs) // 2], zs[len(zs) // 2])

    # the names of parts: areas first, then points
    KINDS = set(RADIUS)
    real, points = {(p, n): ("district of today", s) for p, n, s in joined}, {}
    for f in found:
        if "feature" in f:
            continue
        t, s = f["tags"], f["shape"]
        if "name" not in t:
            continue
        name = RENAME.get(t["name"], t["name"])
        kind = t.get("place")
        level = t.get("admin_level")
        part = kind in KINDS or (level in ("9", "10", "11") and t.get("boundary") == "administrative")
        if not part or name in SKIP or "/" in name or (kind == "locality" and name not in LOCALITIES):
            continue
        p = s if s.geom_type == "Point" else s.representative_point()
        parent = next((n for n, d in parents.items() if d["shape"].contains(p)), None)
        if parent is None or name in districts or re.match(r"(Stadt)?[Bb]ezirk", name):
            # the point of the district itself keeps its middle free of the quarters around it
            if parent == name and s.geom_type == "Point":
                points.setdefault(parent, []).append((name, kind, p, f["id"]))
            continue
        if s.geom_type == "Point":
            points.setdefault(parent, []).append((name, kind or "quarter", p, f["id"]))
        elif s.area >= LEAST and (parent, name) not in real and name != parent:
            real[parent, name] = (f["id"], s.intersection(parents[parent]["shape"]))
    for f in found:
        name = ESTATES.get(f["tags"].get("name"))
        if name and "feature" not in f and f["tags"].get("landuse") and city.contains(f["shape"].representative_point()):
            p = f["shape"].representative_point()
            parent = next(n for n, d in districts.items() if d["shape"].contains(p))
            real[parent, name] = (f["id"], f["shape"].intersection(districts[parent]["shape"]))
    reach = {}
    for name, (pattern, radius) in SHARED.items():
        same = [f for f in found if "feature" in f and re.fullmatch(pattern, f["tags"]["name"]) and city.contains(f["shape"].representative_point())]
        if not same:
            raise SystemExit(f"nothing on the map is called {name}")
        # every name counts once: a stop with six signs is one place
        p = middle([middle([f["shape"].representative_point() for f in same if f["tags"]["name"] == n]) for n in {f["tags"]["name"] for f in same}])
        parent = next(n for n, d in districts.items() if d["shape"].contains(p))
        reach[name] = radius
        points.setdefault(parent, []).append((name, "shared", p, f"{len(same)} objects, " + " ".join(f["id"] for f in same[:3])))
    quarters = [{"name": n, "in": p, "real": True, "source": i, "shape": s} for (p, n), (i, s) in real.items()]
    for parent, sites in points.items():
        taken = unary_union([s for (p, _), (_, s) in real.items() if p == parent] or [Point(0, 0).buffer(0)])
        # a point inside its own mapped area or named like it adds nothing
        sites = [s for s in sites if (parent, s[0]) not in real]
        seen = {}
        for s in sites:
            seen.setdefault(s[0], s)
        # the point of the district itself says nothing where a quarter has its own next to it
        sites = [s for s in seen.values() if s[0] != parent or all(s[2].distance(o[2]) > 300 for o in seen.values() if o is not s)]
        if not sites:
            continue
        cells = [frame] if len(sites) == 1 else list(shapely.voronoi_polygons(MultiPoint([s[2] for s in sites]), extend_to=frame, ordered=True).geoms)
        for (name, kind, p, source), cell in zip(sites, cells):
            if name == parent:
                continue
            shape = cell.intersection(p.buffer(reach.get(name) or RADIUS.get(kind, 700), quad_segs=6)).intersection(parents[parent]["shape"]).difference(taken)
            if not re.search(r" (Mitte|Süd)$", name):  # those are named after a station: they lie on both sides of the tracks
                shape = shape.difference(walls)
            # only the piece the point lies in
            pieces = [g for g in getattr(shape, "geoms", [shape]) if g.area > LEAST / 2]
            if pieces:
                quarters.append({"name": name, "in": parent, "real": False, "source": source, "shape": Polygon(min(pieces, key=lambda g: g.distance(p)).exterior)})
    quarters.sort(key=lambda q: q["shape"].area)
    rhine = unary_union([f["shape"] for f in found if "feature" not in f and (f["tags"].get("water") == "river" or f["tags"].get("waterway") == "riverbank") and f["tags"].get("name", "Rhein") == "Rhein"]).intersection(frame)
    rhine = max(getattr(rhine, "geoms", [rhine]), key=lambda g: g.area)
    landscapes = []
    around = city.buffer(1500)
    for name in sorted(LANDSCAPES):
        same = [f for f in found if f["tags"].get("name") == name and "feature" not in f and f["shape"].area > 0 and around.contains(f["shape"].representative_point())]
        if not same:
            raise SystemExit(f"nothing on the map is called {name}")
        whole = unary_union([f["shape"].buffer(SHORE if f["tags"].get("natural") == "water" else -EDGE) for f in same])
        whole = unary_union([Polygon(g.exterior, [r for r in g.interiors if Polygon(r).area > LEAST]) for g in getattr(whole, "geoms", [whole]) if g.area > LEAST / 4])
        landscapes.append({"name": name, "source": " ".join(f["id"] for f in same[:3]), "shape": whole})
    landscapes.sort(key=lambda q: q["shape"].area)
    return districts, towns, quarters, rhine, landscapes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pbf", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--cache")
    ap.add_argument("--list", action="store_true")
    a = ap.parse_args()
    cache = Path(a.cache) if a.cache else None
    if cache and cache.exists():
        found = pickle.loads(cache.read_bytes())
    else:
        found = read(a.pbf)
        if cache:
            cache.write_bytes(pickle.dumps(found))
    districts, towns, quarters, rhine, landscapes = build(found)
    # borders shared by two districts stay shared
    names = list(districts)
    shapes = shapely.coverage_simplify([districts[n]["shape"] for n in names], SIMPLE["district"])
    out = {
        "version": 1,
        "credit": "© OpenStreetMap contributors, ODbL 1.0",
        "frame": "x = E - 351000, z = -(N - 5669000), EPSG:25832, metres; a ring is its first corner, then the steps",
        "districts": [{"name": n, "borough": districts[n]["borough"], "rings": coded(s)} for n, s in sorted(zip(names, shapes))],
        "towns": [{"name": n, "rings": coded(t["shape"].simplify(SIMPLE["town"]))} for n, t in sorted(towns.items())],
        "quarters": [{"name": q["name"], "in": q["in"], "real": q["real"], "source": q["source"], "rings": coded(q["shape"].simplify(SIMPLE["quarter"]))} for q in quarters],
        "landscapes": [{"name": q["name"], "source": q["source"], "rings": coded(q["shape"].simplify(SIMPLE["quarter"]))} for q in landscapes],
        "waters": [{"name": "Rhein", "rings": coded(rhine.simplify(SIMPLE["water"]))}],
    }
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    text = re.sub(r'(\{"name")', r"\n\1", text) + "\n"  # one place per line: a changed name shows in a diff
    Path(a.out).write_text(text)
    own = [q for q in quarters if q["in"] in districts]
    print(f"{len(districts)} districts, {len(own)} quarters in them ({sum(q['real'] for q in own)} mapped, {sum(not q['real'] for q in own)} from a point), {len(towns)} towns with {len(quarters) - len(own)} quarters; {len(text) / 1000:.0f} kB")
    if a.list:
        print("landscapes: " + ", ".join(f"{q['name']} {q['shape'].area / 1e4:.0f} ha" for q in sorted(landscapes, key=lambda q: q["name"])))
        for n in [*sorted(districts, key=lambda n: (districts[n]["borough"], n)), *sorted(towns)]:
            print(f"{districts[n]['borough'] if n in districts else '-'} {n}: " + ", ".join(sorted(q["name"] + ("" if q["real"] else "*") + f" {math.sqrt(q['shape'].area / math.pi):.0f}" for q in quarters if q["in"] == n)))


if __name__ == "__main__":
    main()
