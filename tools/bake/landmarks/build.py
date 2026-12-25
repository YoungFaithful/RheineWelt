# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""Builds the landmark models.  uv run tools/bake/landmarks/build.py [schloss] [bahnhof] [annette] [orangerie] [freibad] [schloss-next] [--out DIR]

schloss-next is the palace without its simple orangery, to be used together with `orangerie`."""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
sys.path.append(str(HERE.parents[1]))
import bake  # noqa: E402  (read-only: the state building model parser)
import geom  # noqa: E402
from game_paths import GAME_DATA, GAME_RAW, GAME_WORLD  # noqa: E402

MATS = {
    "render": {"rough": 0.95, "textures": "render"}, "stone": {"rough": 0.9, "textures": "concrete"}, "slate": {"rough": 0.85, "textures": "slate"},
    "tiles": {"rough": 0.9, "textures": "tiles"}, "brick": {"rough": 0.95, "textures": "brick"}, "clinker": {"rough": 0.9, "textures": "clinker"},
    "trim": {"rough": 0.7, "textures": None}, "glass": {"rough": 0.08, "textures": None, "factor": (0.02, 0.024, 0.03)},
    "water": {"rough": 0.05, "textures": None},
}


def natural_heights(world, landmarks):
    """Height grids per tile as they were before a bake lowered them for landmarks: the manifests keep the old heights."""
    H = {}

    def tile(i, j):
        if (i, j) not in H:
            f = world / "tiles" / f"{i}_{j}" / "height.bin"
            H[i, j] = np.fromfile(f, "<f4").reshape(251, 251) if f.exists() else None
        return H[i, j]
    for f in sorted(landmarks.glob("*/manifest.json")):
        for x, z, _new, old in json.loads(f.read_text())["terrain"]["points"]:
            for i in {int(x // 500), int((x - 2) // 500)}:  # samples on a tile edge belong to both tiles
                for j in {int(z // 500), int((z - 2) // 500)}:
                    h, a, b = tile(i, j), int(x / 2 - i * 250), int(z / 2 - j * 250)
                    if h is not None and 0 <= a <= 250 and 0 <= b <= 250:
                        h[b, a] = max(h[b, a], old)
    return tile


def ground_fn(tile):

    def g(x, z):
        i, j = int(np.floor(x / 500)), int(np.floor(z / 500))
        h = tile(i, j)
        if h is None:
            return 41.5
        fx, fz = (x - i * 500) / 2, (z - j * 500) / 2
        a, b = min(int(fx), 249), min(int(fz), 249)
        u, v = fx - a, fz - b
        p, q, r, s = h[b, a], h[b, a + 1], h[b + 1, a], h[b + 1, a + 1]
        return float(p + (q - p) * u + (r - p) * v if u + v <= 1 else s + (r - s) * (1 - u) + (q - s) * (1 - v))
    return g


def lower_terrain(pads, tile):
    """Points of the 2 m height grid that must go down so that no ground sticks out of steps and floors."""
    from shapely import contains_xy
    H, was = {}, {}

    def get(i, j):  # global grid indices
        if (i, j) not in H:
            t = tile(i // 250, j // 250)
            H[i, j] = None if t is None else float(t[j % 250, i % 250])
        return H[i, j]
    for _ in range(4):
        cut = {}
        for poly, top in pads:
            x0, z0, x1, z1 = poly.bounds
            X, Z = (q.ravel() for q in np.meshgrid(np.arange(x0, x1, 0.25), np.arange(z0, z1, 0.25)))
            k = contains_xy(poly, X, Z)
            X, Z = X[k], Z[k]
            for x, z, y in zip(X, Z, top(X, Z)):
                i, j = int(x // 2), int(z // 2)
                u, v = x / 2 - i, z / 2 - j
                tri = ((i, j, 1 - u - v), (i + 1, j, u), (i, j + 1, v)) if u + v <= 1 else ((i + 1, j + 1, u + v - 1), (i, j + 1, 1 - u), (i + 1, j, 1 - v))
                h = [get(a, b) for a, b, _ in tri]
                if None in h:
                    continue
                over = sum(q * w for q, (_, _, w) in zip(h, tri)) - y + 0.03
                if over > 0:
                    for a, b, _ in tri:
                        cut[a, b] = max(cut.get((a, b), 0), over)
        if not cut:
            break
        for k, d in cut.items():
            was.setdefault(k, H[k])
            H[k] -= d
    return [[2 * i, 2 * j, round(H[i, j], 2), round(h, 2)] for (i, j), h in sorted(was.items())]


def read_lod2(gml, ids):
    out = {}
    for bid, _fn, roofs, walls, rings in bake.read_buildings(gml):
        if bid in ids:
            out[bid] = {"ground": rings, "roofs": [[r[:, [0, 2]] for r in rr] for rr, _ in roofs]}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("which", nargs="*", default=["schloss", "bahnhof"])
    ap.add_argument("--raw", type=Path, default=GAME_RAW)
    ap.add_argument("--raw-next", type=Path, default=GAME_DATA / "raw-next", help="state building model of the square kilometres outside the first one")
    ap.add_argument("--world", type=Path, default=GAME_WORLD)
    ap.add_argument("--out", type=Path, default=GAME_DATA / "landmarks")
    o = ap.parse_args()
    heights = natural_heights(o.world, GAME_DATA / "landmarks")
    ground = ground_fn(heights)
    gml = next(o.raw.glob("LoD2_32_351_5669*.gml"), None)  # not needed by the landmarks of the city
    ids = {"DENW20AL00000" + k for k in ("kBh", "kAY", "kBc", "kBk", "kB0", "iLY")}
    lod = read_lod2(gml, ids) if gml else {}
    for name in o.which:
        mod = __import__(name.removesuffix("-next"))
        for square, wanted in getattr(mod, "LOD2", {}).items():  # landmarks outside the first square kilometre
            lod |= read_lod2(next(o.raw_next.glob(f"LoD2_32_{square}*.gml")), set(wanted))
        mod.WITH_ORANGERY = not name.endswith("-next")  # only the palace looks at it
        d = o.out / name
        d.mkdir(parents=True, exist_ok=True)
        raised = mod.prepare(heights, d / "manifest.json") if hasattr(mod, "prepare") else []  # faults of the terrain model, mended in place
        files, near, mats = {}, None, set()
        jobs = [("near.glb", lambda: mod.build(False, ground, lod)), ("far.glb", lambda: mod.build(True, ground, lod))]
        if hasattr(mod, "build_west_gatehouse"):
            jobs += [("gatehouse_west_near.glb", lambda: mod.build_west_gatehouse(False, ground)), ("gatehouse_west_far.glb", lambda: mod.build_west_gatehouse(True, ground))]
        jobs += [(f, lambda fn=fn: fn(ground)) for f, fn in getattr(mod, "EXTRA", {}).items()]
        pads = []
        for f, job in jobs:
            geom.RNG.bit_generator.state = np.random.default_rng(1755).bit_generator.state
            cx = job()
            used = {k[1]: MATS[k[1]] for k in cx.m.b}
            mats |= set(used)
            tot = geom.write_glb(d / f, cx.m, mod.ANCHOR, used)
            files[f] = {"bytes": (d / f).stat().st_size, "triangles": sum(tot.values()), "groups": tot}
            print(name, f, files[f], {f'{a}:{b}': sum(len(x[0]) for x in v) for (a, b), v in cx.m.b.items() if sum(len(x[0]) for x in v) > 6000})
            if f == "near.glb":
                near = cx
            if "far" not in f and cx.col:
                pads += getattr(cx, "pads", [])
                c = f.replace("near.glb", "collision.bin") if "near" in f else f.replace(".glb", "_collision.bin")
                c = getattr(mod, "COLLISION", {}).get(f, c)  # a state that comes and goes: a name the bake does not add for good
                n = geom.write_col(d / c, cx.col, mod.ANCHOR)
                files[c] = {"bytes": (d / c).stat().st_size, "triangles": n}
        points = {(p[0], p[1]): p for p in lower_terrain(pads, heights)}
        for x, z, new, old in raised:  # a point both mended and lowered keeps the lowered height and its first old one
            points[x, z] = [x, z, points[x, z][2] if (x, z) in points else new, old]
        doc = {
            "name": name.removesuffix("-next"), "anchor": [float(v) for v in mod.ANCHOR],
            "frame": "world = file position + anchor; x = E - 351000, y = metres above sea level, z = -(N - 5669000); EPSG:25832",
            "replaces": near.replaced, "files": files,
            "collision": {"format": "as buildings_col.bin: uint32 vertices, uint32 triangles, float32 xyz, uint32 index; relative to the anchor. Stairs are smooth ramps."},
            "materials": {k: {"textures": v["textures"], "roughness": v["rough"]} for k, v in MATS.items() if k in mats},
            "attributes": {"COLOR_0": "linear colour; alpha = metres below the eaves / 20 (rain streaks), not opacity. On glass: rgb = light of this window at night, 0 = dark",
                           "TEXCOORD_0": "1/256 m, use with the shared house textures; on glass 1/4096 of the window width and height"},
            "night": "material `glass`: emission = COLOR_0 * night; `lights` are positions (world metres) for floodlights",
            "terrain": {"about": "[x, z, new height, old height] in world metres: samples of the 2 m height grid to lower so that no ground sticks out of steps and floors", "points": [points[k] for k in sorted(points)]},
            "farDistance": 350, "lights": near.lights, **getattr(mod, "NOTES", {}), **getattr(near, "notes", {}),
        }
        if hasattr(mod, "CREDITS"):
            (d / "CREDITS.txt").write_text(mod.CREDITS)
        (d / "manifest.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
