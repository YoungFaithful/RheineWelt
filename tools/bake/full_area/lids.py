# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy>=2", "shapely>=2", "pillow", "rasterio>=1.4", "lxml", "scipy", "mapbox-earcut>=1", "matplotlib>=3.9"]
# ///
"""Streets under a railway that the map calls tunnels: puts the ground back over them, before anything is baked.

    AREA_HOME=<home> uv run tools/bake/full_area/lids.py

The state's ground model leaves railway decks out: such a street lies in an open cutting there, and the tracks, which the map
does not call bridges, would hang in it. Where a street tunnel's cross-section has a wall of WALL metres on both sides, the
gap is filled from wall to wall at the height of the walls. tubes.py then builds the street below like any other tunnel, as
wide as the gap. Works on <home>/raw (originals in <home>/raw-org) and writes <home>/lids.json {way: half width}.
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import rasterio
import shapely
from scipy.ndimage import median_filter
from shapely.geometry import LineString

import common as c
import osm_all
import decks
import tubes

WALL = 3.2
REACH = 20.0


def main():
    raw, org = c.OWN_RAW, c.OWN_RAW.parent / "raw-org"
    org.mkdir(exist_ok=True)
    grids, files = {}, {}
    for f in sorted(raw.glob("dgm1_*.tif")):
        e, n = map(int, f.name.split("_")[2:4])
        files[e, n] = f
    data = osm_all.load()

    def grid(k):
        if k not in grids:
            g = None
            if k in files:
                o = org / files[k].name
                with rasterio.open(o if o.exists() else files[k]) as r:
                    g = r.read(1).astype(np.float32)
            grids[k] = g
        return grids[k]

    def at(p):  # world x, z
        E, N = p[..., 0] + 351000, 5669000 - p[..., 1]
        out = np.full(E.shape, np.nan)
        ke, kn = np.floor(E / 1000).astype(int), np.floor(N / 1000).astype(int)
        for k in {*zip(ke.ravel().tolist(), kn.ravel().tolist())}:
            g = grid(k)
            if g is not None:
                m = (ke == k[0]) & (kn == k[1])
                out[m] = g[np.clip((k[1] * 1000 + 1000 - N[m]).astype(int), 0, 999), np.clip((E[m] - k[0] * 1000).astype(int), 0, 999)]
        return out

    lids, fills = {}, []
    off = np.arange(0, REACH + 4, 0.5)
    for r, l in [data["roads"][k] for ks in tubes.pick(data["roads"], decks.family) for k in ks]:
        if l.length < 3:
            continue
        s = np.arange(0.5, l.length, 1.0)
        p = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
        d = shapely.get_coordinates(shapely.line_interpolate_point(l, np.minimum(s + 1, l.length))) - shapely.get_coordinates(shapely.line_interpolate_point(l, np.maximum(s - 1, 0)))
        d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        n = np.stack([-d[:, 1], d[:, 0]], 1)
        mid = np.nanmin(np.stack([at(p + n * v) for v in (-1.5, 0, 1.5)]), 0)
        if not np.isfinite(mid).all():
            continue
        side = []
        for sg in (-1, 1):
            h = np.stack([at(p + n * (sg * v)) for v in off], 1)
            up = h > mid[:, None] + WALL
            w = np.where(up[:, 6:].any(1), off[6 + up[:, 6:].argmax(1)], np.nan)
            k = np.clip(np.nan_to_num(w / 0.5).astype(int), 0, len(off) - 4)
            side.append((w, h[np.arange(len(s)), k + 3]))  # the wall's top a little behind its edge
        ok = np.isfinite(side[0][0]) & np.isfinite(side[1][0]) & (side[0][0] <= REACH) & (side[1][0] <= REACH)
        if ok.sum() < max(4, 0.4 * len(s)):
            continue
        for q in side:  # gaps (stairs, ramps) take over their neighbours
            for v in q:
                v[~ok] = np.interp(s[~ok], s[ok], v[ok])
        a, b = np.flatnonzero(ok)[[0, -1]]
        wl, wr, hl, hr = (median_filter(v, min(15, len(v) | 1), mode="nearest")[a:b + 1] for v in (side[0][0], side[1][0], side[0][1], side[1][1]))
        lids[r["id"]] = {"name": r.get("name"), "half": round(float(min(np.percentile(wl, 20), np.percentile(wr, 20))) - 0.3, 2), "metres": int(b - a + 1), "over": round(float(np.median((hl + hr) / 2 - mid[a:b + 1])), 1)}
        fills.append((p[a:b + 1], n[a:b + 1], wl + 1.5, wr + 1.5, hl, hr))
    new = {}
    for p, n, wl, wr, hl, hr in fills:
        for i in range(len(p)):
            for u in np.arange(-2.5 if i == 0 else -0.5, 2.5 if i == len(p) - 1 else 0.5, 0.15):  # denser than the 1 m cells; a little over the ends, where the next way goes on
                q0 = p[i] + (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]) / 2 * u
                v = np.arange(-wl[i], wr[i] + 0.01, 0.3)
                y = hl[i] + (hr[i] - hl[i]) * (v + wl[i]) / (wl[i] + wr[i])
                q = q0 + n[i] * v[:, None]
                for (x, z), h in zip(q, y):
                    E, N = x + 351000, 5669000 - z
                    k = int(E // 1000), int(N // 1000)
                    if k in files:
                        new.setdefault(k, {})[int(k[1] * 1000 + 1000 - N), int(E - k[0] * 1000)] = h
    for k, cells in new.items():
        f = files[k]
        for _ in range(2):  # pin holes
            holes = {}
            for i, j in {(i + a, j + b) for i, j in cells for a in (-1, 0, 1) for b in (-1, 0, 1)} - set(cells):
                q = [cells[i + a, j + b] for a in (-1, 0, 1) for b in (-1, 0, 1) if (i + a, j + b) in cells]
                if len(q) >= 5:
                    holes[i, j] = sum(q) / len(q)
            cells |= holes
        if not (org / f.name).exists():
            shutil.copy2(f, org / f.name)
        with rasterio.open(org / f.name) as r:
            g, prof = r.read(1), r.profile
        for (i, j), h in cells.items():
            if 0 <= i < 1000 and 0 <= j < 1000:
                g[i, j] = max(g[i, j], h)
        part = f.with_suffix(".part")
        with rasterio.open(part, "w", **prof) as w:
            w.write(g, 1)
        part.replace(f)
    (c.OWN_RAW.parent / "lids.json").write_text(json.dumps(lids, ensure_ascii=False, indent=1))
    for k, v in lids.items():
        print(k, v)
    print(len(lids), "ways,", len(new), "ground files changed")


if __name__ == "__main__":
    main()
