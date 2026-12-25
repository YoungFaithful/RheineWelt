# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy"]
# ///
"""Cut the regional OpenStreetMap file down to the four districts (run once).

    uv run tools/bake/osm_cut.py --pbf $GAME_DATA/osm/duesseldorf-regbez-latest.osm.pbf \
        --out $GAME_DATA/osm/duesseldorf-sued.osm.pbf

Keeps every node in the box, every way that touches it (complete), every relation
that has a member in it, and the complete ways of multipolygons. Data
(c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import time

import osmium
from pyproj import Transformer

BBOX = (349000, 5666000, 355000, 5674000)  # E, N, E, N in EPSG:25832


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pbf", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--bbox", type=lambda t: tuple(float(v) for v in t.split(",")), default=BBOX, help="E,N,E,N in EPSG:25832")
    a = ap.parse_args()
    t0 = time.time()
    w, s, e, n = Transformer.from_crs(25832, 4326, always_xy=True).transform_bounds(*a.bbox)
    w, s, e, n = w - 0.001, s - 0.001, e + 0.001, n + 0.001

    inside, ways, rels, need_ways = set(), set(), set(), set()
    N, W, R = osmium.osm.NODE, osmium.osm.WAY, osmium.osm.RELATION
    for o in osmium.FileProcessor(a.pbf, N):
        if o.location.valid() and w <= o.lon <= e and s <= o.lat <= n:
            inside.add(o.id)
    for o in osmium.FileProcessor(a.pbf, W):
        if any(r.ref in inside for r in o.nodes):
            ways.add(o.id)
    for o in osmium.FileProcessor(a.pbf, R):
        if any((m.type == "w" and m.ref in ways) or (m.type == "n" and m.ref in inside) for m in o.members):
            rels.add(o.id)
            if o.tags.get("type") == "multipolygon":
                need_ways.update(m.ref for m in o.members if m.type == "w")
    ways |= need_ways
    nodes = set(inside)
    for o in osmium.FileProcessor(a.pbf, W):
        if o.id in ways:
            nodes.update(r.ref for r in o.nodes)
    with osmium.SimpleWriter(a.out, overwrite=True) as out:
        for o in osmium.FileProcessor(a.pbf):
            keep = nodes if o.is_node() else ways if o.is_way() else rels if o.is_relation() else ()
            if o.id in keep:
                out.add(o)
    print(f"{len(nodes)} nodes, {len(ways)} ways, {len(rels)} relations in {time.time() - t0:.0f}s -> {a.out}")


if __name__ == "__main__":
    main()
