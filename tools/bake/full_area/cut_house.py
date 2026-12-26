# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy", "shapely>=2", "lxml", "mapbox-earcut", "rasterio", "pillow", "pyproj"]
# ///
"""Cuts a house off where it stands up through a bridge deck that runs over it: drawn (a passage box in edit.json) and solid.

  uv run tools/bake/full_area/cut_house.py --world DIR --raw DIR [--dry]

Works on a finished copy. Only triangles lying in a face of the named building of the state's model are touched, so deck and rails stay.
"""
import argparse, json, sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.append(str(Path(__file__).resolve().parents[2]))
import bake
import own_folder

# building, square, tile, box: centre, along, half lengths [along, across], from this height up
CUTS = [("DENW20AL0000rPgf", "343_5676", "-15_-16", (-7041.5, -7614.0), (-0.622, -0.783), (26.0, 9.0), 45.2)]  # theatre below the Rheinkniebruecke
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--raw", type=Path, required=True)
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()


def split(poly, n, d):
    """The parts of a flat polygon with n·p >= d and below."""
    s = poly @ n - d
    out = [], []
    for i in range(len(poly)):
        j = (i + 1) % len(poly)
        out[0 if s[i] >= 0 else 1].append(poly[i])
        if (s[i] >= 0) != (s[j] >= 0):
            q = poly[i] + (poly[j] - poly[i]) * s[i] / (s[i] - s[j])
            out[0].append(q)
            out[1].append(q)
    return [np.array(v) if len(v) > 2 else None for v in out]


if not a.dry:
    own_folder.no_links(a.world, [a.world / "manifest.json"] + [a.world / f for k in CUTS for f in (f"tiles/{k[2]}/buildings_col.bin", f"bridges/{k[2]}/edit.json")])
for bid, km, tile, c, u, half, y0 in CUTS:
    planes = []
    for b, _fn, roofs, walls, _r in bake.read_buildings(next(a.raw.glob(f"LoD2_32_{km}_*.gml"))):
        if b == bid:
            for rings, *_ in roofs + walls:
                p = np.asarray(rings[0], float)
                n = sum(np.cross(p[i] - p[0], p[i + 1] - p[0]) for i in range(1, len(p) - 1))
                if np.linalg.norm(n) > 1e-3:
                    n = n / np.linalg.norm(n)
                    planes.append((n, float((p @ n).mean())))
    assert planes, bid
    u = np.array(u) / np.hypot(*u)
    v = np.array([-u[1], u[0]])
    c = np.array(c)
    sides = [(np.array([s * w[0], 0, s * w[1]]), float(s * (w @ c)) - h) for w, h in ((u, half[0]), (v, half[1])) for s in (1, -1)] + [(np.array([0.0, 1, 0]), y0)]
    f = a.world / "tiles" / tile / "buildings_col.bin"
    nv, nt = (int(k) for k in np.fromfile(f, "<u4", 2))
    P = np.fromfile(f, "<f4", nv * 3, offset=8).reshape(-1, 3)
    I = np.fromfile(f, "<u4", nt * 3, offset=8 + 12 * nv).reshape(-1, 3)
    T = P[I].astype(float)
    touch = np.ones(nt, bool)
    for n, d in sides:
        touch &= (T @ n).max(1) > d
    keep, new, gone = np.ones(nt, bool), [], 0.0
    for i in np.flatnonzero(touch):
        n = np.cross(T[i, 1] - T[i, 0], T[i, 2] - T[i, 0])
        ln = np.linalg.norm(n)
        if ln < 1e-6 or not any(abs(abs(n @ q) / ln - 1) < 2e-3 and np.abs(T[i] @ q - e).max() < 0.06 for q, e in planes):
            continue
        rest, parts = T[i], []
        for q, e in sides:
            rest, off = split(rest, q, e)
            if off is not None:
                parts.append(off)
            if rest is None:
                break
        if rest is None:
            continue
        keep[i] = False
        gone += sum(np.linalg.norm(np.cross(rest[k] - rest[0], rest[k + 1] - rest[0])) / 2 for k in range(1, len(rest) - 1))
        new += [np.array([p[0], p[k], p[k + 1]]) for p in parts for k in range(1, len(p) - 1)]
    print(bid, len(planes), "faces;", int((~keep).sum()), "solid triangles cut,", len(new), "pieces left,", round(gone), "m2 taken away")
    if a.dry:
        continue
    if new:
        P = np.vstack([P, np.array(new, "f4").reshape(-1, 3)])
    I = np.vstack([I[keep], np.arange(nv, len(P)).reshape(-1, 3)])
    f.write_bytes(np.array([len(P), len(I)], "<u4").tobytes() + P.astype("<f4").tobytes() + I.astype("<u4").tobytes())
    g = a.world / "bridges" / tile / "edit.json"
    e = json.loads(g.read_text())
    e["carve"] = [q for q in e["carve"] if q.get("structure") != "house-" + bid] + [{"structure": "house-" + bid, "centre": [float(k) for k in c], "along": [round(float(k), 5) for k in u], "half": list(half), "y": [y0, y0 + 15]}]
    g.write_text(json.dumps(e, separators=(",", ":")))
    m = json.loads((a.world / "manifest.json").read_text())
    t = next(t for t in m["tiles"] if t["id"] == tile)
    t["files"]["buildings_col.bin"] = f.stat().st_size
    (a.world / "manifest.json").write_text(json.dumps(m, separators=(",", ":"), ensure_ascii=False))
