"""Arena in Stockum (opened January 2005), state of 2005: square hall-like stadium behind a hanging silver screen, grass bank with stairs,
closed movable roof between two arched trusses, and the two raised hotel wings on its south-east side."""
import numpy as np
from city import RED, WARM, WHITE, lit, name, post
from geom import Frame, box, flat, lin, quad, rect, rings_of, roof, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-9158.0, 0.0, -12361.0)
PLAN = [(-9164.6, -12202.1), (-9313.4, -12396.4), (-9153.1, -12519.2), (-9004.2, -12324.9)]  # south, west, north, east corner
BASE, BANK, LOW, TRUSS, TOP, ROOF = 33.0, 38.0, 44.0, 71.0, 74.5, 74.7
SCREEN, STEEL, GRASS, CONC, WHITE_, DARK, PANE, LETTER = lin("#A4A9AB"), lin("#B4B9BB"), lin("#55663C"), lin("#B3AFA6"), lin("#DADCDA"), lin("#2C3134"), lin("#39464C"), lin("#A8231F")
HOTELS = ([(-9111.6, -12252.7), (-9068.3, -12196.2), (-9054.2, -12207.1), (-9097.5, -12263.5)], [(-9079.9, -12275.2), (-9037.5, -12219.9), (-9023.4, -12230.7), (-9065.8, -12286.0)])
FIELD = [(-9223.0, -12385.2), (-9167.0, -12429.4), (-9095.0, -12338.2), (-9151.0, -12292.6)]
TRUSSES = (((-9268.5, -12356.5), (-9126.8, -12465.3)), ((-9191.5, -12255.9), (-9048.8, -12364.7)))


def screen(m, f, L, rng, far):
    """Hanging louvre screen; what stands behind it shows through as paler and darker stripes. The top strip is open truss work."""
    k = max(1, int(round(L / 8.5)))
    s = L / k

    def sheet(t0, t1, y0, y1, n, c):
        m.add("glass", f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), c, uv=lit(6, WHITE, .1))
    rows = [(LOW, 49, .74), (49, 55, .88), (55, 57, 1.04), (57, 65, .82), (65, TRUSS, .98)]
    for i in range(k):
        for y0, y1, v in rows if not far else [(LOW, TRUSS, .94)]:
            for h in range(1 if far else 2):
                w = s if far else s / 2
                sheet(i * s + h * w, i * s + (h + 1) * w, y0, y1, 0, shade(SCREEN, v * rng.uniform(.95, 1.05)))
        if not far:
            sheet(i * s - .28 if i else 0, i * s + .28, LOW, TRUSS, .04, shade(SCREEN, 1.22))  # columns behind the screen
            sheet(i * s + s / 2 - .05, i * s + s / 2 + .05, LOW, TRUSS, .04, shade(SCREEN, .7))
            if i % 3 == 1:
                a, b = (i * s, 49), ((i + 1) * s, 65)
                q = np.array([(a[0], a[1]), (a[0] + .7, a[1]), (b[0], b[1]), (b[0] - .7, b[1])])[[0, 1, 2, 0, 2, 3]]
                m.add("glass", f(q[:, 0], q[:, 1], .05), shade(SCREEN, 1.16), uv=lit(6, WHITE, .1))
    if far:
        rect(m, "trim", f, 0, L, TRUSS, TOP, 0, shade(SCREEN, 1.12))
        return
    rect(m, "trim", Frame(f(L, 0, 0), -f.t), 0, L, LOW, TOP - 3.5, .25, shade(SCREEN, .5))  # its back
    for y, h in ((TOP - .45, .45), (TRUSS - .1, .3), (LOW - .15, .3)):
        box(m, "trim", f, 0, L, y, y + h, -.3, .1, STEEL, "fbtd")
    for i in range(2 * k + 1):
        t = min(max(i * s / 2, .12), L - .12)
        box(m, "trim", f, t - .1, t + .1, TRUSS, TOP, -.2, 0, STEEL, "flrb")
        if i < 2 * k:
            a, b = ((TRUSS, TOP) if i % 2 else (TOP, TRUSS))
            tube(m, "trim", [f(t, a, -.1), f(t + s / 2, b, -.1)], .09, STEEL, 4, caps=False)
        if i % 2 == 0:
            box(m, "trim", f, t - .12, t + .12, TOP - .6, TOP - .25, -9.2, -.2, STEEL, "lrtd")


def bank(cx, P, far):
    """Grass bank all round with concrete stairs; on the hotel side a concrete front with doors instead."""
    m = cx.m
    roof(m, P.buffer(1.0, join_style=2), [(0, BASE + .2, "render", GRASS), (10.0, BANK, "render", shade(GRASS, 1.05)), (10.4, BANK, "stone", CONC)])
    ring = rings_of(P)[0]
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        f, L = Frame.edge(a, b, 0)
        if f.n[0] > .4 and f.n[2] > .4:  # south-east
            box(m, "stone", f, 0, L, BASE, 40.6, -11, .3, CONC, "flrt")
            if not far:
                for i, t in enumerate(np.arange(7, L - 6, 11.0)):
                    if i % 3 == 2:
                        continue
                    rect(m, "trim", f, t - 2.2, t + 2.2, BASE, 37.4, .34, DARK)
                    for y in np.arange(33.8, 37.3, .5):
                        rect(m, "trim", f, t - 2.2, t + 2.2, y, y + .06, .37, shade(DARK, 1.8))
                box(m, "trim", f, 0, L, 41.5, 41.56, .1, .2, STEEL, "ftbd")
            cx.solid(Polygon([f(t, 0, n)[[0, 2]] for t, n in ((0, -11), (0, .3), (L, .3), (L, -11))]).buffer(0), BASE, 40.6)
        elif not far:
            for t in np.arange(16, L - 10, 21.5):  # stairs with side walls
                p = lambda x, n, dy=.0: (x, BASE + .2 + (1 - n) / 10 * (BANK - BASE - .2) + dy, n)  # noqa: E731
                for j in range(12):
                    n1 = 1.6 - j * .85
                    y = BASE + .5 + (BANK - BASE - .3) * (j + 1) / 12
                    box(m, "stone", f, t, t + 3, y - .6, y, n1 - .9, n1, shade(CONC, 1.05 if j % 2 else .92), "ft")
                for x in (t - .3, t + 3):
                    q = [p(x, 1.6, .9), p(x, -9, .9)]
                    for w0, w1, sg in ((x, x, 1), (x + .3, x + .3, 0)):
                        r = [(w0, BASE, 1.6), (w0, BASE, -9), (w1, q[1][1], -9), (w1, q[0][1], 1.6)]
                        quad(m, "stone", f, *(r[::-1] if sg else r), CONC)
                    quad(m, "stone", f, (x, q[0][1], 1.6), (x + .3, q[0][1], 1.6), (x + .3, q[1][1], -9), (x, q[1][1], -9), CONC)
                    rect(m, "stone", f, x, x + .3, BASE, q[0][1], 1.6, CONC)


def hotel(cx, ring, rng, far):
    """Slab of five floors with pale panels, raised on round columns; free passage underneath."""
    m = cx.m
    p = Polygon(ring)
    y0, y1 = 41.6, 56.4
    for r in rings_of(p):
        for a, b in zip(r, np.roll(r, -1, 0)):
            f, L = Frame.edge(a, b, 0)
            rect(m, "trim", f, 0, L, y0, y1, 0, WHITE_)
            k = max(1, int(round(L / 4.3)))
            for j in range(5):
                y = y0 + 1.0 + j * 2.8
                if not far:
                    rect(m, "trim", f, 0, L, y - .55, y - .5, .02, shade(WHITE_, .6))
                    rect(m, "trim", f, 0, L, y - .1, y + 1.5, .01, shade(WHITE_, .86))
                for i in range(k):
                    t = L * (i + .5) / k
                    for x in ((-.95, .05), (.1, 1.1)) if not far else ((-.95, 1.1),):
                        on = rng.uniform(.4, .9) if rng.random() < .35 else .03
                        m.add("glass", f([t + x[0], t + x[1], t + x[1], t + x[0], t + x[1], t + x[0]], [y, y, y + 1.4, y, y + 1.4, y + 1.4], .04), PANE, uv=lit(6, WARM, -on))
    flat(m, "slate", p, y1, shade(WHITE_, .8))
    flat(m, "stone", p, y0, shade(CONC, .7), up=False)
    f, L = Frame.edge(ring[0], ring[1], 0)
    side = 1 if p.contains(Point(f(L / 2, 0, 3)[[0, 2]])) else -1
    for t in np.arange(8, L, 9.0):
        for n in (2.0, 15.5):
            q = f(t, 0, side * n)
            if not far:
                post(m, q[0], q[2], BASE, y0, .8, CONC, 8)
            cx.solid(Point(q[0], q[2]).buffer(.4, 1), BASE, y0, top=False)
    cx.solid(p, y0, y1)



def trusses(m, far):
    for a, b in TRUSSES:
        f, L = Frame.edge(a, b, 0)
        k = 8 if far else 22
        t = np.linspace(0, L, k + 1)
        top = 79.0 + 9.2 * np.sin(np.pi * t / L) ** .7
        for n in ((0,) if far else (-1.6, 1.6)):
            for r, y in ((.45, top), (.4, np.full(k + 1, 76.9))):
                tube(m, "trim", f(t, y, n), r, STEEL, 4)
            for i in range(k + 1):
                tube(m, "trim", [f(t[i], 76.9, n), f(t[i], top[i], n)], .22, STEEL, 4, caps=False)
                if i < k:
                    u, v = (76.9, top[i + 1]) if i < k / 2 else (top[i], 76.9)
                    tube(m, "trim", [f(t[i], u, n), f(t[i + 1], v, n)], .2, STEEL, 4, caps=False)
        if not far:
            for i in range(k + 1):
                tube(m, "trim", [f(t[i], top[i], -1.6), f(t[i], top[i], 1.6)], .15, STEEL, 4, caps=False)
    if not far:  # rails of the movable roof
        P = np.array(FIELD)
        for u in (0, .25, .5, .75, 1):
            a, b = P[0] + (P[1] - P[0]) * u, P[3] + (P[2] - P[3]) * u
            tube(m, "trim", [(a[0], 86.0, a[1]), (b[0], 86.0, b[1])], .4, STEEL, 4)
            for v in np.linspace(.08, .92, 6):
                q = a + (b - a) * v
                tube(m, "trim", [(q[0], 82, q[1]), (q[0], 86, q[1])], .18, STEEL, 4, caps=False)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "arena", 90, 33.5
    rng = np.random.default_rng(2005)
    P = Polygon(PLAN)
    bank(cx, P, far)
    ring = rings_of(P)[0]
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        f, L = Frame.edge(a, b, 0)
        screen(m, f, L, rng, far)
        for t in ((30,) if far else (30, L - 30)):  # plain word, not the sign of the sponsor
            name(m, f, t, 58, .2, "ARENA", 5.2, LETTER, .7, RED, .1, 1.2)
        if not far:
            for t in np.arange(4.25, L, 8.5):  # concrete columns under the screen
                box(m, "stone", f, t - .4, t + .4, BASE, LOW + .5, -2.2, -1.4, CONC, "flr")
    core = P.buffer(-11, join_style=2)  # concourse behind, dark by day, lit at night
    for r in rings_of(core):
        for a, b in zip(r, np.roll(r, -1, 0)):
            f, L = Frame.edge(a, b, 0)
            k = max(1, int(round(L / (25 if far else 8.5))))
            for i in range(k):
                x0, x1 = L * i / k, L * (i + 1) / k
                c = shade(PANE, rng.uniform(.6, 1.1))
                m.add("glass", f([x0, x1, x1, x0, x1, x0], [BANK, BANK, 46, BANK, 46, 46], 0), c, uv=lit(6, WARM, -rng.uniform(.3, .9)))
            rect(m, "trim", f, 0, L, 46, ROOF, 0, shade(SCREEN, .6))
            if not far:
                box(m, "stone", f, 0, L, 41.6, 42.1, 0, .9, CONC, "ftd")
    lid = P if far else P.buffer(-8.5, join_style=2)
    if not far:
        skirt(m, "trim", lid, ROOF - 2.0, ROOF, shade(WHITE_, .8))
        flat(m, "trim", lid.difference(core), ROOF - 2.0, shade(WHITE_, .55), up=False)
    roof(m, lid, [(0, ROOF, "slate", WHITE_), (50, 76.3, "slate", WHITE_)])
    F = Polygon(FIELD)
    skirt(m, "trim", F, 75.5, 82.0, shade(WHITE_, .8))
    roof(m, F, [(0, 82.0, "slate", shade(WHITE_, .95)), (30, 83.0, "slate", shade(WHITE_, .95))])
    if not far:
        q = np.array(FIELD)
        for u in np.linspace(.125, .875, 7):  # joints between the roof panels
            a, b = q[0] + (q[3] - q[0]) * u, q[1] + (q[2] - q[1]) * u
            g, l = Frame.edge(a, b, 0)
            box(m, "trim", g, 0, l, 82.0, 83.1, -.2, .2, shade(STEEL, .7), "fbt")
    trusses(m, far)
    for h in HOTELS:
        hotel(cx, h, rng, far)
    cx.solid(P.buffer(-9, join_style=2), BASE, ROOF)
    cx.solid(P.buffer(-1, join_style=2), BASE, 37.0)
    cx.replaced += ["DENW20AL0000" + i for i in ("kvZM", "PvRL", "kvTW", "kvTL")] + ["DENW20AL0001bfR2"]
    return cx



NOTES = {"farDistance": 420, "skyline": True}
CREDITS = """Arena in Stockum with its hotel, state of 2005. Own model, built in code (tools/bake/landmarks/arena.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/arena/CREDITS.txt); no photo is part of the model. Names of sponsors and of the hotel are left out; the screen carries only the plain word ARENA.
"""
