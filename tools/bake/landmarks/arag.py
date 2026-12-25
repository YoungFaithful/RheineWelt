"""ARAG tower at the Mörsenbroicher Ei (Foster and RKW, 2001, 125 m), state of 2005: two bulging glass fronts in four stacks of floors
between walls of blue-black ceramic, hollow narrow ends of dark glass, white canopy over the entrance hall."""
import numpy as np
from city import WHITE, lit_parts, panes, post
from geom import Frame, box, flat, lin, rect, rings_of, shade, skirt
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-4494.0, 0.0, -10917.0)
EAST = [(-4499.3, -10895.8), (-4491.7, -10902.2), (-4485.3, -10909.7), (-4479.4, -10917.6), (-4474.6, -10926.2)]
NORTH = [(-4469.5, -10935.6), (-4472.7, -10937.3), (-4476.0, -10939.4), (-4478.3, -10941.8), (-4480.7, -10944.8)]
WEST = [(-4488.8, -10937.6), (-4497.8, -10928.6), (-4502.3, -10923.2), (-4506.5, -10917.5), (-4512.0, -10909.3), (-4513.4, -10906.8)]
SOUTH = [(-4518.4, -10897.2), (-4512.6, -10894.1), (-4510.9, -10893.1), (-4506.9, -10888.4)]
CANOPY = [(-4499.7, -10893.9), (-4498.4, -10892.5), (-4494.5, -10893.7), (-4490.9, -10895.4), (-4487.5, -10897.3), (-4484.9, -10899.2), (-4481.9, -10901.8), (-4479.9, -10904.1),
          (-4476.5, -10908.9), (-4474.0, -10914.0), (-4472.3, -10920.1), (-4471.6, -10926.4), (-4473.2, -10927.4), (-4479.4, -10917.6), (-4485.3, -10909.7), (-4491.7, -10902.2)]
BASE, HALL, TOP = 35.0, 52.0, 161.0
STACKS = (52.6, 80.0, 107.7, 135.4, 161.6)
CERAMIC, FRAME, WHITE_ = lin("#262C38"), lin("#B4BCC0"), lin("#DADCDA")
TINTS = [lin(c) for c in ("#8295A0", "#76899A", "#93A3AB", "#6C808E", "#9DACB2")]
NIGHT = [lin(c) for c in ("#2E4348", "#283B41", "#374D52")]


def front(m, pts, inside, rng, far, d):
    """One of the bulging fronts: four stacks of floors, dark joints between them, hall glass below."""
    pts = np.array(pts)
    f, _ = Frame.edge(pts[0], pts[1], 0)
    if inside.contains(Point(f(1, 0, 1)[[0, 2]])):
        pts = pts[::-1]
    out = np.array([Frame.edge(a, b, 0)[0](0, 0, d)[[0, 2]] for a, b in zip(pts, pts[1:])] + [Frame.edge(pts[-2], pts[-1], 0)[0](np.hypot(*(pts[-1] - pts[-2])), 0, d)[[0, 2]]])

    def strip(line, y0, y1, row, wide, tints, frame, on, power, bar):
        for a, b in zip(line, line[1:]):
            curtain_wall(m, a, b, y0, y1, row, wide, rng, tints, frame, far, on, power, bar)
    strip(pts, 39.6 if d > .5 else BASE, HALL, 4.1, 2.4, NIGHT, shade(FRAME, .4), .8, (.4, .9), .2)
    for y0, y1 in zip(STACKS, STACKS[1:]):
        strip(out, y0, y1 - 1.1, (y1 - y0 - 1.1) / round((y1 - y0 - 1.1) / 3.5), 1.35, TINTS, FRAME, .3, (.3, 1.0), .3)
        strip(pts, y1 - 1.2, y1, 1.2, 9, [shade(CERAMIC, .7)], CERAMIC, 0, (0, .1), .1)
        for a, b in zip(out, out[1:]):
            g, L = Frame.edge(a, b, 0)
            box(m, "trim", g, 0, L, y1 - 1.25, y1 - 1.0, -d, .1, WHITE_, "ftd" if not far else "f")
            box(m, "trim", g, 0, L, y0 - .15, y0 + .1, -d, .1, WHITE_, "ftd" if not far else "f")
    for q, p, s in ((out[0], pts[0], 1), (out[-1], pts[-1], -1)):  # the two edges of the projecting glass skin
        a, b = (p, q) if s > 0 else (q, p)
        g, L = Frame.edge(a, b, 0)
        for y0, y1 in zip(STACKS, STACKS[1:]):
            rect(m, "trim", g, 0, L, y0, y1 - 1.0, 0, FRAME)


def curtain_wall(m, a, b, y0, y1, row, wide, rng, tints, frame, far, on, power, bar):
    f, L = Frame.edge(a, b, 0)
    n = max(1, int(round((y1 - y0) / row)))
    Y = np.linspace(y0, y1, n + 1)
    k = max(1, int(round(L / wide)))
    for i in range(n):
        panes(m, a, b, Y[i], Y[i + 1], 0, wide * 3 if far else wide, rng, tints, on, power, WHITE)
        if not far:
            rect(m, "trim", f, 0, L, Y[i] - bar / 2, Y[i] + bar / 2, .05, frame)
    if not far:
        for t in np.linspace(0, L, k + 1)[:-1]:
            rect(m, "trim", f, t - .035, t + .035, y0, y1, .04, frame)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "arag", 165, 39.0
    rng = np.random.default_rng(2001)
    body = Polygon([*EAST, *NORTH, *WEST, *SOUTH]).buffer(0)
    front(m, EAST, body, rng, far, .9)
    front(m, WEST, body, rng, far, .45)

    def wall(a, b, fn):
        f, L = Frame.edge(a, b, 0)
        if body.contains(Point(f(L / 2, 0, .2)[[0, 2]])):
            a, b = b, a
            f, L = Frame.edge(a, b, 0)
        fn(a, b, f, L)

    def ceramic(a, b, f, L):
        rect(m, "trim", f, 0, L, BASE, TOP, 0, CERAMIC)
        if not far:
            for y in np.arange(BASE + 4, TOP, 3.5):
                rect(m, "trim", f, 0, L, y, y + .05, .02, shade(CERAMIC, 1.9))
            for t in (0, L - .12):
                rect(m, "trim", f, t, t + .12, BASE, TOP, .02, shade(CERAMIC, 1.6))
    for a, b in ((SOUTH[-1], EAST[0]), (EAST[-1], NORTH[0]), (NORTH[-1], WEST[0]), (WEST[-1], SOUTH[0])):
        wall(a, b, ceramic)
    for line in (NORTH, SOUTH):  # hollow ends with stairs and lifts behind dark glass
        for a, b in zip(line, line[1:]):
            wall(a, b, lambda a, b, f, L: curtain_wall(m, a, b, BASE, TOP, 3.5, 1.5, rng, NIGHT, shade(FRAME, .35), far, .25, (.2, .6), .25))
    # roof: terrace behind a rim, glass houses along both fronts
    flat(m, "slate", body, 160.1 if not far else TOP, lin("#6F7376"))
    if not far:
        inner = body.buffer(-.35, join_style=2)
        for r in rings_of(inner):
            for a, b in zip(r, np.roll(r, -1, 0)):
                f, L = Frame.edge(b, a, 0)
                rect(m, "trim", f, 0, L, 160.0, TOP, 0, shade(CERAMIC, 1.3))
        flat(m, "trim", body.difference(inner), TOP, shade(CERAMIC, 1.3))
        q = Point(-4483.5, -10930).buffer(1.6, 2)
        skirt(m, "trim", q, 160.1, 162.6, FRAME)
        flat(m, "slate", q, 162.6, FRAME)
    # canopy: thin white crescent, lit from below
    c = Polygon(CANOPY)
    skirt(m, "trim", c, 51.6, 52.2, WHITE_)
    flat(m, "trim", c, 52.2, shade(WHITE_, .9))
    with lit_parts(m, WHITE, .35) as k:
        flat(k, "x", c, 51.6, shade(WHITE_, .8), up=False)
    if not far:
        for x, z in ((-4497.0, -10899.6), (-4490.4, -10905.6), (-4485.0, -10912.2), (-4480.3, -10919.0)):
            post(m, x + .7, z - .5, BASE, 51.6, .7, shade(WHITE_, .8), 8)
            cx.solid(Point(x + .7, z - .5).buffer(.35, 1), BASE, 51.6, top=False)
    cx.solid(body, BASE, TOP)
    cx.replaced += ["DENW20AL0000pBR5", "DENW20AL0000EAoX"]
    return cx


NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """ARAG tower, state of 2005. Own model, built in code (tools/bake/landmarks/arag.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/arag/CREDITS.txt); no photo is part of the model. The company sign is left out.
"""
