"""The whole area's OpenStreetMap data once, read with the rules of osm_layer.py and kept as a pickle. Not a script."""
import pickle
import time

from shapely.geometry import box

import common as c

CACHE = c.FULL / "osm_all.pkl"
PBF = c.FULL / "osm/area.osm.pbf"  # osm_cut.py --bbox 348500,5661000,359000,5677000 (city: 336500,5663500,358500,5693500)


def thin_rivers(data):
    """A river mapped as a surface has a middle line with one width for its whole length (Rhine: 303 m). Drawn that wide it
    floods the banks where the river is narrower, so the surface alone counts and the line stays thin."""
    from shapely import STRtree
    wet = [g for p, g in data["areas"] if p["kind"] == "water" and g.area > 5000]
    tree, n = STRtree(wet), 0
    for p, g in data["waterways"]:
        if p["width"] > 20 and sum(wet[k].intersection(g).length for k in tree.query(g, "intersects")) > 0.6 * min(g.length, g.intersection(box(*c.tiles_doc()["window"])).length):
            p["width"], n = 10, n + 1
    print(n, "river lines thinned")


# ways left out: {id: why}
SKIP = {
    "w377556871": "Rheinufertunnel at Mannesmannufer: links two levels of the tunnel 7.4 m apart within 28 m",
    "w1505435127": "the other half of the same link",
}


# streets below a railway that the map does not call tunnels, though the ground model is closed over them
UNDER = {
    "w335148383": "Erkrather Strasse below seven tracks",
    "w85383478": "its western end, still inside the bank",
}
VERSION = 2  # one more whenever SKIP or UNDER change: a stored map is then corrected again


def correct(data):
    """Changes to the map, once, before it is stored: osm_layer.py --pickle reads the stored one."""
    data["roads"] = [v for v in data["roads"] if v[0]["id"] not in SKIP]
    for r, _ in data["roads"]:
        if r["id"] in UNDER:
            r["tunnel"], r["layer"] = True, -1
    end = lambda l: {tuple(round(v, 2) for v in l.coords[i][:2]) for i in (0, -1)}
    tunnels = {p for r, l in data["roads"] if r.get("tunnel") and not r.get("passage") and r["class"] not in ("path", "steps") for p in end(l)}
    for r, l in data["roads"]:
        if r.get("passage") and end(l) <= tunnels:  # the piece of a tunnel that happens to lie under a house
            r["passage"] = None
        if not r.get("tunnel") and not r.get("bridge") and (r.get("layer") or 0) < 0 and l.length < 14 and len(end(l)) == 2 and end(l) <= tunnels:
            r["tunnel"] = True  # a light gap between two decks: the ground of the game cannot open for four metres


def load():
    if CACHE.exists() and CACHE.stat().st_mtime > PBF.stat().st_mtime:
        data = pickle.loads(CACHE.read_bytes())
        if "window" in c.tiles_doc() and int(data.get("corrected") or 0) < VERSION:
            correct(data)
            data["corrected"] = VERSION
            part = CACHE.with_suffix(".part")
            part.write_bytes(pickle.dumps(data))
            part.replace(CACHE)
        return data
    import osm_layer
    t = time.time()
    data = dict(osm_layer.read(PBF, box(*c.tiles_doc().get("window", (-2600, -6600, 4600, 3600)))))  # with a margin around the state tiles
    if "window" in c.tiles_doc():
        thin_rivers(data)
        correct(data)
        data["corrected"] = VERSION
    CACHE.write_bytes(pickle.dumps(data))
    print(f"map read in {time.time() - t:.0f}s", {k: len(v) for k, v in data.items() if k != "corrected"})
    return data
