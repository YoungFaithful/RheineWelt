"""Gothic building parts for the landmark models: pointed openings, tracery, buttresses, string courses, slate roofs,
octagonal spires. Everything is made in code. Conventions as in geom.py: t to the right seen from outside, y up, n outward."""
import numpy as np
from geom import Frame, Mesh, Op, band, box, fill, flat, lathe, lin, quad, rect, reveal, shade, skirt, tube
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

BRICK, BRICK2 = lin("#AE7866"), lin("#926252")  # wall, arches and plinth
STONE, STONED = lin("#A79C80"), lin("#6E6858")  # sandstone: clean and weathered
SLATE, SLATED, LEAD = lin("#5B6067"), lin("#4B5057"), lin("#7F868B")
GOLD, IRON, OAK, DARK = lin("#D9A93A"), lin("#26292C"), lin("#5A3B26"), (0., 0., 0.)
A2 = lambda *p: np.array(p, float)  # noqa: E731


class Pointed(Op):
    """Pointed opening: centre t, width w, sill y0, crown y1; k = radius of the two arcs in widths (1 = equilateral)."""

    def __init__(self, t, w, y0, y1, k=1.0, seg=7):
        self.R, self.k = k * w, k
        super().__init__(t, w, y0, y1, float(np.sqrt(max(self.R ** 2 - (self.R - w / 2) ** 2, 1e-6))), seg)

    @property
    def spring(self):
        return self.y1 - self.rise

    def grow(self, b, down=None):
        w, R = self.w + 2 * b, self.R + b
        o = Pointed(self.t, w, self.y0 - (b if down is None else down), 0, R / w, self.seg)
        o.y1 = self.spring + o.rise
        return o

    def top(self, t):
        d = abs(t - self.t)
        c = self.R - self.w / 2
        return self.spring + float(np.sqrt(max(self.R ** 2 - (d + c) ** 2, 0)))

    def ring(self):
        h, c, s = self.w / 2, self.R - self.w / 2, self.spring
        a = np.linspace(0, np.arccos(np.clip(c / self.R, -1, 1)), self.seg + 1)
        r = np.column_stack([self.t - c + self.R * np.cos(a), s + self.R * np.sin(a)])
        l = np.column_stack([2 * self.t - r[::-1, 0], r[::-1, 1]])[1:]
        return np.vstack([[(self.t - h, self.y0), (self.t + h, self.y0)], r, l])


def ccw(r):
    r = np.asarray(r, float)
    a = np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])
    return r if a > 0 else r[::-1]


def polys(g):
    return [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon" and p.area > 1e-4]


def plate(m, mat, fr, g, n0, n1, col, back=False, edges=True):
    """A flat cut-out (shapely, in t/y) as a slab from n0 to n1."""
    for p in polys(g):
        ho = [ccw(np.array(q.coords)[:-1])[::-1] for q in p.interiors]
        ex = ccw(np.array(p.exterior.coords)[:-1])
        fill(m, mat, fr, [ex, *ho], n1, col)
        if back:
            q = Frame(fr(0, 0, 0), -fr.t)
            fill(m, mat, q, [ccw(np.column_stack([-r[:, 0], r[:, 1]])) if i == 0 else ccw(np.column_stack([-r[:, 0], r[:, 1]]))[::-1] for i, r in enumerate([ex, *ho])], -n0, col)
        if edges:
            for r in [ex, *ho]:
                i = np.arange(len(r))
                j = (i + 1) % len(r)
                a, b, c, d = fr(r[i, 0], r[i, 1], n0), fr(r[j, 0], r[j, 1], n0), fr(r[j, 0], r[j, 1], n1), fr(r[i, 0], r[i, 1], n1)
                m.add(mat, np.stack([a, b, c, a, c, d], 1).reshape(-1, 3, 3), shade(col, .85), crease=32 if len(r) > 8 else None)


def foil(x, y, r, n=4, a0=0.0, fat=.56):
    """Trefoil, quatrefoil ...: union of n circles round (x, y) inside radius r."""
    k = [a0 + 2 * np.pi * i / n for i in range(n)]
    q = r * fat
    return unary_union([Point(x + (r - q) * np.cos(a), y + (r - q) * np.sin(a)).buffer(q, quad_segs=3) for a in k])


def mouchette(x, y, r, a, sg=1):
    """Fish bladder: a curved drop inside the circle (x, y, r)."""
    s = np.linspace(0, 1, 7)
    c = [Point(x + r * (.56 - .10 * v) * np.cos(a + sg * v * 1.75), y + r * (.56 - .10 * v) * np.sin(a + sg * v * 1.75)).buffer(r * (.33 * (1 - v) ** .8 + .03), quad_segs=2) for v in s]
    return unary_union([unary_union([p, q]).convex_hull for p, q in zip(c, c[1:])]).simplify(r * .02)


def lancet(t, w, y0, y1, k=1.0, cusp=False, seg=5):
    """Head shape of one light, as a shapely polygon; cusp = trefoil head."""
    o = Pointed(t, w, y0, y1, k, seg)
    p = Polygon(o.ring())
    if cusp:
        s = o.spring
        for sg in (-1, 1):
            p = p.difference(Point(t + sg * w * .56, s + w * .10).buffer(w * .15, quad_segs=2))
    return p


def tracery(op, lights, kind, bar=.12):
    """Openings of the stone tracery of a window (list of shapely polygons)."""
    R = Polygon(op.ring())
    inner = Polygon(op.grow(-bar * .8, -bar * .8).ring()) if isinstance(op, Pointed) else R.buffer(-bar * .8)
    w = op.w - 2 * bar * .8
    lw = (w - (lights - 1) * bar) / lights
    s = op.spring
    out = []
    for i in range(lights):
        t = op.t - w / 2 + lw / 2 + i * (lw + bar)
        mid = lights == 3 and i == 1
        head = s + (.42 if mid else .12) * op.w * (.5 if lights == 2 else .42) + (0 if kind != "plain" else 9)
        g = lancet(t, lw, op.y0 + bar * .4, min(head, op.y1), .95, True).intersection(inner)
        out += polys(g)
    H = op.y1 - s
    if kind == "circle":  # one large round, two small foils below it
        r = op.w * .27
        cy = s + H * .56
        out += [foil(op.t, cy, r * .82, 4, np.pi / 4)]
    if kind == "bladder":  # a large round filled with two fish bladders
        r = op.w * .285
        cy = s + H * .55
        out += [mouchette(op.t, cy, r, a) for a in (.6, .6 + np.pi)]
        out += [foil(op.t + q * op.w * .315, s + H * .20, op.w * .085, 3, np.pi / 2) for q in (-1, 1)]
    if kind == "three":  # three rounds with quatrefoils
        r = op.w * .165
        out += [foil(op.t, s + H * .70, r, 4, 0), foil(op.t - op.w * .225, s + H * .38, r, 4, .4), foil(op.t + op.w * .225, s + H * .38, r, 4, -.4)]
    if kind == "quad":
        out += [foil(op.t, s + H * .58, op.w * .2, 4, 0)]
    done = []
    for g in out:
        for p in polys(g):
            p = p.intersection(inner)
            for q in done:
                p = p.difference(q.buffer(bar * .28, quad_segs=1))
            for q in polys(p):
                if q.area > .004:
                    done.append(q)
    return done


def window(m, fr, op, lights=3, kind="three", depth=.36, light=DARK, stone=STONE, sill=.32, arch=.30, bars=1.0, bar=.12, brick=BRICK2, glass=True, jamb=True):
    """Traceried church window: brick arch flush in the wall, stone sill, stone tracery, leaded glass behind iron bars.
    Outside view; the wall has to cut `op` out."""
    y0, y1, t0, t1 = op.y0, op.y1, op.t - op.w / 2, op.t + op.w / 2
    if m.far:
        rect(m, "stone", fr, t0 - .1, t1 + .1, y0 - sill, y0, .06, stone)
        o = Pointed(op.t, op.w, y0, y1, op.k, 2)
        fill(m, "glass", fr, [o.ring()], .05, light, (t0 - 3, t1 + 3, y0, y1))
        for i in range(1, lights):
            t = t0 + op.w * i / lights
            rect(m, "stone", fr, t - .07, t + .07, y0, op.spring + .5 * op.rise, .07, stone)
        return op
    r = op.ring()
    reveal(m, "brick", fr, r, depth, shade(brick, .92))
    if arch:  # rowlock arch, a shade darker than the wall
        arch_band(m, fr, op, arch, .012, brick)
    if sill:
        slope(m, "stone", fr, t0 - .14, t1 + .14, y0 - sill, y0, .20, -depth, stone)
        if jamb:
            for a, b in ((t0 - .14, t0), (t1, t1 + .14)):
                box(m, "stone", fr, a, b, y0 - .02, y0 + .62, -.02, .025, stone, "flrt")
    if glass:
        e = op.w * 2
        fill(m, "glass", fr, [r], -depth + .02, light, (t0 - e, t1 + e, y0, y1))
    holes = tracery(op, lights, kind, bar)
    plate(m, "stone", fr, Polygon(r).difference(unary_union(holes)), -depth + .02, -depth + .17, stone)
    for y in np.arange(y0 + bars, op.spring + .3, bars):
        rect(m, "trim", fr, t0, t1, y - .018, y + .018, -depth + .05, IRON)
    return op


def arch_band(m, fr, op, w, n, col, mat="brick", legs=0.0):
    """Ring of bricks or stones over the arch of an opening, `legs` = metres down the jambs."""
    a, b = op.ring()[2:], op.grow(w, 0).ring()[2:]
    if legs:
        s = op.spring
        h = op.w / 2
        a = np.vstack([[(op.t + h, s - legs)], a, [(op.t - h, s - legs)]])
        b = np.vstack([[(op.t + h + w, s - legs)], b, [(op.t - h - w, s - legs)]])
    T = []
    for i in range(len(a) - 1):
        q = [fr(*a[i], n), fr(*b[i], n), fr(*b[i + 1], n), fr(*a[i + 1], n)]
        T += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]
    m.add(mat, np.array(T), col)
    if n > .03:
        for r, sg in ((a, -1), (b, 1)):
            T = []
            for i in range(len(r) - 1):
                p, q = r[i], r[i + 1]
                e = [fr(*p, 0), fr(*q, 0), fr(*q, n), fr(*p, n)]
                e = e if sg < 0 else e[::-1]
                T += [[e[0], e[1], e[2]], [e[0], e[2], e[3]]]
            T = np.array(T)[:, ::-1]
            m.add(mat, T, shade(col, .8))


def blind(m, fr, op, depth=.12, col=BRICK, arch=.18, sill=True):
    """Blind recess with the same brick inside."""
    if m.far:
        return op
    fill(m, "brick", fr, [op.ring()], -depth, shade(col, .95))
    reveal(m, "brick", fr, op.ring(), depth, shade(col, .85))
    if arch:
        arch_band(m, fr, op, arch, .01, BRICK2)
    if sill:
        slope(m, "stone", fr, op.t - op.w / 2, op.t + op.w / 2, op.y0 - .12, op.y0, .05, -depth, STONE)
    return op


def slope(m, mat, fr, t0, t1, y0, y1, n1, n0, col, ends=True):
    """Weathering: a block whose top falls outward from (n0, y1) to (n1, y0 + a little)."""
    e = min(.10, (y1 - y0) * .4)
    quad(m, mat, fr, (t0, y0, n1), (t1, y0, n1), (t1, y0 + e, n1), (t0, y0 + e, n1), shade(col, .85))
    quad(m, mat, fr, (t0, y0 + e, n1), (t1, y0 + e, n1), (t1, y1, n0), (t0, y1, n0), col)
    if m.far:
        return
    quad(m, mat, fr, (t0, y0, min(n0, 0)), (t1, y0, min(n0, 0)), (t1, y0, n1), (t0, y0, n1), shade(col, .55))
    if ends:
        a = [(t0, y0, min(n0, 0)), (t0, y0, n1), (t0, y0 + e, n1), (t0, y1, n0)]
        quad(m, mat, fr, *a, shade(col, .75))
        quad(m, mat, fr, *[(t1, y, n) for _, y, n in a[::-1]], shade(col, .75))


def string(m, fr, t0, t1, y, h=.22, out=.16, col=STONED, ends=True):
    """String course with a sloping top; y = lower edge."""
    slope(m, "stone", fr, t0, t1, y, y + h, out, 0.0, col, ends)


def frieze(m, fr, t0, t1, y, col=BRICK, step=.62, h=.5, deep=.10):
    """Row of small hanging arches in brick; y = top edge. The band stands `deep` in front of the panel below."""
    if m.far:
        return rect(m, "brick", fr, t0, t1, y - h, y, deep, shade(col, .8))
    k = max(1, round((t1 - t0) / step))
    s = (t1 - t0) / k
    holes = [Pointed(t0 + (i + .5) * s, s * .66, y - h - .3, y - h * .32, .9, 3) for i in range(k)]
    g = Polygon([(t0, y - h), (t1, y - h), (t1, y), (t0, y)]).difference(unary_union([Polygon(o.ring()) for o in holes]))
    plate(m, "brick", fr, g, 0, deep, col)


def buttress(m, fr, t, w, base, stages, col=BRICK, cap=STONED, plinth=None):
    """Stepped buttress. stages: (top height, depth) from bottom to top; every step gets a stone weathering."""
    y = base
    for i, (h, d) in enumerate(stages):
        nx = stages[i + 1][1] if i + 1 < len(stages) else 0.0
        run = d - nx
        up = min(1.15 * run, .95) if nx else min(1.0 * run, 1.1)
        c = plinth if plinth is not None and i == 0 else col
        box(m, "brick", fr, t - w / 2, t + w / 2, y, h - up, -.05, d, c, "flr")
        slope(m, "stone", fr, t - w / 2 - .05, t + w / 2 + .05, h - up, h, d + .09, nx, cap)
        y = h - .02
    return max(d for _, d in stages)


def faced(m, mat, pts, want, col):
    """Flat polygon (convex, world points) turned so that its front looks along `want`. Returns its triangles."""
    q = np.asarray(pts, float)
    nrm = np.zeros(3)
    for i in range(1, len(q) - 1):
        nrm += np.cross(q[i] - q[0], q[i + 1] - q[0])
    if np.dot(nrm, want) < 0:
        q = q[::-1]
    T = [q[[0, i, i + 1]] for i in range(1, len(q) - 1)]
    m.add(mat, T, col)
    return T


UP3 = A2(0, 1, 0)


def spire(m, c, r0, y0, y1, n=8, a0=None, col=SLATE, mat="slate", eave=.0, hips=True, rtop=.03):
    """Pyramid with n sides; r0 = distance of the side middles from the axis at y0."""
    a0 = np.pi / n if a0 is None else a0
    R = r0 / np.cos(np.pi / n)
    k = a0 + np.arange(n) * 2 * np.pi / n
    f = rtop / R
    P = [np.array([c[0] + R * np.cos(a), y0, c[1] + R * np.sin(a)]) for a in k]
    Q = [np.array([c[0] + R * f * np.cos(a), y1, c[1] + R * f * np.sin(a)]) for a in k]
    T = []
    for i in range(n):
        j = (i + 1) % n
        out = (P[i] + P[j]) / 2 - A2(c[0], y0, c[1])
        T += faced(m, mat, [P[i], P[j], Q[j], Q[i]], out + UP3, shade(col, 1.0 if i % 2 else .94))
        if eave:
            faced(m, "stone", [P[i], P[j], P[j] - UP3 * eave, P[i] - UP3 * eave], out, STONE)
    if hips and not m.far:
        for a, b in zip(P, Q):
            tube(m, "trim", [a, (a + b) / 2, b], .035, SLATED, 4, caps=False)
    return T


def finial(m, x, y, z, h, cock=False, r=.16, col=GOLD):
    """Ball and iron cross, with a gilded cock on top of the tower's one."""
    if m.far:
        tube(m, "trim", [(x, y, z), (x, y + h / 2, z), (x, y + h, z)], .06, IRON, 3)
        return
    lathe(m, "trim", (x, y, z), [(r * .3, -.1), (r * .75, .06), (r, r * 1.2), (r * .75, r * 2.0), (r * .25, r * 2.3)], col, 10)
    tube(m, "trim", [(x, y, z), (x, y + h / 2, z), (x, y + h, z)], [.05, .04, .025], IRON, 6)
    c = y + h * .62
    a = h * .17
    tube(m, "trim", [(x, c, z - a), (x, c, z), (x, c, z + a)], .032, IRON, 6)
    for s in (-1, 1):  # scrolls in the corners of the cross
        for q in (-1, 1):
            tube(m, "trim", [(x, c + q * a * .85, z), (x, c + q * a * .55, z + s * a * .5), (x, c, z + s * a * .85)], .016, IRON, 4)
    if cock:
        t = y + h
        P = Polygon([(-.42, .30), (-.52, .62), (-.30, .52), (-.12, .34), (.10, .32), (.20, .52), (.26, .66), (.34, .64), (.36, .54), (.46, .50), (.35, .46), (.32, .28), (.18, .10), (.03, .05), (.03, -.05), (-.03, -.05), (-.03, .06), (-.24, .14)])
        f = Frame((x, t, z), (0, 0, 1))
        plate(m, "trim", f, affinity.scale(P, 1.1, 1.1, origin=(0, 0)), -.035, .035, col, back=True)


def crossflower(m, p, h=1.0, col=STONE):
    """Stone finial on a gable."""
    if m.far:
        return
    lathe(m, "stone", p, [(.13, 0), (.10, h * .35), (.17, h * .42), (.10, h * .5), (.07, h * .72), (.13, h * .82), (.04, h)], col, 6)
    for a in range(4):
        d = A2(np.cos(a * np.pi / 2), 0, np.sin(a * np.pi / 2))
        q = np.asarray(p, float) + UP3 * h * .62
        tube(m, "stone", [q, q + d * .14 + UP3 * .05, q + d * .20 + UP3 * .15], [.05, .06, .03], col, 5)


def gable_coping(m, fr, tl, tr, yb, tp, yp, n0, n1, th=.30, col=STONED, knee=True, over=.02):
    """Stone coping along a gable from (tl, yb) over (tp, yp) to (tr, yb), covering the depth n0..n1."""
    for a, b, s in ((tl, tp, 1), (tp, tr, -1)):
        ya, yb2 = (yb, yp) if s > 0 else (yp, yb)
        p = [(a, ya, n1), (b, yb2, n1), (b, yb2 + th, n1), (a, ya + th, n1)]
        quad(m, "stone", fr, *p, col)
        quad(m, "stone", fr, (a, ya + th, n1), (b, yb2 + th, n1), (b, yb2 + th, n0), (a, ya + th, n0), shade(col, 1.08))
        if not m.far:
            quad(m, "stone", fr, (a, ya, 0), (b, yb2, 0), (b, yb2, n1), (a, ya, n1), shade(col, .55))
            q = Frame(fr(0, 0, 0), -fr.t)
            quad(m, "stone", q, (-b, yb2 + over, -n0), (-a, ya + over, -n0), (-a, ya + th, -n0), (-b, yb2 + th, -n0), shade(col, .8))
    if knee and not m.far:
        for t, s in ((tl, -1), (tr, 1)):
            a, b = sorted((t - s * .35, t + s * .22))
            box(m, "stone", fr, a, b, yb - .45, yb + th, n0, n1 + .04, col, "flrbtd")


def dormer(m, p, d, w=1.1, h=.85, col=SLATED):
    """Small roof hatch: p = middle of the front sill (world), d = outward direction (x, z)."""
    d = A2(*d) / np.hypot(*d)
    t = (d[1], 0, -d[0])  # so that the frame's n equals d
    f = Frame(p, t)
    if np.dot(f.n[[0, 2]], d) < 0:
        f = Frame(p, (-d[1], 0, d[0]))
    if m.far:
        return
    box(m, "slate", f, -w / 2, w / 2, 0, h, -1.1, 0, col, "lr")
    fill(m, "trim", f, [np.array([(-w / 2, 0), (w / 2, 0), (w / 2, h), (0, h + w * .42), (-w / 2, h)])], 0, lin("#43474B"))
    box(m, "trim", f, -w * .28, w * .28, .12, h - .06, 0, .03, lin("#565B5F"), "flrt")
    e = .13
    for s in (-1, 1):
        a = [(s * (w / 2 + e), h - .06, .14), (0, h + w * .42 + .06, .14), (0, h + w * .42 + .06, -1.9), (s * (w / 2 + e), h - .06, -1.3)]
        faced(m, "slate", [f(*q) for q in a], UP3, col)
        faced(m, "trim", [f(s * (w / 2 + e), h - .06, .14), f(0, h + w * .42 + .06, .14), f(0, h + w * .42 - .04, .14), f(s * (w / 2 + e), h - .16, .14)], f.n, SLATED)


def octagon(c, r, a0=None):
    """Plan ring (x, z) of a regular octagon, r = distance to the side middles."""
    a = (np.pi / 8 if a0 is None else a0) + np.arange(8) * np.pi / 4
    R = r / np.cos(np.pi / 8)
    return [(c[0] + R * np.cos(k), c[1] + R * np.sin(k)) for k in a]


__all__ = [k for k in globals() if not k.startswith("_")]
_ = Mesh, LineString, flat, skirt
