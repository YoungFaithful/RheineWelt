#!/usr/bin/env python3
"""The city map in a size the game can load: map.json without building outlines and footpaths, those per tile beside it.

    python3 tools/bake/full_area/map_split.py --map <folder with map.json> --out <folder> [--tiles <manifest.json>]

<out>/map.json: as in map_format.md, but `buildings` and `paths` are left out and `near` says where they are.
<out>/near/{ix}_{iz}.json: {"buildings": [rings, ...], "paths": [...]}, whole outlines, in the tile their middle lies in
(an outline can reach over the border: load the tiles around as well). With --tiles only for the tiles of that world.
"""
import argparse
import json
import shutil
from collections import defaultdict
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--map", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--tiles", type=Path)
a = ap.parse_args()
doc = json.loads((a.map / "map.json").read_text())
only = {t["id"] for t in json.loads(a.tiles.read_text())["tiles"]} if a.tiles else None
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(",", ":"))


def tile(line):
    x, z = (min(line[0::2]) + max(line[0::2])) / 2, (min(line[1::2]) + max(line[1::2])) / 2
    return f"{int(x // 500)}_{int(z // 500)}"


near, left = defaultdict(lambda: {"buildings": [], "paths": []}), 0
for kind, line in (("buildings", lambda b: b[0]), ("paths", lambda p: p["line"])):
    for q in doc.pop(kind):
        t = tile(line(q))
        if only is None or t in only:
            near[t][kind].append(q)
        else:
            left += 1
(a.out / "near").mkdir(parents=True)
for t, d in near.items():
    (a.out / "near" / f"{t}.json").write_text(dump(d))
doc["near"] = {"path": "near", "tiles": sorted(near)}
(a.out / "map.json").write_text(dump(doc))
for f in ("pois.json", "FORMAT.md"):
    if (a.map / f).exists():
        shutil.copyfile(a.map / f, a.out / f)
s = [f.stat().st_size for f in (a.out / "near").iterdir()]
print(f"map.json {(a.out / 'map.json').stat().st_size / 1e6:.1f} MB (was {(a.map / 'map.json').stat().st_size / 1e6:.1f}), {len(s)} near files, together {sum(s) / 1e6:.1f} MB, largest {max(s) / 1e3:.0f} kB; {left} outlines and paths outside the tiles left out")
