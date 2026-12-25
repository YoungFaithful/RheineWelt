# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""What stands in the way: for the faults of drive_check.py, every solid triangle in the car's box, by place, height over the roadway,
side offset and kind (upright / flat).

  uv run tools/bake/full_area/what_hits.py --world DIR --drive drive.json [--ways w1,w2] [--service]
"""
import argparse, json
from pathlib import Path

import numpy as np

import common as c
import decks
import drive_check as dc
import osm_all

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--drive", type=Path, required=True)
ap.add_argument("--ways", type=lambda t: set(t.split(",")))
ap.add_argument("--service", action="store_true")
a = ap.parse_args()
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living") + (("service",) if a.service else ())
D = json.loads(a.drive.read_text())
want = {k: {f["way"] for f in D[k] if not f["ok"] and f["class"].startswith(CAR) and (not a.ways or f["way"] in a.ways)} for k in ("over", "under", "through")}
w = dc.Solid(a.world)
data = osm_all.load()
ways = [(r, l) for r, l in data["roads"] + data["rails"] if decks.family(r) and l.length > 0.5]
rep = c.FULL / "bridges/report.json"
if rep.exists():
    ways = decks.split(ways, json.loads(rep.read_text()).get("overTunnels", []))
w.tiles &= set(json.loads((a.world / "manifest.json").read_text())["roads"]["tiles"])
f = a.world / "bridges/crossings.json"
tubes = {t["way"]: t for t in json.loads(f.read_text()).get("tubes", [])} if f.exists() else {}
fence = dc.fences(a.world)
real, got = dc.box_hits, []


def spy(tri, p, q, *more):
    h = real(tri, p, q, *more)
    if h.any():
        got.append((p, q, tri[h]))
    return h


def tell(kind, row):
    print(f"{kind} {row['way']} {row['class']} {row['name'] or ''} {row['metres']:.0f} m, steps {row.get('steps')} worst {row.get('worst')} steepest {row.get('steepest')}")
    for p, q, T in got[:14]:
        d = (q - p)[[0, 2]] / max(np.hypot(*(q - p)[[0, 2]]), 1e-6)
        n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        up = np.abs(n[:, 1]) / np.linalg.norm(n, axis=1).clip(1e-9)
        o = (T[..., [0, 2]] - p[[0, 2]]) @ np.array([-d[1], d[0]])
        y = T[..., 1] - (p[1] + q[1]) / 2
        print(f"    at {p.round(1).tolist()}: {len(T)} triangles, {int((up < 0.3).sum())} upright; height {y.min():.2f} to {y.max():.2f}, side {o.min():.1f} to {o.max():.1f}; the lowest top {y.max(1).min():.2f}")
    got.clear()


dc.box_hits = spy
chains = [d for d in decks.chains(ways) if d["ids"][0] in want["over"]]
for d in chains:
    for row in dc.over(w, [d], fence):
        tell("over", row) if not row["ok"] else got.clear()
for d in decks.chains([v for v in ways if not v[0].get("tunnel") or v[0]["id"] in tubes], "tunnel"):
    if d["ids"][0] in want["through"]:
        for row in dc.over(w, [d], fence, tubes):
            tell("through", row) if not row["ok"] else got.clear()
bridges = [v for v in ways if v[0].get("bridge")]
for v in ways:
    if v[0]["id"] in want["under"]:
        got.clear()
        for row in dc.under(w, [v], bridges, fence, tubes):
            tell("under", row) if not row["ok"] else got.clear()
