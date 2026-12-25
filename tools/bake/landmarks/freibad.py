"""The open-air pool beside the grammar school: basin, diving boards, wide slide, splash ground, changing building with
kiosk hatch, technical building, perimeter fence.
Outlines from the state building model, the map and the aerial photo of spring 2025 (heights of small things from their
shadows: 1.88 m of shadow per metre, towards x +1.7, z -0.8); wall layout of the changing building from the City of
Duesseldorf's textured city model. No openly licensed photo of the site was found, so what the aerial photo cannot show
is a guess and listed as such in NOTES. near.glb holds the winter state (groups winter_*), summer.glb the summer one."""
import json
from pathlib import Path

import annette
import numpy as np
from annette import CONC, FELT, IRON, STEEL, ZINC, Ctx, P2, door, flat_roof, flight, low_wall, strip
from geom import Frame, Mesh, box, fill, flat, lathe, lin, quad, railing, rect, shade, skirt, tube, wall
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon, box as sbox
from shapely.ops import unary_union

ANCHOR = np.array([700.0, 0.0, -690.0])
HALL, PUMP = "DENW20AL0001gbLY", "w1230078459"
IDS = [HALL, PUMP]
DECK = 41.50  # paving round the basin (terrain model: 41.47 to 41.60)
RIM = 41.87  # raised steel rim: 0.35 m by its shadow
SUMMER, WINTER = 41.80, 41.55  # water levels; the winter one follows the shadow of the rim on the water
WHITE, LIGHT, RENDER = lin("#E9E9E4"), lin("#CFD0CB"), lin("#D9D5CB")
FOIL, FOIL2, MARK = lin("#B7D9E2"), lin("#9CC6D3"), lin("#1F4E7A")
STAINLESS, GRATE = lin("#C4CACD"), lin("#8E9699")
PAVER, TIMBER = lin("#A69F93"), lin("#7C5A43")
RED, YELLOW, BLUE = lin("#C5382E"), lin("#E8B62E"), lin("#2F6FA8")
RNG = np.random.default_rng(1961)
A2 = lambda *p: np.array(p, float)  # noqa: E731

# outer edge of the rim, clockwise from the north-west corner, read off the aerial photo (about +-0.15 m)
RO = [(655.0, -715.3), (663.15, -717.0), (666.47, -713.3), (681.95, -715.95), (682.5, -712.35), (683.75, -712.8), (690.6, -705.3), (718.06, -722.8),
      (732.06, -701.06), (724.7, -696.5), (717.8, -704.4), (683.4, -682.1), (674.4, -696.9), (665.4, -695.2), (663.85, -702.6), (657.65, -701.06), (656.2, -709.0), (654.0, -711.06)]
E0, E1 = A2(718.06, -722.8), A2(732.06, -701.06)  # starting end
U = A2(34.4, -22.3) / np.hypot(34.4, 22.3)  # along the lanes, towards the starting blocks
V = A2(-U[1], U[0])  # across, to the south
OUT = Polygon(RO)
INN = OUT.buffer(-.45, join_style=2).difference(LineString([E0 + (E0 - E1) * .05, E1 + (E1 - E0) * .05]).buffer(.8, cap_style=2))
INN = max(INN.geoms, key=lambda p: p.area) if hasattr(INN, "geoms") else INN
C1, C2 = A2(690.6, -705.3), A2(674.4, -696.9)  # edge between shallow and deep water
BAY = A2(717.8, -704.4)  # corner where the diving bay starts
N1 = A2(-(C1 - C2)[1], (C1 - C2)[0])
N1 = N1 / np.hypot(*N1) * np.sign(np.dot(N1, A2(-1, -1)))  # to the shallow side


def half(p, n, far=200):
    """Half plane on the side of n beyond p."""
    n = np.asarray(n, float) / np.hypot(*n)
    t = A2(-n[1], n[0])
    return Polygon([p + t * far, p - t * far, p - t * far + n * far, p + t * far + n * far])


def depth(x, z):
    """Depth below the summer level. The steps between the zones show in the aerial photo as shades of green; the figures are guesses."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    s = (x - C2[0]) * N1[0] + (z - C2[1]) * N1[1]  # metres into the shallow part
    a = np.where(s > 0, 1.35 - .45 * np.clip(s / 22, 0, 1), 1.35 + .45 * np.clip(-s / 2, 0, 1))
    u, v = (x - BAY[0]) * U[0] + (z - BAY[1]) * U[1], (x - BAY[0]) * V[0] + (z - BAY[1]) * V[1]
    return np.where((u > -1e-6) & (v > 0), 1.8 + 2.0 * np.clip(v / 2.5, 0, 1), a)


FLOOR = lambda x, z: SUMMER - depth(x, z)  # noqa: E731


def zones():
    """Basin floor cut where its slope changes."""
    shallow = INN.intersection(half(C2, N1))
    deep = INN.difference(half(C2, N1))
    bay = deep.intersection(half(BAY, V)).intersection(half(BAY, U))
    deep = deep.difference(bay)
    return [shallow.difference(half(C2 + N1 * 22, N1)), shallow.intersection(half(C2 + N1 * 22, N1)),
            deep.difference(half(C2 - N1 * 2, -N1)), deep.intersection(half(C2 - N1 * 2, -N1)),
            bay.difference(half(BAY + V * 2.5, V)), bay.intersection(half(BAY + V * 2.5, V))]


polys = lambda g: [p for p in (g.geoms if hasattr(g, "geoms") else [g]) if p.geom_type == "Polygon" and p.area > 1e-3]  # noqa: E731


def basin(cx):
    m = cx.m
    m.group, m.base = "basin", 38
    tri = Mesh()
    line = INN.exterior
    for z in zones():
        for p in polys(z):
            flat(m, "trim", p, FLOOR, FOIL)
            flat(tri, "x", p, FLOOR, (1, 1, 1))
            r = np.array(Polygon(p.exterior).exterior.coords)
            for a, b in zip(r, r[1:]):  # walls below the rim
                mid = (a + b) / 2
                if line.distance(Point(*mid)) > .01:
                    continue
                q = [(a[0], RIM, a[1]), (a[0], float(FLOOR(*a)), a[1]), (b[0], float(FLOOR(*b)), b[1]), (b[0], RIM, b[1])]
                P = [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]
                w = np.cross(A2(*P[0][1]) - A2(*P[0][0]), A2(*P[0][2]) - A2(*P[0][0]))
                if np.dot(w[[0, 2]], inward(mid, a, b)) < 0:
                    P = [t[::-1] for t in P]
                m.add("trim", P, FOIL2)
                cx.col += [np.array(P, float)]
    cx.col += [k[0] for v in tri.b.values() for k in v]
    # rim: coping, overflow grate, outer face
    cop = OUT.difference(OUT.buffer(-.2, join_style=2))
    flat(m, "trim", cop, RIM, STAINLESS)
    flat(m, "trim", OUT.buffer(-.2, join_style=2).difference(INN), RIM - (.012 if not m.far else 0), GRATE if not m.far else STAINLESS)
    skirt(m, "trim", OUT, DECK - .25, RIM, shade(STAINLESS, .82))
    if not m.far:
        r = np.array(OUT.buffer(-.325, join_style=2).exterior.coords)
        T = []
        for a, b in zip(r, r[1:]):
            f, L = Frame.edge(a, b, 0)
            for t in np.arange(.15, L - .1, .16):
                q = [f(t + u_, RIM - .002, n_) for u_, n_ in ((-.02, .11), (.02, .11), (.02, -.11), (-.02, -.11))]
                T += up([q[0], q[1], q[2]], [q[0], q[2], q[3]])
        m.add("trim", np.array(T), shade(GRATE, .45))
    ring = OUT.difference(INN)
    t = Mesh()
    flat(t, "x", ring, RIM, (1, 1, 1))
    skirt(t, "x", OUT, DECK - .3, RIM, (1, 1, 1))
    cx.col += [k[0] for v in t.b.values() for k in v]
    cx.pads.append((INN.buffer(.05), lambda x, z: FLOOR(x, z) - .08))
    if m.far:
        return
    # lane marks on the floor
    swim = zones()[3]
    lanes = INN.intersection(half(C2 - N1 * 2.2, -N1))
    for i in range(6):
        c = E0 + (E1 - E0) / np.hypot(*(E1 - E0)) * (1.25 + 2.5 * i)
        band_ = LineString([c - U * 2.6, c - U * 47.5]).buffer(.125, cap_style=2)
        for p in polys(band_.intersection(swim).intersection(lanes)):
            flat(m, "trim", p, lambda x, z: FLOOR(x, z) + .012, MARK)
        for p in polys(LineString([c - U * 2.6 - V * .5, c - U * 2.6 + V * .5]).buffer(.125, cap_style=2).intersection(swim)):
            flat(m, "trim", p, lambda x, z: FLOOR(x, z) + .014, MARK)
        y = SUMMER - .9  # target cross on the end wall
        f, _ = Frame.edge(c - U * .81 + V * .4, c - U * .81 - V * .4, 0)
        rect(m, "trim", f, .1, .7, y - .1, y + .1, .012, MARK)
        rect(m, "trim", f, .3, .5, y - .4, y + .4, .014, MARK)
    # wide entry steps on the north side and along the west end (both visible under water)
    f, L = Frame.edge((680.9, -715.3), (674.4, -714.2), 0)
    entry(cx, f, 0, L, 5)
    f, L = Frame.edge((655.45, -714.75), (654.6, -711.35), 0)
    entry(cx, f, 0, L, 4)
    for p, n in ((A2(677.6, -715.2), A2(.17, .985)), (A2(655.0, -713.2), A2(.97, .23))):  # handrails
        q = p + n * 1.5
        P = [(p[0], RIM, p[1]), (p[0], RIM + .85, p[1]), (q[0], RIM + .25, q[1]), (q[0], float(FLOOR(*q)) + .02, q[1])]
        for a, b in zip(P, P[1:]):
            tube(m, "trim", [a, (A2(*a) + A2(*b)) / 2, b], .021, STAINLESS, 8)
    # ladders (places guessed: usual ones at the ends of the deep part)
    for c, n in (((694.5, -707.79), (.54, .84)), ((713.5, -719.89), (.54, .84)), ((690.0, -686.38), (-.544, -.839)), ((712.5, -700.97), (-.544, -.839)), ((721.4, -700.28), (.753, -.658)), ((730.35, -703.72), (-.841, .541))):
        ladder(m, A2(*c), A2(*n))
    # starting blocks on the wall end: six shadows, 2.5 m apart
    for i in range(6):
        c = E0 + (E1 - E0) / np.hypot(*(E1 - E0)) * (1.25 + 2.5 * i)
        f = Frame((c[0], 0, c[1]), (V[0], 0, V[1]))  # n points to the outside of the basin or inside, the block is symmetric across
        s = np.sign(np.dot(f.n[[0, 2]], -U))
        q = lambda t, y, n: f(t, y, n * s)  # noqa: E731, B023
        box(m, "trim", f, -.13, .13, RIM, RIM + .36, min(s * -.1, s * -.5), max(s * -.1, s * -.5), STAINLESS, "flrb")
        top = [q(-.26, RIM + .47, -.62), q(.26, RIM + .47, -.62), q(.26, RIM + .36, .08), q(-.26, RIM + .36, .08)]
        T = up([top[0], top[1], top[2]], [top[0], top[2], top[3]])
        m.add("trim", T, BLUE)
        m.add("trim", [t[::-1] - A2(0, .06, 0) for t in np.array(T)], shade(WHITE, .7))
        for a, b in zip(top, top[1:] + top[:1]):
            m.add("trim", [[a, b, b - A2(0, .06, 0)], [a, b - A2(0, .06, 0), a - A2(0, .06, 0)]], WHITE)
            m.add("trim", [[b, a, b - A2(0, .06, 0)], [b - A2(0, .06, 0), a, a - A2(0, .06, 0)]], WHITE)
        cx.solid(Polygon([P2(f, a, b) for a, b in ((-.26, -.5), (.26, -.5), (.26, .5), (-.26, .5))]), RIM, RIM + .42)


def inward(mid, a, b):
    n = A2(-(b - a)[1], (b - a)[0]) / np.hypot(*(b - a))
    return n if INN.contains(Point(*(mid + n * .02))) else -n


def up(*T):
    """Triangles turned to face the sky."""
    return [np.array(t, float) if np.cross(A2(*t[1]) - A2(*t[0]), A2(*t[2]) - A2(*t[0]))[1] > 0 else np.array(t, float)[::-1] for t in T]


def entry(cx, f, t0, t1, n):
    """Steps down into the water along the basin wall, frame outside = towards the wall."""
    m = cx.m
    mid = P2(f, (t0 + t1) / 2, -.3)
    s = -1 if INN.contains(Point(*mid)) else 1
    for k in range(n):
        y = SUMMER - .12 - .2 * k
        a, b = s * .32 * k, s * .32 * (k + 1)
        lo = SUMMER - 1.35
        box(m, "trim", f, t0 + .1, t1 - .1, lo, y, min(a, b), max(a, b), shade(WHITE, .96), "flrbt")
        g = s * .32 * (k + 1)
        box(m, "trim", f, t0 + .1, t1 - .1, y - .045, y + .004, min(g, g - s * .05), max(g, g - s * .05), BLUE, "ft" if s > 0 else "bt")
    q = [f(t, y, s * v) for t, y, v in ((t0 + .1, SUMMER - .02, 0), (t1 - .1, SUMMER - .02, 0), (t1 - .1, SUMMER - .1 - .2 * n, .32 * n), (t0 + .1, SUMMER - .1 - .2 * n, .32 * n))]
    cx.col += [np.array(up([q[0], q[1], q[2]], [q[0], q[2], q[3]]))]


def ladder(m, c, n):
    """Steel ladder: c on the inner edge of the rim, n into the water."""
    n = n / np.hypot(*n)
    t = A2(-n[1], n[0])
    P = lambda a, b, y: (c[0] + t[0] * a + n[0] * b, y, c[1] + t[1] * a + n[1] * b)  # noqa: E731
    for a in (-.26, .26):
        tube(m, "trim", [P(a, -.55, RIM), P(a, -.52, RIM + .55), P(a, -.36, RIM + .78), P(a, -.1, RIM + .78), P(a, .07, RIM + .5), P(a, .08, RIM - .1), P(a, .08, SUMMER - 1.25)], .021, STAINLESS, 7)
    for k in range(4):
        y = SUMMER - .15 - .3 * k
        f = Frame(P(-.26, .08, y), (t[0], 0, t[1]))
        box(m, "trim", f, 0, .52, -.015, .015, -.04, .04, STAINLESS, "flrbtd")


# ================================================================== paving
BLOCK = Polygon([(686.7, -676.6), (708.4, -690.4), (716.3, -678.0), (694.6, -664.1)])
PLAZA = Polygon([(691.5, -659.8), (719.8, -678.0), (722.9, -676.6), (731.2, -664.0), (731.6, -660.3), (728.9, -655.3), (707.3, -640.8), (695.2, -660.0)]).buffer(0)
RING = Polygon([(652.0, -708.5), (649.5, -713.0), (651.6, -718.3), (665.0, -720.6), (666.9, -718.2), (679.8, -720.7), (682.4, -721.0), (691.6, -711.9), (720.0, -730.6), (724.7, -730.3), (732.4, -717.5), (742.6, -701.3),
                (728.0, -692.2), (725.0, -690.3), (718.4, -697.6), (717.2, -699.0), (710.2, -694.6), (711.4, -692.4), (716.8, -682.8), (719.8, -678.0), (691.5, -659.8), (681.8, -674.0), (679.4, -678.6), (677.0, -681.6), (674.6, -687.2), (672.6, -692.0), (670.5, -692.2), (668.2, -690.6), (667.0, -689.6), (662.7, -688.9), (659.2, -690.5), (658.6, -697.4), (655.6, -697.4), (652.4, -698.6)]).buffer(0)


def deck(cx):
    """Concrete pavers; they also cover the terrain that is lowered for the basin."""
    m = cx.m
    m.group, m.base = "deck", DECK
    area = unary_union([RING, PLAZA]).buffer(.01).difference(unary_union([OUT.buffer(-.02), BLOCK]))
    if m.far:
        x0, z0, x1, z1 = area.bounds
        for x in np.arange(x0, x1, 9):
            for z in np.arange(z0, z1, 9):
                for p in polys(area.intersection(sbox(x, z, x + 9, z + 9))):
                    flat(m, "stone", p, lambda a, b: np.array([cx.ground(i, j) for i, j in zip(a, b)]) + .02, PAVER)
        return
    ang = float(np.degrees(np.arctan2(U[1], U[0])))
    annette.pave(cx, area, (1.2, .8), PAVER, .06, joint=.010, vary=.07, collide=True, angle=-ang)
    t = Mesh()  # closed layer below the joints, on the 2 m grid of the terrain; also closes the walking surface
    x0, z0, x1, z1 = area.bounds
    for x in np.arange(x0 // 2 * 2, x1, 2):
        for z in np.arange(z0 // 2 * 2, z1, 2):
            for p in polys(area.intersection(sbox(x, z, x + 2, z + 2))):
                flat(t, "x", p, lambda a, b: np.array([cx.ground(i, j) for i, j in zip(np.atleast_1d(a), np.atleast_1d(b))]).reshape(np.shape(a)) + .025, shade(PAVER, .45))
    cx.col += [k[0] for v in t.b.values() for k in v]
    for v in t.b.values():
        for k in v:
            m.add("stone", k[0], shade(PAVER, .45))
    # drain channel along the lanes, as the line in the paving at the starting end
    f, L = Frame.edge(E0 + U * 3.4, E1 + U * 3.4 - (E1 - E0) * .15, 0)
    for t in np.arange(0, L - 1, 1.0):
        y = cx.ground(*P2(f, t + .5, 0)) + .066
        box(m, "trim", f, t, t + .98, y - .01, y, -.075, .075, shade(GRATE, .55), "t")


# ================================================================== boards, slide
def springboard(cx, tip, rear, h, w, name):
    """Board on a steel stand; h = height above the summer water. Returns its hook."""
    m = cx.m
    m.group, m.base = "tower", DECK
    f, L = Frame.edge(rear, tip, 0)
    g, y = cx.ground(*rear), SUMMER + h
    over = 1.75  # board without stand and rails beyond the rim
    e = L - over
    if m.far:
        box(m, "trim", f, 0, L, y - .1, y, -.5 * w, .5 * w, WHITE)
        for t in (.3, e - .3):
            box(m, "trim", f, t - .06, t + .06, g, y, -.4 * w, .4 * w, STEEL, "flrb")
        box(m, "trim", f, 0, e, y + .5, y + 1.0, -.5 * w, .5 * w, STEEL, "fb") if h > 2 else None
        return None
    box(m, "trim", f, 0, e, y - .16, y - .07, -w / 2, w / 2, LIGHT)  # platform
    for k in np.arange(.12, e - .1, .16):
        box(m, "trim", f, k, k + .02, y - .07, y - .062, -w / 2 + .05, w / 2 - .05, shade(LIGHT, .55), "t")
    box(m, "trim", f, .15, L, y - .05, y, -.25, .25, WHITE)  # the board
    box(m, "trim", f, L - 1.2, L - .02, y, y + .003, -.24, .24, shade(BLUE, 1.1), "t")
    for q in (-.18, .18):
        tube(m, "trim", [f(e - .9, y - .06, q * 2.1), f(e - .9, y - .06, 0), f(e - .9, y - .06, -q * 2.1)], .06, IRON, 10)
    for t in (.25, e - .45):  # stand
        for q in (-w / 2 + .08, w / 2 - .08):
            base = cx.ground(*P2(f, t, q))
            box(m, "trim", f, t - .05, t + .05, base - .1, y - .16, q - .05, q + .05, STEEL, "flrb")
            box(m, "trim", f, t - .13, t + .13, base, base + .045, q - .13, q + .13, STEEL, "flrbt")
        if h > 2:
            tube(m, "trim", [f(t, g + .4, -w / 2 + .08), f(t, g + (h + .4) / 2, 0), f(t, y - .3, w / 2 - .08)], .02, STEEL, 6)
    if h > 2:
        for q in (-w / 2 + .08, w / 2 - .08):
            tube(m, "trim", [f(.25, g + .5, q), f((e - .2) / 2, y - 1.2, q), f(e - .45, y - .3, q)], .025, STEEL, 6)
    for q in (-w / 2, w / 2):  # rails
        P = [f(0, y + 1.05, q), f(e * .5, y + 1.05, q), f(e, y + 1.05, q)]
        tube(m, "trim", P, .024, STAINLESS, 8)
        for v in (.35, .7):
            tube(m, "trim", [p - A2(0, v, 0) for p in P], .014, STAINLESS, 6)
        for t in np.linspace(0, e, 4):
            tube(m, "trim", [f(t, y - .12, q), f(t, y + .5, q), f(t, y + 1.05, q)], .022, STAINLESS, 7)
    # steep steps at the rear
    n = max(2, round((y - g) / .26))
    run = (y - g) * .42
    for q in (-.3, .3):
        box_line(m, f(0, y - .07, q), f(-run, g, q), .03, STEEL)
        if h > 2:
            tube(m, "trim", [f(0, y + 1.05, q * 1.25), f(-run / 2, (y + g) / 2 + 1.0, q * 1.25), f(-run, g + .95, q * 1.25), f(-run - .02, g, q * 1.25)], .02, STAINLESS, 7)
    for k in range(1, n):
        t, yy = -run * k / n, y - (y - g) * k / n
        box(m, "trim", f, t - .08, t + .08, yy - .03, yy, -.3, .3, LIGHT, "flrbtd")
    # collision: platform, rails, steep ramp
    PQ = lambda a, b, p, q: Polygon([P2(f, a, p), P2(f, b, p), P2(f, b, q), P2(f, a, q)])  # noqa: E731
    cx.solid(PQ(0, e, -w / 2, w / 2), y - .16, y)
    cx.solid(PQ(e, L, -.25, .25), y - .06, y)
    for q in (-w / 2, w / 2):
        cx.solid(PQ(0, e, q - .03, q + .03), y, y + 1.05)
    q = [f(0, y, .42), f(0, y, -.42), f(-run, g, -.42), f(-run, g, .42)]
    cx.col += [np.array(up([q[0], q[1], q[2]], [q[0], q[2], q[3]]))]
    r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
    d = f.t
    return {"name": name, "height": h, "heightAbove": "summer water level", "boardTop": round(y, 2), "jumpPoint": r(f(L - .15, y, 0)), "facing": round(float(np.degrees(np.arctan2(d[0], -d[2])) % 360), 1),
            "climb": {"bottom": r(f(-run - .3, g, 0)), "top": r(f(.3, y, 0)), "angle": round(float(np.degrees(np.arctan2(y - g, run))), 0)}, "waterDepthBelow": round(float(depth(*P2(f, L + .8, 0))), 2)}


def box_line(m, a, b, r, col):
    tube(m, "trim", [a, (A2(*a) + A2(*b)) / 2, b], r, col, 4)


TOP, END = 44.55, SUMMER + .12
SLIDE = ((662.98, -690.6), (660.8, -702.3), 2.95)  # centre of the upper and the lower end, width


def slide(cx):
    m = cx.m
    m.group, m.base = "slide", DECK
    f, L = Frame.edge(SLIDE[0], SLIDE[1], 0)
    w = SLIDE[2]
    s = np.linspace(0, 1, 22 if not m.far else 5)
    h = lambda q: END + (TOP - END) * (1 - np.interp(q, [0, .06, .85, 1], [0, .02, .97, 1]))  # noqa: E731
    lay = A2(0, .34, 0)
    steel, side = lin("#8EA3B0"), lin("#DDE1E1")
    T, B = [], []
    for a, b in zip(s, s[1:]):
        p = [f(a * L, h(a), w / 2), f(b * L, h(b), w / 2), f(b * L, h(b), -w / 2), f(a * L, h(a), -w / 2)]
        T += up([p[0], p[1], p[2]], [p[0], p[2], p[3]])
        B += [t[::-1] - A2(0, .1, 0) for t in up([p[0], p[1], p[2]], [p[0], p[2], p[3]])]
        for q in (-1, 1):
            for off, face in ((w / 2, -q), (w / 2 + .07, q)):
                e = [f(a * L, h(a) - .1, q * off), f(b * L, h(b) - .1, q * off), f(b * L, h(b), q * off) + lay, f(a * L, h(a), q * off) + lay]
                tr = np.array([[e[0], e[1], e[2]], [e[0], e[2], e[3]]])
                if np.dot(np.cross(tr[0, 1] - tr[0, 0], tr[0, 2] - tr[0, 0]), f.n * face) < 0:
                    tr = tr[:, ::-1]
                m.add("trim", tr, side)
            e = [f(a * L, h(a), q * w / 2) + lay, f(b * L, h(b), q * w / 2) + lay, f(b * L, h(b), q * (w / 2 + .07)) + lay, f(a * L, h(a), q * (w / 2 + .07)) + lay]
            m.add("trim", np.array(up([e[0], e[1], e[2]], [e[0], e[2], e[3]])), side)
    m.add("trim", np.array(T), steel, crease=30)
    m.add("trim", np.array(B), shade(steel, .5))
    cx.col += [np.array(T)]
    for q in (-1, 1):
        for a, b in zip(s[::4], s[4::4]) if not m.far else []:
            e = [f(a * L, h(a), q * w / 2), f(b * L, h(b), q * w / 2), f(b * L, h(b), q * w / 2) + lay * 1.4, f(a * L, h(a), q * w / 2) + lay * 1.4]
            cx.col += [np.array([[e[0], e[1], e[2]], [e[0], e[2], e[3]]])]
    # platform behind it, on the mound
    plat = Polygon([(661.35, -690.35), (664.6, -690.95), (666.75, -690.6), (667.2, -689.45), (662.6, -688.35), (661.0, -689.4)])
    flat(m, "stone", plat, TOP, CONC)
    skirt(m, "stone", plat, 41.2, TOP, shade(CONC, .9))
    cx.solid(plat, 41.2, TOP)
    if m.far:
        return None
    for t in (.16, .42, .66):
        for q in (-1.2, 1.2):
            y0 = cx.ground(*P2(f, t * L, q))
            box(m, "trim", f, t * L - .05, t * L + .05, y0 - .1, h(t) - .08, q - .05, q + .05, STEEL, "flrb")
        tube(m, "trim", [f(t * L, h(t) - .16, -1.4), f(t * L, h(t) - .16, 0), f(t * L, h(t) - .16, 1.4)], .05, STEEL, 6)
    railing(m, [(661.45, -690.25), (661.15, -689.45), (662.6, -688.5), (667.05, -689.55)], TOP, 1.1, STEEL, .12)
    railing(m, [(664.7, -690.85), (665.6, -690.75)], TOP, 1.1, STEEL, .12)
    for a, b in (((661.15, -690.35), (661.0, -689.4)), ((661.0, -689.4), (662.6, -688.35)), ((662.6, -688.35), (667.2, -689.45))):
        cx.solid(LineString([a, b]).buffer(.04, cap_style=2), TOP, TOP + 1.1)
    # steps from the paving, east of the slide
    a, b = A2(666.75, -690.1), A2(671.3, -691.6)
    flight(cx, tuple(a), tuple(b), 1.25, 17, TOP, cx.ground(*b) + .03)
    # wall that holds the mound
    low_wall(cx, [(657.0, -689.6), (659.0, -690.2), (661.2, -689.3)], 42.72, 41.2, mat="stone", col=shade(CONC, .9))
    low_wall(cx, [(667.0, -689.3), (668.4, -689.9)], 42.5, 41.2, mat="stone", col=shade(CONC, .9))
    r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
    return {"top": r(f(.4, TOP, 0)), "end": r(f(L, END, 0)), "facing": round(float(np.degrees(np.arctan2(f.t[0], -f.t[2])) % 360), 1), "width": w, "stairBottom": r((b[0] + .4, cx.ground(*b), b[1] - .1)),
            "status": "place, width and length from the aerial photo and the map (metal slide); height 2.6 m above the water from its shadow"}


# ================================================================== buildings
def hall(cx):
    """Changing rooms, showers and kiosk: flat roof, eaves 44.66 (state model); openings from the city model."""
    m = cx.m
    m.group, m.eave, m.base = "hall", 44.66, 41.4
    R = [(708.4, -690.4), (686.7, -676.6), (694.6, -664.1), (716.3, -678.0)]
    Y0, E = 40.9, 44.36
    y = 41.52
    GREY, PALE = lin("#6E7376"), lin("#B9CBD6")
    d = lambda f, t, w, col, h=2.1: door(m, f, t, w, y, h, col, glass=False, d=.12)  # noqa: E731
    # pool front: hatch of the kiosk at the left end, four doors
    f, L = Frame.edge(R[0], R[1], 0)
    ops = [d(f, 5.6, .95, GREY), d(f, 8.6, 1.15, GREY), d(f, 12.25, 1.1, GREY), d(f, 24.4, .8, GREY)]
    H = (.35, 4.5, 42.62, 44.0)
    hatch = strip(m, f, H[0], H[1], [H[2], H[3]], "o", 1, .14, LIGHT, frame=.05) if m.far else np.array([(H[0], H[2]), (H[1], H[2]), (H[1], H[3]), (H[0], H[3])])
    wall(m, "render", f, 0, L, Y0, E, [*ops, *([] if m.far else [hatch])], RENDER)
    if not m.far:
        de = 2.4  # kiosk room behind the hatch
        B = lambda a, b, c, e_, g, i, col, s, mt="trim": box(m, mt, f, a, b, c, e_, g, i, col, s)  # noqa: E731
        rect(m, "trim", f, H[0] - .2, H[1] + .3, y, H[3] + .15, -de, lin("#C9C2AE"))
        for t, s in ((H[0] - .2, 1), (H[1] + .3, -1)):
            g = Frame(f(t, 0, 0 if s > 0 else -de), -f.n * s)
            rect(m, "trim", g, 0, de, y, H[3] + .15, 0, lin("#BDB6A3"))
        q = [f(t, H[3] + .15, n) for t, n in ((H[0] - .2, 0), (H[1] + .3, 0), (H[1] + .3, -de), (H[0] - .2, -de))]
        m.add("trim", [t[::-1] for t in up([q[0], q[1], q[2]], [q[0], q[2], q[3]])], lin("#D5D0C2"))
        q = [f(t, y, n) for t, n in ((H[0] - .2, 0), (H[1] + .3, 0), (H[1] + .3, -de), (H[0] - .2, -de))]
        m.add("trim", up([q[0], q[1], q[2]], [q[0], q[2], q[3]]), lin("#7B756A"))
        for t0, t1, y0, y1 in ((H[0], H[1], H[2], H[2]), (H[0], H[1], H[3], H[3])):
            q = [f(t0, y0, 0), f(t1, y0, 0), f(t1, y0, -.2), f(t0, y0, -.2)]
            T = up([q[0], q[1], q[2]], [q[0], q[2], q[3]])
            m.add("trim", T if y0 == H[2] else [t[::-1] for t in T], WHITE)
        for t, s in ((H[0], 1), (H[1], -1)):
            rect(m, "trim", Frame(f(t, 0, 0 if s > 0 else -.2), -f.n * s), 0, .2, H[2], H[3], 0, WHITE)
        B(H[0] - .1, H[1] + .1, H[2] - .07, H[2], -.55, .32, STAINLESS, "flrtdb")  # counter
        for i, yy in enumerate((42.55, 43.05, 43.55)):  # shelves with goods
            B(H[0], H[1] - .9, yy - .03, yy, -de, -de + .32, LIGHT, "ftd")
            t = H[0] + .1
            while t < H[1] - 1.1:
                w_, h_ = RNG.uniform(.07, .24), RNG.uniform(.14, .34)
                B(t, t + w_, yy, yy + h_, -de + .06, -de + .26, [RED, YELLOW, BLUE, WHITE, lin("#4C8A4E"), lin("#D9822B")][RNG.integers(0, 6)], "flrt")
                t += w_ + RNG.uniform(.02, .12)
        B(H[1] - .75, H[1] - .05, y, 43.35, -de, -de + .65, WHITE, "flrt")  # fridge
        lamp(m, f, 20.85, 43.75)
    # north-east side
    f, L = Frame.edge(R[3], R[0], 0)
    wall(m, "render", f, 0, L, Y0, E, [d(f, 4.4, .9, GREY), d(f, 10.95, 1.1, GREY)], shade(RENDER, .97))
    # side to the splash ground: five pale blue doors
    f, L = Frame.edge(R[2], R[3], 0)
    wall(m, "render", f, 0, L, Y0, E, [d(f, t, w, PALE) for t, w in ((5.95, .85), (11.45, .9), (18.35, .95), (22.35, .8), (24.35, .9))], lin("#E6E3DA"))
    if not m.far:
        box(m, "trim", f, .85, 3.1, 42.75, 43.45, 0, .03, WHITE, "flrtd")
        lamp(m, f, 9.0, 43.8)
        lamp(m, f, 20.4, 43.8)
    # west side
    f, L = Frame.edge(R[1], R[2], 0)
    wall(m, "render", f, 0, L, Y0, E, [d(f, 11.0, .95, GREY), strip(m, f, 13.1, 13.75, [42.7, 43.75], "g", 1, .12, LIGHT)], shade(RENDER, .95))
    if not m.far:
        lamp(m, f, 2.4, 43.6)
        lamp(m, f, 7.0, 43.6)
    # roof edge and roof
    o = Polygon(R).buffer(.18, join_style=2)
    ring = list(o.exterior.coords)[:-1]
    skirt(m, "trim", o, E - .06, 44.72, lin("#6F787D"))
    flat(m, "trim", o.difference(Polygon(R).buffer(-.05)), E - .06, lin("#565D61"), up=False)
    flat_roof(cx, ring, 44.72, par=.12, felt=lin("#3F4549"), coping=lin("#7E878C"), w=.35)
    if not m.far:
        for x, z in ((701.4, -678.6), (708.6, -680.6), (696.6, -671.6), (694.4, -667.6), (704.8, -683.6)):
            lathe(m, "trim", (x, 44.6, z), [(.13, 0), (.13, .38), (.2, .4), (.2, .47), (0, .52)], ZINC, 10)
    cx.solid(Polygon(R), Y0, 44.72)
    f, _ = Frame.edge(R[0], R[1], 0)
    return f, H


def lamp(m, f, t, y):
    box(m, "trim", f, t - .13, t + .13, y, y + .18, 0, .1, WHITE, "flrtd")
    box(m, "glass", f, t - .11, t + .11, y + .02, y + .15, .1, .125, (.55, .44, .26), "flrtd")


def pump(cx):
    """Technical building at the south gate: outline from the map, height 2.5 m from its shadow; walls are a guess."""
    m = cx.m
    R = [(726.4, -597.4), (721.4, -594.3), (726.1, -586.9), (730.8, -589.9)]
    if Polygon(R).exterior.is_ccw is False:
        R = R[::-1]
    fr = [Frame.edge(R[i], R[(i + 1) % 4], 0) for i in range(4)]
    c = A2(726.2, 0, -592.1)
    if np.dot(fr[0][0](fr[0][1] / 2, 0, 1) - c, fr[0][0].n) < np.dot(fr[0][0](fr[0][1] / 2, 0, 0) - c, fr[0][0].n):
        R = R[::-1]
    elif np.dot(fr[0][0](fr[0][1] / 2, 0, 0) - c, fr[0][0].n) < 0:
        R = R[::-1]
    g = min(cx.ground(*p) for p in R)
    top = cx.ground(728.6, -593.6) + 2.65
    m.group, m.eave, m.base = "pumphouse", top, g
    hook = None
    for i in range(4):
        f, L = Frame.edge(R[i], R[(i + 1) % 4], 0)
        ops = []
        if f.n[0] > .6 and L > 7:  # towards the path
            y = cx.ground(*P2(f, L * .62, .3)) + .04
            ops = [door(m, f, L * .62, 1.9, y, 2.05, lin("#4F6A5C"), glass=False, leaves=2, d=.1)]
            if not m.far:
                louvres(m, f, 1.0, 2.4, y + 1.2, y + 1.9)
                box(m, "trim", f, L * .62 + 1.35, L * .62 + 1.75, y + 1.05, y + 1.65, 0, .16, lin("#B9BDBB"), "flrtd")
                box(m, "trim", f, L * .62 + 1.51, L * .62 + 1.59, y + 1.3, y + 1.42, .16, .21, RED, "flrtd")
                lamp(m, f, L * .62, y + 2.2)
                for q in (-.05, .05):
                    box(m, "trim", f, L * .62 + q - .015, L * .62 + q + .015, y + .95, y + 1.15, 0, .05, STEEL, "flrtd")
            r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
            hook = {"position": r(f(L * .62, y, 0)), "standAt": r(f(L * .62 + 1.5, y, .7)), "facing": round(float(np.degrees(np.arctan2(f.n[0], -f.n[2])) % 360), 1),
                    "door": {"width": 1.9, "height": 2.05, "leaves": 2}, "switch": {"position": r(f(L * .62 + 1.55, y + 1.36, .2)), "what": "red switch in the grey box right of the door: turns the underwater lights on and off (group summer_lights, lights of kind 'underwater')"},
                    "status": "building real (map outline, mapped only as 'building'); that it holds the pumps, the door and the box are guesses. It stands beside the only mapped vehicle gate of the pool."}
            cx.light(*f(L * .62, y + 2.2, .3), *f(L * .62, y, 1.4), kind="door", watt=.3)
        wall(m, "render", f, 0, L, g - .4, top, ops, lin("#B4AFA3"))
    o = Polygon(R).buffer(.12, join_style=2)
    skirt(m, "trim", o, top - .2, top + .1, lin("#8E9496"))
    flat(m, "trim", o.difference(Polygon(R).buffer(-.05)), top - .2, lin("#5A5F61"), up=False)
    flat_roof(cx, list(o.exterior.coords)[:-1], top + .1, par=.1, felt=FELT, coping=lin("#A5ABAD"), w=.25)
    if not m.far:
        f, L = Frame.edge((721.9, -590.8), (728.4, -594.6), 0)  # upstand across the roof, in the photo a white bar
        box(m, "trim", f, .3, L - .4, top, top + .16, -.12, .12, lin("#C9CCCB"), "flrbt")
        lathe(m, "trim", (727.3, top, -593.1), [(.62, 0), (.62, .16), (.55, .2), (0, .22)], lin("#7C8386"), 18)
    cx.solid(Polygon(R), g - .4, top + .1)
    return hook


def louvres(m, f, a, b, y0, y1):
    box(m, "trim", f, a - .05, b + .05, y0 - .05, y1 + .05, 0, .03, STEEL, "flrtd")
    for y in np.arange(y0, y1 - .04, .09):
        quad(m, "trim", f, (a, y, .07), (b, y, .07), (b, y + .08, .035), (a, y + .08, .035), shade(STEEL, .8))


# ================================================================== things on the ground
def splash(cx):
    """Splash ground: timber-topped seat walls, white tables, spray toys, all at their places in the aerial photo."""
    m = cx.m
    m.group, m.base = "splash", DECK
    seats = [((695.4, -659.7), (707.3, -640.9)), ((707.5, -641.1), (728.7, -654.9)), ((700.3, -654.2), (707.9, -659.1)), ((707.9, -659.1), (706.6, -661.2)), ((706.6, -661.2), (718.8, -668.8)),
             ((716.5, -673.0), (720.9, -666.5)), ((722.9, -663.0), (728.2, -655.0))]
    for a, b in seats:
        f, L = Frame.edge(a, b, 0)
        y = cx.ground(*P2(f, L / 2, 0)) + .02
        box(m, "stone", f, 0, L, y - .3, y + .38, -.2, .2, CONC, "flrb")
        if m.far:
            continue
        for q in (-.19, -.065, .06):
            k = max(1, round(L / 2.2))
            for i in range(k):
                box(m, "trim", f, L * i / k + .01, L * (i + 1) / k - .01, y + .38, y + .43, q, q + .11, shade(TIMBER, RNG.uniform(.88, 1.1)), "flrbt")
        cx.solid(Polygon([P2(f, a_, b_) for a_, b_ in ((0, -.2), (L, -.2), (L, .2), (0, .2))]), y - .3, y + .43)
    if m.far:
        return
    for x, z in ((698.5, -659.4), (705.3, -660.3), (706.5, -665.0), (709.7, -666.0), (712.5, -668.6), (716.2, -670.3)):
        f = Frame((x, cx.ground(x, z) + .02, z), (U[0], 0, U[1]))
        box(m, "trim", f, -.85, .85, .64, .70, -.62, .62, WHITE)
        for t in (-.65, .65):
            box(m, "trim", f, t - .06, t + .06, 0, .64, -.4, .4, LIGHT, "flrb")
        cx.solid(Polygon([P2(f, *q) for q in ((-.85, -.62), (.85, -.62), (.85, .62), (-.85, .62))]), DECK - .2, DECK + .72)
    # the pad: a smooth, slightly darker patch, outline from the map
    pad = Polygon([(718.3, -661.3), (719.7, -660.7), (720.3, -658.7), (719.9, -657.8), (716.7, -655.9), (715, -652.5), (713.5, -651), (711.2, -650.9), (710.2, -648.8), (708.1, -648.6), (705.8, -649.8), (704.9, -651.7), (706, -654.1), (707, -655.2), (709.4, -655.6), (711.1, -657.8), (713.6, -658.2), (715.3, -659.6)])
    annette.pave(cx, pad.buffer(.05), 1.5, lin("#8FA3AB"), .075, vary=.02, mat="trim")
    G = lambda x, z: cx.ground(x, z) + .07  # noqa: E731
    x, z = 716.6, -657.4  # tall spray arch: 2.4 m by its shadow
    k = np.linspace(0, np.pi, 11)
    y = G(x, z)
    tube(m, "trim", [(x, y, z), (x, y + .9, z), *[(x - .55 + .55 * np.cos(a), y + 1.75 + .6 * np.sin(a), z + .1 * np.sin(a)) for a in k], (x - 1.1, y + 1.45, z)], .05, BLUE, 9)
    lathe(m, "trim", (x - 1.1, y + 1.2, z), [(0, 0), (.16, .02), (.2, .26), (.05, .3)], YELLOW, 12)
    for x, z, c, h in ((715.0, -658.3, RED, 1.05), (709.7, -652.6, RED, .95)):  # flowers
        y = G(x, z)
        tube(m, "trim", [(x, y, z), (x, y + h / 2, z), (x, y + h, z)], .035, lin("#4C8A4E"), 8)
        lathe(m, "trim", (x, y + h - .08, z), [(.05, 0), (.3, .1), (.34, .15), (.12, .12), (.0, .16)], c, 12)
    for x, z in ((713.9, -657.8), (711.9, -652.4), (707.6, -651.2), (710.3, -656.2), (713.4, -654.6)):
        lathe(m, "trim", (x, G(x, z) - .02, z), [(.13, 0), (.13, .03), (.05, .035), (0, .035)], STAINLESS, 12)


def furniture(cx):
    m, g = cx.m, cx.ground
    if m.far:
        return {}
    m.group, m.base = "things", DECK
    r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
    # water mushroom in the shallow part: canopy 2.1 m wide, 1.9 m above the water (shadow)
    x, z = 669.45, -703.2
    y = float(FLOOR(x, z))
    lathe(m, "trim", (x, y, z), [(.24, 0), (.2, .1), (.17, 1.2), (.17, SUMMER - y + 1.45)], WHITE, 16)
    lathe(m, "trim", (x, SUMMER, z), [(.17, 1.45), (.55, 1.5), (1.04, 1.62), (1.06, 1.67), (.8, 1.82), (.4, 1.92), (.1, 1.96), (0, 1.96)], lin("#D8705F"), 24)
    cx.solid(Point(x, z).buffer(.22, 3), y, SUMMER + 1.5)
    cx.solid(Point(x, z).buffer(1.0, 3), SUMMER + 1.5, SUMMER + 1.95)
    # lifeguard's chair by the diving bay
    x, z = 718.2, -697.6
    f = Frame((x, g(x, z) + .02, z), (A2(.753, 0, .658)))
    if np.dot(f.n[[0, 2]], A2(724, -701) - A2(x, z)) < 0:
        f = Frame(f.o, -f.t)
    for t in (-.42, .42):
        for a, b in (((.55), (.28)), ((-.55), (-.22))):
            tube(m, "trim", [f(t, 0, a), f(t * .9, .8, (a + b) / 2), f(t * .8, 1.6, b)], .035, WHITE, 6)
        tube(m, "trim", [f(t * .8, 1.6, .28), f(t * .8, 1.9, .3), f(t * .8, 1.9, -.3)], .03, WHITE, 6)
    for k in range(4):
        box(m, "trim", f, -.38, .38, .3 + .33 * k, .34 + .33 * k, .48 - .09 * k, .56 - .09 * k, TIMBER)
    box(m, "trim", f, -.36, .36, 1.6, 1.65, -.28, .32, TIMBER)
    box(m, "trim", f, -.36, .36, 1.65, 2.35, -.33, -.28, TIMBER)
    cx.solid(Point(x, z).buffer(.5, 1), DECK - .2, DECK + 1.62)
    chair = {"position": r(f(0, 1.65, 0)), "facing": round(float(np.degrees(np.arctan2(f.n[0], -f.n[2])) % 360), 1), "status": "a white object with a 2 m shadow stands here; that it is the chair is a reading"}
    # shelter on the long side: white roof 2.3 x 1.6 m, 2 m up
    c = A2(698.1, -715.2)
    f = Frame((c[0], g(*c) + .03, c[1]), (U[0], 0, U[1]))
    if np.dot(f.n[[0, 2]], A2(705, -705) - c) < 0:
        f = Frame(f.o, -f.t)
    for t in (-1.05, 1.05):
        for n in (-.7, .7):
            box(m, "trim", f, t - .035, t + .035, 0, 2.05, n - .035, n + .035, WHITE, "flrb")
    box(m, "trim", f, -1.2, 1.2, 2.05, 2.15, -.85, .85, WHITE)
    box(m, "trim", f, -1.05, 1.05, .0, 1.9, -.72, -.68, lin("#C9D6DA"), "flrbt")
    box(m, "trim", f, -.9, .9, .42, .47, -.6, -.15, TIMBER)
    for t in (-.7, .7):
        box(m, "trim", f, t - .04, t + .04, 0, .42, -.5, -.2, STEEL, "flrb")
    ring_ = f(1.05, 1.35, .73)
    lathe_ring(m, ring_, f.n, .3, .065, RED)
    cx.solid(Polygon([P2(f, *q) for q in ((-1.1, -.75), (1.1, -.75), (1.1, -.1), (-1.1, -.1))]), DECK - .2, DECK + 1.95)
    # long chest under a blue cover at the west end
    f, L = Frame.edge((654.7, -698.75), (653.75, -704.1), 0)
    y = g(654, -701.5)
    box(m, "trim", f, 0, L, y, y + .72, -.62, .62, LIGHT, "flrb")
    n = 9
    for i in range(n):
        a, b = L * i / n, L * (i + 1) / n
        h0, h1 = .8 + .05 * np.sin(i * 1.7), .8 + .05 * np.sin((i + 1) * 1.7)
        col = lin("#6EB4C6") if i > n - 3 else shade(lin("#8FB3C9"), 1 - .1 * (i % 2))
        for q0, q1, y0, y1 in ((-.68, 0, -.12, .06), (0, .68, .06, -.12)):
            p = [f(a, y + h0 + y0, q0), f(b, y + h1 + y0, q0), f(b, y + h1 + y1, q1), f(a, y + h0 + y1, q1)]
            m.add("trim", np.array(up([p[0], p[1], p[2]], [p[0], p[2], p[3]])), col)
        for q in (-.68, .68):
            p = [f(a, y + .45, q), f(b, y + .45, q), f(b, y + h1 - .12, q), f(a, y + h0 - .12, q)]
            t = np.array([[p[0], p[1], p[2]], [p[0], p[2], p[3]]])
            m.add("trim", t if np.dot(np.cross(t[0, 1] - t[0, 0], t[0, 2] - t[0, 0]), f.n * q) > 0 else t[:, ::-1], shade(col, .85))
    cx.solid(Polygon([P2(f, *q) for q in ((0, -.65), (L, -.65), (L, .65), (0, .65))]), y - .2, y + .8)
    # outdoor showers: white slab 2.7 x 2.7 m with one post at the corner
    for c in ((742.05, -694.4), (729.85, -660.1), (686.9, -722.0)):
        f = Frame((c[0], g(*c), c[1]), (U[0], 0, U[1]))
        s = 1.3 if c[0] > 700 else 1.15
        box(m, "stone", f, -s, s, -.3, .09, -s, s, lin("#D6D3CB"), "flrbt")
        if c[0] > 700:
            box(m, "trim", f, -.18, .18, .09, .1, -.18, .18, IRON, "ft")
            box(m, "trim", f, s - .16, s - .04, .09, 2.15, -.06, .06, STAINLESS)
            tube(m, "trim", [f(s - .1, 2.1, 0), f(s - .5, 2.2, 0), f(s - .75, 2.1, 0)], .025, STAINLESS, 8)
            lathe(m, "trim", f(s - .75, 2.02, 0), [(0, 0), (.09, .0), (.09, .03), (.02, .09)], STAINLESS, 10)
            box(m, "trim", f, s - .18, s - .16, 1.1, 1.2, -.04, .04, BLUE)
        cx.solid(Polygon([P2(f, *q) for q in ((-s, -s), (s, -s), (s, s), (-s, s))]), g(*c) - .3, g(*c) + .09)
    # posts of the beach court (11 m apart, 2.3 m high by their shadows)
    for x, z in ((721.9, -644.5), (728.0, -635.2)):
        y = g(x, z)
        tube(m, "trim", [(x, y - .3, z), (x, y + 1.2, z), (x, y + 2.4, z)], .055, YELLOW, 10)
        cx.solid(Point(x, z).buffer(.07, 1), y, y + 2.4)
    # three stacks of loungers near the starting end
    for x, z, h in ((732.3, -709.6, .6), (732.6, -708.2, .45), (732.3, -706.7, .4)):
        f = Frame((x, g(x, z) + .03, z), (U[0], 0, U[1]))
        for k in range(int(h / .11)):
            box(m, "trim", f, -.62, .62, .11 * k + .05, .11 * k + .1, -.36, .36, shade(WHITE, 1 - .04 * (k % 2)))
        for t in (-.5, .5):
            box(m, "trim", f, t - .03, t + .03, 0, h - .05, -.3, .3, LIGHT, "flrb")
        cx.solid(Polygon([P2(f, *q) for q in ((-.62, -.36), (.62, -.36), (.62, .36), (-.62, .36))]), DECK - .1, DECK + h)
    # raised timber bed beside the paving
    f = Frame((739.4, g(739.4, -707), -707.0), (.84, 0, .54))
    for t0, t1, n0, n1 in ((-1, 1, 1.15, 1.23), (-1, 1, -1.23, -1.15), (-1, -.92, -1.15, 1.15), (.92, 1, -1.15, 1.15)):
        box(m, "trim", f, t0, t1, -.1, .5, n0, n1, TIMBER, "flrbt")
    box(m, "trim", f, -.92, .92, -.1, .4, -1.15, 1.15, lin("#4A3A2C"), "t")
    cx.solid(Polygon([P2(f, *q) for q in ((-1, -1.23), (1, -1.23), (1, 1.23), (-1, 1.23))]), 41, g(739.4, -707) + .5)
    return {"chair": chair}


def lathe_ring(m, c, n, R, r, col):
    """Lifebuoy."""
    n = A2(*n) / np.linalg.norm(n)
    a = np.cross(n, (0, 1, 0))
    k = np.linspace(0, 2 * np.pi, 25)
    P = [c + R * (np.cos(i) * a + np.sin(i) * A2(0, 1, 0)) for i in k]
    for i in range(24):
        tube(m, "trim", [P[i], (P[i] + P[i + 1]) / 2, P[i + 1]], r, WHITE if i % 6 < 2 else col, 7, caps=False)


# ================================================================== fence
EDGE = [(695.3, -760.2), (705.5, -766.9), (741.2, -731.0), (736.6, -727.6), (740.1, -722.7), (742.9, -719.0), (750.0, -722.5), (775.8, -696.6), (809.6, -663.2), (827.3, -645.3), (811.5, -635.0), (798.1, -626.7), (753.4, -599.6), (736.3, -589.2),
        (730.9, -585.9), (714.5, -575.9), (680.3, -629.7), (660.1, -662.2), (646.5, -684.9), (642.6, -691.6), (633.8, -706.9), (625.4, -721.5), (630.0, -725.3)]
GATES = {  # centre, width, leaves, what
    "south": ((734.4, -588.05), 3.6, 2, "mapped gate, locked (n3601130845); service way from the school side"),
    "east": ((738.35, -725.15), 4.0, 2, "mapped gate, locked (n12671280798); service way to the motorway slip road path"),
    "school": ((646.5, -684.9), 1.1, 1, "mapped gate in the fence to the school grounds (n11061251024)"),
}


def fence_parts():
    """Fence runs with the gates cut out: list of (a, b)."""
    holes = [Point(*c).buffer(w / 2) for c, w, _, _ in GATES.values()]
    line = LineString(EDGE)
    for h in holes:
        line = line.difference(h)
    out = []
    for g in line.geoms if hasattr(line, "geoms") else [line]:
        q = list(g.coords)
        out += [(A2(*a), A2(*b)) for a, b in zip(q, q[1:]) if np.hypot(b[0] - a[0], b[1] - a[1]) > .3]
    return out


def fence(cx):
    """Gates and turnstile as meshes; the fence itself is made of street kit panels (placements). Collision 2.6 m high."""
    m, g = cx.m, cx.ground
    if m.far:
        return
    m.group, m.base = "gates", DECK
    for a, b in fence_parts():
        p = LineString([a, b])
        k = max(1, int(p.length / 6))
        for i in range(k):
            q0, q1 = (np.array(p.interpolate(j / k, normalized=True).coords[0]) for j in (i, i + 1))
            y = [g(*q0), g(*q1)]
            cx.solid(LineString([q0, q1]).buffer(.04, cap_style=2), min(y) - .3, max(y) + 2.6)
    GREEN = lin("#35513F")
    for c, w, leaves, _ in GATES.values():
        line = LineString(EDGE)
        s = line.project(Point(*c))
        a, b = (np.array(line.interpolate(s + q).coords[0]) for q in (-w / 2, w / 2))
        f, L = Frame.edge(a, b, 0)
        y = max(g(*a), g(*b), g(*c)) + .06
        for t in (0, L):
            box(m, "trim", f, t - .06, t + .06, y - .6, y + 1.95, -.06, .06, GREEN, "flrbt")
        for i in range(leaves):
            t0, t1 = L * i / leaves + .08, L * (i + 1) / leaves - .08 if i == leaves - 1 else L * (i + 1) / leaves - .02
            for u0, u1, v0, v1 in ((t0, t1, .05, .1), (t0, t1, 1.75, 1.8), (t0, t0 + .05, .1, 1.75), (t1 - .05, t1, .1, 1.75), (t0, t1, .95, .99)):
                box(m, "trim", f, u0, u1, y + v0, y + v1, -.025, .025, GREEN)
            for t in np.arange(t0 + .13, t1 - .08, .11):
                box(m, "trim", f, t - .008, t + .008, y + .1, y + 1.75, -.008, .008, GREEN, "flrb")
        t = L / 2 if leaves > 1 else L - .15
        box(m, "trim", f, t - .09, t + .09, y + .9, y + 1.12, -.045, .045, STEEL)
        cx.solid(Polygon([P2(f, *q) for q in ((0, -.04), (L, -.04), (L, .04), (0, .04))]), y - .4, y + 2.6)
    # full-height turnstile beside the bath house (mapped)
    c = A2(696.2, -760.8)
    y = g(*c) + .03
    for s in (-.75, .75):
        f = Frame((c[0], y, c[1]), (.836, 0, -.549))
        box(m, "trim", f, s - .05, s + .05, -.3, 2.3, -.7, .7, STEEL, "flrbt")
    box(m, "trim", f, -.8, .8, 2.2, 2.32, -.7, .7, STEEL)
    tube(m, "trim", [f(0, 0, 0), f(0, 1.1, 0), f(0, 2.2, 0)], .05, STAINLESS, 10)
    for k in range(3):
        a = 2 * np.pi * k / 3 + .4
        for v in np.arange(.25, 2.1, .17):
            p = f(0, v, 0)
            box_line(m, p, f(.62 * np.cos(a), v, .62 * np.sin(a)), .018, STAINLESS)
    cx.solid(Polygon([P2(f, *q) for q in ((-.8, -.3), (.8, -.3), (.8, .3), (-.8, .3))]), y - .3, y + 2.6)


# ================================================================== states
def water(cx, level, col, mat, group):
    m = cx.m
    m.group = group
    x0, z0, x1, z1 = INN.bounds
    if m.far:
        return flat(m, mat, INN, level, col)
    for x in np.arange(x0, x1, 4):  # small facets, so that a wave shader has points to move
        for z in np.arange(z0, z1, 4):
            for p in polys(INN.buffer(.01).intersection(sbox(x, z, x + 4, z + 4))):
                flat(m, mat, p, level, col)


def winter(cx):
    """Off-season as the aerial photo of early spring shows it: the basin stays full, the water is green."""
    water(cx, WINTER, lin("#3E7350"), "water", "winter_water")
    m = cx.m
    if m.far:
        return
    m.group = "winter_leaves"
    rng = np.random.default_rng(12)
    C = [lin(c) for c in ("#7A5A2C", "#8E6B33", "#5C4526", "#A07B3A")]
    q = 0
    while q < 420:
        k = A2(662 + rng.normal() * 6, -710 + rng.normal() * 5) if q % 3 else A2(rng.uniform(655, 731), rng.uniform(-722, -683))
        if not INN.buffer(-.1).contains(Point(*k)):
            continue
        a, s = rng.uniform(0, 6.3), rng.uniform(.04, .08)
        d, e = A2(np.cos(a), np.sin(a)) * s, A2(-np.sin(a), np.cos(a)) * s * .6
        p = [k - d, k + e, k + d, k - e]
        p = [(v[0], WINTER + .006, v[1]) for v in p]
        m.add("trim", np.array(up([p[0], p[1], p[2]], [p[0], p[2], p[3]])), C[rng.integers(0, 4)])
        q += 1
    m.group = "winter_kiosk"  # roller shutter
    f, _ = Frame.edge((708.4, -690.4), (686.7, -676.6), 0)
    for y in np.arange(42.62, 43.95, .07):
        quad(m, "trim", f, (.35, y, -.10), (4.5, y, -.10), (4.5, y + .06, -.075), (.35, y + .06, -.075), lin("#9DA3A5"))
        quad(m, "trim", f, (.35, y + .06, -.075), (4.5, y + .06, -.075), (4.5, y + .07, -.10), (.35, y + .07, -.10), lin("#6E7476"))


LAMPS = []  # underwater lights: (point on the wall, direction into the water)


def underwater():
    """Twenty lights in the basin walls (places invented), 0.7 m below the water."""
    out = []
    r = np.array(INN.exterior.coords)
    for a, b in zip(r, r[1:]):
        L = np.hypot(*(b - a))
        if L < 3.5:
            continue
        k = max(1, round(L / 7.5))
        for i in range(k):
            p = a + (b - a) * (i + .5) / k
            out.append((p, inward(p, a, b)))
    return out


def summer(ground):
    """summer.glb: water, lights below it, lane and boundary ropes, open kiosk, net, sunshades."""
    cx = Ctx(False, ground, None)
    m = cx.m
    water(cx, SUMMER, lin("#5FB6C4"), "water", "summer_water")
    m.group = "summer_lights"
    for p, n in underwater():
        y = SUMMER - .7
        f = Frame((p[0], y, p[1]), np.cross((0, 1, 0), (n[0], 0, n[1])))
        k = np.linspace(0, 2 * np.pi, 17)
        for a, b in zip(k, k[1:]):
            P = lambda R, h, q: f(R * np.cos(q), R * np.sin(q), h * np.sign(np.dot(f.n[[0, 2]], n)))  # noqa: E731, B023
            t = np.array([[P(0, .03, 0), P(.14, .03, a), P(.14, .03, b)]])
            if np.dot(np.cross(t[0, 1] - t[0, 0], t[0, 2] - t[0, 0])[[0, 2]], n) < 0:
                t = t[:, ::-1]
            m.add("glass", t, (.75, .95, 1.0), uv=np.full((1, 3, 2), .5))
            t = np.array([[P(.14, .035, a), P(.19, .01, a), P(.19, .01, b)], [P(.14, .035, a), P(.19, .01, b), P(.14, .035, b)]])
            if np.dot(np.cross(t[0, 1] - t[0, 0], t[0, 2] - t[0, 0])[[0, 2]], n) < 0:
                t = t[:, ::-1]
            m.add("trim", t, STAINLESS)
    m.group = "summer_rope"
    rope(m, C1 + (C2 - C1) * .03, C2 + (C1 - C2) * .03, (RED, WHITE))
    m.group = "summer_lanes"
    e = (E1 - E0) / np.hypot(*(E1 - E0))
    for i in range(1, 6):
        c = E0 + e * 2.5 * i
        g = LineString([c - U * .85, c - U * 60]).intersection(INN.intersection(half(C2 - N1 * .3, -N1)))
        g = max(g.geoms, key=lambda q: q.length) if hasattr(g, "geoms") else g
        rope(m, A2(*g.coords[0]), A2(*g.coords[-1]), (BLUE, WHITE), .5)
    m.group = "summer_kiosk"
    f, _ = Frame.edge((708.4, -690.4), (686.7, -676.6), 0)
    p = [f(.15, 44.12, .02), f(4.7, 44.12, .02), f(4.7, 43.72, 1.55), f(.15, 43.72, 1.55)]  # awning
    n = 13
    for i in range(n):
        a, b = i / n, (i + 1) / n
        L = lambda s, u, v: p[u] + (p[v] - p[u]) * s  # noqa: E731
        q = [L(a, 0, 1), L(b, 0, 1), L(b, 3, 2), L(a, 3, 2)]
        T = np.array(up([q[0], q[1], q[2]], [q[0], q[2], q[3]]))
        col = RED if i % 2 else WHITE
        m.add("trim", T, col)
        m.add("trim", T[:, ::-1] - A2(0, .01, 0), shade(col, .6))
        d = [q[3], q[2], q[2] - A2(0, .2, 0), q[3] - A2(0, .2, 0)]
        t = np.array([[d[0], d[1], d[2]], [d[0], d[2], d[3]]])
        m.add("trim", t, col)
        m.add("trim", t[:, ::-1], col)
    for t in (.2, 4.65):
        box_line(m, f(t, 43.0, .02), f(t, 43.74, 1.5), .015, STEEL)
    K = [[(0, 0), (0, 1)], [(.55, 1), (.03, .42)], [(.2, .6), (.58, 0)]]
    O = [[(.36 + .36 * np.cos(a), .5 + .5 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 21)]]
    S = [[(.52, .82), (.4, .97), (.2, .98), (.05, .85), (.08, .64), (.28, .52), (.48, .4), (.52, .18), (.38, .03), (.16, .02), (.0, .17)]]
    t, h = 1.55, .2
    for lines, w in ((K, .58), ([[(0, 0), (0, 1)]], 0), (O, .72), (S, .52), (K, .58)):
        g = unary_union([LineString(q).buffer(.075, cap_style=2, quad_segs=2) for q in lines])
        for q in polys(g):
            fill(m, "trim", f, [np.array(k.coords)[:-1] * h * (1, 1) + (t, 44.135) for k in (q.exterior, *q.interiors)], .03, RED)
        t += (w + .3) * h * 1.35
    box(m, "trim", f, 1.5, 3.3, 41.55, 42.5, .02, .05, IRON, "flrtd")  # price board below the counter
    for k in range(6):
        box(m, "trim", f, 1.62, 2.55 + .1 * (k % 3), 42.36 - .13 * k, 42.40 - .13 * k, .05, .052, WHITE, "f")
        box(m, "trim", f, 2.95, 3.15, 42.36 - .13 * k, 42.40 - .13 * k, .05, .052, YELLOW, "f")
    box(m, "glass", f, .8, 4.1, 44.02, 44.06, -1.3, -1.2, (1.0, .82, .55), "flrbd")
    m.group = "summer_net"
    a, b = (A2(721.9, ground(721.9, -644.5), -644.5), A2(728.0, ground(728.0, -635.2), -635.2))
    f = Frame(a, (b - a) * (1, 0, 1))
    L = float(np.hypot(*(b - a)[[0, 2]]))
    for y in (1.43, 2.4):
        box(m, "trim", f, 0, L, y - .035, y + .035, -.004, .004, YELLOW)
    for t in np.arange(.12, L, .12):
        box(m, "trim", f, t - .003, t + .003, 1.45, 2.38, -.002, .002, IRON, "fb")
    for y in np.arange(1.55, 2.35, .12):
        box(m, "trim", f, 0, L, y - .003, y + .003, -.002, .002, IRON, "fb")
    m.group = "summer_shades"  # invented: sunshades and loungers near the pool
    for x, z, col in ((737.0, -708.5, YELLOW), (739.0, -702.5, RED), (712.5, -690.9, BLUE), (668.5, -721.6, YELLOW), (674.5, -722.9, RED), (745.5, -690.0, BLUE)):
        y = ground(x, z) + .02
        tube(m, "trim", [(x, y, z), (x, y + 1.1, z), (x, y + 2.25, z)], .024, WHITE, 8)
        for i in range(8):
            a, b = 2 * np.pi * i / 8, 2 * np.pi * (i + 1) / 8
            p = [(x, y + 2.4, z), (x + 1.25 * np.cos(a), y + 2.0, z + 1.25 * np.sin(a)), (x + 1.25 * np.cos(b), y + 2.0, z + 1.25 * np.sin(b))]
            T = np.array(up(p))
            m.add("trim", T, col if i % 2 else WHITE)
            m.add("trim", T[:, ::-1] - A2(0, .01, 0), shade(col if i % 2 else WHITE, .55))
        for s in (-1, 1):
            f = Frame((x + s * .95, ground(x + s * .95, z) + .03, z), (0, 0, 1))
            box(m, "trim", f, -.55, .75, .26, .3, -.3, .3, WHITE)
            quad(m, "trim", f, (-.55, .3, .3), (-.55, .3, -.3), (-1.0, .72, -.3), (-1.0, .72, .3), WHITE)
            quad(m, "trim", f, (-1.0, .72, .3), (-1.0, .72, -.3), (-.55, .3, -.3), (-.55, .3, .3), shade(WHITE, .7))
            for t in (-.4, .6):
                box(m, "trim", f, t - .02, t + .02, 0, .26, -.28, .28, LIGHT, "flrb")
    return cx


def rope(m, a, b, cols, step=.6):
    L = np.hypot(*(b - a))
    k = int(L / step)
    P = lambda s: (a[0] + (b[0] - a[0]) * s, SUMMER + .01, a[1] + (b[1] - a[1]) * s)  # noqa: E731
    tube(m, "trim", [P(0), P(.5), P(1)], .008, WHITE, 4)
    for i in range(k):
        s0, s1 = (i + .12) / k, (i + .88) / k
        tube(m, "trim", [P(s0), P((s0 + s1) / 2), P(s1)], .05, cols[i % 2], 6)


# ================================================================== terrain
PIT = Polygon([(649.5, -731.0), (655.0, -745.0), (677.0, -745.0), (681.5, -737.0), (681.5, -726.0), (675.5, -719.5), (661.0, -721.5), (652.5, -724.5)])


def prepare(tile, manifest):
    """The terrain model of 2022 has a building pit (39.3 m) where the aerial photo of 2025 shows lawn and terrace.
    Fills it with a smooth surface through its edge. Returns [x, z, new, old] and changes the height grid in place."""
    T = tile(1, -2)
    before = {}
    if manifest.exists():
        before = {(p[0], p[1]): p[3] for p in json.loads(manifest.read_text())["terrain"]["points"] if p[2] > p[3]}
    i0, i1, j0, j1 = 70, 98, 124, 144  # samples: x = 500 + 2 i, z = -1000 + 2 j
    H = T[j0:j1, i0:i1].astype(float).copy()
    X, Z = np.meshgrid(500 + 2.0 * np.arange(i0, i1), -1000 + 2.0 * np.arange(j0, j1))
    hole = contains_xy(PIT, X.ravel(), Z.ravel()).reshape(X.shape)
    H[hole] = H[~hole].mean()
    for _ in range(4000):
        A = (np.roll(H, 1, 0) + np.roll(H, -1, 0) + np.roll(H, 1, 1) + np.roll(H, -1, 1)) / 4
        H[hole] = A[hole]
    out = []
    for j, i in zip(*np.nonzero(hole)):
        x, z, old = int(X[j, i]), int(Z[j, i]), float(T[j0 + j, i0 + i])
        old = before.get((x, z), round(old, 2))
        if abs(H[j, i] - old) > .05:
            out.append([x, z, round(float(H[j, i]), 2), old])
            T[j0 + j, i0 + i] = round(float(H[j, i]), 2)
    return out


# ================================================================== kit, hooks
def placements(g):
    out = []

    def put(model, x, z, heading=0.0, src="aerial", y=None):
        out.append({"model": model, "position": [round(float(x), 2), round(g(x, z) if y is None else y, 2), round(float(z), 2)], "heading": round(float(heading) % 360, 1), "source": src})
    face = lambda x, z, tx, tz: np.degrees(np.arctan2(tx - x, -(tz - z)))  # noqa: E731
    for a, b in fence_parts():  # panels of 2.5 m, slightly squeezed by overlap at the ends
        L = float(np.hypot(*(b - a)))
        k = max(1, int(np.ceil(L / 2.5 - .02)))
        t = (b - a) / L
        h = np.degrees(np.arctan2(t[1], t[0]))
        for i in range(k):
            p = a + t * min(i * 2.5, max(L - 2.5, 0))
            q = p + t * min(2.5, L)
            y = (g(*p) + g(*q)) / 2
            if L >= 2.2:
                put("fence-panel", *p, h, "map", y)
            put("fence-panel-post", *p, h, "map")
        put("fence-panel-post", *b, h, "map")
    for x, z, tx, tz in ((687.1, -715.4, 676, -705), (688.6, -713.8, 676, -703), (652.75, -706.0, 662, -707), (712.7, -697.2, 706, -705)):
        put("bench-concrete", x, z, face(x, z, tx, tz))
    for x, z, h in ((726.8, -726.5, 0), (741.0, -698.9, 0), (684.8, -678.5, 0), (694.2, -661.0, 0), (720.5, -676.6, 0), (651.9, -716.6, 0)):
        put("bin-city", x, z, h, "invented")
    for x, z, src in ((730.4, -714.6, "aerial"), (649.9, -713.3, "aerial"), (735.0, -698.0, "invented"), (693.6, -658.3, "invented"), (705.0, -751.8, "invented"), (713.6, -622.6, "invented"), (727.6, -600.6, "invented")):
        put("lamp-park", x, z, 0, src)
    for x, z, h in ((750.5, -684.0, 20), (756.0, -676.0, 70), (748.0, -668.0, 100)):
        put("picnic-table", x, z, h, "invented")
    return out


def hooks(cx, kiosk, pumphouse, boards, slide_, chair):
    r = lambda p: [round(float(v), 2) for v in p]  # noqa: E731
    f, H = kiosk
    face = lambda v: round(float(np.degrees(np.arctan2(v[0], -v[2])) % 360), 1)  # noqa: E731
    return {
        "about": "World metres. facing = compass direction (0 north, 90 east) in which a person jumps, and for things (doors, hatch, chair) the direction their front looks to. For summer load summer.glb and hide the groups winter_*.",
        "kiosk": {"position": r(f((H[0] + H[1]) / 2, H[2], .2)), "standAt": r(f((H[0] + H[1]) / 2, cx.ground(*P2(f, 2.4, .9)) + .03, .95)), "facing": face(f.n), "hatch": {"width": round(H[1] - H[0], 2), "sill": H[2], "head": H[3]},
                  "status": "the wide opening is observed in the city model; that it is the kiosk hatch is a reading"},
        "pumpHouse": pumphouse,
        "divingTower": {"boards": boards, "status": "boards of 1 m and 3 m are mapped and show in the aerial photo; details of the stands are guessed"},
        "slide": slide_, "lifeguardChair": chair,
        "water": {"summerLevel": SUMMER, "winterLevel": WINTER, "rimTop": RIM, "outline": [r(p) for p in list(INN.exterior.coords)[:-1]], "depths": {"shallow": [.9, 1.35], "lanes": 1.8, "divingBay": 3.8, "status": "guessed; the zones follow the shades in the aerial photo"}},
    }


def build(far, ground, lod):
    global RNG
    RNG = annette.RNG = np.random.default_rng(1961)
    cx = Ctx(far, ground, lod)
    deck(cx)
    basin(cx)
    b3 = springboard(cx, (727.85, -700.85), (730.5, -696.35), 3.0, 1.15, "3 m board")
    b1 = springboard(cx, (726.05, -699.25), (728.45, -695.2), 1.0, 1.3, "1 m board")
    s = slide(cx)
    k = hall(cx)
    p = pump(cx)
    splash(cx)
    chair = furniture(cx).get("chair")
    fence(cx)
    winter(cx)
    if not far:
        for q, n in underwater():
            a = A2(q[0], SUMMER - .7, q[1])
            cx.light(*(a + (n[0] * .1, 0, n[1] * .1)), *(a + (n[0] * 6, -.6, n[1] * 6)), kind="underwater", watt=.8)
        f, _ = k
        cx.light(*f(2.4, 43.95, -1.0), *f(2.4, 42.0, 1.5), kind="kiosk", watt=.5)
        cx.notes = {"hooks": hooks(cx, k, p, [b1, b3], s, chair), "placements": placements(ground)}
    cx.replaced += IDS
    return cx


EXTRA = {"summer.glb": summer}
CITY = "observed from the city model"
NOTES = {
    "states": {
        "winter": {"files": ["near.glb"], "groups": "winter_*", "about": "Basin full of green water, leaves, kiosk shut. The aerial photo (leafless trees, spring 2025) shows the basin full, not drained and not covered."},
        "summer": {"files": ["near.glb", "summer.glb"], "hide": "winter_* in near.glb and far.glb", "about": "Clear water, underwater lights, ropes, open kiosk, net, sunshades. summer_lanes can be hidden."},
        "drained": {"files": ["near.glb"], "hide": "winter_water, winter_leaves", "about": "The basin has a complete floor with lane marks, so an empty basin works too."},
        "waterMaterial": "Material name `water`. Until the game has a shader for it, it falls back to plain painted colour (opaque). Meant: see-through, about 55 % covering in summer and 92 % in winter; with the underwater lights on it glows turquoise.",
    },
    "facades": {
        "changing building, pool front (north-west)": {"openings": "wide hatch, 4 doors", "status": CITY, "guessed": "colour and look of the doors (deep shade in the source), the kiosk room"},
        "changing building, north-east": {"openings": "2 doors", "status": CITY, "guessed": "whether they are doors or windows (lower half in shade)"},
        "changing building, splash side (south-east)": {"openings": "5 pale blue doors, a board", "status": CITY},
        "changing building, south-west": {"openings": "1 door, 1 window", "status": CITY},
        "technical building": {"status": "guess", "note": "only outline (map), roof and height (aerial photo, shadow) are known"},
    },
    "roofs": "Changing building: flat, 44.66 (state model), dark felt with metal edge and vents (aerial photo).",
    "things": {
        "from the aerial photo": "basin outline, raised rim, six starting blocks, both boards, slide with platform and steps, mushroom, seat walls, six white tables, spray toys, three slabs (two with a post: read as showers), net posts, shelter, chest under a blue cover, white object read as lifeguard's chair, two lamp posts",
        "guessed": "all depths, floor colour, ladders, underwater lights, height of the fence (1.6 m kit panels), look of the gates, bins, picnic tables, further lamps, sunshades",
        "leftOut": "three planted strips on the slope north of the basin; the bath house itself (generated building)",
    },
    "mapBarriersModelled": ["w1220956552", "w1368285098", {"id": "w89271775", "part": "from (736.3, -589.2) to (625.4, -721.5); the rest runs on round the building site west of the pool"}],
    "mapWaterModelled": ["w89271783", "w1208126306"],
    "mapPointsModelled": ["n11194590259", "n11194590260", "n3601130845", "n12671280798", "n11061251024", "n11160746723"],
    "mapBuildingsModelled": {"w1230078459": "raised from its map outline by bake.py, which does not look at `replaces` for those: switch it off in tools/bake/outline_overrides.json"},
    "terrainNote": "Some points go UP: the terrain model of 2022 has a building pit of 39.3 m between the basin and the bath house where the aerial photo of 2025 shows lawn.",
    "placementsAbout": "Street kit models by reference; heading = compass direction of the model's front (-z). The fence panels run along +x from their position. source: map, aerial or invented.",
}
CREDITS = """Open-air pool, model
Own work, generated by tools/bake/landmarks/freibad.py (no third-party geometry).
Building outline and height, terrain, aerial photo: Geobasis NRW, dl-de/zero-2-0
Wall layout: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at only
Basin, splash ground, fence, gates, boards: map data (c) OpenStreetMap contributors, ODbL 1.0
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
"""
