"""The grammar school (1950s) with its sports halls, caretaker's house and yard.
Plans, eaves and ridges from the state building model; window divisions read off the City of Duesseldorf's
textured city model (pictures of every wall, 5 cm per pixel) and two openly licensed photos; yard lines from the
aerial photo; steps, benches, racks from the map. All heights are metres above sea level (frames start at y = 0).
What had to be guessed is listed in NOTES["facades"].
Walls stand on the outlines of the state model; the edges of the roofs, their form and the lift tower are measured on the
city's model (survey_roof). Where the two differ in height, the surface model from the air (nDOM 50) decided."""
import numpy as np
from bahnhof import GLYPHS, oriented_ccw
from geom import Frame, Mesh, Op, band, box, fill, flat, lathe, lin, quad, railing, rect, reveal, roof, shade, skirt, tube, wall
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon, box as sbox
from shapely.ops import unary_union

ANCHOR = np.array([610.0, 0.0, -600.0])
ID = "DENW20AL00000"
IDS = [ID + k for k in ("jMx", "jMd", "jMF", "jNe", "jNg", "jNf", "jNh", "jNl", "jNo", "jNj", "jNk", "jNi", "jNE", "jMw", "jNd", "k0r")] + ["DENW20AL0000WhVk", "DENW20AL0001ggS0", "DENW20AL00011mH0"]
WHITE, CREAM, GREYW = lin("#E9E8E3"), lin("#E3DAC6"), lin("#B9BAB6")
BRICK, TAN, SOCKEL = lin("#84695A"), lin("#A48D78"), lin("#9A9080")
RED, REDJ, COPING = lin("#884842"), lin("#452322"), lin("#C7C8C4")
ROOF, FELT, ZINC, IRON = lin("#4C403D"), lin("#5A5553"), lin("#84888A"), lin("#303336")
STEEL, CONC, SLAB = lin("#9BA0A2"), lin("#A9A69D"), lin("#8F877B")
SAND = [lin(c) for c in ("#D3C6AE", "#CDBDA2", "#D6CBB8", "#C6B499", "#D0BFA8", "#D9CFBD", "#C4AE8C")]
DARK, CORRIDOR, STAIR, HOME = (0., 0., 0.), (.30, .27, .20), (.05, .045, .034), (1.0, .68, .36)
RNG = np.random.default_rng(1956)
P2 = lambda fr, t, n: tuple(fr(t, 0, n)[[0, 2]])  # noqa: E731


# ================================================================== parts
def strip(m, fr, t0, t1, ys, kinds, nc, d=.14, col=WHITE, light=DARK, wide=(), frame=.06, mull=.055, rv=None, n=0.0):
    """Window ribbon: rows between the heights ys (bottom to top), one letter per row: g glass, p panel, c cream, o open dark.
    nc = number of equal lights, or a list of inner mullion positions; `wide` = (position, width) of posts."""
    op = Op((t0 + t1) / 2, t1 - t0, ys[0], ys[-1])
    C = {"p": col, "c": CREAM, "o": lin("#1A1B1D")}
    e = 0.6 * (t1 - t0)
    X = [t0 + (t1 - t0) * i / nc for i in range(1, nc)] if isinstance(nc, int) else list(nc)
    if m.far:
        rect(m, "trim", fr, t0, t1, ys[0], ys[-1], n + .03, col)
        for a, b, k in zip(ys, ys[1:], kinds):
            if k == "g" and b - a > .5:
                rect(m, "glass", fr, t0 + .12, t1 - .12, a + .07, b - .07, n + .06, light, [(.26, 0), (.74, 0), (.74, 1), (.26, 1)])
        return op
    for a, b, k in zip(ys, ys[1:], kinds):
        if k == "g":
            fill(m, "glass", fr, [np.array([(t0, a), (t1, a), (t1, b), (t0, b)])], n - d, light, (t0 - e, t1 + e, a, b))
        else:
            rect(m, "trim", fr, t0, t1, a, b, n - d + (.035 if k != "o" else 0), C[k])
    if d > 0:
        reveal(m, "trim", fr, op.ring(), d, rv or col, n)
    f = n - d + .07
    for a, b in ((t0, t0 + frame), (t1 - frame, t1)):
        box(m, "trim", fr, a, b, ys[0], ys[-1], n - d, f, col, "flr")
    for a, b in ((ys[0], ys[0] + frame), (ys[-1] - frame, ys[-1])):
        box(m, "trim", fr, t0, t1, a, b, n - d, f, col, "ftd")
    for y in ys[1:-1]:
        box(m, "trim", fr, t0, t1, y - .035, y + .035, n - d, f - .01, col, "ftd")
    for x in X:
        box(m, "trim", fr, x - mull / 2, x + mull / 2, ys[0], ys[-1], n - d, f, col, "flr")
    for x, w in wide:
        box(m, "trim", fr, x - w / 2, x + w / 2, ys[0], ys[-1], n - d, n + .03, col, "flr")
    return op


def door(m, fr, t, w, y0, h, col=WHITE, glass=True, light=DARK, leaves=1, d=.16, top=0.0):
    """Door with a glazed upper part, optional fixed light above."""
    ys = [y0, y0 + .9, y0 + h] + ([y0 + h + top] if top else [])
    return strip(m, fr, t - w / 2, t + w / 2, ys, ("p" if not glass else "p") + ("g" if glass else "p") + ("g" if top else ""), leaves, d, col, light, frame=.09, mull=.1)


def ring_wall(m, mat, fr, L, y0, eave, ops, col, ridge=None, peak=.5):
    """Wall, with a gable triangle on top if a ridge height is given."""
    if ridge is None:
        return wall(m, mat, fr, 0, L, y0, eave, ops, col)
    ring = np.array([(0, y0), (L, y0), (L, eave), (L * peak, ridge), (0, eave)])
    fill(m, mat, fr, [ring] + ([] if m.far else [o.ring()[::-1] for o in ops]), 0, col)


def faced(m, mat, pts, want, col):
    """A flat polygon given by its corners, turned so that its front looks along `want`."""
    q = np.asarray(pts, float)
    if np.dot(np.cross(q[1] - q[0], q[2] - q[0]), want) < 0:
        q = q[::-1]
    m.add(mat, [q[[0, i, i + 1]] for i in range(1, len(q) - 1)], col)
    return [q[[0, i, i + 1]] for i in range(1, len(q) - 1)]


def gable(cx, A, B, C, D, eave, ridge, ov=.5, og=.25, col=ROOF, hip=(0, 0), mat="tiles", thick=.16, edge=WHITE):
    """Pitched roof over the rectangle A B C D, ridge parallel to A-B; hip = how far the ridge ends are drawn in."""
    m = cx.m
    A, B, D = (np.array(p, float) for p in (A, B, D))
    a = B - A
    L = np.hypot(*a)
    a /= L
    w = np.array([a[1], -a[0]])  # inwards: the outside of A-B is to the right
    W = abs(np.dot(D - A, w))
    sl = (ridge - eave) / (W / 2)
    he, hr = eave - ov * sl + thick, ridge + thick
    V = lambda s, q, y: (*(A + a * s + w * q)[:1], y, (A + a * s + w * q)[1])  # noqa: E731
    s0, s1 = -(ov if hip[0] else og), L + (ov if hip[1] else og)
    r0, r1 = hip[0] or -og, L - hip[1] if hip[1] else L + og
    up = (0, 1, 0)
    T = []
    for q0, sg in ((-ov, -1), (W + ov, 1)):
        T += faced(m, mat, [V(s0, q0, he), V(s1, q0, he), V(r1, W / 2, hr), V(r0, W / 2, hr)], up, col)
        if not m.far:
            out = np.array([w[0] * sg, 0, w[1] * sg])
            faced(m, "trim", [V(s0, q0, he), V(s1, q0, he), V(s1, q0, he - thick), V(s0, q0, he - thick)], out, shade(edge, .6))
            qi = 0 if sg < 0 else W
            faced(m, "trim", [V(s0, q0, he - thick), V(s1, q0, he - thick), V(s1, qi, eave), V(s0, qi, eave)], (0, -1, 0), shade(edge, .75))
            qg = q0 + sg * .07
            tube(m, "trim", [V(s0, qg, he - .03), V((s0 + s1) / 2, qg, he - .04), V(s1, qg, he - .05)], .075, ZINC, 6)
    for k, s, r in ((0, s0, r0), (1, s1, r1)):
        o = a * (1 if k else -1)
        if hip[k]:
            T += faced(m, mat, [V(s, -ov, he), V(s, W + ov, he), V(r, W / 2, hr)], up, col)
        elif not m.far:
            for q0 in (-ov, W + ov):
                faced(m, "trim", [V(s, q0, he), V(s, W / 2, hr), V(s, W / 2, hr - .24), V(s, q0, he - .24)], (o[0], 0, o[1]), edge)
                faced(m, "trim", [V(s, q0, he - thick), V(s, W / 2, hr - thick), V(s - (1 if k else -1) * og, W / 2, hr - thick), V(s - (1 if k else -1) * og, q0, he - thick)], (0, -1, 0), shade(edge, .75))
    if not m.far:
        tube(m, "tiles", [V(r0, W / 2, hr), V((r0 + r1) / 2, W / 2, hr), V(r1, W / 2, hr)], .11, shade(col, .85), 6)
        for k, s, r in ((0, s0, r0), (1, s1, r1)):
            if hip[k]:
                for q0 in (-ov, W + ov):
                    tube(m, "tiles", [V(s, q0, he), V((s + r) / 2, (q0 + W / 2) / 2, (he + hr) / 2), V(r, W / 2, hr)], .1, shade(col, .85), 5)
    cx.col += [np.asarray(T)]
    return V


class survey_roof:
    """Pitched roof by its surveyed edges. Q: corners A B C D, ridge parallel to A-B, outside to the right; eaves and ridge = top of the
    tiles. hip: how far the ridge ends are drawn in. `under(x, z)` = height of its underside, for the walls below it.
    slide = (from, to, out, height): piece along C-D, measured from A, where the roof runs on down over a part that stands out."""

    def __init__(self, cx, Q, eaves, ridge, hip=(0, 0), slide=None, mat="tiles", col=ROOF, edge=WHITE, thick=.16):
        m = cx.m
        A, B, _, D = (np.array(p, float) for p in Q)
        self.A, self.L, self.thick, self.he, self.hr, self.hip = A, float(np.hypot(*(B - A))), thick, eaves, ridge, hip
        self.a = (B - A) / self.L
        self.w = np.array([self.a[1], -self.a[0]])
        self.W = abs(float(np.dot(D - A, self.w)))
        L, W, up, T = self.L, self.W, (0, 1, 0), []
        r0, r1 = hip[0], L - hip[1]
        planes = [[(0, 0, eaves), (L, 0, eaves), (r1, W / 2, ridge), (r0, W / 2, ridge)], [(0, W, eaves), (L, W, eaves), (r1, W / 2, ridge), (r0, W / 2, ridge)]]
        planes += [[(s, 0, eaves), (s, W, eaves), (r, W / 2, ridge)] for h, s, r in ((hip[0], 0, r0), (hip[1], L, r1)) if h]
        eaves_lines = [((0, 0, eaves), (L, 0, eaves), -self.w), ((slide[1] if slide else 0, W, eaves), (L, W, eaves), self.w)]
        verges = [[(s, 0, eaves), (s, W / 2, ridge), (s, W, eaves)] for h, s in ((hip[0], 0), (hip[1], L)) if not h]
        eaves_lines += [((s, 0, eaves), (s, W, eaves), self.a * k) for h, s, k in ((hip[0], 0, -1), (hip[1], L, 1)) if h]
        if slide:
            s0, s1, out, low = slide
            planes.append([(s0, W, eaves), (s1, W, eaves), (s1, W + out, low), (s0, W + out, low)])
            eaves_lines.append(((s0, W + out, low), (s1, W + out, low), self.w))
            verges += [[(s, W, eaves), (s, W + out, low)] for s in (s0, s1)]
        for f in planes:
            T += faced(m, mat, [self.V(*v) for v in f], up, col)
            if not m.far:
                faced(m, "trim", [self.V(x, q, y - thick) for x, q, y in f], (0, -1, 0), shade(edge, .75))
        if not m.far:
            for a, b, o in eaves_lines:
                faced(m, "trim", [self.V(*a), self.V(*b), self.V(b[0], b[1], b[2] - thick), self.V(a[0], a[1], a[2] - thick)], (o[0], 0, o[1]), shade(edge, .6))
                p, q = np.array(self.V(*a)), np.array(self.V(*b))
                n = np.array([o[0] * .07, -.04, o[1] * .07])
                tube(m, "trim", [p + n, (p + q) / 2 + n, q + n], .075, ZINC, 6)
            for v in verges:
                o = self.a * (1 if v[0][0] > L / 2 or (slide and v[0][0] == slide[1]) else -1)
                for a, b in zip(v, v[1:]):
                    faced(m, "trim", [self.V(*a), self.V(*b), self.V(b[0], b[1], b[2] - .24), self.V(a[0], a[1], a[2] - .24)], (o[0], 0, o[1]), edge)
            tube(m, mat, [self.V(r0, W / 2, ridge), self.V((r0 + r1) / 2, W / 2, ridge), self.V(r1, W / 2, ridge)], .11, shade(col, .85), 6)
            for h, s, r in ((hip[0], 0, r0), (hip[1], L, r1)):
                for q in (0, W) if h else ():
                    tube(m, mat, [self.V(s, q, eaves), self.V((s + r) / 2, (q + W / 2) / 2, (eaves + ridge) / 2), self.V(r, W / 2, ridge)], .1, shade(col, .85), 5)
        cx.col += [np.asarray(T)]

    def V(self, s, q, y):
        p = self.A + self.a * s + self.w * q
        return p[0], y, p[1]

    def under(self, x, z):
        d = np.array([x, z], float) - self.A
        s, q, k = float(d @ self.a), float(d @ self.w), self.hr - self.he
        y = [q * 2 / self.W, (self.W - q) * 2 / self.W]
        y += [v / h for h, v in ((self.hip[0], s), (self.hip[1], self.L - s)) if h]
        return self.he + k * min(y) - self.thick

    def wall(self, m, mat, fr, L, y0, ops, col):
        """Wall from y0 up into the roof: its top follows the underside."""
        top = LineString([(t, self.under(*P2(fr, t, 0)) + .05) for t in np.linspace(0, L, 201)]).simplify(.01).coords
        ring = np.array([(0, y0), (L, y0), *reversed(top)])
        fill(m, mat, fr, [ring] + ([] if m.far else [o.ring()[::-1] for o in ops]), 0, col)


def flat_roof(cx, R, y, par=.25, felt=FELT, coping=COPING, w=.3):
    m, poly = cx.m, Polygon(R)
    inner = poly.buffer(-w, join_style=2)
    flat(m, "stone", inner if not m.far else poly, y - (par if not m.far else 0), felt)
    if not m.far:
        flat(m, "trim", poly.buffer(.05, join_style=2).difference(inner), y, coping)
        skirt(m, "trim", poly.buffer(.05, join_style=2), y - .14, y, coping)
        r = np.array(inner.exterior.coords)[:-1]
        for p, q in zip(r, np.roll(r, -1, 0)):
            c = np.array(inner.centroid.coords[0]) - (p + q) / 2
            faced(m, "trim", [(p[0], y - par, p[1]), (q[0], y - par, q[1]), (q[0], y, q[1]), (p[0], y, p[1])], (c[0], 0, c[1]), shade(coping, .8))


def house(cx, R, eave, ridge, y0, fronts, gables, mat="brick", col=BRICK, solid=None, roof_=None, **kw):
    """Rectangular house. R: corners, each edge with the outside to its right hand... fronts: one function per edge (or None)."""
    m = cx.m
    for i in range(4):
        fr, L = Frame.edge(R[i], R[(i + 1) % 4], 0)
        ops = fronts[i](fr, L) if fronts[i] else []
        if roof_:
            roof_.wall(m, mat, fr, L, y0, ops, col)
        else:
            ring_wall(m, mat, fr, L, y0, eave, ops, col, ridge if i in gables else None)
    if ridge is not None and not roof_:
        q = R if 1 in gables or not gables else [*R[1:], R[0]]
        gable(cx, *q, eave, ridge, **kw)
    cx.solid(Polygon(R), y0, eave)


def pipe(m, fr, t, g, y, col=ZINC):
    if not m.far:
        tube(m, "trim", [fr(t, g, .1), fr(t, (g + y) / 2, .1), fr(t, y - .4, .1), fr(t, y, .42)], .05, col, 6)


# ================================================================== main wing (three storeys, 102 m)
M = [(587.05, -555.34), (597.9, -555.07), (600.88, -657.47), (590.04, -657.77)]
SL = 1.3  # depth of the open gallery under the east front
FLOOR, CEIL = 40.94, 43.95  # assumed cellar level; the tops of the cellar windows give the ceiling
CELLAR = 42.66  # cellar entrance along the east front: mapped plinth door at (600, -597.7), end of a mapped underground footway
EXIT = 7.9  # cellar exit along the west end of the south wing, measured from the north corner


def cellar_door(m, fr, t, light=0.0):
    """Steel door at the foot of an outside stair, with louvres, a small pane, and an optional light above it."""
    op = strip(m, fr, t - .52, t + .52, [FLOOR, 42.98] + ([42.98 + light] if light else []), "pg" if light else "p", 1, .22, lin("#5D6E73"), CORRIDOR, frame=.07)
    if not m.far:
        for y in np.linspace(41.2, 41.75, 7):
            box(m, "trim", fr, t - .33, t + .33, y, y + .045, -.185, -.165, lin("#46565B"), "ft")
        box(m, "glass", fr, t - .3, t + .3, 42.3, 42.75, -.185, -.172, CORRIDOR, "f")
        box(m, "trim", fr, t + .3, t + .42, 41.95, 41.99, -.185, -.1, STEEL)
        band(m, "stone", fr, op.ring(), op.grow(.14, 0).ring(), 0, .05, CONC, skip_first=True)
    return op


def note_windows(cx, name, fr, ops, status):
    """Cellar windows for the later interior: centre, size and the direction they look to."""
    for o in ops:
        x, _, z = fr(o.t, 0, 0)
        cx.cellar.append({"part": name, "position": [round(float(x), 2), round(o.y0, 2), round(float(z), 2)], "width": round(o.w, 2), "height": round(o.y1 - o.y0, 2),
                          "facing": round(float(np.degrees(np.arctan2(fr.n[0], -fr.n[2])) % 360), 1), "status": status(o) if callable(status) else status})


def main_wing(cx):
    m = cx.m
    m.group, m.eave, m.base = "main", 53.55, 42.4
    E, R, Y0 = 53.55, 55.55, 40.2
    # ---- glazed south gable towards the entrance court
    fr, L = Frame.edge(M[0], M[1], 0)
    ys = [43.2, 43.75, 44.35, 45.95, 46.45, 47.4, 47.95, 49.35, 50.0, 51.0, 51.5, 53.35, 53.95]
    op = strip(m, fr, 1.35, 9.1, ys, "pggg" + "pggg" + "pggp", [2.65, 3.1, 3.55, 4.6, 5.65, 6.7, 7.35, 7.8], .2, WHITE, STAIR, wide=((1.5, .3), (2.87, .42), (7.57, .42), (8.95, .3)))
    tri = [np.array([(1.35, 54.05), (1.35, 54.0), (9.1, 54.0), (9.1, 54.05), (5.42, 55.4)])]
    ops = [op]
    if not m.far:
        fill(m, "glass", fr, tri, .02, STAIR, (-3, 14, 53.4, 56))
        for x in (2.87, 4.6, 5.65, 6.4, 7.57):
            box(m, "trim", fr, x - .06, x + .06, 53.95, 55.5 - abs(x - 5.42) * .38, .02, .09, WHITE, "flr")
        for sg in (-1, 1):
            a, b = (1.35, 5.42) if sg < 0 else (5.42, 9.1)
            ya, yb = (54.05, 55.4) if sg < 0 else (55.4, 54.05)
            quad(m, "trim", fr, (a, ya - .12, .08), (b, yb - .12, .08), (b, yb + .02, .08), (a, ya + .02, .08), WHITE)
        box(m, "stone", fr, 1.2, 9.25, 42.0, 43.2, 0, .06, CONC, "flrt")
    ring_wall(m, "brick", fr, L, Y0, E, ops, BRICK, R)

    # ---- east front: groups of three modules, split levels, over an open gallery with columns
    fr, L = Frame.edge(M[1], M[2], 0)
    u = 15.1  # end of the lower entrance range
    seq = [(-.12 + 4.92 * i, 4.92, k) for i, k in enumerate("ABABAB")] + [(29.8, 5.0, "A"), (34.8, 5.0, "A")] + [(40.2 + 4.975 * i, 4.975, k) for i, k in enumerate("BABABABA")]
    end = u + 80.05
    ops = []
    for a, w, k in seq:
        for j in range(3):
            t0 = u + a + j * w / 3
            t1 = t0 + w / 3
            q0, q1 = t0 + .24, t1 - .2
            thin = [q0 + .26]
            if k == "A":
                ops.append(strip(m, fr, q0, q1, [51.35, 51.95, 53.2], "gg", thin, .1))
                ops.append(strip(m, fr, q0, q1, [49.5, 50.45], "g", thin, .1))
                if not m.far:
                    rect(m, "trim", fr, q0, q1, 47.3, 49.35, .012, CREAM)
            else:
                ops.append(strip(m, fr, q0, q1, [47.95, 48.65, 50.4], "gg", thin, .1))
                if not m.far:
                    rect(m, "trim", fr, q0, q1, 50.6, 53.25, .012, CREAM)
            if not m.far:
                box(m, "trim", fr, t0 - .05, t0 + .05, 47.2, 53.4, 0, .1, WHITE, "flr")
    wall(m, "trim", fr, u - .1, end, 47.2, E, ops, WHITE)
    for a, b in ((0, u - .1), (end, L)):  # brick ends; the first one stands above the entrance range
        wall(m, "brick", fr, a, b, Y0 if a else 42, E, [], BRICK)
    box(m, "stone", fr, u - .1, end, 46.4, 47.2, -SL, .06, CONC, "fd")  # floor slab
    box(m, "stone", fr, u - .1, end, 44.15, 44.3, -SL, .05, SOCKEL, "ft")  # gallery floor
    g = fr.at(0, 0, -SL)
    cols = [u + v for v in (4.65, 9.5, 14.35, 19.3, 24.25, 29.4, 34.8, 40.0, 45.1, 50.1, 55.1, 60.05, 65.05, 70.0, 75.0)]
    back = []
    for a, b in zip([u, *cols], [*cols, end]):
        if a - u > 28 and b - a > 3:  # classrooms and corridor behind ribbon windows
            lit = CORRIDOR if int(a) % 3 != 1 else DARK
            back.append(strip(m, g, a + .75, b - .35, [44.85, 45.9, 46.25], "gg", 4, .1, light=lit))
    wall(m, "brick", g, u - .1, end, 44.3, 46.4, back, lin("#6B5246"))
    for t, s in ((u - .1, 1), (end, -1)):
        rect(m, "brick", Frame(fr(t, 0, 0 if s > 0 else -SL), -fr.n * s), 0, SL, 44.3, 46.4, 0, BRICK)
    for t in cols:
        tube(m, "trim", [fr(t, 44.3, -.2), fr(t, 45.3, -.2), fr(t, 46.4, -.2)], .13, WHITE, 4 if m.far else 10)
    low = []  # cellar windows in the plinth
    for a, b in [(x, x + 1.12) for x in np.arange(7.75, 17, 1.2)] + [(21.0, 22.0), (22.15, 23.15), (36.95, 37.9), (43.0, 44.0), (48.2, 49.2), (54.0, 55.0), (59.0, 60.0), (64.0, 65.0), (69.5, 70.5), (75.4, 76.4), (77.0, 78.0)]:
        low.append(strip(m, fr, u + a, u + b, [43.1, 43.95], "g", 1, .18, lin("#B8B4A8"), CORRIDOR if a in (59.0,) else DARK))
    note_windows(cx, "main", fr, low, lambda o: CITY if o.t < u + 39 else "guess")
    dr = cellar_door(m, fr, CELLAR, .94)
    wall(m, "render", fr, u - .1, end, Y0 - .3, 44.15, [*low, dr], SOCKEL)
    for t in (u + 29.6, u + 40.0):
        pipe(m, fr, t, 47.2, E + .1)

    # ---- north gable and the red lift tower at its corner
    fr, L = Frame.edge(M[2], M[3], 0)
    ops = [strip(m, fr, .95, 2.7, y, "g" * (len(y) - 1), 2, .12, light=CORRIDOR) for y in ([51.4, 53.2], [47.85, 49.6], [43.45, 44.3, 45.85])]
    ring_wall(m, "brick", fr, L, Y0, E, ops, BRICK, R)
    T, TOP = [(600.75, -654.24), (604.41, -654.13), (604.5, -656.99), (600.84, -657.1)], 53.64
    for i in range(3):
        fr, L = Frame.edge(T[i], T[(i + 1) % 4], 0)
        panels(m, fr, 0, L, 41.8, TOP, [L / 2], (45.9, 49.2, 52.4))
        if i == 1:
            strip(m, fr, .9, 2.2, [42.72, 44.9], "g", 2, -.02, IRON)
    flat_roof(cx, T, TOP)
    cx.solid(Polygon(T), 41, TOP)

    # ---- west front above the wings
    fr, L = Frame.edge(M[3], M[0], 0)
    a, b = 6.6, 83.2
    k = round((b - a) / 1.647)
    p = (b - a) / k
    ops = []
    for i in range(k):
        t0, t1 = a + i * p + .1, a + (i + 1) * p - .1
        ops.append(strip(m, fr, t0, t1, [51.95, 53.15], "g", [t0 + .3], .1))
        ops.append(strip(m, fr, t0, t1, [48.35, 49.4, 50.55], "gg", [t0 + .3], .1))
        if not m.far:
            box(m, "trim", fr, a + i * p - .06, a + i * p + .06, 47.0, 53.4, 0, .16, WHITE, "flr")
    wall(m, "trim", fr, a, b, 47.0, E, ops, shade(WHITE, .93))
    rect(m, "brick", fr, 0, a, 41, E, 0, BRICK)
    hi = strip(m, fr, 84.6, 85.7, [52.35, 53.05], "g", 1, .1)
    wall(m, "brick", fr, b, L, 41, E, [hi], BRICK)
    box(m, "stone", fr, a, b, 46.15, 47.0, 0, .05, CONC, "flrtd")
    ops = []
    for t in np.arange(a + .4, b - 5, 4.94):
        if not (9 > abs(t - 52.4) > -1 and False):
            ops.append(strip(m, fr, t + .2, t + 4.6, [45.25, 46.05], "g", 4, .12, light=CORRIDOR if int(t) in (31, 61) else DARK))
    wall(m, "brick", fr, a, b, 41, 46.15, ops, BRICK)
    survey_roof(cx, [(598.76, -554.77), (601.88, -657.56), (589.34, -657.94), (586.22, -555.15)], 53.38, 55.71)
    f = Frame((592.9, 0, -574.45), (1, 0, -.03))  # wide chimney across the ridge; height from its shadow, about 1.7 m
    box(m, "brick", f, -1.4, 1.4, R - .6, R + 1.55, -.5, .5, BRICK, "flrb")
    box(m, "stone", f, -1.48, 1.48, R + 1.55, R + 1.7, -.58, .58, CONC, "flrbtd")
    if not m.far:  # flues of the wide chimney, and the small second chimney further north
        for t in (-.95, -.32, .32, .95):
            box(m, "brick", f, t - .16, t + .16, R + 1.7, R + 1.85, -.16, .16, lin("#4A4340"), "flrbt")
        f = Frame((592.4, 0, -646.1), (.03, 0, -1))
        box(m, "brick", f, -.32, .32, 54.0, 55.75, -.32, .32, BRICK, "flrb")
        box(m, "stone", f, -.38, .38, 55.75, 55.85, -.38, .38, CONC, "flrbtd")
    cx.solid(Polygon(M), Y0, E)


def panels(m, fr, t0, t1, y0, y1, X, H):
    """Red fibre-cement skin: X = vertical joints, H = heights of the horizontal joints. Openings are cut by the caller."""
    rect(m, "trim", fr, t0, t1, y0, y1, 0, RED)
    joints(m, fr, t0, t1, y0, y1, X, H)


def joints(m, fr, t0, t1, y0, y1, X, H):
    if m.far:
        return
    for x in X:
        rect(m, "trim", fr, x - .008, x + .008, y0, y1, .004, REDJ)
    for y in H:
        rect(m, "trim", fr, t0, t1, y - .008, y + .008, .004, REDJ)


# ================================================================== the three classroom wings
UP = [(.68, 1.32), (2.02, 2.95), (3.72, 4.34), (4.98, 5.9), (6.66, 7.34), (8.1, 8.7), (9.2, 9.9), (10.3, 10.9), (11.4, 12.1), (12.6, 13.2), (14.1, 15.1), (16.5, 17.3), (18.4, 19.1), (20.9, 21.5), (22.2, 22.8), (23.5, 24.1), (24.8, 25.5), (26.1, 27.0)]
LO = [(.60, 1.5), (1.83, 2.4), (2.95, 3.6), (4.05, 5.0), (5.35, 6.0), (6.5, 7.45), (7.95, 8.6), (9.25, 9.85), (10.3, 11.15), (11.45, 12.1), (12.6, 13.55), (13.95, 14.55), (15.1, 15.7), (18.0, 18.6), (19.5, 20.1), (20.7, 21.3), (21.8, 22.6), (23.3, 23.8), (24.3, 25.0), (25.7, 26.3)]


def slit(m, fr, a, b, y0, y1, light=DARK):
    """Deep dark window of the red extensions; the sill slopes outwards."""
    op = Op((a + b) / 2, b - a, y0, y1)
    if m.far:
        rect(m, "glass", fr, a, b, y0 + .5, y1, .04, light, [(.26, 0), (.74, 0), (.74, 1), (.26, 1)])
        return op
    d, ys = .34, y0 + .58
    fill(m, "glass", fr, [np.array([(a, ys), (b, ys), (b, y1), (a, y1)])], -d, light, (a - .6, b + .6, ys, y1))
    quad(m, "trim", fr, (a, y0, 0), (b, y0, 0), (b, ys, -d), (a, ys, -d), shade(RED, 1.12))
    for x, s in ((a, 1), (b, -1)):
        q = [(x, y0, 0), (x, ys, -d), (x, y1, -d), (x, y1, 0)]
        faced(m, "trim", [fr(*v) for v in q], fr.t * s, shade(RED, .8))
        box(m, "trim", fr, min(x, x + s * .05), max(x, x + s * .05), ys, y1, -d, -d + .05, IRON, "flr")
    quad(m, "trim", fr, (a, y1, -d), (b, y1, -d), (b, y1, 0), (a, y1, 0), shade(RED, .5))
    for y in (ys, ys + .62, y1 - .05):
        box(m, "trim", fr, a, b, y, y + .05, -d, -d + .05, IRON, "ftd")
    return op


def red_box(cx, S0, S1, N1, N0, g):
    """Two-storey extension of about 2010: flat roof, red panels, tall slits in a loose rhythm."""
    m, top = cx.m, 50.6
    for p, q, kind in ((N1, N0, "long"), (S1, N1, "east"), (N0, S0, "west")):
        fr, L = Frame.edge(p, q, 0)
        flip = lambda S: [(L - b, L - a) for a, b in S]  # measured from the north corner  # noqa: E731
        if kind == "long":
            up, lo = flip(UP), flip(LO)
        else:
            up, lo = [(1.25, 1.95), (2.55, 3.25), (3.8, 4.5), (5.15, 6.1)], [(1.45, 2.4), (3.05, 3.65), (4.8, 5.4)]
            if kind == "east":
                up, lo = [(L - b, L - a) for a, b in up], [(L - b, L - a) for a, b in lo]
        ops = [slit(m, fr, a, b, 46.1, 49.12) for a, b in up] + [slit(m, fr, a, b, 42.42, 45.35) for a, b in lo]
        wall(m, "trim", fr, 0, L, g - 1.5, top, ops, RED)
        X = sorted({v for ab in up for v in ab})
        if not m.far:
            for x in X:
                rect(m, "trim", fr, x - .008, x + .008, 49.12, top - .1, .004, REDJ)
            for x in sorted({v for ab in lo for v in ab}):
                rect(m, "trim", fr, x - .008, x + .008, 45.35, 46.05, .004, REDJ)
            gaps = [(a1, b0) for (_, a1), (b0, _) in zip([(0, 0), *sorted(up)], [*sorted(up), (L, L)])]
            for a, b in gaps:
                if b - a > 1.6:
                    for x in np.arange(a + .8, b - .4, .8):
                        rect(m, "trim", fr, x - .008, x + .008, g, top - .1, .004, REDJ)
            for y in (49.16, 46.06):
                rect(m, "trim", fr, 0, L, y - .008, y + .008, .004, REDJ)
            if kind != "long":
                e = 7.65 if kind == "west" else L - 7.65
                for x in (e - .22, e, e + .22):
                    tube(m, "trim", [fr(x, g - .2, .1), fr(x, 46, .1), fr(x, top - .3, .1)], .07, STEEL, 8)
            box(m, "trim", fr, 0, L, 42.36, 42.42, 0, .01, REDJ, "f")
    fr, L = Frame.edge(S0, S1, 0)
    rect(m, "trim", fr, 0, L, 48.9, top, 0, RED)
    flat_roof(cx, [S0, S1, N1, N0], top, .35, lin("#5B423C"))
    if not m.far:  # vents on the roof
        c = np.mean([S0, S1, N1, N0], 0)
        for dx, dz, w, h in ((-6, 1, .5, .5), (3, -1.5, .35, .8), (7, .5, .7, .45), (-11, -1, .3, .6)):
            f = Frame((c[0] + dx, 0, c[1] + dz), (1, 0, -.03))
            box(m, "trim", f, -w / 2, w / 2, top - .35, top - .35 + h, -w / 2, w / 2, STEEL, "flrbt")
    cx.solid(Polygon([S0, S1, N1, N0]), g - 1.5, top)


def comb(cx, name, SW, SE, bays, stair, box_, base, over, slide, gutter, basement=False, joined=False, wide_piers=()):
    """over: surveyed edges of the roof; slide: where it runs on down over the stair bay; gutter: height of the strip before the extension."""
    m = cx.m
    m.group, m.eave, m.base = name, 50.1, 42.6
    E, R, D = 50.1, 52.2, 10.75
    fr, L = Frame.edge(SW, SE, 0)
    NE, NW = P2(fr, L, -D), P2(fr, 0, -D)
    ops = []
    for a, b, n in bays:
        mid = [(a + b) / 2] if n > 4 else []
        wd = [(x, .16) for x in mid]
        blinds = RNG.random() < .4
        ops.append(strip(m, fr, a, b, [47.95, 48.5, 49.8], "gg", n, .12, wide=wd))
        ops.append(strip(m, fr, a, b, [44.45, 45.1, 46.4, 47.3], "ggg", n, .12, wide=wd))
        if not m.far:
            if blinds:  # white outside blinds, half way down
                for y in np.arange(45.75, 47.2, .1):
                    box(m, "trim", fr, a + .06, b - .06, y, y + .085, -.05, -.035, GREYW, "f")
            box(m, "trim", fr, a - .05, b + .05, 47.88, 47.95, 0, .07, WHITE, "ftd")
            box(m, "trim", fr, a - .05, b + .05, 44.38, 44.45, 0, .07, WHITE, "ftd")
        if basement:
            for c in ((a + b) / 2 - 1.78, (a + b) / 2 + 1.78) if n > 4 else ((a + b) / 2,):
                h = .93 if n > 4 else .6
                ops.append(strip(m, fr, c - h, c + h, [42.1, 43.5], "g", 2 if n > 4 else 1, .14, mull=.14))
    if name == "wing_mid":  # two of them show in the city picture, the others lie behind shrubs
        low = [strip(m, fr, c - .6, c + .6, [43.0, 43.55], "g", 2, .12) for c in (7.2, 14.6, 22.2, 26.1, 32.6)]
        note_windows(cx, name, fr, low, lambda o: CITY if 21 < o.t < 27 else "guess")
        ops += low
    elif basement:
        note_windows(cx, name, fr, [o for o in ops if o.y1 < 44], CITY)
    if basement and not m.far:
        up = [o for o in ops if o.y0 > 44]
        wall(m, "brick", fr, 0, L, 44.0, E, up, BRICK)
        wall(m, "render", fr, 0, L, base - 1.5, 44.0, [o for o in ops if o.y0 < 44], WHITE)
    else:
        ring_wall(m, "brick", fr, L, base - 1.5, E, ops, BRICK)
        if basement:
            rect(m, "render", fr, 0, L, base - 1.5, 44.0, .02, WHITE)
    box(m, "stone", fr, 0, L, 44.0, 44.28, 0, .06, CONC, "ftd")
    if not m.far:
        for a, b, n in bays[:-1]:
            t = b + .33
            if not wide_piers:
                for x in (t - .23, t + .23):
                    box(m, "brick", fr, x - .11, x + .11, 44.28, E - .1, 0, .13, TAN, "flr")
    for a, b in wide_piers:
        box(m, "brick", fr, a, b, base - 1.5, E - .05, 0, .36, BRICK, "flr")
        cx.solid(Polygon([P2(fr, a, 0), P2(fr, b, 0), P2(fr, b, .36), P2(fr, a, .36)]), base - 1.5, E)
    # west gable, north wall, east gable
    f, l = Frame.edge(NW, SW, 0)
    o = [strip(m, f, .6, 2.45, [43.2, 44.0, 45.7], "pg", 2, .14, GREYW, frame=.1, mull=.12)]  # emergency exit of the class rooms
    if joined:
        o.append(cellar_door(m, f, EXIT))
    ring_wall(m, "brick", f, l, 40.0 if joined else base - 1.5, E, o, BRICK, R)
    for k in range(3):
        if not m.far:
            box(m, "stone", f, .35 - .3 * k, 2.7 + .3 * k, 42.3, 43.2 - .17 * k, 0, 1.2 + .3 * k, shade(CONC, 1 - .05 * (k % 2)), "flrt")
    ramp_block(cx, f, .35, 2.7, 0, 1.2, 43.2, 42.7, .8)
    cx.pads.pop()  # stands on the ground, nothing to lower
    f, l = Frame.edge(NE, NW, 0)
    ring_wall(m, "brick", f, l, base - 1.5, E, [], BRICK)
    if not joined:
        f, l = Frame.edge(SE, NE, 0)
        ring_wall(m, "brick", f, l, base - 1.5, E, [], BRICK, R)
    top = survey_roof(cx, over, 49.83, R + .16, slide=slide)
    cx.solid(Polygon([SW, SE, NE, NW]), base - 1.5, E)
    # glazed stair bay at the north-west corner
    a, b, dz = stair
    q = [P2(fr, a, -D), P2(fr, b, -D), P2(fr, b, -D - dz), P2(fr, a, -D - dz)]
    f, l = Frame.edge(q[2], q[3], 0)
    o = strip(m, f, .45, l - .45, [43.4, 45.0, 46.2, 47.5, 48.9], "gggg", 5, .14, light=CORRIDOR if name == "wing_mid" else DARK, mull=.09)
    fall = (top.he - slide[3]) / slide[2]  # the roof goes on over the bay, a little steeper or flatter
    low = [top.he - top.thick + .05 - fall * (float((np.array(v) - top.A) @ top.w) - top.W) for v in (q[1], q[2])]
    ring_wall(m, "brick", f, l, base - 1.0 if not basement else 41, low[1], [o], BRICK)
    for a, b, h in ((q[1], q[2], low), (q[3], q[0], low[::-1])):
        f, l = Frame.edge(a, b, 0)
        fill(m, "brick", f, [np.array([(0, 41), (l, 41), (l, h[1]), (0, h[0])])], 0, BRICK)
    cx.solid(Polygon(q), 41, low[1])
    red_box(cx, *box_, 42.6)
    # white gutter strip between the old roof and the extension
    S0, S1 = np.array(box_[0]), np.array(box_[1])
    A, B = np.array(P2(fr, 0, -D)), np.array(P2(fr, L, -D))
    d = (B - A) / np.hypot(*(B - A))
    S0, S1 = S0 + d * .6, S1 - d * .6  # it stands back from the ends of the extension
    A2, B2 = A + d * np.dot(S0 - A, d), A + d * np.dot(S1 - A, d)
    G = [tuple(A2), tuple(B2), tuple(S1), tuple(S0)]
    flat(m, "trim", Polygon(G), gutter, lin("#D8DAD8"))
    for p, r in ((G[1], G[2]), (G[3], G[0])):
        f, l = Frame.edge(p, r, 0)
        rect(m, "brick", f, 0, l, 41, gutter, 0, shade(BRICK, .85))
    cx.solid(Polygon(G), 41, gutter)


def wings(cx):
    nb = [(3.9, 10.5, 8), (11.2, 18.05, 8), (18.75, 25.65, 8), (26.3, 28.95, 3), (29.3, 36.0, 8)]
    comb(cx, "wing_south", (542.69, -559.84), (587.2, -558.6), [(5.7, 12.9, 8), (16.3, 23.3, 8), (26.5, 33.5, 8), (37.0, 43.6, 8)], (.5, 6.1, 2.2),
         [(550.91, -572.25), (579.99, -571.34), (580.25, -580.01), (551.17, -580.94)], 42.6,
         [(542.4, -558.98), (587.3, -557.62), (587.69, -570.35), (542.79, -571.71)], (0, 6.49, 2.17, 49.0), 50.05, joined=True, wide_piers=((2.7, 5.25), (13.35, 15.9), (23.65, 26.1), (33.9, 36.4)))
    comb(cx, "wing_mid", (544.04, -600.98), (580.83, -599.8), nb, (.35, 6.05, 2.1),
         [(552.16, -613.3), (581.25, -612.37), (581.54, -621.05), (552.43, -621.97)], 42.6,
         [(543.64, -599.96), (580.92, -598.82), (581.3, -611.39), (544.02, -612.53)], (0, 6.44, 2.18, 48.82), 49.87)
    comb(cx, "wing_north", (545.38, -644.82), (582.2, -643.67), nb, (.35, 6.05, 2.1),
         [(553.49, -657.12), (582.6, -656.21), (582.87, -664.91), (553.76, -665.81)], 40.7,
         [(544.97, -643.76), (582.35, -642.63), (582.73, -655.31), (545.35, -656.44)], (0, 6.31, 2.45, 49.2), 50.22, basement=True)
    m = cx.m
    m.group = "links"
    for R in ([(581.09, -607.63), (588.64, -607.4), (588.73, -610.16), (581.18, -610.39)], [(582.43, -651.47), (589.87, -651.27), (589.94, -654.07), (582.51, -654.27)]):
        for i in (0, 2):
            fr, L = Frame.edge(R[i], R[i + 1], 0)
            o = [strip(m, fr, .7, L - .7, [46.9, 47.6, 48.9], "gg", 5, .12, light=CORRIDOR), strip(m, fr, 2.4, L - 2.4, [42.68, 43.6, 45.0, 45.7], "pgg", 3, .14, light=CORRIDOR)]
            wall(m, "brick", fr, 0, L, 41, 49.2, o, BRICK)
        flat_roof(cx, R, 49.3, .12)
        cx.solid(Polygon(R), 41, 49.3)


# ================================================================== entrance range and assembly hall
def text(s, h):
    A = lambda cx, cy, rx, ry, a, b, n=10: [(cx + rx * np.cos(k), cy + ry * np.sin(k)) for k in np.linspace(np.radians(a), np.radians(b), n)]  # noqa: E731
    G = dict(GLYPHS)
    G["G"] = ([[*A(.42, .5, .42, .5, 50, 318, 16), (.76, .42), (.45, .42)]], .80)
    G["y"] = ([[(0, .7), (.24, 0)], [(.48, .7), (.16, -.24)]], .48)
    G["m"] = ([[(0, 0), (0, .7)], [*A(.18, .48, .18, .22, 180, 0, 8), (.36, 0)], [*A(.54, .48, .18, .22, 180, 0, 8), (.72, 0)]], .72)
    G["i"] = ([[(0, 0), (0, .7)], [(0, .88), (0, .99)]], 0.)
    out, x = [], 0.
    for ch in s:
        lines, w = G[ch]
        g = unary_union([LineString(q).buffer(.062, cap_style=2, join_style=1, quad_segs=2) for q in lines])
        for q in g.geoms if hasattr(g, "geoms") else [g]:
            out.append(oriented_ccw(Polygon([((x + a) * h, b * h) for a, b in q.exterior.coords], [[((x + a) * h, b * h) for a, b in i.coords] for i in q.interiors])))
        x += w + .23
    return out, (x - .23) * h


def entrance(cx):
    m = cx.m
    m.group, m.eave, m.base = "entrance", 49.2, 41.56
    A, B = (597.93, -556.25), (621.2, -555.75)
    fr, L = Frame.edge(A, B, 0)
    ops = []
    for i in range(9):  # offices above
        c = 1.4 + 2.53 * i
        ops.append(strip(m, fr, c - 1.13, c + 1.13, [46.45, 47.95, 48.55], "gg", 3, .12, light=DARK, mull=.13, frame=.09))
        if i < 2 and not m.far:
            for y in np.arange(46.6, 47.95, .07):
                box(m, "trim", fr, c - 1.05, c + 1.05, y, y + .055, .0, .015, GREYW, "f")
    for c in (6.4, 16.6):
        ops.append(strip(m, fr, c - .33, c + .33, [43.3, 43.95], "g", 1, .15))
    y0 = 41.98
    ds = [strip(m, fr, c - 1.03, c + 1.03, [y0, y0 + 1.05, y0 + 2.12], "gg", 2, .3, GREYW, CORRIDOR, frame=.09, mull=.12) for c in (9.25, 11.4, 13.55)]
    ops += ds
    wall(m, "stone", fr, 0, L, 40.8, 49.2, ops, SAND[0])
    if not m.far:  # coursed sandstone slabs
        cut = unary_union([sbox(o.t - o.w / 2, o.y0, o.t + o.w / 2, o.y1) for o in ops] + [sbox(-1, 46.3, 30, 50)])
        y, r = 41.4, 0
        while y < 46.25:
            h = [.27, .36, .22, .32][r % 4]
            x = -RNG.uniform(0, .6)
            while x < L:
                w = RNG.uniform(.5, 1.3)
                b = sbox(max(x, 0), y, min(x + w, L), min(y + h, 46.3)).buffer(-.004, join_style=2)
                if b.area > .01 and not b.intersects(cut):
                    q0, q1, q2, q3 = b.bounds
                    rect(m, "stone", fr, q0, q2, q1, q3, .006, shade(SAND[RNG.integers(0, 7)], RNG.uniform(.94, 1.04)))
                x += w
            y += h
            r += 1
        box(m, "trim", fr, 0, L, 46.28, 46.36, 0, .09, GREYW, "ftd")
        box(m, "trim", fr, 6.85, 7.35, 42.9, 43.95, .006, .03, lin("#6F767A"))  # plate, left blank
        G, w = text("Gymnasium", .42)
        for p in G:
            fill(m, "trim", fr.at(11.4 - w / 2, 45.25), [np.array(q.coords)[:-1] for q in (p.exterior, *p.interiors)], .05, IRON)
            skirt_text(m, fr.at(11.4 - w / 2, 45.25), p)
    # canopy on four thin posts, three wide steps
    box(m, "stone", fr, 7.35, 15.45, 44.42, 44.56, 0, 2.05, lin("#C9C4B6"), "flrtd")
    box(m, "trim", fr, 7.25, 15.55, 44.56, 44.66, 0, 2.15, ZINC, "flrt")
    for t in (7.75, 15.05):
        tube(m, "trim", [fr(t, 41.8, 1.8), fr(t, 43, 1.8), fr(t, 44.42, 1.8)], .055, WHITE, 8)
    for k in range(3):
        y = y0 - .14 * k
        box(m, "stone", fr, 7.4 - .33 * k, 15.4 + .33 * k, y - .14, y, 0, 2.0 + .33 * k, shade(CONC, 1 - .05 * (k % 2)), "flrt")
    ramp_block(cx, fr, 7.4, 15.4, 0, 2.0, y0, 41.56, 1.0)
    cx.light(*fr(11.4, 44.35, 1.2), *fr(11.4, 41.9, 1.0), kind="canopy", watt=.5)
    # yard side: guessed after the front
    N0, N1 = (621.69, -567.78), (598.28, -568.46)
    f, l = Frame.edge(N0, N1, 0)
    ops = [strip(m, f, 1.4 + 2.53 * i - 1.13, 1.4 + 2.53 * i + 1.13, [46.45, 47.95, 48.55], "gg", 3, .12, mull=.13, frame=.09) for i in range(9)]
    ops += [strip(m, f, c - 1.2, c + 1.2, [41.7, 42.7, 43.95], "gg", 3, .2, GREYW, CORRIDOR) for c in (6, 9, 12)] + [strip(m, f, c - 1, c + 1, [42.8, 44], "g", 3, .12) for c in (16, 19)]
    ring_wall(m, "brick", f, l, 40.8, 49.2, ops, BRICK)
    survey_roof(cx, [(598.0, -555.4), (627.1, -554.52), (627.51, -568.15), (598.41, -569.03)], 49.0, 51.66)  # runs into the roof of the hall
    cx.solid(Polygon([A, B, N0, N1]), 40.8, 49.2)

    # ---- hall: white fins, tall windows, a thin canopy band
    m.group = "hall"
    SW, SE, NE, NW = (620.45, -521.97), (640.25, -521.5), (640.99, -570.2), (621.75, -570.6)
    top = survey_roof(cx, [(640.5, -520.93), (642.02, -570.76), (621.05, -571.39), (619.53, -521.57)], 49.0, 53.21, hip=(7.56, 7.5))
    fr, L = Frame.edge(SW, SE, 0)
    ops = []
    for i in range(5):
        c = 2.4 + 3.4 * i + .25
        ops.append(strip(m, fr, c - 1.35, c + 1.35, [43.75, 44.6], "g", 3, .12))
    top.wall(m, "brick", fr, L, 40.5, ops, BRICK)
    for i in range(6):
        for dx in (-.32, .32):
            t = .75 + 3.42 * i + dx
            if 0 < t < L:
                box(m, "trim", fr, t - .1, t + .1, 41.2, 48.9, 0, .14, WHITE, "flr")

    def bays(fr, t0, n, w, h0):
        """White fins at right angles to the front; four by three panes above a thin canopy, glazed doors below."""
        o = []
        for i in range(n):
            a, b = t0 + i * w, t0 + (i + 1) * w
            o.append(strip(m, fr, a + .28, b - .28, [45.75, 46.72, 47.75, 48.75], "ggg", 4, .1, mull=.17, wide=(((a + b) / 2, .24),), light=DARK))
            o.append(strip(m, fr, a + .28, b - .28, [h0, h0 + 1.0, 44.35], "pg" if i % 3 else "gg", 4, .1, light=CORRIDOR if i == 2 else DARK, mull=.09))
        for i in range(n + 1):
            t = t0 + i * w
            for y0, y1, n0, n1 in ((h0 - .35, 44.75, .95, .55), (44.88, 48.85, .62, .30)):  # fins taper upwards
                q = [(0, y0), (n0, y0), (n1, y1), (0, y1)]
                for s in (-1, 1):
                    faced(m, "trim", [fr(t + s * .11, y, v) for v, y in q], fr.t * s, WHITE)
                quad(m, "trim", fr, (t - .11, y0, n0), (t + .11, y0, n0), (t + .11, y1, n1), (t - .11, y1, n1), WHITE)
        T1 = t0 + n * w
        box(m, "stone", fr, t0 - .3, T1 + .3, 44.75, 44.88, 0, .95, lin("#8F9294"), "flrtd")
        box(m, "stone", fr, t0 - .3, T1 + .3, 41.0, h0 - .12, 0, 1.15, CONC, "flrt")
        box(m, "stone", fr, t0 - .3, T1 + .3, 41.0, h0 - .3, 0, 1.5, CONC, "flrt")
        cx.solid(Polygon([P2(fr, t0 - .3, 0), P2(fr, T1 + .3, 0), P2(fr, T1 + .3, 1.15), P2(fr, t0 - .3, 1.15)]), 41, h0 - .12)
        return o, t0, T1
    fr, L = Frame.edge(SE, NE, 0)
    o, a, b = bays(fr, 1.3, 7, 4.385, 42.35)
    wall(m, "trim", fr, a - .1, b + .1, 40.5, 49.0, o, WHITE)
    rect(m, "brick", fr, 0, a - .1, 40.5, 49.0, 0, BRICK)
    slots = [Op(t, w, 41.74, 41.94) for t, w in ((12.9, 1.55), (17.3, 1.0), (21.7, 1.1))]
    note_windows(cx, "hall", fr, slots, CITY + ": narrow slots in the plinth, purpose unknown")
    if not m.far:
        for o_ in slots:
            box(m, "trim", fr, o_.t - o_.w / 2 - .06, o_.t + o_.w / 2 + .06, 41.69, 41.99, 1.5, 1.515, shade(CONC, .7), "f")
            box(m, "trim", fr, o_.t - o_.w / 2, o_.t + o_.w / 2, o_.y0, o_.y1, 1.5, 1.52, lin("#17181A"), "f")
    o2 = []
    rect(m, "brick", fr, b + .1, L, 40.5, 49.0, 0, BRICK)
    for t in np.arange(b + 4.4, L, 4.35):
        box(m, "trim", fr, t - .13, t + .13, 41.2, 48.9, 0, .14, WHITE, "flr")
    del o2
    f1 = P2(Frame.edge(NW, SW, 0)[0], 0, 0)
    fr, L = Frame.edge(NW, SW, 0)
    s = 14.95  # the court begins here, the part before it stands inside the entrance range
    o, a, b = bays(fr, s + 1.05, 7, 4.385, 42.35)
    wall(m, "trim", fr, a - .1, b + .1, 40.5, 49.0, o, WHITE)
    rect(m, "brick", fr, 0, a - .1, 40.5, 49.0, 0, BRICK)
    rect(m, "brick", fr, b + .1, L, 40.5, 49.0, 0, BRICK)
    del f1
    fr, L = Frame.edge(NE, NW, 0)
    o = [strip(m, fr, a, b, [42.6, 43.5, 45.85, 46.25, 47.3, 48.85], "pgpgg", [a + (b - a) * k / 5 for k in range(1, 5)], .25, GREYW, light=DARK, mull=.07) for a, b in ((.4, 5.9), (6.35, 12.6), (13.05, 18.8))]
    top.wall(m, "brick", fr, L, 40.5, o, BRICK)
    for t in (6.12, 12.82):
        box(m, "trim", fr, t - .16, t + .16, 41.2, 48.9, 0, .3, WHITE, "flr")
    for a, b in ((SE, NE), (NW, SW)):  # the walls meet the roof over the windows
        f, l = Frame.edge(a, b, 0)
        top.wall(m, "trim", f, l, 48.99, [], WHITE)
    cx.solid(Polygon([SW, SE, NE, NW]), 40.5, 49.2)


def skirt_text(m, fr, p):
    for r in (p.exterior, *p.interiors):
        q = np.array(r.coords)[:-1]
        for a, b in zip(q, np.roll(q, -1, 0)):
            quad(m, "trim", fr, (a[0], a[1], 0), (b[0], b[1], 0), (b[0], b[1], .05), (a[0], a[1], .05), shade(IRON, .7))


def ramp_block(cx, fr, t0, t1, n0, n1, top, g, run):
    """Collision for a platform with steps on three sides: smooth slopes."""
    q = lambda t, n, y: fr(t, y, n)  # noqa: E731
    T = []
    C = [(t0, n0), (t0, n1), (t1, n1), (t1, n0)]
    O = [(t0 - run, n0), (t0 - run, n1 + run), (t1 + run, n1 + run), (t1 + run, n0)]
    faces = [[(c, top) for c in C]] + [[(O[i], g - .02), (O[i + 1], g - .02), (C[i + 1], top), (C[i], top)] for i in range(3)]
    for f in faces:
        p = np.array([q(t, n, y) for (t, n), y in f])
        if np.cross(p[1] - p[0], p[2] - p[0])[1] < 0:
            p = p[::-1]
        T += [p[[0, 1, 2]], p[[0, 2, 3]]]
    cx.col += [np.array(T)]
    poly = Polygon([tuple(q(t, n, 0)[[0, 2]]) for t, n in O])
    cx.pads.append((poly, lambda x, z: np.full(len(x), g)))


# ================================================================== eastern buildings
def east(cx):
    m = cx.m
    m.group, m.eave, m.base = "pavilion", 45.4, 41.45
    # ---- low link between hall and pavilion
    R = [(640.86, -559.26), (649.8, -559.03), (658.78, -564.75), (661.99, -566.79), (657.62, -573.63), (647.36, -567.07), (641.06, -567.23)]
    for i in (0, 1, 4, 5):
        fr, L = Frame.edge(R[i], R[i + 1], 0)
        n = max(1, int((L - 1) // 2.9))
        o = []
        for k in range(n):
            c = L / 2 + (k - (n - 1) / 2) * 2.9
            is_door = (i, k) in ((0, 1), (4, 1))
            o.append(strip(m, fr, c - 1.2, c + 1.2, [41.6 if is_door else 42.4, 43.3, 44.2], "gg", 3, .14, light=CORRIDOR))
        wall(m, "brick", fr, 0, L, 40.8, 44.63, o, BRICK)
    # its ridge bends with the link; both ends run into the walls of the hall and the pavilion
    north, ridge, south = ([(640.35, -558.53), (649.95, -558.23), (662.81, -566.28)], [(640.49, -563.17), (648.68, -562.91), (660.35, -570.22)],
                           [(640.63, -567.81), (647.41, -567.6), (657.88, -574.15)])
    up3 = lambda p, y: (p[0], y, p[1])  # noqa: E731
    for side in (north, south):
        for k in (0, 1):
            f = [up3(side[k], 44.6), up3(side[k + 1], 44.6), up3(ridge[k + 1], 46.3), up3(ridge[k], 46.3)]
            cx.col.append(np.asarray(faced(m, "tiles", f, (0, 1, 0), ROOF)))
            if not m.far:
                faced(m, "trim", [(x, y - .14, z) for x, y, z in f], (0, -1, 0), shade(WHITE, .7))
                out = np.array(side[k]) - ridge[k]
                faced(m, "trim", [f[0], f[1], up3(side[k + 1], 44.46), up3(side[k], 44.46)], (out[0], 0, out[1]), WHITE)
    cx.solid(Polygon(R), 40.8, 44.6)
    # ---- pavilion with class rooms
    R = [(665.66, -561.04), (692.66, -578.29), (683.21, -593.09), (656.21, -575.84)]

    def row(y, doors, last, top=45.1):
        def f(fr, L):
            o, t = [], .85
            for k in range(last):
                a, b = t, t + 3.0
                hit = [d for d in doors if a - .3 < d < b + .3]
                if hit:
                    d = hit[0]
                    o.append(door(m, fr, d, 1.2, 41.6, 2.2, WHITE, True, DARK, top=top - 43.8))
                    for q0, q1 in ((a, d - .75), (d + .75, b)):
                        if q1 - q0 > .55:
                            o.append(strip(m, fr, q0, q1, [y, y + .45, top], "gg", max(1, round((q1 - q0) / .7)), .12))
                else:
                    o.append(strip(m, fr, a, b - .12, [y, y + .45, top], "gg", 4, .12))
                if not m.far:
                    box(m, "trim", fr, a - .16, a - .04, 41.5, top + .1, 0, .07, WHITE, "flr")
                t += 3.14
            return o
        return f

    def ne(fr, L):
        o = [strip(m, fr, a, a + 2.85, [42.75, 43.35, 44.85, 45.3], "ggg", 4, .14) for a in (.75, 3.85, 10.05, 13.35)]
        return o + [door(m, fr, 8.4, 1.5, 41.75, 2.3, WHITE, True, CORRIDOR, 1, top=1.1)]
    house(cx, R, 45.4, 48.75, 40.6, [row(43.35, (8.1, 20.6), 9), ne, row(43.75, (4.8, 17.6), 9), None], (1, 3), roof_=survey_roof(cx, [(666.02, -560.2), (693.58, -577.44), (683.33, -593.84), (655.76, -576.61)], 45.2, 48.9))
    # ---- open covered walk to the southern building
    m.group = "south_building"
    R = [(670.66, -546.76), (673.37, -548.45), (662.39, -566.01), (659.68, -564.32)]
    flat(m, "stone", Polygon(R), 44.35, FELT)
    skirt(m, "trim", Polygon(R), 44.1, 44.35, WHITE)
    flat(m, "trim", Polygon(R), 44.1, WHITE, up=False)
    for i in (1, 3):
        fr, L = Frame.edge(R[i], R[(i + 1) % 4], 0)
        for t in np.linspace(.6, L - .6, 7):
            if not m.far:
                tube(m, "trim", [fr(t, 41, -.2), fr(t, 42.5, -.2), fr(t, 44.1, -.2)], .06, WHITE, 8)
            cx.solid(Point(*P2(fr, t, -.2)).buffer(.08, 1), 41, 44.1)
    t = Mesh()
    flat(t, "x", Polygon(R), 44.35, (1, 1, 1))
    cx.col += [x[0] for v in t.b.values() for x in v]
    # ---- flat pavilion beside it
    R = [(662.43, -547.53), (667.33, -550.59), (661.42, -560.04), (656.52, -556.98)]
    HI, LOW = 45.4, 44.35  # two heads and a lower middle between them
    cut = lambda a, b, k: tuple(np.array(a) + (np.array(b) - a) * k)  # noqa: E731
    W1, W2 = (cut(R[3], R[0], k) for k in (.396, .619))
    E1, E2 = (cut(R[1], R[2], k) for k in (.381, .604))
    for q, y, ws in (([R[0], R[1], E1, W2], HI, {0: "w", 1: "d", 2: "-", 3: "w"}), ([W2, E1, E2, W1], LOW, {1: "-", 3: "w"}), ([W1, E2, R[2], R[3]], HI, {0: "-", 1: "-", 2: "w", 3: "w"})):
        for i, k in ws.items():
            fr, L = Frame.edge(q[i], q[(i + 1) % 4], 0)
            if k == "w":
                h = min(1.3, L / 2 - .3)
                o = [strip(m, fr, L / 2 - h, L / 2 + h, [42.6, 43.3, 44.7 if y == HI else 43.9], "gg", 3, .14)]
            else:
                o = [door(m, fr, 3, 1.1, 41.6, 2.15, lin("#7F8886"))] if k == "d" else []
            wall(m, "brick", fr, 0, L, 40.6, y - .2, o, BRICK)
        flat_roof(cx, q, y)
        cx.solid(Polygon(q), 40.6, y)
    # ---- two-storey building with a glazed basement towards a sunken garden
    m.eave, m.base = 48.9, 40.3
    R = [(676.0, -522.08), (692.41, -532.48), (679.81, -552.04), (663.59, -541.66)]

    def south(fr, L):
        return [strip(m, fr, 8.75, 11.65, [42.0, 42.7, 43.4, 44.3, 45.1], "gggp", 4, .12, light=CORRIDOR), strip(m, fr, 8.75, 11.65, [45.5, 46.4, 47.7, 48.75], "ggg", 4, .12, light=CORRIDOR)]

    def long(rev):
        def f(fr, L):
            o = []
            X = lambda t: L - t if rev else t  # noqa: E731
            for k in range(6):
                a, b = sorted((X(3.75 + 3.13 * k), X(3.75 + 3.13 * k + 2.75)))
                o.append(strip(m, fr, a, b, [47.05, 47.45, 48.5], "gg", 4, .12))
                o.append(strip(m, fr, a, b, [43.3, 43.85, 45.0, 45.7], "ggp", 4, .12))
                o.append(strip(m, fr, a - .15, b + .15, [40.4, 41.4, 42.15], "gg", 5, .12, mull=.13))
                if not m.far:
                    for t in ((a - .19, b + .19) if k % 2 == 0 else (b + .19,)):
                        box(m, "trim", fr, t - .07, t + .07, 42.4, 48.8, 0, .1, WHITE, "flr")
            a, b = sorted((X(.8), X(2.35)))
            o.append(strip(m, fr, a, b, [42.5, 43.55, 45.6, 47.3], "gpg", 2, .12, light=CORRIDOR))
            box(m, "stone", fr, min(X(3.4), X(22.6)), max(X(3.4), X(22.6)), 42.2, 42.4, 0, .12, WHITE, "ftdlr")
            return o
        return f

    def north(fr, L):  # large framed window over the covered walk
        return [strip(m, fr, 6.55, 11.3, [45.4, 46.2, 47.4, 48.9], "pgg", 5, .1, GREYW, CORRIDOR), door(m, fr, 9.0, 1.9, 41.6, 2.2, WHITE, True, CORRIDOR, 2)]
    house(cx, R, 48.9, 52.85, 37.8, [south, long(True), north, long(False)], (0, 2), roof_=survey_roof(cx, [(693.29, -533.01), (680.75, -553.07), (663.11, -542.03), (675.65, -521.97)], 48.8, 53.05))
    # ---- old sports hall with its flat annexe
    m.group, m.eave, m.base = "sports_old", 49.2, 42.4
    R = [(631.58, -640.26), (655.14, -654.78), (646.77, -668.04), (623.25, -653.45)]

    def hall(fr, L):
        o = [strip(m, fr, 1.4 + 4.2 * k, 1.4 + 4.2 * k + 3.6, [45.6, 46.6, 47.6, 48.6], "ggg", 4, .15) for k in range(6)]
        return o + [door(m, fr, 24.6, 1.8, 42.45, 2.2, lin("#6E7B7A"), True, CORRIDOR, 2)]
    house(cx, R, 49.0, 51.9, 41, [hall, None, None, None], (1, 3), col=TAN,
          roof_=survey_roof(cx, [(632.02, -638.45), (656.05, -653.47), (646.65, -668.51), (622.62, -653.48)], 48.53, 52.29))
    m.eave = 46
    A = [(623.25, -653.45), (646.77, -668.04), (641.66, -676.17), (618.24, -661.37)]
    for i in (1, 2, 3):
        fr, L = Frame.edge(A[i], A[(i + 1) % 4], 0)
        o = [strip(m, fr, 2 + 3.4 * k, 4.2 + 3.4 * k, [44.4, 45.2], "g", 3, .12) for k in range(7)] if i == 2 else []
        if i == 3:
            o = [door(m, fr, 6.2, 1.8, 42.7, 2.2, lin("#6E7B7A"), True, CORRIDOR, 2)]
        wall(m, "brick", fr, 0, L, 41, 45.75, o, TAN)
    flat_roof(cx, A, 45.95)
    if not m.far:
        for a, b, w, d, h in ((640, -672.5, 2.6, 1.8, 1.1), (621.5, -660.3, 2.4, 1.4, .9), (629, -663, .7, .7, .6), (633, -660, .7, .7, .6)):
            f = Frame((a, 0, b), (.85, 0, -.527))
            box(m, "trim", f, -w / 2, w / 2, 45.7, 45.7 + h, -d / 2, d / 2, STEEL, "flrbt")
    cx.solid(Polygon(A), 41, 45.95)


def caretaker(cx):
    """Small gabled house by the street; the lamp in it is the only home light on the site."""
    m = cx.m
    m.group, m.eave, m.base = "caretaker", 45.98, 42.6
    R = [(544.94, -521.94), (554.13, -521.63), (554.64, -536.81), (545.45, -537.12)]

    def south(fr, L):
        return [strip(m, fr, 3.35, 4.7, [44.1, 44.6, 45.45], "gg", 2, .14)]

    def east_(fr, L):
        return [strip(m, fr, 9.0, 10.4, [44.35, 45.65], "g", 2, .14, light=HOME), strip(m, fr, 2.2, 3.5, [44.35, 45.65], "g", 2, .14), door(m, fr, 4.7, 1.0, 42.85, 2.1, lin("#5B6E5A")), strip(m, fr, 6.0, 7.3, [44.35, 45.65], "g", 2, .14)]

    def west(fr, L):
        return [strip(m, fr, .85, 3.25, [44.5, 45.6], "g", 4, .14), door(m, fr, 4.5, .95, 42.85, 2.15, lin("#C9CCCB"))]
    house(cx, R, 45.95, 48.55, 41.4, [south, east_, None, west], (0, 2), ov=.4, og=.3)
    if not m.far:
        fr, L = Frame.edge(R[1], R[2], 0)
        box(m, "stone", fr, 3.9, 5.5, 42.2, 42.83, 0, 1.0, CONC)
        f = Frame((549.8, 0, -526.5), (1, 0, 0))
        box(m, "brick", f, -.35, .35, 47.6, 49.5, -.35, .35, BRICK, "flrbt")


def sports_new(cx):
    """Large sports hall: white concrete below, dark ribbed metal above, translucent band to the south-east."""
    m = cx.m
    m.group, m.eave, m.base = "sports_new", 50.4, 41.5
    R = [(777.63, -500.4), (817.35, -525.64), (793.12, -563.69), (763.01, -544.5), (763.88, -543.14), (755.14, -537.59)]
    TOP, MID, METAL = 50.44, 46.55, lin("#6E6660")
    Q = [*R[:3], (753.47, -538.43)]  # above, the metal skin runs on over the recess of the entrance
    for i in range(6):
        fr, L = Frame.edge(R[i], R[(i + 1) % 6], 0)
        o, z0 = [], MID
        if i == 0:
            z0 = 46.6
            o = [strip(m, fr, a, b, [43.95, 48.45], "p", max(1, int((b - a) / 1.15)), .05, lin("#DDE3E4"), frame=.05, mull=.03) for a, b in ((2.9, 7.35), (8.9, 22.6), (24.2, 37.8), (39.4, 43.9))]
            o += [strip(m, fr, a, b, [43.95, 48.45], "p", 3, .05, lin("#5F8A78"), frame=.05, mull=.03) for a, b in ((7.35, 8.9), (22.6, 24.2), (37.8, 39.4))]
            o.append(door(m, fr, 29.2, 1.3, 41.8, 2.1, lin("#77706A"), False))
        elif i == 2:
            o = [strip(m, fr, 21.0, 33.3, [45.1, 46.5], "g", 9, .15, IRON, CORRIDOR), door(m, fr, 2.1, 1.4, 42.0, 2.2, IRON, False)]
        elif i == 5:
            o = [door(m, fr, 40.3, 2.4, 41.9, 2.3, IRON, True, DARK, 2)]
        elif i == 4:
            o = [strip(m, fr, 2.0, 8.4, [41.75, 43.0, 44.9], "gg", 6, .2, IRON, CORRIDOR)]
        poly = [o_ for o_ in o if o_.y1 > z0]
        wall(m, "render", fr, 0, L, 40.4, z0, [o_ if o_.y1 <= z0 else Op(o_.t, o_.w, o_.y0, z0) for o_ in o] if not poly else [], WHITE) if not poly else ring_wall(m, "render", fr, L, 40.4, TOP - .1, o, WHITE)
        if i in (3, 4):
            continue
        if i in (2, 5):
            fr, L = Frame.edge(*((Q[2], Q[3]) if i == 2 else (Q[3], Q[0])), 0)
        n0 = .1
        spans = [(0, L)] if not poly else [(0, 2.9), (43.9, L)]
        for a, b in spans:
            rect(m, "trim", fr, a, b, z0, TOP, n0, METAL)
            if not m.far:
                k = int((b - a) / .9)
                for x in np.linspace(a, b, k + 1)[:-1]:
                    box(m, "trim", fr, x + .3, x + .62, z0, TOP - .1, n0, n0 + .05, shade(METAL, .92), "flr")
                box(m, "trim", fr, a, b, z0 - .06, z0, 0, n0 + .03, STEEL, "fd")
        if poly:
            rect(m, "trim", fr, 2.9, 43.9, 48.45, TOP, n0, METAL)
            if not m.far:
                box(m, "trim", fr, 2.9, 43.9, 48.4, 48.47, 0, n0 + .03, STEEL, "fd")
    flat(m, "trim", Polygon(Q).difference(Polygon(R)), MID, WHITE, up=False)
    flat_roof(cx, Q, TOP + .05, .35)
    c, u, v = np.array([786.2, -532.0]), np.array([.844, -.536]), np.array([.536, .844])
    if not m.far:
        for i in range(8):  # roof lights and solar panels
            p = c + u * (-15.5 + 4.4 * i)
            f = Frame((p[0], 0, p[1]), (u[0], 0, u[1]))
            box(m, "trim", f, -.8, .8, 50.1, 50.6, -9, -7.4, lin("#D5DADB"), "flrbt")
            for k in range(5):
                n = -4.5 + 3.1 * k
                quad(m, "trim", f, (-1.9, 50.2, n + .9), (1.9, 50.2, n + .9), (1.9, 50.65, n - .9), (-1.9, 50.65, n - .9), lin("#1B2433"))
    del v
    cx.solid(Polygon(R), 40.4, MID)
    cx.solid(Polygon(Q), MID, TOP)


def huts(cx):
    m = cx.m
    m.group, m.eave, m.base = "huts", 44, 41.5
    R = [(711.49, -573.83), (708.25, -579.02), (705.63, -577.38), (706.84, -575.45), (705.05, -574.33), (707.09, -571.08)]
    for i in range(6):
        fr, L = Frame.edge(R[i], R[(i + 1) % 6], 0)
        wall(m, "brick", fr, 0, L, 41, 43.6, [door(m, fr, L / 2, 1.1, 42.0, 1.4, lin("#5F6A68"), False)] if i == 2 else [], BRICK)
    flat_roof(cx, R, 43.7, .06)
    cx.solid(Polygon(R), 41, 43.7)
    R = [(532.7, -543.2), (536.22, -543.12), (536.34, -545.52), (532.86, -545.69)]
    house(cx, R, 44.75, 45.4, 42, [None, None, None, None], (1, 3), mat="trim", col=lin("#7B6A55"), ov=.2, og=.15)
    # yard shelter: roof on posts, back wall towards the trees
    m.group = "shelter"
    R = [(613.83, -606.56), (617.98, -606.79), (617.62, -613.3), (613.46, -613.07)]
    V = gable(cx, *R, 43.75, 44.43, ov=.1, og=.1, col=lin("#574F4B"), edge=lin("#6B4F3A"))
    del V
    wood = lin("#7A5B40")
    for i in range(4):
        fr, L = Frame.edge(R[i], R[(i + 1) % 4], 0)
        for t in (.12, L / 2) if L > 5 else (.12,):
            box(m, "trim", fr, t - .07, t + .07, 41, 43.78 if t < 1 else 44.4, -.14, 0, wood, "flrb")
        if i == 3:
            box(m, "trim", fr, .2, L - .2, 41.75, 43.6, -.1, -.05, wood, "flrbt")
            box(m, "trim", fr, .3, L - .3, 42.1, 42.16, -.6, -.12, shade(wood, 1.2), "flrbtd")
            cx.solid(Polygon([P2(fr, 0, 0), P2(fr, L, 0), P2(fr, L, -.12), P2(fr, 0, -.12)]), 41, 43.9)


# ================================================================== cellar stair (outside, by the main wing)
def cellar(cx, name, fr, door_t, about, status, reach=4.0):
    """Straight flight down along the east front to a steel door in the plinth. The terrain is lowered inside the well;
    paving around it covers the ground samples that go down with it."""
    m = cx.m
    m.group, m.base = name, 40.9
    n, tread, floor = 10, .29, FLOOR
    t1 = door_t - .95  # foot of the flight
    t0, t2 = t1 - n * tread, door_t + .95
    top = cx.ground(*P2(fr, t0 - .3, .8)) + .03
    rise, w = (top - floor) / n, 1.42
    PQ = lambda a, b, p, q: Polygon([P2(fr, a, p), P2(fr, b, p), P2(fr, b, q), P2(fr, a, q)])  # noqa: E731
    stone = lin("#A5A29A")
    lamp_y = 44.0 if door_t == CELLAR else 43.34
    if not m.far:
        for k in range(n):  # step k reaches down from the previous level
            a, y = t0 + k * tread, top - (k + 1) * rise
            quad(m, "stone", fr, (a, y, w), (a + tread, y, w), (a + tread, y, 0), (a, y, 0), shade(stone, .95 if k % 2 else 1.0))
            quad(m, "stone", fr, (a, y, 0), (a, y, w), (a, y + rise, w), (a, y + rise, 0), shade(stone, .7))
            box(m, "trim", fr, a, a + .045, y + rise - .004, y + rise + .004, .05, w - .02, lin("#D8B63C") if k in (0, n - 1) else shade(stone, .8), "t")
        quad(m, "stone", fr, (t1, floor, w), (t2, floor, w), (t2, floor, 0), (t1, floor, 0), shade(stone, .85))
        box(m, "trim", fr, t2 - .75, t2 - .35, floor, floor + .012, .5, .9, IRON, "ft")  # drain
        for q in range(6):
            box(m, "trim", fr, t2 - .72 + .06 * q, t2 - .70 + .06 * q, floor + .012, floor + .016, .53, .87, STEEL, "t")
        c, e = shade(CONC, .92), top + .22
        box(m, "stone", fr, t0 - .1, t2 + .22, floor - .4, e, w, w + .22, c, "fbtlr")  # outer wall
        box(m, "stone", fr, t2, t2 + .22, floor - .4, e, 0, w, c, "bltr")
        quad(m, "stone", fr, (t2, floor, w), (t2, floor, 0), (t2, e, 0), (t2, e, w), c)
        rail = [P2(fr, t0 - .05, w + .11), P2(fr, t2 + .11, w + .11), P2(fr, t2 + .11, .05)]
        railing(m, rail, e, .92, IRON, .13)
        hr = [fr(t0, top + .9, w - .07), fr((t0 + t1) / 2, (top + floor) / 2 + .9, w - .07), fr(t1 + .2, floor + .9, w - .07)]
        tube(m, "trim", hr, .022, STEEL, 7)
        box(m, "trim", fr, door_t - .16, door_t + .16, lamp_y, lamp_y + .12, 0, .14, IRON)  # lamp above the door
        box(m, "glass", fr, door_t - .13, door_t + .13, lamp_y - .12, lamp_y, .02, .12, (.9, .72, .42), "flrd")
    cx.light(*fr(door_t, lamp_y - .15, .2), *fr(door_t - .2, floor, .8), kind="door", watt=.35)
    # collision: slope, landing, walls; the opening is at the head of the stair
    L_ = [fr(t, y, q) for t, y, q in ((t0, top, 0), (t0, top, w), (t1, floor, w), (t1, floor, 0), (t2, floor, w), (t2, floor, 0))]
    cx.col += [np.array([[L_[0], L_[1], L_[2]], [L_[0], L_[2], L_[3]], [L_[3], L_[2], L_[4]], [L_[3], L_[4], L_[5]]])]
    cx.solid(PQ(t0 - .1, t2 + .22, w, w + .22), floor - .4, top + 1.1)
    cx.solid(PQ(t2, t2 + .22, 0, w), floor - .4, top + 1.1)
    well = PQ(t0 + .02, t2 + .1, -.6, w + .1)

    def depth(x, z):
        s = (np.column_stack([x, z]) - np.array(P2(fr, 0, 0))) @ fr.t[[0, 2]]
        k = np.clip(np.ceil((s - t0) / tread), 1, n)
        return np.where(s > t1, floor, top - k * rise) - .05
    cx.pads.append((well, depth))
    # paving over the disturbed ground
    hole = PQ(t0, t2 + .22, -1, w + .22)
    apron = PQ(t0 - reach, t2 + reach, 0, w + reach).difference(hole)
    pave(cx, apron, 1.0, shade(SLAB, 1.08), .02, collide=True)
    at = lambda t, q, y: [round(float(v), 2) for v in fr(t, y, q)]  # noqa: E731
    head = float(np.degrees(np.arctan2(fr.n[0], -fr.n[2])) % 360)
    return {"position": at(door_t, .0, floor), "standAt": at(door_t, .8, floor), "facing": round(head, 1), "door": {"width": 1.04, "height": 2.04, "hinge": "right side seen from outside, opens inwards"},
            "floorBehindDoor": floor, "inside": at(door_t, -1.2, floor), "wing": about,
            "stairTop": at(t0 - .4, w / 2, top), "stair": {"steps": n, "riser": round(rise, 3), "tread": tread, "width": w, "down": round(float(np.degrees(np.arctan2(fr.t[0], -fr.t[2])) % 360), 1)},
            "node": f"{name}:* is the stair; the door leaf is part of the wall mesh", "status": status}


def pave(cx, poly, size, col, up=.02, collide=False, mat="stone", vary=.10, angle=0.0, joint=0.0):
    """Slabs that follow the natural ground; heights are sampled at every corner."""
    from shapely import affinity
    c = poly.centroid
    p = affinity.rotate(poly, angle, origin=c)
    x0, z0, x1, z1 = p.bounds
    sx, sz = (size, size) if np.isscalar(size) else size
    T, C = [], []
    for j in range(int((z1 - z0) / sz) + 1):
        off = sx / 2 * (j % 2) if joint else 0
        for i in range(-1, int((x1 - x0) / sx) + 1):
            q = sbox(x0 + i * sx + off, z0 + j * sz, x0 + (i + 1) * sx + off - joint, z0 + (j + 1) * sz - joint)
            if not p.contains(q):
                q = q.intersection(p)
            if q.is_empty or q.area < .02:
                continue
            f = RNG.uniform(1 - vary, 1 + vary)
            for g in q.geoms if hasattr(q, "geoms") else [q]:
                if g.geom_type != "Polygon":
                    continue
                t = Mesh()
                flat(t, "x", affinity.rotate(g, -angle, origin=c), lambda x, z: np.array([cx.ground(a, b) for a, b in zip(x, z)]) + up, (1, 1, 1))
                for v in t.b.values():
                    for k in v:
                        T.append(k[0])
                        C.append(np.full(k[0].shape, 1.0) * np.asarray(col) * f)
    if T and not cx.m.far:
        cx.m.add(mat, np.concatenate(T), np.concatenate(C))
    if collide and T:
        cx.col += [np.concatenate(T)]


# ================================================================== yard
def flight(cx, p0, p1, w, n, y0, y1, rails=True, col=CONC):
    """Straight flight from the upper end p0 (height y0) down to p1 (height y1)."""
    m = cx.m
    p0, p1 = np.array(p0, float), np.array(p1, float)
    fr, L = Frame.edge(p0, p1, 0)
    tread, rise = L / n, (y0 - y1) / n
    for k in range(n):
        y = y0 - k * rise
        box(m, "stone", fr, k * tread - (.5 if k == 0 else 0), (k + 1) * tread, y1 - .6, y, -w / 2, w / 2, shade(col, 1.0 if k % 2 else .94), "tr")
        for s, f in ((-1, "b"), (1, "f")):
            box(m, "stone", fr, k * tread - (.5 if k == 0 else 0), (k + 1) * tread, y1 - .6, y, -w / 2, w / 2, shade(col, .8), f)
    q = lambda t, y, v: fr(t, y, v)  # noqa: E731
    T = [q(-.5, y0, w / 2), q(0, y0, w / 2), q(L, y1, w / 2), q(L, y1, -w / 2), q(0, y0, -w / 2), q(-.5, y0, -w / 2)]
    tr = np.array([[T[0], T[1], T[4]], [T[0], T[4], T[5]], [T[1], T[2], T[3]], [T[1], T[3], T[4]]])
    up = np.cross(tr[:, 1] - tr[:, 0], tr[:, 2] - tr[:, 0])[:, 1] < 0
    tr[up] = tr[up][:, ::-1]
    cx.col += [tr]
    area = Polygon([P2(fr, -.5, w / 2), P2(fr, L, w / 2), P2(fr, L, -w / 2), P2(fr, -.5, -w / 2)])

    def h(x, z):
        s = (np.column_stack([x, z]) - p0) @ fr.t[[0, 2]]
        return y0 - np.clip(np.floor(s / tread + 1e-6), 0, n - 1) * rise
    cx.pads.append((area, h))
    if rails:
        for v in (-w / 2 + .12, w / 2 - .12):
            posts(m, [q(0, y0, v), q(L * .5, (y0 + y1) / 2, v), q(L, y1, v)])


def posts(m, P, h=.92):
    """Square steel handrail with posts at the given points."""
    for p in P:
        f = Frame(p, (1, 0, 0))
        box(m, "trim", f, -.03, .03, -.1, h, -.03, .03, STEEL, "flrbt")
    tube(m, "trim", [np.array(p) + (0, h - .02, 0) for p in P], .035, STEEL, 4)


def low_wall(cx, line, top, base, w=.3, mat="brick", col=BRICK):
    m = cx.m
    for a, b in zip(line, line[1:]):
        fr, L = Frame.edge(a, b, 0)
        T = top if np.isscalar(top) else None
        box(m, mat, fr, -w / 2, L + w / 2, base, T, -w / 2, w / 2, col, "flrb")
        box(m, "stone", fr, -w / 2 - .04, L + w / 2 + .04, T, T + .09, -w / 2 - .04, w / 2 + .04, CONC, "flrbt")
    cx.solid(LineString(line).buffer(w / 2, cap_style=3, join_style=2), base, (top if np.isscalar(top) else 43) + .09)


def line(cx, a, b, w=.06, col=lin("#D9D8D2"), up=.028):
    """Painted line on the ground."""
    fr, L = Frame.edge(a, b, 0)
    k = max(1, int(L / .5))
    s = np.linspace(0, L, k + 1)
    G = lambda t, n: (*fr(t, 0, n)[:1], cx.ground(*P2(fr, t, n)) + up, fr(t, 0, n)[2])  # noqa: E731
    T = []
    for t0, t1 in zip(s, s[1:]):
        p = [G(t0, w / 2), G(t1, w / 2), G(t1, -w / 2), G(t0, -w / 2)]
        T += [[p[0], p[1], p[2]], [p[0], p[2], p[3]]]
    cx.m.add("trim", np.array(T), col)


def yard(ground):
    """Court, steps, low walls and painted lines (yard_near.glb)."""
    global RNG
    RNG = np.random.default_rng(1957)
    cx = Ctx(False, ground, None)
    m, g = cx.m, ground
    m.group, m.eave, m.base = "court", 41.5, 41.5
    # fan-shaped steps from the street, straight kerb at the top
    top, bot, n = 42.72, 41.58, 9
    c, R = np.array([609.3, -511.4]), 11.7
    clip = Polygon([(603.8, -519.7), (615.3, -519.7), (615.3, -525), (603.8, -525)])
    prev, rise = None, (top - bot) / n
    D = [Point(*c).buffer(R - .37 * (n - 1 - k), 40).intersection(clip) for k in range(n)]
    for k, p in enumerate(D):
        y = top - (k + 1) * rise + rise * .0
        ring = p if prev is None else p.difference(prev)
        flat(m, "stone", ring, y, shade(CONC, 1.0 - .07 * (k % 2)))
        skirt(m, "stone", p, y - rise - (.4 if k == n - 1 else 0), y, shade(CONC, .72))
        prev = p
    kerb = sbox(602.9, -519.72, 616.2, -519.25)
    flat(m, "stone", kerb, top, lin("#B9B6AD"))
    skirt(m, "stone", kerb, top - .6, top, lin("#A29F97"))
    t = Mesh()
    flat(t, "x", kerb, top, (1, 1, 1))
    cx.col += [x[0] for v in t.b.values() for x in v]
    q = np.array([(603.8, top, -519.7), (615.3, top, -519.7), (615.3, bot, -523.0), (603.8, bot, -523.0)])
    cx.col += [np.array([q[[0, 1, 2]], q[[0, 2, 3]]])[:, ::-1]]
    from shapely import contains_xy

    def h(x, z):
        out = np.full(len(x), top - .04)
        for k in range(n - 1, -1, -1):
            out = np.where(contains_xy(D[k], x, z), top - (k + 1) * rise, out)
        return out
    pave(cx, Polygon([(596.6, -519.25), (625.0, -519.25), (625.0, -518.2), (612.4, -518.2), (612.4, -515.6), (604.9, -515.6), (604.9, -518.2), (596.6, -518.2)]), (.98, .49), SLAB, .03, joint=.012, collide=True)
    cx.pads += [(D[-1], h), (kerb, lambda x, z: np.full(len(x), top - .02))]
    for x in (606.1, 611.9):
        posts(m, [(x, top, -519.6), (x, top - .5, -521.2), (x, bot, -523.2)])
    # court: large slabs with strips of small cobbles
    court = Polygon([(597.9, -523.4), (603.8, -523.4), *[p for p in D[-1].exterior.coords if p[1] < -520.5 and 603.9 < p[0] < 615.2][::1], (615.3, -523.2), (618.8, -523.2), (619.6, -555.0), (598.4, -555.4)]).buffer(0)
    entry = sbox(603.0, -558.6, 616, -553.0)
    base_ = court.difference(entry)
    strips = unary_union([sbox(599, z, 618.6, z + .42) for z in np.arange(-552, -524, 2.94)])
    pave(cx, base_.difference(strips), (.98, .49), SLAB, .03, joint=.012, vary=.12, collide=True)
    pave(cx, base_.intersection(strips), (.42, .14), lin("#77736B"), .024, joint=.012, vary=.2, collide=True)
    for z in (-530.0, -527.2):  # flagpoles on the hall side
        x, y = 616.6, g(616.6, z)
        tube(m, "trim", [(x, y - .2, z), (x, y + 4, z), (x, y + 8.4, z)], [.07, .06, .04], STEEL, 10)
        tube(m, "trim", [(x, y, z), (x, y + .1, z), (x, y + .14, z)], .15, STEEL, 10)
        lathe(m, "trim", (x, y + 8.4, z), [(.05, 0), (.07, .03), (.0, .06)], IRON, 8)
        cx.solid(Point(x, z).buffer(.08, 1), y - .3, y + 3)
    # walls of the court
    low_wall(cx, [(604.4, -518.35), (596.1, -518.5), (596.3, -522.7)], 43.75, 41.4)
    low_wall(cx, [(612.9, -518.0), (625.3, -517.7)], 43.35, 41.4)
    low_wall(cx, [(596.3, -522.7), (597.4, -549.95)], 42.95, 41.0, mat="stone", col=shade(CONC, .85))
    low_wall(cx, [(606.2, -568.8), (606.8, -594.5)], 42.8, 40.9, mat="stone", col=shade(CONC, .85))
    m.group = "steps"
    flight(cx, (595.3, -551.4), (598.7, -551.3), 2.3, 7, g(594.6, -551.4) + .01, 41.62)
    flight(cx, (608.0, -597.55), (612.2, -598.3), 2.4, 9, g(607.2, -597.5) + .01, g(613, -598.4) + .02)
    a, b = np.array([656.0, -650.0]), np.array([654.6, -652.1])
    ya, yb = g(*a), g(*b)
    if abs(ya - yb) > .25:
        flight(cx, b if yb > ya else a, a if yb > ya else b, 2.0, 5, max(ya, yb) + .01, min(ya, yb) + .01)

    # ---- painted lines, measured on the aerial photo
    m.group = "lines"
    O, u = np.array([626.3, -626.0]), np.array([16.2, 26.0])
    S = float(np.hypot(*u))
    u /= S
    v = np.array([u[1], -u[0]])  # to the island side
    at = lambda s, q: tuple(O + u * s + v * q)  # noqa: E731
    for i in range(16):  # pads between the lanes
        s = 1.6 + 1.82 * i
        if s < S:
            pad = Polygon([at(s - .55, -.16), at(s + .45, -.16), at(s + .45, .3), at(s - .55, .3)])
            pave(cx, pad, 5, lin("#D9D8D2"), .03, mat="trim", vary=0)
    for i in range(32):
        s = .2 + .93 * i
        line(cx, at(s, .55), at(s, 9.6))
        if s > 13:
            line(cx, at(s, -.55), at(s, -8.6))
    line(cx, at(.2, 9.6), at(29.05, 9.6))
    line(cx, at(12.9, -.55), at(29.05, -.55))
    for i in range(9):
        s = 14.1 + 1.82 * i
        pave(cx, Polygon([at(s - .5, -9.4), at(s + .4, -9.4), at(s + .4, -8.95), at(s - .5, -8.95)]), 5, lin("#D9D8D2"), .03, mat="trim", vary=0)
    d = np.array([.822, -.569])
    for A, B in (((653.0, -611.4), (656.3, -607.5)), ((656.8, -606.9), (659.6, -603.7))):
        A, B = np.array(A), np.array(B)
        far = 15.8
        for p, r in ((A, B), (A, A + d * far), (B, B + d * far), (A + d * far, B + d * far), (A + d * far / 2, B + d * far / 2)):
            line(cx, tuple(p), tuple(r), .05)
    # red all-weather pitch in the north
    red = Polygon([(613.6, -664.2), (632.4, -675.9), (625.5, -686.8), (607.0, -675.2)])
    pave(cx, red, 1.0, lin("#8C4A3E"), .05, vary=.03, angle=32)
    r = [np.array(p) for p in red.buffer(-.6, join_style=2).exterior.coords]
    for a, b in zip(r, r[1:]):
        line(cx, tuple(a), tuple(b), .05, up=.075)
    line(cx, tuple((r[0] + r[1]) / 2), tuple((r[2] + r[3]) / 2), .05, up=.075)
    # planted island: timber edge
    isl = [(636.0, -632.5), (646.5, -643.0), (656.5, -637.0), (666.0, -625.0), (654.0, -614.0), (643.5, -618.8)]
    for a, b in zip(isl, isl[1:] + isl[:1]):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        k = max(2, int(L / 2))
        P = [np.array(a) + (np.array(b) - a) * i / k for i in range(k + 1)]
        for p, q in zip(P, P[1:]):
            y = (g(*p) + g(*q)) / 2
            f, l = Frame.edge(p, q, 0)
            box(m, "stone", f, 0, l, y - .2, y + .14, -.06, .06, CONC, "flrbt")
    return cx


def placements(g):
    """Street kit models by reference. `map` = stands on a mapped point, `aerial` = read off the aerial photo."""
    out = []

    def put(model, x, z, heading=0.0, src="map"):
        out.append({"model": model, "position": [round(x, 2), round(g(x, z), 2), round(z, 2)], "heading": round(heading % 360, 1), "source": src})
    for x, z in ((620.4, -583.1), (619.1, -619.5), (625, -589.4), (622.6, -593), (618.5, -628.1), (648.8, -572.8)):
        put("play-table-tennis", x, z, 32)
    c = np.array([650.5, -628.0])
    for x, z in ((639.3, -628.1), (642.1, -622.5), (644.8, -618), (656.4, -615.8), (661.5, -620.1), (645.8, -626.8), (649.1, -625.1), (650.6, -624.9), (654.3, -627.9), (651.2, -634.7), (645.3, -634.7), (647.5, -630.3), (655.6, -582), (654.4, -590.3)):
        dx, dz = c - (x, z)
        put("bench-concrete", x, z, np.degrees(np.arctan2(dx, -dz)))
    put("bench-classic", 620.1, -594.7, 90)
    for x, z, h in ((668.7, -587.3, 32), (672.1, -589.2, 32), (675.2, -591, 32), (679.5, -593.8, 32), (664.9, -584.6, 32), (634.6, -572.7, 0), (631, -572.9, 0), (627.4, -573.1, 0), (632.9, -575.7, 0), (629.2, -575.9, 0)):
        put("picnic-table", x, z, h)
    for x, z in ((659.9, -589.7), (619.4, -593.7), (657.2, -572.8), (606.7, -599.3)):
        put("bin-city", x, z)
    # bicycle stands: hoops one metre apart, planes across the row
    rng = np.random.default_rng(7)

    def bikes(p, q, step=1.0, share=.25, src="map"):
        p, q = np.array(p, float), np.array(q, float)
        L = np.hypot(*(q - p))
        t = (q - p) / L
        h = float(np.degrees(np.arctan2(t[1], t[0]))) + 0.0
        for s in np.arange(.5, L, step):
            x, z = p + t * s
            put("bike-stand", x, z, h, src)
            if rng.random() < share:
                x2, z2 = p + t * (s + .2)
                put(("bicycle-city", "bicycle-basket", "bicycle-sport")[rng.integers(0, 3)], x2, z2, h + (180 if rng.random() < .5 else 0), src)
    bikes((602.3, -545.5), (602.3, -527.5), src="photo")
    bikes((614.0, -545.0), (614.0, -531.0), src="photo")
    a, b = np.array([704.6, -578.8]), np.array([662.9, -645.7])
    d = (a - b) / np.hypot(*(a - b))
    nrm = np.array([d[1], -d[0]])
    for k in range(14):  # rows across the long paved strip beside the hedge
        s = 5 + k * 5.3
        o = b + d * s
        bikes(o - nrm * 1.8, o + nrm * 1.8, .9, .3, "aerial")
    bikes((556, -669.3), (584, -670.2), 1.0, .45)
    bikes((709.5, -570.5), (716.5, -559.0), 1.0, .2)
    bikes((770, -551.5), (787, -562.5), 1.0, .2)
    for x, z, h in ((602.9, -547.6, 90), (602.4, -536.2, 90), (614.2, -526.0, 270), (604.8, -606, 90), (604.9, -626.5, 90), (651.5, -600.5, 0)):
        put("lamp-box", x, z, h, "photo" if z > -550 else "invented")
    return out


def cellar_plan(cx):
    """Outlines for the interior that will be drawn under the building later."""
    R = lambda q: [[round(float(x), 2), round(float(z), 2)] for x, z in q]  # noqa: E731

    def wing(a, b, d=10.75):
        f, L = Frame.edge(a, b, 0)
        return R([a, b, P2(f, L, -d), P2(f, 0, -d)])
    part = lambda name, q, why, **k: {"name": name, "outline": q, "floor": FLOOR, "ceiling": CEIL, "evidence": why, **k}  # noqa: E731
    return {
        "about": "Outside outlines at cellar level, [x, z] world metres; take off about 0.4 m for the outer walls. Floor and ceiling are one assumed level for all parts. "
                 "The ground (height.bin) and the solid collision blocks of the buildings still fill these outlines: an interior has to be a scene of its own or cut them out.",
        "parts": [
            part("main", R(M), "cellar windows along the east front and a mapped underground footway"),
            part("wing_south", wing((542.69, -559.84), (587.2, -558.6)), "none seen (plinth without windows); assumed", joins=["main"]),
            part("wing_mid", wing((544.04, -600.98), (580.83, -599.8)), "two cellar windows in the city model", joins=["link_mid"]),
            part("wing_north", wing((545.38, -644.82), (582.2, -643.67)), "full basement storey with windows towards the sunken lawn (ground 40.65 there)", joins=["link_north"]),
            part("link_mid", R([(581.09, -607.63), (588.64, -607.4), (588.73, -610.16), (581.18, -610.39)]), "assumed", joins=["main", "wing_mid"]),
            part("link_north", R([(582.43, -651.47), (589.87, -651.27), (589.94, -654.07), (582.51, -654.27)]), "assumed", joins=["main", "wing_north"]),
        ],
        "passage": {"line": [[598.1, -603.8], [597.9, -597.7], [597.2, -569.1]], "mapId": "w1192110582", "evidence": "map: footway, tunnel, level -1; inner stairs are mapped as entrances at both ends"},
        "windows": cx.cellar,
        "notFound": "No light wells, no bicycle ramp and no outside cellar stair show in the aerial photo, the city model or the map; parts of the walls lie in deep shadow or behind shrubs.",
    }


def build(far, ground, lod):
    global RNG
    RNG = np.random.default_rng(1956)
    cx = Ctx(far, ground, lod)
    cx.cellar = []
    main_wing(cx)
    wings(cx)
    entrance(cx)
    east(cx)
    caretaker(cx)
    sports_new(cx)
    huts(cx)
    fe = Frame.edge(M[1], M[2], 0)[0]
    hook = cellar(cx, "cellar_in", fe, CELLAR, "main", "door real: mapped entrance to a mapped underground footway, its pane shows in the city model; that the way down is an outside stair along the wall, and how deep, is assumed")
    sw = np.array([542.69, -559.84]), np.array([587.2, -558.6])
    fw = Frame.edge(P2(Frame.edge(*sw, 0)[0], 0, -10.75), sw[0], 0)[0]
    hook2 = cellar(cx, "cellar_out", fw, EXIT, "wing_south", "invented: no source shows a cellar door here; the wall is blank in the city model", 3.4)
    r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
    fr, _ = Frame.edge((597.93, -556.25), (621.2, -555.75), 0)
    if not far:
        cx.notes = {
            "hooks": {
                "about": "World metres. facing = compass direction (0 north, 90 east) that the door looks to.",
                "cellarEntrance": hook,
                "cellarExit": hook2,
                "mainEntrance": {"position": r(fr(11.4, 41.98, 0)), "standAt": r(fr(11.4, 41.98, 1.0)), "facing": 178.8, "door": {"width": 2.06, "height": 2.12, "count": 3}, "status": "real (photo)"},
            },
            "cellar": cellar_plan(cx),
            "placements": placements(ground),
        }
    cx.replaced += IDS
    return cx


EXTRA = {"yard_near.glb": yard}
CITY = "observed from the city model"
NOTES = {
    "facades": {
        "main wing, south gable": {"storeys": 3, "axes": "6 lights in 3 fields", "status": CITY, "also": "photo of 2007 (brick, white frames)"},
        "main wing, east front": {"storeys": 3, "axes": 48, "status": CITY, "guessed": "cellar windows north of z -608; which corridor windows are lit; the outside stair in front of the mapped cellar door"},
        "main wing, west front": {"storeys": 3, "axes": 47, "status": CITY, "guessed": "ground floor north of z -625"},
        "main wing, north gable": {"storeys": 3, "axes": 1, "status": CITY, "guessed": "door of the red lift tower (seen from above only)"},
        "wing south, south front": {"storeys": 2, "axes": "4 bays of 8 lights", "status": CITY, "note": "no cellar windows visible"},
        "wing middle, south front": {"storeys": 2, "axes": "4 bays of 8 lights, 1 of 3", "status": CITY, "guessed": "westernmost 3.5 m behind a tree; three of the five cellar windows"},
        "wing north, south front": {"storeys": "2 and basement", "axes": "4 bays of 8 lights, 1 of 3", "status": CITY, "guessed": "westernmost 3.5 m behind a tree"},
        "wings, west gables": {"axes": 1, "status": CITY, "note": "blank brick with the mapped emergency exit; seen on the south wing, mapped on all three", "invented": "cellar exit with its stair at the south wing"},
        "wings, stair bays": {"axes": 5, "status": CITY},
        "red extensions, east ends": {"storeys": 2, "axes": "4 above, 3 below", "status": CITY},
        "red extensions, west and north": {"storeys": 2, "axes": "18 above, 20 below; ends 4 and 3", "status": "photo (one of the three buildings)", "guessed": "the same rhythm is used for all three"},
        "links between main wing and wings": {"storeys": 2, "status": "guess"},
        "entrance range, court side": {"storeys": 2, "axes": "9 above, 3 double doors", "status": "photo", "also": CITY, "invented": "the lettering 'Gymnasium'"},
        "entrance range, yard side": {"storeys": 2, "status": "guess", "note": "copied from the court side; in deep shadow in every source"},
        "hall, west and east": {"axes": 7, "status": CITY, "also": "photo (west)"},
        "hall, south": {"axes": 5, "status": CITY},
        "hall, north": {"axes": 3, "status": CITY, "guessed": "small divisions"},
        "pavilion": {"storeys": 1, "axes": "9 bays per side, 4 groups and a door on the gable", "status": CITY, "guessed": "south-west gable, eastern half of the yard side"},
        "low link and flat pavilion": {"storeys": 1, "status": "guess"},
        "southern building": {"storeys": "2 and basement", "axes": "6 bays and a stair window", "status": CITY},
        "old sports hall": {"status": CITY, "note": "blank brick gables and north side", "guessed": "whole south-east front (hidden in every source) and the annexe windows"},
        "caretaker's house": {"storeys": 1, "status": CITY, "guessed": "two of the three east windows, all doors' look"},
        "new sports hall": {"axes": "translucent band with 3 green strips", "status": CITY, "guessed": "entrance glazing in the recess"},
    },
    "roofs": "The state model gives the red extensions a sloping roof; aerial photo and photo show flat roofs, so they are flat. Edges and forms of all others are measured on the city model.",
    "mapBarriersModelled": ["w1191353509", "w1191353536", "w1191353537", "w1191353538"],
    "mapStepsModelled": ["w1085311385", "w1085311396", "w1191353515", "w1301531609"],
    "placementsAbout": "Street kit models (assets/street) by reference: position = world metres on the ground, heading = compass direction of the model's front (-z). Entries with source 'map' stand on mapped points; if the game already places furniture from data.json, skip those.",
}
CREDITS = """School site, model
Own work, generated by tools/bake/landmarks/annette.py (no third-party geometry).
Plans and heights: Geobasis NRW, 3D building model LoD2, terrain and aerial photo, dl-de/zero-2-0
Roof edges and window layout: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at and measured only
Steps, furniture, bicycle stands, walls: (c) OpenStreetMap contributors, ODbL 1.0
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
Looked at only, nothing copied into the files (Wikimedia Commons): noebse, 2007 (CC BY-SA 2.5); XXShrekPurpleXX (CC0)
"""
