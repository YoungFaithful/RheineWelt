# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "scipy"]
# ///
"""Street pieces that hang in the air at tunnel mouths and trench edges: laid down on the ground, or taken out.

The streets were laid on the measured ground; decks.py then lowered the ground (`drops` in bridges/{tile}/edit.json) where a tunnel
opens. What a lid or a deck carries stays. Every other corner goes down as far as the ground did, and a piece that would then stand
upright between a lid and the floor is taken out. Changes roads.glb and markings.glb of a finished copy; sizes stay the same, a second
run changes nothing.

  uv run tools/bake/full_area/flaps.py --world DIR [--tiles a,b] [--dry]
"""
import argparse, json, struct
from pathlib import Path

import numpy as np
import shapely
from scipy.spatial import cKDTree

DT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
LOW, STEEP = 0.3, 0.85  # metres the ground must have gone down; upright share of the normal below which a piece is steep
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--tiles")
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()


def meshes(b, plain=False):
    """Views into the file (writable, or plain copies with the node's place and size): name, corners, normals, triangles."""
    n = struct.unpack_from("<I", b, 12)[0]
    doc = json.loads(bytes(b[20:20 + n]))

    def view(i, w):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t, off = np.dtype(DT[q["componentType"]]), 28 + n + v.get("byteOffset", 0) + q.get("byteOffset", 0)
        if w == 1:
            return np.ndarray((q["count"] // 3, 3), t, b, off)
        return np.ndarray((q["count"], w), t, b, off, (v.get("byteStride") or t.itemsize * w, t.itemsize))
    for nd in doc["nodes"]:
        for p in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            P, T = view(p["attributes"]["POSITION"], 3), view(p["indices"], 1)
            if plain:
                yield nd.get("name", ""), P.astype(float) * nd.get("scale", 1) + nd.get("translation", 0), None, T.astype(int)
            else:
                assert "scale" not in nd and "translation" not in nd and P.dtype == np.dtype("<f4")
                yield nd.get("name", ""), P, view(p["attributes"]["NORMAL"], 3), T


def on_grid(h, x, z):
    fx, fz = np.clip(x / 2, 0, 249.999), np.clip(z / 2, 0, 249.999)
    i, j = fz.astype(int), fx.astype(int)
    u, v = fx - j, fz - i
    return np.where(u + v <= 1, h[i, j] * (1 - u - v) + h[i, j + 1] * u + h[i + 1, j] * v, h[i + 1, j + 1] * (u + v - 1) + h[i, j + 1] * (1 - v) + h[i + 1, j] * (1 - u))


def upright(P, T):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    s = np.linalg.norm(n, axis=1)
    return np.abs(n[:, 1]) / np.maximum(s, 1e-12), s / 2


def carried(B, tree, P):
    """Is there a lid or deck close under (or over) these points?"""
    out = np.zeros(len(P), bool)
    if tree is None or not len(P):
        return out
    k, j = tree.query(shapely.points(P[:, [0, 2]]), "intersects")
    p, q, r = (B[j][:, i] for i in range(3))
    d = (q[:, 0] - p[:, 0]) * (r[:, 2] - p[:, 2]) - (r[:, 0] - p[:, 0]) * (q[:, 2] - p[:, 2])
    d = np.where(np.abs(d) < 1e-9, np.nan, d)
    u = ((P[k, 0] - p[:, 0]) * (r[:, 2] - p[:, 2]) - (r[:, 0] - p[:, 0]) * (P[k, 2] - p[:, 2])) / d
    v = ((q[:, 0] - p[:, 0]) * (P[k, 2] - p[:, 2]) - (P[k, 0] - p[:, 0]) * (q[:, 2] - p[:, 2])) / d
    over = P[k, 1] - (p[:, 1] + u * (q[:, 1] - p[:, 1]) + v * (r[:, 1] - p[:, 1]))
    out[k[(over > -0.4) & (over < 0.8)]] = True
    return out


total = np.zeros(3)
for f in sorted((a.world / "bridges").glob("*/edit.json")):
    t = f.parent.name
    drops = json.loads(f.read_text())["settle"]["drops"]
    if a.tiles and t not in a.tiles.split(",") or not any(d > LOW for *_, d in drops) or not (a.world / "roads" / t / "roads.glb").exists():
        continue
    x0, z0 = (int(v) * 500 for v in t.split("_"))
    D, H = np.zeros((251, 251)), np.fromfile(a.world / "tiles" / t / "height.bin", "<f4").reshape(251, 251)
    for x, z, d in drops:
        i, j = round((z - z0) / 2), round((x - x0) / 2)
        if 0 <= i <= 250 and 0 <= j <= 250:
            D[i, j] = d
    B, tree, model = np.zeros((0, 3, 3)), None, f.with_name("bridges.glb")
    if model.exists():
        B = np.concatenate([P[T] for _, P, _, T in meshes(bytearray(model.read_bytes()), plain=True)])
        n = np.cross(B[:, 1] - B[:, 0], B[:, 2] - B[:, 0])
        B = B[np.abs(n[:, 1]) > 0.7 * np.linalg.norm(n, axis=1) + 1e-9]
        tree = shapely.STRtree(shapely.polygons(B[:, :, [0, 2]]))
    down = out = 0
    area, spots, laid, kinds = 0.0, [], np.zeros((0, 2)), {}
    for name in ("roads.glb", "markings.glb"):
        g = a.world / "roads" / t / name
        b = bytearray(g.read_bytes())
        moved = False
        for kind, P, N, T in sorted(meshes(b), key=lambda q: q[0].startswith("kerb")):
            kerb = kind.startswith("kerb")
            if not kerb and not kind.startswith(("road_", "drive_", "gutter_", "mark_")):  # tracks, pavements and banks stay
                continue
            Q, I = P.astype(float), T.astype(int)
            low = on_grid(D, Q[:, 0] - x0, Q[:, 2] - z0)
            hang = (low > LOW) & (Q[:, 1] - on_grid(H, Q[:, 0] - x0, Q[:, 2] - z0) > LOW)
            if kerb and hang.any():  # only along a roadway that goes down
                hang[hang] = cKDTree(laid).query(Q[hang][:, [0, 2]])[0] < 0.6 if len(laid) else False
            near = np.flatnonzero(hang[I].any(1))
            if not len(near):
                continue
            up, _ = upright(Q, I[near])
            flat = near[up >= STEEP]
            held = np.zeros(len(Q), bool)
            held[I[flat[carried(B, tree, Q[I[flat]].mean(1))]]] = True
            go = hang & ~held
            R = Q.copy()
            R[go, 1] -= low[go]
            up2, s2 = upright(R, I[near])
            was = go[I[near]].any(1) | (up < STEEP)
            cut = near[(up2 < STEEP) & (s2 > 1e-4) & was & (np.ptp(R[I[near]][:, :, 1], axis=1) > LOW)]
            if go.any() or len(cut):
                moved = True
                P[go, 1] = R[go, 1]
                laid = laid if kerb else np.concatenate([laid, Q[go][:, [0, 2]]])
                kinds[kind[:-3]] = kinds.get(kind[:-3], 0) + int(go.sum())
                N[go] = (0, 127, 0) if N.dtype == np.int8 else (0, 32767, 0) if N.dtype == np.int16 else (0, 1, 0)
                T[cut] = T[cut][:, :1]
                down, out = down + int(go.sum()), out + len(cut)
                ch = near[go[I[near]].any(1)]
                s = upright(Q, I[ch])[1]
                area += s.sum()
                spots += [(v, *c) for v, c in zip(s, Q[I[ch]].mean(1)[:, [0, 2]])]
        if moved and not a.dry:
            g.write_bytes(b)
    if down or out:
        big = {}
        for s, x, z in spots:
            big[x // 20, z // 20] = big.get((x // 20, z // 20), 0) + s
        print(f"  {t}: {down} corners laid down ({area:.0f} m2), {out} upright pieces out;", "largest near", [(int(k[0] * 20 + 10), int(k[1] * 20 + 10), round(v)) for k, v in sorted(big.items(), key=lambda q: -q[1])[:3]], kinds)
    total += (down, out, area)
print("corners, pieces, m2:", total.round())
