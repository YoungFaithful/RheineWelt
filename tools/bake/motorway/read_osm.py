# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2"]
# ///
"""Motorway corridors, step 1: what OpenStreetMap knows along the motorways around Düsseldorf.

    uv run tools/bake/motorway/read_osm.py <motorways.json> <out.pkl> <extract.osm.pbf> [...]

`motorways.json` = all motorway and motorway_link ways of the region (Overpass, `out geom`): it says where
the strip is. The extracts give everything within 700 m of it, in world metres (docs/contracts/world.md):
`ways` (id, tags, points, node ids: roads, railways, water, barriers), `areas` (id, tags, polygon) and
`nodes` (id, tags, x, z: junctions, kilometre stones, signs, places).
"""
import json
import pickle
import sys

import numpy as np
import osmium
import shapely
from pyproj import Transformer

REACH = 700
to_world = Transformer.from_crs(4326, 25832, always_xy=True)
WAYS = ("highway", "railway", "waterway", "barrier")
AREAS = ("landuse", "natural", "leisure", "water", "place", "amenity", "waterway")
NODES = {"highway": ("motorway_junction", "milestone", "traffic_sign", "emergency_access_point"), "tourism": ("information", "attraction"), "traffic_sign": None, "place": None, "railway": ("milestone",), "barrier": ("toll_booth",)}
AREA_LANDUSE = {"farmland", "farmyard", "meadow", "grass", "forest", "orchard", "residential", "industrial", "commercial", "retail", "allotments", "quarry", "landfill", "construction", "basin", "cemetery",
                "recreation_ground", "village_green", "greenfield", "brownfield", "plant_nursery", "vineyard", "greenhouse_horticulture", "railway", "reservoir", "garages", "military", "flowerbed", "religious"}


def world(lon, lat):
    e, n = to_world.transform(lon, lat)
    return np.stack([np.asarray(e) - 351000, 5669000 - np.asarray(n)], -1)


def main():
    src, out, *pbfs = sys.argv[1:]
    lines = [shapely.LineString([(p["lon"], p["lat"]) for p in e["geometry"]]) for e in json.load(open(src))["elements"] if e["type"] == "way"]
    # degrees are not metres: a circle of REACH metres is 1.6 times as wide as high here
    squash = lambda g: shapely.transform(g, lambda c: c * [1, 1.59])
    strip = shapely.union_all([squash(g).simplify(0.001).buffer(REACH / 70000) for g in lines])
    shapely.prepare(strip)
    near = lambda g: strip.intersects(squash(g))
    wkb = osmium.geom.WKBFactory()
    ways, areas, nodes = {}, {}, {}
    if not pbfs:  # only fill up what is there
        old = pickle.load(open(out, "rb"))
        ways, areas, nodes = ({v[0]: v for v in old[k]} for k in ("ways", "areas", "nodes"))
    for pbf in pbfs:
        fp = osmium.FileProcessor(pbf).with_locations().with_areas(osmium.filter.KeyFilter(*AREAS)).with_filter(osmium.filter.KeyFilter(*WAYS, *AREAS, *NODES, "man_made"))
        for o in fp:
            t = o.tags
            try:
                if o.is_node():
                    if any(k in t and (v is None or t[k] in v) for k, v in NODES.items()) and near(shapely.Point(o.lon, o.lat)):
                        nodes[o.id] = (o.id, dict(t), *(float(v) for v in world(o.lon, o.lat)))
                elif o.is_way():
                    if not any(k in t for k in WAYS) and t.get("man_made") != "embankment":
                        continue
                    p = [(q.lon, q.lat) for q in o.nodes if q.location.valid()]
                    if len(p) > 1 and near(shapely.LineString(p)):
                        p = np.array(p)
                        if o.id not in ways or len(ways[o.id][2]) < len(p):
                            ways[o.id] = (o.id, dict(t), world(p[:, 0], p[:, 1]), [q.ref for q in o.nodes if q.location.valid()])
                elif o.is_area():
                    if "landuse" in t and t["landuse"] not in AREA_LANDUSE and "natural" not in t:
                        continue
                    if not any(k in t for k in ("landuse", "natural", "leisure", "water")) and t.get("amenity") != "parking" and t.get("waterway") != "riverbank":
                        continue
                    g = shapely.from_wkb(wkb.create_multipolygon(o))
                    if near(g):
                        areas[o.id] = (o.id, dict(t), shapely.transform(g, lambda c: world(c[:, 0], c[:, 1])))
            except (osmium.InvalidLocationError, RuntimeError):
                pass  # cut off at the border of the extract: the other extract has it whole
        print(pbf, len(ways), "ways", len(areas), "areas", len(nodes), "nodes", flush=True)
    n = 0  # motorways that cross the border of an extract are in none of them
    for e in json.load(open(src))["elements"]:
        if e["type"] == "way" and (e["id"] not in ways or len(ways[e["id"]][3]) < len(e["nodes"])):
            p = np.array([(q["lon"], q["lat"]) for q in e["geometry"]])
            ways[e["id"]] = (e["id"], e["tags"], world(p[:, 0], p[:, 1]), e["nodes"])
            n += 1
    print(n, "motorway pieces from the list itself")
    pickle.dump({"ways": list(ways.values()), "areas": list(areas.values()), "nodes": list(nodes.values())}, open(out, "wb"), 5)


main()
