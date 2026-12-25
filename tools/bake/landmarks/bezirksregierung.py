"""Government building at the Cecilienallee (Regierungspräsidium, 1907-11), state of 2005: four ranges and two cross wings round three
courts, sandstone and pale plaster, west front with a portico of six columns under a gable, copper turret with a clock and a great bird,
corner pavilions with bell-shaped roofs."""
import numpy as np
from city import WARM, WHITE, ball, lit, lit_parts, revolve
from geom import Frame, Op, box, fill, flat, lin, oval, quad, rect, rings_of, roof, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-6472.0, 0.0, -9643.0)
NW, NE, SE, SW = (-6515.5, -9696.0), (-6441.6, -9704.0), (-6428.5, -9589.6), (-6502.9, -9581.3)
COURTS = [[(-6497.7, -9622.6), (-6442.8, -9629.0), (-6439.6, -9600.2), (-6444.0, -9598.0), (-6480.9, -9594.0), (-6481.3, -9597.2), (-6494.6, -9595.5)],
          [(-6478.4, -9636.1), (-6479.6, -9647.6), (-6452.8, -9650.7), (-6451.5, -9638.8)],
          [(-6501.6, -9656.2), (-6504.0, -9681.3), (-6491.3, -9682.7), (-6491.9, -9688.4), (-6454.2, -9692.5), (-6449.7, -9688.5), (-6446.9, -9662.2)]]
P0, P1 = (-6513.4, -9650.0), (-6511.1, -9626.1)  # front line of the central pavilion
BASE, SOCLE, EAVE, RIDGE, ATTIC, TOP = 35.2, 42.6, 55.4, 61.2, 64.0, 71.2
STONE, STONE2, PLASTER, TILE, COPPER, COPPER2, LEAD, WHITE_, PANE, DARK = (lin(c) for c in ("#9F8F70", "#83755B", "#C6B68F", "#483E3A", "#74AF9A", "#5B9482", "#8D9292", "#E4E4DE", "#36454E", "#1F2123"))
ROWS = ((39.0, 41.6), (44.0, 46.7), (48.2, 50.7), (52.0, 54.0))


def pane(m, f, t0, t1, y0, y1, n, on, col=PANE):
    m.add("glass", f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), col, uv=lit(6, WARM, -on))


def light(rng):
    return rng.uniform(.75, 1.0) if rng.random() < .3 else .03


def window(m, f, t, w, y0, y1, rng, far, n=.05, frame=True):
    """White cross window in a sandstone frame."""
    on = light(rng)
    if far:
        return pane(m, f, t - w / 2, t + w / 2, y0, y1, n + .04, on)
    if frame:
        rect(m, "stone", f, t - w / 2 - .22, t + w / 2 + .22, y0 - .25, y1 + .3, n, STONE2)
        box(m, "stone", f, t - w / 2 - .35, t + w / 2 + .35, y0 - .3, y0 - .12, n, n + .16, STONE, "ftd")
    rect(m, "trim", f, t - w / 2, t + w / 2, y0, y1, n + .03, WHITE_)
    c = y0 + (y1 - y0) * .62
    for a, b in ((t - w / 2 + .07, t - .05), (t + .05, t + w / 2 - .07)):
        for lo, hi in ((y0 + .07, (y0 + c) / 2 - .02), ((y0 + c) / 2 + .02, c - .05), (c + .05, y1 - .07)):
            pane(m, f, a, b, lo, hi, n + .06, on)


def socle(m, f, t0, t1, far):
    """Ground floor of rough stone with joints and the ledge over it."""
    rect(m, "stone", f, t0, t1, BASE, SOCLE, 0, STONE)
    if not far:
        for y in np.arange(36.6, SOCLE - .3, .58):
            rect(m, "stone", f, t0, t1, y, y + .06, .015, shade(STONE, .5))
        rect(m, "stone", f, t0, t1, BASE, 36.9, .12, STONE2)
    box(m, "stone", f, t0, t1, SOCLE - .15, SOCLE + .3, 0, .22, STONE2, "ftd")


def eave(m, f, t0, t1, y=EAVE, d=.55):
    box(m, "stone", f, t0, t1, y - .75, y - .25, 0, d * .5, STONE, "fd")
    box(m, "stone", f, t0, t1, y - .3, y + .12, 0, d, STONE2, "ftdlr")


def range_(m, f, t0, t1, rng, far, rich=True, pitch=3.75):
    """Front of a range: stone window strips and pale plaster between them."""
    k = max(1, int(round((t1 - t0) / pitch)))
    s = (t1 - t0) / k
    socle(m, f, t0, t1, far)
    rect(m, "render", f, t0, t1, SOCLE, EAVE, 0, PLASTER)
    if rich:
        rect(m, "stone", f, t0, t1, 54.25, EAVE, .06, STONE)
    for i in range(k):
        t = t0 + s * (i + .5)
        if rich:
            rect(m, "stone", f, t - 1.0, t + 1.0, SOCLE, 54.3, .04, STONE)
        for j, (y0, y1) in enumerate(ROWS):
            window(m, f, t, 1.35, y0, y1, rng, far)
            if rich and not far and 0 < j < 3:  # carved panel between two floors
                fill(m, "stone", f, [oval(t, y1 + .72, .55, .26, 8)], .13, shade(STONE, 1.12))
        if rich and not far:
            x = t0 + s * i
            if i:
                ball(m, f(x, 54.7, .12), .42, shade(STONE, 1.1), None, 0, 6, 4)
                rect(m, "stone", f, x - .75, x + .75, 54.25, 55.0, .12, shade(STONE, 1.05))
    eave(m, f, t0, t1)


def dormers(m, f, t0, t1, far, step=7.5):
    if far:
        return
    k = int((t1 - t0) / step)
    for i in range(k):
        t = t0 + (t1 - t0) * (i + .5) / k
        fill(m, "stone", f, [Op(t, 1.5, 56.4, 58.0, .4, 5).ring()], -1.0, shade(STONE, 1.15))
        pane(m, f, t - .42, t + .42, 56.7, 57.85, -.96, .03)
        box(m, "slate", f, t - .85, t + .85, 57.85, 58.1, -3.2, -.8, shade(LEAD, .6), "ftlr")
        box(m, "slate", f, t - .75, t + .75, 56.2, 57.9, -3.2, -1.02, shade(LEAD, .6), "lr")


def corner(cx, f, t0, t1, sgn, rng, far):
    """Corner pavilion of stone, attic with small gables, bell-shaped roof with a lead tip."""
    m = cx.m
    w = 10.2
    q = [f(t0, 0, .5), f(t1, 0, .5), f(t1, 0, .5 - w), f(t0, 0, .5 - w)]
    p = Polygon([v[[0, 2]] for v in q])
    for r in rings_of(p):
        for a, b in zip(r, np.roll(r, -1, 0)):
            g, L = Frame.edge(a, b, 0)
            inner = Polygon([NW, NE, SE, SW]).buffer(-2).contains(Point(g(L / 2, 0, 0)[[0, 2]]))
            rect(m, "stone", g, 0, L, BASE, 59.4, 0, shade(STONE, 1.06))
            box(m, "stone", g, -.3, L + .3, 59.2, 59.55, 0, .35, STONE2, "ftd")
            if inner:
                continue
            socle(m, g, 0, L, far)
            eave(m, g, 0, L)
            if not far:
                for y in np.arange(SOCLE + .9, EAVE - 1, .58):
                    for a0, a1 in ((0, 1.9), (L - 1.9, L)):
                        rect(m, "stone", g, a0, a1, y, y + .05, .012, shade(STONE, .6))
            for y0, y1 in ROWS:
                for t in ((L / 2 - 2.1, L / 2 + 2.1) if y0 > 50 or y0 < 43 else (L / 2 - 2.1, L / 2, L / 2 + 2.1)):
                    window(m, g, t, 1.25, y0, y1, rng, far)
            if not far:  # round gable with resting figures over the middle window
                fill(m, "stone", g, [Op(L / 2, 2.6, 51.0, 52.5, 1.0, 8).ring()], .3, STONE2)
                for s in (-1, 1):
                    tube(m, "stone", [g(L / 2 + s * .35, 52.9, .45), g(L / 2 + s * 1.0, 52.2, .45), g(L / 2 + s * 1.7, 51.6, .4)], [.24, .3, .14], shade(STONE, 1.12), 6)
                    ball(m, g(L / 2 + s * .32, 53.25, .45), .2, shade(STONE, 1.12), None, 0, 6, 4)
            for t in (L / 2,):
                window(m, g, t, 1.3, 56.6, 58.4, rng, far)
                if not far:
                    fill(m, "stone", g, [Op(t, 3.0, 59.5, 60.6, .9, 8).ring()], .1, STONE)
                    ball(m, g(t, 60.8, .1), .3, STONE, None, 0, 6, 4)
    roof(m, p.buffer(.2, join_style=2), [(0, 59.5, "slate", TILE), (.35, 62.4, "slate", TILE), (.9, 64.0, "slate", TILE), (2.2, 65.3, "slate", TILE), (3.6, 65.9, "slate", LEAD), (4.6, 66.7, "slate", LEAD)], crease=50)
    c = p.centroid
    revolve(m, "slate", (c.x, 0, c.y), [(.75, 66.6), (.28, 67.8), (.12, 68.9)], 6, LEAD)
    ball(m, (c.x, 69.1, c.y), .28, LEAD, None, 0, 6, 4)
    cx.solid(p, BASE, 63)


def column(m, f, t, n, y0, y1, r, far):
    q = f(t, 0, n)
    h = y1 - y0
    revolve(m, "stone", (q[0], y0, q[2]), [(r, .5), (r * 1.02, h * .35), (r * .84, h - .9)], 8 if far else 16, shade(STONE, 1.08))
    box(m, "stone", f, t - r * 1.2, t + r * 1.2, y0, y0 + .5, n - r * 1.2, n + r * 1.2, STONE, "flrt")
    box(m, "stone", f, t - r * 1.2, t + r * 1.2, y1 - .3, y1, n - r * 1.1, n + r * 1.1, STONE, "flrd")
    if not far:
        for s in (-1, 1):  # scrolls of the capital
            tube(m, "stone", [f(t + s * r * .95, y1 - .62, n - r), f(t + s * r * .95, y1 - .62, n + r * 1.12)], .34, shade(STONE, 1.05), 8)


def portico(cx, rng, far):
    m = cx.m
    f, L = Frame.edge(P0, P1, 0)
    D = 14.6  # depth of the block
    back = 1.9  # wall behind the columns
    plan = Polygon([f(t, 0, n)[[0, 2]] for t, n in ((0, 0), (L, 0), (L, -D), (0, -D))])
    socle(m, f, 0, L, far)
    for s in (0, L):  # narrow sides
        g = Frame(f(s, 0, 0 if s else -D), (f.n if not s else -f.n))
        g = Frame(f(0, 0, -D), f.n) if not s else Frame(f(L, 0, 0), -f.n)
        socle(m, g, 0, D, far)
        rect(m, "stone", g, 0, D, SOCLE, ATTIC, 0, shade(STONE, 1.05))
    flat(m, "stone", Polygon([f(t, 0, n)[[0, 2]] for t, n in ((0, 0), (L, 0), (L, -back), (0, -back))]), SOCLE + .3, STONE2)
    rect(m, "stone", f, 0, L, SOCLE, 53.8, -back, shade(STONE, .95))
    for a, b in ((0, .6), (L - .6, L)):
        box(m, "stone", f, a, b, SOCLE, 53.8, -back, -.1, STONE, "flr")
    X = 1.55 + (L - 3.1) * np.arange(6) / 5
    for t in X:
        box(m, "stone", f, t - 1.05, t + 1.05, SOCLE, 44.2, -back, -.05, STONE, "flrt")
        column(m, f, t, -1.0, 44.2, 53.8, .78, far)
    for i, t in enumerate((X[1:] + X[:-1]) / 2):
        for j, (y0, y1) in enumerate(ROWS[1:]):
            window(m, f, t, 1.4, y0, y1, rng, far, -back + .05)
            if not far and j < 2:  # small gables over the windows, round and straight in turn
                if (i + j) % 2 == 0:
                    fill(m, "stone", f, [Op(t, 2.3, y1 + .35, y1 + 1.05, .65, 8).ring()], -back + .3, STONE2)
                else:
                    box(m, "stone", f, t - 1.15, t + 1.15, y1 + .4, y1 + .6, -back, -back + .35, STONE2, "ftdlr")
    # entablature, gable with a carved shield and two figures (without its lettering)
    box(m, "stone", f, -.1, L + .1, 53.8, 55.3, -back - .2, .15, shade(STONE, 1.05), "flrd")
    for h, d in ((55.3, .35), (55.6, .75)):
        box(m, "stone", f, -d, L + d, h, h + .32, -2, d, STONE2, "ftdlr")
    if not far:
        for t in np.arange(-.3, L + .3, .62):
            box(m, "stone", f, t, t + .3, 55.32, 55.6, .35, .66, shade(STONE, 1.1), "fdlr")
    c, y0, y1 = L / 2, 55.92, 61.6
    fill(m, "stone", f, [np.array([(.2, y0), (L - .2, y0), (c, y1 - .35)])], -.15, shade(STONE, 1.05))
    for s in (-1, 1):
        a, b = (c + s * (c + .75), y0), (c, y1)
        d = np.array([b[0] - a[0], b[1] - a[1]])
        u = np.array([-d[1], d[0]]) / np.hypot(*d) * .5 * (1 if s < 0 else -1)
        q = [(*a, .7), (*b, .7), (b[0] - u[0] * 0, b[1] + .52, .7), (a[0], a[1] + .52, .7)]
        quad(m, "stone", f, *(q if s < 0 else q[::-1]), STONE2)
        q = [(*a, .7), (*a, -.2), (*b, -.2), (*b, .7)]
        quad(m, "stone", f, *(q if s < 0 else q[::-1]), shade(STONE2, .8))
        q = [(a[0], a[1] + .52, .7), (b[0], b[1] + .52, .7), (b[0], b[1] + .52, -3.4), (a[0], a[1] + .52, -3.4)]
        quad(m, "slate", f, *(q if s < 0 else q[::-1]), LEAD)
        if not far:
            for v in np.linspace(.04, .94, 17):
                p = np.array(a) + d * v
                box(m, "stone", f, p[0] - .15, p[0] + .15, p[1] - .28, p[1], -.15, .55, shade(STONE, 1.1), "fdlr")
    if not far:
        fill(m, "stone", f, [oval(c, 58.0, 1.35, 1.25, 16)], .08, shade(STONE, 1.15))
        fill(m, "stone", f, [oval(c, 58.0, 1.0, .9, 16)], .14, STONE2)
        ball(m, f(c, 59.55, 0), .42, shade(STONE, 1.1), None, 0, 8, 4)
        for s in (-1, 1):
            tube(m, "stone", [f(c + s * 2.0, 56.0, 0), f(c + s * 1.95, 57.6, .15), f(c + s * 1.7, 58.7, .1)], [.42, .38, .28], shade(STONE, 1.12), 7)
            ball(m, f(c + s * 1.65, 59.1, .1), .27, shade(STONE, 1.12), None, 0, 7, 4)
            tube(m, "stone", [f(c + s * 1.8, 58.5, .2), f(c + s * 1.2, 59.2, .25)], [.15, .1], shade(STONE, 1.12), 5)
            tube(m, "stone", [f(c + s * 3.2, 56.0, 0), f(c + s * 3.0, 56.9, .1)], [.3, .22], shade(STONE, 1.08), 6)
            ball(m, f(c + s * 2.95, 57.2, .1), .2, shade(STONE, 1.08), None, 0, 6, 4)
    # ground floor: porch with paired columns, round door, balcony; small windows and side doors
    g = f.at(c, 0, 0)
    xs = (-6.1, -4.6, -2.75, 2.75, 4.6, 6.1)
    box(m, "stone", g, -6.6, 6.6, 41.6, 42.4, 0, 1.25, STONE, "flrd")
    box(m, "stone", g, -6.8, 6.8, 42.4, 42.75, 0, 1.5, STONE2, "flrtd")
    fill(m, "stone", g, [Op(0, 5.6, BASE, 43.9, 2.4, 6 if far else 14).ring()], 1.0, shade(STONE, 1.08))
    fill(m, "stone", g, [Op(0, 4.0, BASE, 41.6, 2.0, 6 if far else 14).ring()], 1.06, STONE2)
    fill(m, "trim", g, [Op(0, 3.0, BASE, 41.1, 1.5, 6 if far else 12).ring()], 1.12, DARK)
    with lit_parts(m, WARM, .9) as q:
        fill(q, "x", g, [Op(0, 2.7, 39.0, 40.95, 1.35, 6 if far else 10).ring()], 1.16, lin("#5E6458"))
    if not far:
        box(m, "stone", g, -2.8, 2.8, 41.5, 43.8, 0, .99, STONE, "lr")
        for x in xs:
            q = g(x, 0, .75)
            revolve(m, "stone", (q[0], 0, q[2]), [(.55, BASE), (.55, 37.0), (.42, 37.1)] + [(r, y + d) for y in (37.4, 38.5, 39.6) for r, d in ((.42, 0), (.5, .02), (.5, .55), (.42, .57))] + [(.42, 41.1), (.58, 41.2), (.58, 41.6)], 10, STONE)
        for x0, x1 in ((-6.6, -2.9), (2.9, 6.6)):
            baluster(m, g, x0, x1, 42.75, 1.2)
        for x0, x1 in ((-10.4, -7.2), (7.2, 10.4)):
            baluster(m, g, x0, x1, SOCLE + .3, -.1)
        for s in (-1, 1):  # carved figures leaning on the arch
            tube(m, "stone", [g(s * .7, 43.7, 1.25), g(s * 1.6, 43.1, 1.35), g(s * 2.5, 41.9, 1.2)], [.26, .34, .16], shade(STONE, 1.15), 6)
            ball(m, g(s * .95, 44.0, 1.4), .24, shade(STONE, 1.15), None, 0, 6, 4)
        ball(m, g(0, 43.8, 1.15), .55, shade(STONE, 1.15), None, 0, 8, 5)
        for x in (-3.7, 3.7):
            fill(m, "trim", g, [Op(x, 1.2, 38.3, 40.9, .6, 8).ring()], .06, WHITE_)
            pane(m, g, x - .5, x - .04, 38.4, 40.2, .09, .5)
            pane(m, g, x + .04, x + .5, 38.4, 40.2, .09, .5)
        for x in (-9.6, -8.1, 8.1, 9.6):
            window(m, g, x, .75, 39.9, 41.4, rng, False)
        for x in (-9.0, 9.0):
            rect(m, "trim", g, x - .6, x + .6, 36.4, 38.7, .06, lin("#2B3A30"))
            box(m, "stone", g, x - 1.1, x + 1.1, 38.85, 39.05, 0, .7, LEAD, "ftdlr")
        for i in range(3):
            box(m, "stone", g, -3.4 - .35 * i, 3.4 + .35 * i, BASE, 36.45 - .16 * i, 0, 1.6 + .35 * i, STONE2, "ftlr")
    # attic behind the gable, balustrade, four corner blocks with vases, tall hipped roof
    e = Polygon([f(t, 0, n)[[0, 2]] for t, n in ((.4, -3.2), (L - .4, -3.2), (L - .4, -D), (.4, -D))])
    skirt(m, "stone", e, 53, ATTIC, shade(STONE, 1.02))
    skirt(m, "stone", e.buffer(.35, join_style=2), ATTIC - .1, ATTIC + .25, STONE2)
    flat(m, "stone", e.buffer(.35, join_style=2), ATTIC + .25, STONE2)
    for r in rings_of(e):
        for a, b in zip(r, np.roll(r, -1, 0)):
            h, l = Frame.edge(a, b, 0)
            if not far:
                baluster(m, h, 1.6, l - 1.6, ATTIC + .25, 0)
            rect(m, "render", h, 2.4, l - 2.4, 58.5, 62.6, .03, PLASTER) if h.n @ f.n < .5 else None
        for x, z in r:
            v = np.array([x, z]) + (np.array(e.centroid.coords[0]) - (x, z)) / 12
            revolve(m, "stone", (v[0], 0, v[1]), [(1.35, 61), (1.35, 65.6), (1.5, 65.7), (1.5, 66.0)], 4, STONE, 45 - 6, 405 - 6, flat=True)
            flat(m, "stone", Point(v).buffer(1.5, 1), 66.0, LEAD)
            revolve(m, "stone", (v[0], 0, v[1]), [(.4, 66.0), (.35, 66.3), (.95, 67.1), (1.0, 67.6), (.6, 68.0), (.7, 68.2), (.3, 68.9), (.02, 69.1)], 6 if far else 10, STONE2)
    # hipped roof with its ridge along the front, laid face by face
    from lambertus import roof_face
    Q = lambda t, n, y: f(t, y, n)  # noqa: E731
    lo, n0, n1, r0, r1 = ATTIC + .3, -4.0, -D + .6, 6.2, L - 6.2
    nm = (n0 + n1) / 2
    for face in ([(1, n0, lo), (L - 1, n0, lo), (r1, nm, TOP), (r0, nm, TOP)], [(L - 1, n1, lo), (1, n1, lo), (r0, nm, TOP), (r1, nm, TOP)], [(1, n1, lo), (1, n0, lo), (r0, nm, TOP)], [(L - 1, n0, lo), (L - 1, n1, lo), (r1, nm, TOP)]):
        roof_face(m, [Q(*v) for v in face], "slate", TILE)
    turret(m, f, c, nm + 1.2, far)
    cx.solid(plan, BASE, 55.9)
    cx.solid(e, 55, 67)
    cx.solid(Polygon([g(t, 0, n)[[0, 2]] for t, n in ((-6.6, 0), (6.6, 0), (6.6, 1.25), (-6.6, 1.25))]).buffer(0), BASE, 43.9)
    for x, z, top in ((-6518.7, -9654.1, 43.0), (-6515.5, -9621.4, 43.0)):  # two obelisks on the forecourt, at their measured places
        revolve(m, "stone", (x, 0, z), [(1.05, BASE), (1.05, 36.9), (.85, 37.1), (.85, 38.0), (.72, 38.1), (.42, 42.4), (.01, top)], 4, shade(STONE, 1.05), 45 - 6, 405 - 6, flat=True)
        cx.solid(Point(x, z).buffer(1.05, 1), BASE, 42.6)


def wing(cx, rng, far):
    """Low wing to the president's house: gate in a rough ground floor, three tall round-headed windows between half columns, balustrade with figures."""
    m = cx.m
    f, L = Frame.edge((-6496.7, -9582.0), (-6495.0, -9566.9), 0)
    p = Polygon([(-6482.1, -9583.6), (-6496.7, -9582.0), (-6495.0, -9566.9), (-6480.3, -9568.5)])
    socle(m, f, 0, L, far)
    rect(m, "stone", f, 0, L, SOCLE, 52.0, 0, shade(STONE, 1.04))
    for h, d in ((50.4, .3), (51.6, .6)):
        box(m, "stone", f, 0, L, h, h + .3, 0, d, STONE2, "ftd")
    c, s = L / 2, L / 5
    for i in range(5):
        t = s * (i + .5)
        if i in (1, 2, 3):
            fill(m, "stone", f, [Op(t, 2.5, 43.5, 48.4, 1.25, 6 if far else 12).ring()], .05, STONE2)
            fill(m, "trim", f, [Op(t, 2.1, 43.7, 48.3, 1.05, 6 if far else 12).ring()], .08, WHITE_)
            on = light(rng)
            for a in range(1 if far else 4):
                w = 2.0 if far else .5
                x = t if far else t - .75 + a * w
                e = 48.3 if far else 48.25 + (.72 if a in (1, 2) else .25)
                for y0, y1 in ((43.8, e),) if far else ((43.8, 45.0), (45.0, 46.2), (46.2, 47.4), (47.4, e)):
                    pane(m, f, x - w / 2 + .04, x + w / 2 - .04, y0, y1 - .07, .11, on)
        elif not far:
            fill(m, "stone", f, [Op(t, 1.9, 43.6, 48.0, .95, 10).ring()], .06, STONE2)
            fill(m, "stone", f, [oval(t, 47.6, .75, .75, 10)], .12, shade(STONE, 1.15))
        if i != 2:
            window(m, f, t, 1.3, 39.0, 41.2, rng, far)
        if not far:
            baluster(m, f, t - s / 2 + .4, t + s / 2 - .4, SOCLE + .3, .25, .8)
            baluster(m, f, t - s / 2 + .4, t + s / 2 - .4, 52.0, .1, 1.1)
            if i in (1, 2, 3):
                for k in (-1, 1):
                    ball(m, f(t + k * .95, 49.4, .1), .3, shade(STONE, 1.12), None, 0, 6, 4)
    if far:
        rect(m, "stone", f, 0, L, 52.0, 53.1, .1, STONE)
    for i in range(6):
        t = min(max(s * i, .35), L - .35)
        box(m, "stone", f, t - .35, t + .35, SOCLE, 50.4, 0, .3, shade(STONE, 1.08), "flr")
        box(m, "stone", f, t - .35, t + .35, 52.0, 53.2, -.1, .35, STONE, "flrtb")
        if 0 < i < 5 and not far:  # figures and vases over the half columns
            q = f(t, 0, .1)
            revolve(m, "stone", (q[0], 0, q[2]), [(.3, 53.2), (.3, 53.4), (.36, 53.9), (.24, 54.6), (.32, 55.0), (.1, 55.35)], 7, STONE2)
            ball(m, (q[0], 55.5, q[2]), .17, STONE2, None, 0, 6, 4)
    fill(m, "stone", f, [Op(c, 2.9, BASE, 41.6, 1.45, 6 if far else 12).ring()], .1, STONE2)
    fill(m, "trim", f, [Op(c, 2.4, BASE, 41.3, 1.2, 6 if far else 12).ring()], .14, lin("#2A2422"))
    g, l = Frame.edge((-6480.3, -9568.5), (-6482.1, -9583.6), 0)
    rect(m, "render", g, 0, l, BASE, 52.3, 0, PLASTER)
    for i in range(4):
        for y0, y1 in ((39.0, 41.4), (44.2, 47.6)):
            window(m, g, l * (i + .5) / 4, 1.35, y0, y1, rng, far)
    flat(m, "slate", p, 52.3, LEAD)
    skirt(m, "stone", p, 51.9, 52.9, STONE)
    cx.solid(p, BASE, 52.9)


def baluster(m, f, t0, t1, y, n, h=1.0):
    """Balustrade with turned posts."""
    box(m, "stone", f, t0, t1, y, y + .2, n - .16, n + .16, STONE, "ftb")
    box(m, "stone", f, t0, t1, y + h - .2, y + h, n - .2, n + .2, STONE, "ftbd")
    k = max(1, int((t1 - t0) / .42))
    for i in range(k):
        t = t0 + (t1 - t0) * (i + .5) / k
        if i % 8 == 0:
            box(m, "stone", f, t - .2, t + .2, y + .2, y + h - .2, n - .15, n + .15, STONE, "flrb")
        else:
            q = f(t, 0, n)
            revolve(m, "stone", (q[0], 0, q[2]), [(.07, y + .2), (.13, y + .42), (.07, y + h - .2)], 4, STONE)


def turret(m, f, t, n, far):
    """Copper turret: square base with the clock, open eight-sided gallery, dome, ball and a great bird with spread wings."""
    c = f(t, 0, n)
    a = np.degrees(np.arctan2(-f.t[2], f.t[0])) + 22.5
    R = lambda prof, col=COPPER, k=8, mat="slate": revolve(m, mat, (c[0], 0, c[2]), prof, k, col, a, a + 360, flat=True)  # noqa: E731
    R([(2.35, 66.0), (2.35, 71.9), (2.75, 72.1), (2.75, 72.5), (2.4, 72.6), (.01, 72.62)])
    R([(2.1, 76.9), (2.75, 77.1), (2.75, 77.5), (2.35, 77.7), (2.2, 78.9), (1.7, 79.9), (.8, 80.6), (.5, 80.8), (.25, 81.9), (.5, 82.1)])
    revolve(m, "slate", (c[0], 0, c[2]), [(.01, 76.88), (2.15, 76.9)][::-1], 8, COPPER2, a, a + 360, flat=True)
    if far:
        for k in range(8):
            b = np.radians(a + 45 * k)
            revolve(m, "slate", (c[0] + 2.2 * np.cos(b), 0, c[2] - 2.2 * np.sin(b)), [(.3, 72.5), (.3, 77.0)], 4, COPPER)
    else:
        for k in range(8):
            b = np.radians(a + 45 * k)
            for d in (-.09, .09):
                revolve(m, "slate", (c[0] + 2.25 * np.cos(b + d), 0, c[2] - 2.25 * np.sin(b + d)), [(.3, 72.5), (.3, 72.8), (.2, 72.9), (.17, 76.5), (.3, 76.7), (.3, 76.95)], 8, COPPER)
            e = np.radians(a + 45 * k + 45)
            p, q = ([c[0] + 2.15 * np.cos(v), 0, c[2] - 2.15 * np.sin(v)] for v in (b, e))
            for y in (72.75, 73.5):
                tube(m, "trim", [(p[0], y, p[2]), (q[0], y, q[2])], .04, DARK, 4, caps=False)
            for s in np.linspace(.1, .9, 8):
                x = np.array(p) + (np.array(q) - p) * s
                tube(m, "trim", [(x[0], 72.6, x[2]), (x[0], 73.5, x[2])], .02, DARK, 3, caps=False)
    for h in (f.at(t, 0, n + 2.35 + .03), Frame(f(t, 0, n - 2.38), -f.t)):  # clock to the river and to the court
        with lit_parts(m, WARM, .7) as q:
            fill(q, "x", h, [oval(0, 69.7, 1.05, 1.05, 10 if far else 20)], .04, lin("#A9BBA2"))
        if far:
            continue
        for k in range(12):
            b = np.radians(30 * k)
            d, s = np.array([np.sin(b), np.cos(b)]), np.array([np.cos(b), -np.sin(b)]) * .045
            fill(m, "trim", h, [np.array([(0, 69.7) + v for v in (d * .75 - s, d * .75 + s, d * .97 + s, d * .97 - s)])], .07, lin("#6B5B2A"))
        for b, r in ((np.radians(320), .5), (np.radians(65), .82)):
            d, s = np.array([np.sin(b), np.cos(b)]), np.array([np.cos(b), -np.sin(b)]) * .05
            fill(m, "trim", h, [np.array([(0, 69.7) + v for v in (-d * .15 - s, -d * .15 + s, d * r)])], .09, DARK)
    ball(m, (c[0], 82.5, c[2]), .55, COPPER, None, 0, 6 if far else 10, 4 if far else 6)
    # bird: body, head turned to the south, two wings of long feathers, tail
    u, v = f.t, f.n
    o = c + (0, 83.1, 0)
    pt = lambda x, y, z: o + u * x + v * z + np.array([0, y, 0])  # noqa: E731
    tube(m, "slate", [pt(0, .2, -.7), pt(0, .8, -.2), pt(0, 1.4, .2), pt(0, 1.75, .35)], [.3, .5, .42, .2], COPPER, 5 if far else 8)
    tube(m, "slate", [pt(0, 1.7, .3), pt(.12, 2.0, .45), pt(.2, 1.98, .75)], [.2, .19, .05], COPPER, 5 if far else 6)
    for s in (-1, 1):
        k = 3 if far else 9
        for i in range(k):
            w = i / (k - 1)
            root, bend = pt(s * (.3 + .9 * w), 1.35 + .75 * w, -.1), pt(s * (1.0 + 1.55 * w), 1.0 + 2.0 * w ** 1.5, -.35 - .1 * w)
            tip = pt(s * (1.1 + 2.0 * w), -.2 + 3.7 * w ** 1.3, -.75)
            wd = (.55 if far else .2) * np.array([-s * .5, .85, 0])
            wd = u * wd[0] + np.array([0, wd[1], 0])
            q = [root - wd, bend - wd, tip, bend + wd, root + wd]
            T = [[q[0], q[1], q[4]], [q[1], q[3], q[4]], [q[1], q[2], q[3]]]
            m.add("slate", T, shade(COPPER, .92 + .16 * (i % 2)))
            m.add("slate", [x[::-1] for x in T], shade(COPPER2, .92 + .16 * (i % 2)))
    q = [pt(-.35, .4, -.7), pt(.35, .4, -.7), pt(.55, -.15, -1.7), pt(-.55, -.15, -1.7)]
    for w in (q, q[::-1]):
        m.add("slate", [w[0], w[1], w[2], w[0], w[2], w[3]], COPPER2)


def rear(cx, rng, far):
    """Higher middle block towards the park; its divisions are not shown on an open photo and follow the ranges beside it."""
    m = cx.m
    f, L = Frame.edge((-6431.2, -9630.4), (-6435.2, -9663.9), 0)
    D = 16.0
    p = Polygon([f(t, 0, n)[[0, 2]] for t, n in ((0, 0), (L, 0), (L, -D), (0, -D))])
    range_(m, f, 0, L, rng, far)
    rect(m, "stone", f, 0, L, EAVE, 62.0, -.02, shade(STONE, 1.05))
    for s in (0, 1):
        g = Frame(f(L, 0, 0), -f.n) if s else Frame(f(0, 0, -D), f.n)
        rect(m, "stone", g, 0, D, BASE, 62.0, 0, STONE)
    b = Frame(f(L, 0, -D), -f.t)
    rect(m, "render", b, 0, L, 55, 62.0, 0, PLASTER)
    for i in range(9):
        t = L * (i + .5) / 9
        window(m, f, t, 1.35, 57.6, 59.9, rng, far)
        window(m, b, t, 1.35, 59.4, 61.2, rng, True)
    skirt(m, "stone", p.buffer(.5, join_style=2), 61.7, 62.1, STONE2)
    from lambertus import roof_face
    Q = lambda t, n: f(t, 62.1, n)  # noqa: E731
    top = [f(8.5, 68.6, -D / 2), f(L - 8.5, 68.6, -D / 2)]
    for face in ([Q(-.5, .5), Q(L + .5, .5), top[1], top[0]], [Q(L + .5, -D - .5), Q(-.5, -D - .5), top[0], top[1]], [Q(-.5, -D - .5), Q(-.5, .5), top[0]], [Q(L + .5, .5), Q(L + .5, -D - .5), top[1]]):
        roof_face(m, face, "slate", TILE)
    cx.solid(p, BASE, 63)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "bezirk", 90, 36.3
    rng = np.random.default_rng(1911)
    outer = Polygon([NW, NE, SE, SW])
    # west front: Frame.edge(NW, SW) looks to the river
    f, L = Frame.edge(NW, SW, 0)
    a, b = 46.1, 69.8  # sides of the central pavilion
    range_(m, f, 9.9, a, rng, far)
    range_(m, f, b, L - 9.9, rng, far)
    dormers(m, f, 10.5, a - 1, far)
    dormers(m, f, b + 1, L - 10.5, far)
    corner(cx, f, -.3, 9.9, -1, rng, far)
    corner(cx, f, L - 9.9, L + .3, 1, rng, far)
    for p, q, t0 in ((SW, SE, 9.7), (SE, NE, 0), (NE, NW, 0)):
        g, l = Frame.edge(p, q, 0)
        if p == SE:
            range_(m, g, 0, 41.5, rng, far, False, 3.9)
            range_(m, g, 73.6, l, rng, far, False, 3.9)
            dormers(m, g, 3, 40, far)
            dormers(m, g, 75, l - 3, far)
        else:
            t1 = l if p == SW else l - 9.7
            range_(m, g, t0, t1, rng, far, False, 3.9)
            dormers(m, g, t0 + 2, t1 - 2, far)
        if not far:  # corner stones
            for c0 in ((0,) if p == SW else (0, l - 1.3) if p == SE else (0,)):
                if p != SW:
                    rect(m, "stone", g, c0, c0 + 1.3, SOCLE, EAVE - .7, .05, STONE)
    # courts: plain plastered walls
    courts = [Polygon(c) for c in COURTS]
    for c in courts:
        for r in rings_of(c):
            for p, q in zip(r, np.roll(r, -1, 0)):
                g, l = Frame.edge(q, p, 0)
                rect(m, "render", g, 0, l, BASE, 58.4, 0, shade(PLASTER, .95))
                k = int(l / 3.9)
                if not far:
                    for i in range(k):
                        for y0, y1 in ROWS:
                            on = light(rng)
                            t = l * (i + .5) / k
                            rect(m, "trim", g, t - .7, t + .7, y0 - .05, y1 + .05, .02, WHITE_)
                            pane(m, g, t - .62, t - .04, y0, y1, .04, on)
                            pane(m, g, t + .04, t + .62, y0, y1, .04, on)
    # roofs: outer slope, ridge, inner slope down to flat metal along the courts; cross wings with their own ridge
    roof(m, outer.buffer(.45, join_style=2), [(0, EAVE + .1, "slate", TILE), (5.9, RIDGE, "slate", TILE), (8.6, 58.6)], crease=20)
    lid = outer.buffer(-8.1, join_style=2)
    for c in courts:
        lid = lid.difference(c)
    flat(m, "slate", lid, 58.55, LEAD)
    from lambertus import roof_face
    for p, q in (((-6503.0, -9624.4), (-6445.0, -9631.2)), ((-6504.0, -9654.4), (-6447.0, -9660.6))):
        g, l = Frame.edge(p, q, 0)
        for s in (-1, 1):
            roof_face(m, [g(0, 58.6, s * 4.2), g(l, 58.6, s * 4.2), g(l, RIDGE, 0), g(0, RIDGE, 0)], "slate", TILE)
    for x, z in ((-6452.5, -9690.2), (-6442.3, -9600.8)):  # round stair towers in the courts
        revolve(m, "render", (x, 0, z), [(2.5, BASE), (2.5, 60.5)], 8 if far else 14, shade(PLASTER, .95))
        revolve(m, "slate", (x, 0, z), [(2.8, 60.4), (2.2, 62.2), (.9, 63.4), (.05, 64.6)], 8 if far else 14, TILE)
    portico(cx, rng, far)
    rear(cx, rng, far)
    wing(cx, rng, far)
    solid = outer
    for c in courts:
        solid = solid.difference(c)
    cx.solid(solid, BASE, 57.5)
    cx.replaced += ["DENW20AL0000l0Xa", "DENW20AL0000l0Xi", "DENW20AL0000TEVY", "DENW20AL0000TEVW"]
    cx.notes = {"clears": {"points": ["n995449059"]}}  # stand-ins that lie inside the walls
    return cx


_ = WHITE
NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """Government building at the Cecilienallee (Bezirksregierung), state of 2005. Own model, built in code (tools/bake/landmarks/bezirksregierung.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions, sculpture and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/bezirksregierung/CREDITS.txt); no photo is part of the model. The shield in the gable is plain, without its arms and lettering.
"""
