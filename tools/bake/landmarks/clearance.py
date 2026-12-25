# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely"]
# ///
"""Does a road, tunnel, rail or path of a finished world pass under or through a landmark? Before a model is laid in.

  uv run clearance.py --world W --landmark FOLDER [--without ID ...]

Boxes of a car (2 m wide, 1.6 m high) and a bus (2.55 m, 3.2 m) go along the middle of every way near the model, on the way's own floor
(the lowest floor of a tunnel, else the terrain or the deck). For the model's collision and its drawn triangles: the free height
over the bus's width and the free room to the side of the middle line, below 3.2 m. The same for the world as it is, as comparison."""
import argparse
import json
import struct
from pathlib import Path

import numpy as np
from shapely import contains_xy, distance, line_locate_point
from shapely import points as points2
from shapely.geometry import LineString, MultiPoint

CARS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "busway"}


def read_col(f):
    b = Path(f).read_bytes()
    v, t = struct.unpack("<II", b[:8])
    return np.frombuffer(b, "<f4", v * 3, 8).reshape(-1, 3).astype(float)[np.frombuffer(b, "<u4", t * 3, 8 + v * 12).reshape(-1, 3)]


def read_glb(f, anchor):
    b = Path(f).read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    d, body, out = json.loads(b[20:20 + n]), b[28 + n:], []
    size = {5126: ("<f4", 1), 5123: ("<u2", 65535), 5122: ("<i2", 32767), 5125: ("<u4", 1)}

    def acc(i):
        a = d["accessors"][i]
        v = d["bufferViews"][a["bufferView"]]
        t, _ = size[a["componentType"]]
        k = {"SCALAR": 1, "VEC3": 3, "VEC2": 2, "VEC4": 4}[a["type"]]
        w = np.dtype(t).itemsize * k
        s = v.get("byteStride", w)
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        q = np.lib.stride_tricks.as_strided(np.frombuffer(body, "u1", offset=o), (a["count"], w), (s, 1)) if s != w else np.frombuffer(body, "u1", a["count"] * w, o).reshape(-1, w)
        q = np.frombuffer(q.tobytes(), t).reshape(a["count"], k).astype(float)
        return q / size[a["componentType"]][1] if a.get("normalized") else q
    for node in d["nodes"]:
        if "mesh" not in node:
            continue
        for p in d["meshes"][node["mesh"]]["primitives"]:
            P = acc(p["attributes"]["POSITION"]) * node.get("scale", [1, 1, 1]) + node.get("translation", [0, 0, 0]) + anchor
            out.append(P[acc(p["indices"]).astype(int).reshape(-1, 3)])
    return np.vstack(out)


def points(T, top, step=.12):
    """Points spread over triangles, no further apart than step along both sides."""
    out = []
    for a, b, c in T:
        n = max(1, int(np.ceil(max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / step)))
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1))
        k = i + j <= n
        q = a + (b - a) * (i[k] / n)[:, None] + (c - a) * (j[k] / n)[:, None]
        out.append(q[q[:, 1] < top])
    return np.vstack(out) if out else np.zeros((0, 3))


def plumb(T, x, z):
    A, B, C = T[:, 0], T[:, 1], T[:, 2]
    d = (B[:, 2] - C[:, 2]) * (A[:, 0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (A[:, 2] - C[:, 2])
    ok = np.abs(d) > 1e-6
    d = np.where(ok, d, 1)
    u = ((B[:, 2] - C[:, 2]) * (x - C[:, 0]) + (C[:, 0] - B[:, 0]) * (z - C[:, 2])) / d
    w = ((C[:, 2] - A[:, 2]) * (x - C[:, 0]) + (A[:, 0] - C[:, 0]) * (z - C[:, 2])) / d
    k = ok & (u >= 0) & (w >= 0) & (u + w <= 1)
    return np.sort((u * A[:, 1] + w * B[:, 1] + (1 - u - w) * C[:, 1])[k])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--landmark", type=Path, required=True)
    a = ap.parse_args()
    man = json.loads((a.landmark / "manifest.json").read_text())
    at = np.array(man["anchor"])
    solid = np.vstack([read_col(f) + at for f in sorted(a.landmark.glob("*collision.bin"))])
    drawn = read_glb(a.landmark / "near.glb", at)
    hull = MultiPoint(np.vstack([solid.reshape(-1, 3), drawn.reshape(-1, 3)])[:, [0, 2]]).convex_hull.buffer(3)
    x0, z0, x1, z1 = hull.bounds
    ids = {f"{i}_{j}" for i in range(int(x0 // 500), int(x1 // 500) + 1) for j in range(int(z0 // 500), int(z1 // 500) + 1)}
    W, H, ways = [], {}, {}
    for t in ids:
        d = a.world / "tiles" / t
        if not d.exists():
            continue
        q = read_col(d / "buildings_col.bin") if (d / "buildings_col.bin").exists() else np.zeros((0, 3, 3))
        W.append(q[(q[..., 0].min(1) < x1) & (q[..., 0].max(1) > x0) & (q[..., 2].min(1) < z1) & (q[..., 2].max(1) > z0)])
        H[t] = np.fromfile(d / "height.bin", "<f4").reshape(251, 251)
        data = json.loads((d / "data.json").read_text())
        for kind in ("roads", "rails"):
            for r in data[kind]:
                L = r.get("line") or r.get("pts") or r.get("points")
                L = list(zip(L[::2], L[1::2])) if isinstance(L[0], (int, float)) else [q[:2] for q in L]
                if len(L) > 1 and LineString(L).intersects(hull):
                    ways[r.get("id"), t] = (kind, r, LineString(L))
    W = np.vstack(W)

    def terrain(x, z):
        i, j = int(x // 500), int(z // 500)
        h, u, v = H[f"{i}_{j}"], x / 2 - i * 250, z / 2 - j * 250
        p, q = min(int(u), 249), min(int(v), 249)
        u, v = u - p, v - q
        return (h[q, p] * (1 - u) + h[q, p + 1] * u) * (1 - v) + (h[q + 1, p] * (1 - u) + h[q + 1, p + 1] * u) * v

    def floors(r, g, s):
        out = []
        for d in s:
            p = g.interpolate(d)
            y, q = terrain(p.x, p.y), plumb(W, p.x, p.y)
            if r.get("tunnel") or (r.get("layer") or 0) < 0:
                q = q[q < y + 3]
                y = q[0] if len(q) and q[0] < y else y
            elif r.get("bridge") or (r.get("layer") or 0) > 0:
                q = q[q > y + 2]
                y = q[0] if len(q) else y
            out.append(y)
        return np.array(out)

    top = max(float(h.max()) for h in H.values()) + 12
    low = lambda T: T[T[..., 1].min(1) < top]  # noqa: E731
    clouds = {"model solid": points(low(solid), top), "model drawn": points(low(drawn), top, .3), "world before": points(low(W), top, .25)}
    bad = 0
    for (rid, _t), (kind, r, g) in sorted(ways.items(), key=lambda k: str(k)):
        s = np.arange(0, g.length + .01, .5)
        s = s[[hull.contains(g.interpolate(d)) for d in s]]
        if not len(s):
            continue
        y = floors(r, g, s)
        name = r.get("class") or r.get("kind") or kind
        line = f"{rid} {name} {r.get('name') or ''}{' tunnel' if r.get('tunnel') else ''}{' bridge' if r.get('bridge') else ''} layer {r.get('layer') or 0}: "
        res = {}
        for what, P in clouds.items():
            near = P[contains_xy(g.buffer(4, cap_style="flat"), P[:, 0], P[:, 2])]
            over, side, where = 99.0, 99.0, None
            if len(near):
                q = points2(near[:, 0], near[:, 2])
                d, e = line_locate_point(g, q), distance(g, q)
                k = np.clip(np.searchsorted(s, d), 1, len(s) - 1) if len(s) > 1 else np.zeros(len(d), int)
                if len(s) > 1:
                    k = np.where(np.abs(s[k - 1] - d) < np.abs(s[k] - d), k - 1, k)
                v = near[:, 1] - y[k]
                ok = (np.abs(s[k] - d) <= .5) & (v > .35)
                up, low = ok & (e < 1.28), ok & (v < 3.2)
                if up.any():
                    m = np.flatnonzero(up)[np.argmin(v[up])]
                    over, where = float(v[m]), tuple(round(float(c), 1) for c in near[m])
                if low.any():
                    side = float(e[low].min())
            res[what] = (over, side, where)
        o, e, where = res["model solid"]
        o2, e2, _ = res["model drawn"]
        car = min(o, o2) > 1.6 or min(e, e2) > 1.0
        bus = min(o, o2) > 3.2 or min(e, e2) > 1.28
        if min(o, o2, 9) < 9 or min(e, e2) < 9:
            tell = lambda v: "none" if v > 90 else f"{v:.1f} m"  # noqa: E731
            say = "FREE" if car and bus else "car free, BUS STUCK" if car else "BLOCKED"
            if name.removesuffix("_link") in CARS and say != "FREE" or kind == "rails" and say != "FREE":
                bad += 1
            print(f"{line}{say}; above the lane: solid {tell(o)}, drawn {tell(o2)}; beside the middle line below 3.2 m: solid {tell(e)}, drawn {tell(e2)}; the world before: above {tell(res['world before'][0])}, beside {tell(res['world before'][1])}{f'  at {where}' if say != 'FREE' and where else ''}")
    print(f"{man['name']}: {len(ways)} ways near, {bad} roads or tracks not free")


if __name__ == "__main__":
    main()
