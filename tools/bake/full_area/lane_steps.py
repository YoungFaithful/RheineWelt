# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Steps over --most metres per half metre (net of the grade) along named roads, by the surface a wheel finds: the middle and 1.2 m and 2.4 m beside it.

  uv run tools/bake/full_area/lane_steps.py --world DIR --box X0 Z0 X1 Z1 [--name Königsallee] [--ways w1,w2] [--show]
"""
import argparse, json, sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import drive_check as dc

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--box", type=float, nargs=4, required=True)
ap.add_argument("--name")
ap.add_argument("--ways", default="")
ap.add_argument("--most", type=float, default=0.05)
ap.add_argument("--show", action="store_true")
a = ap.parse_args()
x0, z0, x1, z1 = a.box
w = dc.Solid(a.world)
want = set(filter(None, a.ways.split(",")))
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living")
km = 0
for i in range(int(x0 // 500), int(x1 // 500) + 1):
    for j in range(int(z0 // 500), int(z1 // 500) + 1):
        f = a.world / "tiles" / f"{i}_{j}" / "data.json"
        for r in json.loads(f.read_text())["roads"] if f.exists() else ():
            if not r["class"].startswith(CAR) or r.get("tunnel") or not (r["id"] in want or (a.name and a.name in (r.get("name") or "")) or not (want or a.name)):
                continue
            l = LineString(np.reshape(r["line"], (-1, 2)))
            if l.length < 1 or not l.intersects(shapely.box(*a.box)):
                continue
            km += l.length / 1000
            s = np.arange(0, l.length + 0.01, 0.5)
            p = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
            d = np.gradient(p, axis=0)
            n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None]
            tri = w.near(l, 4)
            print(i, j, r["id"], r["class"], r.get("name"), "from", p[0].round().tolist(), "to", p[-1].round().tolist(), "width", r.get("width"), "bridge" if r.get("bridge") else "")
            for side in (0, -1.2, 1.2, -2.4, 2.4):
                if abs(side) > (r.get("width") or 6) / 2 - 0.3:
                    continue
                q = p + n * side
                g, top = w.ground(q), dc.surfaces(tri, q)
                u = np.zeros(len(s))
                h = max([g[0], *top[0]]) if r.get("bridge") else max([g[0], *[v for v in top[0] if v < g[0] + 0.4]])
                for k in range(len(s)):
                    h = u[k] = max([g[k], *[v for v in top[k] if v < h + 0.4]])
                dy = np.diff(u)
                bad = [k for k in range(len(dy)) if abs(dy[k] - np.median(dy[max(0, k - 3):k + 4])) > a.most]
                if bad:
                    print("   side", side, [(p_.round(1).tolist(), round(float(dy[k]), 2)) for k in bad for p_ in [q[k]]][:20])
                if a.show:
                    print("   ", side, " ".join(f"{b:.0f}:{c:.2f}" for b, c in zip(s[::2], u[::2])))
print(round(km, 2), "km")
