# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Takes the narrow ridges of ground away that stand between two lowered lanes under a wide deck (they look like rock wedges).

Below a deck the ground of the 2 m grid falls to what lies around it, wherever the ridge is narrower than --wide; banks and streets stay.
Works on a finished copy, a second run changes nothing.

  uv run tools/bake/full_area/under_deck.py --world DIR [--dry]
"""
import argparse, sys
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
import drive_check as dc
import own_folder

PLACES = [("-15_-15", (-7420, -7185, -7320, -7070))]  # tile, box x0 z0 x1 z1: plaza of the Stadttor
# tile, lane [x, z, height] in order, half width: a bank reaching into the lane is cut down to the lane
BANKS = [("-8_-10", [(-3889, -4586.3, 37.4), (-3898, -4589.3, 38.0), (-3906, -4591.3, 37.4)], 3.4)]  # slip road A 46 / B 8
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--wide", type=int, default=5, help="grid cells of 2 m, odd")
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()
if not a.dry:
    own_folder.no_links(a.world, [a.world / "tiles" / k[0] / "height.bin" for k in BANKS + PLACES])
for t, line, half in BANKS:
    f = a.world / "tiles" / t / "height.bin"
    h = np.fromfile(f, "<f4").reshape(251, 251)
    z, x = np.mgrid[0:251, 0:251] * 2.0
    x, z = x + int(t.split("_")[0]) * 500, z + int(t.split("_")[1]) * 500
    L = np.array(line, float)
    l = shapely.LineString(L[:, :2])
    p = shapely.points(x, z)
    s = shapely.line_locate_point(l, p)
    lane = np.interp(s, np.r_[0, np.hypot(*np.diff(L[:, :2], axis=0).T).cumsum()], L[:, 2])
    m = (shapely.distance(l, p) < half + 0.6) & (h > lane + 0.1)
    m[[0, -1]] = m[:, [0, -1]] = False
    print(t, "bank cut out of the lane:", int(m.sum()), "cells, highest", round(float((h - lane)[m].max()), 1) if m.any() else 0)
    if m.any() and not a.dry:
        h[m] = lane[m]
        h.astype("<f4").tofile(f)
w = dc.Solid(a.world)
for t, (x0, z0, x1, z1) in PLACES:
    f = a.world / "tiles" / t / "height.bin"
    h = np.fromfile(f, "<f4").reshape(251, 251)
    ox, oz = (int(v) * 500 for v in t.split("_"))
    low = ndimage.grey_opening(h, size=(a.wide, a.wide))
    deck = np.zeros(h.shape, bool)
    for i in range(max(0, (z0 - oz) // 2), min(251, (z1 - oz) // 2 + 1)):
        p = np.array([[ox + 2.0 * j, oz + 2.0 * i] for j in range(max(0, (x0 - ox) // 2), min(251, (x1 - ox) // 2 + 1))])
        for q, top in zip(p, dc.surfaces(w.near(shapely.LineString(p), 1), p)):
            j = int(round((q[0] - ox) / 2))
            deck[i, j] = any(low[i, j] + 3 < y < low[i, j] + 12 for y in top)
    m = ndimage.binary_dilation(deck, iterations=1) & (h - low > 0.4)
    m[[0, -1]] = m[:, [0, -1]] = False  # the border is shared with the neighbour
    print(t, "cells under a deck", int(deck.sum()), "ridges taken away", int(m.sum()), "highest", round(float((h - low)[m].max()), 1) if m.any() else 0)
    if m.any() and not a.dry:
        h[m] = low[m]
        h.astype("<f4").tofile(f)
