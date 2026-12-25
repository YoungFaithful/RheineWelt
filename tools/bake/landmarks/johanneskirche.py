"""Johanneskirche at the Martin-Luther-Platz (Kyllmann and Heyden, 1881), state of 2005: church of red brick with ledges, galleries and
rose windows of sandstone, tower of 87 m with clocks on four sides, green copper spire and four corner turrets."""
import numpy as np
from city import WARM, WHITE, ball, lit, lit_parts, revolve
from geom import Frame, Op, box, fill, flat, lin, oval, rect, rings_of, roof, shade, skirt, tube, wall
from lambertus import roof_face
from schloss import Ctx
from shapely.geometry import Point, Polygon
from shapely.geometry import box as sbox
from shapely.ops import unary_union

ANCHOR = (-5850.0, 0.0, -8128.0)
T0, U, V = np.array([-5865.7, -8114.4]), np.array([.718, -.696]), np.array([.696, .718])  # tower, along the nave (north-east), to the right of it
BASE, SILL, AISLE, EAVE, RIDGE = 36.6, 41.4, 55.2, 60.0, 69.0
BRICK, BRICK2, SAND, SAND2, LEDGE, TILE = lin("#924B36"), lin("#763C2C"), lin("#A89878"), lin("#8C7E62"), lin("#5B5445"), lin("#443C38")
GLASS_, COPPER, COPPER2, DARK, GOLD, LEAD = lin("#4B5553"), lin("#86B89B"), lin("#6C9C82"), lin("#1E1F20"), lin("#D9B65A"), lin("#33363A")
W = lambda a, b: T0 + a * U + b * V  # noqa: E731


def fr(p, q, out):
    """Frame of the wall between two local points with its outside towards `out` (local direction)."""
    f, L = Frame.edge(W(*p), W(*q), 0)
    o = out[0] * U + out[1] * V
    if f.n[0] * o[0] + f.n[2] * o[1] < 0:
        f, L = Frame.edge(W(*q), W(*p), 0)
    return f, L


def world(p):
    return Polygon([W(a, b) for a, b in p.exterior.coords])


def ledge(m, f, t0, t1, y, d=.35, h=.4, col=LEDGE):
    box(m, "stone", f, t0, t1, y, y + h, 0, d, col, "ftdlr")


def pane(m, f, ring, n, on, col=GLASS_):
    q = ring.mean(0)
    T = np.array([[q, a, b] for a, b in zip(ring, np.roll(ring, -1, 0))]).reshape(-1, 2)
    m.add("glass", f(T[:, 0], T[:, 1], n), col, uv=lit(len(T), WARM, -on))


def tall(m, f, t, w, y0, y1, on, far):
    """Round-headed window: sandstone frame, two mullions, three small circles in the head."""
    if far:
        return pane(m, f, Op(t, w, y0, y1, w / 2, 4).ring(), .06, on)
    fill(m, "brick", f, [Op(t, w + 1.5, y0 - .1, y1 + .75, w / 2 + .75).ring()], .03, shade(BRICK, .8))
    fill(m, "stone", f, [Op(t, w + .8, y0 - .35, y1 + .4, w / 2 + .4).ring()], .06, SAND)
    pane(m, f, Op(t, w, y0, y1, w / 2).ring(), .09, on)
    s = y1 - w / 2
    for x in (-w / 6, w / 6):
        rect(m, "stone", f, t + x - .07, t + x + .07, y0, s - .1, .13, SAND)
    for x, y, r in ((0, y1 - w * .2, w * .17), (-w * .28, s + .02, w * .16), (w * .28, s + .02, w * .16)):
        k = np.linspace(0, 2 * np.pi, 11)[:-1]
        o, i = (np.column_stack([t + x + q * np.cos(k), y + q * np.sin(k)]) for q in (r, r - .12))
        fill(m, "stone", f, [o, i[::-1]], .13, SAND)
    for y in np.arange(y0 + 1.4, s - .4, 1.4):
        rect(m, "trim", f, t - w / 2, t + w / 2, y, y + .06, .11, DARK)


def balustrade(m, f, t0, t1, y, far, h=1.15, n=.12):
    rect(m, "stone", f, t0, t1, y, y + h, n, SAND)
    if far:
        return
    k = max(1, int(round((t1 - t0) / 1.25)))
    s = (t1 - t0) / k
    for i in range(k):
        c, r = t0 + s * (i + .5), .36
        rect(m, "stone", f, c - r - .06, c + r + .06, y + .18, y + h - .18, n + .02, LEDGE)
        for a in (0, np.pi / 4, np.pi / 2, 3 * np.pi / 4):
            d, e = np.array([np.cos(a), np.sin(a)]) * r, np.array([-np.sin(a), np.cos(a)]) * .045
            fill(m, "stone", f, [np.array([(c, y + h / 2) + v for v in (-d - e, d - e, d + e, -d + e)])], n + .04, SAND)
    box(m, "stone", f, t0, t1, y + h, y + h + .14, 0, n + .1, SAND2, "ftd")


def gallery(m, f, t, w, k, y0, y1, far, open_=None):
    """Row of k small round arches on columns before a shaded back wall."""
    if far:
        return rect(m, "stone", f, t - w / 2, t + w / 2, y0, y1, .04, shade(SAND, .45))
    s = w / k
    ops = [Op(t - w / 2 + s * (i + .5), s * .66, y0, y1 - .25, s * .33, 6) for i in range(k)]
    fill(m, "stone", f, [np.array([(t - w / 2 - .2, y0 - .02), (t + w / 2 + .2, y0 - .02), (t + w / 2 + .2, y1 + .1), (t - w / 2 - .2, y1 + .1)])], .02, SAND)
    for i, o in enumerate(ops):
        pane(m, f, o.ring(), .045, .04, DARK if open_ is None or i in open_ else BRICK2)
    for i in range(1, k):
        x = t - w / 2 + s * i
        box(m, "stone", f, x - .13, x + .13, y0, y1 - s * .33 - .35, .02, .2, SAND, "flr")
        box(m, "stone", f, x - .2, x + .2, y1 - s * .33 - .45, y1 - s * .33 - .2, .02, .26, SAND2, "flrd")


def frieze(m, f, t0, t1, y, far):
    """Round-arch frieze under an eave with the eave itself."""
    if not far:
        k = max(1, int((t1 - t0) / .75))
        s = (t1 - t0) / k
        rect(m, "stone", f, t0, t1, y - 1.0, y, .1, SAND2)
        for i in range(k):
            fill(m, "brick", f, [Op(t0 + s * (i + .5), s * .6, y - 1.0, y - .3, s * .3, 4).ring()], .12, shade(BRICK2, .55))
    ledge(m, f, t0 - .1, t1 + .1, y, .55, .35)


def rose(m, f, t, y, R, on, far):
    """Rose window in a square field of brick with sandstone frame."""
    q = R * 1.12
    if not far:
        fill(m, "stone", f, [np.array([(t - q, y - q), (t + q, y - q), (t + q, y + q), (t - q, y + q)])], .05, SAND)
        fill(m, "brick", f, [np.array([(t - q + .35, y - q + .35), (t + q - .35, y - q + .35), (t + q - .35, y + q - .35), (t - q + .35, y + q - .35)])], .07, BRICK)
    fill(m, "stone", f, [oval(t, y, R, R, 12 if far else 32)], .1, SAND)
    r = R * .74
    if far:
        return pane(m, f, oval(t, y, r, r, 12), .13, on)
    fill(m, "stone", f, [oval(t, y, r * 1.12, r * 1.12, 32)], .12, SAND2)
    fill(m, "stone", f, [oval(t, y, r, r, 32)], .14, SAND)
    for i in range(12):
        a = 2 * np.pi * i / 12
        pane(m, f, oval(t + .81 * r * np.cos(a), y + .81 * r * np.sin(a), r * .165, r * .165, 10), .17, on)
    for i in range(6):
        a = 2 * np.pi * (i + .5) / 6
        d, e = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)])
        pane(m, f, np.array([(t, y) + d * u * r + e * v * r for u, v in ((.16, -.05), (.36, -.17), (.56, -.15), (.6, 0), (.56, .15), (.36, .17), (.16, .05))]), .17, on)
    pane(m, f, oval(t, y, r * .1, r * .1, 8), .17, on)


def portal(m, f, t, rng, far, w=8.4):
    """Sandstone entrance with round arch, row of small arches over it."""
    rect(m, "stone", f, t - w / 2, t + w / 2, BASE, 44.8, .05, SAND)
    gallery(m, f, t, w - 1.2, 6, 45.3, 47.7, far, (1, 2, 3, 4))
    ledge(m, f, t - w / 2, t + w / 2, 44.6, .3, .3, SAND2)
    if not far:
        for s in (-1, 1):
            rect(m, "brick", f, t + s * 3.35 - .5, t + s * 3.35 + .5, 38.6, 44.2, .07, BRICK)
        fill(m, "stone", f, [Op(t, 5.0, BASE, 43.9, 2.5).ring()], .09, SAND2)
        fill(m, "stone", f, [Op(t, 4.2, BASE, 43.4, 2.1).ring()], .12, SAND)
    pane(m, f, Op(t, 3.4, 38.2, 42.8, 1.7).ring(), .15, .5, shade(SAND, .35))
    rect(m, "trim", f, t - 1.25, t + 1.25, 38.2, 41.2, .18, lin("#3A2A22"))
    for i in range(4):
        box(m, "stone", f, t - 2.4 - .3 * i, t + 2.4 + .3 * i, BASE, 38.2 - .2 * i, 0, .4 + .35 * i, SAND2, "ftlr")


def shell(m, p, y1, far):
    """Brick walls round a local polygon with dark plinth ledge."""
    w = world(p)
    skirt(m, "brick", w, BASE, y1, BRICK)
    skirt(m, "stone", w.buffer(.18, join_style=2), BASE, 38.0, shade(LEDGE, .8))
    if not far:
        skirt(m, "stone", w.buffer(.3, join_style=2), SILL, SILL + .4, LEDGE)
        g = w.buffer(.3, join_style=2)
        flat(m, "stone", g.difference(w), SILL + .4, LEDGE)


def pier(m, a, b, r, y1, far, cap=None):
    """Rounded corner pier with a slate cap."""
    if far:
        return
    q = W(a, b)
    ang = np.degrees(np.arctan2(-U[1], U[0])) + 22.5
    revolve(m, "brick", (q[0], 0, q[1]), [(r, BASE), (r, y1)], 8, shade(BRICK, .95), ang, ang + 360, flat=True)
    if cap:
        revolve(m, "slate", (q[0], 0, q[1]), [(r + .25, y1 - .1), (r + .2, y1 + .2), (.05, y1 + cap)], 8, LEAD, ang, ang + 360, flat=True)
    for y in (SILL, 53.2, y1 - .5):
        if y < y1:
            revolve(m, "stone", (q[0], 0, q[1]), [(r + .02, y - .05), (r + .2, y + .1), (r + .2, y + .35), (r + .02, y + .5)], 8, LEDGE, ang, ang + 360, flat=True)


def body(cx, far):
    m = cx.m
    rng = np.random.default_rng(1881)
    on = lambda: rng.uniform(.45, .85)  # noqa: E731
    seg = 3 if far else 8
    sector = lambda c, a0, a1, r: Polygon([c] + [(c[0] + r * np.cos(np.radians(k)), c[1] + r * np.sin(np.radians(k))) for k in np.linspace(a0, a1, seg + 1)])  # noqa: E731
    apse = Polygon([(46 + 7.6 * np.sin(k), 7.6 * np.cos(k)) for k in np.linspace(0, np.pi, seg + 1)])
    cross = unary_union([sbox(6, -7.6, 46.05, 7.6), sbox(24.3, -18, 37.3, 18), apse]).buffer(0)
    block = sbox(-5.4, -14.2, 6.2, 14.2)
    low = unary_union([sbox(6, -12, 16, 12), *[sector((x, s * 7.4), *sorted((90 * s, a)), 9.3) for x, s, a in ((24.35, 1, 180), (24.35, -1, -180), (37.25, 1, 0), (37.25, -1, 0))]])
    low = low.buffer(.01).difference(cross.buffer(.01)).difference(block)
    shell(m, block, EAVE, far)
    shell(m, cross, EAVE, far)
    for g in low.geoms:
        shell(m, g, AISLE, far)
        w = world(g)
        flat(m, "slate", w, AISLE, shade(LEAD, 1.3))
        for r in rings_of(w):  # open stone parapet over the aisles
            for a, b in zip(r, np.roll(r, -1, 0)):
                f, L = Frame.edge(a, b, 0)
                if world(cross).buffer(.3).contains(Point((a + b) / 2)) or world(block).buffer(.3).contains(Point((a + b) / 2)) or L < .4:
                    continue
                ledge(m, f, 0, L, AISLE - .5, .35, .4)
                balustrade(m, f, 0, L, AISLE - .1, far, 1.0)
                box(m, "stone", f, 0, L, AISLE, AISLE + 1.0, -.15, -.14, SAND2, "b")
    e, r = EAVE + .3, RIDGE + .2  # main roof, face by face: nave and choir, transept with hips, cone over the apse
    up = lambda a, b, y: (W(a, b)[0], y, W(a, b)[1])  # noqa: E731
    for s in (-1, 1):
        roof_face(m, [up(-3, s * 8.1, e), up(46, s * 8.1, e), up(46, 0, r), up(-3, 0, r)], "slate", TILE)
        for q in (-7, 7):
            roof_face(m, [up(30.8 + q, 0, e), up(30.8 + q, s * 18.5, e), up(30.8, s * 11.5, r), up(30.8, 0, r)], "slate", TILE)
        roof_face(m, [up(23.8, s * 18.5, e), up(37.8, s * 18.5, e), up(30.8, s * 11.5, r)], "slate", TILE)
    k = np.linspace(-np.pi / 2, np.pi / 2, seg + 1)
    for u, v in zip(k, k[1:]):
        roof_face(m, [up(46 + 8.1 * np.cos(u), 8.1 * np.sin(u), e), up(46 + 8.1 * np.cos(v), 8.1 * np.sin(v), e), up(46, 0, r)], "slate", TILE)
    roof(m, world(block).buffer(.5, join_style=2), [(0, EAVE + .3, "slate", TILE), (6.0, 65.4, "slate", TILE)], crease=20)
    for p in (cross, block):
        for q in rings_of(world(p)):
            for a, b in zip(q, np.roll(q, -1, 0)):
                f, L = Frame.edge(a, b, 0)
                if L > .8:
                    frieze(m, f, 0, L, EAVE, far or L < 1.2)
    for s in (-1, 1):
        f, L = fr((-5.4, s * 7.1), (-5.4, s * 14.2), (-1, 0))
        t = L / 2
        tall(m, f, t, 3.2, 42.0, 51.4, on(), far)
        gallery(m, f, t, 4.8, 4, 55.2, 57.5, far)
        balustrade(m, f, t - 2.7, t + 2.7, 53.7, far)
        f, L = fr((-5.4, s * 14.2), (6.2, s * 14.2), (0, s))
        tall(m, f, L / 2, 3.2, 44.6, 51.4, on(), far)
        gallery(m, f, L / 2, 6.0, 5, 55.2, 57.5, far)
        balustrade(m, f, L / 2 - 3.4, L / 2 + 3.4, 53.7, far)
        rect(m, "stone", f, L / 2 - 2.6, L / 2 + 2.6, BASE, 43.6, .05, SAND)  # side door
        if not far:
            fill(m, "stone", f, [Op(L / 2, 3.6, BASE, 42.9, 1.8).ring()], .08, SAND2)
            box(m, "stone", f, L / 2 - 2.2, L / 2 + 2.2, BASE, 38.0, 0, 1.2, SAND2, "ftlr")
        pane(m, f, Op(L / 2, 2.4, 38.0, 42.2, 1.2).ring(), .11, .4, shade(SAND, .35))
        rect(m, "trim", f, L / 2 - .9, L / 2 + .9, 38.0, 40.8, .14, lin("#3A2A22"))
        f, L = fr((6.4, s * 12), (15.0, s * 12), (0, s))  # aisle, two windows, square windows under them
        for i in range(2):
            t = L * (i + .5) / 2
            tall(m, f, t, 2.5, 44.0, 52.2, on(), far)
            for x in (-.85, 0, .85):
                x0, x1 = t + x - .34, t + x + .34
                m.add("glass", f([x0, x1, x1, x0, x1, x0], [38.9, 38.9, 41, 38.9, 41, 41], .07), GLASS_, uv=lit(6, WARM, -.3))
        for c, a in (((24.35, s * 7.4), 138), ((37.25, s * 7.4), 42)):  # rounded chapels beside the transept
            q = lambda k, r=9.3: (c[0] + r * np.cos(np.radians(k)), c[1] + s * r * np.sin(np.radians(k)))  # noqa: E731
            r = 9.3 * np.cos(np.radians(45 / seg)) + .12
            f, L = fr(q(a - 10, r), q(a + 10, r), (np.cos(np.radians(a)), s * np.sin(np.radians(a))))
            tall(m, f, L / 2, 2.2, 42.6, 51.6, on(), far)
            gallery(m, f, L / 2, 2.6, 3, 38.8, 40.6, far)
        f, L = fr((24.3, s * 18), (37.3, s * 18), (0, s))  # transept front
        rose(m, f, L / 2, 53.2, 3.9, .7, far)
        portal(m, f, L / 2, rng, far)
        for a in (24.3, 37.3):
            pier(m, a, s * 18, 1.15, EAVE + .1, far)
        for a, b in ((-5.4, 14.2), (6.0, 14.2)):
            pier(m, a, s * b, 1.0, EAVE + .1, far)
        for a in (24.0, 37.6):
            pier(m, a, s * 16.6, 1.0, 56.4, far, .8)
    for k in ((-55, 0, 55) if not far else (0,)):  # apse
        d = np.array([np.cos(np.radians(k)), np.sin(np.radians(k))])
        e = np.array([-d[1], d[0]])
        c = np.array([46, 0]) + d * (6.7 if far else 7.62)
        f, L = fr(c - e * 2, c + e * 2, d)
        tall(m, f, L / 2, 2.2, 42.8, 51.4, on(), far)
        gallery(m, f, L / 2, 3.0, 3, 55.0, 57.5, far)
        balustrade(m, f, L / 2 - 1.6, L / 2 + 1.6, 53.6, far)
    for p, y in ((block, EAVE), (cross, EAVE), *((g, AISLE) for g in low.geoms)):
        cx.solid(world(p), BASE, y)


def square(h):
    return sbox(-h, -h, h, h)


SIDES = (((-1, 0), (0, 1)), ((0, 1), (1, 0)), ((1, 0), (0, 1)), ((0, -1), (1, 0)))


def tower(cx, far):
    m = cx.m
    H0, H1, H2 = 7.1, 6.8, 4.55
    skirt(m, "brick", world(square(H0)), BASE, 60.0, BRICK)
    skirt(m, "stone", world(square(H0 + .25)), BASE, 38.0, shade(LEDGE, .8))
    skirt(m, "brick", world(square(H1)), 60.0, 70.0, BRICK)
    flat(m, "stone", world(square(H0 + .3)), 61.3, SAND2)
    for k, (d, e) in enumerate(SIDES):
        d, e = np.array(d, float), np.array(e, float)
        face = lambda h: fr(d * h - e * h, d * h + e * h, d)  # noqa: E731
        if k == 0:
            f, L = face(H0)
            portal(m, f, L / 2, None, far)
            rose(m, f, L / 2, 53.2, 4.2, .75, far)
            if not far:
                for y in (44.9, 48.4, 57.9):
                    ledge(m, f, .6, L - .6, y, .3, .3, SAND2)
        f, L = face(H0)
        frieze(m, f, 0, L, 60.0, far)
        balustrade(m, f, 1.0, L - 1.0, 60.35, far, 1.1, .05)
        f, L = face(H1)  # middle floor with one window
        if not far:
            for a, b in ((1.7, 2.3), (L - 2.3, L - 1.7), (4.0, 4.9), (L - 4.9, L - 4.0)):
                rect(m, "stone", f, a, b, 61.3, 69.4, .05, SAND)
            for a, b in ((1.7, 4.4), (L - 4.4, L - 1.7)):
                rect(m, "stone", f, a, b, 66.2, 66.7, .07, SAND2)
        if k in (0, 2):
            fill(m, "stone", f, [Op(L / 2, 4.2, 61.3, 69.0, 2.1, 6 if far else 12).ring()], .06, SAND)
            tall(m, f, L / 2, 2.1, 62.4, 67.6, .5, far)
        frieze(m, f, 0, L, 70.0, far)
        balustrade(m, f, .9, L - .9, 70.4, far, 1.5, .05)
        # upper tower
        f, L = face(H2)
        rect(m, "stone", f, 0, L, 70, 75.2, 0, SAND)
        rect(m, "brick", f, 0, L, 75.2, 91.4, 0, BRICK)
        gallery(m, f, L / 2, 5.6, 5, 72.0, 74.4, far, (1, 2, 3))
        ledge(m, f, -.3, L + .3, 75.0, .4, .45)
        c = L / 2
        if not far:
            fill(m, "stone", f, [Op(c, 5.0, 76.2, 89.0, 2.5, 14).ring()], .04, SAND2)
            fill(m, "stone", f, [Op(c, 4.5, 76.2, 88.7, 2.25, 14).ring()], .08, SAND)
        else:
            fill(m, "stone", f, [Op(c, 4.7, 76.2, 88.8, 2.35, 6).ring()], .05, SAND)
        fill(m, "trim", f, [Op(c, 3.7, 78.2, 88.3, 1.85, 6 if far else 14).ring()], .12, DARK)
        balustrade(m, f, c - 1.9, c + 1.9, 76.6, far, 1.4, .14)
        if not far:
            for y in np.arange(78.4, 83.9, .55):  # sound louvres
                box(m, "trim", f, c - 1.8, c + 1.8, y, y + .16, .12, .3, lin("#33302C"), "ftd")
            for x in (-.62, .62):
                rect(m, "trim", f, c + x - .06, c + x + .06, 78.2, 84.3, .32, lin("#33302C"))
        for a, b in ((0, 1.35), (L - 1.35, L)):  # corner piers
            box(m, "brick", f, a, b, 76.0, 91.2, 0, .28, shade(BRICK, .96), "flr")
            if not far:
                for y in (77.9, 85.6, 89.5):
                    box(m, "stone", f, a - .05, b + .05, y, y + .4, 0, .42, LEDGE, "flrtd")
        # clock: gilt bars and hands before the dark head of the arch
        with lit_parts(m, WARM, 1.2) as q:
            y = 86.3
            for h in range(12):
                a = np.radians(30 * h)
                v, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * .13
                fill(q, "x", f, [np.array([(c, y) + v * r + s * z for r, z in ((1.5, -1), (1.5, 1), (2.1, 1), (2.1, -1))])], .36, GOLD)
            for a, r, z in ((np.radians(45), 1.0, .13), (np.radians(160), 1.75, .1)):
                v, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)]) * z
                fill(q, "x", f, [np.array([(c, y) + i for i in (-v * .4 - s, -v * .4 + s, v * r + s * .6, v * r - s * .6)])], .4, GOLD)
        frieze(m, f, 0, L, 91.2, far)
        ledge(m, f, -.4, L + .4, 91.5, .75, .4)
        balustrade(m, f, .5, L - .5, 91.9, far, 1.1, .3)
    flat(m, "stone", world(square(H1)), 71.0, SAND2)
    flat(m, "stone", world(square(H2 + .3)), 92.0, SAND2)
    ang = np.degrees(np.arctan2(-U[1], U[0]))
    at = lambda a, b: (lambda q: (q[0], 0, q[1]))(W(a, b))  # noqa: E731
    for sa in (-1, 1):
        for sb in (-1, 1):
            c = at(sa * (H1 - .5), sb * (H1 - .5))  # round corners of the middle floor
            n = 6 if far else 10
            revolve(m, "brick", c, [(1.5, 60.2), (1.5, 70.0)], n, BRICK)
            revolve(m, "stone", c, [(1.5, 69.6), (2.0, 70.0), (2.0, 70.4), (1.6, 70.5), (1.6, 71.9), (1.75, 72.0), (.01, 72.05)], n, SAND2)
            c = at(sa * (H0 - .3), sb * (H0 - .3))
            revolve(m, "brick", c, [(1.05, BASE), (1.05, 60)], n - 2, shade(BRICK, .95))
            c = at(sa * (H2 + .05), sb * (H2 + .05))  # corner turrets of the top
            revolve(m, "stone", c, [(.75, 91.6), (.75, 93.3)], n - 2, SAND2)
            revolve(m, "brick", c, [(.6, 93.3), (.6, 96.0)], n - 2, BRICK)
            revolve(m, "stone", c, [(.6, 95.9), (.9, 96.2), (.9, 96.6)], n - 2, LEDGE)
            revolve(m, "slate", c, [(.9, 96.6), (.5, 97.0), (.14, 100.3), (.3, 100.5), (.02, 101.6)], 4 if far else 8, COPPER)
            if not far:
                ball(m, (c[0], 101.8, c[2]), .24, COPPER, None, 0, 6, 4)
    # spire on eight sides
    c, n = at(0, 0), 8
    ring = lambda *p, col=COPPER: revolve(m, "slate", c, list(p), n, col, ang + 22.5, ang + 382.5, flat=True)  # noqa: E731
    ring((3.7, 92.0), (3.45, 92.6), (2.75, 103.4))
    ring((2.75, 103.4), (3.15, 103.7), (3.15, 104.3), (2.6, 104.6), col=COPPER2)
    ring((2.6, 104.6), (2.45, 106.8), (2.6, 107.0), (2.15, 107.4))
    ring((2.15, 107.4), (1.05, 116.6))
    ring((1.05, 116.6), (1.5, 117.1), (1.5, 117.5), (.75, 118.0), col=COPPER2)
    ring((.75, 118.0), (.3, 119.6), (.42, 119.8), (.18, 120.2), (.12, 121.4))
    ball(m, (c[0], 122.1, c[2]), .75, COPPER, None, 0, 6 if far else 12, 4 if far else 8)
    if not far:
        for i in range(8):
            a = np.radians(ang + 45 * i)
            o = np.array([np.cos(a), -np.sin(a)])
            f = Frame((c[0], 0, c[2]), (-np.sin(a), 0, -np.cos(a)))
            if f.n[0] * o[0] + f.n[2] * o[1] < 0:
                f = Frame((c[0], 0, c[2]), (np.sin(a), 0, np.cos(a)))
            fill(m, "trim", f, [oval(0, 105.7, .42, .42, 10)], 2.56, DARK)
            rect(m, "trim", f, -.18, .18, 98.0, 98.8, 3.14, DARK)
            for x in (-1, 1):  # ribs on the edges
                pts = [f(x * r * .414, y, r + .02) for r, y in ((3.45, 92.6), (2.75, 103.3))], [f(x * r * .414, y, r + .02) for r, y in ((2.15, 107.4), (1.05, 116.6))]
                for p in pts:
                    tube(m, "trim", p, .07, COPPER2, 4, caps=False)
    for h, y0, y1 in ((H0, BASE, 60), (H1 + .6, 60, 72), (H2 + .3, 72, 93)):
        cx.solid(world(square(h)), y0, y1)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    cx.m.group, cx.m.eave, cx.m.base = "johannes", 125, 37.5
    body(cx, far)
    tower(cx, far)
    cx.replaced += ["DENW20AL0000qYJh"]
    cx.notes = {"clears": {"points": ["n10047969124", "n10047969125", "n10047969126"]}}  # stand-ins that lie inside the walls
    return cx


_ = WHITE, wall
NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """Johanneskirche, state of 2005. Own model, built in code (tools/bake/landmarks/johanneskirche.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/johanneskirche/CREDITS.txt); no photo is part of the model.
"""
