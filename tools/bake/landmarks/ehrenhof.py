"""Ehrenhof (1926), state of 2005: the art museum round its court with the pool, the forum building beside the gardens, the open stone halls
between them. Brown brick, stone bands, flat copper eaves."""
import numpy as np
from city import WARM, ball, lit, lit_parts
from geom import Frame, box, flat, lin, quad, rect, rings_of, shade, skirt
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon, box as sbox
from tonhalle import figure

ANCHOR = (-6505.0, 0.0, -9250.0)
BASE = 33.4
BRICK, BRICK2, STONE, STONE2, COPPER, PANE, WHITE_, SHUT, DARK, ROOF, BRONZE = (lin(c) for c in ("#64463B", "#523A32", "#A89C86", "#8D8373", "#7E9C96", "#39464D", "#DCDAD2", "#8C8980", "#222425", "#73736F", "#4F7466"))
WEST = [(-6551.8, -9249.3), (-6514.5, -9248.2), (-6514.1, -9263.2), (-6535.3, -9263.8), (-6533.0, -9367.4), (-6470.2, -9365.8), (-6469.7, -9380.8), (-6548.2, -9382.9), (-6549.4, -9327.0), (-6550.3, -9304.6)]
EAST = [(-6470.6, -9247.2), (-6449.4, -9247.4), (-6446.3, -9379.8), (-6469.7, -9380.8), (-6470.2, -9365.8), (-6468.3, -9365.8), (-6470.6, -9262.1)]
GATE_S = [(-6491.8, -9262.7), (-6492.2, -9247.7), (-6470.6, -9247.2), (-6470.6, -9262.1)]
# service roads through the gates: line, half width kept open
WAYS = [([(-6479.5, -9264.0), (-6479.7, -9254.4), (-6479.9, -9246.0)], 2.2), ([(-6476.6, -9383.0), (-6476.8, -9373.6), (-6477.0, -9364.0)], 2.2), ([(-6471.7, -9383.0), (-6471.9, -9373.4), (-6472.2, -9364.0)], 1.15), ([(-6471.9, -9373.4), (-6476.8, -9373.6)], 1.3)]
CLEAR = 41.3


def pane(m, f, t0, t1, y0, y1, n, on, far, bars=True):
    m.add("glass", f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), PANE, uv=lit(6, WARM, -on))
    if far or not bars:
        return
    c = (t0 + t1) / 2
    for x in (t0 + .05, c, t1 - .05):
        rect(m, "trim", f, x - .05, x + .05, y0, y1, n + .02, WHITE_)
    for y in (y0 + .05, (y0 + y1) / 2, y1 - .05):
        rect(m, "trim", f, t0, t1, y - .05, y + .05, n + .02, WHITE_)


def strip(m, f, t0, t1, y0, y1, step, wide, rng, far, shut=.5):
    """Stone band with windows, some of them behind closed shutters."""
    box(m, "stone", f, t0, t1, y0 - .25, y1 + .25, 0, .1, STONE, "flrtd" if not far else "f")
    if not far:
        box(m, "stone", f, t0 - .1, t1 + .1, y1 + .2, y1 + .36, 0, .22, STONE2, "flrtd")
        box(m, "stone", f, t0 - .1, t1 + .1, y0 - .36, y0 - .2, 0, .22, STONE2, "flrtd")
    n = max(1, int((t1 - t0) / step))
    w = (t1 - t0) / n
    for i in range(n):
        c = t0 + (i + .5) * w
        if rng.random() < shut:
            rect(m, "trim", f, c - wide / 2, c + wide / 2, y0, y1, .13, shade(SHUT, rng.uniform(.8, 1.05)))
        else:
            pane(m, f, c - wide / 2, c + wide / 2, y0, y1, .13, rng.uniform(.4, 1.0) if rng.random() < .4 else .03, far)


def eaves(m, poly, y, out=.8, h=.32):
    q = poly.buffer(out, join_style=2)
    skirt(m, "slate", q, y, y + h, COPPER)
    flat(m, "stone", q, y, STONE2, up=False)
    flat(m, "slate", q, y + h, ROOF)


def body(cx, poly, top, plinth, front, out=.8):
    """Brick walls with a stone foot; front(frame, length, facing) adds the windows of every long wall. Facing: n, e, s, w."""
    m = cx.m
    for r in rings_of(poly):
        for a, b in zip(r, np.roll(r, -1, 0)):
            f, L = Frame.edge(a, b, 0)
            rect(m, "brick", f, 0, L, BASE, top, 0, BRICK)
            if not m.far:
                box(m, "stone", f, 0, L, BASE, plinth, 0, .08, STONE2, "ft")
            elif L > 8:
                rect(m, "stone", f, 0, L, BASE, plinth, .08, STONE2)
            face = ("e" if f.n[0] > 0 else "w") if abs(f.n[0]) > abs(f.n[2]) else ("s" if f.n[2] > 0 else "n")
            if L > 8:
                front(f, L, face)
    eaves(m, poly, top, out)
    cx.solid(poly, BASE, top + .3)


def sheds(m, x0, x1, z0, z1, y, step):
    """Row of saw-tooth skylights."""
    n = int((z1 - z0) / step)
    for i in range(n):
        a, b = z0 + i * step, z0 + (i + .8) * step
        f = Frame((x0, 0, b), (1, 0, 0))
        rect(m, "trim", f, 0, x1 - x0, y, y + 1.2, 0, PANE)
        quad(m, "slate", f, (x1 - x0, y, a - b), (0, y, a - b), (0, y + 1.2, 0), (x1 - x0, y + 1.2, 0), ROOF)
        m.add("slate", [(x0, y, a), (x0, y, b), (x0, y + 1.2, b)], ROOF)
        m.add("slate", [(x1, y, a), (x1, y + 1.2, b), (x1, y, b)], ROOF)


def gated(poly, cx, top):
    """Opens the gates in a body: roof of the passage and its lit ceiling, walls to both sides come with the cut plan."""
    free = [LineString(p).buffer(w, cap_style=2, join_style=2) for p, w in WAYS]
    cut = free[0].union(free[1]).union(free[2]).union(free[3])
    return poly.difference(cut), cut.intersection(poly)


def over(cx, hole, top):
    """The storey above a gate."""
    m = cx.m
    if hole.is_empty:
        return
    for q in getattr(hole, "geoms", [hole]):
        q = q.convex_hull
        skirt(m, "brick", q.buffer(.02), CLEAR, top, BRICK)
        with lit_parts(m, WARM, .5) as s:
            flat(s, "x", q, CLEAR, STONE2, up=False)
        cx.solid(q, CLEAR, top, top=False)


def hall(cx, x0, x1, z0, z1, top, far):
    """Open stone hall: corner walls, two square pillars on every side, flat roof."""
    m = cx.m
    q = sbox(x0, z0, x1, z1)
    for a, b in (((x0, z1), (x1, z1)), ((x1, z1), (x1, z0)), ((x1, z0), (x0, z0)), ((x0, z0), (x0, z1))):
        f, L = Frame.edge(a, b, 0)
        for t0, t1 in ((0, 1.5), (L * .4 - .45, L * .4 + .45), (L * .6 - .45, L * .6 + .45), (L - 1.5, L)):
            box(m, "stone", f, t0, t1, BASE, top - 1.8, -.9, 0, STONE, "flrb")
            cx.solid(Polygon([f(t, 0, n)[[0, 2]] for t, n in ((t0, -.9), (t1, -.9), (t1, 0), (t0, 0))]), BASE, top - 1.8, top=False)
        rect(m, "stone", f, 0, L, top - 1.8, top, 0, STONE)
        if not far:
            box(m, "stone", f, 0, L, top - .3, top, 0, .2, STONE2, "ftdlr")
    with lit_parts(m, WARM, .5) as s:
        flat(s, "x", q, top - 1.8, STONE, up=False)
    flat(m, "slate", q, top, ROOF)
    cx.solid(q, top - 1.8, top)


def museum(cx, far, rng):
    m = cx.m
    long_ = lambda f, a, b: (strip(m, f, a, b, 44.7, 47.7, 2.7, 1.75, rng, far), strip(m, f, a, b, 39.7, 41.8, 3.9, 1.8, rng, far, .15))  # noqa: E731

    def west(f, L, face):
        if face == "e" and L > 60:  # to the court: the middle belongs to the entrance
            long_(f, 1.5, 29.5)
            long_(f, 74.5, L - 1.5)
        elif L > 12:
            long_(f, 1.5, L - 1.5)
    q, hole = gated(Polygon(WEST), cx, 53.2)
    for g in getattr(q, "geoms", [q]):
        if g.area > 20:
            body(cx, g, 53.2, 38.6, west)
        elif g.area > 1:
            skirt(m, "brick", g, BASE, 53.2, BRICK)
            cx.solid(g, BASE, 53.2, top=False)
    over(cx, hole, 53.2)
    # entrance of the west wing: two blocks, between them the stone portal
    for z0, z1 in ((-9310.5, -9294.3), (-9337.0, -9320.8)):
        b = sbox(-6535.0, z0, -6528.9, z1)

        def front(f, L, face):
            if face == "e":
                strip(m, f, .8, L - .8, 45.4, 48.9, 2.9, 2.2, rng, far)
                box(m, "stone", f, 1.4, L - 2.6, BASE, 43.3, 0, .55, STONE, "flrt")
                for i in range(4):
                    pane(m, f, 2.4 + i * 3.0, 4.2 + i * 3.0, 39.4, 41.9, .58, rng.uniform(.3, .9), far)
        body(cx, b, 53.9, 38.4, front, 1.1)
    raised = sbox(-6549.5, -9330, -6530.2, -9301.5)
    skirt(m, "brick", raised, 53, 55.3, BRICK)
    eaves(m, raised, 55.3, .7)
    f, L = Frame.edge((-6530.2, -9310.5), (-6530.2, -9320.8), 0)
    rect(m, "brick", f, 0, L, BASE, 55.3, 0, BRICK2)
    with lit_parts(m, WARM, .2) as s:
        for i in range(2 if far else 5):
            d = i * (.45 if not far else 1.4)
            box(s, "x", f, .75 + d, L - .75 - d, BASE, 52.0 - d * 1.1, 0, .75 - .14 * i, shade(STONE, 1 - .05 * i), "flrt")
    pane(m, f, 3.6, L - 3.6, 38.2, 42.6, .78, 1.6, far, False)
    if not far:
        pane(m, f, 3.9, L - 3.9, 44.2, 48.0, .78, .5, far)
    for i in range(6):
        box(m, "stone", f, .4 - i * .1, L - .4 + i * .1, BASE, 38.0 - i * .27, 0, 1.6 + i * .42, STONE, "flrt")
    for z in (-9309.0, -9322.4):  # the two bronze women beside the steps
        g = Frame((-6525.6, 0, z), (0, 0, -1))
        box(m, "stone", g, -.5, .5, BASE, 38.3, -.5, .5, shade(BRONZE, 1.1), "flrbt")
        figure(m, g, [((-.12, .1, 0), (-.14, 1.0, 0), .11, .15), ((.14, .1, .1), (.14, 1.0, 0), .1, .15), ((0, 1.0, 0), (0, 1.75, 0), .2, .26), ((0, 2.15, .02), .16), ((-.27, 1.75, 0), (-.4, 1.3, .1), .09, .07), ((-.4, 1.3, .1), (-.1, 1.5, .3), .07, .05),
                      ((.27, 1.75, 0), (.42, 2.05, .05), .09, .07), ((.42, 2.05, .05), (.12, 2.3, .1), .07, .05)], BRONZE, .16 if far else .08, 38.3)
        cx.solid(Point(-6525.6, z).buffer(.6, 1), BASE, 40, top=False)

    def east(f, L, face):
        if face == "w" and L > 60:  # to the court; frame runs south
            for a, b in ((2, 40), (64.5, L - 2)):
                strip(m, f, a, b, 44.0, 47.6, 2.8, 1.7, rng, far, .7)
                strip(m, f, a, b, 40.0, 42.0, 5.6, 1.8, rng, far, .2)
        elif L > 12:
            long_(f, 1.5, L - 1.5)
    q, hole = gated(Polygon(EAST), cx, 52.8)
    g = max(getattr(q, "geoms", [q]), key=lambda g: g.area)
    body(cx, g, 52.8, 40.0, east)
    q, hole = gated(Polygon(GATE_S), cx, 49.8)
    for g in getattr(q, "geoms", [q]):
        body(cx, g, 49.8, 40.2, lambda f, L, face: None, .1)
    over(cx, hole, 49.8)
    eaves(m, Polygon(GATE_S), 49.8, .6)
    f, L = Frame.edge(GATE_S[1], GATE_S[2], 0)
    strip(m, f, 1.2, L - 1.2, 44.9, 47.9, 2.7, 1.75, rng, far)
    f, L = Frame.edge(GATE_S[3], GATE_S[0], 0)
    strip(m, f, 1.2, L - 1.2, 44.9, 47.9, 2.7, 1.75, rng, far)
    sheds(m, -6549.0, -6537.0, -9300.5, -9251.5, 53.5, 3.9)
    sheds(m, -6547.5, -6535.5, -9381.0, -9331.0, 53.5, 3.9)
    lantern = Polygon([(-6466.0, -9252.5), (-6453.5, -9252.2), (-6451.0, -9375.5), (-6463.2, -9375.8)])
    skirt(m, "trim", lantern, 53.0, 55.9, lin("#8E918F"))
    flat(m, "slate", lantern, 55.9, ROOF)
    # stone porch of the east wing
    f, L = Frame.edge((-6476.3, -9321.8), (-6476.3, -9306.3), 0)
    top = 56.2
    porch = sbox(-6476.3, -9321.8, -6466.0, -9306.3)
    with lit_parts(m, WARM, .2) as s:
        rect(s, "x", f, 0, L, 49.8, top - .9, 0, STONE)
        for t in (0, 5.0, 9.3, 14.3):
            box(s, "x", f, t, t + 1.2, BASE, 49.8, -1.4, 0, STONE, "flr")
    for r in rings_of(porch):
        for a, b in zip(r, np.roll(r, -1, 0)):
            g, W = Frame.edge(a, b, 0)
            if g.n[0] > -.5:
                rect(m, "stone", g, 0, W, BASE, top - .9, 0, STONE)
    eaves(m, porch, top - .9, .5, .9)
    rect(m, "stone", f, 0, L, BASE, 49.8, -1.4, STONE2)
    for a, b in ((1.6, 4.6), (6.6, 8.9), (10.9, 13.9)):
        rect(m, "trim", f, a, b, 38.0, 48.6, -1.36, DARK)
    pane(m, f, 6.7, 8.8, 37.6, 41.2, -1.3, 2.0, far, False)
    pane(m, f, 6.6, 8.9, 46.0, 48.2, -1.3, .8, far)
    for i in range(4):
        box(m, "stone", f, -.3, L + .3, BASE, 37.5 - .3 * i, -1.4, .3 + .4 * i, STONE, "flrt")
    ball(m, (-6460.0, 54.2, -9313.9), 5.2, COPPER, None, 0, 10 if far else 20, 8)
    cx.solid(porch, BASE, top)
    # the pool in the court
    o = Point(-6501.7, -9315.3)
    for r0, r1, y in ((11.1, 11.9, 36.75),):
        skirt(m, "stone", o.buffer(r1, 8), 35, y, STONE2)
        edge = o.buffer(r1, 8).difference(o.buffer(r0, 8))
        flat(m, "stone", edge, y, STONE)
        for g in rings_of(edge)[1:]:
            skirt(m, "stone", Polygon(g).buffer(0).exterior.buffer(.02), 35.8, y, STONE2) if not far else None
        cx.solid(edge, 35, y)
    flat(m, "water", o.buffer(11.1, 8), 36.35, lin("#6F7B66"))
    skirt(m, "stone", o.buffer(.8, 3), 36, 36.75, STONE2)
    flat(m, "stone", o.buffer(.8, 3), 36.75, STONE2)


def forum(cx, far, rng):
    m = cx.m

    def side(f, L, face):
        if L > 20 and face in "ew":
            strip(m, f, 2.0, L - 1.5, 40.9, 42.9, 1.95, 1.35, rng, far, .1)
    for ring, top in (([(-6531.4, -9094.3), (-6532.2, -9069.6), (-6545.8, -9071.4), (-6545.2, -9094.7)], 43.7), ([(-6529.0, -9181.0), (-6529.7, -9156.8), (-6543.4, -9157.2), (-6542.7, -9180.2)], 43.8)):
        body(cx, Polygon(ring), top, 40.3, side, .35)
    mid = Polygon([(-6529.7, -9156.8), (-6531.4, -9094.3), (-6546.0, -9094.7), (-6545.9, -9097.3), (-6555.8, -9097.6), (-6554.2, -9154.3), (-6544.3, -9154.1), (-6544.2, -9157.2)])
    body(cx, mid, 45.6, 40.3, side, .35)
    up = Polygon([(-6534.5, -9152.5), (-6536.0, -9098.0), (-6554.5, -9098.6), (-6553.2, -9152.8)])

    def upper(f, L, face):
        if L > 20:
            strip(m, f, 3, L - 3, 46.6, 47.9, 2.4, 1.7, rng, far, .1)
    body(cx, up, 49.2, 45.7, upper, .35)
    for z0, z1 in ((-9110.0, -9098.6), (-9152.5, -9144.5)):  # the raised ends
        q = sbox(-6549.0, z0, -6536.4, z1)
        skirt(m, "brick", q, 49, 50.9, BRICK)
        eaves(m, q, 50.9, .3)
    f, L = Frame.edge((-6530.6, -9119.0), (-6530.2, -9133.0), 0)  # doors to the gardens
    box(m, "stone", f, 0, L, BASE, 43.6, 0, .35, STONE, "flrt")
    for i in range(3):
        pane(m, f, 1.6 + i * 3.9, 4.6 + i * 3.9, 38.0, 42.4, .38, 1.4, far)
    hall(cx, -6550.1, -6537.1, -9071.4, -9062.1, 45.0, far)
    hall(cx, -6547.0, -6533.9, -9189.2, -9181.0, 44.7, far)
    hall(cx, -6546.1, -6533.0, -9225.0, -9217.2, 44.7, far)
    body(cx, Polygon([(-6541.1, -9248.6), (-6541.9, -9225.2), (-6528.1, -9224.8), (-6527.4, -9248.4)]), 43.7, 40.3, side, .3)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    cx.m.group, cx.m.eave, cx.m.base = "ehrenhof", 60, 36.0
    rng = np.random.default_rng(1927)
    museum(cx, far, rng)
    forum(cx, far, rng)
    cx.replaced += ["DENW20AL00009RUG", "DENW20AL0000pzJT", "DENW20AL00009S7x", "DENW20AL00009S6y", "DENW20AL00009S7i", "DENW20AL00011Uv7"]
    cx.notes = {"clears": {"points": ["w69368092", "n831209530", "n831209531", "n829889884", "n5905623017", "n5905623018", "n829887217", "n829889865", "n831251287"]}}  # stand-ins for pool, bronzes, hall mosaics and relief
    return cx


NOTES = {"farDistance": 320}
CREDITS = """Ehrenhof (art museum and forum), state of 2005. Own model, built in code (tools/bake/landmarks/ehrenhof.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Windows, porches, figures and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/ehrenhof/CREDITS.txt); no photo is part of the model. The side to the Rhine is not covered by the photos and follows the court side.
"""
