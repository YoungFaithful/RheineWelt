# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "rasterio", "scipy", "shapely>=2", "mapbox-earcut", "pyproj", "pillow"]
# ///
"""What a fast car meets: every street of a baked world driven along its middle and 1.2 m left and right of it.

  uv run tools/bake/full_area/ride_check.py --world DIR [--json OUT]

Heights as a wheel finds them (ground, streets, decks); reports steps, humps and dips that would throw a car, and solid things
in the way of a box 2 m wide and 0.4 to 1.6 m high. Trees and barriers come from their files, not the street kit's posts.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).parent.parent))
import drive_check as dc

FAST = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living")
STEP, KICK = 0.12, 0.10  # metres between two points 0.5 m apart; metres off the line over 2 m




def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    w = dc.Solid(a.world)
    m = json.loads((a.world / "manifest.json").read_text())
    tree, names = dc.fences(a.world)
    f = a.world / "bridges/crossings.json"
    tubes = {t["way"]: t for t in json.loads(f.read_text()).get("tubes", [])} if f.exists() else {}
    found, km = [], 0.0
    for t in m["roads"]["tiles"]:
        for r in json.loads((a.world / "tiles" / t / "data.json").read_text())["roads"]:
            if r["class"].split("_")[0] not in FAST or len(r["line"]) < 4:
                continue
            l = LineString(np.reshape(r["line"], (-1, 2)))
            if l.length < 3:
                continue
            km += l.length / 1000
            s = np.arange(0, l.length, 0.5)
            p = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
            d = shapely.get_coordinates(shapely.line_interpolate_point(l, np.minimum(s + 0.5, l.length))) - shapely.get_coordinates(shapely.line_interpolate_point(l, np.maximum(s - 0.5, 0)))
            n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None].clip(1e-6)
            tri = w.near(l, 3)
            bridge = bool(r.get("bridge"))
            faults = []
            for side in (0, -1.2, 1.2):
                q = p + n * side
                g = w.ground(q)
                if np.isnan(g).any():
                    continue
                top = dc.surfaces(tri, q)
                i0, tries = dc.begin(w, r, tubes, q, g, top)
                y = None
                for h0 in tries:  # the calmer ride is the road's own
                    u = np.zeros(len(q))
                    u[i0] = h0
                    for way in (range(i0 + 1, len(q)), range(i0 - 1, -1, -1)):
                        h = h0
                        for i in way:
                            h = u[i] = max([g[i], *[v for v in top[i] if v < h + 0.4]])
                    if y is None or (np.abs(np.diff(u)) > STEP).sum() < (np.abs(np.diff(y)) > STEP).sum():
                        y = u
                for i in np.flatnonzero(np.abs(np.diff(y)) > STEP):
                    faults.append(("step", round(float(y[i + 1] - y[i]), 2), np.round(q[i], 1).tolist()))
                if len(y) > 8:
                    c = y[2:-2] - (y[:-4] + y[4:]) / 2
                    for i in np.flatnonzero(np.abs(c) > KICK):
                        faults.append(("kick", round(float(c[i]), 2), np.round(q[i + 2], 1).tolist()))
                if side == 0:
                    for i in range(0, len(y) - 6, 6):
                        hit = dc.box_hits(tri, np.array([q[i][0], y[i], q[i][1]]), np.array([q[i + 6][0], y[i + 6], q[i + 6][1]]), 1.0, 0.4, 1.6)
                        if hit.any():
                            faults.append(("wall", 0, np.round(q[i], 1).tolist()))
                    if not bridge:
                        for k in tree.query(l, "crosses"):
                            faults.append(("fence " + names[k], 0, np.round(shapely.get_coordinates(tree.geometries[k].intersection(l))[0], 1).tolist()))
            for kind in sorted({f[0] for f in faults}):
                v = [f for f in faults if f[0] == kind]
                b = max(v, key=lambda f: abs(f[1]))
                found.append({"kind": kind, "way": r["id"], "class": r["class"], "name": r.get("name") or r.get("ref"), "tile": t, "bridge": bridge, "count": len(v), "worst": b[1], "at": b[2], "all": [f[2] for f in v if kind == "wall" or abs(f[1]) >= abs(b[1]) / 4]})
    print(f"{km:.1f} km of streets")
    for kind in sorted({f["kind"].split(" ")[0] for f in found}):
        v = sorted([f for f in found if f["kind"].startswith(kind)], key=lambda f: -abs(f["worst"]))
        print(f"{kind}: {len(v)} streets" + ("" if kind.startswith(("fence", "wall")) else f"; over 0.2 m: {sum(abs(f['worst']) > 0.2 for f in v)}"))
        for f in v[:25]:
            print("  ", f["worst"], f["at"], f["class"], f["name"], f["way"], "bridge" if f["bridge"] else "", f"{f['count']}x", f["kind"] if kind == "fence" else "")
    if a.json:
        a.json.write_text(json.dumps(found, ensure_ascii=False))


main()
