# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2"]
# ///
"""Checks the joins between all neighbouring tiles of a baked world; exits 1 on a fault.

    uv run tools/bake/full_area/seams.py [--world $GAME_AREA_WORLD] [--only 0_-3,1_-3] [--all-borders]

Ground heights equal on both sides; streets, pavements and yards continue over the border at the same height;
every building in exactly one tile, and no plain block of an OpenStreetMap outline inside a building of the city model.
"""
import argparse
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
from shapely import STRtree
from shapely.geometry import Polygon

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_AREA_WORLD  # noqa: E402

GROUP = {"road": "road", "gutter": "road", "pave": "raised", "bank": "raised", "verge": "raised", "drive": "level", "path": "level", "ballast": "ballast"}
STEP = 0.25  # samples along a border, metres
DTYPE = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def triangles(path):
    """(group, triangles n x 3 x 3) of a roads.glb."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, data = json.loads(b[20:20 + n]), b[28 + n:]

    def arr(i, w):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        return np.frombuffer(data, DTYPE[a["componentType"]], a["count"] * w, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, w)

    for nd in doc["nodes"]:
        g = GROUP.get(nd["extras"]["kind"].split("_")[0])
        if g and not nd["extras"]["kind"].endswith("_edge"):
            p = doc["meshes"][nd["mesh"]]["primitives"][0]
            yield g, arr(p["attributes"]["POSITION"], 3)[arr(p["indices"], 1)[:, 0]].reshape(-1, 3, 3)


def profile(tris, axis, at, start):
    """Height of each surface group every STEP along a cut through the triangles; NaN where there is none.
    A cut, not the triangles' edges: some triangles reach a little over the border instead of ending on it."""
    s = start + (np.arange(int(500 / STEP)) + 0.5) * STEP
    out = {}
    for g, t in tris:
        h = out.setdefault(g, np.full(len(s), np.nan))
        d = t[:, :, axis].astype(float) - at
        for q, e in zip(t[(d.min(1) < 0) & (d.max(1) > 0)].astype(float), d[(d.min(1) < 0) & (d.max(1) > 0)]):
            ends = []
            for i, j in ((0, 1), (1, 2), (2, 0)):
                if (e[i] < 0) != (e[j] < 0):
                    f = e[i] / (e[i] - e[j])
                    c = q[i] + (q[j] - q[i]) * f
                    ends.append((c[2 - axis], c[1]))
            (u, yu), (v, yv) = sorted(ends)
            i, j = np.searchsorted(s, (u, v))
            if v - u > 1e-6:
                h[i:j] = np.fmax(h[i:j], yu + (yv - yu) * (s[i:j] - u) / (v - u))
    return s, out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, default=GAME_AREA_WORLD)
    ap.add_argument("--only", help="borders of these tiles")
    ap.add_argument("--all-borders", action="store_true", help="print the good ones too")
    a = ap.parse_args()
    tiles = {t["id"]: t for t in json.loads((a.world / "manifest.json").read_text())["tiles"]}
    only = set(a.only.split(",")) if a.only else set(tiles)
    h = {k: np.fromfile(a.world / "tiles" / k / "height.bin", "<f4").reshape(251, 251) for k in tiles}
    bad, borders, cache = 0, 0, {}

    def tris(k):
        f = a.world / "roads" / k / "roads.glb"
        if k not in cache:
            if len(cache) > 6:
                cache.pop(next(iter(cache)))
            cache[k] = list(triangles(f)) if f.exists() else None
        return cache[k]

    for k, t in sorted(tiles.items(), key=lambda q: (q[1]["iz"], q[1]["ix"])):
        for axis, nb in ((0, f"{t['ix'] + 1}_{t['iz']}"), (2, f"{t['ix']}_{t['iz'] + 1}")):
            if nb not in tiles or not {k, nb} & only:
                continue
            borders += 1
            step = np.abs((h[k][:, -1] - h[nb][:, 0]) if axis == 0 else (h[k][-1] - h[nb][0])).max()
            notes = [f"ground step {step:.3f} m"] if step > 0.001 else []
            A, B = tris(k), tris(nb)
            if A is not None and B is not None:
                at, start = (t["x0"] + 500, t["z0"]) if axis == 0 else (t["z0"] + 500, t["x0"])
                s, pa = profile(A + B, axis, at - 0.01, start)
                _, pb = profile(A + B, axis, at + 0.01, start)
                for g in ("road", "raised", "level", "ballast"):
                    x, y = (p.get(g, np.full(len(s), np.nan)) for p in (pa, pb))
                    one = np.isnan(x) != np.isnan(y)
                    runs = np.flatnonzero(np.diff(np.r_[0, one, 0]))
                    for i, j in zip(runs[::2], runs[1::2]):
                        if (j - i) * STEP > 1.5:
                            notes.append(f"{g} only in {k if np.isnan(y[i]) else nb} for {(j - i) * STEP:.1f} m at {'xz'[axis == 0]} {s[i]:.0f}")
                    both = ~np.isnan(x) & ~np.isnan(y)
                    if both.any() and np.abs(x - y)[both].max() > 0.03:
                        notes.append(f"{g} step {np.abs(x - y)[both].max():.2f} m over {(np.abs(x - y)[both] > 0.03).sum() * STEP:.1f} m")
            bad += len(notes)
            if notes or a.all_borders:
                print(f"{k} | {nb}: {'; '.join(notes) or 'ok'}")
    # buildings
    where, real, plain = defaultdict(set), [], []
    for k in tiles:
        for b in json.loads((a.world / "tiles" / k / "data.json").read_text())["buildings"]:
            where[b["id"]].add(k)
            r = np.reshape(b["ring"], (-1, 2))
            if len(r) >= 3:
                (plain if b["id"][:1] in "wr" and not b["id"].startswith("DE") else real).append((k, b["id"], Polygon(r).buffer(0)))
    twice = {i: v for i, v in where.items() if len(v) > 1}
    tree = STRtree([g for *_, g in real])
    for k, i, g in plain:
        for j in tree.query(g, "intersects"):
            if g.area and g.intersection(real[j][2]).area > 0.35 * g.area and ({k, real[j][0]} & only):
                print(f"outline {i} in {k} stands inside {real[j][1]} of {real[j][0]}")
                bad += 1
    if twice:
        print("in two tiles:", dict(list(twice.items())[:10]))
        bad += len(twice)
    print(f"{borders} borders, {len(where)} buildings, {bad} faults")
    sys.exit(bad > 0)


if __name__ == "__main__":
    main()
