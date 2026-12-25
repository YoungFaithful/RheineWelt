# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""Publishes a frozen copy of the finished tiles for the game.

    uv run tools/bake/full_area/publish.py --out <world>

Only tiles with ground, trees, houses and streets; the manifest lists exactly those. The overview of the whole area
goes along in `overview/`. Files are cloned (no disk used). An existing folder is never touched: publish a new one.
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_AREA_WORLD, GAME_DATA  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, default=GAME_AREA_WORLD)
ap.add_argument("--overview", type=Path, default=GAME_DATA / "full/overview")
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--rings", type=int, help="with --area: only the tiles of the city's rings 1 to this one (city.py)")
ap.add_argument("--area", type=Path, help="tiles.json with the rings")
a = ap.parse_args()
if a.out.exists():
    raise SystemExit(f"{a.out} exists already; a published world is never changed, choose a new name")
m = json.loads((a.world / "manifest.json").read_text())
ready = {t["id"] for t in m["tiles"]} & set(m["houses"]["tiles"]) & set(m["roads"]["tiles"])
if a.rings:
    ready &= {t["id"] for t in json.loads(a.area.read_text())["tiles"] if t["ring"] <= a.rings}
size = lambda d: sum(f.stat().st_size for f in d.rglob("*") if f.is_file())
clone = lambda src, dst: subprocess.run(["cp", "-cR", str(src), str(dst)], check=True)

part = a.out.with_name(a.out.name + ".part")  # renamed at the end: nobody sees half a world
part.mkdir()
m["tiles"] = [t for t in m["tiles"] if t["id"] in ready]
for kind in ("tiles", "houses", "roads") + (("barriers",) if "barriers" in m else ()):
    src = a.world / kind
    (part / kind).mkdir()
    for d in sorted(src.iterdir()):
        if d.name.removesuffix(".json") in ready or not d.name.removesuffix(".json").replace("-", "").replace("_", "").isdigit():
            clone(d, part / kind / d.name)
    if kind != "tiles":
        m[kind]["tiles"] = [t for t in m[kind]["tiles"] if t in ready]
        m[kind]["bytes"] = size(part / kind)
if (a.world / "landmarks").exists():
    clone(a.world / "landmarks", part / "landmarks")
clone(a.overview, part / "overview")
if (a.world / "trees-moved.json").exists():  # check_world.py needs it
    clone(a.world / "trees-moved.json", part / "trees-moved.json")
if (a.world / "bridges").exists():
    (part / "bridges").mkdir()
    for d in sorted((a.world / "bridges").iterdir()):
        if d.name in ready or d.suffix == ".json":
            clone(d, part / "bridges" / d.name)
    m["bridges"]["tiles"] = [t for t in m["bridges"]["tiles"] if t["id"] in ready]
    m["bridges"]["bytes"] = size(part / "bridges")
m["bounds"] = {"x0": min(t["x0"] for t in m["tiles"]), "x1": max(t["x0"] for t in m["tiles"]) + 500,
               "z0": min(t["z0"] for t in m["tiles"]), "z1": max(t["z0"] for t in m["tiles"]) + 500}
(part / "manifest.json").write_text(json.dumps(m, separators=(",", ":")))
os.rename(part, a.out)
print(f"{a.out}: {len(ready)} tiles, {size(a.out) / 1e6:.0f} MB, of it overview {size(a.out / 'overview') / 1e6:.1f} MB")
print("tiles:", " ".join(sorted(ready, key=lambda t: tuple(map(int, t.split("_")))[::-1])))
