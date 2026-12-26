"""Helpers of bridges.py: laser points, deck fitting, sweeps, collision, terrain edits. The files: docs/contracts/world.md, 'Bridges, flyover, underpasses and passages'"""
import json
import struct
import sys
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon

sys.path.append(str(Path(__file__).resolve().parents[1]))
import roads_common as rc  # noqa: E402
from roads_mesh import Bag, miter, polys  # noqa: E402,F401
from game_paths import GAME_DATA  # noqa: E402

RAW = GAME_DATA / "raw-extra"
LAZ = RAW / "3dm_32_351_5669_1_nw.laz"
ROADS = GAME_DATA / "roads"
DECK, GROUND, SYNTH = 17, 2, 26  # laser classes: bridge deck, ground, ground filled in by the state


# ---------------------------------------------------------------- laser points
def load_points(boxes, cache):
    """Points x, z, y, class (n, 4) inside the boxes; read in pieces of 2 million, kept in a small file."""
    if cache.exists():
        d = np.load(cache)
        if d["boxes"].shape == np.shape(boxes) and np.allclose(d["boxes"], boxes):
            return d["p"]
    import laspy

    keep = []
    with laspy.open(LAZ) as f:
        for c in f.chunk_iterator(2_000_000):
            x, z, y = np.asarray(c.x) - 351000, -(np.asarray(c.y) - 5669000), np.asarray(c.z)
            m = np.zeros(len(x), bool)
            for x0, x1, z0, z1 in boxes:
                m |= (x >= x0) & (x <= x1) & (z >= z0) & (z <= z1)
            keep.append(np.stack([x[m], z[m], y[m], np.asarray(c.classification)[m]], 1).astype(np.float32))
    p = np.concatenate(keep)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez(cache, p=p, boxes=np.asarray(boxes, float))
    return p


# ---------------------------------------------------------------- a line with stations
class Axis:
    """Centre line sampled about every `step` metres: s, p (x, z), n = unit normal to the right."""

    def __init__(self, coords, step=1.0, smooth=0.0):
        l = LineString(coords)
        n = max(2, int(round(l.length / step)) + 1)
        p = np.array([l.interpolate(v, normalized=True).coords[0] for v in np.linspace(0, 1, n)])
        if smooth:  # round the corners of the map line, ends stay
            q = gaussian_filter1d(np.concatenate([2 * p[0] - p[1:40][::-1], p, 2 * p[-1] - p[-40:-1][::-1]]), smooth / step, axis=0)
            k = min(39, len(p) - 1)
            q = q[k:k + len(p)]
            p = q + (p[0] - q[0]) * np.linspace(1, 0, n)[:, None] ** 4 + (p[-1] - q[-1]) * np.linspace(0, 1, n)[:, None] ** 4
        self.set(p)

    def set(self, p):
        self.p, self.n = p, miter(p)
        self.s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        self.L = self.s[-1]
        self.line = LineString(p)

    def st(self, q, reach=30):
        """Station and offset (right positive) of points."""
        ds = np.arange(0, self.L + 0.1, 0.25)
        d, n = self.at(ds)
        _, k = cKDTree(d).query(q, distance_upper_bound=reach)
        ok = k < len(d)
        k = np.minimum(k, len(d) - 1)
        t = ((q - d[k]) * n[k]).sum(1)
        f = np.stack([n[k][:, 1], -n[k][:, 0]], 1)
        u = ((q - d[k]) * f).sum(1)
        return np.where(ok & (np.abs(u) < 0.6), ds[k] + u, np.nan), t

    def at(self, s):
        s = np.asarray(s, float)
        p = np.stack([np.interp(s, self.s, self.p[:, k]) for k in (0, 1)], -1)
        n = np.stack([np.interp(s, self.s, self.n[:, k]) for k in (0, 1)], -1)
        return p, n / np.linalg.norm(n, axis=-1, keepdims=True)


def fill(v):
    v = np.array(v, float)
    ok = np.isfinite(v)
    i = np.arange(len(v))
    return np.interp(i, i[ok], v[ok]) if ok.any() else v


def soft(v, sigma, w=None):
    """Weighted smoothing along the line that keeps slopes at the ends."""
    v = fill(v)
    w = np.ones(len(v)) if w is None else np.asarray(w, float) + 1e-6
    base = np.poly1d(np.polyfit(np.arange(len(v)), v, 1, w=np.sqrt(w)))(np.arange(len(v))) if len(v) > 2 else 0
    r = v - base
    return base + gaussian_filter1d(r * w, sigma, mode="nearest") / gaussian_filter1d(w, sigma, mode="nearest")


def fit_surface(ax, pts, classes, lo, hi, window=3.0, sigma=3.0):
    """Deck plane per station from the laser points between the offsets lo and hi (numbers or arrays per station).
    Returns height at the line, cross fall (per metre to the right), scatter and number of points."""
    m = np.isin(pts[:, 3], classes)
    s, t = ax.st(pts[m, :2])
    y = pts[m, 2]
    lo, hi = np.broadcast_to(lo, len(ax.s)), np.broadcast_to(hi, len(ax.s))
    ok = np.isfinite(s) & (t > np.interp(np.nan_to_num(s), ax.s, lo)) & (t < np.interp(np.nan_to_num(s), ax.s, hi))
    s, t, y = s[ok], t[ok], y[ok]
    o = np.argsort(s)
    s, t, y = s[o], t[o], y[o]
    a, b, sd, num = (np.full(len(ax.s), np.nan) for _ in range(4))
    for i, si in enumerate(ax.s):
        k = slice(*np.searchsorted(s, [si - window, si + window]))
        if k.stop - k.start < 12:
            continue
        A = np.stack([np.ones(k.stop - k.start), t[k], s[k] - si], 1)
        use = np.ones(len(A), bool)
        for _ in range(3):
            c = np.linalg.lstsq(A[use], y[k][use], rcond=None)[0]
            r = y[k] - A @ c
            use = np.abs(r) < max(0.05, 2.5 * np.median(np.abs(r)))
            if use.sum() < 8:
                break
        a[i], b[i], sd[i], num[i] = c[0], c[1], r[use].std(), use.sum()
    w = np.nan_to_num(num)
    step = max(ax.L / max(len(ax.s) - 1, 1), 1e-6)
    return dict(y=soft(a, sigma / step, w), fall=soft(b, 1.6 * sigma / step, w), raw=a, sd=sd, n=w)


def fit_edges(ax, pts, classes, reach, window=1.5, sigma=2.0, q=(1.0, 99.0)):
    m = np.isin(pts[:, 3], classes)
    s, t = ax.st(pts[m, :2])
    ok = np.isfinite(s) & (np.abs(t) < reach)
    s, t = s[ok], t[ok]
    o = np.argsort(s)
    s, t = s[o], t[o]
    e = np.full((len(ax.s), 2), np.nan)
    for i, si in enumerate(ax.s):
        k = slice(*np.searchsorted(s, [si - window, si + window]))
        if k.stop - k.start > 15:
            e[i] = np.percentile(t[k], q)
    step = ax.L / max(len(ax.s) - 1, 1)
    return np.stack([soft(e[:, 0], sigma / step), soft(e[:, 1], sigma / step)], 1), e


# ---------------------------------------------------------------- meshes
class Store:
    """Collects the visible triangles (roads-bake glb layout) and the collision triangles."""

    def __init__(self):
        self.bag, self.col, self.solid = Bag(), [], []

    def tris(self, kind, pos, nrm, uv, mask, solid=False):
        if len(pos):
            self.bag.add(kind, pos, nrm, uv, mask)
            if solid:
                self.col.append(pos)

    def sweep(self, kind, p, n, s, prof, mask=None, smooth=False, solid=False, uvx=0.0, drop=0.0, only=False):
        """Quads between profiles. prof (N, M, 2) = offset right of the line, height. The visible side lies to the LEFT
        of the way through the profile, seen along the line: left to right gives a top, right to left an underside.
        drop lowers the collision copy; only = collision without picture."""
        prof = np.asarray(prof, float)
        N, M = prof.shape[:2]
        P = np.stack([p[:, None, 0] + n[:, None, 0] * prof[..., 0], prof[..., 1], p[:, None, 1] + n[:, None, 1] * prof[..., 0]], -1)
        d = np.diff(prof, axis=1)
        ln = np.maximum(np.hypot(d[..., 0], d[..., 1]), 1e-9)
        d = d / ln[..., None]
        arc = np.concatenate([[0], np.cumsum(ln.mean(0))]) + uvx
        mask = np.broadcast_to(np.zeros(2) + [0, 1] if mask is None else np.asarray(mask, float), (N, M, 2))
        along = np.gradient(P, axis=0) if N > 1 else np.zeros_like(P)
        nm = []
        for k in range(M - 1):
            u = np.stack([n[:, 0] * d[:, k, 0], d[:, k, 1], n[:, 1] * d[:, k, 0]], -1)
            f = (along[:, k] + along[:, k + 1])
            f = f / np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-9)
            c = np.cross(u, f)
            nm.append(c / np.maximum(np.linalg.norm(c, axis=1, keepdims=True), 1e-9))
        i = np.arange(N - 1)
        for k in range(M - 1):
            a = nm[k - 1] if smooth and k else nm[k]
            b = nm[k + 1] if smooth and k + 2 < M else nm[k]
            na, nb = a + nm[k], b + nm[k]
            na, nb = (v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9) for v in (na, nb))
            col = lambda arr: (arr[:, k], arr[:, k + 1])
            pa, pb = col(P)
            ma, mb = col(mask)
            ua, ub = np.stack([np.full(N, arc[k]), s], 1), np.stack([np.full(N, arc[k + 1]), s], 1)
            f = lambda A, B: np.concatenate([np.stack([A[i], B[i], A[i + 1]], 1), np.stack([A[i + 1], B[i], B[i + 1]], 1)])
            pos, nrm, uv, mk = f(pa, pb), f(na, nb), f(ua, ub), f(ma, mb)
            self._put(kind, pos, nrm, uv, mk, solid, drop, only)

    def _put(self, kind, pos, nrm, uv, mk, solid, drop=0.0, only=False):
        fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])
        ok = np.linalg.norm(fn, axis=1) > 1e-7
        flip = (fn * nrm.mean(1)).sum(1) < 0
        pos, nrm, uv, mk = (a.copy() for a in (pos, nrm, uv, mk))
        for a in (pos, nrm, uv, mk):
            a[flip] = a[flip][:, ::-1]
        if not only:
            self.bag.add(kind, pos[ok], nrm[ok], uv[ok], mk[ok])
        if solid or only:
            q = pos[ok].copy()
            q[..., 1] -= drop
            self.col.append(q)

    def cap(self, kind, p, n, prof, forward, solid=False, mask=0.0):
        """End face of a closed profile (M, 2); forward = looks along the line."""
        prof = np.asarray(prof, float)
        v = prof[np.concatenate([[True], np.hypot(*np.diff(prof, axis=0).T) > 1e-4])]
        idx = np.asarray(earcut.triangulate_float64(v, np.array([len(v)], np.uint32))).reshape(-1, 3)
        P = np.stack([p[0] + n[0] * v[:, 0], v[:, 1], p[1] + n[1] * v[:, 0]], 1)
        f = np.array([n[1], 0, -n[0]]) * (1 if forward else -1)
        pos = P[idx]
        self._put(kind, pos, np.broadcast_to(f, pos.shape).copy(), v[idx], np.zeros((len(idx), 3, 2)) + [mask, 1], solid)

    def face(self, kind, quad, uv=None, mask=0.0, solid=False, only=False, normal=None):
        """One flat polygon (k, 3), counter-clockwise seen from the visible side (or facing `normal`)."""
        q = np.asarray(quad, float)
        pos = np.stack([q[[0, i, i + 1]] for i in range(1, len(q) - 1)])
        fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])
        g = fn.sum(0)
        g = g / max(np.linalg.norm(g), 1e-9)
        if normal is not None and g @ np.asarray(normal, float) < 0:
            g = -g
        if uv is None:
            if abs(g[1]) > 0.7:
                uv = q[:, [0, 2]]
            else:
                h = np.array([-g[2], g[0]]) / max(np.hypot(g[0], g[2]), 1e-9)
                uv = np.stack([q[:, 1], q[:, [0, 2]] @ h], 1)
        uv = np.asarray(uv, float)
        uu = np.stack([uv[[0, i, i + 1]] for i in range(1, len(q) - 1)])
        self._put(kind, pos, np.broadcast_to(g, pos.shape).copy(), uu, np.zeros(pos.shape[:2] + (2,)) + [mask, 1], solid, only=only)

    def prism(self, kind, base, top, y0, y1, solid=True, mask=(0.5, 0.0), caps=True):
        """Solid between two outlines (k, 2) with the same number of points at heights y0 and y1 (numbers or per point)."""
        a, b = np.asarray(base, float), np.asarray(top, float)
        k = len(a)
        y0, y1 = np.broadcast_to(y0, k), np.broadcast_to(y1, k)
        A, B = np.stack([a[:, 0], y0, a[:, 1]], 1), np.stack([b[:, 0], y1, b[:, 1]], 1)
        c = np.r_[A, B].mean(0)
        for i in range(k):
            j = (i + 1) % k
            q = np.array([A[i], A[j], B[j], B[i]])
            m = q.mean(0) - c
            w = np.hypot(*(a[j] - a[i]))
            if w < 1e-4 and np.hypot(*(b[j] - b[i])) < 1e-4:
                continue
            e = a[j] - a[i] if w > 1e-4 else b[j] - b[i]
            nn = np.array([-e[1], 0, e[0]])
            nn = nn if nn @ m > 0 else -nn
            self.face(kind, q, uv=[[A[i, 1], 0], [A[j, 1], w], [B[j, 1], w], [B[i, 1], 0]], mask=mask[0], solid=solid, normal=nn)
        if caps:
            self.face(kind, B, mask=mask[1], solid=solid, normal=[0, 1, 0])
            self.face(kind, A, mask=mask[1], solid=solid, normal=[0, -1, 0])

    def box(self, kind, at, right, size, y0, y1, **k):
        """Upright block: centre (x, z), unit vector of its width, (width, depth)."""
        r = np.asarray(right, float)
        f = np.array([r[1], -r[0]])
        c = np.asarray(at, float)
        w, d = size[0] / 2, size[1] / 2
        o = np.array([c - r * w - f * d, c + r * w - f * d, c + r * w + f * d, c - r * w + f * d])
        self.prism(kind, o, o, y0, y1, **k)

    def bar(self, kind, a, b, r, solid=False):
        """Four-sided bar between two points (3) with half width r."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = (b - a) / max(np.linalg.norm(b - a), 1e-9)
        u = np.cross(d, [0, 1, 0])
        u = np.array([1.0, 0, 0]) if np.linalg.norm(u) < 1e-3 else u / np.linalg.norm(u)
        v = np.cross(d, u)
        c = [u * r + v * r, -u * r + v * r, -u * r - v * r, u * r - v * r]
        for i in range(4):
            j = (i + 1) % 4
            self.face(kind, [a + c[i], a + c[j], b + c[j], b + c[i]], solid=solid, normal=c[i] + c[j], uv=[[0, 0], [2 * r, 0], [2 * r, 1], [0, 1]])

    def polygon(self, kind, g, yf, uv=None, solid=False, drop=0.0, up=True, mask=0.0, cell=2.0, only=False):
        """Polygon laid on a height function yf(x, z), cut into cells so it can bend."""
        for q in polys(g):
            x0, z0, x1, z1 = q.bounds
            xs, zs = np.arange(np.floor(x0 / cell) * cell, x1, cell), np.arange(np.floor(z0 / cell) * cell, z1, cell)
            gx, gz = np.meshgrid(xs, zs)
            parts = shapely.intersection(q, shapely.box(gx.ravel(), gz.ravel(), gx.ravel() + cell, gz.ravel() + cell))
            for c in polys(shapely.union_all([])) + [w for v in parts for w in polys(v)]:
                rings = [np.asarray(c.exterior.coords)[:-1]] + [np.asarray(h.coords)[:-1] for h in c.interiors]
                v = np.concatenate(rings)
                t = np.asarray(earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32))).reshape(-1, 3)
                if not len(t):
                    continue
                y = yf(v[:, 0], v[:, 1])
                pos = np.stack([v[:, 0], y, v[:, 1]], 1)[t]
                nn = np.array([0, 1.0 if up else -1.0, 0])
                self._put(kind, pos, np.broadcast_to(nn, pos.shape).copy(), v[t] if uv is None else uv(v)[t], np.zeros(pos.shape[:2] + (2,)) + [mask, 1], solid, drop, only)


def railing(st, P, height=1.0, post=2.0, bars=None, kind="steel_rail", infill=0.0, thick=0.022):
    """Railing along a 3D line P (k, 3): posts, hand rail, cross bars at the given heights, uprights every `infill` metres."""
    d = np.concatenate([[0], np.cumsum(np.hypot(P[1:, 0] - P[:-1, 0], P[1:, 2] - P[:-1, 2]))])
    if d[-1] < 0.3:
        return
    at = lambda s: np.stack([np.interp(s, d, P[:, k]) for k in range(3)], -1)
    n = max(1, int(round(d[-1] / post)))
    ss = np.linspace(0, d[-1], n + 1)
    up = np.array([0, 1.0, 0])
    for s in ss:
        q = at(s)
        st.bar(kind, q - up * 0.05, q + up * height, thick)
    for h in [height] + list(bars if bars is not None else [height * 0.5]):
        for a, b in zip(ss[:-1], ss[1:]):
            st.bar(kind, at(a) + up * h, at(b) + up * h, thick * (1.3 if h == height else 0.8))
    if infill:
        lo = min(bars) if bars else 0.1
        for s in np.arange(infill / 2, d[-1], infill):
            q = at(s)
            e = at(min(s + 0.1, d[-1])) - at(max(s - 0.1, 0))
            e = np.array([e[0], 0, e[2]]) / max(np.hypot(e[0], e[2]), 1e-9) * 0.009
            for sgn in (1, -1):  # flat, seen from both sides
                st.face(kind, [q + up * lo - e, q + up * lo + e, q + up * height + e, q + up * height - e], normal=[-e[2] * sgn, 0, e[0] * sgn])
    # solid: one thin wall
    Q = at(np.linspace(0, d[-1], max(2, int(d[-1] / 2) + 1)))
    for a, b in zip(Q[:-1], Q[1:]):
        e = b - a
        w = np.array([-e[2], 0, e[0]]) / max(np.hypot(e[0], e[2]), 1e-9) * 0.05
        for sgn in (1, -1):
            st.face(kind, [a + w * sgn, b + w * sgn, b + w * sgn + up * height, a + w * sgn + up * height], normal=w * sgn, only=True)
        st.face(kind, [a - w + up * height, b - w + up * height, b + w + up * height, a + w + up * height], normal=up, only=True)


# ---------------------------------------------------------------- files
def read_glb(path):
    """Yields (kind, positions, triangles) of every node."""
    b = path.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    g, o = json.loads(b[20:20 + n]), 28 + n
    for node in g["nodes"]:
        for pr in g["meshes"][node["mesh"]]["primitives"]:
            def acc(i):
                a = g["accessors"][i]
                v = g["bufferViews"][a["bufferView"]]
                t = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]
                c = {"VEC3": 3, "SCALAR": 1, "VEC2": 2}[a["type"]]
                return np.frombuffer(b, t, a["count"] * c, o + v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, c)
            yield node["extras"]["kind"], acc(pr["attributes"]["POSITION"]), acc(pr["indices"]).reshape(-1, 3)


def write_collision(path, tris):
    q = np.concatenate(tris).reshape(-1, 3) if len(tris) else np.zeros((0, 3))
    _, first, inv = np.unique(np.round(q, 3), axis=0, return_index=True, return_inverse=True)
    i = inv.reshape(-1, 3)
    i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
    v = np.round(q[first], 3).astype("<f4")
    path.write_bytes(struct.pack("<II", len(v), len(i)) + v.tobytes() + i.astype("<u4").tobytes())
    return len(i)


class Ground:
    """The game's height grid with edits; `old` stays as baked."""

    def __init__(self):
        self.T = rc.Terrain()
        self.old = self.T.h.copy()
        self.now = rc.Terrain.__new__(rc.Terrain)
        self.now.h = self.T.h.copy()

    def at(self, x, z):
        return self.T.at(x, z)

    def grid(self, g):
        """Grid points (j, i, x, z) inside a polygon."""
        x0, z0, x1, z1 = g.bounds
        i = np.arange(max(0, int(np.ceil(x0 / 2))), min(500, int(np.floor(x1 / 2))) + 1)
        j = np.arange(max(0, int(np.ceil((z0 + 1000) / 2))), min(500, int(np.floor((z1 + 1000) / 2))) + 1)
        if not len(i) or not len(j):
            return tuple(np.zeros(0, int) for _ in range(4))
        ii, jj = (a.ravel() for a in np.meshgrid(i, j))
        m = shapely.contains_xy(g, ii * 2.0, jj * 2.0 - 1000)
        return jj[m], ii[m], ii[m] * 2.0, jj[m] * 2.0 - 1000

    def set(self, g, yf, only_lower=True):
        j, i, x, z = self.grid(g)
        if len(j):
            y = np.broadcast_to(yf(x, z), len(j)).astype(np.float32)
            self.now.h[j, i] = np.minimum(self.now.h[j, i], y) if only_lower else y

    def press(self, x, z, y, gap=0.04, rounds=12):
        """Lower grid points until the ground lies `gap` under every given point."""
        for _ in range(rounds):
            over = self.now.at(x, z) - (y - gap)
            m = over > 0.001
            if not m.any():
                return 0
            u, v = x[m] / 2, (z[m] + 1000) / 2
            i, j = np.clip(u.astype(int), 0, 499), np.clip(v.astype(int), 0, 499)
            low = (u - i) + (v - j) <= 1
            corners = [(np.where(low, j, j + 1), np.where(low, i, i + 1)), (j, i + 1), (j + 1, i)]
            dy = np.zeros_like(self.now.h)
            for a, b in corners:
                np.maximum.at(dy, (a, b), over[m].astype(np.float32))
            self.now.h -= dy
        return int(m.sum())

    def edits(self, tile):
        ix, iz = map(int, tile.split("_"))
        j0, i0 = (iz + 2) * 250, ix * 250
        a, b = self.old[j0:j0 + 251, i0:i0 + 251], self.now.h[j0:j0 + 251, i0:i0 + 251]
        j, i = np.nonzero(np.abs(a - b) > 0.002)
        return [[int((i0 + q) * 2), int((j0 + p) * 2 - 1000), round(float(b[p, q]), 3), round(float(a[p, q]), 3)] for p, q in zip(j, i)]


def ribbon(ax, lo, hi, i0=0, i1=None):
    """Polygon between two offsets of an axis."""
    s = slice(i0, i1)
    a, b = ax.p + ax.n * np.broadcast_to(lo, len(ax.s))[:, None], ax.p + ax.n * np.broadcast_to(hi, len(ax.s))[:, None]
    a, b = a[s], b[s]
    q = np.stack([a[:-1], b[:-1], b[1:], a[1:], a[:-1]], 1)
    g = shapely.union_all(shapely.make_valid(shapely.polygons(q)))
    return Polygon(max(polys(g), key=lambda v: v.area).exterior) if polys(g) else Polygon()
