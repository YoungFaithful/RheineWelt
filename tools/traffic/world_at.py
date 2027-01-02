"""What lies at a place of a finished world, read from its files: ground, solid things, what is drawn, the tubes of the light rail.
For rail_levels.py and rail_heights.py. Call `look_into(world, region)` first."""
import json
import math
import struct
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np

world = region = None
DT = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4", 5120: "i1", 5122: "<i2"}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
FULL = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}
CELL = 4
# ------------------------------------------------------------------ the world's files
def glb(path):
    """(material, triangles in world metres) of every piece."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, base, got = json.loads(b[20:20 + n]), 28 + n, []

    def view(i):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t, w = np.dtype(DT[q["componentType"]]), NC[q["type"]]
        a = np.ndarray((q["count"], w), t, b, base + v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or t.itemsize * w, t.itemsize))
        return a / FULL[q["componentType"]] if q.get("normalized") else a
    for nd in doc["nodes"]:
        if "mesh" not in nd:
            continue
        S, T = np.array(nd.get("scale", [1, 1, 1]), float), np.array(nd.get("translation", [0, 0, 0]), float)
        for p in doc["meshes"][nd["mesh"]]["primitives"]:
            P = view(p["attributes"]["POSITION"]) * S + T
            got.append((doc["materials"][p["material"]]["name"] if "material" in p else "", P[view(p["indices"])[:, 0].astype(int).reshape(-1, 3)]))
    return got


class Soup:
    """Triangles of a tile, found by the cell they lie in."""
    def __init__(self, tri, what):
        self.tri, self.what, self.cells = tri, what, defaultdict(list)
        if not len(tri):
            return
        lo, hi = np.floor(tri.min(1)[:, [0, 2]] / CELL).astype(int), np.floor(tri.max(1)[:, [0, 2]] / CELL).astype(int)
        for k, (a, b) in enumerate(zip(lo, hi)):
            for i in range(a[0], b[0] + 1):
                for j in range(a[1], b[1] + 1):
                    self.cells[i, j].append(k)

    def at(self, x0, z0, x1, z1):
        got = set()
        for i in range(math.floor(x0 / CELL), math.floor(x1 / CELL) + 1):
            for j in range(math.floor(z0 / CELL), math.floor(z1 / CELL) + 1):
                got.update(self.cells.get((i, j), ()))
        k = np.fromiter(got, int, len(got))
        return self.tri[k], (self.what[k] if len(k) else self.what[:0])


def name(x, z):
    return f"{math.floor(x / 500)}_{math.floor(z / 500)}"


def with_neighbours(read):
    """A triangle lies in the file of the tile its middle is in and may reach 200 m over the border: a tile gets those of its neighbours too."""
    read = lru_cache(20)(read)

    @lru_cache(24)
    def both(t):
        i, j = map(int, t.split("_"))
        lo, tri, what = np.array([i, j]) * 500.0, [], []
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                q, k = read(f"{i + a}_{j + b}")
                here = (q[..., [0, 2]].max(1) >= lo).all(1) & (q[..., [0, 2]].min(1) <= lo + 500).all(1)
                tri.append(q[here])
                what.append(k[here])
        return Soup(np.concatenate(tri), np.concatenate(what))
    both.forget = lambda: (read.cache_clear(), both.cache_clear())
    return both


@with_neighbours
def solid(t):
    got = []
    for f in (world / "tiles" / t / "buildings_col.bin", world / "roads" / t / "collision.bin"):
        if f.exists() and f.stat().st_size > 8:
            nv, nt = (int(v) for v in np.fromfile(f, "<u4", 2))
            v = np.fromfile(f, "<f4", nv * 3, offset=8).reshape(-1, 3).astype(float)
            q = v[np.fromfile(f, "<u4", nt * 3, offset=8 + 12 * nv).reshape(-1, 3)] if nt else np.zeros((0, 3, 3))
            got.append((q, np.full(len(q), "solid" if "buildings" in f.name else "pavement")))
    return np.concatenate([a for a, _ in got]) if got else np.zeros((0, 3, 3)), np.concatenate([b for _, b in got]) if got else np.zeros(0, "U8")


@with_neighbours
def drawn(t):
    got = []
    for f, k in ((world / "roads" / t / "roads.glb", ""), (world / "bridges" / t / "bridges.glb", "bridge ")):
        if f.exists():
            got += [(q, np.full(len(q), k + m, "U40")) for m, q in glb(f)]
    return np.concatenate([a for a, _ in got]) if got else np.zeros((0, 3, 3)), np.concatenate([b for _, b in got]) if got else np.zeros(0, "U40")


@lru_cache(64)
def heights(t):
    f = world / "tiles" / t / "height.bin"
    return np.fromfile(f, "<f4").reshape(251, 251) if f.exists() else None


def ground(x, z):
    h = heights(name(x, z))
    if h is None:
        return None
    u, v = (x % 500) / 2, (z % 500) / 2
    i, j = min(int(u), 249), min(int(v), 249)
    a, b = u - i, v - j
    p, r, s, w = (float(q) for q in (h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]))
    return p + (r - p) * a + (s - p) * b if a + b <= 1 else w + (s - w) * (1 - a) + (r - w) * (1 - b)


def hits(tri, o, d):
    """Rays o + t d (0 to 1) against triangles: t of each pair, nan = they miss."""
    if not len(tri):
        return np.full((len(o), 0), np.nan)
    a, e, f = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    p = np.cross(d[:, None], f[None])
    det = (e[None] * p).sum(2)
    with np.errstate(divide="ignore", invalid="ignore"):
        s = o[:, None] - a[None]
        u = (s * p).sum(2) / det
        q = np.cross(s, e[None])
        v = (d[:, None] * q).sum(2) / det
        t = (f[None] * q).sum(2) / det
        ok = (np.abs(det) > 1e-9) & (u >= 0) & (v >= 0) & (u + v <= 1) & (t >= 0) & (t <= 1)
    return np.where(ok, t, np.nan)


def soup_at(which, x, z, r):
    a, b = [], []
    for t in {name(x + i, z + j) for i in (-r, r) for j in (-r, r)}:  # one over the border comes twice, which does no harm
        p, q = which(t).at(x - r, z - r, x + r, z + r)
        a.append(p)
        b.append(q)
    return np.concatenate(a), np.concatenate(b)


def tops(which, x, z, y, offsets, up, down):
    """Every surface over and under the points beside (x, z): [(offset, height, what)]."""
    tri, what = soup_at(which, x, z, max(abs(a) + abs(b) for a, b in offsets) + 0.05)
    o = np.array([[x + a, y + up, z + b] for a, b in offsets])
    t = hits(tri, o, np.tile([0.0, -(up + down), 0.0], (len(o), 1)))
    return [(int(i), y + up - float(t[i, k]) * (up + down), str(what[k])) for i, k in zip(*np.nonzero(~np.isnan(t)))]


# ------------------------------------------------------------------ what is known below the ground
UNDER, HALLS, TUBE = {}, [], defaultdict(list)


def look_into(w, r):
    global world, region
    world, region = Path(w), Path(r)
    UNDER.update(json.load(open(region / "content/underground/tubes.json")))
    HALLS.extend((s, l) for s in json.load(open(region / "content/underground/stations.json"))["stations"] for l in s["levels"])
    for q in UNDER["tubes"]:
        P = np.array(q).reshape(-1, 3)
        for a, b in zip(P, P[1:]):
            n = max(1, math.ceil(math.dist(a, b)))
            for k in range(n + 1):
                c = a + (b - a) * k / n
                TUBE[int(c[0] // 4), int(c[2] // 4)].append(c)


def in_tube(x, y, z, reach=2.0):
    for i in range(-1, 2):
        for j in range(-1, 2):
            for c in TUBE.get((int(x // 4) + i, int(z // 4) + j), ()):
                if math.hypot(c[0] - x, c[2] - z) < reach and abs(c[1] - y) < 1.2:
                    return True
    for s, l in HALLS:
        dx, dz = x - s["x"], z - s["z"]
        if abs(dx) < 200 and abs(dz) < 200:
            t, u = dx * s["dx"] + dz * s["dz"], -dx * s["dz"] + dz * s["dx"]
            if l["t"][0] - 3 < t < l["t"][1] + 3 and l["u"][0] - 1 < u < l["u"][1] + 1 and abs(y - l["rail"]) < 1.5:
                return True
    return False


def mouth(x, z):
    return min((math.hypot(m["x"] - x, m["z"] - z) for m in UNDER["mouths"]), default=1e9)
