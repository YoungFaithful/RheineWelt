"""Car bodies out of formulas. A body is one smooth function of space (below nought inside); its skin is found by rays, so every
point has its exact place and normal, however coarse the net. Seams, lamps, grilles and windows are outlines drawn on the skin;
the net is cut along them (constrained Delaunay), and each piece may lie some way into the body.
Frame of the game: metres, x right, y up, -z forwards, road at y = 0. Only the right half is made, the left is its mirror."""
import json, math, struct
import numpy as np
from mathutils import Vector, kdtree
from mathutils.geometry import delaunay_2d_cdt


class Level:
    """How finely a shape is made. `off`: how far a drawn line may leave its curve; `step`: longest edge along it; `size`, `least`,
    `bend`: widest and closest cells of the net, and the turn of the skin, in degrees, that splits one; `round`: share of the
    sides of turned pieces; `deep`: seams are grooves, otherwise dark lines; none of them if `seams` is off."""
    def __init__(self, off, step, size, least, bend, round, deep, seams=True):
        self.off, self.step, self.size, self.least, self.bend, self.round, self.deep, self.seams = off, step, size, least, bend, round, deep, seams


FINE = Level(.0006, .055, .14, .017, 6.8, .8, True)
NEAR = Level(.0045, .2, .26, .06, 17, .36, False)
FAR = Level(.035, 1.4, .8, .2, 50, .2, False, False)
Q = FINE


def set_level(q):
    global Q
    Q = q


def lin(h):
    """'#rrggbb' as linear light."""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in c)


# ---------------------------------------------------------------- formulas
def smax(a, b, r, p=2.4):
    """The greater of two, the edge between them rounded with about r metres."""
    u, v = np.maximum(a + r, 0), np.maximum(b + r, 0)
    return np.minimum(np.maximum(a, b), -r) + (u ** p + v ** p) ** (1 / p)


def smin(a, b, r): return -smax(-a, -b, r)


def curve(knots, soft=.03):
    """A smooth line through (at, value) pairs, corners rounded over `soft`."""
    x, y = np.array(knots, float).T
    t = np.arange(x[0] - 6 * soft - .5, x[-1] + 6 * soft + .5, soft / 6)
    slope0, slope1 = (y[1] - y[0]) / (x[1] - x[0]), (y[-1] - y[-2]) / (x[-1] - x[-2])
    v = np.interp(t, x, y) + np.minimum(t - x[0], 0) * slope0 + np.maximum(t - x[-1], 0) * slope1
    k = np.exp(-.5 * (np.arange(-18, 19) / 6) ** 2)
    w = np.convolve(np.pad(v, 18, mode="edge"), k / k.sum(), "valid")
    return lambda q: np.interp(q, t, w)


def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Body:
    def __init__(self, f): self.f = f

    def normal(self, p, e=1.2e-3):
        x, y, z = p.T
        n = np.stack([self.f(x + e, y, z) - self.f(x - e, y, z), self.f(x, y + e, z) - self.f(x, y - e, z), self.f(x, y, z + e) - self.f(x, y, z - e)], 1)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

    def hit(self, o, d, far=1.6, steps=64):
        """First point of the skin on rays that come in from outside: o + t d, t from `far` down. nan = missed."""
        g = lambda t: self.f(*(o + d * t[:, None]).T)
        n = len(o)
        lo, hi = np.full(n, np.nan), np.full(n, float(far))
        for t in np.linspace(far, 0, steps):
            todo = np.isnan(lo)
            if not todo.any(): break
            v = self.f(*(o[todo] + d[todo] * t).T)
            i = np.where(todo)[0]
            lo[i[v <= 0]] = t
            hi[i[v > 0]] = t
        miss = np.isnan(lo)
        lo = np.where(miss, 0, lo)
        for _ in range(26):
            m = (lo + hi) / 2
            out = g(m) > 0
            hi, lo = np.where(out, m, hi), np.where(out, lo, m)
        p = o + d * ((lo + hi) / 2)[:, None]
        p[miss] = np.nan
        return p


class Wall:
    """The skin seen from all round: (s, y), s = way along the car from the middle of its nose to the middle of its tail."""
    def __init__(self, body, front, rear, high=(.95, .9), at=.6):
        self.body, self.z0, self.z1, self.high = body, front, rear, high
        a = np.linspace(0, math.pi / 2, 400)
        def fan(z, sign):
            p = body.hit(np.tile((0, at, z), (400, 1)).astype(float), np.stack([np.sin(a), a * 0, sign * np.cos(a)], 1))
            return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        self.a, self.f, self.r = a, fan(front, -1), fan(rear, 1)
        self.s0 = self.f[-1]; self.s1 = self.s0 + rear - front; self.end = self.s1 + self.r[-1]

    def _zr(self, y): return self.z1 - self.high[1] * np.maximum(0, y - self.high[0])

    def rays(self, q):
        s, y = q[:, 0], q[:, 1]
        af, ar = np.interp(s, self.f, self.a), np.interp(self.end - s, self.r, self.a)
        zr = self._zr(y)
        z = self.z0 + (s - self.s0)
        bend = self.z1 - .55  # high up the straight side is a little shorter
        z = np.where(z > bend, bend + (z - bend) * (zr - bend) / .55, z)
        front, rear = s < self.s0, s > self.s1
        o = np.stack([s * 0, y, np.where(front, self.z0, np.where(rear, zr, z))], 1)
        d = np.stack([np.where(front, np.sin(af), np.where(rear, np.sin(ar), 1)), y * 0, np.where(front, -np.cos(af), np.where(rear, np.cos(ar), 0))], 1)
        return o, d

    def place(self, q): return self.body.hit(*self.rays(np.asarray(q, float)))

    def side(self, z, y=0.):
        """s of a place on the flank."""
        zr = float(self._zr(np.array(y))); bend = self.z1 - .55
        if z > bend: z = bend + (z - bend) * .55 / (zr - bend)
        return self.s0 + z - self.z0

    def end_x(self, x, y, rear=False):
        """s of a place seen from the front or from behind."""
        s = np.linspace(self.s1 - .02, self.end, 500)[::-1] if rear else np.linspace(0, self.s0 + .02, 500)
        p = self.place(np.stack([s, np.full(500, float(y))], 1))[:, 0]
        ok = ~np.isnan(p)
        return float(np.interp(x, np.maximum.accumulate(p[ok]), s[ok]))


class Top:
    """The skin seen from above: (x, z)."""
    def __init__(self, body): self.body = body
    def place(self, q):
        q = np.asarray(q, float)
        return self.body.hit(np.stack([q[:, 0], q[:, 0] * 0 + .5, q[:, 1]], 1), np.tile((0., 1., 0.), (len(q), 1)), far=1.3)


# ---------------------------------------------------------------- outlines
def fewer(p, off, closed=True):
    """The line without the points it can spare."""
    p = np.array(p, float)
    if len(p) < 4: return [tuple(q) for q in p]
    def cut(a, b):
        if b - a < 2: return []
        d = p[b] - p[a]; l = np.linalg.norm(d); m = p[a + 1:b] - p[a]
        away = np.abs(m[:, 0] * d[1] - m[:, 1] * d[0]) / l if l > 1e-9 else np.linalg.norm(m, axis=1)
        k = int(away.argmax())
        return [] if away[k] < off else cut(a, a + 1 + k) + [a + 1 + k] + cut(a + 1 + k, b)
    if not closed: return [tuple(p[i]) for i in [0] + cut(0, len(p) - 1) + [len(p) - 1]]
    k = int(np.linalg.norm(p - p[0], axis=1).argmax())
    p = np.concatenate([p, p[:1]])
    keep = [0] + cut(0, k) + [k] + cut(k, len(p) - 1)
    return [tuple(p[i]) for i in keep]


def dense(p, d=.02, closed=True):
    p = [np.array(q, float) for q in p]
    out = []
    for a, b in zip(p, p[1:] + p[:1] if closed else p[1:]):
        n = max(1, math.ceil(np.linalg.norm(b - a) / d))
        out += [tuple(a + (b - a) * k / n) for k in range(n)]
    return out if closed else out + [tuple(p[-1])]


def rounded(p, r, closed=True, n=6):
    """Corners rounded; r one number, or one for each corner."""
    p = [np.array(q, float) for q in p]
    m, out = len(p), []
    for i, b in enumerate(p):
        k = r[i] if hasattr(r, "__len__") else r
        if (not closed and i in (0, m - 1)) or not k: out.append(tuple(b)); continue
        a, c = p[i - 1], p[(i + 1) % m]
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        k = min(k, lu * .49, lv * .49)
        s, e = b + u / lu * k, b + v / lv * k
        out += [tuple(s * (1 - t) ** 2 + 2 * b * t * (1 - t) + e * t * t) for t in np.linspace(0, 1, n)]
    return out


def ring(x, y, r, n=28, ry=None): return [(x + r * math.cos(2 * math.pi * k / n), y + (ry or r) * math.sin(2 * math.pi * k / n)) for k in range(n)]


def strip(p, w):
    """A band of width w along a line."""
    p = np.array(p, float)
    t = np.gradient(p, axis=0); t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    n = np.stack([-t[:, 1], t[:, 0]], 1) * w / 2
    return [tuple(q) for q in np.concatenate([p + n, (p - n)[::-1]])]


def inside(poly, q):
    """Which of the points lie in the outline."""
    a = np.array(poly, float); b = np.roll(a, -1, 0)
    hit = np.zeros(len(q), bool)
    for (ax, ay), (bx, by) in zip(a, b):
        if ay == by: continue
        c = (ay > q[:, 1]) != (by > q[:, 1])
        hit ^= c & (q[:, 0] < (bx - ax) * (q[:, 1] - ay) / (by - ay) + ax)
    return hit


# ---------------------------------------------------------------- shapes
class Geo:
    """Triangles by surface; points that agree in place, normal and colour are joined when the file is written."""
    def __init__(self): self.bags = {}

    def add(self, surface, p, n, c, uv=None):
        """p, n: (k, 3, 3); c: one colour or (k, 3, 3). Turned so that the front follows the normals."""
        p, n = np.asarray(p, float).reshape(-1, 3, 3), np.asarray(n, float).reshape(-1, 3, 3)
        if not len(p): return
        c = np.broadcast_to(np.asarray(lin(c) if isinstance(c, str) else c, float), p.shape).copy()
        uv = np.zeros((len(p), 3, 2)) if uv is None else np.asarray(uv, float)
        m = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        keep = np.linalg.norm(m, axis=1) > 1e-10
        flip = (m * n.sum(1)).sum(1) < 0
        for a in (p, n, c, uv): a[flip] = a[flip][:, ::-1]
        self.bags.setdefault(surface, []).append([a[keep] for a in (p, n, c, uv)])

    def quads(self, surface, a, b, c, d, colour, normals=None):
        """Rows of corners in order round each quad; flat unless four normals are given."""
        a, b, c, d = (np.asarray(q, float).reshape(-1, 3) for q in (a, b, c, d))
        if normals is None:
            m = np.cross(c - a, d - b); m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-12)
            normals = (m,) * 4
        na, nb, nc, nd = (np.asarray(q, float).reshape(-1, 3) for q in normals)
        self.add(surface, np.stack([a, b, c], 1), np.stack([na, nb, nc], 1), colour)
        self.add(surface, np.stack([a, c, d], 1), np.stack([na, nc, nd], 1), colour)

    def net(self, surface, p, colour, closed=False, flip=False):
        """A smooth skin over rows of points (rows, cols, 3)."""
        p = np.asarray(p, float)
        du = np.gradient(p, axis=0)
        dv = (np.roll(p, -1, 1) - np.roll(p, 1, 1)) if closed else np.gradient(p, axis=1)
        n = np.cross(du, dv); n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        if flip: n = -n
        if closed: p, n = (np.concatenate([q, q[:, :1]], 1) for q in (p, n))
        g = lambda q: (q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:])
        self.quads(surface, *g(p), colour, normals=g(n))

    def turned(self, surface, at, axis, outline, colour, sides=24):
        """A turned piece: [radius, along the axis] from the outside to the middle, looking along the axis."""
        sides = max(8, round(sides * Q.round))
        k = np.array(axis, float); k /= np.linalg.norm(k)
        u = np.cross(k, (0, 1, 0) if abs(k[1]) < .9 else (1, 0, 0)); u /= np.linalg.norm(u); v = np.cross(k, u)
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        o = np.array(outline, float)
        rim = np.cos(a)[:, None] * u + np.sin(a)[:, None] * v
        p = np.array(at) + o[:, 0, None, None] * rim[None] + o[:, 1, None, None] * k
        t = np.gradient(o, axis=0)
        n = -t[:, 1, None, None] * -rim[None] + -t[:, 0, None, None] * k
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-12)
        p, n = (np.concatenate([q, q[:, :1]], 1) for q in (p, n))
        g = lambda q: (q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:])
        self.quads(surface, *g(p), colour, normals=g(n))

    def tube(self, surface, path, r, colour, sides=10, flat=1.):
        sides = max(4, round(sides * Q.round))
        if not Q.deep and len(path) > 6: path, r = path[::3], r[::3] if hasattr(r, "__len__") else r
        p = np.array(path, float); t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
        up = np.array((0, 1., 0)) if abs(t[:, 1]).max() < .95 else np.array((1., 0, 0))
        u = np.cross(t, up); u /= np.linalg.norm(u, axis=1, keepdims=True); v = np.cross(u, t)
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        r = np.broadcast_to(r, len(p))[:, None, None]
        rim = np.cos(a)[None, :, None] * u[:, None] + np.sin(a)[None, :, None] * v[:, None] * flat
        q = p[:, None] + r * rim
        n = rim / np.linalg.norm(rim, axis=2, keepdims=True)
        q, n = (np.concatenate([m, m[:, :1]], 1) for m in (q, n))
        g = lambda m: (m[:-1, :-1], m[1:, :-1], m[1:, 1:], m[:-1, 1:])
        self.quads(surface, *g(q), colour, normals=g(n))
        for i, s in ((0, -1), (-1, 1)):
            m = np.tile(t[i] * s, (sides, 3, 1))
            self.add(surface, np.stack([np.tile(p[i], (sides, 1)), q[i, :-1], q[i, 1:]], 1), m, colour)

    def block(self, surface, at, size, colour, r=.02, power=4, rows=10, cols=20, turn=0.):
        """A box with soft edges: centre, half sizes; turned about x."""
        rows, cols = max(4, round(rows * Q.round)), max(8, round(cols * Q.round / 4) * 4)
        a = np.linspace(-math.pi / 2, math.pi / 2, rows)[:, None]; b = np.linspace(0, 2 * math.pi, cols, endpoint=False)[None]
        s = lambda v: np.sign(v) * np.abs(v) ** (2 / power)
        p = np.stack([s(np.cos(a)) * s(np.cos(b)), s(np.sin(a)) * np.ones_like(b), s(np.cos(a)) * s(np.sin(b))], 2) * size
        c, q = math.cos(turn), math.sin(turn)
        p = np.stack([p[..., 0], p[..., 1] * c - p[..., 2] * q, p[..., 1] * q + p[..., 2] * c], 2) + np.array(at)
        self.net(surface, p, colour, closed=True)
        # outwards, whatever the order of the rows
        bag = self.bags[surface]
        for part in bag[-2:]:
            m = (part[1].mean(1) * (part[0].mean(1) - np.array(at))).sum(1) < 0
            part[1][m] *= -1
            for x in part: x[m] = x[m][:, ::-1]

    def mirror(self, names=lambda s: s):
        """The other half."""
        out = Geo()
        for s, parts in self.bags.items():
            out.bags[names(s)] = [[(a * (-1, 1, 1))[:, ::-1] if k < 2 else a[:, ::-1] for k, a in enumerate(p)] for p in parts]
        return out

    def join(self, other):
        for s, parts in other.bags.items(): self.bags.setdefault(s, []).extend(parts)
        return self

    def count(self): return {s: sum(len(p[0]) for p in b) for s, b in self.bags.items()}

    def arrays(self, surface):
        p, n, c, uv = (np.concatenate([b[k] for b in self.bags[surface]]).reshape(-1, w) for k, w in enumerate((3, 3, 3, 2)))
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        key = np.concatenate([np.round(p * 8192), np.round(n * 100), np.round(c * 255), np.round(uv * 4096)], 1).astype(np.int32)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        i = back.reshape(-1, 3)
        i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
        return p[first].astype(np.float32), n[first], c[first], uv[first].astype(np.float32), i.reshape(-1)


# ---------------------------------------------------------------- the net
SEAM = lin("#050506")  # known again by being this very one


class Net:
    """One view of the skin with pieces drawn on it."""
    def __init__(self, view, outline, fine=1., bend=1., base=("paint", (1, 1, 1)), depth=0., lined=None, exact=False):
        self.lined = lined  # height above which one looks at it from inside
        self.view, self.outline, self.fine, self.bend = view, dense(outline if exact else fewer(outline, Q.off), Q.step), (Q.size * fine, Q.least * fine), math.radians(Q.bend * bend)
        self.items = []; self.base = (*base, depth, None, None)

    def add(self, poly, surface, colour, depth=0., wall="#08090a", along=None):
        """Later pieces lie over earlier ones. depth: metres into the body, square to the skin or `along` a direction."""
        if len(poly) < 3: return self
        self.items.append((dense(fewer(poly, Q.off), Q.step), (surface, lin(colour) if isinstance(colour, str) else colour, depth, wall, along)))
        return self

    def seam(self, line, w=.0045, depth=.011, colour="#050506"):
        if not Q.seams: return self
        line = dense(fewer(line, Q.off, False), Q.step, False)
        self.add(strip(line, w if Q.deep else w * 1.3), "trim", SEAM if colour == "#050506" else colour, depth if Q.deep else 0., colour)
        return self

    def _points(self):
        """Close where the skin bends, wide where it is flat."""
        o = np.array(self.outline); lo, hi = o.min(0), o.max(0)
        size, least = self.fine
        n = np.ceil((hi - lo) / size).astype(int)
        cells = np.stack(np.meshgrid(np.arange(n[0]), np.arange(n[1]), indexing="ij"), -1).reshape(-1, 2) * size + lo
        got = []
        while len(cells):
            c = np.stack([cells + np.array(k) * size for k in ((0, 0), (1, 0), (0, 1), (1, 1), (.5, .5))], 1)
            m = self.view.body.normal(self.view.place(c.reshape(-1, 2))).reshape(-1, 5, 3)
            turn = np.nanmin((m * m[:, 4:5]).sum(2), 1)
            split = (turn < math.cos(self.bend)) & (size / 2 >= least)
            got.append(np.concatenate([c[~split, 4], np.full(((~split).sum(), 1), size)], 1))
            cells = (cells[split][:, None] + np.array(((0, 0), (1, 0), (0, 1), (1, 1))) * size / 2).reshape(-1, 2)
            size /= 2
        q = np.concatenate(got)
        return q[inside(self.outline, q[:, :2])]

    def build(self, g):
        pts, edges = [], []
        for q in [self.outline] + [i[0] for i in self.items]:
            i = len(pts); pts.extend(q); edges += [(i + k, i + (k + 1) % len(q)) for k in range(len(q))]
        tree = kdtree.KDTree(len(pts))
        for i, p in enumerate(pts): tree.insert((*p, 0), i)
        tree.balance()
        pts += [(x, y) for x, y, s in self._points() if tree.find((x, y, 0))[2] > s * .42]
        vs, _, faces, *_ = delaunay_2d_cdt([Vector(p) for p in pts], edges, [], 0, 1e-6)
        q = np.array([tuple(v) for v in vs]); f = np.array(faces)
        mid = q[f].mean(1)
        keep = inside(self.outline, mid); f, mid = f[keep], mid[keep]
        kind = np.full(len(f), -1)
        for k, (poly, _) in enumerate(self.items):
            a = np.array(poly); near = np.where(((mid >= a.min(0)) & (mid <= a.max(0))).all(1))[0]
            kind[near[inside(poly, mid[near])]] = k
        p = self.view.place(q); bad = np.isnan(p).any(1)
        n = self.view.body.normal(np.where(np.isnan(p), 0, p))
        what = lambda k: self.base if k < 0 else self.items[k][1]
        def sunk(i, w):
            if w[4] is None: return p[i] - n[i] * w[2]
            return p[i] + np.array(w[4]) * w[2]
        ok = ~bad[f].any(1)
        for k in np.unique(kind):
            w = what(k); t = f[(kind == k) & ok]
            if w[0]: g.add(w[0], sunk(t, w), n[t], w[1])
            # seen from the seat too: trim has only one side, and the game lays its cloth on what looks inwards
            if Q.deep and self.lined is not None and w[0] in ("trim", "plastic") and w[2] < .02:
                b = t[(p[t][:, :, 1] > self.lined).all(1)]
                if len(b): g.add(w[0], p[b] - n[b] * .009, -n[b], "#2c2c24" if w[1] is SEAM else "#0b0c0d")
        # the edge between a piece and a deeper one
        sides = {}
        for t in np.where(ok)[0]:
            a, b, c = f[t]
            for i, j in ((a, b), (b, c), (c, a)): sides.setdefault((min(i, j), max(i, j)), []).append(t)
        for (i, j), ts in sides.items():
            if len(ts) != 2: continue
            a, b = what(kind[ts[0]]), what(kind[ts[1]])
            if a is b or (a[2], a[4]) == (b[2], b[4]): continue
            up, low, t = (a, b, ts[1]) if a[2] < b[2] else (b, a, ts[0])
            c = [sunk(i, up), sunk(j, up), sunk(j, low), sunk(i, low)]
            m = np.cross(c[2] - c[0], c[3] - c[1]); l = np.linalg.norm(m)
            if l < 1e-10: continue
            m /= l
            k = [v for v in f[t] if v not in (i, j)][0]
            if np.dot(m, p[k] - (p[i] + p[j]) / 2) < 0: m = -m
            wall = low[3] if isinstance(low[3], tuple) else ("trim", low[3])
            g.quads(wall[0], *[v[None] for v in c], wall[1], normals=(m[None],) * 4)
        return g


# ---------------------------------------------------------------- the file
def write_glb(path, tree, materials, pictures=(), extras=None, note="tools/assets/vehicles/cars"):
    """tree: [name, place, Geo or None, children]; the surfaces of a Geo are names of materials; `uv` where a material has a picture."""
    blob, views, acc, meshes, nodes, used = bytearray(), [], [], [], [], []
    def raw(b, **k):
        while len(blob) % 4: blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(b), **k}); blob.extend(b); return len(views) - 1
    def put(a, kind, comp, norm=False, target=34962, stride=None):
        e = {"bufferView": raw(a.tobytes(), target=target, **({"byteStride": stride} if stride else {})), "componentType": comp, "count": len(a) if a.ndim > 1 else a.size, "type": kind}
        if norm: e["normalized"] = True
        if kind == "VEC3" and comp == 5126: e["min"], e["max"] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(e); return len(acc) - 1
    def prim(g, s):
        p, n, c, uv, i = g.arrays(s)
        if s not in used: used.append(s)
        c4 = np.ones((len(c), 4)); c4[:, :3] = np.clip(c, 0, 1)
        wide = len(p) >= 65536
        at = {"POSITION": put(p, "VEC3", 5126, stride=12), "NORMAL": put(np.concatenate((np.round(n * 127), np.zeros((len(n), 1))), 1).astype(np.int8), "VEC3", 5120, True, stride=4), "COLOR_0": put(np.round(c4 * 65535).astype(np.uint16), "VEC4", 5123, True, stride=8)}
        if "baseColorTexture" in materials[s]["pbrMetallicRoughness"]: at["TEXCOORD_0"] = put(uv, "VEC2", 5126, stride=8)
        return {"attributes": at, "indices": put(i.astype(np.uint32 if wide else np.uint16), "SCALAR", 5125 if wide else 5123, target=34963), "material": used.index(s)}
    def node(name, at, g, kids):
        """One mesh per surface: the game asks for the material of a mesh."""
        me = len(nodes); nodes.append({"name": name, **({"translation": list(at)} if at else {})}); below = []
        if g is not None:
            for s in g.bags:
                mesh = {"name": f"{name}_{s}" if len(g.bags) > 1 else name, "primitives": [prim(g, s)]}
                meshes.append(mesh)
                if len(g.bags) == 1 and not kids: nodes[me]["mesh"] = len(meshes) - 1
                else: nodes.append({"name": mesh["name"], "mesh": len(meshes) - 1}); below.append(len(nodes) - 1)
        below += [node(*k) for k in kids]
        if below: nodes[me]["children"] = below
        return me
    top = node(*tree)
    doc = {"asset": {"version": "2.0", "generator": note}, "extensionsUsed": ["KHR_mesh_quantization", "KHR_materials_emissive_strength", "KHR_materials_unlit"], "extensionsRequired": ["KHR_mesh_quantization"],
           "scene": 0, "scenes": [{"nodes": [top], **({"extras": extras} if extras else {})}], "nodes": nodes, "meshes": meshes, "materials": [{"name": s, **materials[s]} for s in used], "accessors": acc}
    if pictures:
        doc["images"] = [{"bufferView": raw(data), "mimeType": mime} for data, mime in pictures]
        doc["textures"] = [{"source": i, **({"extensions": {"EXT_texture_webp": {"source": i}}} if m == "image/webp" else {})} for i, (_, m) in enumerate(pictures)]
        if any(m == "image/webp" for _, m in pictures): doc["extensionsUsed"].append("EXT_texture_webp")
    while len(blob) % 4: blob.append(0)
    doc["bufferViews"] = views; doc["buffers"] = [{"byteLength": len(blob)}]
    j = json.dumps(doc, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(blob)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(blob), 0x004E4942) + blob)
