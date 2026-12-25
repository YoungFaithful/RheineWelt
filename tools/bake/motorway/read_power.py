# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2"]
# ///
"""Power lines with their towers and wind turbines within 3 km of the motorways: the same form as strip.pkl.

    uv run tools/bake/motorway/read_power.py <motorways.json> <out.pkl> <extract.osm.pbf> [...]
"""
import json
import pickle
import sys

import numpy as np
import osmium
import shapely
from pyproj import Transformer

T = Transformer.from_crs(4326, 25832, always_xy=True)
world = lambda lon, lat: (lambda e, n: np.stack([np.asarray(e) - 351000, 5669000 - np.asarray(n)], -1))(*T.transform(lon, lat))
src, out, *pbfs = sys.argv[1:]
strip = shapely.union_all([shapely.LineString(world(*zip(*[(p["lon"], p["lat"]) for p in e["geometry"]]))).simplify(20).buffer(3000, 4) for e in json.load(open(src))["elements"] if e["type"] == "way"])
shapely.prepare(strip)
ways, nodes = {}, {}
for pbf in pbfs:
    for o in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.KeyFilter("power")):
        t = dict(o.tags)
        if o.is_node() and (t["power"] in ("tower", "portal") or (t["power"] == "generator" and t.get("generator:source") == "wind")):
            p = world(o.lon, o.lat)
            if strip.contains(shapely.Point(p)):
                nodes[o.id] = (o.id, t, float(p[0]), float(p[1]))
        elif o.is_way() and t["power"] == "line":
            q = [n for n in o.nodes if n.location.valid()]
            if len(q) > 1:
                p = world([n.lon for n in q], [n.lat for n in q])
                if strip.intersects(shapely.LineString(p)):
                    ways[o.id] = (o.id, t, p, [n.ref for n in q])
pickle.dump({"ways": list(ways.values()), "areas": [], "nodes": list(nodes.values())}, open(out, "wb"), 5)
print(len(ways), "power lines", len(nodes), "towers and turbines, of them", sum(n[1]["power"] == "generator" for n in nodes.values()), "turbines")
