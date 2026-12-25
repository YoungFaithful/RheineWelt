# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "numba", "pillow"]
# ///
"""Pictures of landmark models without a browser: plain sun and sky light, or night (what glows by itself plus weak moonlight).

  uv run preview.py OUTDIR VIEWS.json [name ...]
VIEWS.json: [{"name": "a", "models": ["x/near.glb"], "eye": [x, y, z], "look": [x, y, z], "fov": 40, "size": [1200, 900], "night": false, "ground": 34.6}]
Positions in world metres (the folder's manifest.json gives the anchor)."""
import argparse
import json
import struct
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image

HUE = {4: (1, .98, .9), 5: (.1, .16, 1), 6: (1, .06, .03), 7: (1, .66, .34)}


def load(path):
    b = Path(path).read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    d, body = json.loads(b[20:20 + n]), b[28 + n:]
    at = np.array(json.loads((Path(path).parent / "manifest.json").read_text())["anchor"])
    kind = {5122: "<i2", 5120: "i1", 5121: "u1", 5123: "<u2", 5125: "<u4"}
    out = []

    def arr(i):
        a = d["accessors"][i]
        v = d["bufferViews"][a["bufferView"]]
        t = np.dtype(kind[a["componentType"]])
        k = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        w = v.get("byteStride", t.itemsize * k) // t.itemsize
        return np.frombuffer(body, t, a["count"] * w, v["byteOffset"]).reshape(-1, w)[:, :k].astype(float)
    for node in d["nodes"]:
        p = d["meshes"][node["mesh"]]["primitives"][0]
        A = p["attributes"]
        i = arr(p["indices"])[:, 0].astype(int).reshape(-1, 3)
        glass = d["materials"][p["material"]]["name"]
        out.append((arr(A["POSITION"])[i] / 32767 * node["scale"] + node["translation"] + at, arr(A["NORMAL"])[i] / 127, arr(A["COLOR_0"])[i][..., :3] / 255, arr(A["TEXCOORD_0"])[i] / 4096, np.full(len(i), {"glass": 1, "water": 2}.get(glass, 0))))
    return [np.concatenate(q) for q in zip(*out)]


@njit(cache=True)
def draw(S, C, img, zb):
    h, w = zb.shape
    for k in range(len(S)):
        if S[k, 0, 2] < .1 or S[k, 1, 2] < .1 or S[k, 2, 2] < .1:
            continue
        x0, y0, x1, y1, x2, y2 = S[k, 0, 0], S[k, 0, 1], S[k, 1, 0], S[k, 1, 1], S[k, 2, 0], S[k, 2, 1]
        a = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(a) < 1e-9:
            continue
        for y in range(max(0, int(min(y0, y1, y2))), min(h - 1, int(max(y0, y1, y2)) + 1) + 1):
            for x in range(max(0, int(min(x0, x1, x2))), min(w - 1, int(max(x0, x1, x2)) + 1) + 1):
                px, py = x + .5, y + .5
                b = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / a
                c = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / a
                if b < 0 or c < 0 or b + c > 1:
                    continue
                iz = (1 - b - c) / S[k, 0, 2] + b / S[k, 1, 2] + c / S[k, 2, 2]
                if iz > zb[y, x]:
                    zb[y, x] = iz
                    for q in range(3):
                        img[y, x, q] = (1 - b - c) * C[k, 0, q] + b * C[k, 1, q] + c * C[k, 2, q]


def picture(M, eye, look, fov, size, night=False, ground=None):
    P, N, C, U, G = M
    if ground is not None:
        q = np.array([(-1, ground, -1), (-1, ground, 1), (1, ground, 1), (-1, ground, -1), (1, ground, 1), (1, ground, -1)], float).reshape(-1, 3, 3)
        g = [(q * [25, 1, 25]) + [look[0] + 50 * i, 0, look[2] + 50 * j] for i in range(-8, 9) for j in range(-8, 9)]
        g = np.vstack(g)
        P, N, C, U, G = np.concatenate([P, g]), np.concatenate([N, np.broadcast_to([0, 1.0, 0], g.shape)]), np.concatenate([C, np.full(g.shape, .12)]), np.concatenate([U, np.zeros((len(g), 3, 2))]), np.concatenate([G, np.zeros(len(g), int)])
    eye, look = np.array(eye, float), np.array(look, float)
    f = (look - eye) / np.linalg.norm(look - eye)
    r = np.cross(f, [0, 1, 0])
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    w, h = size[0] * 2, size[1] * 2  # twice the size, scaled down at the end
    s = h / 2 / np.tan(np.radians(fov) / 2)
    V = P - eye
    z = V @ f
    S = np.stack([w / 2 + V @ r / np.maximum(z, .01) * s, h / 2 - V @ u / np.maximum(z, .01) * s, z], -1)
    fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    front = np.einsum("ij,ij->i", fn, eye - P[:, 0]) > 0
    lit = (G == 1) & (U[:, 0, 0] >= 3.99)
    plain = (G == 1) & ~lit
    base = np.where(plain[:, None, None], .05, C)
    sun = np.array([.55, .62, .56])
    sun /= np.linalg.norm(sun)
    amb = .45 + .25 * N[..., 1:2]
    if night:
        L = base * amb * .035
        hue = np.array([HUE.get(int(round(v)), (0, 0, 0)) for v in U[:, 0, 0]])[:, None]
        L = L + lit[:, None, None] * hue * np.abs(U[..., 1:2]) * np.where((np.abs(U[:, 0, 0] - 5.5) < 1)[:, None, None] | (U[..., 1:2] < 0), C.max(-1, keepdims=True), C) * 1.5 + plain[:, None, None] * C * .8
        back = np.array([.004, .006, .014])
    else:
        L = base * (amb * np.array([.8, .9, 1.05]) + np.clip(N @ sun, 0, 1)[..., None] * np.array([1.9, 1.8, 1.6]))
        back = np.array([.32, .47, .72])
    img, zb = np.tile(back, (h, w, 1)), np.zeros((h, w))
    wet = G == 2
    draw(S[front & ~wet], L[front & ~wet], img, zb)
    if wet.any():  # see-through skins, as the game's water material (opacity .55)
        over = img.copy()
        draw(S[front & wet], L[front & wet], over, zb)
        img = .45 * img + .55 * over
    x = 1 - np.exp(-img * (1.15 if not night else 1.6))
    x = np.where(x < .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - .055)
    return Image.fromarray((np.clip(x, 0, 1) * 255).astype("u1")).resize(size, Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path, help="folder for the pictures")
    ap.add_argument("views", type=Path, help="json list")
    ap.add_argument("only", nargs="*")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    have = {}
    for v in json.loads(a.views.read_text()):
        if a.only and v["name"] not in a.only:
            continue
        for p in v["models"]:
            have.setdefault(p, None)
            have[p] = have[p] or load(p)
        M = [np.concatenate(q) for q in zip(*[have[p] for p in v["models"]])]
        picture(M, v["eye"], v["look"], v.get("fov", 40), v.get("size", [1200, 900]), v.get("night", False), v.get("ground")).save(a.out / f"{v['name']}.jpg", quality=90)
        print(v["name"], len(M[0]), "triangles")


if __name__ == "__main__":
    main()
