"""Old town hall at the Marktplatz with its stair tower and curved gables, and the rider Jan Wellem in front of it; state of 2005,
in winter (the creeper on the front is bare). The two western wings stay plain houses of the city."""
import numpy as np
from city import WARM, ball, lit, lit_parts, revolve
from geom import Clay, Frame, box, fill, flat, lin, railing, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

A, B = np.array([-6600.0, -8325.1]), np.array([-6557.1, -8331.7])  # the front, west to east
E2, N1, N2 = np.array([-6557.2, -8340.1]), np.array([-6569.8, -8343.3]), np.array([-6602.3, -8336.4])
R1, R2 = np.array([-6601.1, -8330.8]), np.array([-6557.2, -8338.5])  # ridge
OUTLINE = [B, E2, (-6569.0, -8338.2), N1, N2, A]
T, RT = np.array([-6569.25, -8329.75]), 2.75  # stair tower
Q = np.array([-6570.05, -8299.55])  # the rider
ANCHOR = (-6572.0, 0.0, -8318.0)
BASE, EAVE, RIDGE = 34.5, 47.4, 54.6
BRICK, BRICK2, STONE, SLATE, BLUE, WHITE_, COPPER = lin("#8A5B45"), lin("#7C5240"), lin("#B5A383"), lin("#4C4F53"), lin("#2F5F8C"), lin("#D9D8CF"), lin("#6FA58E")
GLASS_, GOLD, DARK, PLINTH = lin("#46545C"), lin("#C9A23C"), lin("#25292C"), lin("#C9C3B4")
GLOW = .55


def window(m, f, t, y0, y1, w, on, far, off=.02):
    if not far:
        with lit_parts(m, WARM, GLOW * .7) as q:
            rect(q, "x", f, t - w / 2 - .14, t + w / 2 + .14, y0 - .22, y0, off + .05, STONE)
            rect(q, "x", f, t - w / 2 - .1, t + w / 2 + .1, y1, y1 + .26, off + .03, shade(BRICK, 1.15))
    m.add("glass", f([t - w / 2, t + w / 2, t + w / 2, t - w / 2, t + w / 2, t - w / 2], [y0, y0, y1, y0, y1, y1], off), GLASS_, uv=lit(6, WARM, -on))
    if far:
        return
    for x in np.linspace(-w / 2, w / 2, 5):
        k = .05 if abs(x) in (0, w / 2) else .02
        rect(m, "trim", f, t + x - k, t + x + k, y0, y1, off + .03, WHITE_ if k < .05 else BLUE)
    for y in np.linspace(y0, y1, 6):
        rect(m, "trim", f, t - w / 2, t + w / 2, y - .02, y + .02, off + .025, WHITE_)


def gable(m, f, t, w, far, back):
    """Curved gable with its little roof running back into the main roof."""
    h = w / 2
    r = [(h, EAVE), (h + .05, 48.5), (h - .35, 49.4), (h - 1.0, 50.1), (h - 1.25, 50.9), (h - 1.35, 51.7), (h - 1.8, 52.5), (h - 2.45, 53.2), (.85, 53.5), (.75, 54.1), (.4, 54.6), (0, 54.75)]
    r = r[::3] + r[-1:] if far else r
    ring = np.array(r + [(-a, y) for a, y in r[:-1]][::-1]) + (t, 0)
    fill(m, "brick", f, [ring], .06, BRICK)
    fill(m, "brick", Frame(f.o, -f.t), [np.column_stack([-ring[:, 0], ring[:, 1]])[::-1]], .3, BRICK2)
    if not far:
        with lit_parts(m, WARM, GLOW) as q:
            tube(q, "x", f(ring[:, 0], ring[:, 1], -.12), .17, STONE, 5)
            rect(q, "x", f, t - h, t + h, 50.75, 50.95, .08, STONE)
        for s in (-1, 1):
            ball(m, f(t + s * (h - 1.3), 51.5, 0), .2, COPPER, None, 0, 6, 4)
            fill(m, "trim", f, [np.column_stack([t + s * 2.0 + .3 * np.cos(k := np.linspace(0, 2 * np.pi, 9)[:-1]), 49.5 + .3 * np.sin(k)])], .08, STONE)
            fill(m, "trim", f, [np.column_stack([t + s * 2.0 + .2 * np.cos(k), 49.5 + .2 * np.sin(k)])], .1, DARK)
        ball(m, f(t, 55.0, 0), .28, STONE, None, 0, 6, 4)
    window(m, f, t, 48.6, 50.5, 1.35, .7 if back else .04, far, .08)
    k, d = (RIDGE - EAVE) / 6.9, h - .3
    top = EAVE + d * 1.25
    a, b, c = f(t - d, EAVE, -.3), f(t + d, EAVE, -.3), f(t, top, -.3)
    e = f(t, top, -(top - EAVE) / k)
    m.add("slate", [a, c, e], SLATE)
    m.add("slate", [c, b, e], SLATE)


def tower(cx, far):
    m = cx.m
    ang = -np.degrees(np.arctan2(B[1] - A[1], B[0] - A[0])) + 22.5  # one side parallel to the front
    at = (T[0], 0, T[1])
    kw = dict(a0=ang, a1=ang + 360, flat=True)
    revolve(m, "brick", at, [(RT, BASE), (RT, 53.0)], 8, BRICK, **kw)
    with lit_parts(m, WARM, GLOW) as q:
        for y in (39.0, 43.2, 47.4, 49.9):
            revolve(q, "trim", at, [(RT, y - .12), (RT + .14, y), (RT + .14, y + .14), (RT, y + .3)], 8, STONE, **kw)
        revolve(q, "trim", at, [(RT, 52.3), (RT + .25, 52.75), (RT + .3, 53.05)], 8, STONE, **kw)
    revolve(m, "slate", at, [(RT + .75, 52.95), (2.75, 53.9), (1.9, 55.3), (1.1, 56.5)], 8, SLATE, **kw)
    revolve(m, "trim", at, [(RT, 53.0), (RT + .75, 52.95)], 8, DARK, **kw)
    revolve(m, "trim", at, [(.95, 56.4), (.95, 58.0)], 8, lin("#5E8073"), **kw)
    revolve(m, "slate", at, [(1.25, 57.95), (.75, 58.9), (.3, 60.0), (.05, 61.8)], 8, SLATE, **kw)
    tube(m, "trim", [(T[0], 61.6, T[1]), (T[0], 63.4, T[1])], .05, DARK, 4)
    ball(m, (T[0], 62.2, T[1]), .16, GOLD, None, 0, 6, 4)
    u = (B - A) / np.hypot(*(B - A))
    f = Frame((T[0], 0, T[1]), (u[0], 0, u[1]))
    g = f.at(0, 0, RT)
    n = 10 if far else 20
    ring = lambda r: np.column_stack([r * np.cos(k := np.linspace(0, 2 * np.pi, n + 1)[:-1]), 51.2 + r * np.sin(k)])  # noqa: E731
    with lit_parts(m, WARM, 1.1) as q:
        fill(q, "x", g, [ring(.82)], .05, lin("#D8D4C4"))
    if far:
        return
    fill(m, "trim", g, [ring(.42)], .07, DARK)
    for h in range(12):
        d = np.array([np.sin(np.radians(30 * h)), np.cos(np.radians(30 * h))])
        s = np.array([d[1], -d[0]]) * .035
        fill(m, "trim", g, [np.array([(0, 51.2) + d * .55 - s, (0, 51.2) + d * .78 - s, (0, 51.2) + d * .78 + s, (0, 51.2) + d * .55 + s])[::-1]], .08, DARK)
    for a, r in ((325, .42), (60, .72)):
        d = np.array([np.sin(np.radians(a)), np.cos(np.radians(a))])
        s = np.array([d[1], -d[0]]) * .05
        fill(m, "trim", g, [np.array([(0, 51.2) - s, (0, 51.2) + s, (0, 51.2) + d * r])], .1, GOLD)
    window(m, g, 0, 47.9, 49.6, 1.1, .5, far)
    window(m, g, 0, 44.0, 45.8, 1.0, .04, far)
    with lit_parts(m, WARM, .8) as q:  # niche with a figure, stone panel, blue door
        rect(q, "x", g, -.65, .65, 40.0, 42.7, .05, STONE)
        rect(q, "x", g, -.8, .8, 37.5, 38.8, .05, STONE)
    revolve(m, "stone", tuple(g(0, 40.2, .25)), [(.3, 0), (.22, .9), (.27, 1.35), (.1, 1.55), (.14, 1.75), (.02, 1.9)], 8, STONE)
    rect(m, "trim", g, -.65, .65, BASE, 37.1, .05, BLUE)
    for k in range(-3, 4):  # stone corners
        a = np.radians(45 * k + 22.5)
        s = Frame(f(RT / np.cos(np.pi / 8) * np.sin(a), 0, RT / np.cos(np.pi / 8) * np.cos(a)), f.t)
        for i, y in enumerate(np.arange(35.2, 52, .75)):
            tube(m, "stone", [s(0, y, 0), s(0, y + .4, 0)], .12 + .06 * (i % 2), STONE, 4, caps=False)


def rider(cx, far):
    m = cx.m
    f = Frame((Q[0], 0, Q[1]), (.993, 0, -.115))  # the horse looks east
    r = lambda a, b: Polygon([f(x, 0, n)[[0, 2]] for x, n in ((-a, -b), (a, -b), (a, b), (-a, b))])  # noqa: E731
    with lit_parts(m, WARM, .5) as q:
        skirt(q, "x", r(2.35, 1.5), 35.9, 38.45, PLINTH)
    for a, b, y0, y1 in ((2.75, 1.9, 34.9, 35.5), (2.5, 1.65, 35.5, 35.9), (2.55, 1.7, 38.45, 38.75)):
        skirt(m, "stone", r(a, b), y0, y1, PLINTH)
        flat(m, "stone", r(a, b), y1, PLINTH)
    flat(m, "stone", r(2.55, 1.7), 38.45, PLINTH, up=False)
    skirt(m, "trim", r(2.4, 1.5), 38.75, 38.95, COPPER)
    flat(m, "trim", r(2.4, 1.5), 38.95, COPPER)
    if not far:
        for s in (1, -1):
            g = Frame(f(0, 0, s * 1.5), f.t * s)
            rect(m, "stone", g, -1.35, 1.35, 36.5, 38.0, .03, shade(PLINTH, .85))
            for x in (-1.75, 1.75):
                rect(m, "trim", g, x - .08, x + .08, 36.4, 38.0, .03, GOLD)
    c = Clay(.09)
    p = lambda x, y, z=0.0: np.array([x, y, z], float)  # noqa: E731
    c.limb(p(-.95, 1.75), p(.75, 1.8), .5, .46)  # body, chest and rump
    c.ball(p(-.95, 1.75), .56)
    c.ball(p(.8, 1.78), .5)
    c.limb(p(.85, 1.95), p(1.45, 2.75), .38, .24)  # neck and head
    c.limb(p(1.42, 2.82), p(1.85, 2.42), .2, .12)
    for s in (-1, 1):
        c.ball(p(1.38, 3.05, s * .09), .07)
        z = s * .27
        up = s < 0  # the right foreleg is raised
        c.limb(p(.85, 1.5, z), p(1.2, 1.0, z) if up else p(.85, .8, z), .19, .12)
        c.limb(p(1.2, 1.0, z) if up else p(.85, .8, z), p(1.0, .5, z) if up else p(.85, .08, z), .11, .08)
        b = -.25 if up else .15
        c.limb(p(-1.1, 1.45, z), p(-1.25 + b, .8, z), .24, .12)
        c.limb(p(-1.25 + b, .8, z), p(-1.15 + b, .08, z), .11, .09)
        c.limb(p(0, 2.25, s * .2), p(.2, 1.5, s * .52), .19, .13)  # legs of the rider
        c.limb(p(.2, 1.5, s * .52), p(.12, .95, s * .55), .12, .09)
        c.limb(p(0, 3.05, s * .27), p(.2, 2.65, s * .42), .13, .1)  # arms
        c.limb(p(.2, 2.65, s * .42), p(.62, 2.72, s * .22), .1, .08)
    c.limb(p(-1.4, 1.95), p(-1.75, 1.5), .13, .16)  # tail
    c.limb(p(-1.75, 1.5), p(-1.75, .5), .17, .07)
    c.limb(p(0, 2.25), p(0, 3.0), .3, .31)
    c.ball(p(.03, 3.42), .19)
    c.ball(p(-.06, 3.38), .22)  # long wig
    c.limb(p(.03, 3.58), p(.03, 3.72), .17, .13)  # the elector's crown
    c.limb(p(.62, 2.72, .22), p(1.0, 3.0, .3), .05, .05)  # staff
    V, N, soft = c.mesh(.2 if far else .1)
    at = f(V[..., 0], V[..., 1] + 38.93, V[..., 2])
    N = N[..., 0, None] * f.t + N[..., 1, None] * np.array([0, 1.0, 0]) + N[..., 2, None] * f.n
    m.add("trim", at, soft[..., None] * np.array(COPPER), N=N)
    cx.solid(r(2.75, 1.9), BASE, 38.9)
    rail = [(-6577.5, -8305.25), (-6565.0, -8306.6), (-6563.6, -8295.5), (-6576.0, -8294.0)]
    for a, b in zip(rail, rail[1:] + rail[:1]):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        if far:
            tube(m, "trim", [(a[0], 36.4, a[1]), (b[0], 36.4, b[1])], .05, DARK, 3)
            continue
        n = int(L / .22)
        for y in (35.35, 36.3):
            tube(m, "trim", [(a[0], y, a[1]), (b[0], y, b[1])], .03, DARK, 4, caps=False)
        for i in range(n):
            x, z = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
            big = i % 11 == 0
            revolve(m, "trim", (x, 0, z), [(.06 if big else .016, 35.0), (.06 if big else .016, 36.55)], 3, DARK)
            revolve(m, "trim", (x, 0, z), [(.09 if big else .04, 36.5), (.003, 36.85 if big else 36.7)], 3, GOLD)
    cx.solid(Polygon(rail).buffer(.08).difference(Polygon(rail).buffer(-.08)), BASE, 36.5, top=False)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "rathaus", 65, BASE
    rng = np.random.default_rng(1573)
    f, L = Frame.edge(A, B, 0)
    rect(m, "brick", f, 0, 18.2, BASE, EAVE, 0, shade(BRICK, 1.12))
    rect(m, "brick", f, 18.2, L, BASE, EAVE, .06, BRICK)
    with lit_parts(m, WARM, GLOW) as q:
        rect(q, "x", f, 0, L, BASE, 35.6, .09, STONE)
        for y in (39.1, 43.3):
            rect(q, "x", f, 18.2, L, y, y + .22, .1, STONE)
        rect(q, "x", f, 0, L, EAVE - .3, EAVE, .16, STONE)
        if not far:
            for t in (18.35, L - .15):
                for i, y in enumerate(np.arange(35.7, EAVE - .4, .7)):
                    rect(q, "x", f, t - .28 - .1 * (i % 2), t + .28 + .1 * (i % 2) if t < 20 else L, y, y + .4, .09, STONE)
    lamp = lambda: rng.uniform(.4, .9) if rng.random() < .3 else .04  # noqa: E731
    for y0, y1 in ((36.3, 38.5), (40.2, 42.5), (44.4, 46.5)):
        for t in np.linspace(1.4, 16.8, 7):
            window(m, f, t, y0, y1, 1.35, lamp(), far)
        for t in (19.9, 21.9, 26.3, 34.7, 37.2, 39.8):
            window(m, f, t, y0, y1, 1.3, lamp(), far, .09)
        if y0 > 40:
            window(m, f, 24.1, y0, y1 + (.4 if y0 < 43 else 0), 1.5, .8, far, .12)
    with lit_parts(m, WARM, .8) as q:  # portal with balcony
        rect(q, "x", f, 22.95, 25.25, BASE, 43.4, .1, STONE)
        box(q, "x", f, 22.5, 25.7, 39.0, 39.35, .1, 1.0, STONE, "flrtd")
    rect(m, "trim", f, 23.4, 24.8, BASE, 37.4, .13, BLUE)
    rect(m, "trim", f, 23.4, 24.8, 37.6, 38.5, .13, DARK)
    if not far:
        railing(m, np.array([f(t, 0, n)[[0, 2]] for t, n in ((22.6, .1), (22.6, .92), (25.6, .92), (25.6, .1))]), 39.35, .95, DARK)
    gable(m, f, 23.0, 7.4, far, True)
    gable(m, f, 37.2, 7.4, far, False)
    # east end with its half gable
    g, W = Frame.edge(B, E2, 0)
    rect(m, "brick", g, 0, W, BASE, EAVE, 0, BRICK)
    e = [(0, EAVE), (.1, 48.6), (.9, 49.6), (1.6, 50.3), (2.0, 51.6), (3.2, 52.6), (4.4, 53.6), (5.8, 54.4), (6.0, 55.6), (6.9, 56.2), (7.7, 55.6), (7.8, 54.6), (W, 53.2), (W, EAVE)]
    fill(m, "brick", g, [np.array(e)[::-1]], 0, BRICK)
    fill(m, "brick", Frame(g.o, -g.t), [np.array([(-a, y) for a, y in e])], .45, BRICK2)
    tube(m, "stone", g([a for a, _ in e[:-1]], [y for _, y in e[:-1]], -.2), .24, COPPER, 4)
    revolve(m, "trim", tuple(g(6.9, 56.2, -.2)), [(.3, 0), (.24, 1.2), (.4, 1.35), (.03, 2.4)], 6, COPPER)
    for y0, y1 in ((36.3, 38.5), (40.2, 42.5), (44.4, 46.5), (49.0, 50.7)):
        for t in (2.0, 4.4, 6.8) if y0 < 48 else (4.4, 6.6):
            window(m, g, t, y0, y1, 1.2, lamp(), far)
    # back and west end
    for a, b in ((np.array([-6569.0, -8338.2]), N1), (N1, N2), (N2, A)):
        g, W = Frame.edge(a, b, 0)
        rect(m, "brick", g, 0, W, BASE, EAVE - .7, 0, BRICK2)
        if W > 20:
            for y0, y1 in ((36.3, 38.3), (40.2, 42.3), (44.2, 46.0)):
                for t in np.linspace(2, W - 2, 6 if far else 11):
                    window(m, g, t, y0, y1, 1.2, lamp(), far)
    # main roof
    up = lambda p, y: (p[0], y, p[1])  # noqa: E731
    o = f(np.array([0, L]), EAVE, .35)
    for quad4 in ((tuple(o[0]), tuple(o[1]), up(R2, RIDGE), up(R1, RIDGE)), (up(N1, EAVE - .8), up(N2, EAVE - .8), up(R1, RIDGE), up(R1 + (R2 - R1) * .74, RIDGE)),
                  (up(np.array([-6569.0, -8338.2]), 53.2), up(N1, EAVE - .8), up(R1 + (R2 - R1) * .74, RIDGE)),
                  (up(E2, 52.8), up(np.array([-6569.0, -8338.2]), 53.2), up(R1 + (R2 - R1) * .74, RIDGE), up(R2, RIDGE))):
        p = np.array(quad4)
        for i in range(1, len(p) - 1):
            t = np.array([p[0], p[i], p[i + 1]])
            m.add("slate", t if np.cross(t[1] - t[0], t[2] - t[0])[1] > 0 else t[::-1], SLATE)
    m.add("brick", [up(A, EAVE - .7), up(R1, RIDGE), up(N2, EAVE - .7)], BRICK2)
    tower(cx, far)
    rider(cx, far)
    cx.solid(Polygon(OUTLINE), BASE, EAVE)
    cx.solid(Point(T).buffer(RT + .1, 2), BASE, 53)
    cx.replaced += ["DENW20AL00009Sx9", "DENW20AL0000ZXVL", "DENW20AL0000QP8e"]
    return cx


NOTES = {"farDistance": 240}
CREDITS = """Old town hall and Jan Wellem monument, state of 2005. Own model, built in code (tools/bake/landmarks/rathaus.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/rathaus/CREDITS.txt); no photo is part of the model. The town's coat of arms over the doors is left out.
"""
