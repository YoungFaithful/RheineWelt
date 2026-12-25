"""St. Antonius in Hassels (brick church of the 1920s/30s) with its forecourt at Am Schoenenkamp / Toenisstrasse.
Plan and heights: corner points of the City of Duesseldorf's textured model and the state's surface heights; windows read off
that model's walls; details of the front, the ridge turret and the forecourt from photos on Wikimedia Commons (looked at only);
flagpoles, planters and posts from the aerial photo. Built in the church's own axes (u = along the nave to the choir, v = to the
right when one faces the front, metres from the tip of the front gable) and turned into the world at the end."""
import numpy as np
from annette import P2, pave
from geom import Frame, Mesh, Op, band, box, fill, flat, lathe, lin, oval, quad, rect, reveal, shade, skirt, tube
from gothic import UP3, faced, finial, octagon, plate, slope, spire
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon, box as sbox
from shapely.ops import unary_union

ANCHOR = np.array([490.0, 0.0, -2985.0])
CHURCH = "DENW20AL00000gD9"
O, C, S = np.array([483.4, -2980.2]), .86474, -.50222
G0, FLOOR = 41.2, 43.0  # foot of all walls (below the ground), floor inside
CL, CLD, CLL = lin("#6B5B53"), lin("#4C423D"), lin("#7C695F")  # clinker: wall, arches and ornaments, lighter course
COPPER, COPPERD, SLATE, SLATED = lin("#7F9C8C"), lin("#5F7A6C"), lin("#5A6068"), lin("#474C53")
PALE, CONC, WOOD, IRON, GREEN, DARK = lin("#DAD6C8"), lin("#9B978E"), lin("#5C4433"), lin("#2B2E30"), lin("#3F5B34"), (0., 0., 0.)
NAVEL = (.20, .13, .06)
E = lambda a, b: Frame.edge(a, b, 0)  # noqa: E731
FR = Frame((1.7, 0, 0), (0, 0, 1))  # the front: t = v, y = metres above sea level, n towards the street
AXES = (6.85, 11.9, 16.95, 21.95, 27.0)  # windows of the nave


def W(u, v):
    return float(O[0] + u * C - v * S), float(O[1] + u * S + v * C)


def turn(cx):
    R, off = np.array([[C, 0, S], [0, 1, 0], [-S, 0, C]]), np.array([O[0], 0, O[1]])
    for L in cx.m.b.values():
        L[:] = [(P @ R + off, N @ R, uv, c, a) for P, N, uv, c, a in L]
    cx.col[:] = [np.asarray(t, float).reshape(-1, 3, 3) @ R + off for t in cx.col]
    for q in cx.lights:
        for k in ("position", "target"):
            x, y, z = q[k]
            q[k] = [round(W(x, z)[0], 2), y, round(W(x, z)[1], 2)]


def arch(m, fr, op, w, col=CLD, n=.03):
    """Rowlock arch over a round or segment-headed opening."""
    if m.far:
        return
    r0, r1 = op.ring()[2:], op.grow(w).ring()[2:]
    if op.rise > op.w * .45:
        k = np.linspace(np.pi / 2, -np.pi / 2, len(r0))
        c = op.y1 - op.w / 2
        r1 = np.column_stack([op.t + (op.w / 2 + w) * np.sin(k), c + (op.w / 2 + w) * np.cos(k)])
    for a, b, c_, d in zip(r0, r0[1:], r1, r1[1:]):
        q = [(*c_, n), (*d, n), (*b, n), (*a, n)]
        faced(m, "clinker", [fr(*p) for p in q], fr.n, col)


def window(m, fr, op, bars=6, light=NAVEL, sill=.55, depth=.3, w=.25, sillcol=PALE):
    """Narrow window: brick arch, leaded glass between iron bars, pale sill. The wall has to cut `op` out."""
    t0, t1 = op.t - op.w / 2, op.t + op.w / 2
    if m.far:
        rect(m, "glass", fr, t0, t1, op.y0, op.y1, .04, light)
        return
    reveal(m, "clinker", fr, op.ring(), depth, CLD)
    fill(m, "glass", fr, [op.ring()], -depth + .02, light, (t0 - op.w, t1 + op.w, op.y0, op.y1))
    if op.w > .6:
        for k in (1, 2):
            t = t0 + op.w * k / 3
            rect(m, "trim", fr, t - .015, t + .015, op.y0, op.y1 - op.rise * .4, -depth + .04, IRON)
    for y in np.linspace(op.y0, op.y1 - op.rise, bars + 1)[1:]:
        rect(m, "trim", fr, t0, t1, y - .015, y + .015, -depth + .045, IRON)
    arch(m, fr, op, w)
    if sill:
        slope(m, "stone", fr, t0 - .06, t1 + .06, op.y0 - sill, op.y0, .10, -depth, sillcol)


def face(cx, p0, p1, y0, y1, ops=(), col=CL):
    fr, L = E(p0, p1)
    m = cx.m
    if m.far or not ops:
        rect(m, "clinker", fr, 0, L, y0, y1, 0, col)
    else:
        fill(m, "clinker", fr, [np.array([(0, y0), (L, y0), (L, y1), (0, y1)]), *[o.ring()[::-1] for o in ops]], 0, col)
    return fr, L


def chevron(m, fr, t, y, w=.42, h=.42):
    """Small roof-shaped mark of two rows of bricks standing out of the wall."""
    if m.far:
        return
    for s in (-1, 1):
        a, b = (t, y + h), (t + s * w, y)
        P = [(a[0], a[1], .05), (b[0], b[1], .05), (b[0], b[1] - .11, .05), (a[0], a[1] - .11, .05)]
        faced(m, "clinker", [fr(*p) for p in P], fr.n, CLD)
        faced(m, "clinker", [fr(*P[0]), fr(*P[1]), fr(b[0], b[1], 0), fr(a[0], a[1], 0)], UP3, CLL)


def front(cx):
    m = cx.m
    m.group = "front"
    L, R_, T, yt, ys = -7.9, 8.2, .17, 63.4, 58.9
    ring = np.array([(L, G0), (R_, G0), (R_, ys), (4.1, ys), (T, yt), (-3.75, ys), (L, ys)])
    c, r = (.0, 50.85), 2.0
    rose = oval(*c, r, r, 36)
    slits = [Op(T + s * .43, .40, 56.1, 59.6, .2, 6) for s in (-1, 1)]
    door = np.array([(-4.35, FLOOR), (4.65, FLOOR), (4.65, 45.35), (-4.35, 45.35)])
    lun = [Op(v, 1.15, 45.66, 46.24, .57, 8) for v in (-2.75, .15, 3.05)]
    if m.far:
        fill(m, "clinker", FR, [ring], 0, CL)
        fill(m, "stone", FR, [oval(*c, r, r, 12)], .05, shade(PALE, .8))
        for o in slits:
            rect(m, "trim", FR, o.t - .2, o.t + .2, o.y0, o.y1, .04, IRON)
        rect(m, "trim", FR, -4.35, 4.65, FLOOR, 45.35, .04, WOOD)
    else:
        fill(m, "clinker", FR, [ring, rose[::-1], door[::-1], *[o.ring()[::-1] for o in (*slits, *lun)]], 0, CL)
        # the rose: a net of pale stone bars, star upon star
        reveal(m, "clinker", FR, rose, .38, CLD)
        fill(m, "glass", FR, [rose], -.34, (.30, .20, .10), (c[0] - 4, c[0] + 4, c[1] - 4, c[1] + 4))
        rad, n = (.30, .68, 1.12, 1.56, 1.98), 12
        pt = lambda i, k: (c[0] + rad[i] * np.sin((k + .5 * (i % 2)) * 2 * np.pi / n), c[1] + rad[i] * np.cos((k + .5 * (i % 2)) * 2 * np.pi / n))  # noqa: E731
        bars = [LineString([pt(i, k), pt(i + 1, k + d)]) for i in range(4) for k in range(n) for d in ((0, -1) if i % 2 == 0 else (0, 1))]
        net = unary_union([b.buffer(.058, cap_style=2) for b in bars] + [Point(c).buffer(.36, quad_segs=6).difference(Point(c).buffer(.23, quad_segs=6)),
                                                                        Point(c).buffer(2.0, quad_segs=9).difference(Point(c).buffer(1.88, quad_segs=9))])
        plate(m, "stone", FR, net.simplify(.004), -.32, -.12, PALE)
        band(m, "clinker", FR, oval(*c, 2.0, 2.0, 36), oval(*c, 2.42, 2.42, 36), 0, .04, CLD)
        band(m, "clinker", FR, oval(*c, 2.42, 2.42, 36), oval(*c, 2.52, 2.52, 36), 0, .02, CLL)
        for o in slits:
            reveal(m, "clinker", FR, o.ring(), .3, CLD)
            fill(m, "trim", FR, [o.ring()], -.28, shade(IRON, .4))
            for y in np.arange(o.y0 + .1, o.y1 - .1, .19):
                quad(m, "trim", FR, (o.t - .2, y, -.06), (o.t + .2, y, -.06), (o.t + .2, y + .13, -.24), (o.t - .2, y + .13, -.24), shade(IRON, 1.3))
        for v in (-5.6, 6.25):
            for y in (54.4, 52.7, 51.0):
                chevron(m, FR, v, y)
        # scupper with a round head over the coping, copper chute below
        for v in (-5.6, 6.25):
            k = np.linspace(0, np.pi, 11)
            plate(m, "clinker", FR, Polygon([(v + .55 * np.cos(a), ys + .02 + .55 * np.sin(a)) for a in k]), -.35, .06, CLD, back=True)
            box(m, "trim", FR, v - .16, v + .16, 57.15, 59.0, 0, .30, CLD, "flrtd")
            box(m, "stone", FR, v - .24, v + .24, 56.75, 57.2, 0, .36, CONC, "flrtd")
        for o in lun:
            reveal(m, "clinker", FR, o.ring(), .25, CLD)
            fill(m, "glass", FR, [o.ring()], -.22, (.3, .2, .1), (o.t - 2, o.t + 2, 45, 47))
            arch(m, FR, o, .26)
    # copings
    for a, b in ((L - .08, -3.75), (4.1, R_ + .08)):
        box(m, "stone", FR, a, b, ys, ys + .12, -3.0, .08, COPPERD, "flrtb")
    for a, b in (((-3.75, ys), (T, yt)), ((T, yt), (4.1, ys))):
        P = [FR(a[0], a[1], .08), FR(b[0], b[1], .08), FR(b[0], b[1] + .16, .08), FR(a[0], a[1] + .16, .08)]
        faced(m, "stone", P, FR.n, COPPERD)
        faced(m, "stone", [P[3], P[2], FR(b[0], b[1] + .16, -.45), FR(a[0], a[1] + .16, -.45)], UP3, COPPER)
        faced(m, "stone", [FR(a[0], a[1] - .3, -.45), FR(b[0], b[1] - .3, -.45), FR(b[0], b[1] + .16, -.45), FR(a[0], a[1] + .16, -.45)], -FR.n, COPPERD)
    if not m.far:  # stone cross on the tip
        box(m, "stone", FR, T - .13, T + .13, yt, yt + .3, -.3, 0, CONC, "flrtb")
        box(m, "stone", FR, T - .06, T + .06, yt + .3, yt + 1.05, -.21, -.09, CONC, "flrtb")
        box(m, "stone", FR, T - .28, T + .28, yt + .64, yt + .76, -.21, -.09, CONC, "flrtbd")
    # sides and back of the front block, over the nave
    face(cx, (1.7, R_), (4.75, R_), G0, ys)
    face(cx, (4.75, L), (1.7, L), G0, ys)
    for a, b in ((R_, 3.6), (-3.3, L)):
        face(cx, (4.75, a), (4.75, b), 54.8, ys)
    cx.solid(sbox(2.9, L, 4.75, R_), G0, ys)
    for a, b in ((L, -4.35), (4.65, R_)):
        cx.solid(sbox(1.7, a, 2.95, b), G0, ys)
    cx.solid(sbox(1.7, -4.4, 2.9, 4.7), 45.35, ys)


def portal(cx):
    """Entrance: six steps between low walls, flat canopy on two brick piers, three doors behind."""
    m = cx.m
    m.group = "portal"
    f = FR
    g = min(cx.ground(*W(-2.6, v)) for v in (-4, 0, 4))
    if not m.far:
        box(m, "clinker", f, -4.35, 4.65, FLOOR, 45.35, -1.2, -1.19, shade(CL, .8), "f")
        for t, n in ((-4.35, 1), (4.65, -1)):
            faced(m, "clinker", [f(t, FLOOR, 0), f(t, FLOOR, -1.2), f(t, 45.35, -1.2), f(t, 45.35, 0)], f.t * n, shade(CL, .8))
        faced(m, "stone", [f(-4.35, 45.35, 0), f(4.65, 45.35, 0), f(4.65, 45.35, -1.2), f(-4.35, 45.35, -1.2)], -UP3, CONC)
        for v, w, glass in ((-2.75, 1.9, False), (.15, 2.1, True), (3.05, 1.9, False)):
            box(m, "trim", f, v - w / 2 - .1, v + w / 2 + .1, FLOOR, 45.25, -1.19, -1.12, shade(WOOD, .7), "flrt")
            for s in (-1, 1):
                a, b = sorted((v + s * .02, v + s * w / 2))
                if glass:
                    fill(m, "glass", f, [np.array([(a, FLOOR + .1), (b, FLOOR + .1), (b, 45.15), (a, 45.15)])], -1.10, (.35, .24, .12), (a - 1, b + 1, FLOOR, 45.2))
                    for y in np.arange(FLOOR + .1, 45.2, .34):
                        box(m, "trim", f, a, b, y - .02, y + .02, -1.11, -1.07, IRON, "ftd")
                    for t in np.linspace(a, b, 4):
                        box(m, "trim", f, t - .02, t + .02, FLOOR + .05, 45.18, -1.11, -1.06, IRON, "flr")
                else:
                    box(m, "trim", f, a, b, FLOOR + .03, 45.18, -1.12, -1.07, lin("#6E4F38"), "flrt")
                box(m, "trim", f, v + s * .09 - .02, v + s * .09 + .02, FLOOR + .95, FLOOR + 1.35, -1.06, -1.0, lin("#B79B5A"), "flrtd")
        for v in (-1.3, 1.6):  # piers
            box(m, "clinker", f, v - .33, v + .33, FLOOR, 45.4, .10, .75, CL, "flrb")
    box(m, "stone", f, -4.7, 5.0, 45.4, 45.64, 0, 1.35, COPPERD if m.far else shade(CONC, .85), "ftd")
    if not m.far:
        box(m, "trim", f, -4.7, 5.0, 45.58, 45.66, 1.3, 1.39, COPPERD, "ftd")
    for v in (-1.3, 1.6):
        cx.solid(sbox(.95, v - .33, 1.6, v + .33), FLOOR - .1, 45.4)
    n = 6
    rise, tread = (FLOOR - g) / n, .33
    top = -.55
    for i in range(n):
        u, y = top - tread * i, FLOOR - rise * i
        k = Frame((u, 0, 0), (0, 0, 1))
        rect(m, "stone", k, -4.65, 4.95, y - rise - (.4 if i == n - 1 else 0), y, 0, shade(CONC, .82))
        a = 2.9 if i == 0 else u + tread
        faced(m, "stone", [(u, y, -4.65), (u, y, 4.95), (a, y, 4.95), (a, y, -4.65)], UP3, CONC)
    e = top - tread * n
    ramp = [np.array(t, float) for t in (((e, g, -4.65), (e, g, 4.95), (top, FLOOR, 4.95)), ((e, g, -4.65), (top, FLOOR, 4.95), (top, FLOOR, -4.65)),
                                         ((top, FLOOR, -4.65), (top, FLOOR, 4.95), (2.95, FLOOR, 4.95)), ((top, FLOOR, -4.65), (2.95, FLOOR, 4.95), (2.95, FLOOR, -4.65)))]
    cx.col += [np.array([t]) if np.cross(t[1] - t[0], t[2] - t[0])[1] > 0 else np.array([t[::-1]]) for t in ramp]
    for a, b in ((-5.0, -4.65), (4.95, 5.3)):  # low walls beside the steps
        q = sbox(e - .1, a, -.5, b)
        skirt(m, "clinker", q, G0, FLOOR + .25, CL)
        flat(m, "stone", q.buffer(.04, join_style=2), FLOOR + .31, CONC)
        skirt(m, "stone", q.buffer(.04, join_style=2), FLOOR + .23, FLOOR + .31, CONC)
        cx.solid(q, G0, FLOOR + .3)
    if not m.far:
        for v in (-4.3, -1.3, 1.6, 4.6):
            tube(m, "trim", [(top + .25, FLOOR + .9, v), (top, FLOOR + .9, v), (e + .1, g + .9, v), (e - .15, g + .85, v)], .024, IRON, 6)
            for u, y in ((top, FLOOR), (e + .1, g)):
                tube(m, "trim", [(u, y - .05, v), (u, y + .45, v), (u, y + .9, v)], .02, IRON, 5)
        cx.light(.6, 45.3, .15, .3, FLOOR, .15, "door", .6)


def pavilions(cx):
    """Low blocks at both corners of the front with copper hipped roofs."""
    m = cx.m
    m.group = "pavilions"
    for v0, v1, cs, s in ((5.0, 10.7, (7.0, 7.86, 8.72), 1), (-10.4, -4.7, (-8.45, -7.6, -6.75), -1)):
        ops = [Op(c, .44, 44.75, 46.9, .22, 6) for c in cs]
        fr = Frame((-.6, 0, 0), (0, 0, 1))
        ring = np.array([(v0, G0), (v1, G0), (v1, 50.1), (v0, 50.1)])
        if m.far:
            fill(m, "clinker", fr, [ring], 0, CL)
        else:
            fill(m, "clinker", fr, [ring, *[o.ring()[::-1] for o in ops]], 0, CL)
        for o in ops:
            window(m, fr, o, 5, sill=.13, w=.16, depth=.25)
        face(cx, (-.6, v1), (4.7, v1), G0, 50.1)
        face(cx, (4.7, v0), (-.6, v0), G0, 50.1)
        face(cx, (4.7, v1), (4.7, v0), G0, 50.1)
        q = sbox(-.6, v0, 4.7, v1)
        cx.solid(q, G0, 50.1)
        if not m.far:
            # brick picture over the windows: round arch with a cross in raised bricks
            c = cs[1]
            big = Op(c, 2.7, 46.0, 48.45, 1.35, 12)
            arch(m, fr, big, .28, CLD, .05)
            for a, b, y0, y1 in ((-.11, .11, 47.05, 48.3), (-.55, .55, 47.62, 47.84)):
                box(m, "clinker", fr, c + a, c + b, y0, y1, 0, .06, CLL, "flrtd")
            for i, k in enumerate((-.95, -.62, .62, .95)):
                box(m, "clinker", fr, c + k - .09, c + k + .09, 47.05, 47.5 if i in (0, 3) else 47.9, 0, .04, CLD, "flrt")
            for y in (43.1, 44.2, 47.9, 48.7, 49.4):  # courses that stand out round the corners
                for p0, p1 in (((-.6, v1), (4.7, v1)), ((4.7, v0), (-.6, v0))):
                    f2, L = E(p0, p1)
                    box(m, "clinker", f2, 0, L, y, y + .09, 0, .05, CLD, "ftd")
                for a, b in ((v0, v0 + .55), (v1 - .55, v1)):
                    box(m, "clinker", fr, a - .05 * (a == v0), b + .05 * (b == v1), y, y + .09, 0, .05, CLD, "flrtd")
        # cornice and copper roof
        big = q.buffer(.22, join_style=2)
        skirt(m, "stone", big, 50.1, 50.36, COPPERD)
        if not m.far:
            flat(m, "stone", big.difference(q), 50.1, COPPERD, up=False)
        a, b, c_, d = big.bounds
        apex = [(1.9, 51.25, (v0 + v1) / 2), (2.2, 51.25, (v0 + v1) / 2)]
        P = [(a, 50.36, b), (c_, 50.36, b), (c_, 50.36, d), (a, 50.36, d)]
        for t in ([P[0], P[1], apex[1], apex[0]], [P[2], P[3], apex[0], apex[1]], [P[1], P[2], apex[1]], [P[3], P[0], apex[0]]):
            faced(m, "stone", t, UP3, COPPER)
        if not m.far:
            for p, x in ((P[0], apex[0]), (P[3], apex[0]), (P[1], apex[1]), (P[2], apex[1])):
                p, x = np.array(p), np.array(x)
                tube(m, "trim", [p, (p + x) / 2, x], .035, COPPERD, 4, caps=False)
    if not m.far:  # side door at the path
        f, L = E((-.6, 10.7), (4.7, 10.7))
        g = cx.ground(*W(4, 11))
        box(m, "trim", f, 3.45, 4.5, g - .1, g + 2.2, 0, .03, lin("#33413A"), "flrt")
        box(m, "stone", f, 3.3, 4.65, g + 2.2, g + 2.4, 0, .07, CONC, "flrtd")
        lathe(m, "glass", tuple(f(4.0, g + 2.7, .16)), [(.02, -.09), (.09, -.04), (.09, .05), (.02, .1)], (1.0, .72, .36), 8)
    cx.light(3.4, 44.8, 10.95, 3.4, 42, 11.6, "door", .4)


def nave(cx):
    m = cx.m
    for s, V, low, u1 in ((1, 8.05, 9.2, 28.95), (-1, 7.95, 8.95, 29.8)):
        m.group = "nave"
        ey = 55.3
        us = AXES
        pt = lambda u, v: (u, s * v)  # noqa: E731, B023
        def fc(a, b, v, y0, y1, ops=lambda f: ()):  # noqa: E306
            p, q = (pt(a, v), pt(b, v)) if s > 0 else (pt(b, v), pt(a, v))
            tt = (lambda u: u - a) if s > 0 else (lambda u: b - u)
            o = ops(tt)
            f, L = face(cx, p, q, y0, y1, o)
            return f, L, tt, o
        f, L, tt, ops = fc(4.7, 31.85, V, 46.0, ey, lambda T: [Op(T(u), 1.15, 48.4, 51.95, .16, 6) for u in us])
        for o in ops:
            window(m, f, o, 9, w=.28)
        if not m.far:
            for i, h in enumerate((.42, .3, .18)):  # corbelled courses under the gutter
                box(m, "clinker", f, 0, L, ey - h, ey - h + .12, 0, .06 * (i + 1), shade(CLD, 1 + .1 * i), "ftd")
            for a, b in zip(us, us[1:]):
                chevron(m, f, tt((a + b) / 2), 48.6, .36, .34)
            for u in (5.05, u1 - .3):
                x = tt(u)
                tube(m, "trim", [f(x, ey - .1, .3), f(x, ey - .6, .1), f(x, 50, .1), f(x, 46.4, .1)], .055, COPPERD, 6)
        box(m, "trim", f, -.0, L, ey - .04, ey + .10, 0, .34, COPPERD, "ftd")
        # low strip along the foot of the nave
        m.group = "strip"
        f, L, tt, ops = fc(4.7, u1, low, G0, 46.2, lambda T: [Op(T(u), .8, 44.0, 45.3, .4, 6) for u in us])
        for o in ops:
            window(m, f, o, 3, sill=.12, w=.2, depth=.2)
        a, b = f(0, 46.2, .12), f(L, 46.2, .12)
        c, d = f(L, 46.55, V - low), f(0, 46.55, V - low)
        faced(m, "stone", [a, b, c, d], UP3, COPPER)
        box(m, "stone", f, 0, L, 46.08, 46.2, 0, .12, COPPERD, "fd")
        e0, e1 = sorted((s * V, s * low))
        face(cx, (u1, e1), (u1, e0), G0, 46.4)
        cx.solid(sbox(4.7, min(0, s * low), u1, max(0, s * low)), G0, 46.4)
        cx.solid(sbox(4.7, min(0, s * V), 31.85, max(0, s * V)), G0, ey)
        # east end of the wide nave beside the choir
        m.group = "nave"
        w = 5.4
        p = Frame((31.85, 0, 0), (0, 0, -1))
        fill(m, "clinker", p, [np.array([(-s * V, G0), (-s * w, G0), (-s * w, 57.3), (-s * V, ey)][::s])], 0, CL)
        # roof: flat lower part, steep upper part
        m.group = "roofs"
        for u0, u2, ring in ((1.9, 31.95, ((8.4 if s > 0 else 8.3, ey + .02), (5.5, 57.25), (0, 63.42))),):
            for (v0, y0), (v1, y1) in zip(ring, ring[1:]):
                a = 4.75 if y0 < 57 else u0
                faced(m, "slate", [(a, y0, s * v0), (u2, y0, s * v0), (u2, y1, s * v1), (a, y1, s * v1)], (0, 1, s * .3), SLATE)
        if not m.far:
            tube(m, "trim", [(4.75, 57.28, s * 5.5), (18, 57.28, s * 5.5), (31.95, 57.28, s * 5.5)], .04, SLATED, 4, caps=False)


APSE = [(39.95, 5.65), (40.7, 3.85), (41.2, 2.25), (41.5, -.1), (41.2, -2.45), (40.7, -4.1), (39.95, -5.9)]


def choir(cx):
    m = cx.m
    m.group = "choir"
    ey = 57.2
    PIL = ((31.9, 32.7), (34.3, 35.1), (36.7, 37.5), (39.2, 39.95))
    for s, v0, v1 in ((1, 5.2, 5.65), (-1, 5.42, 5.9)):
        p, q = ((31.85, v0), (39.95, v0)) if s > 0 else ((39.95, -v0), (31.85, -v0))
        T = (lambda u: u - 31.85) if s > 0 else (lambda u: 39.95 - u)
        ops = [Op(T(u), .75, 50.0, 53.9, .16, 6) for u in (33.5, 35.9, 38.35)]
        f, L = face(cx, p, q, G0, ey, ops)
        for o in ops:
            window(m, f, o, 10, light=(.34, .22, .10), w=.25)
        for a, b in PIL:
            a, b = sorted((T(a), T(b)))
            box(m, "clinker", f, a, b, G0, ey, 0, v1 - v0, CL, "flr")
        box(m, "clinker", f, 0, L, ey - .5, ey, 0, v1 - v0, CLD, "fd")
    for a, b in zip(APSE, APSE[1:]):
        f, L = face(cx, a, b, G0, ey)
        box(m, "clinker", f, 0, L, ey - .5, ey, 0, .06, CLD, "fd")
    poly = Polygon([(31.85, 5.65), *APSE, (31.85, -5.9)])
    cx.solid(poly, G0, ey)
    rim = poly.buffer(.25, join_style=2)
    skirt(m, "stone", rim, ey - .02, ey + .12, COPPERD)
    if not m.far:
        flat(m, "stone", rim.difference(poly), ey - .02, COPPERD, up=False)
    m.group = "roofs"
    top, y = (35.0, 63.42, 0), ey + .1
    A = [(39.95 + .25, 5.9), (40.95, 3.95), (41.45, 2.3), (41.76, -.1), (41.45, -2.5), (40.95, -4.2), (40.2, -6.15)]
    faced(m, "slate", [(31.9, y, 5.9), (A[0][0], y, A[0][1]), top, (31.9, 63.42, 0)], (0, 1, .3), SLATE)
    faced(m, "slate", [(31.9, y, -6.15), (A[-1][0], y, A[-1][1]), top, (31.9, 63.42, 0)], (0, 1, -.3), SLATE)
    for s, v in ((1, 5.9), (-1, 6.15)):  # step between the two roofs
        faced(m, "slate", [(31.9, 63.42, 0), (31.9, y, s * v), (31.9, 56.7, s * v), (31.9, 57.2, s * 5.5)], (-1, 0, 0), SLATED)
    for a, b in zip(A, A[1:]):
        faced(m, "slate", [(a[0], y, a[1]), (b[0], y, b[1]), top], (.3, 1, 0), shade(SLATE, .97))
    if not m.far:
        tube(m, "trim", [(1.7, 63.44, 0), (18, 63.44, 0), (35, 63.44, 0)], .07, SLATED, 5)
        for a in (A[0], A[-1]):
            tube(m, "trim", [(a[0], y, a[1]), ((a[0] + 35) / 2, (y + 63.42) / 2, a[1] / 2), top], .045, SLATED, 4, caps=False)


def turret(cx):
    """Slated octagon with louvred bell openings on the ridge, thin spire, cross and cock (photo)."""
    m = cx.m
    m.group = "turret"
    c = (32.15, -.1)
    for r, y0, y1 in ((1.84, 59.8, 64.9), (1.72, 64.9, 69.5)):
        R = octagon(c, r)
        for i in range(8):
            a, b = R[i], R[(i + 1) % 8]
            f, L = E(a, b)
            if np.dot(f.n[[0, 2]], (np.array(a) + b) / 2 - c) < 0:
                f, L = E(b, a)
            o = Op(L / 2, .78, 65.35, 68.55, .39, 8)
            if r < 1.8 and not m.far:
                fill(m, "slate", f, [np.array([(0, y0), (L, y0), (L, y1), (0, y1)]), o.ring()[::-1]], 0, SLATE)
                reveal(m, "slate", f, o.ring(), .22, SLATED)
                fill(m, "trim", f, [o.ring()], -.2, shade(IRON, .35))
                for y in np.arange(65.4, 68.4, .24):
                    h = min(.36, np.sqrt(max(.39 ** 2 - max(y + .1 - 68.16, 0) ** 2, .01)))
                    quad(m, "trim", f, (L / 2 - h, y, -.02), (L / 2 + h, y, -.02), (L / 2 + h, y + .17, -.18), (L / 2 - h, y + .17, -.18), shade(SLATED, .8))
            else:
                rect(m, "slate", f, 0, L, y0, y1, 0, SLATE)
                if r < 1.8:
                    rect(m, "trim", f, L / 2 - .36, L / 2 + .36, 65.35, 68.5, .03, IRON)
    spire(m, c, 1.92, 64.8, 65.05, col=SLATED, rtop=1.72 * 1.08, hips=False)
    spire(m, c, 2.02, 69.45, 70.25, col=SLATE, rtop=.5, hips=False)
    skirt(m, "trim", Polygon(octagon(c, 2.02)), 69.28, 69.46, SLATED)
    spire(m, c, .44, 70.1, 74.6, col=SLATE, rtop=.07, hips=False)
    finial(m, c[0], 74.5, c[1], 2.1, cock=True, r=.12, col=lin("#8C8F88"))


def sacristy(cx):
    """Low annexe right of the choir with a copper hipped roof."""
    m = cx.m
    m.group = "sacristy"
    a, b, c, d, y = 28.95, 5.6, 40.05, 14.05, 47.3
    ops = [Op(t, 1.0, 44.0, 45.7, 0) for t in (1.6, 3.4, 7.2, 9.4)]
    f, L = face(cx, (a, d), (c, d), G0, y, ops)
    for o in ops:
        window(m, f, o, 3, sill=.14)
    face(cx, (c, d), (c, b), G0, y)
    face(cx, (a, 9.0), (a, d), G0, y)
    cx.solid(sbox(a, 8.0, c, d), G0, y)
    cx.solid(sbox(31.8, b, c, 8.1), G0, y)
    if not m.far:
        g = cx.ground(*W(34, 15))
        box(m, "trim", f, 4.9, 5.95, g - .1, g + 2.1, 0, .03, WOOD, "flrt")
        box(m, "stone", f, 4.8, 6.05, g + 2.1, g + 2.28, 0, .06, CONC, "flrtd")
    e = sbox(a - .2, 8.05, c + .2, d + .25)
    skirt(m, "stone", e, y, y + .18, COPPERD)
    y += .18
    P = [(a - .2, y, 5.7), (c + .2, y, 5.7), (c + .2, y, d + .25), (a - .2, y, d + .25)]
    r = [(33.4, 48.85, 9.6), (35.6, 48.85, 9.6)]
    for t in ([P[3], P[2], r[1], r[0]], [P[2], P[1], r[1]], [P[0], P[3], r[0]], [P[1], P[0], r[0], r[1]]):
        faced(m, "stone", t, UP3, COPPER)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    for part in (front, portal, pavilions, nave, choir, turret, sacristy):
        part(cx)
    turn(cx)
    cx.replaced += [CHURCH]
    if not far:
        cx.notes = {"hooks": hooks(ground), "placements": []}
    return cx


# ================================================================== forecourt, in world metres
POLES = ((-13.25, -1.5), (-12.4, 1.5), (-11.75, 4.4))
LINE = ((-19.4, -11.9), (-19.1, -9.0), (-18.1, -3.3), (-17.0, .9), (-15.2, 7.6), (-13.0, 13.4))
TROUGHS = ((-13.8, -9.2, 2.0, 4.3), (-8.1, 11.6, 2.1, 5.2), (-5.5, -14.4, 2.0, 4.3))
HEDGES = ((-.6, 11.3, 2.4, 14.2), (4.9, 11.3, 6.6, 14.2), (-2.6, -13.0, .6, -11.0))


def forecourt(ground):
    cx = Ctx(False, ground, {})
    m = cx.m
    w = lambda p: Polygon([W(*q) for q in p])  # noqa: E731
    m.group = "forecourt_paving"
    pave(cx, w([(u + .5, v) for u, v in LINE] + [(-8.5, 15.6), (-.7, 15.6), (-.7, -10.5), (-2.8, -11.9)]).difference(w([(-2.5, -5), (-2.5, 5.3), (0, 5.3), (0, -5)])), (.8, .5), lin("#9A948A"), .03, vary=.05, joint=.0)
    pave(cx, w([(-.7, 16.3), (40, 16.3), (40, 18.2), (-.7, 18.2)]), (.8, .5), lin("#958F85"), .03, vary=.05, joint=.0)
    m.group = "forecourt_flagpoles"
    for u, v in POLES:
        x, z = W(u, v)
        y = ground(x, z)
        lathe(m, "trim", (x, y, z), [(.16, -.1), (.16, .06), (.065, .08), (.055, 4), (.035, 8.0), (.07, 8.03), (.07, 8.12), (.01, 8.18)], lin("#DADCDC"), 8)
        cx.solid(Point(x, z).buffer(.1, quad_segs=2), y - .2, y + 3)
    m.group = "forecourt_posts"
    ln = LineString(LINE)
    n = round(ln.length / 2.1)
    pts = [ln.interpolate(ln.length * i / n) for i in range(n + 1)]
    gap = {i for i, p in enumerate(pts) if 3.5 < p.y < 7.5}  # way in from the pavement
    prev = None
    for i, p in enumerate(pts):
        if i in gap:
            prev = None
            continue
        x, z = W(p.x, p.y)
        y = ground(x, z)
        lathe(m, "trim", (x, y, z), [(.055, -.1), (.055, .82), (.075, .84), (.07, .92), (.01, .97)], WOOD, 7)
        cx.solid(Point(x, z).buffer(.09, quad_segs=2), y - .2, y + .95)
        q = np.array([x, y + .78, z])
        if prev is not None:
            k = np.linspace(0, 1, 7)
            tube(m, "trim", [prev + (q - prev) * a - UP3 * .22 * 4 * a * (1 - a) for a in k], .014, IRON, 4, caps=False)
        prev = q
    m.group = "forecourt_planters"
    rng = np.random.default_rng(1929)
    for u, v, a, b in TROUGHS:
        q = w([(u - a / 2, v - b / 2), (u + a / 2, v - b / 2), (u + a / 2, v + b / 2), (u - a / 2, v + b / 2)])
        y = max(ground(*p) for p in q.exterior.coords)
        inner = q.buffer(-.14, join_style=2)
        skirt(m, "stone", q, y - .3, y + .55, CONC)
        flat(m, "stone", q.difference(inner), y + .55, shade(CONC, 1.1))
        flat(m, "trim", inner, y + .5, lin("#3B3026"))
        cx.solid(q, y - .3, y + .55)
        for i in range(4):
            x, z = W(u + rng.uniform(-.25, .25), v + b * (i - 1.5) / 4.6)
            h = rng.uniform(.8, 1.3) if i % 2 == 0 else .6
            pr = [(.10, 0), (.34, .12), (.30, h * .4), (.17, h * .75), (.02, h)] if i % 2 == 0 else [(.1, 0), (.36, .15), (.42, .32), (.3, .52), (.03, .62)]
            lathe(m, "trim", (x, y + .48, z), pr, shade(GREEN, rng.uniform(.85, 1.15)), 9)
    m.group = "forecourt_hedges"
    for u0, v0, u1, v1 in HEDGES:
        q = w([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
        y = min(ground(*p) for p in q.exterior.coords)
        s = q.buffer(-.16, join_style=1, quad_segs=3)
        skirt(m, "trim", q.buffer(-.02, join_style=1).simplify(.01), y - .1, y + 1.1, GREEN)
        flat(m, "trim", q.buffer(-.02, join_style=1).simplify(.01).difference(s), y + 1.1, shade(GREEN, 1.1))
        skirt(m, "trim", s, y + 1.1, y + 1.28, shade(GREEN, 1.1))
        flat(m, "trim", s, y + 1.28, shade(GREEN, 1.25))
        cx.solid(q, y - .1, y + 1.25)
    m.group = "forecourt_board"  # three glazed cases in front of the right pavilion
    a, b = W(-1.3, 6.8), W(-1.3, 10.2)
    f, L = Frame.edge(a, b, ground(*a))
    for i in range(3):
        t0, t1 = L * i / 3 + .04, L * (i + 1) / 3 - .04
        box(m, "trim", f, t0, t1, .75, 1.95, -.06, .06, lin("#C9CCCB"), "flrtbd")
        rect(m, "trim", f, t0 + .06, t1 - .06, .81, 1.89, .065, lin("#E9E6DC"))
        for r in range(2):
            for c in range(3):
                x, yy = t0 + .13 + c * (t1 - t0 - .2) / 3, .87 + r * .52
                rect(m, "trim", f, x, x + .24, yy, yy + .4, .07, lin(("#C8D3DA", "#E3C98B", "#F4F2EC", "#B7C9A6", "#D9A79A", "#F4F2EC")[(i + r * 3 + c) % 6]))
    for t in np.linspace(.08, L - .08, 4):
        box(m, "trim", f, t - .035, t + .035, -.2, 2.0, -.05, .05, lin("#A9ADAD"), "flrtb")
    cx.solid(LineString([a, b]).buffer(.1, cap_style=2), ground(*a) - .2, ground(*a) + 2)
    m.group = "forecourt_rail"  # low railing along the path on the right
    P = [np.array([x, ground(x, z), z]) for x, z in (W(u, 16.2) for u in np.arange(8, 28.1, 2.0))]
    for h in (.45, .85):
        tube(m, "trim", [p + UP3 * h for p in P], .02, IRON, 5)
    for p in P:
        tube(m, "trim", [p - UP3 * .1, p + UP3 * .4, p + UP3 * .87], .024, IRON, 5)
    q = LineString([W(8, 16.2), W(28, 16.2)]).buffer(.06, cap_style=2)
    cx.solid(q, min(p[1] for p in P) - .2, max(p[1] for p in P) + .87)
    return cx


def hooks(g):
    p = lambda u, v, y=None: [round(W(u, v)[0], 2), round(g(*W(u, v)) if y is None else y, 2), round(W(u, v)[1], 2)]  # noqa: E731
    face_ = round(float(np.degrees(np.arctan2(-C, S)) % 360), 1)  # compass direction of the front
    return {
        "about": "World metres. facing = compass direction (0 north, 90 east) that the door looks to. No interior.",
        "mainEntrance": {"position": p(2.8, .15, FLOOR), "standAt": p(0, .15, FLOOR), "facing": face_, "door": {"width": 2.1, "height": 2.15, "leaves": 2}, "status": "real (photo, map)"},
        "sideDoor": {"position": p(3.4, 10.75), "standAt": p(3.4, 11.9), "facing": round((face_ - 90) % 360, 1), "status": "real (photo)"},
        "bell": {"position": p(32.15, -.1, 67.0), "sound": ["church_bell", "church_bell_peal"], "status": "turret with louvres real (photo), sound rule as for caecilia"},
    }


EXTRA = {"forecourt_near.glb": forecourt}
CITY, PHOTO = "observed from the city model", "photo (Wikimedia Commons)"
NOTES = {
    "facades": {
        "front": {"status": CITY, "also": PHOTO, "guessed": "exact pattern of the rose (net of bars, simplified)", "note": "two louvred slits in the gable, not three"},
        "corner pavilions": {"status": CITY, "also": PHOTO, "guessed": "brick picture over the windows simplified", "note": "both 50.4 m high at the eaves; the right one only looks higher from the corner"},
        "entrance": {"status": PHOTO, "also": "place and canopy height from the city model", "guessed": "floor 43.0, six steps, look of the doors"},
        "nave, right side": {"status": CITY, "also": PHOTO, "guessed": "small round-headed windows of the low strip"},
        "nave, left side": {"status": "guess", "note": "outline and heights real; windows copied from the right side (trees in every picture), three of them seen in a photo"},
        "choir and apse": {"status": CITY, "guessed": "windows on the left side"},
        "ridge turret": {"status": PHOTO, "also": "heights from city model and surface heights (roof 69.6, tip 74.6)"},
        "sacristy": {"status": CITY, "guessed": "windows and door (behind trees)"}},
    "forecourt": {"flagpoles": "aerial photo (three shadows) and photo; height 8 m estimated", "planters": "aerial photo, plants simplified", "posts with chains": "line from the aerial photo, spacing 2.1 m and the way in guessed",
                  "notice board": "photo, place from the aerial photo", "hedges": "aerial photo and photo", "railing on the right": "from the to-do list's words, place assumed", "paving": "extent from the aerial photo, slab size guessed"},
    "roofs": "Slate; pavilions, low strip and sacristy copper (aerial photo).",
}
CREDITS = """St. Antonius, Hassels, with its forecourt, model
Own work, generated by tools/bake/landmarks/antonius.py (no third-party geometry).
Plan and heights: Geobasis NRW, 3D building model LoD2, terrain, surface heights and aerial photo, dl-de/zero-2-0
Corner points, windows: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at and measured only
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
Looked at only, nothing copied into the files: photos in the Wikimedia Commons category "St. Antonius (Düsseldorf-Hassels)"
PiotrMig 2024 (CC BY 4.0), Marek Gehrmann 2008 (CC BY-SA 3.0)
"""
_ = Mesh, P2
