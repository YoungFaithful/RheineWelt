# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2"]
# ///
"""Ground levelled by hand where a street met a bridge end or a tunnel mouth with a step: writes into layers/{tile}/level.json.

  uv run tools/bake/full_area/level_hand.py --world DIR --layers DIR --bridges DIR

Run it once on a world that still has the step, then bake base1, streets and bridges of the squares again. Points that are there
already (heaps.py) stay; running it a second time changes nothing.
"""
import argparse
import json
from pathlib import Path

import numpy as np

ap = argparse.ArgumentParser()
for k in ("world", "layers", "bridges"):
    ap.add_argument(f"--{k}", type=Path, required=True)
a = ap.parse_args()
grids, edited = {}, {}
for f in a.bridges.glob("*/terrain_edit.json"):
    for x, z, new, old in json.loads(f.read_text())["points"]:
        edited[x, z] = old
tile = lambda x, z: f"{int(x // 500)}_{int(z // 500)}"


def ground(x, z):
    t = tile(x, z)
    if t not in grids:
        grids[t] = np.fromfile(a.world / "tiles" / t / "height.bin", "<f4").reshape(251, 251)
    return float(grids[t][int(z % 500 / 2), int(x % 500 / 2)])


new = {}
# Am Kleinforst, end of the ramp from the bridge to Eller Kamp: the bank fills the whole width of the street
new |= {(-1054, -5668): 41.88, (-1052, -5668): 41.80, (-1050, -5670): 41.74, (-1056, -5666): 41.84, (-1054, -5666): 41.80}
# A 46, west mouth of the Universitaet tunnel: the level floor of the mouth runs out into the ground over 36 m, not over 2 m
for z in range(-4524, -4497, 2):
    row = range(-5712, -5790, -2)
    n = next((i for i, x in enumerate(row) if (x, z) not in edited), 0)  # first point that is not levelled
    if n:
        first, last = row[n], row[n - 1]
        d = ground(last, z) - ground(first, z) - 0.02
        for x in row[n:]:
            k = 1 - (first - x) / 36
            if k > 0 and (x, z) not in edited:
                new[x, z] = ground(x, z) + d * k
by = {}
for (x, z), y in new.items():
    by.setdefault(tile(x, z), []).append([x, z, round(y, 3), round(edited.get((x, z), ground(x, z)), 3)])
for t, pts in by.items():
    f = a.layers / t / "level.json"
    doc = json.loads(f.read_text()) if f.exists() else {"about": "ground levelled under streets, see full_area/heaps.py", "points": []}
    have = {(p[0], p[1]) for p in doc["points"]}
    add = [p for p in pts if (p[0], p[1]) not in have]
    doc["points"] += add
    f.write_text(json.dumps(doc))
    print(t, len(add), "points,", "largest change", max((round(abs(p[2] - p[3]), 2) for p in add), default=0))
