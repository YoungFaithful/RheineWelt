"""Stadttor, state of 2005: two glass office towers on a rhombus, a hall 56 m high between them that opens to both long sides, three
floors across the top. Outside a skin of glass, behind it the galleries of every floor with their brown edges."""
import numpy as np
from city import WHITE, lit_parts, panes, post
from geom import Frame, Mesh, box, fill, flat, lin, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon

ANCHOR = (-7354.0, 0.0, -7171.0)
# corners: north (sharp), east (blunt), south (sharp), west (blunt)
A, B, C, D = (np.array(p) for p in ((-7365.70, -7224.50), (-7329.11, -7167.37), (-7342.55, -7118.54), (-7379.14, -7175.75)))
BASE, DECK, HALL, TOP, ROOF = 35.6, 43.2, 99.2, 110.95, 115.75
H, HT = 3.5, 3.917  # storeys beside the hall, storeys across the top
OPEN = .61  # the hall's share of a long side, from the blunt corner on
P1, P2 = B + OPEN * (A - B), D + OPEN * (C - D)
WEST, EAST, ALL = [D, A, P1], [B, C, P2], [A, B, C, D]
EDGE, EDGE2, ALU, STEEL, ROOFC = lin("#5E4A40"), lin("#9BA3A3"), lin("#B4BBBB"), lin("#A9B6BA"), lin("#8E9294")
WOOD = lin("#A98E68")
# The Rheinufertunnel and its ramps run under the house: where a lane crosses the outline, half the width kept free along it, height
# from which on the foot may stand (inside the tunnel's roof, 4.3 m above the lane).
LANES = [((-7349.8, -7129.9), 5.6, 38.6), ((-7337.0, -7179.7), 5.4, 38.7), ((-7358.4, -7213.1), 4.0, 41.2), ((-7372.0, -7164.6), 4.0, 39.0),
         ((-7351.4, -7202.1), 6.0, 40.0), ((-7364.6, -7153.0), 6.0, 38.9), ((-7357.2, -7141.4), 6.0, 38.8), ((-7343.2, -7189.4), 6.0, 40.3)]
TINT = [lin(c) for c in ("#A9C0C4", "#B6CACC", "#97B0B5", "#C2D2D1", "#869FA5", "#DCE3E0")]
RAIL = [lin(c) for c in ("#C0D3D5", "#CCDCDC", "#B7CBCE")]


def edges(ring):
    """Sides of a plan ring as (left, right) seen from outside."""
    r = np.array(Polygon(ring).exterior.coords)[:-1]
    if Polygon(r).exterior.is_ccw:  # x east, z south: this turn has the outside on the wrong hand
        r = r[::-1]
    return [(r[i], r[(i + 1) % len(r)]) for i in range(len(r))]


def outward(ring):
    out = []
    mid = np.mean(ring, 0)
    for a, b in edges(ring):
        f = Frame.edge(a, b, 0)[0]
        q = f(0, 0, 1) - f(0, 0, 0)
        out.append((a, b) if np.dot([q[0], q[2]], (a + b) / 2 - mid) > 0 else (b, a))
    return out


def storeys(m, ring, y0, h, n, rng, far, on, hall=None):
    """n floors on a plan ring: galleries with brown edges, set-back rooms behind. hall: the side (point pair) that faces the hall."""
    poly = Polygon(ring)
    inner = np.array(poly.buffer(-1.05, join_style="mitre", mitre_limit=8).exterior.coords)[:-1]
    for i in range(n):
        y = y0 + i * h
        if far:
            skirt(m, "trim", poly.buffer(.03, join_style="mitre"), y - .1, y + .42, EDGE)
            for a, b in outward(ring):
                bright = hall is not None and {tuple(a), tuple(b)} == {tuple(hall[0]), tuple(hall[1])}
                panes(m, a, b, y + .42, y + h - .1, 0, 7.5, rng, TINT[:4], .85 if bright else on)
            continue
        skirt(m, "trim", poly, y - .12, y + .3, EDGE)
        skirt(m, "trim", poly.buffer(.05, join_style="mitre"), y + .3, y + .42, EDGE2)
        ring_ = poly.difference(Polygon(inner).buffer(-.02))
        with lit_parts(m, WHITE, .10 if hall is None else .16) as q:
            flat(q, "x", ring_, y - .12, lin("#C9C6BD"), up=False)
        flat(m, "trim", ring_, y + .36, lin("#8F8C86"))
        for a, b in outward(inner):
            f = Frame.edge(a, b, 0)[0]
            L = np.hypot(*(b - a))
            side = min(outward(ring), key=lambda e: LineString(e).distance(Point(a)) + LineString(e).distance(Point(b)))
            bright = hall is not None and {tuple(side[0]), tuple(side[1])} == {tuple(hall[0]), tuple(hall[1])}
            share = .85 if bright else on
            state = rng.bit_generator.state
            t = panes(m, a, b, y + .36, y + 1.2, 0, 1.45, rng, RAIL, share)
            rng.bit_generator.state = state  # the same rooms are lit above the rail
            panes(m, a, b, y + 1.2, y + h - .12, 0, 1.45, rng, TINT, share)
            V = []
            for x in t:
                V += [f(x - .05, y + .36, .05), f(x + .05, y + .36, .05), f(x + .05, y + h - .12, .05), f(x - .05, y + .36, .05), f(x + .05, y + h - .12, .05), f(x - .05, y + h - .12, .05)]
            m.add("trim", V, WOOD)
            rect(m, "trim", f, 0, L, y + 1.16, y + 1.24, .06, ALU)
        for a, b in outward(ring):  # rail of the gallery
            f = Frame.edge(a, b, 0)[0]
            rect(m, "trim", f, 0, np.hypot(*(b - a)), y + 1.35, y + 1.42, .02, ALU)


def skin(m, ring, y0, y1, step=2.9, skip=()):
    """Uprights of the outer glass skin."""
    for a, b in outward(ring):
        if any({tuple(a), tuple(b)} == {tuple(s[0]), tuple(s[1])} for s in skip):
            continue
        f, L = Frame.edge(a, b, 0)[0], np.hypot(*(b - a))
        for x in np.linspace(0, L, int(round(L / step)) + 1):
            box(m, "trim", f, x - .035, x + .035, y0, y1, -.1, .08, ALU, "flr")


def gate(m, a, b, far):
    """The hall's side towards the town: net of the glass wall with the opening, lattice columns, lift tower. a: blunt corner."""
    f = Frame.edge(a, b, 0)[0]
    L = float(np.hypot(*(b - a)))
    lo, hi, t0, t1 = DECK + 4.6, DECK + 21.8, 16.4, 32.2
    k = np.linspace(0, np.pi / 2, 2 if far else 5)
    r = 2.6
    hole = [(t0, lo), (t1, lo)] + [(t1 - r + r * np.cos(q), hi - r + r * np.sin(q)) for q in k] + [(t0 + r - r * np.sin(q), hi - r + r * np.cos(q)) for q in k]
    fill(m, "water", f, [np.array([(0, DECK), (L, DECK), (L, HALL), (0, HALL)]), np.array(hole)], -.02, lin("#7F9396"))
    inside = lambda x, y: t0 < x < t1 and lo < y < hi  # noqa: E731
    if not far:
        V = []
        bar = lambda x0, x1, y0, y1: V.extend([f(x0, y0, .03), f(x1, y0, .03), f(x1, y1, .03), f(x0, y0, .03), f(x1, y1, .03), f(x0, y1, .03)])  # noqa: E731
        for x in np.arange(0, L + .1, L / 14):
            for u, v in ((DECK, lo), (hi, HALL)) if t0 < x < t1 else ((DECK, HALL),):
                bar(x - .03, x + .03, u, v)
        for i, y in enumerate(np.arange(DECK + H, HALL, H / 2)):
            for u, v in ((0, t0), (t1, L)) if lo < y < hi else ((0, L),):
                bar(u, v, y - (.05 if i % 2 else .03), y + (.05 if i % 2 else .03))
        m.add("trim", V, ALU)
        for y in (DECK + 15.6, DECK + 26, DECK + 36.4, DECK + 46.8):  # wind girders behind the glass
            for u, v in ((0, t0), (t1, L)) if inside(20, y) else ((0, L),):
                tube(m, "trim", [f(u, y, -.5), f(v, y, -.5)], .11, STEEL, 5)
    with lit_parts(m, WHITE, lambda h: .34 + .25 * np.exp(-(h - DECK) / 14)) as q:
        seg = 5 if far else 10
        cols = [(7.9, -2.6), (17.9, -2.6), (13.2, -10.5)]
        for t, n in cols:
            tube(q, "x", [f(t, DECK, n), f(t, HALL, n)], .52, STEEL, seg, caps=False)
        nodes = [DECK + 10.4 * i for i in range(6)]
        nodes[-1] = HALL - 2.5
        for i, (u, v) in enumerate(zip(nodes, nodes[1:])):
            for j, (c0, c1) in enumerate(((cols[0], cols[1]), (cols[1], cols[2]), (cols[2], cols[0]))):
                if far and j:
                    continue
                tube(q, "x", [f(c0[0], v, c0[1]), f(c1[0], u, c1[1])], .40, STEEL, seg, caps=False)
                if not far or i % 2:
                    tube(q, "x", [f(c0[0], v, c0[1]), f(c1[0], v, c1[1])], .36, STEEL, seg, caps=False)
        for t in (19.4, 24.6):  # lift tower with its landings
            for n in (-11.5, -8.0):
                post(q, *f(t, 0, n)[[0, 2]], DECK, HALL, .5 if far else .3, STEEL, 4)
        for i in range(0, 16, 4 if far else 1):
            y = DECK + H * i
            box(q, "x", f, 18.4, 25.6, y - .15, y + .15, -13.5, -7.4, lin("#C4CACA"), "flrtdb")
            if not far:
                for y1 in (y + .55, y + 1.05):
                    rect(q, "x", f, 18.4, 25.6, y1, y1 + .06, -7.4, ALU)
        if not far:
            for t, y in ((20.6, 31.5), (22.9, 17.2), (20.6, 48.0)):
                box(q, "x", f, t - .9, t + .9, DECK + y, DECK + y + 2.6, -10.6, -8.6, lin("#E3E8E6"), "flrtd")


def foot(a, b):
    """The outline's side a-b in stretches (from, to, lower edge): lifted over the tunnel lanes."""
    L = float(np.hypot(*(b - a)))
    d = (b - a) / L
    cuts = []
    for p, half, y in LANES:
        q = np.array(p) - a
        if abs(q[0] * d[1] - q[1] * d[0]) < .5 and -half < q @ d < L + half:
            cuts.append((max(q @ d - half, 0), min(q @ d + half, L), y))
    t = sorted({0.0, L, *(c[0] for c in cuts), *(c[1] for c in cuts)})
    return [(u, v, max([c[2] for c in cuts if c[0] < (u + v) / 2 < c[1]], default=BASE)) for u, v in zip(t, t[1:]) if v - u > .05]


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "tor", ROOF + 5, BASE
    rng = np.random.default_rng(1998)
    whole = Polygon(ALL)
    # foot: the storeys below the deck, dark glass between piers
    skirt(m, "trim", whole, DECK - .75, DECK - .1, EDGE2)
    low = Mesh()
    for a, b in outward(ALL):
        f, d = Frame.edge(a, b, 0)[0], (b - a) / np.hypot(*(b - a))
        for u, v, y0 in foot(a, b):
            y1 = y0 + (1.6 if y0 == BASE else .5)
            rect(low, "x", f, u, v, y0, DECK - 1, 0, STEEL)
            rect(m, "stone", f, u, v, y0, y1, 0, lin("#77756F"))
            t = panes(m, a + d * u, a + d * v, y1, DECK - .75, 0, 9 if far else 2.9, rng, [lin("#3B4649"), lin("#48555A"), lin("#5C6A6E")], .45)
            if not far:
                for x in t:
                    box(m, "trim", f, u + x - .06, u + x + .06, y1, DECK - .75, 0, .08, ALU, "flr")
    storeys(m, WEST, DECK, H, 16, rng, far, .15, (D, P1))
    storeys(m, EAST, DECK, H, 16, rng, far, .15, (B, P2))
    storeys(m, ALL, HALL, HT, 3, rng, far, .4)
    skirt(m, "trim", whole.buffer(.04, join_style="mitre"), TOP - .12, TOP + .35, EDGE2)
    if not far:
        skin(m, WEST, DECK, HALL, skip=((D, P1),))
        skin(m, EAST, DECK, HALL, skip=((B, P2),))
        skin(m, ALL, HALL, TOP)
        for a, b in outward(ALL):  # glass rail on the roof's edge
            f, L = Frame.edge(a, b, 0)[0], np.hypot(*(b - a))
            for y in (TOP + .8, TOP + 1.25):
                tube(m, "trim", [f(0, y, -.1), f(L, y, -.1)], .03, ALU, 4)
    with lit_parts(m, WHITE, .75) as q:  # the hall's ceiling and floor
        flat(q, "x", Polygon([B, P1, D, P2]), HALL - .12, lin("#A9AFAE"), up=False)
    with lit_parts(m, WHITE, .5) as q:
        flat(q, "x", Polygon([B, P1, D, P2]), DECK + .02, lin("#8C8880"))
    gate(m, B, P1, far)
    gate(m, D, P2, far)
    # roof: louvred box, stepped back from the long sides
    flat(m, "stone", whole, TOP + .3, lin("#7C7E7C"))
    u = lambda p, q: A + p * (B - A) + q * (D - A)  # noqa: E731
    cap = Polygon([u(.05, .12), u(.95, .12), u(.95, .92), u(.05, .92)])
    if far:
        skirt(m, "trim", cap, TOP, ROOF, ROOFC)
    else:
        for i in range(8):
            y = TOP + .3 + i * (ROOF - TOP - .3) / 8
            skirt(m, "trim", cap.buffer(-.10 if i % 2 else 0, join_style="mitre"), y, y + (ROOF - TOP - .3) / 8 + .01, shade(ROOFC, .72 if i % 2 else 1.0))
        r2 = np.random.default_rng(5)
        for i in range(16):  # aerials above the blunt east corner and the south end
            p = u(.70 + .22 * r2.random(), .16 + .1 * r2.random()) if i < 11 else u(.1 + .1 * r2.random(), .7 + .15 * r2.random())
            h = r2.uniform(1.8, 4.2)
            post(m, *p, ROOF, ROOF + h, .1, shade(STEEL, .5), 4)
            if i % 2:
                post(m, *p, ROOF + h * .55, ROOF + h, .32, lin("#D5D7D5"), 6)
        f = Frame((u(.80, .14)[0], ROOF + 2.0, u(.80, .14)[1]), (B - A)[[0, 0, 1]] * [1, 0, 1] / -np.hypot(*(B - A)))
        k = np.linspace(0, 2 * np.pi, 17)[:-1]
        fill(m, "trim", f, [np.column_stack([1.2 * np.cos(k), 1.2 * np.sin(k)])], .1, lin("#D9DBD8"))
    flat(m, "stone", cap, ROOF, lin("#6F716F"))
    cx.col += [q[0] for v in low.b.values() for q in v]
    cx.solid(whole, DECK - 1, TOP)
    cx.solid(cap, TOP, ROOF)
    cx.replaced += ["DENW20AL0000iBSl", "DENWAT01D000A93E"]
    return cx


NOTES = {"farDistance": 500, "skyline": True}
CREDITS = """Stadttor, state of 2005. Own model, built in code (tools/bake/landmarks/stadttor.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/stadttor/CREDITS.txt); no photo is part of the model.
"""
