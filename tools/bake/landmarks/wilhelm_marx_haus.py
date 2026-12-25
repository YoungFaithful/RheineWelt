"""Wilhelm-Marx-Haus at the Heinrich-Heine-Allee (Wilhelm Kreis, 1924), state of 2005: brick tower on a cross plan with an open lattice
crown, clock to the north, two wings of dark brick with window bands and blind arches of light cast stone."""
import numpy as np
from city import WARM, WHITE, ball, lit, lit_parts, revolve
from geom import UP, Frame, box, fill, flat, lin, quad, rect, rings_of, roof, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

ANCHOR = (-6250.0, 0.0, -8175.0)
TOWER = [(-6247.9, -8179.0), (-6243.6, -8178.8), (-6243.8, -8174.3), (-6231.2, -8173.7), (-6230.9, -8178.1), (-6226.7, -8178.0), (-6226.1, -8190.6), (-6230.5, -8190.9),
         (-6230.3, -8195.2), (-6242.9, -8195.8), (-6243.0, -8191.4), (-6247.3, -8191.6)]
SOUTH = [(-6248.9, -8148.7), (-6253.4, -8148.9), (-6254.0, -8136.3), (-6233.1, -8135.3), (-6231.2, -8173.9), (-6231.2, -8179), (-6247.4, -8179.0)]
WEST = [(-6302.1, -8177.8), (-6247.6, -8175.2), (-6246.8, -8191.6), (-6301.3, -8194.2)]
COURT = [(-6252.7, -8148.9), (-6248.8, -8148.7), (-6247.5, -8175.2), (-6251.5, -8175.4)]  # low shop row in the courtyard
C = np.array([-6237.0, -8184.7])
BASE, SHOP, STONE_TOP, LEDGE_Y, TOP = 35.4, 41.0, 46.6, 60.7, 84.2
BRICK, BRICK2, CAST, STONE, WHITE_ = lin("#6F4436"), lin("#5A372C"), lin("#99917F"), lin("#7D7263"), lin("#E4E4DE")
PANE, DARK, COPPER, IRON = lin("#33414A"), lin("#1C1D1E"), lin("#6E8C78"), lin("#3A3E40")


def pane(m, f, t0, t1, y0, y1, n, on, col=PANE):
    m.add("glass", f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), col, uv=lit(6, WARM, -on))


def window(m, f, t, w, y0, y1, on, far, cols=2, rows=3, n=.02):
    """White sash window: panes in a white frame."""
    if far:
        return pane(m, f, t - w / 2, t + w / 2, y0, y1, n + .03, on)
    rect(m, "trim", f, t - w / 2, t + w / 2, y0, y1, n, WHITE_)
    pw, ph = (w - .1) / cols, (y1 - y0 - .1) / rows
    for i in range(cols):
        for j in range(rows):
            x, y = t - w / 2 + .05 + i * pw, y0 + .05 + j * ph
            pane(m, f, x + .035, x + pw - .035, y + .03, y + ph - .03, n + .025, on)


def light(rng):
    return rng.uniform(.4, 1.0) if rng.random() < .3 else .03


def arch(t, r, y, a=16):
    k = np.linspace(0, np.pi, a // 2 + 1)
    return np.column_stack([t + r * np.cos(k), y + r * .62 * np.sin(k)])


def bands(m, f, L, rng, far):
    """Four floors of the wings and the lower tower: light bands with windows and brick between them, arches on top."""
    k = max(1, int(round(L / 2.1)))
    s = L / k
    rect(m, "brick", f, 0, L, STONE_TOP, LEDGE_Y, 0, BRICK)
    for j in range(4):
        y = STONE_TOP + .15 + j * 3.38
        top = LEDGE_Y if j == 3 else y + 2.3
        rect(m, "stone", f, 0, L, y, top, .04, CAST)
        for i in range(k):
            t = s * (i + .5)
            window(m, f, t, 1.1, y + .3, y + 2.05, light(rng), far, n=.07)
            if not far and i < k - 1:
                rect(m, "brick", f, t + s / 2 - .2, t + s / 2 + .2, y + .3, y + 2.05, .055, BRICK2)
            if j == 3 and not far:
                o, q = arch(t, s * .44, y + 2.35), arch(t, s * .3, y + 2.4)
                fill(m, "stone", f, [o], .055, shade(CAST, .62))
                fill(m, "stone", f, [np.vstack([o, q[::-1]])], .1, shade(CAST, 1.08))


def socle(m, f, L, rng, far):
    """Two floors of dark stone: shops and, over them, wide windows."""
    rect(m, "stone", f, 0, L, BASE, STONE_TOP, 0, STONE)
    k = max(1, int(round(L / 4.2)))
    s = L / k
    w = min(3.0, s * .7)
    for i in range(k):
        t = s * (i + .5)
        if not far:
            rect(m, "stone", f, t - w / 2 - .25, t + w / 2 + .25, 41.95, 45.1, .03, shade(STONE, .7))
        window(m, f, t, w, 42.2, 44.9, light(rng), far, 4, 3, .05)
        on = rng.uniform(.5, 1.2) if rng.random() < .6 else .05
        pane(m, f, t - w / 2, t + w / 2, BASE + .3, 40.0, .04, on, DARK)
        if not far:
            for x in (-w / 2, -w / 6, w / 6, w / 2):
                rect(m, "trim", f, t + x - .05, t + x + .05, BASE + .3, 40.0, .07, IRON)
            rect(m, "trim", f, t - w / 2, t + w / 2, 38.7, 38.8, .07, IRON)
    for y, h, d in ((41.0, .3, .16), (46.2, .4, .22)):
        box(m, "stone", f, -d * .5, L + d * .5, y, y + h, 0, d, shade(STONE, 1.1), "ftd")


def ledge(m, f, L, y=LEDGE_Y):
    for i, d in enumerate((.18, .34, .5)):
        box(m, "stone", f, -d, L + d, y + .16 * i - .02, y + .16 * i + .16, 0, d, shade(CAST, .86 + .07 * i), "ftd")


def upper(m, f, L, rng, far):
    """Tower above the wings: four brick floors, a floor of small windows, open gallery and crown of crossed ribs."""
    rect(m, "brick", f, 0, L, LEDGE_Y, 78.6, 0, BRICK2)
    k = 6 if L > 8 else 2
    for j in range(4):
        y = 61.9 + 3.3 * j
        for i in range(k):
            window(m, f, L * (i + .5) / k, 1.15, y, y + 1.65, light(rng), far)
        box(m, "stone", f, 0, L, y - .38, y - .14, 0, .05, CAST, "ft")
    n = 9 if L > 8 else 3
    for i in range(n):
        t = L * (i + .5) / n
        window(m, f, t, .62, 75.25, 76.35, light(rng), True)
        if not far:
            window(m, f, t, .62, 76.8, 77.2, .03, True)
    for y in (74.7, 78.0, 78.5):
        box(m, "stone", f, 0, L, y, y + .2, 0, .06, CAST, "ft")
    # gallery with square brick posts, then the lattice; both open to the sky
    c = shade(BRICK2, .8)
    p = 12 if L > 8 else 4
    s = L / p
    if far:
        rect(m, "brick", f, 0, L, 78.6, TOP, 0, shade(c, .75))
        return
    B = lambda *a: box(m, "brick", f, *a, "flrbtd")  # noqa: E731
    for i in range(p + 1):
        t = np.clip(i * s, .25, L - .25)
        B(t - .25, t + .25, 78.7, 81.0, -.6, 0, c)
    B(0, L, 80.95, 81.35, -.7, .06, c)
    box(m, "stone", f, 0, L, 81.3, 81.42, -.7, .08, shade(CAST, .8), "ftb")
    B(0, L, 83.7, TOP, -.7, .1, c)
    y0, y1, r = 81.4, 83.75, .17
    for i in range(p):
        for a, b in ((i * s, (i + 1) * s), ((i + 1) * s, i * s)):
            for z, back in ((0, 0), (-.5, 1)):
                q = [(a - r, y0, z), (a + r, y0, z), (b + r, y1, z), (b - r, y1, z)]
                quad(m, "brick", f, *(q[::-1] if back else q), c)
            for sg in (-1, 1):
                q = [(a + sg * r, y0, 0), (a + sg * r, y0, -.5), (b + sg * r, y1, -.5), (b + sg * r, y1, 0)]
                quad(m, "brick", f, *(q if sg > 0 else q[::-1]), shade(c, .7))


def clock(m, f, L, far):
    """Open clock on the north side: light bars on a thin ring, the windows look through."""
    c, y = L / 2, 70.0
    if not far:
        k = np.linspace(0, 2 * np.pi, 33)
        tube(m, "trim", f(c + 1.95 * np.cos(k), y + 1.95 * np.sin(k), .55), .035, IRON, 4, caps=False)
    with lit_parts(m, WHITE, 1.5) as q:
        for h in range(12):
            a = np.radians(30 * h)
            d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * (.1 if h % 3 else .13)
            fill(q, "x", f, [np.array([(c, y) + d * r + s * z for r, z in ((1.7, -1), (1.7, 1), (2.25, 1), (2.25, -1))])], .6, WHITE_)
        for a, r in ((np.radians(325), 1.15), (np.radians(145), 1.85)):
            d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * .08
            fill(q, "x", f, [np.array([(c, y) + v for v in (-d * .3 - s, -d * .3 + s, d * r + s * .5, d * r - s * .5)])], .66, WHITE_)


def edges(poly):
    for r in rings_of(poly):
        for a, b in zip(r, np.roll(r, -1, 0)):
            if np.hypot(*(b - a)) > .6:
                yield (a, b), *Frame.edge(a, b, 0)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "marxhaus", 90, 36.0
    rng = np.random.default_rng(1924)
    tower, court = Polygon(TOWER), Polygon(COURT)
    wings = unary_union([Polygon(SOUTH), Polygon(WEST)]).buffer(.05, join_style=2).simplify(.12)
    body = wings.difference(tower)
    body = max(body.geoms, key=lambda g: g.area) if hasattr(body, "geoms") else body
    mid = lambda e: Point((e[0] + e[1]) / 2)  # noqa: E731
    for e, f, L in edges(body):
        if tower.buffer(.4).contains(mid(e)):
            continue
        low = court.buffer(.4).contains(mid(e))
        if not low:
            socle(m, f, L, rng, far)
        else:
            rect(m, "stone", f, 0, L, 45, STONE_TOP, 0, STONE)
        bands(m, f, L, rng, far)
        ledge(m, f, L)
    for e, f, L in edges(court.buffer(.02)):
        if not body.buffer(.4).contains(mid(e)):
            socle(m, f, L, rng, far)
    flat(m, "stone", court, 46.0, shade(STONE, .9))
    roof(m, body.buffer(.45, join_style=2), [(0, 61.15, "slate", shade(COPPER, .8)), (2.1, 61.2, "slate", COPPER), (2.4, 61.7, "slate", COPPER), (7.9, 62.9, "slate", COPPER)])
    for e, f, L in edges(tower):
        inside = body.buffer(.5).contains(Point((f(L / 2, 0, .8))[[0, 2]]))
        if not inside:
            socle(m, f, L, rng, far)
            bands(m, f, L, rng, far)
        ledge(m, f, L)
        upper(m, f, L, rng, far)
        if L > 8 and f.n[2] < -.9:
            clock(m, f, L, far)
    inner = tower.buffer(-.7, join_style=2)
    if not far:
        flat(m, "stone", tower, 78.7, shade(STONE, .7))
        core = Polygon([C + v for v in ((-3.2, -3.2), (3.2, -3.2), (3.2, 3.2), (-3.2, 3.2))])
        skirt(m, "brick", core, 78.7, 84.6, shade(BRICK2, .8))
        flat(m, "slate", core, 84.6, COPPER)
    else:
        flat(m, "stone", inner, 83.4, shade(STONE, .6))
    revolve(m, "slate", (C[0], 0, C[1]), [(2.6, 84.6), (1.3, 86.0), (.5, 87.8), (.05, 89.4)], 6 if far else 8, shade(COPPER, .7), 22.5, 382.5, flat=True)
    if not far:
        ball(m, (C[0], 89.6, C[1]), .22, COPPER, None, 0, 6, 4)
        for x, z, h in ((-6242.4, -8195.2, 92), (-6230.9, -8194.7, 90.5), (-6226.6, -8178.6, 90.5), (-6243.2, -8174.8, 90.5)):
            tube(m, "trim", [(x, 83, z), (x, h, z)], .05, IRON, 4)
    cx.solid(body, BASE, 61.2)
    cx.solid(court, BASE, 46)
    cx.solid(tower, BASE, TOP)
    cx.replaced += ["DENW20AL00009T2" + i for i in "PRTQ"]
    return cx


_ = UP
NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """Wilhelm-Marx-Haus, state of 2005. Own model, built in code (tools/bake/landmarks/wilhelm_marx_haus.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions, crown and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/wilhelm-marx-haus/CREDITS.txt); no photo is part of the model.
"""
