"""Mesh building blocks for the landmark models: walls with openings, windows, shutters, rusticated
stone, swept cornices, curved roofs, carved reliefs and small sculptures. All original, made in code.

Local wall frame: t runs to the right as seen from outside, y up, n outward (metres).
Plans are (x, z) rings with x east, z south; a ring is ordered so that t = p1 - p0 has the outside
at n = (-t.z, t.x). `oriented` does that, holes included.
"""
import json
import struct

import mapbox_earcut as earcut
import numpy as np
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.polygon import orient

UP = np.array([0.0, 1.0, 0.0])
lin = lambda h: tuple((c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)  # noqa: E731
                      for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))


def shade(c, f):
    return tuple(v * f for v in c)


# ================================================================== mesh
class Mesh:
    """Triangle soup per material; vertices are welded when written."""

    def __init__(self, far=False):
        self.far, self.b, self.eave, self.base, self.group = far, {}, 0.0, 0.0, "main"

    def add(self, mat, P, col, N=None, uv=None, crease=None):
        P = np.asarray(P, float).reshape(-1, 3, 3)
        if not len(P):
            return
        face = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
        ln = np.linalg.norm(face, axis=1)
        ok = ln > 1e-9
        P, face, ln = P[ok], face[ok], ln[ok]
        if N is not None:
            N = np.asarray(N, float).reshape(-1, 3, 3)[ok]
        f = face / ln[:, None]
        if N is None:
            N = smooth(P, face, f, crease) if crease else np.repeat(f[:, None], 3, 1)
        if uv is None:
            t = np.cross(UP, f)
            lt = np.linalg.norm(t, axis=1)
            t = np.where(lt[:, None] > 0.02, t / np.maximum(lt, 1e-9)[:, None], np.array([1.0, 0, 0]))
            s = np.cross(f, t)
            uv = np.stack([np.einsum("kij,kj->ki", P, t), np.einsum("kij,kj->ki", P, s)], -1)
            uv -= np.floor(uv.mean(1, keepdims=True) / 48.0) * 48.0  # keep the int16 range
            up = np.abs(f[:, 1]) < 0.3  # walls: v = metres above the base (the shared wall shader puts splash dirt there)
            uv[up, :, 1] = P[up][..., 1] - self.base
            uv[~up, :, 1] += 2.0
        else:
            uv = np.asarray(uv, float).reshape(-1, 3, 2)[ok]
        c = np.asarray(col, float)
        if c.ndim == 1:
            c = np.broadcast_to(c, P.shape)
        else:
            c = c.reshape(-1, 3, 3)[ok]
        a = np.clip((self.eave - P[..., 1]) / 20.0, 0, 1) if mat == "render" else np.ones(P.shape[:2])  # stone: no streaks
        if mat == "slate":
            uv = uv * 1.8  # the palace has small scale slates
        self.b.setdefault((self.group, mat), []).append((P, N, uv, c, a))

    def tris(self, mat=None):
        return sum(len(x[0]) for k, v in self.b.items() if mat in (None, k[1]) for x in v)


def smooth(P, area, f, crease):
    key = np.round(P.reshape(-1, 3) / 0.002).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    order = np.argsort(inv, kind="stable")
    cut = np.flatnonzero(np.diff(inv[order])) + 1
    out = np.zeros((len(P) * 3, 3))
    cosl = np.cos(np.radians(crease))
    for g in np.split(order, cut):
        fi = g // 3
        w = (f[fi] @ f[fi].T) > cosl
        out[g] = w @ area[fi]
    return (out / np.maximum(np.linalg.norm(out, axis=1), 1e-12)[:, None]).reshape(-1, 3, 3)


# ================================================================== frames
class Frame:
    def __init__(self, o, t):
        self.o = np.asarray(o, float)
        t = np.asarray(t, float)
        self.t = t / np.linalg.norm(t)
        self.n = np.cross(self.t, UP)

    @classmethod
    def edge(cls, p0, p1, y):
        """Frame of a wall from plan point p0 to p1, origin at p0 on height y. Also returns the length."""
        d = np.array([p1[0] - p0[0], 0.0, p1[1] - p0[1]])
        return cls((p0[0], y, p0[1]), d), float(np.linalg.norm(d))

    def __call__(self, t, y, n):
        t, y, n = np.broadcast_arrays(np.asarray(t, float), np.asarray(y, float), np.asarray(n, float))
        return self.o + t[..., None] * self.t + y[..., None] * UP + n[..., None] * self.n

    def at(self, t, y=0.0, n=0.0):
        return Frame(self(t, y, n), self.t)


def quad(m, mat, fr, a, b, c, d, col, uv=None):
    p = [fr(*v) for v in (a, b, c, d)]
    m.add(mat, [p[0], p[1], p[2], p[0], p[2], p[3]], col,
          uv=None if uv is None else [uv[0], uv[1], uv[2], uv[0], uv[2], uv[3]])


def rect(m, mat, fr, t0, t1, y0, y1, n, col, uv=None):
    quad(m, mat, fr, (t0, y0, n), (t1, y0, n), (t1, y1, n), (t0, y1, n), col, uv)


def box(m, mat, fr, t0, t1, y0, y1, n0, n1, col, faces="flrtd"):
    F = {
        "f": ((t0, y0, n1), (t1, y0, n1), (t1, y1, n1), (t0, y1, n1)),
        "b": ((t1, y0, n0), (t0, y0, n0), (t0, y1, n0), (t1, y1, n0)),
        "l": ((t0, y0, n0), (t0, y0, n1), (t0, y1, n1), (t0, y1, n0)),
        "r": ((t1, y0, n1), (t1, y0, n0), (t1, y1, n0), (t1, y1, n1)),
        "t": ((t0, y1, n1), (t1, y1, n1), (t1, y1, n0), (t0, y1, n0)),
        "d": ((t0, y0, n0), (t1, y0, n0), (t1, y0, n1), (t0, y0, n1)),
    }
    P = [F[f] for f in faces]
    q = np.array(P, float)
    p = fr(q[..., 0], q[..., 1], q[..., 2])
    m.add(mat, p[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3, 3), col)


def tri2d(rings):
    """Triangulate a 2D polygon with holes; returns points and counter-clockwise triangles."""
    pts = np.vstack(rings)
    idx = earcut.triangulate_float64(np.ascontiguousarray(pts, float), np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
    a, b, c = pts[idx[:, 0]], pts[idx[:, 1]], pts[idx[:, 2]]
    neg = (b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0] < 0
    idx[neg] = idx[neg][:, ::-1]
    return pts, idx


def fill(m, mat, fr, rings, n, col, uvbox=None):
    pts, idx = tri2d(rings)
    uv = None
    if uvbox is not None:
        t0, t1, y0, y1 = uvbox
        uv = np.column_stack([(pts[:, 0] - t0) / (t1 - t0), (pts[:, 1] - y0) / (y1 - y0)])[idx]
    m.add(mat, fr(pts[:, 0], pts[:, 1], n)[idx], col, uv=uv)


# ================================================================== openings
class Op:
    """An opening: centre t, width w, from y0 to y1 (crown), rise = height of the arch (w/2 = round)."""

    def __init__(self, t, w, y0, y1, rise=0.0, seg=10):
        self.t, self.w, self.y0, self.y1, self.rise, self.seg = t, w, y0, y1, rise, seg

    def grow(self, b, down=None):
        r = self.rise
        if r > 0:
            R = (self.w ** 2 / 4 + r * r) / (2 * r)
            w = self.w + 2 * b
            spring = self.y1 - r
            hw = w / 2
            r2 = (R + b) - np.sqrt(max((R + b) ** 2 - hw * hw, 0)) if hw < R + b else hw
            o = Op(self.t, w, self.y0 - (b if down is None else down), self.y1 + b, max(r2, 0.01), self.seg)
            del spring
            return o
        return Op(self.t, self.w + 2 * b, self.y0 - (b if down is None else down), self.y1 + b, 0, self.seg)

    def top(self, t):
        """Height of the opening's upper edge at t."""
        if not self.rise:
            return self.y1
        R = (self.w ** 2 / 4 + self.rise ** 2) / (2 * self.rise)
        return self.y1 - R + np.sqrt(max(R * R - (t - self.t) ** 2, 0))

    def ring(self):
        h = self.w / 2
        if not self.rise:
            return np.array([(self.t - h, self.y0), (self.t + h, self.y0), (self.t + h, self.y1), (self.t - h, self.y1)])
        R = (h * h + self.rise ** 2) / (2 * self.rise)
        a = np.arcsin(min(1.0, h / R))
        if self.rise > h:
            a = np.pi - a
        k = np.linspace(a, -a, self.seg + 1)
        arc = np.column_stack([self.t + R * np.sin(k), self.y1 - R + R * np.cos(k)])
        return np.vstack([[(self.t - h, self.y0), (self.t + h, self.y0)], arc])


def oval(t, y, a, b, seg=20):
    k = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    return np.column_stack([t + a * np.cos(k), y + b * np.sin(k)])


def band(m, mat, fr, ri, ro, n0, n1, col, inner=True, outer=True, skip_first=False):
    """Moulding between two rings with equal point counts: front at n1, sides back to n0."""
    k = len(ri)
    i = np.arange(1 if skip_first else 0, k)
    j = (i + 1) % k
    F = lambda r, q, n: fr(r[q, 0], r[q, 1], n)  # noqa: E731
    quads = [(F(ro, i, n1), F(ro, j, n1), F(ri, j, n1), F(ri, i, n1))]
    if inner:
        quads.append((F(ri, i, n1), F(ri, j, n1), F(ri, j, n0), F(ri, i, n0)))
    if outer:
        quads.append((F(ro, i, n0), F(ro, j, n0), F(ro, j, n1), F(ro, i, n1)))
    for a, b, c, d in quads:
        m.add(mat, np.stack([a, b, c, a, c, d], 1).reshape(-1, 3, 3), col, crease=32 if k > 8 else None)


def reveal(m, mat, fr, ring, depth, col, n=0.0):
    if m.far:
        return
    i = np.arange(len(ring))
    j = (i + 1) % len(ring)
    F = lambda q, v: fr(ring[q, 0], ring[q, 1], v)  # noqa: E731
    a, b, c, d = F(i, n), F(j, n), F(j, n - depth), F(i, n - depth)
    m.add(mat, np.stack([a, b, c, a, c, d], 1).reshape(-1, 3, 3), col, crease=32 if len(ring) > 8 else None)


def wall(m, mat, fr, t0, t1, y0, y1, ops, col, n=0.0):
    if m.far:
        return rect(m, mat, fr, t0, t1, y0, y1, n, col)
    fill(m, mat, fr, [np.array([(t0, y0), (t1, y0), (t1, y1), (t0, y1)])] + [o.ring()[::-1] if isinstance(o, Op) else o[::-1] for o in ops], n, col)


# ================================================================== shutters, windows
def louvre(m, fr, t0, t1, y0, y1, n, col, slat=0.12):
    """One louvred shutter leaf, front at n + 0.04."""
    if m.far:
        return rect(m, "trim", fr, t0, t1, y0, y1, n + 0.04, shade(col, 0.82))
    s, r = 0.075, 0.09
    box(m, "trim", fr, t0, t0 + s, y0, y1, n, n + 0.04, col, "flrtd")
    box(m, "trim", fr, t1 - s, t1, y0, y1, n, n + 0.04, col, "flrtd")
    mid = [(y0, y0 + r), (y1 - r, y1)]
    if y1 - y0 > 1.5:
        mid.append(((y0 + y1) / 2 - r / 2, (y0 + y1) / 2 + r / 2))
    for a, b in mid:
        box(m, "trim", fr, t0 + s, t1 - s, a, b, n, n + 0.04, col, "ftd")
    k = max(2, int((y1 - y0 - 2 * r) / slat))
    ys = np.linspace(y0 + r, y1 - r, k + 1)
    a, b = t0 + s, t1 - s
    lo, hi = ys[:-1], ys[1:]
    cut = lo + (hi - lo) * 0.36
    for h0, h1, n0, n1, c in ((cut, hi, n + 0.034, n + 0.012, shade(col, 0.95)), (lo, cut, n + 0.006, n + 0.030, shade(col, 0.22))):
        P = [fr(a, h0, n0), fr(b, h0, n0), fr(b, h1, n1), fr(a, h1, n1)]
        m.add("trim", np.stack([P[0], P[1], P[2], P[0], P[2], P[3]], 1).reshape(-1, 3, 3), c)


RNG = np.random.default_rng(1755)


def glow():
    """Light of one window at night (linear, stored in the glass colour): about half are lit."""
    if RNG.random() < 0.45:
        return (0.0, 0.0, 0.0)
    w = RNG.uniform(0.45, 1.0)
    return (1.0 * w, RNG.uniform(0.56, 0.70) * w, RNG.uniform(0.24, 0.40) * w)


def glazing(m, fr, op, depth, col, bars=(4, 6), transom=None, frame=0.08, mull=True, light=None, bar=0.028, drape=True):
    """Frame, mullion, transom, bars and pane in an opening; pane at n = -depth."""
    r = op.ring()
    y0, y1, t0, t1 = op.y0, op.y1, op.t - op.w / 2, op.t + op.w / 2
    light = glow() if light is None else light
    if m.far:
        return rect(m, "glass", fr, t0, t1, y0, op.y1 - op.rise * 0.3, 0.05, light, [(0, 0), (1, 0), (1, 1), (0, 1)])
    e = 0 if drape else op.w * 0.55  # the shader hangs curtains near the edges of the 0..1 range
    fill(m, "glass", fr, [r], -depth, light, (t0 - e, t1 + e, y0, y1))
    inner = op.grow(-frame) if op.rise < op.w / 2 - 1e-6 or not op.rise else Op(op.t, op.w - 2 * frame, y0 + frame, y1 - frame, op.w / 2 - frame, op.seg)
    band(m, "trim", fr, inner.ring(), r, -depth, -depth + 0.06, col, outer=False)
    f = -depth + 0.055
    B = lambda a, b, c, d, z=f: box(m, "trim", fr, a, b, c, d, -depth, z, col, "flrtd")  # noqa: E731
    if mull:
        B(op.t - 0.05, op.t + 0.05, y0 + frame, op.top(op.t) - frame * 0.6, f + 0.012)
    if transom:
        B(t0 + frame * 0.8, t1 - frame * 0.8, transom - 0.055, transom + 0.055, f + 0.02)
    nx, ny = bars
    for i in range(1, nx):
        t = t0 + frame + (op.w - 2 * frame) * i / nx
        if abs(t - op.t) > 0.05 or not mull:
            box(m, "trim", fr, t - bar / 2, t + bar / 2, y0 + frame, op.top(t) - frame * 0.6, -depth, -depth + 0.03, col, "flr")
    top = y1 - op.rise
    for i in range(1, ny + 1):
        y = y0 + frame + (top - y0 - frame) * i / ny
        if i < ny or op.rise > 0.12:
            box(m, "trim", fr, t0 + frame, t1 - frame, y - bar / 2, y + bar / 2, -depth, -depth + 0.03, col, "ftd")


# ================================================================== stone
def rustic(m, fr, t0, t1, y0, y1, col, course=0.42, proud=0.085, left=True, right=True):
    """Smooth ashlar with deep horizontal joints."""
    if m.far:
        return rect(m, "stone", fr, t0, t1, y0, y1, proud, col)
    k = max(1, round((y1 - y0) / course))
    rect(m, "stone", fr, t0, t1, y0, y1, proud - 0.035, shade(col, 0.5))
    h, j = (y1 - y0) / k, 0.028
    for i in range(k):
        v = 1.0 + 0.05 * (((i * 37 + int(t0 * 13)) % 7) / 6 - 0.5)
        box(m, "stone", fr, t0, t1, y0 + i * h, y0 + (i + 1) * h - j, 0 if left and right else proud - 0.04, proud, shade(col, v),
            "ft" + ("l" if left else "") + ("r" if right else "") + "d")


def offset_ring(r, d):
    """Mitred offset of a closed oriented ring, vertex by vertex (outward for d > 0)."""
    r = np.asarray(r, float)
    e = np.roll(r, -1, 0) - r
    e /= np.linalg.norm(e, axis=1)[:, None]
    n1 = np.column_stack([-e[:, 1], e[:, 0]])
    n0 = np.roll(n1, 1, 0)
    k = np.maximum(1 + np.einsum("ij,ij->i", n0, n1), 0.25)
    return r + d * (n0 + n1) / k[:, None]


def sweep(m, mat, ring, prof, col, y=0.0, closed=True, crease=30):
    """Moulding along a plan ring. prof: (outward offset, height), bottom to top."""
    ring = np.asarray(ring, float)
    if m.far and len(prof) > 5:
        big = max(prof, key=lambda p: p[0])
        prof = [prof[1], big, prof[-1]]
    P = []
    for d, h in prof:
        q = offset_ring(ring, d)
        P.append(np.column_stack([q[:, 0], np.full(len(q), y + h), q[:, 1]]))
    k = len(ring)
    i = np.arange(k if closed else k - 1)
    j = (i + 1) % k
    for a, b in zip(P, P[1:]):
        m.add(mat, np.stack([a[i], a[j], b[j], a[i], b[j], b[i]], 1).reshape(-1, 3, 3), col, crease=crease)


def flat(m, mat, poly, y, col, up=True):
    for p in (poly.geoms if hasattr(poly, "geoms") else [poly]):
        if p.geom_type != "Polygon" or p.area < 1e-4:
            continue
        pts, idx = tri2d([np.array(p.exterior.coords)[:-1]] + [np.array(q.coords)[:-1] for q in p.interiors])
        h = y(pts[:, 0], pts[:, 1]) if callable(y) else np.full(len(pts), y)
        V = np.column_stack([pts[:, 0], h, pts[:, 1]])
        m.add(mat, V[idx[:, ::-1] if up else idx], col)


def skirt(m, mat, poly, y0, y1, col):
    for p in (poly.geoms if hasattr(poly, "geoms") else [poly]):
        for r in rings_of(p):
            a = np.arange(len(r))
            b = (a + 1) % len(r)
            Y0 = y0(r[:, 0], r[:, 1]) if callable(y0) else np.full(len(r), y0)
            Y1 = y1(r[:, 0], r[:, 1]) if callable(y1) else np.full(len(r), y1)
            lo, hi = np.column_stack([r[:, 0], Y0, r[:, 1]]), np.column_stack([r[:, 0], Y1, r[:, 1]])
            m.add(mat, np.stack([lo[a], lo[b], hi[b], lo[a], hi[b], hi[a]], 1).reshape(-1, 3, 3), col, crease=30)


def oriented(poly):
    return orient(poly, -1.0)


def rings_of(poly):
    p = oriented(poly)
    return [np.array(r.coords)[:-1] for r in [p.exterior, *p.interiors]]


# ================================================================== roofs
def roof(m, poly, prof, y=0.0, crease=40):
    """Roof whose height depends only on the distance from the eaves: works for any plan, with holes.
    prof: (inset, height, material, colour) where material and colour belong to the band above that entry."""
    lev = [poly.buffer(-d, join_style=2, mitre_limit=8) if d > 1e-6 else poly for d, *_ in prof]
    for k in range(len(prof) - 1):
        mat, col = prof[k][2], prof[k][3]
        h0, h1 = prof[k][1] + y, prof[k + 1][1] + y
        A, B = lev[k], lev[k + 1]
        T = []
        diff = A.difference(B)
        edge = A.boundary
        from shapely import distance, points
        for p in (diff.geoms if hasattr(diff, "geoms") else [diff]):
            if p.geom_type != "Polygon" or p.area < 1e-5:
                continue
            pts, idx = tri2d([np.array(p.exterior.coords)[:-1]] + [np.array(q.coords)[:-1] for q in p.interiors])
            on = distance(points(pts), edge) < 1e-4
            V = np.column_stack([pts[:, 0], np.where(on, h0, h1), pts[:, 1]])
            T.append(V[idx[:, ::-1]])
        if T:
            prof_t = np.vstack(T)
            m.b.setdefault("_roof", []).append((mat, prof_t, col))
    mats = {}
    for mat, T, col in m.b.pop("_roof", []):
        mats.setdefault((mat, col), []).append(T)
    for (mat, col), T in mats.items():
        m.add(mat, np.vstack(T), col, crease=crease)
    if len(prof[-1]) > 3 and not lev[-1].is_empty:
        flat(m, prof[-1][2], lev[-1], prof[-1][1] + y, prof[-1][3])


def loft(m, mat, base, top, h0, h1, col, k=8, closed=False, y=0.0, bulge=1.0):
    """Curved dome skin from a base polyline to a top polyline of equal length, bulging like a mansard."""
    base, top = np.asarray(base, float), np.asarray(top, float)
    s = np.linspace(0, 1, k + 1) * np.pi / 2
    P = []
    for a in s:
        w, h = (1 - np.cos(a)) ** bulge, np.sin(a)
        q = base + (top - base) * w
        P.append(np.column_stack([q[:, 0], np.full(len(q), y + h0 + (h1 - h0) * h), q[:, 1]]))
    n = len(base)
    i = np.arange(n if closed else n - 1)
    j = (i + 1) % n
    T = [np.stack([a[i], a[j], b[j], a[i], b[j], b[i]], 1).reshape(-1, 3, 3) for a, b in zip(P, P[1:])]
    m.add(mat, np.vstack(T), col, crease=35)
    return np.array(P)


def tube(m, mat, path, r, col, seg=6, caps=True):
    """Round bar along 3D points."""
    p = np.asarray(path, float)
    d = np.gradient(p, axis=0)
    d /= np.linalg.norm(d, axis=1)[:, None]
    ref = np.where(np.abs(d[:, 1:2]) > 0.9, np.array([[1.0, 0, 0]]), UP[None])
    a = np.cross(ref, d)
    a /= np.linalg.norm(a, axis=1)[:, None]
    b = np.cross(d, a)
    r = np.broadcast_to(r, len(p))
    k = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    R = p[:, None] + r[:, None, None] * (np.cos(k)[None, :, None] * a[:, None] + np.sin(k)[None, :, None] * b[:, None])
    j = (np.arange(seg) + 1) % seg
    T = [np.stack([A, A[j], B[j], A, B[j], B], 1).reshape(-1, 3, 3) for A, B in zip(R, R[1:])]
    if caps:
        T.append(np.stack([R[0], np.broadcast_to(p[0], R[0].shape), R[0][j]], 1)[:, ::-1][:, ::-1])
        T.append(np.stack([R[-1], R[-1][j], np.broadcast_to(p[-1], R[-1].shape)], 1))
    m.add(mat, np.vstack(T), col, crease=60 if seg > 4 else None)


def lathe(m, mat, c, prof, col, seg=12, crease=40, squash=(1, 1)):
    """Turned form around the vertical axis at c. prof: (radius, height)."""
    k = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    R = [np.column_stack([c[0] + r * np.cos(k) * squash[0], np.full(seg, c[1] + h), c[2] - r * np.sin(k) * squash[1]]) for r, h in prof]
    j = (np.arange(seg) + 1) % seg
    T = [np.stack([A, A[j], B[j], A, B[j], B], 1).reshape(-1, 3, 3) for A, B in zip(R, R[1:])]
    m.add(mat, np.vstack(T), col, crease=crease)


def railing(m, path, y, h, col, pitch=0.15, post=2.0):
    """Wrought-iron railing along a plan polyline; y is a number or a function of (x, z)."""
    if m.far:
        return
    for p0, p1 in zip(path, path[1:]):
        L = np.hypot(p1[0] - p0[0], p1[1] - p0[1])
        if L < 0.05:
            continue
        Y = (lambda x, z: y) if not callable(y) else y
        a, b = Y(*p0), Y(*p1)
        t = np.array([(p1[0] - p0[0]) / L, 0, (p1[1] - p0[1]) / L])
        n = np.cross(t, UP)
        o = np.array([p0[0], a, p0[1]])
        g = np.array([0, (b - a) / L, 0])
        P = lambda s, v, q: o + s * (t + g) + v * UP + q * n  # noqa: E731
        T = []

        def bar(s0, v0, s1, v1, w):
            vert = abs(s1 - s0) < 1e-6
            for q0, q1 in (((-w, w), (w, w)), ((w, w), (w, -w)), ((w, -w), (-w, -w)), ((-w, -w), (-w, w))):
                if vert:
                    c = [P(s0 + q0[0], v0, q0[1]), P(s0 + q1[0], v0, q1[1]), P(s0 + q1[0], v1, q1[1]), P(s0 + q0[0], v1, q0[1])]
                else:
                    c = [P(s0, v0 + q0[0], q0[1]), P(s0, v0 + q1[0], q1[1]), P(s1, v0 + q1[0], q1[1]), P(s1, v0 + q0[0], q0[1])][::-1]
                T.append([c[0], c[1], c[2]])
                T.append([c[0], c[2], c[3]])
        for v, w in ((h, 0.022), (h - 0.14, 0.012), (0.10, 0.014)):
            bar(0, v, L, v, w)
        k = max(1, round(L / pitch))
        for i in range(k):
            bar((i + 0.5) * L / k, 0.10, (i + 0.5) * L / k, h - 0.14, 0.009)
        kp = max(1, round(L / post))
        for i in range(kp + 1):
            bar(i * L / kp, 0.0, i * L / kp, h + 0.05, 0.02)
        m.add("trim", np.array(T), col)


# ================================================================== carving
class Relief:
    """Height field over (t, y) built from strokes and lumps; laid on a wall it reads as carved stone."""

    def __init__(self, t0, t1, y0, y1, c):
        self.x = np.arange(t0, t1 + c, c)
        self.y = np.arange(y0, y1 + c, c)
        self.X, self.Y = np.meshgrid(self.x, self.y)
        self.H = np.zeros(self.X.shape) - 0.03

    def lump(self, x, y, rx, ry, h, a=0.0):
        dx, dy = self.X - x, self.Y - y
        ca, sa = np.cos(a), np.sin(a)
        u, v = (dx * ca + dy * sa) / rx, (-dx * sa + dy * ca) / ry
        self.H = np.maximum(self.H, h * np.sqrt(np.maximum(1 - u * u - v * v, 0)) - 0.03 * (u * u + v * v > 1))
        return self

    def stroke(self, pts, r0, r1, h, k=24):
        """Tapered tube along a smooth curve through pts."""
        p = np.asarray(pts, float)
        s = np.linspace(0, len(p) - 1, k)
        i = np.clip(s.astype(int), 0, len(p) - 2)
        f = (s - i)[:, None]
        P0, P1, P2, P3 = p[np.maximum(i - 1, 0)], p[i], p[i + 1], p[np.minimum(i + 2, len(p) - 1)]
        q = 0.5 * (2 * P1 + (P2 - P0) * f + (2 * P0 - 5 * P1 + 4 * P2 - P3) * f ** 2 + (3 * P1 - P0 - 3 * P2 + P3) * f ** 3)
        for j, (x, y) in enumerate(q):
            r = r0 + (r1 - r0) * j / (k - 1)
            self.lump(x, y, r, r, h * (0.55 + 0.45 * r / max(r0, r1)))
        return self

    def scroll(self, x, y, r, w, h, sgn=1, turns=1.4, a0=0.0):
        k = np.linspace(0, 1, 12)
        a = a0 + sgn * k * turns * 2 * np.pi
        q = np.column_stack([x + r * (1 - 0.8 * k) * np.cos(a), y + r * (1 - 0.8 * k) * np.sin(a)])
        return self.stroke(q, w, w * 0.6, h, 36).lump(x, y, w * 1.1, w * 1.1, h * 1.15)

    def leaf(self, x, y, a, l, w, h):
        """Acanthus leaf: a rib with side lobes."""
        d, s = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)])
        o = np.array([x, y])
        self.stroke([o, o + d * l * 0.55 + s * w * 0.1, o + d * l], w * 0.35, w * 0.12, h)
        for i in range(3):
            c = o + d * l * (0.2 + 0.25 * i)
            for sg in (-1, 1):
                self.lump(*(c + s * sg * w * (0.55 - 0.12 * i)), w * 0.5, w * 0.2, h * 0.72, a + sg * 0.8)
        return self

    def putto(self, x, y, s, h, lean=0.0, sg=1):
        """A small winged child: head, body, limbs."""
        c, q = np.cos(lean), np.sin(lean)
        R = lambda u, v: (x + (u * sg * c - v * q) * s, y + (u * sg * q + v * c) * s)  # noqa: E731
        self.lump(*R(0, 0), 0.17 * s, 0.25 * s, h, lean)
        self.lump(*R(0.03, 0.36), 0.115 * s, 0.13 * s, h * 1.1)
        self.stroke([R(0.1, 0.15), R(0.3, 0.2), R(0.42, 0.36)], 0.065 * s, 0.045 * s, h * 0.8, 8)
        self.stroke([R(-0.1, 0.12), R(-0.24, 0.0), R(-0.2, -0.16)], 0.065 * s, 0.045 * s, h * 0.7, 8)
        self.stroke([R(0.06, -0.18), R(0.26, -0.26), R(0.36, -0.5)], 0.09 * s, 0.05 * s, h * 0.9, 9)
        self.stroke([R(-0.06, -0.2), R(-0.12, -0.42), R(-0.3, -0.56)], 0.09 * s, 0.05 * s, h * 0.75, 9)
        for i in range(3):
            self.stroke([R(-0.08, 0.16), R(-0.3 - 0.05 * i, 0.38 - 0.08 * i)], 0.05 * s, 0.03 * s, h * 0.5, 5)
        return self

    def mesh(self, mirror=False):
        H = np.maximum(self.H, self.H[:, ::-1]) if mirror else self.H
        from scipy.ndimage import gaussian_filter
        H = gaussian_filter(H, 0.4)
        deep = np.clip(H, 0, 0.12) / 0.12  # veins and folds, so lumps read as leaves and cloth
        H = H - deep * 0.045 * (0.5 + 0.5 * np.sin(self.X * 30 + 3.0 * np.sin(self.Y * 9))) - deep * 0.035 * (0.5 + 0.5 * np.sin(self.Y * 34 + 3 * np.sin(self.X * 11)))
        cav = np.clip(0.82 + (H - gaussian_filter(H, 2.5)) * 8.0, 0.45, 1.15)
        gy, gx = np.gradient(H, self.y, self.x)
        N = np.stack([-gx, -gy, np.ones_like(H)], -1)
        N /= np.linalg.norm(N, axis=-1, keepdims=True)
        V = np.stack([self.X, self.Y, H], -1)
        a, b, c, d = np.s_[:-1, :-1], np.s_[:-1, 1:], np.s_[1:, 1:], np.s_[1:, :-1]
        keep = np.maximum.reduce([H[a], H[b], H[c], H[d]]) > 0.0
        T = lambda A: np.stack([A[a][keep], A[b][keep], A[c][keep], A[a][keep], A[c][keep], A[d][keep]], 1).reshape((-1, 3) + A.shape[2:])  # noqa: E731
        return T(V), T(N), T(cav)


def place(m, fr, tpl, col, mat="stone", s=1.0, flip=False):
    """Put a carved template (t, y, n triangles, normals, cavity shade) into a frame."""
    if m.far:
        return
    V, N, C = tpl
    if flip:
        V, N, C = V[:, ::-1] * [-1, 1, 1], N[:, ::-1] * [-1, 1, 1], C[:, ::-1]
    P = fr(V[..., 0] * s, V[..., 1] * s, V[..., 2] * s)
    Nw = N[..., 0:1] * fr.t + N[..., 1:2] * UP + N[..., 2:3] * fr.n
    m.add(mat, P, C[..., None] * np.asarray(col), N=Nw)


class Clay:
    """Small free-standing sculpture: soft union of round limbs, turned into a mesh."""

    def __init__(self, k=0.05):
        self.parts, self.k, self.folds = [], k, []

    def limb(self, a, b, r0, r1=None, squash=1.0):
        self.parts.append((np.array(a, float), np.array(b, float), r0, r0 if r1 is None else r1, squash))
        return self

    def ball(self, c, r):
        r = np.broadcast_to(np.asarray(r, float), 3)
        self.parts.append((np.array(c, float), None, r, None, 1.0))
        return self

    def fold(self, depth, freq, where):
        """Grooves (hair, cloth) cut into the surface where `where(points)` holds."""
        self.folds.append((depth, freq, where))
        return self

    def mesh(self, c):
        from skimage.measure import marching_cubes
        lo = np.min([np.minimum(p[0] - np.max(p[2]), (p[1] if p[1] is not None else p[0]) - np.max(p[3] or p[2])) for p in self.parts], 0) - 2 * c - self.k
        hi = np.max([np.maximum(p[0] + np.max(p[2]), (p[1] if p[1] is not None else p[0]) + np.max(p[3] or p[2])) for p in self.parts], 0) + 2 * c + self.k
        ax = [np.arange(l, h + c, c) for l, h in zip(lo, hi)]
        G = np.stack(np.meshgrid(*ax, indexing="ij"), -1)
        acc = np.zeros(G.shape[:3])
        hard = np.full(G.shape[:3], 1e9)
        for a, b, r0, r1, _ in self.parts:
            if b is None:
                q = (G - a) / r0
                l = np.linalg.norm(q, axis=-1)
                d = (l - 1) * r0.min() * np.maximum(1, l / np.maximum(np.linalg.norm(q / r0, axis=-1) * r0.min(), 1e-6)) if np.ptp(r0) else (l - 1) * r0[0]
            else:
                ab = b - a
                t = np.clip(((G - a) @ ab) / (ab @ ab), 0, 1)
                d = np.linalg.norm(G - a - t[..., None] * ab, axis=-1) - (r0 + (r1 - r0) * t)
            acc += np.exp(-np.clip(d / self.k, -30, 30))
            hard = np.minimum(hard, d)
        f = -self.k * np.log(np.maximum(acc, 1e-13))
        cut = np.zeros(f.shape)
        for depth, (u, v, w), where in self.folds:
            s = np.sin(G[..., 0] * u + 2.2 * np.sin(G[..., 1] * v)) * np.cos(G[..., 2] * w + 1.7 * np.sin(G[..., 1] * v * 0.7))
            cut = np.maximum(cut, depth * (0.5 + 0.5 * s) * where(G))
        f = f + cut
        hard = hard + cut * 1.5
        v, i, n, _ = marching_cubes(f, 0.0, spacing=(c, c, c))
        v = v + lo
        P = v[i]
        fn = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
        g = n[i].mean(1)
        s = np.sign(np.einsum("ij,ij->i", fn, g))
        N = n[i]
        grow = np.sign((np.einsum("ij,ij->i", g, P.mean(1) - v.mean(0))).sum())
        if grow < 0:  # normals must point outward
            N, s = -N, -s
        flip = s < 0
        P[flip], N[flip] = P[flip][:, ::-1], N[flip][:, ::-1]
        soft = np.clip(0.86 + 0.16 * N[..., 1] + (f_at(hard, v, lo, c)[i] * 2.0), 0.55, 1.08)
        return P, N, soft


def f_at(field, v, lo, c):
    q = np.clip(np.round((v - lo) / c).astype(int), 0, np.array(field.shape) - 1)
    return -np.clip(field[q[:, 0], q[:, 1], q[:, 2]], 0, 0.15)


# ================================================================== output
def finish(m, group=None):
    """Welded arrays per (group, material)."""
    out = []
    for (g, mat), L in m.b.items():
        P, N, U, C, A = (np.concatenate([x[i] for x in L]) for i in range(5))
        out.append((g, mat, P.reshape(-1, 3), N.reshape(-1, 3), U.reshape(-1, 2), np.column_stack([C.reshape(-1, 3), A.reshape(-1)])))
    return out


def write_glb(path, m, anchor, materials, generator="landmarks"):
    chunks, views, accs, meshes, nodes = [], [], [], [], []
    off = 0

    def add(arr, target, ctype, typ, norm=False, mm=None):
        nonlocal off
        data = np.ascontiguousarray(arr).tobytes()
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(data), "target": target}
        if target == 34962:
            v["byteStride"] = arr.dtype.itemsize * arr.shape[1]
        views.append(v)
        data += b"\0" * (-len(data) % 4)
        chunks.append(data)
        off += len(data)
        a = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(arr), "type": typ}
        if norm:
            a["normalized"] = True
        if mm:
            a["min"], a["max"] = mm
        accs.append(a)
        return len(accs) - 1

    names, total, boxes = sorted(materials), {}, {}
    # min and max are the stored integers (glTF 2.0, 3.6.2.5): with divided values the renderer's bounds
    # shrink to a point and whole parts vanish as soon as their middle leaves the picture
    for g, mat, P, N, U, C in finish(m):
        P = P - anchor
        lo, hi = P.min(0), P.max(0)
        mid, sc = (lo + hi) / 2, max((hi - lo).max() / 2, 1e-3)
        boxes[f"{g}:{mat}"] = lo, hi
        q = np.round((P - mid) / sc * 32767).astype("<i2")
        n = np.round(np.clip(N, -1, 1) * 127).astype("i1")
        u = np.clip(np.round(U * (256 if mat != "glass" else 4096)), -32767, 32767).astype("<i2")
        c = np.round(np.clip(C, 0, 1) * 255).astype("u1")
        rec = np.zeros(len(q), dtype=[("p", "<i2", 4), ("n", "i1", 4), ("u", "<i2", 2), ("c", "u1", 4)])
        rec["p"][:, :3], rec["n"][:, :3], rec["u"], rec["c"] = q, n, u, c
        un, idx = np.unique(rec, return_inverse=True)
        tri = idx.reshape(-1, 3)
        tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
        small = len(un) < 65536
        prim = {"mode": 4, "material": names.index(mat), "attributes": {
            "POSITION": add(un["p"], 34962, 5122, "VEC3", True, ([int(v) for v in un["p"][:, :3].min(0)], [int(v) for v in un["p"][:, :3].max(0)])),
            "NORMAL": add(un["n"], 34962, 5120, "VEC3", True),
            "TEXCOORD_0": add(un["u"], 34962, 5122, "VEC2"),
            "COLOR_0": add(un["c"], 34962, 5121, "VEC4", True)},
            "indices": add(tri.astype("<u2" if small else "<u4").reshape(-1, 1), 34963, 5123 if small else 5125, "SCALAR")}
        meshes.append({"name": f"{g}:{mat}", "primitives": [prim]})
        nodes.append({"name": f"{g}:{mat}", "mesh": len(meshes) - 1, "translation": [float(v) for v in mid], "scale": [float(sc)] * 3})
        total[g] = total.get(g, 0) + len(tri)
    doc = {"asset": {"version": "2.0", "generator": generator}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
           "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
           "materials": [{"name": k, "pbrMetallicRoughness": {"baseColorFactor": [*materials[k].get("factor", (1, 1, 1)), 1], "metallicFactor": materials[k].get("metal", 0), "roughnessFactor": materials[k]["rough"]}} for k in names],
           "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": off}]}
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    body = b"".join(chunks)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(body)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(body), b"BIN\0") + body)
    check_glb(path, boxes)
    return total


def check_glb(path, boxes):
    """Load the file back: the stored box of every mesh, unpacked and moved as a renderer does it, must equal the box of
    the points in the file and the box of the model that went in (metres, relative to the anchor)."""
    with open(path, "rb") as f:
        b = f.read()
    n = struct.unpack("<I", b[12:16])[0]
    d, body = json.loads(b[20:20 + n]), b[28 + n:]
    seen = set()
    for node in d["nodes"]:
        mesh = d["meshes"][node["mesh"]]
        a = d["accessors"][mesh["primitives"][0]["attributes"]["POSITION"]]
        v = d["bufferViews"][a["bufferView"]]
        raw = np.frombuffer(body, "<i2", a["count"] * v["byteStride"] // 2, v["byteOffset"]).reshape(a["count"], -1)[:, :3]
        real = lambda q: np.asarray(q, float) / 32767 * node["scale"] + node["translation"]  # noqa: E731, B023
        tol = 1.01 * node["scale"][0] / 32767 + 1e-6
        want = boxes[mesh["name"]]
        for stored, points, model in ((a["min"], raw.min(0), want[0]), (a["max"], raw.max(0), want[1])):
            if np.abs(real(stored) - real(points)).max() > 1e-9 or np.abs(real(stored) - model).max() > tol:
                raise ValueError(f"{path}: {mesh['name']} stores box corner {real(stored)}, points {real(points)}, model {model}")
        seen.add(mesh["name"])
    if seen != set(boxes):
        raise ValueError(f"{path}: meshes missing: {set(boxes) - seen}")
    print(f"  {path}: {len(seen)} mesh boxes checked against their points")


def write_col(path, tris, anchor):
    P = np.vstack([np.asarray(t, float).reshape(-1, 3) for t in tris]) - anchor
    un, idx = np.unique(np.round(P, 3), axis=0, return_inverse=True)
    idx = idx.reshape(-1, 3)
    idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
    with open(path, "wb") as f:
        f.write(struct.pack("<II", len(un), len(idx)) + un.astype("<f4").tobytes() + idx.astype("<u4").tobytes())
    return len(idx)


__all__ = [k for k in globals() if not k.startswith("_")]
_ = MultiPolygon, Polygon
