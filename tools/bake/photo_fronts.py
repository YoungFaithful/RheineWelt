# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy", "pillow", "pyproj", "shapely>=2"]
# ///
"""Photo fronts for the far level of a tile's houses (switch `photoFronts`, docs/dev/photo-fronts.md).

    uv run tools/bake/photo_fronts.py --tile=-13_-17 --world public/world-full --city <folder> --out public/photo-fronts

Looks from every wall of `houses/<tile>/far.glb` at the city's textured 3D model and writes what it sees:
    <tile>.webp   one picture of all walls, 25 cm a pixel (`--pixel`); alpha 0 = no photo here. Not the photo's own colours but its
                  pattern: how much lighter or darker, warmer or colder than the wall round it, half of it, so that 0.5
                  (linear) is the wall itself. The game lays it on the colour the house wears there
    <tile>.bin    for every corner of far.glb, in its order, four int16: across and down in eighths of a pixel,
                  centimetres above the lower edge of the wall's piece of the picture, 2 (0 = this wall has no photo)
    index.json    the tiles there are
    <tile>.pieces.json   where each piece lies, for --find; the game does not read it

Never in the picture: the lowest 5 m above the ground in front of the wall (people, cars, shop signs), and the
places of `--paint`: lettering, logos and posters, found by eye. A list of [x, y, z, x, y, z], two opposite corners on the
wall in world metres. `--find x0,y0,x1,y1` turns a rectangle seen in the picture into such a place.

`--city`: the finest tiles of the city model (glTF, one per 200 m) under files/, and all-leaves.json, which says where
each lies. Source: Landeshauptstadt Düsseldorf, Vermessungs- und Katasteramt, dl-de/zero-2-0.
"""
import argparse
import io
import json
import math
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, gaussian_filter, percentile_filter, uniform_filter
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

ORIGIN_E, ORIGIN_N, TILE = 351000, 5669000, 500
PIXEL = 0.25  # metres; a window needs four of them to look like one
FINE = 2  # looks per pixel and direction: the city's pictures have 11 cm
FREE = 5.0  # metres above the ground without a photo
WIDTH = 4096  # the most a corner can name: eighths of a pixel in 16 bits
GAP = 8  # pixels around each piece, filled with its edge: smaller copies of the picture must not mix two walls
TINT = 0.5  # how far a house goes from the game's colour to that of its sunlit fronts in the photo
TINT_MOST = 1.3  # and at most by this factor
FILL = 1.5  # metres a gap in the photo is filled from its rim
LEAST = 0.6  # share of a wall that must be seen
# The gate: a front keeps its plain look unless its photo is good enough
SHARP = 0.56  # how much of a strong edge happens within 25 cm, across and up, the worse of the two: 1 = hard, 0.3 = drawn out over a metre
DENSE = 6.0  # pixels of the source per metre on the wall, in the direction with fewer
DENSE_SHARE = 0.75  # on this share of the front
CLEAR = 0.87  # share of the front seen, without trees and gaps
STRONG = 0.7  # differences over 1 m in stops of light: less is a blank or foggy front, there the drawn windows are better
SMALL = 10.0  # square metres: too little to be judged
REACH = (1.5, -1.0)  # metres: from here outside the wall to there inside, the city's wall is looked for
DTYPE = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
PARTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def open_glb(path):
    raw = path.read_bytes()
    n = struct.unpack("<I", raw[12:16])[0]
    return json.loads(raw[20:20 + n]), raw[28 + n:]


def numbers(g, data, i):
    a = g["accessors"][i]
    v = g["bufferViews"][a["bufferView"]]
    d, c = np.dtype(DTYPE[a["componentType"]]), PARTS[a["type"]]
    step = v.get("byteStride") or d.itemsize * c
    return np.ndarray((a["count"], c), d, data, v.get("byteOffset", 0) + a.get("byteOffset", 0), (step, d.itemsize)).copy()


def city_model(folder, box):
    """Triangles, their corners in the pictures and the pictures of the city model inside [x0, z0, x1, z1]."""
    to_deg = Transformer.from_crs(25832, 4326, always_xy=True)
    to_geo = Transformer.from_crs(4978, 4979, always_xy=True)
    to_utm = Transformer.from_crs(4326, 25832, always_xy=True)
    lon, lat = to_deg.transform([ORIGIN_E + box[k] for k in (0, 2, 0, 2)], [ORIGIN_N - box[k] for k in (1, 1, 3, 3)])
    P, UV, which, pictures, missing = [], [], [], [], []
    for leaf in json.loads((folder / "all-leaves.json").read_text()):
        w, s, e, n = (math.degrees(v) for v in leaf["region"][:4])
        if e < min(lon) or w > max(lon) or n < min(lat) or s > max(lat):
            continue
        path = folder / "files" / "/".join(leaf["url"].split("/")[-3:])
        if not path.exists():
            missing.append(path.name)
            continue
        g, data = open_glb(path)
        place = np.eye(4)
        for m in leaf["M"]:
            place = place @ np.array(m).reshape(4, 4).T
        seen = {}
        for node in g["nodes"]:
            if "mesh" not in node:
                continue
            own = np.array(node.get("matrix", np.eye(4).ravel())).reshape(4, 4).T
            for p in g["meshes"][node["mesh"]]["primitives"]:
                tex = g["materials"][p["material"]]["pbrMetallicRoughness"].get("baseColorTexture")
                v = numbers(g, data, p["attributes"]["POSITION"]).astype(float)
                v = (own @ np.c_[v, np.ones(len(v))].T).T
                v = (place @ np.c_[v[:, 0], -v[:, 2], v[:, 1], v[:, 3]].T).T  # glTF has y up
                a, b, h = to_geo.transform(*v.T[:3])
                e_, n_ = to_utm.transform(a, b)
                corner = numbers(g, data, p["indices"]).ravel() if "indices" in p else np.arange(len(v))
                P.append(np.c_[e_ - ORIGIN_E, h, ORIGIN_N - n_][corner].reshape(-1, 3, 3))
                k = -1
                uv = np.zeros((len(corner), 2))
                if tex:
                    src = g["textures"][tex["index"]]["source"]
                    if src not in seen:
                        view = g["bufferViews"][g["images"][src]["bufferView"]]
                        at = view.get("byteOffset", 0)
                        seen[src] = len(pictures)
                        pictures.append(np.asarray(Image.open(io.BytesIO(data[at:at + view["byteLength"]])).convert("RGB")))
                    k = seen[src]
                    uv = numbers(g, data, p["attributes"]["TEXCOORD_0"])[corner]
                UV.append(uv.reshape(-1, 3, 2))
                which.append(np.full(len(corner) // 3, k))
    return np.concatenate(P), np.concatenate(UV), np.concatenate(which), pictures, missing


class Ground:
    def __init__(self, world):
        self.world, self.known = world, {}

    def __call__(self, x, z):
        i, j = np.floor(x / TILE).astype(int), np.floor(z / TILE).astype(int)
        out = np.zeros(len(x))
        for a, b in set(zip(i.tolist(), j.tolist())):
            if (a, b) not in self.known:
                f = self.world / f"tiles/{a}_{b}/height.bin"
                self.known[a, b] = np.fromfile(f, np.float32).reshape(251, 251) if f.exists() else np.zeros((251, 251), np.float32)
            m = (i == a) & (j == b)
            out[m] = self.known[a, b][np.clip(((z[m] - b * TILE) / 2).round().astype(int), 0, 250), np.clip(((x[m] - a * TILE) / 2).round().astype(int), 0, 250)]
        return out


class Solid:
    """Triangles to look at from one side. All looks at a wall are parallel, so each wall gets a small depth picture and no rays."""

    def __init__(self, tris):
        self.tris, self.lo, self.hi = tris, tris.min(1), tris.max(1)

    def near(self, lo, hi):
        return np.flatnonzero(((self.lo <= hi) & (self.hi >= lo)).all(1))

    def nearest(self, along, N, s0, top, w, h, step, front, back):
        """Looks along -N at w x h points, `step` apart, from the corner (s0, top): which triangle is met first between the
        planes `front` and `back` (metres along N), -1 = none, and where in it (weights of its three corners)."""
        tri, weights, depth = np.full(w * h, -1), np.zeros((w * h, 3)), np.full(w * h, -np.inf)
        rim = np.array([along * s + N * d + [0, y, 0] for s in (s0, s0 + w * step) for d in (front, back) for y in (top, top - h * step)])
        ids = self.near(rim.min(0), rim.max(0))
        q = self.tris[ids].astype(float)
        # in steps from the corner: across, down, and the distance along N
        x, y, d = (q @ along - s0) / step - 0.5, (top - q[:, :, 1]) / step - 0.5, q @ N
        turn = (x[:, 1] - x[:, 0]) * (y[:, 2] - y[:, 0]) - (x[:, 2] - x[:, 0]) * (y[:, 1] - y[:, 0])
        x0, x1 = np.maximum(np.ceil(x.min(1)), 0).astype(int), np.minimum(np.floor(x.max(1)), w - 1).astype(int)
        y0, y1 = np.maximum(np.ceil(y.min(1)), 0).astype(int), np.minimum(np.floor(y.max(1)), h - 1).astype(int)
        use = np.flatnonzero((np.abs(turn) > 1e-9) & (x1 >= x0) & (y1 >= y0) & (d.max(1) >= back) & (d.min(1) <= front))
        count = (x1 - x0 + 1)[use] * (y1 - y0 + 1)[use]
        for part in np.split(use, np.flatnonzero(np.diff(np.cumsum(count) // 2_000_000)) + 1):  # so many points at a time
            wide = (x1 - x0 + 1)[part]
            count = wide * (y1 - y0 + 1)[part]
            t = np.repeat(part, count)
            k = np.arange(len(t)) - np.repeat(np.cumsum(count) - count, count)
            u, v = x0[t] + k % np.repeat(wide, count), y0[t] + k // np.repeat(wide, count)
            b = ((u - x[t, 0]) * (y[t, 2] - y[t, 0]) - (x[t, 2] - x[t, 0]) * (v - y[t, 0])) / turn[t]
            c = ((x[t, 1] - x[t, 0]) * (v - y[t, 0]) - (u - x[t, 0]) * (y[t, 1] - y[t, 0])) / turn[t]
            a = 1 - b - c
            far = a * d[t, 0] + b * d[t, 1] + c * d[t, 2]
            at = v * w + u
            m = np.flatnonzero((a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6) & (far <= front) & (far >= back) & (far > depth[at]))
            m = m[np.argsort(far[m], kind="stable")]  # the nearest is written last and stays
            tri[at[m]], depth[at[m]] = ids[t[m]], far[m]
            weights[at[m]] = np.c_[a[m], b[m], c[m]]
        return tri, weights

    def highest(self, x, z):
        """The greatest height over each point of the ground, -inf = nothing there."""
        out = np.full(len(x), -np.inf)
        q = self.tris[self.near([x.min(), -np.inf, z.min()], [x.max(), np.inf, z.max()])].astype(float)
        e, f = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]
        turn = e[:, 0] * f[:, 2] - f[:, 0] * e[:, 2]
        for t in np.flatnonzero(np.abs(turn) > 1e-9):
            u, v = x - q[t, 0, 0], z - q[t, 0, 2]
            b, c = (u * f[t, 2] - f[t, 0] * v) / turn[t], (e[t, 0] * v - u * e[t, 2]) / turn[t]
            m = (b >= -1e-6) & (c >= -1e-6) & (b + c <= 1 + 1e-6)
            out[m] = np.maximum(out[m], q[t, 0, 1] + b[m] * e[t, 1] + c[m] * f[t, 1])
        return out


def fronts(P, I, n, label):
    """A wall and each of its windows are faces of their own: joins those that lie in one plane and touch. Lists of triangles."""
    names, label = np.unique(label, return_inverse=True)
    first = np.array([np.flatnonzero(label == c)[0] for c in range(len(names))])
    N = n[first] * [1, 0, 1]
    N /= np.linalg.norm(N, axis=1)[:, None]
    along = np.c_[-N[:, 2], np.zeros(len(N)), N[:, 0]]
    lo, hi = np.full((len(N), 2), np.inf), np.full((len(N), 2), -np.inf)
    corner = P[I]
    for q in range(3):
        at = np.c_[(corner[:, q] * along[label]).sum(1), corner[:, q, 1]]
        np.minimum.at(lo, label, at)
        np.maximum.at(hi, label, at)
    middle = corner[first].mean(1)
    pairs = []
    for c in range(len(N)):
        near = np.flatnonzero((N @ N[c] > 0.9995) & (np.abs((middle - middle[c]) @ N[c]) < 0.3))
        near = near[near > c]
        # both seen along the wall of the first
        d = (middle[near] - middle[c]) @ along[c]
        half, mine = (hi[near, 0] - lo[near, 0]) / 2, (hi[c, 0] - lo[c, 0]) / 2
        mid = (lo[near, 0] + hi[near, 0]) / 2 - (middle[near] * along[near]).sum(1)
        own = (lo[c, 0] + hi[c, 0]) / 2 - middle[c] @ along[c]
        touch = (np.abs(d + mid - own) < half + mine + 0.1) & (lo[near, 1] < hi[c, 1] + 0.1) & (hi[near, 1] > lo[c, 1] - 0.1)
        pairs += [(c, q) for q in near[touch]]
    a, b = np.array(pairs, int).reshape(-1, 2).T
    _, front = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (len(N), len(N))), directed=False)
    front = front[label]
    return [np.flatnonzero(front == c) for c in range(front.max() + 1)] if len(front) else []


LUMA = np.array([0.2126, 0.7152, 0.0722])


def quality(looks, front, density):
    """How good the photo of one front is: looks 12.5 cm apart (rows, columns, light and seen), the front's place in them, pixels of the source per metre."""
    ys, xs = np.nonzero(front)
    cut = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    c, want, dense = looks[cut], front[cut], density[cut]
    on = (c[:, :, 3] > 0) & want
    raw = c[:, :, :3] ** (1 / 2.2)
    leaf = uniform_filter(((raw[:, :, 1] > raw[:, :, 0]) & (raw[:, :, 1] > 1.1 * raw[:, :, 2]) & on).astype(float), 9) > 0.4
    good = on & ~leaf
    light = np.log2(c[:, :, :3] @ LUMA + 0.004)
    m = round(0.125 / (PIXEL / FINE))  # looks per 12.5 cm

    def steps(axis, k):
        def pair(q):
            return np.take(q, range(k, q.shape[axis]), axis), np.take(q, range(max(0, q.shape[axis] - k)), axis)

        (a, a0), (b, b0) = pair(light), pair(good)
        d = np.abs(a - a0)[b & b0]
        return (float(np.percentile(d, 95)), float((d**2).mean() ** 0.5)) if len(d) > 50 else (0.0, 0.0)

    out = {}
    for name, axis in (("across", 1), ("up", 0)):
        near, far = steps(axis, 2 * m), steps(axis, 8 * m)
        out[name], out[f"{name}1m"] = round(near[0] / max(far[0], 1e-3), 2), round(far[1], 2)
    size = (PIXEL / FINE) ** 2
    out.update(m2=round(float(want.sum() * size), 1), clear=round(float(good.sum() / want.sum()), 2), dense=round(float((dense[on] >= DENSE).mean()), 2) if on.any() else 0.0)
    out["why"] = [n for n, bad in (("small", out["m2"] < SMALL), ("hidden", out["clear"] < CLEAR), ("few pixels", out["dense"] < DENSE_SHARE), ("smeared", min(out["across"], out["up"]) < SHARP), ("blank", max(out["across1m"], out["up1m"]) < STRONG)) if bad]
    return out


def level(pieces, ids):
    """Takes the light of the day of the photos out: each `rgb` becomes the pattern on the wall. Numbers per front, before and after."""
    fronts, by_turn = [], {}
    for p in pieces:
        for n in np.unique(p["house"][p["alpha"]]):
            on = p["alpha"] & (p["house"] == n)
            if on.sum() * PIXEL * PIXEL < 3:
                continue
            c = p["rgb"][on]
            light = c @ LUMA
            wall = c[(light >= np.percentile(light, 50)) & (light <= np.percentile(light, 90))].mean(0)
            f = dict(p=p, n=int(n), on=on, wall=wall, light=float(wall @ LUMA), cast=float(wall[2] / max(wall[0], 1e-3)), before=c.mean(0))
            fronts.append(f)
            by_turn.setdefault(p["turn"] // 6, []).append(f["light"])
    usual = {k: float(np.median(v)) for k, v in by_turn.items()}
    # the colour of a house, from its sunlit fronts; how bright the photos are against the game's colours, from all of these
    sunny = [f for f in fronts if f["light"] > 0.3 and f["cast"] < 1.05 and f["on"].sum() * PIXEL * PIXEL > 15]
    for f in sunny:
        f["plain"] = np.median(f["p"]["plain"][f["on"]], 0)
    scale = float(np.median([f["light"] / max(f["plain"] @ LUMA, 0.02) for f in sunny])) if sunny else 1.0
    tint = {}
    for n in {f["n"] for f in sunny} - {-1}:
        mine = [f for f in sunny if f["n"] == n]
        ratio = np.mean([f["wall"] / scale / np.maximum(f["plain"], 0.02) for f in mine], 0)
        tint[n] = np.clip(ratio ** TINT, 1 / TINT_MOST, TINT_MOST)
    out = {id(p): np.full(p["rgb"].shape, 0.5) for p in pieces}
    rows = []
    for f in fronts:
        p, on = f["p"], f["on"]
        ys, xs = np.nonzero(on)
        cut = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
        m, c = on[cut], p["rgb"][cut]
        near = distance_transform_edt(~m, return_distances=False, return_indices=True)
        c = c[tuple(near)]
        # the wall round each pixel, in the light it had: 5 m wide, so shade that falls on a front goes and its windows stay
        light = np.log(np.maximum(c @ LUMA, 1e-3))
        close = np.exp(-(((light - percentile_filter(light, 65, round(5.5 / PIXEL), mode="nearest")) / 0.35) ** 2)) + 1e-3
        spread = lambda v: gaussian_filter(v, 2 / PIXEL, mode="nearest")  # noqa: E731
        round_it = np.dstack([spread(c[:, :, q] * close) for q in range(3)]) / spread(close)[:, :, None]
        # glass and dark stone stay dark: no wall counts as darker than half of what fronts of this side have
        lum = round_it @ LUMA
        # its hue from farther round and from the whole front: a red awning must not turn the wall beside it green
        wide = np.dstack([gaussian_filter(c[:, :, q] * close, 6 / PIXEL, mode="nearest") for q in range(3)])
        hue = wide / np.maximum(wide @ LUMA, 1e-6)[:, :, None] * 0.5 + f["wall"] / max(f["light"], 1e-3) * 0.5
        round_it = hue / (hue @ LUMA)[:, :, None] * lum[:, :, None]
        round_it *= (np.maximum(lum, 0.5 * usual[p["turn"] // 6]) / np.maximum(lum, 1e-3))[:, :, None]
        d = c / np.maximum(round_it, 1e-3)
        grey = (d @ LUMA)[:, :, None]
        d = grey + (d - grey) * np.clip(grey, 0.3, 1)  # dark panes mirror the sky: less of its colour
        d = np.clip(d * tint.get(f["n"], 1.0), 0, 2)
        out[id(p)][cut][m] = d[m] / 2
        shown = (d * p["plain"][cut])[m].mean(0)
        x, y = (p["corner"] + p["along"] * (xs.mean() * PIXEL))[[0, 2]].tolist()
        rows.append(dict(house=ids[f["n"]] if f["n"] >= 0 else None, m2=int(on.sum() * PIXEL * PIXEL), at=[round(x), round(y)], tinted=f["n"] in tint, before=[round(float(v), 3) for v in f["before"]], cast_before=round(f["cast"], 2), after=[round(float(v), 3) for v in shown], cast_after=round(float(shown[2] / max(shown[0], 1e-3)), 2), plain=[round(float(v), 3) for v in np.median(p["plain"][on], 0)]))
    for p in pieces:
        p["rgb"] = out[id(p)]
        near = distance_transform_edt(~p["alpha"], return_distances=False, return_indices=True) if p["alpha"].any() else None
        if near is not None:
            p["rgb"] = p["rgb"][tuple(near)]
    return rows


def main():
    global PIXEL, FINE
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tile", required=True)
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--city", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--paint", type=Path, help="places with lettering, painted over")
    ap.add_argument("--find", action="append", default=[], help="a rectangle of the last picture, in pixels: prints its place")
    ap.add_argument("--all", action="store_true", help="no gate: every front that is seen")
    ap.add_argument("--looks", type=Path, help="a sheet of fronts with their numbers, to set the gate by eye")
    ap.add_argument("--pixel", type=float, default=PIXEL, help="metres a pixel of the result")
    o = ap.parse_args()
    PIXEL, FINE = o.pixel, round(FINE * o.pixel / PIXEL)
    if o.find:
        for text in o.find:
            x0, y0, x1, y1 = map(float, text.split(","))
            for q in json.loads((o.out / f"{o.tile}.pieces.json").read_text()):
                (px, py), (w, h) = q["place"], q["size"]
                if px <= (x0 + x1) / 2 < px + w and py <= (y0 + y1) / 2 < py + h:
                    a, c = np.array(q["along"]), np.array(q["corner"])
                    ends = [c + a * (x - px) * PIXEL - np.array([0, (y - py) * PIXEL, 0]) for x, y in ((x0, y0), (x1, y1))]
                    print(json.dumps([round(float(v), 1) for e in ends for v in e]) + ",")
        return
    paint = np.array(json.loads(o.paint.read_text()), float).reshape(-1, 2, 3) if o.paint else np.zeros((0, 2, 3))
    i, j = map(int, o.tile.split("_"))
    far_path = o.world / f"houses/{o.tile}/far.glb"
    g, data = open_glb(far_path)
    meshes = []
    for node in g["nodes"]:
        if "mesh" not in node:
            continue
        m = g["meshes"][node["mesh"]]
        p = m["primitives"][0]
        P = numbers(g, data, p["attributes"]["POSITION"]) * np.array(node.get("scale", (1, 1, 1))) + np.array(node.get("translation", (0, 0, 0)))
        meshes.append((node.get("name", m["name"]), P, numbers(g, data, p["indices"]).reshape(-1, 3).astype(int), numbers(g, data, p["attributes"]["COLOR_0"])[:, :3] / 255.0))
    every = np.concatenate([P for _, P, _, _ in meshes])
    box = [every[:, 0].min() - 5, every[:, 2].min() - 5, every[:, 0].max() + 5, every[:, 2].max() + 5]
    tris, uvs, which, pictures, missing = city_model(o.city, box)
    print(f"city model: {len(tris)} triangles, {len(pictures)} pictures, tiles not there: {missing}")
    e1, e2 = tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]
    l1 = np.maximum(np.linalg.norm(e1, axis=1), 1e-6)
    ax = e1 / l1[:, None]
    px = (e2 * ax).sum(1)
    py = np.maximum(np.linalg.norm(e2 - ax * px[:, None], axis=1), 1e-6)
    size = np.array([(q.shape[1], q.shape[0]) for q in pictures] + [(1, 1)])[which]
    d1, d2 = (uvs[:, 1] - uvs[:, 0]) * size, (uvs[:, 2] - uvs[:, 0]) * size
    jac = np.stack([d1 / l1[:, None], (d2 - d1 * (px / l1)[:, None]) / py[:, None]], -1)
    density = np.linalg.svd(jac, compute_uv=False)[:, 1]
    city, normals = Solid(tris), np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1), 1e-9)[:, None]
    ground = Ground(o.world)
    # roofs of the game's houses, here and next door: a wall below one is not seen
    lids = []
    for a in (i - 1, i, i + 1):
        for b in (j - 1, j, j + 1):
            f = o.world / f"houses/{a}_{b}/far.glb"
            if not f.exists():
                continue
            h, d = open_glb(f)
            for node in h["nodes"]:
                if "mesh" not in node:
                    continue
                p = h["meshes"][node["mesh"]]["primitives"][0]
                P = numbers(h, d, p["attributes"]["POSITION"]) * np.array(node["scale"]) + np.array(node["translation"])
                t = P[numbers(h, d, p["indices"]).reshape(-1, 3).astype(int)]
                n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
                lids.append(t[np.abs(n[:, 1]) > 0.3 * np.linalg.norm(n, axis=1)])
    lids = Solid(np.concatenate(lids))

    outlines = [(b["id"], Polygon(np.array(b["ring"]).reshape(-1, 2)).buffer(0)) for b in json.loads((o.world / f"tiles/{o.tile}/data.json").read_text())["buildings"] if len(b["ring"]) >= 6]
    ids = sorted({n for n, _ in outlines})
    tree = STRtree([q for _, q in outlines])

    def house_at(x, z):
        hit = [q for q in tree.query(Point(x, z)) if outlines[q][1].contains(Point(x, z))]
        return ids.index(outlines[hit[0]][0]) if hit else -1

    gate, looks = [], []
    corners = [np.zeros((len(P), 4), np.int16) for _, P, _, _ in meshes]
    pieces = []  # picture, alpha, mesh, corners, their place in it in metres
    stat = dict(tile=o.tile, walls_m2=0.0, open_above_5m_m2=0.0, with_photo_m2=0.0, too_little_seen_m2=0.0, painted_over=0)
    for k, (_, P, I, C) in enumerate(meshes):
        n = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
        a = np.linalg.norm(n, axis=1)
        wall = (np.abs(n[:, 1]) < 0.1 * a) & (a > 1e-4)
        I, n, a = I[wall], n[wall] / a[wall][:, None], a[wall] / 2
        stat["walls_m2"] += float(a.sum())
        _, label = connected_components(coo_matrix((np.ones(len(I) * 2), (np.r_[I[:, 0], I[:, 0]], np.r_[I[:, 1], I[:, 2]])), (len(P), len(P))), directed=False)
        for t in fronts(P, I, n, label[I[:, 0]]):
            if a[t].sum() < 4 or (n[t] @ n[t[0]]).min() < 0.99:
                continue
            N = n[t[0]] * [1, 0, 1]
            N /= np.linalg.norm(N)
            along = np.array([-N[2], 0, N[0]])
            v = np.unique(I[t])
            s, y = P[v] @ along, P[v][:, 1]
            off = float((P[v] @ N).mean())
            s0, s1, top = s.min(), s.max(), y.max()
            foot = ground(*[np.linspace((along * s0 + N * (off + 1))[q], (along * s1 + N * (off + 1))[q], 9) for q in (0, 2)])
            low = max(y.min(), foot.min() + FREE)
            if top - low < 1.0 or s1 - s0 < 1.0:
                continue
            w, h = math.ceil((s1 - s0) / PIXEL), math.ceil((top - low) / PIXEL)
            S, Y = np.meshgrid(s0 + (np.arange(w * FINE) + 0.5) * PIXEL / FINE, top - (np.arange(h * FINE) + 0.5) * PIXEL / FINE)
            S, Y = S.ravel(), Y.ravel()
            at = along * S[:, None] + N * off
            at[:, 1] = Y
            inside = np.zeros(len(S), bool)
            house, plain = np.full(len(S), -1), np.zeros((len(S), 3))
            for z_ in t:
                q = P[I[z_]]
                a_, b_ = q @ along, q[:, 1]
                e = [(S - a_[u]) * (b_[z] - b_[u]) - (Y - b_[u]) * (a_[z] - a_[u]) for u, z in ((0, 1), (1, 2), (2, 0))]
                here = np.all([x >= 0 for x in e], 0) | np.all([x <= 0 for x in e], 0)
                inside |= here
                m = q.mean(0) - N * 0.25
                house[here], plain[here] = house_at(m[0], m[2]), C[I[z_][0]]
            wanted = inside & (Y >= ground(at[:, 0] + N[0], at[:, 2] + N[2]) + FREE)
            if wanted.any():
                line = at[:w * FINE] + N * 0.4
                wanted &= Y >= np.tile(lids.highest(line[:, 0], line[:, 2]), h * FINE)
            size = PIXEL * PIXEL / FINE / FINE
            seen_m2 = wanted.sum() * size
            stat["open_above_5m_m2"] += float(seen_m2)
            if seen_m2 < 3:
                continue
            i_ = np.flatnonzero(wanted)
            tri, bary = (q[i_] for q in city.nearest(along, N, s0, top, w * FINE, h * FINE, PIXEL / FINE, off + REACH[0], off + REACH[1]))
            good = (tri >= 0) & (np.abs(normals[tri] @ N) > 0.85) & (which[tri] >= 0)
            i_, tri, bary = i_[good], tri[good], bary[good]
            if len(i_) < LEAST * wanted.sum():
                stat["too_little_seen_m2"] += float(seen_m2)
                continue
            uv = (uvs[tri] * bary[:, :, None]).sum(1)
            colour = np.zeros((len(tri), 3), np.uint8)
            for q in np.unique(which[tri]):
                m, pic = which[tri] == q, pictures[q]
                colour[m] = pic[np.clip((uv[m, 1] * pic.shape[0]).astype(int), 0, pic.shape[0] - 1), np.clip((uv[m, 0] * pic.shape[1]).astype(int), 0, pic.shape[1] - 1)]
            fine = np.zeros((len(S), 4))
            fine[i_] = np.c_[(colour / 255.0) ** 2.2, np.ones(len(i_))]
            looked, dots = fine.reshape(h * FINE, w * FINE, 4), np.zeros(len(S))
            dots[i_] = density[tri]
            wants, whose = wanted.reshape(h * FINE, w * FINE), house.reshape(h * FINE, w * FINE)
            passed = np.zeros_like(wants)
            for one in np.unique(whose[wants]):  # a wall can run over several houses
                front = wants & (whose == one)
                found = quality(looked, front, dots.reshape(front.shape))
                gate.append(dict(house=ids[int(one)] if one >= 0 else None, at=[round(float(v), 1) for v in (along * (s0 + np.nonzero(front)[1].mean() * PIXEL / FINE) + N * off)[[0, 2]]], **found))
                if o.looks and found["m2"] >= 25:
                    ys, xs = np.nonzero(front)
                    cut = (slice(ys.min(), ys.max() + 1), slice(xs.max(), xs.min() - 1 if xs.min() else None, -1))  # turned round: `along` runs to the left
                    looks.append((gate[-1], ((looked[:, :, :3] ** (1 / 2.2) * 255) * front[:, :, None]).astype(np.uint8)[cut]))
                if o.all or not found["why"]:
                    passed |= front
            if not passed.any():
                continue
            cell = fine.reshape(h, FINE, w, FINE, 4).sum((1, 3))
            some = cell[:, :, 3] > 0
            rgb = cell[:, :, :3] / np.maximum(cell[:, :, 3:], 1)
            # small holes and the rim take the nearest colour; what is not wanted stays without photo
            gap, near = distance_transform_edt(~some, return_indices=True)
            rgb = rgb[tuple(near)]
            for ends in paint:
                if (np.abs(ends @ N - off) > 0.6).any():
                    continue
                (x0, x1), (y0, y1) = (np.clip(np.sort(q).round().astype(int), 0, m) for q, m in (((ends @ along - s0) / PIXEL, w), ((top - ends[:, 1]) / PIXEL, h)))
                if x1 - x0 < 1 or y1 - y0 < 1:
                    continue
                part = rgb[y0:y1, x0:x1]
                part[:] = np.median(np.concatenate([part[0], part[-1], part[:, 0], part[:, -1]]), 0)
                stat["painted_over"] += 1
            alpha = passed.reshape(h, FINE, w, FINE).mean((1, 3)) > 0.5
            alpha &= gap * PIXEL <= FILL  # a wall that is taller here than in the city's model
            stat["with_photo_m2"] += float(alpha.sum() * PIXEL * PIXEL)
            turn = round(math.degrees(math.atan2(N[2], N[0])) / 5) % 72
            middle = (slice(FINE // 2, None, FINE),) * 2
            pieces.append(dict(rgb=rgb, alpha=alpha, house=house.reshape(h * FINE, w * FINE)[middle], plain=plain.reshape(h * FINE, w * FINE, 3)[middle], turn=turn, mesh=k, v=v, across=(s - s0) / PIXEL, down=(top - y) / PIXEL, up=(y - low) * 100, along=along, corner=along * s0 + N * off + [0, top, 0]))
    big = [q for q in gate if q["m2"] >= 20]
    stat["gate"] = dict(fronts=len(gate), passed=sum(not q["why"] for q in gate), fronts_20m2=len(big), passed_20m2=sum(not q["why"] for q in big), m2=round(sum(q["m2"] for q in gate)), passed_m2=round(sum(q["m2"] for q in gate if not q["why"])), why={n: sum(n in q["why"] for q in big) for n in ("hidden", "few pixels", "smeared", "blank")})
    if o.looks:
        rng = np.random.default_rng(3)
        some = looks
        some = sorted((some[k] for k in rng.permutation(len(some))[:48]), key=lambda q: (len(q[0]["why"]) > 0, min(q[0]["across"], q[0]["up"])))
        page = Image.new("RGB", (8 * 240, 6 * 240), "white")
        for k, (q, im) in enumerate(some):
            f = min(232 / im.shape[1], 210 / im.shape[0])
            page.paste(Image.fromarray(im).resize((max(1, int(im.shape[1] * f)), max(1, int(im.shape[0] * f)))), (k % 8 * 240 + 4, k // 8 * 240 + 26))
            ImageDraw.Draw(page).text((k % 8 * 240 + 4, k // 8 * 240 + 1), f"{k} a {q['across']} u {q['up']} 1m {max(q['across1m'], q['up1m'])}\nclear {q['clear']} px {q['dense']} {' '.join(q['why']) or 'OK'}", fill="black" if q["why"] else (0, 130, 0))
        page.save(o.looks, quality=90)
    stat["fronts"] = level(pieces, ids)
    # shelves, tallest first
    x = y = tall = 0
    pieces.sort(key=lambda p: -p["rgb"].shape[0])
    for p in pieces:
        h, w = p["rgb"].shape[:2]
        if w + 2 * GAP > WIDTH:
            raise SystemExit(f"a wall of {w} pixels is wider than the picture")
        if x + w + 2 * GAP > WIDTH:
            x, y, tall = 0, y + tall, 0
        p["place"] = (x + GAP, y + GAP)
        x, tall = x + w + 2 * GAP, max(tall, h + 2 * GAP)
    height = (y + tall + 3) // 4 * 4
    if height * 8 > 32767:
        raise SystemExit("too tall for int16")
    sheet = np.zeros((height, WIDTH, 4), np.uint8)
    for p in pieces:
        (x, y), (h, w) = p["place"], p["rgb"].shape[:2]
        block = np.dstack([(p["rgb"] ** (1 / 2.2) * 255).round(), p["alpha"] * 255.0]).astype(np.uint8)
        sheet[y - GAP:y + h + GAP, x - GAP:x + w + GAP] = np.pad(block, ((GAP, GAP), (GAP, GAP), (0, 0)), "edge")
        corners[p["mesh"]][p["v"]] = np.c_[(x + p["across"]) * 8, np.clip((y + p["down"]) * 8, -32768, 32767), np.clip(p["up"], -32768, 32767), np.full(len(p["v"]), 2)].round().astype(np.int16)
    o.out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(o.out / f"{o.tile}.webp", quality=75, method=6, exact=True)
    head = json.dumps(dict(tile=o.tile, size=[WIDTH, height], far=far_path.stat().st_size, meshes=[[name, len(P)] for name, P, _, _ in meshes])).encode()
    head += b" " * (-(4 + len(head)) % 8)
    (o.out / f"{o.tile}.bin").write_bytes(struct.pack("<I", len(head)) + head + b"".join(c.tobytes() for c in corners))
    (o.out / "index.json").write_text(json.dumps(sorted(f.stem for f in o.out.glob("*.bin"))))
    (o.out / f"{o.tile}.pieces.json").write_text(json.dumps([dict(place=p["place"], size=p["rgb"].shape[:2][::-1], along=p["along"].tolist(), corner=p["corner"].tolist()) for p in pieces]))
    stat.update(pieces=len(pieces), sheet=[WIDTH, height], filled=round(sum(p["rgb"].shape[0] * p["rgb"].shape[1] for p in pieces) / WIDTH / height, 2), webp_kB=(o.out / f"{o.tile}.webp").stat().st_size // 1000, bin_kB=(o.out / f"{o.tile}.bin").stat().st_size // 1000, graphics_MB=round(WIDTH * height * 4 * 4 / 3 / 1e6, 1))
    (o.out / f"{o.tile}.fronts.json").write_text(json.dumps(stat["fronts"]))
    (o.out / f"{o.tile}.gate.json").write_text(json.dumps(gate))
    stat["fronts"] = len(stat["fronts"])
    print(json.dumps(stat, indent=1))


if __name__ == "__main__":
    main()
