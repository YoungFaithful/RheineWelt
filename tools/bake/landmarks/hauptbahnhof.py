"""Main railway station, front building to Konrad-Adenauer-Platz (1936), state of 2005: dark clinker, tower with two clock faces,
large window over the entrance, long canopies. Behind it the plain wings; the platform roofs stay the city's own."""
import numpy as np
from city import WARM, WHITE, lit, lit_parts, name
from geom import Frame, box, fill, flat, lin, rect, roof, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Polygon

ANCHOR = (-5150.0, 0.0, -7625.0)
O, U, V = np.array([-5148.8, -7629.4]), np.array([-.6340, .7733]), np.array([-.7733, -.6340])  # along the front to the south-west, outward
BASE, TOP = 36.4, 51.4
BRICK, BRICK2, STONE, WHITE_, PANE, SLAB, DARK, ROOF = lin("#604A40"), lin("#4E3C34"), lin("#B3A78D"), lin("#D5D3CA"), lin("#39444A"), lin("#A9A598"), lin("#22201F"), lin("#5D5D5A")
TOWER = (42.0, 51.6, -9.3, 1.2)
at = lambda t, d: O + t * U + d * V  # noqa: E731
P = lambda t0, t1, d0, d1: Polygon([at(*q) for q in ((t0, d0), (t1, d0), (t1, d1), (t0, d1))])  # noqa: E731


def edge(a, b):
    return Frame.edge(at(*a), at(*b), 0)


def window(m, f, t, y0, y1, w, on, far, rows=2, off=0.0):
    m.add("glass", f([t - w / 2, t + w / 2, t + w / 2, t - w / 2, t + w / 2, t - w / 2], [y0, y0, y1, y0, y1, y1], off + .03), PANE, uv=lit(6, WARM, -on))
    if far:
        return
    for x in (-w / 2, 0, w / 2):
        rect(m, "trim", f, t + x - .05, t + x + .05, y0, y1, off + .05, WHITE_)
    for y in np.linspace(y0, y1, rows + 1):
        rect(m, "trim", f, t - w / 2 - .05, t + w / 2 + .05, y - .05, y + .05, off + .05, WHITE_)


def pair(m, f, t, lamp, far):
    """Two windows one over the other in one stone frame, a brick field between them."""
    if not far:
        rect(m, "stone", f, t - .85, t + .85, 40.7, 47.3, .02, STONE)
        rect(m, "clinker", f, t - .6, t + .6, 43.2, 44.8, .03, BRICK2)
        rect(m, "clinker", f, t - .22, t + .22, 48.6, 49.2, .03, BRICK2)
    for y0, y1 in ((40.9, 43.2), (44.8, 47.1)):
        window(m, f, t, y0, y1, 1.2, lamp(), far)


def clock(m, f, t, y, r, far):
    """White strokes on the brick, lit at night; the hands stand still."""
    with lit_parts(m, WHITE, 1.6) as q:
        for i in range(12 if far else 60):
            a = np.radians(i * (30 if far else 6))
            big = far or i % 5 == 0
            d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * (.17 if big else .06)
            c = np.array([t, y])
            fill(q, "x", f, [np.array([c + d * (r - (.55 if big else .3)) + s, c + d * (r - (.55 if big else .3)) - s, c + d * r - s, c + d * r + s])], .06, WHITE_)
        for a, l, w in ((np.radians(292), r * .55, .16), (np.radians(210), r * .82, .1)):
            d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * w
            fill(q, "x", f, [np.array([(t, y) - d * .4 + s, (t, y) - d * .4 - s, (t, y) + d * l - s * .6, (t, y) + d * l + s * .6])], .1, WHITE_)


def tower(cx, far, rng):
    m = cx.m
    t0, t1, d0, d1 = TOWER
    top = 77.2
    for a, b, face in (((t0, d1), (t1, d1), "n"), ((t1, d1), (t1, d0), "w"), ((t1, d0), (t0, d0), "s"), ((t0, d0), (t0, d1), "e")):
        f, L = edge(a, b)
        rect(m, "clinker", f, 0, L, BASE, top, 0, BRICK)
        c = L / 2
        for t in np.linspace(-.36, .36, 6) * L:
            if not far:
                rect(m, "stone", f, c + t - .42, c + t + .42, 68.3, 73.8, .03, STONE)
            m.add("glass", f(c + t + np.array([-.26, .26, .26, -.26, .26, -.26]), [68.5, 68.5, 73.6, 68.5, 73.6, 73.6], .05), DARK, uv=lit(6, WARM, -.5))
        clock(m, f, c, 63.9, 2.35, far)
        if far:
            continue
        for y in (56.6, 51.5):
            for s in ((0,) if face in "ns" else (-.38, .38)):
                rect(m, "stone", f, c + s - .16, c + s + .16, y, y + 1.8, .03, STONE)
                rect(m, "trim", f, c + s - .08, c + s + .08, y + .1, y + 1.7, .05, DARK)
        if face in "nw":
            y0 = 41.6 if face == "n" else 38.2
            rect(m, "stone", f, c - .85, c + .85, y0 - .2, 48.6, .03, STONE)
            window(m, f, c, y0, 48.4, 1.1, .9, far, 10, .02)
    q = P(t0, t1, d0, d1)
    skirt(m, "stone", q.buffer(.45, join_style=2), top, top + .35, STONE)
    flat(m, "stone", q.buffer(.45, join_style=2), top, STONE, up=False)
    roof(m, q.buffer(.45, join_style=2), [(0, top + .35, "slate", ROOF), (4.8, top + 1.0, "slate", ROOF), (5.0, top + 1.0, "slate", ROOF)])
    o = q.centroid
    tube(m, "trim", [(o.x, top + .9, o.y), (o.x, top + 4.2, o.y)], .05, DARK, 4)
    cx.solid(q, BASE, top + .4)


def canopy(cx, t0, t1, d0, d1, y, posts=()):
    m = cx.m
    f = edge((t0, d0), (t1, d0))[0]
    box(m, "stone", f, 0, t1 - t0, y, y + .4, 0, d1 - d0, SLAB, "flrt")
    with lit_parts(m, WARM, .9) as q:
        flat(q, "x", P(t0, t1, d0, d1), y, shade(SLAB, .9), up=False)
    cx.solid(P(t0, t1, d0, d1), y, y + .4, top=False)


def block(cx, ring, top, far, faces):
    """Brick body; faces: {edge number: function(frame, length)}."""
    m = cx.m
    for i, (a, b) in enumerate(zip(ring, ring[1:] + ring[:1])):
        f, L = edge(a, b)
        rect(m, "clinker", f, 0, L, BASE, top, 0, BRICK)
        if not far:
            rect(m, "stone", f, 0, L, BASE, 37.7, .04, shade(STONE, .7))
        if i in faces:
            faces[i](f, L)
    q = Polygon([at(*p) for p in ring])
    skirt(m, "stone", q.buffer(.3, join_style=2), top, top + .3, STONE)
    flat(m, "stone", q.buffer(.3, join_style=2), top, STONE, up=False)
    flat(m, "slate", q.buffer(.3, join_style=2), top + .3, ROOF)
    cx.solid(q, BASE, top + .3)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "hauptbahnhof", 80, 37.0
    rng = np.random.default_rng(1936)
    lamp = lambda: rng.uniform(.4, 1.0) if rng.random() < .35 else .03  # noqa: E731

    def shops(f, a, b, n):
        for i in range(n):
            w = (b - a) / n
            m.add("glass", f([a + (i + .12) * w, a + (i + .88) * w, a + (i + .88) * w, a + (i + .12) * w, a + (i + .88) * w, a + (i + .12) * w], [37.7, 37.7, 39.7, 37.7, 39.7, 39.7], .06),
                  shade(PANE, 1.3), uv=lit(6, WARM, -rng.uniform(.7, 1.8)))

    def hall(f, L):  # t runs like the axis of the front
        for t in np.arange(3, L - .5, 3.98):
            pair(m, f, t, lamp, far)
        shops(f, 1.5, L - .8, 5 if far else 20)

    def entrance(f, L):  # runs from t = -35.4 to 0.4
        x = lambda t: t + 35.4  # noqa: E731
        a, b = x(-27.8), x(-10.6)
        with lit_parts(m, WARM, .45) as q:
            box(q, "x", f, a - .5, b + .5, 42.0, 49.2, 0, .18, STONE, "flrtd")
        n, w = 9, (b - a) / 9
        for i in range(n):
            c = a + (i + .5) * w
            window(m, f, c, 42.5, 48.7, w - .4, rng.uniform(1.2, 1.7), far, 6, .19)
            if not far and i:
                box(m, "stone", f, a + i * w - .14, a + i * w + .14, 42.2, 49.0, .18, .5, STONE, "flr")
        for t in (x(-33.0), x(-3.0)):
            pair(m, f, t, lamp, far)
        # doors, name board and lit wall under the canopy
        m.add("glass", f([a, b, b, a, b, a], [37.1, 37.1, 40.0, 37.1, 40.0, 40.0], .1), shade(PANE, 1.2), uv=lit(6, WARM, -2.2))
        if not far:
            for t in np.linspace(a, b, 13):
                box(m, "trim", f, t - .07, t + .07, 37.0, 40.0, .1, .2, DARK, "flr")
            box(m, "trim", f, a, b, 40.0, 41.15, .1, .3, DARK, "flrtd")
        name(m, f, (a + b) / 2, 40.25, .33, "HAUPTBAHNHOF", .62, WHITE_, 2.0)

    def north(f, L):
        for t in np.arange(2.4, L - 1, 3.95):
            pair(m, f, t, lamp, far)
        shops(f, 1, L - 1, 4 if far else 8)

    def wing(f, L):  # south-west wing: three rows
        for t in np.linspace(1.6, L - 1.6, 5 if far else 10):
            for y0, y1 in ((41.7, 42.8), (44.0, 45.9), (47.3, 49.2)):
                window(m, f, t, y0, y1, 1.25, lamp(), far)
        shops(f, 1, L - 1, 3 if far else 8)

    def side(f, L):
        for t in np.arange(2.5, L - 1, 5.0 if far else 2.5):
            for y0, y1 in ((44.0, 45.9), (47.3, 49.2)):
                window(m, f, t, y0, y1, 1.25, lamp(), far)
    # the order of every ring: front first, then round
    block(cx, [(0.4, 0), (42.0, 0), (42.0, -20.8), (0.4, -20.8)], 51.3, far, {0: hall})
    block(cx, [(-35.4, 1.8), (.4, 1.8), (.4, -20.8), (-4.3, -20.8), (-4.3, -33.0), (-35.4, -33.0)], 51.6, far, {0: entrance})
    up = P(-30.4, -6.0, -32.4, -.6)
    skirt(m, "clinker", up, 51.6, 54.6, BRICK)
    skirt(m, "stone", up.buffer(.25, join_style=2), 54.6, 54.9, STONE)
    flat(m, "slate", up.buffer(.25, join_style=2), 54.9, ROOF)
    block(cx, [(-66.7, 0), (-35.4, 0), (-35.4, -12.0), (-66.7, -12.0)], 51.3, far, {0: north})
    block(cx, [(-85.3, 1.6), (-66.7, 1.6), (-66.7, -12.0), (-85.3, -12.0)], 54.3, far, {0: north, 3: side})
    # rear wing round the northern court, plain
    block(cx, [(-81.9, -12.0), (-72.0, -12.0), (-72.0, -25.0), (-35.4, -25.0), (-35.4, -33.5), (-81.9, -33.5)], 51.2, far, {4: side, 5: side})
    block(cx, [(51.6, -9.3), (75.1, -9.3), (75.1, -36.0), (62.0, -36.0), (62.0, -20.6), (51.6, -20.6)], 51.0, far, {0: wing, 1: side})
    low = [(75.1, -9.3), (98.8, -9.3), (98.8, -28.0), (75.1, -28.0)]
    f, L = edge(low[0], low[1])
    block(cx, low, 42.6, far, {})
    shops(f, 1, L - 1, 3 if far else 7)
    tower(cx, far, rng)
    canopy(cx, -36.6, 1.2, 1.8, 6.0, 41.2)
    canopy(cx, 42.4, 50.6, 1.2, 5.0, 40.9)
    canopy(cx, 51.7, 98.8, -9.3, -6.4, 40.8)
    cx.replaced += ["DENW20AL0000sG7t", "DENW20AL0000sG6q", "DENW20AL0000sG6G", "DENW20AL00017PKK"]
    cx.replaced += ["DENW20AL0000sG6p", "DENW20AL0000DedN"]  # the old tower, and the parapet that stood as a wall before the shop windows
    return cx


NOTES = {"farDistance": 380, "skyline": True}
CREDITS = """Main railway station (front building and tower), state of 2005. Own model, built in code (tools/bake/landmarks/hauptbahnhof.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Windows, clock, canopies and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/hauptbahnhof/CREDITS.txt); no photo is part of the model. The railway company's sign is left out; the name over the doors is written in plain capitals.
"""
