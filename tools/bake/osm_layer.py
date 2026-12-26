# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "rasterio", "lxml"]
# ///
"""OpenStreetMap -> one osm.json per game tile (bake.py turns it into data.json: docs/contracts/world.md).

    uv run tools/bake/osm_layer.py --tiles 351_5669

Reads the small cut file made by osm_cut.py. Lines and areas are CUT at tile
borders (both tiles get the same cut point and the same id); points belong to
exactly one tile. Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import json
import math
import re
import time
from collections import Counter, defaultdict

import numpy as np
import osmium
import rasterio
import shapely
from pyproj import Transformer
from rasterio.features import rasterize
from shapely.geometry import LineString, box
from shapely.strtree import STRtree

import layers_common as lc

LINES = {k: v["line"] for k, v in json.loads((lc.Path(__file__).parent / "roads_overrides.json").read_text()).items() if isinstance(v, dict) and "line" in v}

VERSION = 1
CREDIT = "© OpenStreetMap contributors, ODbL 1.0"
_tr = Transformer.from_crs(4326, 25832, always_xy=True)

# ------------------------------------------------------------------ defaults
LANE = {"motorway": 3.75, "trunk": 3.5, "primary": 3.25, "secondary": 3.25, "tertiary": 3.1}
WIDTH = {  # metres, used when neither width nor lanes is tagged
    "motorway": 8.0, "trunk": 7.5, "primary": 7.0, "secondary": 7.0, "tertiary": 6.5,
    "motorway_link": 5.0, "trunk_link": 5.0, "primary_link": 4.5, "secondary_link": 4.5, "tertiary_link": 4.5,
    "unclassified": 6.0, "residential": 7.0, "living_street": 5.0, "service": 3.5, "pedestrian": 5.0,
    "track": 2.8, "cycleway": 2.0, "footway": 2.0, "path": 1.8, "steps": 2.0, "bridleway": 2.0,
    "platform": 3.0, "construction": 5.0, "road": 5.0,
}
PAVED_CLASSES = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "road",
                 "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "service"}
SURFACE = {  # OSM value -> the short list the game needs
    "asphalt": "asphalt", "chipseal": "asphalt", "concrete": "concrete", "concrete:plates": "concrete",
    "concrete:lanes": "concrete", "paved": "paving_stones", "paving_stones": "paving_stones", "bricks": "paving_stones",
    "sett": "sett", "cobblestone": "sett", "unhewn_cobblestone": "sett", "gravel": "gravel", "fine_gravel": "gravel",
    "pebblestone": "gravel", "compacted": "compacted", "unpaved": "compacted", "grass": "grass",
    "grass_paver": "grass_paver", "ground": "dirt", "dirt": "dirt", "earth": "dirt", "mud": "dirt", "sand": "sand",
    "woodchips": "woodchips", "wood": "wood", "metal": "metal", "rock": "gravel", "tartan": "tartan",
    "clay": "clay", "artificial_turf": "artificial_turf", "acrylic": "tartan", "rubber": "tartan",
}
CARD = {k: i * 22.5 for i, k in enumerate(
    "N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW".split())}

# first match wins: (key, values or None = any, kind)
AREA_RULES = [
    ("natural", {"water"}, "water"), ("landuse", {"basin", "reservoir"}, "water"),
    ("leisure", {"swimming_pool", "paddling_pool"}, "pool"), ("amenity", {"fountain"}, "fountain"),
    ("natural", {"wetland"}, "wetland"),
    ("leisure", {"track"}, "sports_track"), ("leisure", {"pitch"}, "pitch"),
    ("playground", {"sandpit"}, "sand"), ("playground", {"water_basin"}, "pool"),
    ("natural", {"sand", "beach"}, "sand"), ("golf", {"bunker"}, "sand"),
    ("leisure", {"playground"}, "playground"),
    ("area:highway", None, "road_area"),
    ("public_transport", {"platform"}, "platform"), ("railway", {"platform"}, "platform"),
    ("highway", {"platform"}, "platform"),
    ("amenity", {"parking", "parking_space", "motorcycle_parking"}, "parking"),
    ("amenity", {"bicycle_parking"}, "bicycle_parking"),
    ("highway", {"pedestrian", "footway", "path", "living_street"}, "square"), ("place", {"square"}, "square"),
    ("highway", {"service", "residential", "rest_area", "services"}, "road_area"),
    ("leisure", {"schoolyard"}, "square"),
    ("landuse", {"flowerbed"}, "flowerbed"), ("natural", {"shrubbery"}, "scrub"),
    ("natural", {"wood"}, "forest"), ("landuse", {"forest"}, "forest"), ("natural", {"scrub"}, "scrub"),
    ("natural", {"heath"}, "meadow"), ("natural", {"grassland"}, "meadow"),
    ("barrier", {"hedge"}, "hedge_area"),
    ("landuse", {"orchard"}, "orchard"), ("landuse", {"meadow"}, "meadow"), ("landuse", {"grass", "village_green"}, "grass"),
    ("landuse", {"allotments"}, "allotments"), ("landuse", {"cemetery"}, "cemetery"), ("amenity", {"grave_yard"}, "cemetery"),
    ("landuse", {"farmland"}, "farmland"), ("landuse", {"farmyard"}, "farmyard"),
    ("natural", {"bare_rock", "scree", "shingle", "gravel"}, "gravel"),
    ("landuse", {"construction", "brownfield"}, "construction"), ("landuse", {"railway"}, "railway_land"),
    ("leisure", {"garden"}, "garden"), ("leisure", {"park"}, "park"), ("landuse", {"recreation_ground"}, "park"),
    ("leisure", {"sports_centre", "stadium", "horse_riding"}, "sports_ground"),
    ("leisure", {"nature_reserve"}, "nature_reserve"),
    ("amenity", {"school", "kindergarten"}, "school_ground"),
    ("landuse", {"residential"}, "residential"), ("landuse", {"industrial", "commercial", "retail"}, "industrial"),
]
POINT_RULES = [
    ("amenity", {"waste_basket": "bin", "bench": "bench", "post_box": "post_box", "bicycle_parking": "bicycle_parking",
                 "fountain": "fountain", "recycling": "recycling", "waste_disposal": "waste_container",
                 "telephone": "telephone", "clock": "clock", "vending_machine": "vending_machine", "grit_bin": "grit_bin",
                 "toilets": "toilets", "shelter": "shelter", "taxi": "taxi_stand", "ticket_validator": "ticket_validator",
                 "drinking_water": "drinking_water", "charging_station": "charging_station",
                 "parking_entrance": "parking_entrance", "bbq": "bbq", "hunting_stand": "hunting_stand"}),
    ("highway", {"street_lamp": "lamp", "traffic_signals": "traffic_signal", "crossing": "crossing", "bus_stop": "bus_stop",
                 "stop": "stop_sign", "give_way": "give_way_sign", "turning_circle": "turning_circle",
                 "speed_camera": "speed_camera"}),
    ("railway", {"tram_stop": "tram_stop", "halt": "station", "station": "station", "signal": "rail_signal",
                 "buffer_stop": "buffer_stop", "milestone": "rail_milestone", "level_crossing": "level_crossing",
                 "switch": "rail_switch", "tram_level_crossing": "tram_crossing", "tram_crossing": "tram_crossing",
                 "train_station_entrance": "station_entrance", "subway_entrance": "station_entrance"}),
    ("public_transport", {"platform": "platform_stop"}),
    ("natural", {"tree": "tree", "shrub": "shrub", "stone": "boulder"}),
    ("barrier", {"bollard": "bollard", "gate": "gate", "lift_gate": "lift_gate", "cycle_barrier": "cycle_barrier",
                 "block": "block", "kissing_gate": "gate", "swing_gate": "lift_gate", "log": "log",
                 "full-height_turnstile": "turnstile"}),
    ("historic", {"memorial": "memorial", "monument": "memorial", "wayside_cross": "wayside_cross", "boundary_stone": "boulder"}),
    ("tourism", {"artwork": "artwork", "information": "info_board", "picnic_site": "picnic_table"}),
    ("leisure", {"picnic_table": "picnic_table", "fitness_station": "fitness_station", "pitch": "small_pitch"}),
    ("advertising", {"column": "advertising_column", "billboard": "billboard"}),
    ("man_made", {"flagpole": "flagpole", "street_cabinet": "street_cabinet", "tower": "tower", "mast": "mast",
                  "charge_point": "charging_station", "manhole": "manhole"}),
    ("emergency", {"fire_hydrant": "fire_hydrant"}),
    ("waterway", {"weir": "weir", "waterfall": "weir"}),
    ("power", {"tower": "power_tower", "pole": "power_pole"}),
]
LINE_KINDS = {"hedge": "hedge", "fence": "fence", "wall": "wall", "retaining_wall": "retaining_wall", "city_wall": "wall",
              "guard_rail": "guard_rail", "handrail": "handrail", "bollard": "bollard_row", "kerb": None}
POI_KEYS = ["shop", "amenity", "tourism", "office", "craft", "leisure", "historic", "healthcare"]
POI_SKIP = {"bench", "waste_basket", "parking", "parking_space", "parking_entrance", "bicycle_parking", "vending_machine",
            "post_box", "recycling", "shelter", "clock", "grit_bin", "ticket_validator", "fountain", "waste_disposal",
            "information", "artwork", "picnic_table", "pitch", "track", "garden", "swimming_pool", "playground",
            "schoolyard", "charging_station", "memorial", "nature_reserve", "fitness_station", "stables", "vacant"}


# ------------------------------------------------------------------ helpers
def num(v):
    """'2.5 m' -> 2.5; None when not a plain number."""
    m = re.match(r"\s*(\d+(?:[.,]\d+)?)\s*(m|km/h)?\s*$", v or "")
    return float(m[1].replace(",", ".")) if m else None


def direction(v):
    """Compass degrees, clockwise from north, or None."""
    if not v:
        return None
    if v.upper() in CARD:
        return CARD[v.upper()]
    d = num(v.replace("°", ""))
    return d % 360 if d is not None else None


def yes(v):
    return v is not None and v not in ("no", "none", "0")


def clean(d):
    return {k: v for k, v in d.items() if v is not None and v is not False and v != ""}


def r1(v):
    v = round(float(v), 1)
    return int(v) if v == int(v) else v


def flat(coords):
    out = []
    for x, z in coords:
        p = (r1(x), r1(z))
        if out[-2:] != list(p):
            out += p
    return out


def layer_of(t):
    try:
        lay = int(float(t.get("layer", "0")))
    except ValueError:
        lay = 0
    if lay == 0 and yes(t.get("bridge")):
        lay = 1
    if lay == 0 and yes(t.get("tunnel")):
        lay = -1
    return lay


def indoor(t):
    """Things inside buildings or on underground levels, which the open world cannot place."""
    if yes(t.get("indoor")) or t.get("highway") == "corridor" or t.get("location") == "underground":
        return True
    lv = [num(p.lstrip("-")) and float(p) for p in re.split(r"[;,]", t.get("level", "")) if re.fullmatch(r"-?\d+(\.\d+)?", p)]
    return bool(lv) and max(lv) < 0


def surface_of(t, cls, sidewalk=False):
    s = t.get("surface")
    if s in SURFACE:
        return SURFACE[s], True
    if cls in ("track",):
        return "compacted", False
    if cls in PAVED_CLASSES:
        return "asphalt", False
    if cls in ("path", "bridleway"):
        return "compacted", False
    return "paving_stones", False


def road(t, oid):
    cls = t["highway"]
    if cls == "construction":
        cls = "construction"
    lanes = num(t.get("lanes"))
    w = num(t.get("width")) or num(t.get("est_width"))
    src = "tag"
    if not w or w > 40:
        base = cls.replace("_link", "")
        if lanes and base in LANE:
            w, src = lanes * LANE[base] + 0.5, "lanes"
        else:
            w, src = WIDTH.get(cls, 3.0), "default"
            if cls == "service":
                w = {"parking_aisle": 5.0, "driveway": 3.0, "alley": 3.0}.get(t.get("service"), w)
            elif t.get("oneway") == "yes" and cls in ("residential", "unclassified", "tertiary", "secondary", "primary"):
                w = max(3.5, w * 0.7)
    surf, tagged = surface_of(t, cls)
    side = {}
    for k in ("sidewalk", "sidewalk:both", "sidewalk:left", "sidewalk:right"):
        if k in t:
            side[k.split(":")[-1] if ":" in k else "any"] = t[k]
    park = {k.split(":")[1]: v for k, v in t.items() if re.fullmatch(r"parking:(both|left|right)", k)}
    return clean({
        "id": oid, "class": cls, "name": t.get("name"), "ref": t.get("ref"),
        "surface": surf, "surfaceTagged": tagged or None,
        "width": r1(w), "widthFrom": src, "lanes": int(lanes) if lanes else None,
        "oneway": t.get("oneway") in ("yes", "1", "true") or t.get("junction") == "roundabout" or None,
        "onewayReversed": t.get("oneway") == "-1" or None,
        "bridge": yes(t.get("bridge")) or None, "tunnel": yes(t.get("tunnel")) or None, "layer": layer_of(t) or None,
        "passage": t.get("tunnel") == "building_passage" or None,
        "lit": t.get("lit"), "maxspeed": int(num(t.get("maxspeed"))) if num(t.get("maxspeed")) else None,
        "walkSpeed": t.get("maxspeed") == "walk" or None,
        "sidewalk": side or None, "parking": park or None, "footway": t.get("footway"), "service": t.get("service"),
        "bicycle": t.get("bicycle"), "foot": t.get("foot"), "access": t.get("access"),
        "smoothness": t.get("smoothness"), "stepCount": int(num(t.get("step_count"))) if num(t.get("step_count")) else None,
        "tramOnRoad": yes(t.get("embedded_rails")) or None,
    })


def rail(t, oid):
    cls = t["railway"]
    return clean({
        "id": oid, "class": cls, "name": t.get("name"), "ref": t.get("ref"), "usage": t.get("usage"), "service": t.get("service"),
        "gauge": int(num((t.get("gauge") or "").split(";")[0]) or 1435), "electrified": t.get("electrified"),
        "width": 3.6 if cls == "rail" else 3.0,
        "bridge": yes(t.get("bridge")) or None, "tunnel": yes(t.get("tunnel")) or None, "layer": layer_of(t) or None,
        "maxspeed": int(num(t.get("maxspeed"))) if num(t.get("maxspeed")) else None,
        "surface": SURFACE.get(t.get("surface"), None), "embedded": yes(t.get("embedded")) or None,
    })


def area_kind(t):
    for k, vals, kind in AREA_RULES:
        if k in t and (vals is None or t[k] in vals):
            return kind
    return None


def point_kind(t):
    for k, m in POINT_RULES:
        if t.get(k) in m:
            return m[t[k]]
    return None


def point_props(kind, t):
    p = {"name": t.get("name"), "ref": t.get("ref")}
    if kind == "bench":
        p.update(dir=direction(t.get("direction")), backrest=t.get("backrest"), material=t.get("material"),
                 colour=t.get("colour"), seats=num(t.get("seats")))
    elif kind == "lamp":
        p.update(dir=direction(t.get("direction")), type=t.get("lamp_type"), mount=t.get("lamp_mount") or t.get("support"),
                 height=num(t.get("height")))
    elif kind in ("tree", "shrub"):
        p.update(species=t.get("species") or t.get("genus") or t.get("taxon"), speciesDe=t.get("species:de") or t.get("genus:de"),
                 leaf=t.get("leaf_type"), cycle=t.get("leaf_cycle"), height=num(t.get("height")),
                 crown=num(t.get("diameter_crown")), circumference=num(t.get("circumference")), denotation=t.get("denotation"))
    elif kind == "bin":
        p.update(waste=t.get("waste"), colour=t.get("colour"), dogBags=t.get("vending") == "excrement_bags" or None)
    elif kind in ("bus_stop", "tram_stop", "platform_stop", "station"):
        p.update(shelter=t.get("shelter"), bench=t.get("bench"), bin=t.get("bin"), dir=direction(t.get("direction")),
                 towards=t.get("towards"))
    elif kind == "crossing":
        p.update(crossing=t.get("crossing"), island=t.get("crossing:island"), markings=t.get("crossing:markings"),
                 lowered=t.get("kerb"))
    elif kind == "post_box":
        p.update(operator=t.get("operator"), dir=direction(t.get("direction")))
    elif kind == "bicycle_parking":
        p.update(type=t.get("bicycle_parking"), capacity=num(t.get("capacity")), covered=t.get("covered"))
    elif kind in ("artwork", "memorial"):
        p.update(type=t.get("artwork_type") or t.get("memorial"), material=t.get("material"))
    elif kind == "info_board":
        p.update(type=t.get("information"))
    elif kind == "small_pitch":
        p.update(sport=t.get("sport"))
    elif kind in ("traffic_signal", "stop_sign", "give_way_sign"):
        p.update(side=t.get("traffic_signals:direction") or t.get("direction"))
    elif kind == "vending_machine":
        p.update(vending=t.get("vending"))
    elif kind == "recycling":
        p.update(type=t.get("recycling_type"))
    return p


# ------------------------------------------------------------------ reading
def coords_of(way):
    ll = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
    if len(ll) < 2:
        return None
    e, n = _tr.transform([p[0] for p in ll], [p[1] for p in ll])
    return np.column_stack([np.array(e) - lc.E0, lc.N0 - np.array(n)])


def pt(lon, lat):
    e, n = _tr.transform(lon, lat)
    return e - lc.E0, lc.N0 - n


def read(pbf, window):
    """Everything whose geometry touches `window` (shapely box in world x/z)."""
    out = {k: [] for k in ("roads", "rails", "waterways", "lines", "areas", "points", "pois", "entrances", "bnames", "osmBuildings")}
    stops = defaultdict(set)  # osm element -> {(mode, ref, colour, to)}
    for o in osmium.FileProcessor(str(pbf), osmium.osm.RELATION):
        t = o.tags
        if t.get("type") == "route" and t.get("route") in ("bus", "tram", "light_rail", "subway", "train") and t.get("ref"):
            for m in o.members:
                if m.type in "nw":
                    stops[m.type + str(m.ref)].add((t["route"], t["ref"]))
    minx, minz, maxx, maxz = window.bounds
    wkb = osmium.geom.WKBFactory()

    def hits(c):
        return c[:, 0].max() >= minx and c[:, 0].min() <= maxx and c[:, 1].max() >= minz and c[:, 1].min() <= maxz

    def lines_at(oid):
        s = sorted(stops.get(oid, ()))
        return [{"mode": m, "ref": r} for m, r in s] or None

    def add_poi(oid, t, x, z, building=False):
        for k in POI_KEYS:
            v = t.get(k)
            if v and v not in POI_SKIP and (t.get("name") or k == "shop") and v != "yes" or (k == "shop" and v == "yes"):
                out["pois"].append(clean({"id": oid, "x": r1(x), "z": r1(z), "group": k, "type": v, "name": t.get("name"),
                                          "brand": t.get("brand"), "cuisine": t.get("cuisine"), "level": t.get("level"),
                                          "street": t.get("addr:street"), "number": t.get("addr:housenumber"),
                                          "isBuilding": building or None}))
                return

    for o in osmium.FileProcessor(str(pbf)).with_locations().with_areas():
        if o.is_node():
            if not len(o.tags):
                continue
            x, z = pt(o.lon, o.lat)
            if not (minx <= x <= maxx and minz <= z <= maxz):
                continue
            t = dict(o.tags)
            oid = f"n{o.id}"
            if yes(t.get("entrance")):
                out["entrances"].append(clean({"id": oid, "x": r1(x), "z": r1(z), "type": t["entrance"],
                                               "number": t.get("addr:housenumber"), "street": t.get("addr:street"),
                                               "wheelchair": t.get("wheelchair")}))
            if "place" in t and t.get("name"):
                out["bnames"].append(clean({"id": oid, "kind": "place", "type": t["place"], "name": t["name"], "x": r1(x), "z": r1(z)}))
            if t.get("highway") == "motorway_junction" and t.get("name"):
                out["bnames"].append(clean({"id": oid, "kind": "junction", "name": t["name"], "x": r1(x), "z": r1(z)}))
            under = indoor(t)
            kind = point_kind(t)
            if kind and (not under or kind in ("tram_stop", "station")):
                out["points"].append(clean({"id": oid, "kind": kind, "x": r1(x), "z": r1(z), **point_props(kind, t),
                                            "underground": under or None, "lines": lines_at(oid),
                                            "level": t.get("level")}))
            add_poi(oid, t, x, z)
        elif o.is_way():
            t = dict(o.tags)
            if not t and f"w{o.id}" not in stops:
                continue
            c = coords_of(o)
            if c is None or not hits(c):
                continue
            oid = f"w{o.id}"
            closed = o.is_closed()
            is_area_way = closed and (t.get("area") == "yes" or t.get("highway") in ("platform",))
            line = LineString(c)
            if t.get("highway") and t["highway"] not in ("corridor", "elevator", "proposed", "platform", "rest_area", "services", "razed", "abandoned") \
                    and not is_area_way and (not indoor(t) or t.get("indoor") != "yes" and (re.match("motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street", t["highway"]) or t["highway"] == "service" and t.get("bus") == "yes")):  # streets and bus lanes below the usual level are streets; platforms (footways) there are not
                hand = LINES.get(oid)  # a middle line set by hand, in world metres
                out["roads"].append((road(t, oid), LineString(np.reshape(hand, (-1, 2))) if hand else line))
            if t.get("railway") in ("rail", "light_rail", "tram", "subway", "narrow_gauge", "disused", "abandoned"):
                out["rails"].append((rail(t, oid), line))
            if t.get("waterway") in ("river", "stream", "canal", "ditch", "drain"):
                w = num(t.get("width")) or {"river": 6.0, "canal": 6.0, "stream": 2.0, "ditch": 1.0, "drain": 1.0}[t["waterway"]]
                out["waterways"].append((clean({"id": oid, "class": t["waterway"], "name": t.get("name"), "width": r1(w),
                                                "widthFrom": "tag" if num(t.get("width")) else "default",
                                                "tunnel": yes(t.get("tunnel")) or None, "layer": layer_of(t) or None,
                                                "intermittent": yes(t.get("intermittent")) or None}), line))
            b = t.get("barrier")
            if LINE_KINDS.get(b) and not (b == "hedge" and t.get("area") == "yes"):
                dh = {"hedge": 1.6, "fence": 1.4, "wall": 1.8, "retaining_wall": 1.0, "bollard": 0.9, "guard_rail": 0.8, "handrail": 1.0}
                out["lines"].append((clean({"id": oid, "kind": LINE_KINDS[b], "height": num(t.get("height")) or dh.get(b, 1.5),
                                            "heightFrom": "tag" if num(t.get("height")) else "default",
                                            "width": num(t.get("width")), "type": t.get("fence_type") or t.get("wall"),
                                            "material": t.get("material"), "colour": t.get("colour")}), line))
            elif t.get("natural") == "tree_row":
                out["lines"].append((clean({"id": oid, "kind": "tree_row", "species": t.get("species") or t.get("genus"),
                                            "speciesDe": t.get("species:de") or t.get("genus:de"), "leaf": t.get("leaf_type"),
                                            "height": num(t.get("height"))}), line))
            elif t.get("man_made") == "embankment":
                out["lines"].append(({"id": oid, "kind": "embankment"}, line))
            elif t.get("advertising") == "billboard":
                out["lines"].append(({"id": oid, "kind": "billboard"}, line))
            if t.get("amenity") == "bench" and not closed:  # bench drawn as a line: middle, facing left or right is unknown
                m = line.interpolate(0.5, normalized=True)
                d = c[-1] - c[0]
                out["points"].append(clean({"id": oid, "kind": "bench", "x": r1(m.x), "z": r1(m.y), "length": r1(line.length),
                                            "axis": r1(math.degrees(math.atan2(d[0], -d[1])) % 180)}))
        elif o.is_area():
            t = dict(o.tags)
            if not t:
                continue
            try:
                g = shapely.from_wkb(wkb.create_multipolygon(o))
            except RuntimeError:
                continue
            lonlat = shapely.get_coordinates(g)
            e, n = _tr.transform(lonlat[:, 0], lonlat[:, 1])
            c = np.column_stack([np.array(e) - lc.E0, lc.N0 - np.array(n)])
            if not hits(c):
                continue
            g = shapely.make_valid(shapely.set_coordinates(g, c))
            oid = ("w" if o.from_way() else "r") + str(o.orig_id())
            under = indoor(t)
            kind = area_kind(t)
            rp = g.representative_point()
            if yes(t.get("building")) and layer_of(t) >= 0 and not under:
                out["osmBuildings"].append((clean({"id": oid, "type": t["building"], "name": t.get("name"),
                                                   "height": num(t.get("height")), "levels": num(t.get("building:levels"))}), g))
            if yes(t.get("building")) or "building:part" in t:
                if t.get("name") and "building:part" not in t:
                    out["bnames"].append(clean({"id": oid, "kind": "building", "type": t["building"], "name": t["name"],
                                                "x": r1(rp.x), "z": r1(rp.y)}))
                add_poi(oid, t, rp.x, rp.y, True)
                if kind not in ("parking", "platform"):
                    kind = None
            elif not under:
                add_poi(oid, t, rp.x, rp.y)
            if t.get("place") and t.get("name"):
                out["bnames"].append(clean({"id": oid, "kind": "place", "type": t["place"], "name": t["name"], "x": r1(rp.x), "z": r1(rp.y)}))
            if kind in ("square", "road_area") and "area:highway" not in t and o.from_way() and t.get("area") != "yes" \
                    and t.get("place") != "square" and t.get("leisure") != "schoolyard":
                kind = None  # a closed loop road, not a surface
            if t.get("parking") in ("underground", "multi-storey", "rooftop"):
                kind = None
            if t.get("amenity") == "shelter":
                out["points"].append(clean({"id": oid, "kind": "shelter", "x": r1(rp.x), "z": r1(rp.y), "type": t.get("shelter_type"),
                                            "area": r1(g.area)}))
            if t.get("amenity") in ("bicycle_parking", "fountain"):
                k = t["amenity"]
                out["points"].append(clean({"id": oid, "kind": k, "x": r1(rp.x), "z": r1(rp.y), **point_props(k, t)}))
            if kind and not under:
                s = t.get("surface")
                out["areas"].append((clean({
                    "id": oid, "kind": kind, "class": t.get("area:highway") or t.get("highway"),
                    "name": t.get("name"), "surface": SURFACE.get(s), "colour": t.get("colour"), "sport": t.get("sport"),
                    "leaf": t.get("leaf_type"), "water": t.get("water"), "type": t.get("garden:type") or t.get("parking"),
                    "access": t.get("access"), "layer": layer_of(t) or None, "height": num(t.get("height")),
                    "lines": lines_at(oid) if kind == "platform" else None,
                }), g))
    return out


def add_lines_to_stops(out):
    """Bus lines hang on platform areas or stop nodes; copy them to the nearest stop point with none."""
    plat = [(p["x"], p["z"], p["lines"]) for p in out["points"] if p.get("lines")]
    plat += [(g.centroid.x, g.centroid.y, a["lines"]) for a, g in out["areas"] if a.get("lines")]
    for p in out["points"]:
        if p["kind"] in ("bus_stop", "tram_stop") and not p.get("lines") and plat:
            want = "bus" if p["kind"] == "bus_stop" else "tram"
            near = [(math.hypot(x - p["x"], z - p["z"]), l) for x, z, l in plat if any((want == "bus") == (i["mode"] == "bus") for i in l)]
            if near and min(near, key=lambda n: n[0])[0] < 25:
                p["lines"] = min(near, key=lambda n: n[0])[1]
                p["linesFrom"] = "nearest platform"


def missing_buildings(osm, ek, nk):
    """Buildings mapped in OpenStreetMap that the state building file does not have (newer than
    its survey), with a height measured from the 2023 height model where something stands."""
    state = [g for _, _, _, g in lc.buildings(ek, nk)]
    tree = STRtree(state)
    x0, z0 = lc.state_origin(ek, nk)
    beside = {}

    def next_door(g):
        """Share of g that a neighbouring state file covers: a house on the border is in one file only."""
        a, b, c, d = g.bounds
        most = 0.0
        for de, dn, near in ((-1, 0, a < x0 + 60), (1, 0, c > x0 + 940), (0, 1, b < z0 + 60), (0, -1, d > z0 + 940)):
            if near and (de, dn) not in beside:
                try:
                    beside[de, dn] = [q for *_, q in lc.buildings(ek + de, nk + dn)]
                except (FileNotFoundError, SystemExit):
                    beside[de, dn] = []
            if near:
                most = max(most, sum(q.intersection(g).area for q in beside[de, dn] if q.intersects(g)) / g.area)
        return most

    ndom = np.nan_to_num(lc.mosaic("ndom50", ek, nk, 0.5, 0))
    out = []
    for p, g in osm:
        q = g.representative_point()
        if g.area < 8 or not (x0 <= q.x < x0 + 1000 and z0 <= q.y < z0 + 1000):
            continue
        if sum(state[i].intersection(g).area for i in tree.query(g)) > 0.35 * g.area or next_door(g) > 0.35:
            continue
        mask = rasterize([g.buffer(-0.5) if g.area > 30 else g], (2000, 2000), transform=rasterio.Affine(0.5, 0, x0, 0, 0.5, z0)) > 0
        h = float(np.percentile(ndom[mask], 80)) if mask.any() else 0.0
        big = max(shapely.get_parts(g), key=lambda k: k.area)
        rings = [flat(r.coords[:-1]) for r in [big.exterior, *big.interiors]]
        out.append(clean({**p, "x": r1(q.x), "z": r1(q.y), "area": r1(g.area), "measuredHeight": r1(h), "rings": rings}))
    return out


def clear_of_road(data):
    """Mapped posts are off by 1-2 m now and then and road widths are partly guessed. Where a solid
    object would stand on the car lanes, add `place`: the nearest spot beside them. x/z stay as mapped."""
    solid = {"lamp", "bin", "bench", "post_box", "tree", "info_board", "advertising_column", "billboard", "shelter",
             "street_cabinet", "vending_machine", "recycling", "fire_hydrant", "artwork", "memorial", "bus_stop"}
    lanes = lc.carriageways(data["roads"])
    shapely.prepare(lanes)
    n = 0
    for p in data["points"]:
        if p["kind"] in solid and lanes.contains(shapely.Point(p["x"], p["z"])):
            x, z = lc.push_out(p["x"], p["z"], lanes)
            if math.hypot(x - p["x"], z - p["z"]) < 5 and not lanes.contains(shapely.Point(x, z)):
                p["place"] = [r1(x), r1(z)]
                n += 1
    print(f"{n} mapped objects stood on car lanes: 'place' added")


# ------------------------------------------------------------------ writing
def pieces(g, cell, want):
    if not g.is_valid:
        g = shapely.make_valid(g)
    c = shapely.intersection(g, cell)
    parts = [p for p in shapely.get_parts(shapely.get_parts(c)) if p.geom_type == want]
    if want == "LineString" and len(parts) > 1:
        m = shapely.line_merge(shapely.union_all(parts)) if not g.is_simple else shapely.line_merge(shapely.multilinestrings(parts), directed=True)
        parts = [p for p in shapely.get_parts(m) if p.geom_type == want]
    return [p for p in parts if (p.length >= 0.3 if want == "LineString" else p.area >= 0.5)]


def write_tile(tid, x0, z0, data, outdir):
    cell = box(x0, z0, x0 + lc.TILE, z0 + lc.TILE)
    doc = {"version": VERSION, "tile": tid, "x0": x0, "z0": z0, "credit": CREDIT}
    for key in ("roads", "rails", "waterways", "lines"):
        rows = []
        for p, g in data[key]:
            ps = pieces(g, cell, "LineString")
            for i, q in enumerate(ps):
                line = flat(q.coords)
                if len(line) >= 4:
                    rows.append({**p, **({"piece": i} if len(ps) > 1 else {}), **({} if cell.covers(g) else {"cut": True}), "line": line})
        doc[key] = rows
    rows = []
    for p, g in data["areas"]:
        ps = pieces(g, cell, "Polygon")
        for i, q in enumerate(ps):
            rings = [flat(r.coords[:-1]) for r in [q.exterior, *q.interiors]]
            rings = [r for r in rings if len(r) >= 6]
            if rings:
                rows.append({**p, **({"piece": i} if len(ps) > 1 else {}), **({} if cell.covers(g) else {"cut": True}),
                             "area": r1(q.area), "rings": rings})
    doc["areas"] = rows
    doc["missingBuildings"] = [b for b in data["missing"] if lc.tile_of(b["x"], b["z"]) == tid]
    for key in ("points", "pois", "entrances"):
        doc[key] = [p for p in data[key] if lc.tile_of(p["x"], p["z"]) == tid]
    names = [p for p in data["bnames"] if lc.tile_of(p["x"], p["z"]) == tid]
    streets = defaultdict(list)
    for r in doc["roads"]:
        if r.get("name"):
            streets[r["name"]].append(r)
    for n, rs in sorted(streets.items()):
        longest = max(rs, key=lambda r: LineString(np.reshape(r["line"], (-1, 2))).length)
        ls = LineString(np.reshape(longest["line"], (-1, 2)))
        m = ls.interpolate(0.5, normalized=True)
        names.append({"id": "street:" + n, "kind": "street", "name": n, "x": r1(m.x), "z": r1(m.y),
                      "length": r1(sum(LineString(np.reshape(r["line"], (-1, 2))).length for r in rs)),
                      "ways": sorted({r["id"] for r in rs})})
    for a in doc["areas"]:
        if a.get("name") and a["kind"] not in ("platform", "road_area"):
            q = shapely.Polygon(np.reshape(a["rings"][0], (-1, 2))).representative_point()
            names.append({"id": a["id"], "kind": "area", "type": a["kind"], "name": a["name"], "x": r1(q.x), "z": r1(q.y)})
    doc["names"] = names
    d = outdir / tid
    d.mkdir(parents=True, exist_ok=True)
    (d / "osm.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    return doc


def near(data, win):
    """The part of read()'s result that touches the window."""
    x0, z0, x1, z1 = win.bounds
    return {k: [r for r in rows if (r[1].intersects(win) if isinstance(r, tuple) else x0 <= r["x"] <= x1 and z0 <= r["z"] <= z1)] for k, rows in data.items() if isinstance(rows, list)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", default="351_5669", help="state tiles E_N,E_N (km)")
    ap.add_argument("--pbf", default=lc.OSM_CUT)
    ap.add_argument("--out", type=lc.Path, default=lc.LAYERS)
    ap.add_argument("--pickle", type=lc.Path, help="what read() gave for a larger area (full_area/osm_all.py), instead of --pbf")
    a = ap.parse_args()
    t0 = time.time()
    keys = lc.parse_keys(a.tiles)
    corners = [lc.state_origin(*k) for k in keys]
    win = box(min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners) + 1000, max(c[1] for c in corners) + 1000)
    if a.pickle:
        import pickle
        data = near(pickle.loads(a.pickle.read_bytes()), win.buffer(300, join_style="mitre"))
    else:
        data = read(a.pbf, win)
    add_lines_to_stops(data)
    clear_of_road(data)
    print(f"read in {time.time() - t0:.1f}s")
    for k in keys:
        data["missing"] = missing_buildings(data["osmBuildings"], *k)
        for tid, x0, z0 in lc.game_tiles(*k):
            doc = write_tile(tid, x0, z0, data, a.out)
            print(tid, {s: len(doc[s]) for s in ("roads", "rails", "waterways", "lines", "areas", "points", "pois", "entrances", "names", "missingBuildings")},
                  dict(Counter(p["kind"] for p in doc["points"]).most_common(8)))
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
