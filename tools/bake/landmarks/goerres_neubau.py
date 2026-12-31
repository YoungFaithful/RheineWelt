"""Görres-Gymnasium, the newer school building on Breite Straße with the glass stair house that ties it to the old one, DRAFT.

Plan and roof heights from the state building model (LoD2). The yard side was measured in unpublished photos of June 2005 and 2020, whose
cameras were solved on corners of the plan; the street side in photos of December 2026. Heights are metres above sea level.
The old building is a landmark of its own (goerres.py); its southern gable wall closes the stair house to the north. NOTES["guessed"] lists what is a guess."""
import numpy as np
from geom import Frame, Op, box, fill, flat, lathe, lin, railing, rect, reveal, shade, skirt, tube
from house_fronts import courses, front, pane
from schloss import Ctx
from shapely.geometry import Polygon

ANCHOR = (-6215.0, 0.0, -7753.0)
FOOT, STREET, YARD = 35.4, 36.55, 36.92
FLOOR, TOP, ROOF, TERRACE = 40.1, 61.5, 62.8, 58.5  # gallery floor, plaster of the yard side, flat roof, plaster of the street side
JOINT, PLANT = 57.55, 61.8  # glass stair house, dark box on it
ROWS = ((44.76, 47.0), (48.16, 50.4), (51.56, 53.8), (54.94, 57.2), (58.42, 60.5))
PLASTER, STONE, COLUMN = lin("#D3C4A4"), lin("#C2B395"), lin("#DDD2B8")
METAL, STEEL, BOX, CAP, GREEN, CONCRETE, SHUTTER = lin("#3B3E43"), lin("#5C6063"), lin("#33373D"), lin("#C9CBC8"), lin("#6F6B4E"), lin("#9A9994"), lin("#A3A6A6")
PANEL = lin("#63686B")
PANES, CURTAIN, INSIDE = (lin("#2B3740"), lin("#34434D"), lin("#26323B")), lin("#3A5C66"), lin("#1E2326")

A, B = (-6207.3, -7739.1), (-6206.4, -7756.6)  # yard side, from south to north
TIP = (-6203.9, -7756.5)  # outer edge of the wall slab
C, D = (-6225.8, -7757.7), (-6226.7, -7740.2)  # Breite Straße, from north to south
E, F = (-6223.3, -7757.6), (-6224.2, -7740.0)  # the same, top storey
G = (-6203.4, -7765.6)  # glass of the stair house, yard: TIP to G
H = [(-6204.0, -7765.7), (-6203.9, -7766.68)]  # corner at the old building
J, K = (-6219.8, -7766.6), (-6220.3, -7757.4)  # glass of the stair house, street
SPLIT = -7764.2  # north of it the roof of the stair house is glass
LEDGE = 41.45  # thin dark ledge between stone slabs and plaster


def edge(a, b):
    return Frame.edge(np.array(a, float), np.array(b, float), 0)


def plan(f, pts):
    return Polygon([tuple(f(t, 0, n)[[0, 2]]) for t, n in pts])


def window(m, f, o, rng, far):
    """Metal window: shutter box on top, one pane, a low bar, a thin sill."""
    col, glow = shade(PANES[rng.integers(3)], rng.uniform(.85, 1.15)), rng.uniform(.4, .9) if rng.random() < .3 else .04
    if far:
        return pane(m, f, o.ring(), .03, col, glow)
    d, a, b = .2, o.t - o.w / 2, o.t + o.w / 2
    pane(m, f, o.ring(), -d, col, glow)
    reveal(m, "trim", f, o.ring(), d, METAL)
    box(m, "trim", f, a, b, o.y1 - .22, o.y1, -d, -.04, METAL, "fd")
    for x in (a, b - .07):
        box(m, "trim", f, x, x + .07, o.y0, o.y1 - .22, -d, -d + .07, METAL, "flr")
    for y in (o.y0, o.y0 + .3, o.y1 - .29):
        box(m, "trim", f, a, b, y, y + .06, -d, -d + .07, METAL, "ftd")
    box(m, "trim", f, a - .04, b + .04, o.y0 - .06, o.y0, 0, .07, METAL, "ftdlr")


def curtain(m, f, t0, t1, xs, ys, rng, col, bar=.07, n=0.0, on=.35):
    """Glass front between posts xs and rails ys, one pane per field of a storey."""
    if m.far:
        return pane(m, f, [(t0, ys[0]), (t1, ys[0]), (t1, ys[-1]), (t0, ys[-1])], n, col, .15)
    x = [t0, *xs, t1]
    for y0, y1 in zip(ys, ys[1:]):
        lit = rng.uniform(.25, .7) if rng.random() < on else .05
        for a, b in zip(x, x[1:]):
            pane(m, f, [(a, y0), (b, y0), (b, y1), (a, y1)], n, shade(col, rng.uniform(.9, 1.1)), lit)
    for t in x:
        t = min(max(t, t0 + bar / 2), t1 - bar / 2)
        box(m, "trim", f, t - bar / 2, t + bar / 2, ys[0], ys[-1], n, n + .1, METAL, "flr")
    for y in ys:
        box(m, "trim", f, t0, t1, y - bar / 2, y + bar / 2, n, n + .08, METAL, "ftd")


def niche(m, f, o, deep, side, floor, ceiling):
    """Sides, ceiling and floor of a deep opening; the back is left to the caller."""
    a, b = o.t - o.w / 2, o.t + o.w / 2
    for g in (Frame(f(a, 0, 0), -f.n), Frame(f(b, 0, -deep), f.n)):
        rect(m, "render", g, 0, deep, o.y0, o.y1, 0, side)
    p = plan(f, [(a, 0), (b, 0), (b, -deep), (a, -deep)])
    flat(m, "render", p, o.y0, floor)
    flat(m, "render", p, o.y1, ceiling, up=False)


# ================================================================== yard
def yard_front(cx, rng):
    m, far = cx.m, cx.m.far
    f, L = edge(A, B)
    ops = [Op(1.56 + 2.09 * i, 1.0, a, b) for a, b in ROWS for i in range(8)]
    gallery, hall = Op(8.8, 15.0, FLOOR, 43.44), Op(8.95, 16.1, YARD, 39.25)
    front(m, "render", f, 0, L, FOOT, TOP, [*ops, gallery, hall], PLASTER, far)
    for o in ops:
        window(m, f, o, rng, far)
    # dark attic a little behind the plaster
    flat(m, "trim", plan(f, [(0, 0), (L, 0), (L, -.3), (0, -.3)]), TOP, METAL)
    rect(m, "trim", f, 0, L, TOP, ROOF - .15, -.3, BOX)
    if far:
        rect(m, "render", f, 1.3, 16.3, FLOOR, 43.44, .03, shade(PLASTER, .5))
        rect(m, "trim", f, .9, 17.0, YARD, 39.25, .03, INSIDE)
        return
    for t in np.linspace(0, L, 18):
        box(m, "trim", f, max(t - .03, 0), min(t + .03, L), TOP, ROOF - .15, -.3, -.24, STEEL, "flr")
    # gallery: four bays between three columns, doors in the back wall
    niche(m, f, gallery, 2.5, shade(PLASTER, .95), CONCRETE, shade(PLASTER, 1.05))
    back = f.at(0, 0, -2.5)
    doors = [Op(t, w, FLOOR + .01, 42.2) for t, w in ((2.6, 1.2), (6.77, 1.3), (10.98, 1.3), (15.17, 1.2))]
    fill(m, "render", back, [np.array([(1.3, FLOOR), (16.3, FLOOR), (16.3, 43.44), (1.3, 43.44)]), *[o.ring()[::-1] for o in doors]], 0, shade(PLASTER, .97))
    for o in doors:
        pane(m, back, o.ring(), -.12, PANES[0], .3)
        reveal(m, "trim", back, o.ring(), .12, METAL)
        for t in (o.t - o.w / 2, o.t - .04, o.t + o.w / 2 - .08):
            box(m, "trim", back, t, t + .08, o.y0, o.y1, -.12, -.05, METAL, "flr")
        for y in (o.y0, o.y1 - .1):
            box(m, "trim", back, o.t - o.w / 2, o.t + o.w / 2, y, y + .1, -.12, -.05, METAL, "ftd")
    # hall on the ground, open to the yard, glass at its back
    niche(m, f, hall, 3.4, shade(PLASTER, .9), CONCRETE, shade(PLASTER, .9))
    curtain(m, f.at(0, 0, -3.4), .9, 17.0, np.linspace(.9, 17.0, 11)[1:-1], [YARD, 38.9, 39.25], rng, INSIDE, on=1)
    for t in (4.72, 8.9, 13.12):
        x, _, z = f(t, 0, -.36)
        for y0, y1 in ((YARD, 39.25), (FLOOR, 43.44)):
            lathe(m, "render", (x, 0, z), [(.235, y0), (.235, y1)], COLUMN, 16)


def slab(cx, rng):
    """Free-standing wall at the end of the yard side, with a tall slot near its top."""
    m = cx.m
    f, L = edge(B, TIP)
    top, d = 62.9, .45
    ring = np.array([(0, 41.5), (L, 41.5), (L, top), (0, top)])
    slot = Op(.45, .68, 58.0, 62.5)
    r = Frame(f(L, 0, -d), -f.t)
    fill(m, "render", f, [ring, slot.ring()[::-1]], 0, PLASTER)
    fill(m, "render", r, [ring, Op(L - .45, .68, 58.0, 62.5).ring()[::-1]], 0, PLASTER)
    reveal(m, "render", f, slot.ring(), d, shade(PLASTER, .97))
    rect(m, "render", Frame(f(L, 0, 0), -f.n), 0, d, 41.5, top, 0, PLASTER)
    rect(m, "render", Frame(f(0, 0, -d), f.n), 0, d, TOP, top, 0, PLASTER)
    box(m, "trim", f, 0, L + .04, top, top + .05, -d - .04, .04, METAL, "ftdlrb")
    box(m, "stone", f, 0, L + .05, FOOT, 41.45, -d - .05, .05, STONE, "frb")
    box(m, "trim", f, 0, L + .08, 41.45, 41.55, -d - .08, .08, METAL, "ftdrb")
    cx.solid(plan(f, [(0, .05), (L, .05), (L, -d), (0, -d)]), FOOT, top)


def walk(cx, rng):
    """Steel gallery in front of the yard side and the open stairs down into the yard."""
    m, far = cx.m, cx.m.far
    f, L = edge(A, B)
    rim = [(.3, 0), (.3, 2.3), (3.75, 2.3), (3.75, 1.25), (5.2, 1.05), (7, .92), (9, .86), (11, .87), (12.7, .97), (14.1, 1.3), (15.5, 1.8), (L, 2.6)]
    p = plan(f, [*rim, (L, 0)])
    skirt(m, "trim", p, 39.55, FLOOR + .03, STEEL)
    flat(m, "render", p, FLOOR + .03, CONCRETE)
    flat(m, "trim", p, 39.55, shade(STEEL, .7), up=False)
    cx.solid(p, 39.55, FLOOR + .03)
    t0, t1, n0, step, rise = 1.4, 3.7, 2.3, .27, (FLOOR - YARD) / 20
    half, rest = 10 * step, 1.15
    prof = [(n0, FLOOR), (n0 + half, FLOOR - 10 * rise), (n0 + half + rest, FLOOR - 10 * rise), (n0 + 2 * half + rest, YARD)]  # (away from the wall, height)
    for (a, ya), (b, yb) in zip(prof, prof[1:]):
        cx.solid(plan(f, [(t0, a), (t0, b), (t1, b), (t1, a)]), YARD - .3, (ya + yb) / 2)
        if far:
            P = [f(t0, ya, a), f(t0, yb, b), f(t1, yb, b), f(t1, ya, a)]
            m.add("trim", [P[0], P[1], P[2], P[0], P[2], P[3]], STEEL)
    if far:
        return
    at = lambda t, n: tuple(f(t, 0, n)[[0, 2]])  # noqa: E731
    pts = [at(*q) for q in rim]
    railing(m, [pts[0], pts[1], at(t0, n0)], FLOOR + .03, 1.15, STEEL)
    railing(m, [at(t1, n0), *pts[2:]], FLOOR + .03, 1.15, STEEL)
    for k in range(20):  # treads
        n = n0 + k * step + (rest if k >= 10 else 0)
        y = FLOOR - (k + 1) * rise
        box(m, "trim", f, t0, t1, y - .05, y, n, n + step + .02, shade(STEEL, 1.5), "ftdb")
    n = n0 + half
    box(m, "trim", f, t0, t1, prof[1][1] - .05, prof[1][1], n - .02, n + rest, shade(STEEL, 1.5), "ftdb")
    for t in (t0, t1):
        for (a, ya), (b, yb) in zip(prof, prof[1:]):
            g = Frame(f(t, 0, 0), f.n)
            for s, fr in ((1, g.at(0, 0, .05)), (-1, Frame(g(0, 0, -.05), -g.t))):  # stringer
                q = [(a, ya - .3), (b, yb - .3), (b, yb + .06), (a, ya + .06)]
                fill(m, "trim", fr, [np.array(q) if s == 1 else np.array(q)[::-1] * (-1, 1)], 0, STEEL)
            P = [g(a, ya + .06, .05), g(b, yb + .06, .05), g(b, yb + .06, -.05), g(a, ya + .06, -.05)]
            m.add("trim", [P[0], P[1], P[2], P[0], P[2], P[3]], STEEL)
            for h in (.98, .55, .3):
                tube(m, "trim", [f(t, ya + h, a), f(t, yb + h, b)], .026 if h > .9 else .014, shade(STEEL, 1.7 if h > .9 else 1.0))
            for s in np.linspace(0, 1, 4):
                n, y = a + (b - a) * s, ya + (yb - ya) * s
                tube(m, "trim", [f(t, y, n), f(t, y + .98, n)], .02, STEEL)
        for n in (n0 + half + .08, n0 + half + rest - .08):
            tube(m, "trim", [f(t, YARD - .2, n), f(t, prof[1][1] - .25, n)], .05, STEEL)
    for t in (.4, 3.65):
        tube(m, "trim", [f(t, YARD - .2, 2.2), f(t, 39.56, 2.2)], .06, STEEL)
    box(m, "stone", f, 3.9, 6.3, YARD - .3, YARD + .95, 1.85, 2.1, CONCRETE, "flrtb")


# ================================================================== street, ends and roof
def slabs(m, f, t0, t1, ops, rng):
    """Smooth slabs of stone below the dark ledge, joint over joint."""
    y = (STREET, 37.53, 38.52, 39.5, 40.55, LEDGE)
    for a, b in zip(y, y[1:]):
        courses(m, f, t0, t1, a, b, ops, STONE, rng, False, 1.1, 2, .04, .02, spread=.04)


def street_front(cx, rng):
    """Breite Straße: four rows of windows over wide openings, the top storey stands back."""
    m, far = cx.m, cx.m.far
    f, L = edge(C, D)
    ops = [Op(1.35 + 2.155 * i, 1.0, a, b) for a, b in ROWS[:4] for i in range(8)]
    low, high = ([Op(2.43 + 4.31 * i, 3.1, a, b) for i in range(4)] for a, b in ((STREET + .15, 39.5), (40.6, 44.0)))
    front(m, "render", f, 0, L, FOOT, TERRACE, [*ops, *low, *high], PLASTER, far)
    for o in ops:
        window(m, f, o, rng, far)
    n = .03 if far else -.3
    for o in (*low, *high):
        if not far:
            reveal(m, "render", f, o.ring(), .3, shade(PLASTER, .95))
    for o in low[:3]:  # large panes, the hall and the yard behind them
        curtain(m, f, o.t - o.w / 2, o.t + o.w / 2, (), [o.y0, o.y1], rng, PANES[1], n=n)
    o = low[3]  # roller shutter
    rect(m, "trim", f, o.t - o.w / 2, o.t + o.w / 2, o.y0, o.y1, n, SHUTTER)
    for o in high:
        a, b = o.t - o.w / 2, o.t + o.w / 2
        curtain(m, f, a, b, (a + o.w / 3, b - o.w / 3), [o.y0, 41.6, o.y1 - .25], rng, PANES[1], n=n)
        if not far:
            box(m, "trim", f, a, b, o.y1 - .25, o.y1, n, -.04, METAL, "fd")
            box(m, "trim", f, a - .04, b + .04, o.y0 - .06, o.y0, 0, .07, METAL, "ftdlr")
    if not far:
        for y in np.arange(STREET + .4, 39.4, .25):
            box(m, "trim", f, low[3].t - 1.55, low[3].t + 1.55, y, y + .03, n, n + .02, shade(SHUTTER, .7), "ftd")
        slabs(m, f, 0, L, [*low, *high], rng)
        for a, b in zip([0, *[o.t + 1.55 for o in high]], [*[o.t - 1.55 for o in high], L]):
            box(m, "trim", f, a, b, LEDGE, LEDGE + .1, 0, .1, METAL, "ftdlr")
        for t in (.75, 17.0):  # downpipes
            tube(m, "trim", [f(t, STREET, .1), f(t, TERRACE - .3, .1)], .05, STEEL)
    g, w = edge(E, F)
    flat(m, "trim", Polygon([C, D, F, E]), TERRACE - .35, CONCRETE)
    if not far:  # inside of the parapet and its cap
        rect(m, "render", Frame(f(L, 0, -.25), -f.t), 0, L, TERRACE - .35, TERRACE, 0, shade(PLASTER, .95))
        box(m, "trim", f, 0, L, TERRACE, TERRACE + .05, -.28, .04, METAL, "ftdlrb")
    rect(m, "trim", g, 0, w, TERRACE - .35, ROOF - .3, 0, BOX)
    curtain(m, g, .5, w - .3, np.linspace(.5, w - .3, 9)[1:-1], [TERRACE - .1, 61.3], rng, PANES[2], n=.04)
    railing(m, [E, F], ROOF, .9, STEEL, .5, 2.0)


def body(cx, rng):
    """End walls and the planted flat roof."""
    m = cx.m
    g, w = edge(B, C)
    s = np.hypot(E[0] - C[0], E[1] - C[1])
    door = Op(w - 5.5 + 2.75, 3.28, STREET + .1, 39.5)  # way in from the street, beside the glass
    front(m, "render", g, 0, w, FOOT, TERRACE, [door], PLASTER, m.far)
    rect(m, "render", g, 0, w - s, TERRACE, ROOF - .3, 0, PLASTER)
    a, b = door.t - door.w / 2, door.t + door.w / 2
    curtain(m, g, a, b, (a + .5, door.t, b - .5), [door.y0, 38.75, door.y1], rng, INSIDE, n=.03 if m.far else -.25, on=1)
    if not m.far:
        reveal(m, "render", g, door.ring(), .25, shade(PLASTER, .9))
        slabs(m, g, w - 5.5, w, [door], rng)
        box(m, "trim", g, w - 5.45, w + .1, LEDGE, LEDGE + .1, 0, .1, METAL, "ftdlr")
    g, w = edge(D, A)
    rect(m, "render", g, 0, s, FOOT, TERRACE, 0, PLASTER)
    rect(m, "render", g, s, w, FOOT, ROOF - .3, 0, PLASTER)
    f, L = edge(A, B)
    a, b = (tuple(f(t, 0, -.3)[[0, 2]]) for t in (0, L))
    top = Polygon([a, b, E, F])
    inner = top.buffer(-.35, join_style=2)
    rim = top.difference(inner)
    skirt(m, "trim", rim, ROOF - .3, ROOF, CAP)
    flat(m, "trim", rim, ROOF, CAP)
    flat(m, "render", inner, ROOF - .25, GREEN)
    # solids: the hall under the gallery stays open
    low = Polygon([tuple(f(t, 0, -3.4)[[0, 2]]) for t in (0, L)] + [C, D])
    cx.solid(low, FOOT, 39.3)
    cx.solid(Polygon([A, B, C, D]), 39.3, TERRACE)
    cx.solid(top, TERRACE, ROOF)


def louvres(m, f, t0, t1, y0, y1):
    for y in np.linspace(y0, y1, 5)[1:-1]:
        box(m, "trim", f, t0, t1, y - .06, y + .06, .02, .14, STEEL, "ftd")


def entrance(m, f, t, w, y0, y1):
    """Portal of grey metal that stands out of the glass, double door with a transom."""
    a, b = t - w / 2, t + w / 2
    for q in ((a, a + .15, y0, y1), (b - .15, b, y0, y1), (a + .15, b - .15, y1 - .2, y1)):
        box(m, "trim", f, *q, 0, 1.0, PANEL, "flrtd")
    for t0, t1 in ((a + .15, t), (t, b - .15)):
        for v0, v1 in ((y0, y0 + 2.3), (y0 + 2.3, y1 - .2)):
            box(m, "trim", f, t0, t1, v0, v1, .1, .2, METAL, "f")
            pane(m, f, [(t0 + .1, v0 + .1), (t1 - .1, v0 + .1), (t1 - .1, v1 - .08), (t0 + .1, v1 - .08)], .21, INSIDE, .5)


def stair_house(cx, rng):
    """Glass between the two buildings, with a set-back glass storey on its roof."""
    m, far = cx.m, cx.m.far
    f, L = edge(TIP, G)
    a = .5  # behind the wall slab
    ys = [YARD, 39.6, 41.03, 44.82, 48.16, 51.45, 54.75, 55.35, 55.95, 56.57, JOINT]
    xs = a + 1.22 * np.arange(1, 7)
    e = 8.35  # from here a closed panel up to the old building
    curtain(m, f, a, e, xs, ys, rng, CURTAIN)
    rect(m, "trim", f, e, L, YARD, JOINT, .02, shade(PANEL, 1.4))
    if not far:
        louvres(m, f, a, e, 55.35, 56.57)
        entrance(m, f, a + 1.22 * 3, 2.44, YARD, 39.6)
    for p, q in ((G, H[0]), (H[0], H[1])):
        g, w = edge(p, q)
        rect(m, "trim", g, 0, w, FOOT, JOINT, 0, METAL)
    rect(m, "stone", f, 0, L, FOOT, YARD, 0, CONCRETE)
    g, w = edge(J, K)
    rect(m, "trim", g, 0, .6, STREET, JOINT, .02, PANEL)
    curtain(m, g, .6, w, np.linspace(.6, w, 7)[1:-1], [STREET, 39.9, 41.0, 44.82, 48.16, 51.45, 55.4, 56.6, JOINT], rng, CURTAIN)
    if not far:
        louvres(m, g, .6, w, 39.9, 41.0)
        louvres(m, g, .6, w, 55.4, 56.6)
        entrance(m, g, (.6 + w) / 2, 2.4, STREET, 39.9)
    rect(m, "stone", g, 0, w, FOOT, STREET, 0, CONCRETE)
    # roof: glass along the old building, the box on the other side
    x0, x1 = -6219.3, -6206.6
    ring = Polygon([TIP, G, *H, (-6207.0, -7766.9), (-6207.0, -7766.0), J, K, B])
    glass = ring.intersection(Polygon([(-6230, SPLIT), (-6200, SPLIT), (-6200, -7770), (-6230, -7770)]))
    z = lambda x: -7756.6 - .057 * (-6206.4 - x)  # noqa: E731  wall of the main building
    plant = Polygon([(x0, z(x0) - .02), (x1, z(x1) - .02), (x1, SPLIT), (x0, SPLIT)])
    flat(m, "trim", glass, JOINT, lin("#7E98A6"))
    flat(m, "trim", ring.difference(glass).difference(plant), JOINT, STEEL)
    for p, q in (((x1, z(x1)), (x1, SPLIT)), ((x1, SPLIT), (x0, SPLIT)), ((x0, SPLIT), (x0, z(x0)))):
        h, v = edge(p, q)
        curtain(m, h, 0, v, np.linspace(0, v, max(2, round(v / 1.65)) + 1)[1:-1], [JOINT, 61.0], rng, CURTAIN, .1)
        rect(m, "trim", h, 0, v, 61.0, PLANT, .12, BOX)
    flat(m, "trim", plant, PLANT, shade(METAL, 1.3))
    if not far:
        for h, w0, w1 in ((f, 0, L), (g, 0, w)):
            box(m, "trim", h, w0, w1, JOINT, JOINT + .08, -.12, .1, METAL, "ftdlrb")
        for x in np.arange(-6218.5, -6204.5, 1.6):
            box(m, "trim", Frame((x, 0, SPLIT), (1, 0, 0)), -.04, .04, JOINT, JOINT + .06, -2.6, 0, METAL, "flrt")
        r = Frame((0, 0, SPLIT), (1, 0, 0))
        box(m, "trim", r, -6214.6, -6210.4, PLANT, 62.7, 1.6, 3.7, CAP, "flrtb")
        for x in (-6218.9, -6216.9):
            box(m, "trim", r, x, x + 1.5, PLANT, PLANT + .2, 3.0, 5.0, CAP, "flrtb")
    cx.solid(ring, FOOT, JOINT)
    cx.solid(plant, JOINT, PLANT)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.base = YARD
    rng = np.random.default_rng(2005)
    for go, eave in ((yard_front, TOP), (slab, 62.9), (walk, FLOOR), (street_front, TERRACE), (body, ROOF), (stair_house, JOINT)):
        m.group, m.eave = go.__name__, eave
        go(cx, rng)
    cx.replaced += ["DENW20AL0000K5Y6", "DENW20AL0000K5Y7"]
    return cx


NOTES = {"farDistance": 350,
         "guessed": ["depth of the gallery (2.5 m) and of the hall under it (3.4 m)", "boxes on the roof of the stair house, from the city model", "inside of the stair house left out"]}
CREDITS = """Görres-Gymnasium, newer building on Breite Straße, Düsseldorf. Own model, built in code (tools/bake/landmarks/goerres_neubau.py).
Plan and roof heights: building model LoD2 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Roofs: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at only.
Street and yard side: photos by the contributor of 2020 and 31 December 2026 and photos taken in June 2005, looked at only, not published.
"""
