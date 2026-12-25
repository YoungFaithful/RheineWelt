"""Victoria-Turm north of the Ehrenhof (1998, 103 m), state of 2005: round glass tower, a second glass skin on its east side, clear glass
crown, and on the roof a long pointed sail of steel."""
import numpy as np
from city import WHITE, panes, revolve
from gap15 import curtain
from geom import Frame, box, flat, lin, quad, rings_of, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-6324.0, 0.0, -9518.5)
C = np.array([-6324.6, -9518.6])
BASE, CROWN, TOP = 37.6, 136.2, 141.0
FRAME, CLEAR, STEEL = lin("#4E5C60"), lin("#73908F"), lin("#7C8385")
TINTS = [lin(c) for c in ("#527075", "#4A686E", "#5B7A7E", "#456169", "#668486")]


def round_(r, n, a0=0.0, a1=360.0):
    k = np.radians(np.linspace(a0, a1, n + 1))
    return np.column_stack([C[0] + r * np.cos(k), C[1] - r * np.sin(k)])


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "victoria", 150, 38.0
    rng = np.random.default_rng(1998)
    main = Polygon(round_(16.4, 24 if far else 52)[:-1])
    ring = rings_of(main)[0]
    curtain(m, ring, BASE + 4.9, CROWN, 3.6, 2.0, rng, TINTS, FRAME, far, .32, bar=.5)
    curtain(m, ring, BASE, BASE + 4.9, 4.9, 2.0, rng, TINTS, FRAME, far, .85, (.6, 1.1), .3)
    skin = round_(17.5, 10 if far else 24, -105, 55)
    for a, b in zip(skin, skin[1:]):  # outer skin with the lifts behind it
        f, L = Frame.edge(a, b, 0)
        for y in np.arange(BASE + 4.9, CROWN - .5, 7.2 if far else 3.6):
            panes(m, a, b, y, min(y + (7.2 if far else 3.6), CROWN), 0, 3, rng, [shade(CLEAR, .9), shade(CLEAR, .75)], .12, (.2, .5))
            if not far:
                box(m, "trim", f, 0, L, y - .1, y + .1, 0, .06, FRAME, "f")
        if not far:
            box(m, "trim", f, -.04, .04, BASE + 4.9, CROWN, 0, .05, FRAME, "f")
    for q, s in ((skin[0], 1), (skin[-1], -1)):  # its two narrow ends
        d = (q - C) / np.hypot(*(q - C))
        p = C + d * 16.3
        for a, b in ((q, p), (p, q)):
            panes(m, a, b, BASE + 4.9, CROWN, 0, 3, rng, [shade(CLEAR, .7)], 0)
    lens = Polygon([*skin, *round_(16.3, 24, -105, 55)[::-1]])
    flat(m, "trim", lens.buffer(0), CROWN, FRAME)
    # clear crown, seen from both sides, and the round roof house inside
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        for p, q in ((a, b), (b, a)):
            panes(m, p, q, CROWN, TOP, 0, 9 if far else 1.0, rng, [CLEAR, shade(CLEAR, 1.12), shade(CLEAR, .92)], .5, (.1, .25))
    if not far:
        for y in (CROWN, 138.6, TOP - .1):
            revolve(m, "trim", (C[0], 0, C[1]), [(16.5, y - .06), (16.5, y + .08)], 52, FRAME)
    flat(m, "slate", main, CROWN + .1, shade(STEEL, .8))
    revolve(m, "trim", (C[0], 0, C[1]), [(11.6, CROWN), (11.6, 143.6), (11.9, 143.7), (11.9, 144.4)], 20 if far else 40, shade(CLEAR, .8))
    flat(m, "slate", Point(C).buffer(11.9, 10), 144.4, STEEL)
    # the sail: broad curved end to the south-west, long point to the north-east, slightly rising
    A, B = np.array([-6339.0, -9496.6]), np.array([-6311.5, -9539.5])
    f, L = Frame.edge(A, B, 0)
    t = np.linspace(0, 1, 5 if far else 13)
    w = 4.3 * (1 - t) ** .8 + .03
    y = 147.0 - 1.6 * np.sin(np.pi * t) + 2.6 * t ** 2
    bow = 1.2 * np.sin(np.pi * t)
    for i in range(len(t) - 1):
        a, b = i, i + 1
        for up in (1, 0):
            z = 0 if up else -.55
            q = [(t[a] * L, y[a] + z, bow[a] + w[a]), (t[b] * L, y[b] + z, bow[b] + w[b]), (t[b] * L, y[b] + z, bow[b] - w[b]), (t[a] * L, y[a] + z, bow[a] - w[a])]
            quad(m, "trim", f, *(q if up else q[::-1]), shade(STEEL, 1.0 if i % 2 else .82))
        for s in (1, -1):
            q = [(t[a] * L, y[a] - .55, bow[a] + s * w[a]), (t[b] * L, y[b] - .55, bow[b] + s * w[b]), (t[b] * L, y[b], bow[b] + s * w[b]), (t[a] * L, y[a], bow[a] + s * w[a])]
            quad(m, "trim", f, *(q if s > 0 else q[::-1]), shade(STEEL, .7))
    quad(m, "trim", f, (0, y[0] - .55, -w[0]), (0, y[0] - .55, w[0]), (0, y[0], w[0]), (0, y[0], -w[0]), STEEL)
    if not far:
        for u in (.25, .4, .55):
            for s in (-2, 2):
                tube(m, "trim", [f(u * L + s, 144.4, 0), f(u * L, 145.4, .8)], .12, STEEL, 4, caps=False)
    cx.solid(Polygon(round_(16.4, 16)[:-1]), BASE, TOP)
    cx.solid(lens.convex_hull.simplify(.3), BASE, CROWN)
    cx.replaced += ["DENW20AL0000pzTq"]
    return cx


_ = WHITE, skirt
NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """Victoria-Turm, state of 2005. Own model, built in code (tools/bake/landmarks/victoria_turm.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions, crown, sail and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/victoria-turm/CREDITS.txt); no photo is part of the model. Company signs are left out.
"""
