"""Neckereibrunnen, the fountain of 1909 in front of the Görres-Gymnasium at Königsallee and Bastionstraße (figures: Gregor von Bochmann
the Younger, balustrade: Johannes Radke): two boys in bronze on a square plinth, a basin, an openwork parapet behind it, a curved stone
bench on either side and a paved half circle in front.

Plan from the state's aerial photo (10 cm) and its building model, which has the plinth as a small block. Heights from photos: good to
about 0.1 m. The figures are kept simple on purpose, and both boys wear a loincloth (in the original only the older one does)."""
import numpy as np
from geom import Clay, Frame, box, fill, flat, lin, reveal, rings_of, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry import box as sbox
from shapely.ops import unary_union

ANCHOR = (-6150.0, 0.0, -7790.9)  # middle of the plinth
N = np.array([.748, -.663])  # the fountain looks north-east, to the crossing
F = Frame(ANCHOR, (N[1], 0, -N[0]))  # t to the right as seen from the crossing, n to the crossing
FLOOR = 36.62
STONE, DARKER, GRANITE, COBBLE, WHITE = lin("#A2947C"), lin("#7F7564"), lin("#A9927F"), lin("#4A4A4B"), lin("#C9C7C0")
BASIN, IRON, BRONZE, SOOT = lin("#8D917F"), lin("#55585A"), lin("#6A9284"), lin("#3A4643")
RIM, WATER, TOP = .50, .36, .95  # over the floor: edge of the basin, water, bronze slab
R_OUT = 4.5  # outer kerb, round the plinth
CENTRE, R_FRONT = .75, 2.3  # the front of the basin is a rounder circle, moved forward
BACK, R_BACK = .2, 1.87  # the parapet stands on this arc
BENCH = [(1.95, .58), (2.4, .62), (2.85, .74), (3.3, .92), (3.75, 1.14), (4.2, 1.42)]  # back of the right-hand bench, from the parapet outwards
END, INNER = (4.25, 1.45), (2.02, .5)  # posts


def to_world(poly):
    """Plan in (t, n) to plan in (x, z)."""
    ring = lambda r: F(np.array(r.coords)[:, 0], 0, np.array(r.coords)[:, 1])[:, [0, 2]]  # noqa: E731
    return Polygon(ring(poly.exterior), [ring(r) for r in poly.interiors])


def parts(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area > 1e-4]


def slab(m, mat, poly, y0, y1, col, top=None):
    for p in parts(poly):
        w = to_world(p)
        skirt(m, mat, w, FLOOR + y0, FLOOR + y1, col)
        flat(m, mat, w, FLOOR + y1, top or col)


def circle(n, r, far):
    return Point(0, n).buffer(r, 6 if far else 20)


def basin_plan(far, grow=0.0):
    front = circle(CENTRE, R_FRONT + grow, far).intersection(sbox(-9, .45, 9, 9))
    return unary_union([front, circle(BACK, R_BACK + .16 + grow, far)])


def bench_line(side):
    return LineString([(side * t, n) for t, n in BENCH])


def forecourt(far):
    """The paved ground: inside the kerb and in front of the benches."""
    behind = [(-4.5, 1.5), *[(-t, n) for t, n in BENCH[::-1]], *BENCH, (4.5, 1.5), (4.5, -9), (-4.5, -9)]
    return circle(0, R_OUT, far).difference(Polygon(behind))


def paving(m, far):
    whole, basin = forecourt(far), basin_plan(far)
    kerb = whole.difference(circle(0, R_OUT - .38, far))
    slab(m, "stone", kerb, -.7, .03, GRANITE)
    ground = whole.difference(kerb).difference(basin)
    slab(m, "stone", ground, -.7, .0, COBBLE)
    if far:
        return
    slab(m, "stone", basin_plan(far, .24).difference(basin).intersection(whole), -.1, .02, shade(GRANITE, .9))
    field = circle(0, R_OUT - .52, far).difference(basin_plan(far, .36)).difference(unary_union([bench_line(s).buffer(.62) for s in (-1, 1)]))
    for a in (-54, -27, 0, 27, 54):  # five fields framed in white stones
        k = np.radians(np.linspace(a - 11.5, a + 11.5, 7))
        wedge = Polygon([(0, 0), *zip(9 * np.sin(k), 9 * np.cos(k))]).intersection(field)
        slab(m, "stone", wedge.difference(wedge.buffer(-.15, join_style=2)), -.02, .012, WHITE)


def basin(cx, far):
    m, out = cx.m, basin_plan(far)
    hole = out.buffer(-.34)
    if far:
        slab(m, "stone", out.difference(hole), -.6, RIM, GRANITE)
    else:  # foot, hollow, thick round lip
        for grow, y0, y1, c in ((0, -.6, .14, .82), (-.07, .14, .28, .74), (-.03, .28, .33, .95), (.03, .33, .45, 1.0), (0, .45, .485, 1.03), (-.05, .485, RIM, 1.05)):
            slab(m, "stone", basin_plan(far, grow).difference(hole), y0, y1, shade(GRANITE, c))
    for r in hole.interiors or []:
        assert not r
    w = to_world(hole)
    flat(m, "stone", w, FLOOR + .1, BASIN)
    for r in rings_of(w):  # the inner side of the wall
        r = r[::-1]
        a, b = r, np.roll(r, -1, 0)
        P = lambda q, y: np.column_stack([q[:, 0], np.full(len(q), FLOOR + y), q[:, 1]])  # noqa: E731
        m.add("stone", np.stack([P(a, .1), P(b, .1), P(b, RIM), P(a, .1), P(b, RIM), P(a, RIM)], 1).reshape(-1, 3, 3), BASIN)
    flat(m, "water", w.difference(to_world(sbox(-.42, -.42, .42, .42))), FLOOR + WATER, lin("#5E6F69"))
    cx.solid(to_world(out), FLOOR - .6, FLOOR + RIM)


def post(cx, at, wide, high, far, pointed):
    m, (t, n) = cx.m, at
    h = wide / 2
    box(m, "stone", F, t - h - .03, t + h + .03, FLOOR - .6, FLOOR + .3, n - h - .03, n + h + .03, shade(STONE, .85), "flrbt")
    box(m, "stone", F, t - h, t + h, FLOOR + .3, FLOOR + high, n - h, n + h, STONE, "flrb")
    e = h + .05
    box(m, "stone", F, t - e, t + e, FLOOR + high, FLOOR + high + .1, n - e, n + e, DARKER, "flrbtd")
    if pointed:
        tip, y = F(t, FLOOR + high + .36, n), FLOOR + high + .1
        q = [F(t + a * e, y, n + b * e) for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]
        m.add("stone", [p for i in range(4) for p in (q[i], q[(i + 1) % 4], tip)], DARKER)
    cx.solid(to_world(sbox(t - h, n - h, t + h, n + h)), FLOOR - .6, FLOOR + high + .1)


def bench(cx, side, far):
    m, line = cx.m, bench_line(side)
    wall = line.buffer(.13, cap_style=2)
    front = lambda d, w: LineString([(side * t, n + d) for t, n in BENCH]).buffer(w, cap_style=2)  # noqa: E731
    slab(m, "stone", wall, -.6, 1.2, STONE)
    slab(m, "stone", line.buffer(.19, cap_style=2), 1.2, 1.32, DARKER)
    seat = front(.36, .24)
    slab(m, "stone", seat, .37, .47, GRANITE)
    for p in parts(seat):
        flat(m, "stone", to_world(p), FLOOR + .37, shade(GRANITE, .5), up=False)
    cx.solid(to_world(unary_union([wall, seat])), FLOOR - .6, FLOOR + .47)
    cx.solid(to_world(wall), FLOOR + .47, FLOOR + 1.32)
    if far:
        return
    P = [np.array(p) * (side, 1) for p in BENCH]
    for i in (0, 2, 5):  # feet; the outer ones carry the arm rests
        t, n = P[i] + (side * (.12 if i == 0 else -.1 if i == 5 else 0), .34)
        box(m, "stone", F, t - .09, t + .09, FLOOR, FLOOR + .37, n - .2, n + .16, DARKER, "flrb")
        if i != 2:
            k = np.radians(np.linspace(0, 90, 7))  # the rest falls in a hollow curve
            curve = [(n - .24, .47), (n + .14, .47), (n + .14, .58), *zip(n + .11 - .25 * np.sin(k), .94 - .32 * np.cos(k)), (n - .24, .94)]
            f = Frame(F(t + .09, FLOOR, 0), F.n)  # seen from the side
            q = np.array(curve)
            fill(m, "stone", f, [q], 0, STONE)
            fill(m, "stone", Frame(F(t - .09, FLOOR, 0), -F.n), [(q * (-1, 1))[::-1]], 0, STONE)
            band = np.stack([F(np.full(len(q), t + d), FLOOR + q[:, 1], q[:, 0]) for d in (.09, -.09)])
            a, b, c, d = band[0], np.roll(band[0], -1, 0), np.roll(band[1], -1, 0), band[1]
            m.add("stone", np.stack([a, c, b, a, d, c], 1).reshape(-1, 3, 3), shade(STONE, .95))
    if side > 0:
        P = P[::-1]  # so that the panels are seen from the front
    P = P[::-1] if P[0][0] > P[-1][0] else P
    for i in range(1, 4):  # three sunk panels in the back
        a, b = P[i], P[i + 1]
        w0, w1 = (F(q[0], 0, q[1])[[0, 2]] for q in (a, b))
        f, length = Frame.edge(w0, w1, FLOOR)
        rim = np.array([(.05, .62), (length - .05, .62), (length - .05, 1.1), (.05, 1.1)])
        inner = rim + [(.05, .05), (-.05, .05), (-.05, -.05), (.05, -.05)]
        fill(m, "stone", f, [rim, inner[::-1]], .15, shade(STONE, 1.06))
        reveal(m, "stone", f, rim[::-1], .03, STONE, .15)
        fill(m, "stone", f, [inner], .134, shade(STONE, .8))
    for i in (2, 3):  # twisted iron stays from the back to the seat
        t, n = P[i]
        k = np.linspace(0, 1, 9)
        tube(m, "trim", F(t + .012 * np.sin(k * 25), FLOOR + .95 - .48 * k ** 1.6, n + .13 + .22 * np.sin(k * np.pi / 2)), .017, IRON, 5)


def carved(length):
    """One field of the openwork parapet as a flat outline: a round-headed middle between two volutes, a rail below."""
    c, h = length / 2, .66
    disc = lambda t, y, r: Point(t, y).buffer(r, 6)  # noqa: E731
    solid = [sbox(0, 0, length, .09), disc(c, h - .13, .13), sbox(c - .17, h - .2, c + .17, h - .12)]
    for s in (-1, 1):
        solid += [disc(c + s * .27, .37, .115), disc(c + s * .3, .15, .085), LineString([(c + s * .07, h - .15), (c + s * .2, .38), (c + s * .1, .05)]).buffer(.045),
                  LineString([(c + s * length / 2, .5), (c + s * .3, .47)]).buffer(.05), LineString([(c + s * (length / 2 - .03), .05), (c + s * (length / 2 - .03), .5)]).buffer(.04)]
    solid = unary_union([*solid, sbox(c - .035, .05, c + .035, h - .2)]).intersection(sbox(0, 0, length, h))
    for s in (-1, 1):
        solid = solid.difference(disc(c + s * .27, .37, .045))
    return solid


def parapet(cx, far):
    m = cx.m
    a = np.radians(np.linspace(14, -194, 9))  # from the right-hand post round the back to the left-hand one
    P = np.column_stack([R_BACK * np.cos(a), BACK + R_BACK * np.sin(a)])[::-1]
    W = F(P[:, 0], 0, P[:, 1])[:, [0, 2]]
    for p, q in zip(W, W[1:]):
        f, length = Frame.edge(p, q, FLOOR + RIM - .02)
        if far:
            box(m, "stone", f, 0, length, 0, .5, -.06, .06, shade(STONE, .85), "fbt")
            continue
        for g in parts(carved(length)):
            rings = [np.array(r.coords)[:-1] for r in (g.exterior, *g.interiors)]
            rings = [r if (Polygon(r).exterior.is_ccw == (i == 0)) else r[::-1] for i, r in enumerate(rings)]
            fill(m, "stone", f, rings, .07, STONE)
            back = Frame(f(length, 0, 0), -f.t)
            fill(m, "stone", back, [np.column_stack([length - r[:, 0], r[:, 1]])[::-1] for r in rings], .07, shade(STONE, .9))
            for r in rings:
                reveal(m, "stone", f, r[::-1], .14, shade(STONE, .7), .07)
    if not far:  # fruit where two fields meet
        for t, n in P[1:-1]:
            c = Clay(.02)
            for x, y, z in ((-.07, 0, 0), (.07, 0, 0), (0, 0, .06), (0, 0, -.06), (0, .08, 0)):
                c.ball((x, y, z), .06)
            Q, V, soft = c.mesh(.035)
            m.add("stone", F(t + Q[..., 0], FLOOR + RIM + .58 + Q[..., 1], n + Q[..., 2]), soft[..., None] * np.array(STONE), N=F(V[..., 0], V[..., 1], V[..., 2]) - F.o)
    cx.solid(to_world(LineString(P).buffer(.08, cap_style=2)), FLOOR + RIM, FLOOR + RIM + .62)


def boys():
    """Both figures as one piece. f forward for the older boy (he looks at the younger one), y up from the bronze slab, s to his right."""
    c = Clay(.022)
    p = lambda f, y, s=0.0: np.array([f, y, s], float)  # noqa: E731
    # the older boy, 1.63 m
    for s, foot in ((.09, .13), (-.09, -.12)):
        c.limb(p(foot - .05, .035, s), p(foot + .15, .025, s), .042, .03).limb(p(foot - .03, .06, s), p(foot * .6 + .03, .46, s), .042, .058)
        c.limb(p(foot * .6 + .03, .46, s), p(0, .86, s * .85), .06, .088)
    c.limb(p(0, .88, .05), p(0, .88, -.05), .105, .105).limb(p(0, .92), p(-.01, 1.12), .108, .098)
    c.limb(p(-.005, 1.14, .05), p(-.02, 1.26, .07), .1, .085).limb(p(-.005, 1.14, -.05), p(-.02, 1.26, -.07), .1, .085)
    c.limb(p(-.02, 1.315, .13), p(-.02, 1.315, -.13), .055, .055).limb(p(-.015, 1.3), p(.035, 1.43), .05, .045)
    c.ball(p(.085, 1.49), (.08, .108, .072)).ball(p(.045, 1.55), (.115, .092, .1)).ball(p(-.03, 1.49), (.06, .08, .085)).ball(p(.17, 1.475), .016)
    c.limb(p(-.02, 1.3, .17), p(-.06, 1.08, .3), .05, .042).limb(p(-.06, 1.08, .3), p(.19, 1.02, .13), .04, .03).ball(p(.215, 1.02, .1), .042)  # right arm round the jar
    c.limb(p(-.02, 1.3, -.17), p(-.05, 1.04, -.22), .048, .04).limb(p(-.05, 1.04, -.22), p(-.09, .79, -.2), .037, .028).ball(p(-.1, .76, -.2), .038)  # left arm
    # the younger boy, about 1 m, one step lower, head bent back
    q = lambda f, y, s=0.0: p(.47 - f, y - .07, s - .02)  # noqa: E731  (forward for him = back to the older one)
    for s, foot in ((.06, .06), (-.06, -.09)):
        c.limb(q(foot - .03, .03, s), q(foot + .09, .025, s), .032, .024).limb(q(foot - .02, .05, s), q(foot * .5, .27, s), .032, .043).limb(q(foot * .5, .27, s), q(0, .47, s * .8), .045, .06)
    c.limb(q(0, .5, .025), q(0, .5, -.025), .08, .08).limb(q(0, .54), q(-.03, .72), .078, .075).limb(q(-.035, .755, .075), q(-.035, .755, -.075), .042, .042)
    c.limb(q(-.035, .77), q(-.05, .84), .038, .036).ball(q(-.05, .905), (.075, .085, .07)).ball(q(-.11, .895), (.075, .085, .088)).ball(q(-.01, .985), .014)
    for s in (-1, 1):
        c.limb(q(-.03, .75, s * .1), q(.06, .6, s * .15), .034, .028).limb(q(.06, .6, s * .15), q(.24, .52, s * .1), .027, .022).ball(q(.26, .52, s * .1), .027)
    return c


def turned(a, b, prof, seg, squash=1.0, wave=0.0, folds=0):
    """Triangles round the axis from a to b. prof: (share of the way, radius); squash: width across the axis; wave: folds or ribs."""
    a, b = np.array(a, float), np.array(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    side = np.array([0, 0, 1.0])
    e = np.cross(side, d)
    e /= np.linalg.norm(e)
    g = np.cross(d, e)
    k = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    R = [a + (b - a) * s + r * (1 + wave * s * np.cos(k * folds))[:, None] * (np.cos(k)[:, None] * e + squash * np.sin(k)[:, None] * g) for s, r in prof]
    j = (np.arange(seg) + 1) % seg
    return np.vstack([np.stack([A, A[j], B[j], A, B[j], B], 1).reshape(-1, 3, 3) for A, B in zip(R, R[1:])])


def bronze(m, far):
    y = FLOOR + TOP
    box(m, "trim", F, -.4, .4, y - .12, y - .07, -.4, .4, shade(BRONZE, .5), "flrbt")
    box(m, "trim", F, -.38, .12, y - .07, y, -.38, .38, shade(BRONZE, .6), "flrbt")  # the older boy stands one step higher
    P, V, soft = boys().mesh(.085 if far else .021)
    # he turns half to the right as seen from the crossing: forward = (t + n) / sqrt 2, his right = (-t + n) / sqrt 2
    k = np.sqrt(.5)
    turn = lambda A: (k * (A[..., 0] - A[..., 2]), A[..., 1], k * (A[..., 0] + A[..., 2]))  # noqa: E731
    t, h, n = turn(P)
    # rain washes the upper sides green and leaves dark runs below
    run = .5 + .5 * np.sin(P[..., 0] * 41 + 2 * np.sin(P[..., 2] * 37)) * np.cos(P[..., 2] * 29 + P[..., 1] * 3)
    dirt = np.clip(.55 * run + .3 - .45 * V[..., 1], 0, .8)[..., None]
    col = np.array(BRONZE) * (1 - dirt) + np.array(SOOT) * dirt
    a, b, c = turn(V)
    m.add("trim", F(t - .17, y + h, n - .17), col * soft[..., None], N=F(a, b, c) - F.o)
    seg = 8 if far else 24
    jar = [(0, .01), (.03, .06), (.18, .115), (.36, .13), (.55, .115), (.7, .06), (.8, .036), (.95, .042), (1, .056), (1, .03), (.9, .02)]
    pot = [(0, .02), (0, .062), (.05, .068), (.3, .11), (.5, .12), (.72, .1), (.88, .055), (.94, .05), (1, .066), (1, .02)]
    cloth = [(0, .02), (0, .132), (.12, .137), (.5, .143), (1, .154), (1, .128), (.6, .1)]
    small = [(0, .02), (0, .096), (.12, .1), (.5, .106), (1, .118), (1, .095), (.6, .07)]
    for A, B, prof, squash, wave, folds, c in (
            ((-.03, 1.21, .2), (.33, .95, .02), jar, 1, 0, 0, .8), ((-.36, .4, -.2), (-.1, .77, -.2), pot, 1, .06, 12, .9),
            ((.01, 1.0, 0), (.03, .64, 0), cloth, 1.36, .05, 7, .66), ((.47, .5, -.02), (.475, .27, -.02), small, 1.36, .05, 6, .66)):
        T = turned(A, B, prof, seg, squash, wave, folds)
        t, h, n = turn(T)
        m.add("trim", F(t - .17, y + h, n - .17), shade(BRONZE, c), crease=40)


def plinth(cx, far):
    m = cx.m
    box(m, "stone", F, -.44, .44, FLOOR, FLOOR + .5, -.44, .44, shade(GRANITE, .7), "flrbt")
    box(m, "stone", F, -.39, .39, FLOOR + .5, FLOOR + TOP - .12, -.39, .39, shade(GRANITE, .9), "flrbt")
    if not far:  # a sunk field with two small outlets at the front
        q = np.array([(-.3, .54), (.3, .54), (.3, .78), (-.3, .78)])
        fill(m, "stone", F.at(0, FLOOR), [q], .392, shade(GRANITE, .68))
        for t in (-.16, .16):
            box(m, "stone", F, t - .06, t + .06, FLOOR + .6, FLOOR + .72, .39, .43, shade(STONE, .9), "flrtd")
            tube(m, "trim", F(np.array([t, t]), FLOOR + .66, np.array([.42, .5])), .022, IRON, 6)
    cx.solid(to_world(sbox(-.44, -.44, .44, .44)), FLOOR, FLOOR + TOP + 1.6)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "neckereibrunnen", FLOOR + 3, FLOOR
    paving(m, far)
    basin(cx, far)
    plinth(cx, far)
    bronze(m, far)
    parapet(cx, far)
    for side in (-1, 1):
        bench(cx, side, far)
        post(cx, (side * END[0], END[1]), .42, 1.3, far, True)
        post(cx, (side * INNER[0], INNER[1]), .4, 1.24, far, False)
    court = to_world(forecourt(far))
    cx.solid(court, FLOOR - .7, FLOOR)
    cx.pads.append((unary_union([court, to_world(basin_plan(far))]).buffer(.05), lambda x, z: np.full(len(x), FLOOR - .04)))
    cx.replaced += ["DENW20AL00011pOp"]  # the plinth and the figures as a plain block
    # the invented fence round the school grounds runs through the forecourt; into_world.py can only take it out as a whole
    cx.notes = {"mapBarriersModelled": ["w760846103"]}
    return cx


NOTES = {"farDistance": 90}
CREDITS = """Neckereibrunnen at Königsallee and Bastionstraße. Own model, built in code (tools/bake/landmarks/neckereibrunnen.py).
Plan and ground: aerial photo DOP, building model LoD2 and terrain model DGM1 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Shapes, heights and colours after unpublished photos of the contributor (December 2026), looked at only; no photo is part of the model.
"""
