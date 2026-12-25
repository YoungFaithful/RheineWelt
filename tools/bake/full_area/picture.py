# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "pillow", "embreex", "shapely>=2"]
# ///
"""A picture of a baked world without the game: sun, shadows, plain colours per material, trees as blobs. To look at shapes, not at looks.

    uv run tools/bake/full_area/picture.py --world W --eye X Z [--up 1.7 | --y Y] --to X Z [--fov 70] --out p.png

--up is the height over the ground or bridge deck below --y (default: the highest thing one can stand on within 1 m over the ground).
"""
import argparse
import json
import struct
from pathlib import Path

import numpy as np
import shapely
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
from PIL import Image

KIND = {"asphalt": (72, 73, 76), "mark": (225, 225, 220), "kerb": (150, 148, 143), "slab": (150, 146, 138), "paving": (135, 126, 118), "sett": (118, 114, 110), "gravel": (165, 155, 135), "grass": (92, 118, 58), "earth": (120, 100, 75),
        "ballast": (112, 104, 98), "rail": (120, 110, 105), "soffit": (140, 140, 138), "concrete": (165, 163, 158), "noise": (120, 135, 110), "galvanised": (170, 175, 180), "steel": (110, 118, 125), "lamp": (255, 250, 225), "white": (235, 235, 230), "gutter": (125, 122, 118),
        "bitumen": (90, 88, 88), "tiles": (140, 72, 55), "brick": (150, 85, 65), "clinker": (110, 65, 55), "trim": (215, 210, 200)}
CLASS = np.array([(130, 125, 115), (85, 86, 88), (150, 146, 138), (165, 155, 135), (98, 122, 62), (88, 105, 58), (120, 118, 72), (128, 108, 82), (58, 92, 108), (110, 125, 75), (112, 104, 98), (140, 140, 138)], float)  # by surface.png
SIZE = {5126: ("<f4", 1), 5125: ("<u4", 1), 5123: ("<u2", 65535), 5122: ("<i2", 32767), 5121: ("u1", 255), 5120: ("i1", 127)}


def glb(path):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, data = json.loads(b[20:20 + n]), b[28 + n:]

    def array(i):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        w = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        t, one = SIZE[a["componentType"]]
        t = np.dtype(t)
        step = v.get("byteStride") or t.itemsize * w
        raw = np.frombuffer(data, "u1", v["byteLength"], v.get("byteOffset", 0))[a.get("byteOffset", 0):]
        r = np.lib.stride_tricks.as_strided(raw, (a["count"], t.itemsize * w), (step, 1)).copy().view(t).reshape(-1, w)
        return r.astype(np.float64) / one if a.get("normalized") else r

    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            v = array(p["attributes"]["POSITION"]).astype(np.float64) * node.get("scale", [1, 1, 1]) + node.get("translation", [0, 0, 0])
            i = array(p["indices"])[:, 0].astype(int).reshape(-1, 3) if "indices" in p else np.arange(len(v)).reshape(-1, 3)
            yield node.get("name", ""), v[i], (array(p["attributes"]["COLOR_0"])[:, :3][i].mean(1) if "COLOR_0" in p["attributes"] else None)


def plain(name):
    for k, v in KIND.items():
        if k in name:
            return v
    return 150, 150, 150


def load(world, eye, reach):
    tris, cols, houses, cuts = [], [], [], []  # houses: per triangle, does the game cut passages out of it

    def put(t, c, house=False):
        tris.append(t)
        cols.append(np.broadcast_to(np.asarray(c, float), (len(t), 3)))
        houses.append(np.full(len(t), house))
    blob = None
    for d in sorted((world / "tiles").iterdir()):
        try:
            ix, iz = map(int, d.name.split("_"))
        except ValueError:
            continue
        x0, z0 = ix * 500, iz * 500
        far = np.hypot(max(x0 - eye[0], 0, eye[0] - x0 - 500), max(z0 - eye[1], 0, eye[1] - z0 - 500))
        if far > reach:
            continue
        h = np.fromfile(d / "height.bin", "<f4").reshape(251, 251)
        gx, gz = np.meshgrid(x0 + np.arange(251) * 2.0, z0 + np.arange(251) * 2.0)
        P = np.stack([gx, h, gz], -1)
        a, b, c, e = P[:-1, :-1], P[:-1, 1:], P[1:, :-1], P[1:, 1:]
        t = np.concatenate([np.stack([a, c, b], 2).reshape(-1, 3, 3), np.stack([b, c, e], 2).reshape(-1, 3, 3)])
        col = np.full((len(t), 3), 120.0)
        if (d / "surface.png").exists():
            im = np.array(Image.open(d / "ground.webp").convert("RGB")).astype(float) if (d / "ground.webp").exists() else None
            s = np.array(Image.open(d / "surface.png"))
            m = t[:, :, [0, 2]].mean(1) - [x0, z0]
            if im is not None:
                q = np.minimum((m / 500 * im.shape[0]).astype(int), im.shape[0] - 1)
                col = im[q[:, 1], q[:, 0]]
            q = np.minimum((m / 500 * s.shape[0]).astype(int), s.shape[0] - 1)
            col = 0.25 * col + 0.75 * CLASS[np.minimum(s[q[:, 1], q[:, 0]], 11)]
        put(t, col)
        f = world / "bridges" / d.name / "edit.json"
        cuts += [[*q["centre"], *q["along"], *q["half"], *q["y"]] for q in json.loads(f.read_text()).get("carve", [])] if f.exists() and far < 500 else []
        out = [shapely.make_valid(shapely.Polygon(q)) for q in json.loads(f.read_text())["hideRoads"] if len(q) > 2] if f.exists() else []
        out = [shapely.union_all(out)] if out else []
        for f in ([world / "roads" / d.name / "roads.glb", world / "roads" / d.name / "markings.glb"] if far < 900 else []) + [world / "bridges" / d.name / "bridges.glb", world / "barriers" / d.name / "barriers.glb"]:
            if f.exists():
                for name, t, _ in glb(f):
                    if len(out) and "roads" in f.parts:  # what the game leaves out of the streets (hideRoads)
                        t = t[~shapely.intersects(shapely.polygons(t[:, :, [0, 2]]), out[0])]
                    put(t, plain(name))
        f = world / "barriers" / f"{d.name}.json"
        for q in json.loads(f.read_text())["runs"] if f.exists() and far < 500 else ():  # as plain walls: the game draws rails, posts and blocks
            l = np.reshape(q["line"], (-1, 2))
            y = h[np.clip(np.round((l[:, 1] - z0) / 2), 0, 250).astype(int), np.clip(np.round((l[:, 0] - x0) / 2), 0, 250).astype(int)]
            p = np.stack([l[:, 0], y, l[:, 1]], 1)
            up_ = np.array([0, q["h"], 0])
            put(np.array([v for i, j in zip(p[:-1], p[1:]) for v in ([i, j, i + up_], [j, j + up_, i + up_])]), (200, 196, 186) if q["t"] == "concrete" else (150, 150, 145))
        f = world / "houses" / d.name / ("near.glb" if far < 500 else "far.glb")
        if f.exists():
            for name, t, c in glb(f):
                put(t, plain(name) if c is None else np.clip(c, 0, 1) ** (1 / 2.2) * 255, True)
        f = world / "houses" / d.name / "instances.bin"
        if f.exists() and far < 300:  # of the small parts only the posts of canopies: without them the roofs seem to float
            r = np.frombuffer(f.read_bytes(), np.dtype("<f4,<f4,<f4,<i2,u1,u1,<u2,<u2,<u2,u1,u1,V8"))
            kit = {q["name"]: q["id"] for q in json.loads((world / "houses/kit/kit.json").read_text())["parts"]}
            r = r[r["f4"] == kit["post"]]
            if len(r):
                k = np.array([(-1, 0, -1), (1, 0, -1), (1, 0, 1), (-1, 0, 1)], float) / 2
                box = np.array([v for i in range(4) for v in ([k[i], k[(i + 1) % 4], k[i] + [0, 1, 0]], [k[(i + 1) % 4], k[(i + 1) % 4] + [0, 1, 0], k[i] + [0, 1, 0]])])
                size = np.stack([r["f6"], r["f7"], r["f8"]], 1) / 1000
                put((box[None] * size[:, None, None] + np.stack([r["f0"], r["f1"], r["f2"]], 1)[:, None, None]).reshape(-1, 3, 3), (120, 118, 112))
        f = d / "trees.bin"
        if f.exists() and far < 900:
            n = struct.unpack_from("<I", f.read_bytes())[0]
            r = np.frombuffer(f.read_bytes(), np.dtype("<u2,<u2,<f4,<u2,<u2,u1,u1,u1,u1"), offset=4, count=n)
            if blob is None:
                a = np.linspace(0, 2 * np.pi, 9)[:-1]
                ring = np.stack([np.cos(a), np.zeros(8), np.sin(a)], 1)
                blob = np.array([[ring[i], ring[(i + 1) % 8], p] for i in range(8) for p in ((0, 1, 0), (0, -1, 0))])
                stem = np.array([v for i in range(4) for v in ([ring[2 * i], ring[(2 * i + 2) % 8], ring[2 * i] + [0, 1, 0]], [ring[(2 * i + 2) % 8], ring[(2 * i + 2) % 8] + [0, 1, 0], ring[2 * i] + [0, 1, 0]])])
            x, z, y, hh, rr = x0 + r["f0"] / 100, z0 + r["f1"] / 100, r["f2"], r["f3"] / 100, r["f4"] / 100
            mid = np.stack([x, y + hh * 0.62, z], 1)[:, None, None]
            put((blob[None] * np.stack([rr, hh * 0.38, rr], 1)[:, None, None] + mid).reshape(-1, 3, 3), (70, 95, 48))
            put((stem[None] * np.stack([np.full(n, 0.18), hh * 0.5, np.full(n, 0.18)], 1)[:, None, None] + np.stack([x, y, z], 1)[:, None, None]).reshape(-1, 3, 3), (95, 80, 65))
    return np.concatenate(tris).astype(np.float32), np.concatenate(cols), np.concatenate(houses), np.array(cuts, float).reshape(-1, 8)


def shoot(world, eye, to, out, up=1.7, y=None, fov=70, size=(1280, 720), reach=2500, look=None):
    T, C, house, cuts = load(world, eye, reach)
    o = np.array([eye[0], 0, eye[1]])
    T = T - o.astype(np.float32)
    sc = EmbreeScene()
    TriangleMesh(sc, T.astype(np.float32))
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]).astype(float)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)

    def cast(p, d):
        r = sc.run(p.astype(np.float32), d.astype(np.float32), output=1)
        k, t = r["primID"].astype(int), r["tfar"].astype(float).copy()
        i = np.flatnonzero((k >= 0) & house[k]) if len(cuts) else []
        for _ in range(12):  # through the passages, as src/world/passages.ts draws them
            if not len(i):
                break
            q = p[i] + d[i] * t[i, None] + o
            gone = np.zeros(len(i), bool)
            for x, z, ux, uz, a, b, y0, y1 in cuts:
                e = q[:, [0, 2]] - [x, z]
                gone |= (np.abs(e @ [ux, uz]) < a) & (np.abs(e @ [-uz, ux]) < b) & (q[:, 1] > y0) & (q[:, 1] < y1)
            i = i[gone]
            if not len(i):
                break
            r = sc.run((p[i] + d[i] * (t[i, None] + 0.02)).astype(np.float32), d[i].astype(np.float32), output=1)
            k[i], t[i] = r["primID"], t[i] + 0.02 + r["tfar"]
            i = i[(k[i] >= 0) & house[k[i]]]
        return k, t
    if y is None:
        y = 300.0
    k, t = cast(np.array([[0.0, y, 0.0]]), np.array([[0.0, -1.0, 0.0]]))
    ey = y - float(t[0]) + up
    print(f"eye at {ey:.2f}, {len(T)} triangles")
    v = np.array([to[0] - eye[0], (look - ey) if look is not None else 0.0, to[1] - eye[1]])
    v /= np.linalg.norm(v)
    r = np.cross(v, [0, 1, 0])
    r /= np.linalg.norm(r)
    u = np.cross(r, v)
    w, h = size
    f = np.tan(np.radians(fov) / 2)
    X, Y = np.meshgrid((np.arange(w) + 0.5) / w * 2 - 1, 1 - (np.arange(h) + 0.5) / h * 2)
    d = (v + X[..., None] * f * r + Y[..., None] * f * h / w * u).reshape(-1, 3)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    p = np.broadcast_to([0, ey, 0], d.shape).copy()
    k, t = cast(p, d)
    hit = k >= 0
    img = np.array([190, 208, 225]) - np.clip(d[:, 1:2], 0, 1) * [70, 45, 10]
    sun = np.array([0.45, 0.72, 0.53])
    sun /= np.linalg.norm(sun)
    q = p[hit] + d[hit] * t[hit, None]
    n = N[k[hit]]
    n = np.where((n * d[hit]).sum(1, keepdims=True) > 0, -n, n)
    q2 = q + n * 0.03
    s = cast(q2, np.broadcast_to(sun, q2.shape).copy())[0] < 0
    roof = cast(q2, np.broadcast_to([0.05, 1.0, 0.03], q2.shape).copy())  # a lid close overhead: a tunnel, lit by its lamps
    lid = (roof[0] >= 0) & (roof[1] < 7)
    light = 0.62 + 0.12 * n[:, 1] + 0.55 * np.clip(n @ sun, 0, 1) * s + 0.05 * lid + 0.05 * n[:, 0]
    c = np.clip(C[k[hit]] * light[:, None] * 1.1, 0, 255)
    fog = 1 - np.exp(-t[hit] / 2500)
    img[hit] = c * (1 - fog[:, None]) + np.array([190, 208, 225]) * fog[:, None]
    Image.fromarray(np.clip(img, 0, 255).astype("u1").reshape(h, w, 3)).save(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--eye", type=float, nargs=2, required=True)
    ap.add_argument("--to", type=float, nargs=2, required=True)
    ap.add_argument("--up", type=float, default=1.7)
    ap.add_argument("--y", type=float, help="look for the floor below this height (default: from the sky)")
    ap.add_argument("--look", type=float, help="height looked at (default: level)")
    ap.add_argument("--fov", type=float, default=70)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    shoot(a.world, a.eye, a.to, a.out, a.up, a.y, a.fov, look=a.look)
