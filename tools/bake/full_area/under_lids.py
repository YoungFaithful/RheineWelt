# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""No plants on tunnel floors: the ground classes, trees, bushes and invented street furniture of a tile are mapped from above, so what
belongs on the lid landed on the floor below it once the ground was lowered.

Where bridges/{tile}/bridges.glb brings its own floor and the ground lies right under it, green ground becomes asphalt in surface.png and
trees.bin, shrubs.bin and furniture.json lose what stands there. Works on a finished copy; a second run changes nothing.

  uv run tools/bake/full_area/under_lids.py --world DIR [--tiles a,b] [--dry]
"""
import argparse, json, struct, sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.append(str(Path(__file__).resolve().parents[2]))
import own_folder

DT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
GREEN, ASPHALT, NEAR = (4, 5, 6, 7), 1, 0.35  # lawn, meadow, forest floor, soil; metres between floor and ground
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--tiles")
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()


def triangles(p):
    b = p.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, out = json.loads(b[20:20 + n]), [np.zeros((0, 3, 3))]

    def view(i, w):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t, off = np.dtype(DT[q["componentType"]]), 28 + n + v.get("byteOffset", 0) + q.get("byteOffset", 0)
        return np.ndarray((q["count"], w), t, b, off, (v.get("byteStride") or t.itemsize * w, t.itemsize))
    for nd in doc["nodes"]:
        for q in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            P = view(q["attributes"]["POSITION"], 3).astype(float) * nd.get("scale", 1) + nd.get("translation", 0)
            out.append(P[view(q["indices"], 1).ravel().astype(int)].reshape(-1, 3, 3))
    return np.concatenate(out)


def on_grid(h, x, z):
    fx, fz = np.clip(x / 2, 0, 249.999), np.clip(z / 2, 0, 249.999)
    i, j = fz.astype(int), fx.astype(int)
    u, v = fx - j, fz - i
    return np.where(u + v <= 1, h[i, j] * (1 - u - v) + h[i, j + 1] * u + h[i + 1, j] * v, h[i + 1, j + 1] * (u + v - 1) + h[i, j + 1] * (1 - v) + h[i + 1, j] * (1 - u))


total = np.zeros(4)
for f in sorted((a.world / "bridges").glob("*/bridges.glb")):
    t = f.parent.name
    d = a.world / "tiles" / t
    if a.tiles and t not in a.tiles.split(",") or not (d / "surface.png").exists():
        continue
    x0, z0 = (int(v) * 500 for v in t.split("_"))
    h = np.fromfile(d / "height.bin", "<f4").reshape(251, 251)
    im = Image.open(d / "surface.png")
    S = np.array(im)
    N, px = S.shape[0], 500 / S.shape[0]
    T = triangles(f) - [x0, 0, z0]
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    m = T.mean(1)
    T = T[(np.abs(n[:, 1]) > 0.7 * np.linalg.norm(n, axis=1) + 1e-9) & (np.abs(m[:, 1] - on_grid(h, m[:, 0], m[:, 2])) < 2) & (T[:, :, [0, 2]].max(1) > 0).all(1) & (T[:, :, [0, 2]].min(1) < 500).all(1)]
    floor = np.zeros((N, N), bool)
    for p, q, r in T:
        i0, i1 = max(int(min(p[2], q[2], r[2]) / px), 0), min(int(max(p[2], q[2], r[2]) / px) + 1, N)
        j0, j1 = max(int(min(p[0], q[0], r[0]) / px), 0), min(int(max(p[0], q[0], r[0]) / px) + 1, N)
        z, x = np.mgrid[i0:i1, j0:j1] * px + px / 2
        k = (q[0] - p[0]) * (r[2] - p[2]) - (r[0] - p[0]) * (q[2] - p[2])
        if abs(k) < 1e-9 or not x.size:
            continue
        u = ((x - p[0]) * (r[2] - p[2]) - (r[0] - p[0]) * (z - p[2])) / k
        v = ((q[0] - p[0]) * (z - p[2]) - (x - p[0]) * (q[2] - p[2])) / k
        y = p[1] + u * (q[1] - p[1]) + v * (r[1] - p[1])
        floor[i0:i1, j0:j1] |= (u >= -0.01) & (v >= -0.01) & (u + v <= 1.01) & (np.abs(y - on_grid(h, x, z)) < NEAR)
    if not floor.any():
        continue
    if not a.dry:
        own_folder.no_links(a.world, [d / name for name in ("trees.bin", "shrubs.bin", "furniture.json", "surface.png")])
    wide = ndimage.binary_dilation(floor, iterations=max(1, round(0.6 / px)))
    green = wide & np.isin(S, GREEN)
    stands = lambda x, z: floor[np.minimum((np.asarray(z) / px).astype(int), N - 1), np.minimum((np.asarray(x) / px).astype(int), N - 1)]
    gone = []
    for name, size in (("trees.bin", 16), ("shrubs.bin", 8)):
        b = (d / name).read_bytes() if (d / name).exists() else struct.pack("<I", 0)
        c = struct.unpack_from("<I", b)[0]
        rows = np.frombuffer(b, "u1", c * size, 4).reshape(c, size)
        xz = rows[:, :4].copy().view("<u2") / 100 if c else np.zeros((0, 2))
        out = stands(xz[:, 0], xz[:, 1])
        gone.append(int(out.sum()))
        if out.any() and not a.dry:
            (d / name).write_bytes(struct.pack("<I", int((~out).sum())) + rows[~out].tobytes())
    g = d / "furniture.json"
    doc = json.loads(g.read_text()) if g.exists() else {"points": []}
    keep = [p for p in doc["points"] if not (0 <= p["x"] - x0 < 500 and 0 <= p["z"] - z0 < 500 and stands(p["x"] - x0, p["z"] - z0))]
    gone.append(len(doc["points"]) - len(keep))
    if gone[2] and not a.dry:
        g.write_text(json.dumps(doc | {"points": keep}, ensure_ascii=False, separators=(",", ":")))
    if green.any() and not a.dry:
        S[green] = ASPHALT
        o = Image.fromarray(S, im.mode)
        if im.mode == "P":
            o.putpalette(im.getpalette())
        o.save(d / "surface.png", optimize=True)
    row = [round(green.sum() * px * px), *gone]
    if any(row):
        print(f"  {t}: green ground on the floor {row[0]} m2, trees {row[1]}, bushes {row[2]}, furniture {row[3]}")
    total += row
print("m2, trees, bushes, furniture:", total.round())
