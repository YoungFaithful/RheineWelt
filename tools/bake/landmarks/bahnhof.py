"""Railway station Benrath (1932): dark clinker hall with a cream window band over a wide canopy.
Plan, canopy, door bays and heights from the state building model; divisions from the reference photos.
Shop and railway company signs are left out on purpose; the lettering is drawn here stroke by stroke."""
import numpy as np
from geom import Frame, Op, band, box, fill, glazing, lin, oval, quad, rect, reveal, rings_of, roof, shade, sweep, tube, wall
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ANCHOR = np.array([660.0, 0.0, -995.0])
B = 42.78  # ground at the building
EAVE = 9.75
CLINKER, CREAM, SOCKET = lin("#6A4B48"), lin("#E0D5AC"), lin("#4F3C3A")
COPPER, STEEL, WHITE = lin("#7C9184"), lin("#4C4F52"), lin("#E9E8E2")
BLUE = lin("#1B3A7C")
PLAN = [(649.0, -1007.2), (648.7, -982.0), (673.7, -981.5), (673.8, -989.3), (673.5, -990.4), (672.7, -990.9), (671.8, -990.9), (670.7, -990.1), (670.6, -988.8), (667.3, -988.8),
        (667.6, -1001.3), (670.2, -1002.4), (672.7, -1003.8), (670.0, -1008.4), (667.7, -1007.1), (665.3, -1006.7)]
DOORS = (5.35, 12.55, 19.85)  # centres of the three door bays along the front, from the state model

A = lambda cx, cy, rx, ry, a, b, n=10: [(cx + rx * np.cos(k), cy + ry * np.sin(k)) for k in np.linspace(np.radians(a), np.radians(b), n)]  # noqa: E731
GLYPHS = {  # strokes on a cap height of 1; width
    "D": ([[(0, 0), (0, 1), (.28, 1), *A(.28, .5, .36, .5, 90, -90), (0, 0)]], .64),
    "B": ([[(0, .53), (.3, .53), *A(.3, .765, .24, .235, -90, 90), (0, 1), (0, 0), (.33, 0), *A(.33, .265, .27, .265, -90, 90), (0, .53)]], .60),
    "u": ([[(0, .7), (0, .25), *A(.23, .25, .23, .25, 180, 360), (.46, .7)], [(.46, .7), (.46, 0)]], .46),
    "s": ([[*A(.21, .53, .2, .17, 40, 230), *A(.21, .18, .22, .18, 70, -140)]], .42),
    "e": ([[(0, .37), (.48, .37), *A(.24, .35, .24, .35, 5, 315, 16)]], .48),
    "l": ([[(0, 0), (0, 1)]], .0),
    "d": ([A(.24, .35, .24, .35, 0, 360, 20), [(.48, 0), (.48, 1)]], .48),
    "o": ([A(.25, .35, .25, .35, 0, 360, 20)], .50),
    "r": ([[(0, 0), (0, .7)], A(.24, .42, .24, .28, 180, 80, 7)], .27),
    "f": ([[(.12, 0), (.12, .8), *A(.32, .8, .2, .2, 180, 90, 6)], [(0, .68), (.3, .68)]], .32),
    "-": ([[(0, .36), (.3, .36)]], .30),
    "n": ([[(0, 0), (0, .7)], [*A(.23, .46, .23, .24, 180, 0, 9), (.46, 0)]], .46),
    "h": ([[(0, 0), (0, 1)], [*A(.23, .46, .23, .24, 180, 0, 9), (.46, 0)]], .46),
    "a": ([A(.24, .35, .24, .35, 0, 360, 20), [(.48, 0), (.48, .7)]], .48),
    "t": ([[(.13, .92), (.13, .18), *A(.31, .18, .18, .18, 180, 270, 6)], [(0, .68), (.3, .68)]], .31),
}


def lettering(text, h):
    """Outline polygons of a line of text, and its width."""
    out, x = [], 0.0
    for ch in text:
        lines, w = GLYPHS["u" if ch == "ü" else ch]
        g = [LineString(q).buffer(0.068, cap_style=2, join_style=1, quad_segs=3) for q in lines]
        if ch == "ü":
            g += [Point(.1, .9).buffer(.075, 3), Point(.36, .9).buffer(.075, 3)]
        out += [Polygon([(x + a, b) for a, b in q.exterior.coords], [[(x + a, b) for a, b in i.coords] for i in q.interiors]) for u in [unary_union(g)] for q in (u.geoms if hasattr(u, "geoms") else [u])]
        x += w + 0.215
    return [Polygon(np.array(p.exterior.coords) * h, [np.array(i.coords) * h for i in p.interiors]) for p in out], (x - 0.215) * h


def name_sign(m, fr, t, y, n, h=0.42):
    """Blue board, white letters, centred on t."""
    P, w = lettering("Düsseldorf-Benrath", h)
    box(m, "trim", fr, t - w / 2 - h * .8, t + w / 2 + h * .8, y - h * .55, y + h * 1.5, n - 0.09, n, BLUE, "flrtd")
    if m.far:
        return
    for p in P:
        fill(m, "trim", fr.at(t - w / 2, y), [np.array(r.coords)[:-1] for r in (oriented_ccw(p).exterior, *oriented_ccw(p).interiors)], n + 0.012, WHITE)


def oriented_ccw(p):
    from shapely.geometry.polygon import orient
    return orient(p, 1.0)


def window(m, fr, t, y0, y1, w, bars, grid=False):
    """Cream frame around a small-paned window; `grid` = iron bars in front."""
    op = Op(t, w, y0, y1)
    if m.far:
        rect(m, "trim", fr, t - w / 2 - .14, t + w / 2 + .14, y0 - .14, y1 + .14, 0.03, CREAM)
        glazing(m, fr, op, 0, CREAM)
        return op
    band(m, "trim", fr, op.ring(), op.grow(.15, .15).ring(), 0, 0.06, CREAM)
    reveal(m, "trim", fr, op.ring(), 0.16, CREAM, 0.05)
    glazing(m, fr, op, 0.16, CREAM, bars, frame=0.06, mull=bars[0] % 2 == 0)
    if grid:
        for x in np.arange(t - w / 2 + .12, t + w / 2 - .05, .14):
            box(m, "trim", fr, x - .01, x + .01, y0, y1, -.03, -.01, STEEL, "flr")
    return op


def front(cx, fr, L):
    """Side to the forecourt."""
    m = cx.m
    n, w, y0, y1 = 10, 1.32, 4.75, 8.35  # window band: ten bays, the clock hides the middle pair
    t0, t1 = L / 2 - 8.1, L / 2 + 8.1
    p = (t1 - t0) / n
    ops = []
    if m.far:
        rect(m, "trim", fr, t0 - .1, t1 + .1, y0 - .2, y1 + .2, 0.04, CREAM)
    else:
        box(m, "trim", fr, t0 - .16, t1 + .16, y0 - .26, y0 - .1, 0, .16, CREAM)
        box(m, "trim", fr, t0 - .16, t1 + .16, y1 + .1, y1 + .26, 0, .12, CREAM)
    for i in range(n):
        t = t0 + (i + .5) * p
        op = Op(t, w, y0, y1)
        ops.append(op)
        if m.far:
            glazing(m, fr, op, 0, CREAM)
            continue
        band(m, "trim", fr, op.ring(), Op(t, p, y0 - .1, y1 + .1).ring(), 0, 0.09, CREAM, outer=i in (0, n - 1))
        reveal(m, "trim", fr, op.ring(), .2, CREAM, .08)
        glazing(m, fr, op, .2, lin("#CFC59B"), (1, 6), frame=.05, mull=False, bar=.045, drape=False)
    wall(m, "clinker", fr, 0, L, -.6, EAVE, ops, CLINKER)
    d = fr.at(L / 2, 6.75, .22)  # clock
    lathe_disc(m, d, .98)
    # door bays under the canopy
    for t in DOORS:
        q = fr.at(t)
        for x in (-1.62, 1.62):
            box(m, "clinker", q, x - .22, x + .22, -.6, 4.05, 0, .8, shade(CLINKER, .95), "flr")
        box(m, "clinker", q, -1.4, 1.4, 3.0, 4.05, 0, .8, shade(CLINKER, .95), "fd")
        box(m, "trim", q, -1.48, 1.48, 2.86, 3.02, 0, .86, CREAM)
        op = Op(0, 2.8, .04, 2.86)
        if m.far:
            glazing(m, q.at(0, 0, .7), op, 0, STEEL, light=(.9, .68, .42))
        else:
            glazing(m, q, op, -.55, STEEL, (4, 1), transom=2.2, frame=.07, light=(.9, .68, .42), bar=.05, drape=False)
        box(m, "stone", q, -1.4, 1.4, -.3, .04, 0, .95, lin("#8B8781"), "ft")
        p0, p1 = q(0, 2.6, 2.0), q(0, 0, 1.6)
        cx.light(*p0, *p1, kind="canopy", watt=.6)
    # canopy: thin copper-edged slab
    a, b = 1.5, 23.7
    box(m, "trim", fr, a, b, 4.05, 4.12, 0, 3.05, lin("#B9B5A8"), "flrd")
    box(m, "trim", fr, a - .06, b + .06, 4.12, 4.40, 0, 3.12, COPPER, "flrtd")
    if not m.far:
        box(m, "trim", fr, a - .1, b + .1, 4.40, 4.45, 0, 3.17, shade(COPPER, 1.25), "flrtd")
        for i in range(12):
            t = a + (i + .5) * (b - a) / 12
            box(m, "trim", fr, t - .05, t + .05, 3.93, 4.05, .1, 2.9, lin("#9C988C"), "flrd")
    name_sign(m, fr, L * .27, 4.66, 2.95)
    if not m.far:
        for t in (L * .27 - 2, L * .27 + 2):
            box(m, "trim", fr, t - .03, t + .03, 4.4, 4.6, 2.80, 2.86, STEEL, "flrb")


def lathe_disc(m, d, r):
    n = 12 if m.far else 36
    fill(m, "trim", d, [oval(0, 0, r, r, n)], .06, lin("#F1F0EA"))
    band(m, "trim", d, oval(0, 0, r, r, n), oval(0, 0, r + .08, r + .08, n), -.22, .1, STEEL)
    if m.far:
        return
    H = lin("#1A1A1C")
    for i in range(12):
        a = i * np.pi / 6
        w, l0 = (.045, .62) if i % 3 == 0 else (.025, .72)
        quad(m, "trim", d, *[(x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a), .07) for x, y in ((-w, r * l0 + .1), (w, r * l0 + .1), (w, r * .93), (-w, r * .93))], H)
    for a, l1, w in ((np.radians(-50), .5, .045), (np.radians(60), .78, .032)):
        quad(m, "trim", d, *[(x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a), .085) for x, y in ((-w, -.12), (w, -.12), (w, r * l1 + .05), (-w, r * l1 + .05))], H)


def side(m, fr, L):
    """Other sides: small square openings under the eaves, a row of cream windows, barred ones below."""
    ops = []
    n = int((L - 1.2) // 2.05)
    for i in range(n):
        t = L / 2 + (i - (n - 1) / 2) * 2.05
        ops.append(window(m, fr, t, 1.0, 2.7, 1.05, (2, 4), grid=True))
        ops.append(window(m, fr, t, 4.3, 6.3, 1.05, (2, 3)))
        ops.append(window(m, fr, t, 8.0, 8.55, .55, (1, 1)))
    wall(m, "clinker", fr, 0, L, -1.2, EAVE, ops, CLINKER)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "bahnhof", B + EAVE, B
    ring = rings_of(Polygon(PLAN))[0]
    ring = np.roll(ring, -int(np.argmin(np.hypot(*(ring - PLAN[0]).T))), 0)  # front = first edge
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        fr, L = Frame.edge(a, b, B)
        if fr.n[0] < -.9 and L > 20:
            front(cx, fr, L)
        elif L > 5:
            side(m, fr, L)
        else:
            wall(m, "clinker", fr, 0, L, -1.2, EAVE, [], CLINKER)
        if L > 5 and not (fr.n[0] < -.9 and L > 20):
            box(m, "clinker", fr, 0, L, -1.2, .45, 0, .05, SOCKET, "ftlr")
        if fr.n[2] > .9 and L > 20:  # south side towards the platform stairs
            name_sign(m, fr, L / 2, 7.05, .12, .34)
    sweep(m, "trim", ring, [(.0, EAVE - .02), (.38, EAVE), (.40, EAVE + .30), (.44, EAVE + .36), (.0, EAVE + .42)], CREAM, B, crease=20)
    grey = lin("#77787A")
    roof(m, Polygon(ring), [(0, EAVE + .40, "trim", grey), (5.0, EAVE + 1.5, "trim", grey)], B)
    fr, L = Frame.edge(ring[0], ring[1], B)
    if not far:
        for x, z, w, d, h in ((660.5, -986.5, .9, .7, 2.6), (655, -1001, 1.4, 1.1, 2.0), (663.5, -1003, 1.8, 1.2, 1.9)):
            f = Frame((x, B, z), (1, 0, 0))
            box(m, "clinker", f, -w / 2, w / 2, EAVE, EAVE + h, -d / 2, d / 2, CLINKER, "flrbt")
        for t in (.25, L - .25):
            tube(m, "trim", [fr(t, 0, .1), fr(t, 5, .1), fr(t, EAVE, .1)], .05, COPPER, 6)
    cx.solid(Polygon(ring), B - 1, B + EAVE + .5)
    for t in DOORS:
        p = fr(np.array([t - 1.84, t + 1.84, t + 1.84, t - 1.84]), 0, np.array([-.1, -.1, .8, .8]))
        cx.solid(Polygon(p[:, [0, 2]]), B - .5, B + 4.0)
    cx.replaced += ["DENW20AL00000iLY", "DENW20AL0001bSrj"]
    return cx
