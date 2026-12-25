"""Tonhalle (planetarium of 1926), state of 2005: round brick drum with 46 pillars and pointed windows under a copper dome, on a square
base with brick buttresses; stone groups at the northern steps, the golden Pallas Athene at the bridge ramp."""
import numpy as np
from city import WARM, WHITE, ball, lit, lit_parts, post, revolve
from geom import Clay, Frame, box, fill, flat, lin, quad, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-6509.6, 0.0, -8997.5)
C = np.array([-6509.6, -8997.5])
BASE, TERRACE, TOP = 34.8, 45.4, 56.7
BRICK, BRICK2, STONE, COPPER, COPPER2, GOLD, PANE, DARK = lin("#6C4A3E"), lin("#583C33"), lin("#A09A8C"), lin("#7DA99B"), lin("#5F8D80"), lin("#C79A35"), lin("#3A4850"), lin("#242628")
FLOOR = lin("#84655A")
OUT = [(-6549.2, -8961.0), (-6486.5, -8961.0), (-6486.5, -8964.3), (-6473.3, -8964.0), (-6472.0, -9023.0), (-6467.0, -9023.0), (-6467.0, -9032.0), (-6480.0, -9032.0), (-6504.5, -9036.0),
       (-6512.8, -9036.3), (-6538.0, -9033.0), (-6538.0, -9034.3), (-6551.0, -9034.3), (-6551.0, -9025.0), (-6547.2, -9025.0)]
DOME = [(18.5, 56.9), (17.4, 58.2), (16.2, 59.8), (14.4, 61.7), (12.2, 63.5), (9.8, 65.3), (7.2, 66.8), (4.6, 67.9), (2.1, 68.7)]


def figure(m, f, parts, col, step, y=0.0, k=.06):
    c = Clay(k)
    for p in parts:
        c.ball(*p) if len(p) == 2 else c.limb(*p)
    P, N, soft = c.mesh(step)
    N = N[..., 0, None] * f.t + N[..., 1, None] * np.array([0, 1.0, 0]) + N[..., 2, None] * f.n
    m.add("trim", f(P[..., 0], P[..., 1] + y, P[..., 2]), soft[..., None] * np.array(col), N=N)


def drum(cx, far, rng):
    m, n = cx.m, 46
    at = (C[0], 0, C[1])
    r = 24.0
    revolve(m, "brick", at, [(r, TERRACE - .2), (r, TOP - 2.6)], n, BRICK2)
    revolve(m, "brick", at, [(r + .15, TOP - 2.6), (r + .55, TOP - .4)], n if far else 92, lambda i, j, h: shade(BRICK, 1.0 if far or j % 2 else .86))  # diaper brickwork
    revolve(m, "trim", at, [(r + .15, TOP - 2.62), (r, TOP - 2.6)][::-1], n, BRICK2)
    revolve(m, "slate", at, [(r + .55, TOP - .4), (r + .75, TOP - .35), (r + .75, TOP), (DOME[0][0], TOP + .1)], n, lin("#6E6B64"))
    a = np.linspace(0, 360, n, endpoint=False) + 360 / n / 2
    for i, g in enumerate(a):
        k = np.radians(g)
        f = Frame((C[0] + r * np.cos(k), 0, C[1] - r * np.sin(k)), (-np.sin(k), 0, -np.cos(k)))
        with lit_parts(m, WARM, lambda y: np.where(y < 47, .75, .04)) as q:  # floodlit from the terrace
            box(q, "x", f, -.5, .5, TERRACE, 54.2, 0, 1.25, BRICK, "flrt")
        if not far:
            box(m, "brick", f, -.53, .53, 48.9, 49.05, 0, 1.3, BRICK2, "flrtd")
        k = np.radians(g + 180 / n)
        f = Frame((C[0] + (r + .04) * np.cos(k) * .998, 0, C[1] - (r + .04) * np.sin(k) * .998), (-np.sin(k), 0, -np.cos(k)))
        ring = np.array([(-.95, TERRACE + .1), (.95, TERRACE + .1), (.95, 51.2), (0, 52.3), (-.95, 51.2)])
        on = rng.uniform(.7, 1.5)
        T = [(0, 1, 2), (0, 2, 3), (0, 3, 4)]
        P = f(ring[:, 0], ring[:, 1], .06)
        m.add("glass", P[np.array(T)], PANE, uv=lit(9, WARM, -on))
        if not far:
            for y in np.arange(46.6, 51.3, 1.15):
                rect(m, "trim", f, -.95, .95, y, y + .07, .08, DARK)
    seg = n if far else 92
    revolve(m, "slate", at, DOME[::2] if far else DOME, seg, lambda i, j, h: shade(COPPER, 1.0 + .06 * ((j * 7 + i * 3) % 5 - 2) / 2), crease=60)
    revolve(m, "slate", at, [(2.5, 68.6), (2.3, 68.95), (.3, 69.5)], 12, COPPER2)
    if not far:
        for g in a:
            k = np.radians(g)
            tube(m, "slate", [(C[0] + q * np.cos(k), h + .05, C[1] - q * np.sin(k)) for q, h in DOME], .07, COPPER2, 3, caps=False)
    tube(m, "trim", [(C[0], 69.4, C[1]), (C[0], 71.2, C[1])], .07, GOLD, 5)
    ball(m, (C[0], 71.6, C[1]), .28, GOLD, None, 0, 8, 4)
    for i in range(0 if far else 12):  # the star
        k = np.radians(30 * i)
        tube(m, "trim", [(C[0], 71.6, C[1]), (C[0] + .1 * np.cos(k), 71.6 + .85 * np.sin(k), C[1] + .85 * np.cos(k))], .035, GOLD, 3)
    cx.solid(Point(C).buffer(r + .6, 5), TERRACE - 1, TOP)


def buttresses(cx, a, b, step, y, far, windows=False, rng=None, skip=lambda x, z: False):
    m = cx.m
    f, L = Frame.edge(a, b, 0)
    n = max(1, int(round(L / step)))
    for i in range(n + 1):
        t = i * L / n
        x, _, z = f(t, 0, 0)
        if i < n and windows and not skip(x, z):
            c = t + L / n / 2
            for k, (y0, y1) in enumerate(((38.6, 41.0), (41.2, 43.4))):
                m.add("glass", f([c - 1.0, c + 1.0, c + 1.0, c - 1.0, c + 1.0, c - 1.0], [y0, y0, y1, y0, y1, y1], .04), PANE, uv=lit(6, WARM, -(rng.uniform(.4, 1.0) if rng.random() < .4 else .03)))
                if not far:
                    rect(m, "trim", f, c - 1.0, c + 1.0, (y0 + y1) / 2 - .04, (y0 + y1) / 2 + .04, .06, DARK)
        if skip(x, z):
            continue
        box(m, "brick", f, t - .42, t + .42, BASE, y, -.3, .95, BRICK, "flrb")
        box(m, "stone", f, t - .46, t + .46, y, y + .14, -.34, 1.0, STONE, "flrbt")
        if not far:  # the slanting cheek between wall and buttress
            for s in (-1, 1):
                p = [(t + s * .42, y - 1.2, 0), (t + s * 1.0, y - 4.5, 0), (t + s * .42, y - 4.5, .75)]
                m.add("brick", [f(*q) for q in (p if s > 0 else p[::-1])], BRICK2)
        cx.solid(Polygon([f(u, 0, v)[[0, 2]] for u, v in ((t - .42, 0), (t + .42, 0), (t + .42, .95), (t - .42, .95))]), BASE, y, top=False)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "tonhalle", 72, 36.0
    rng = np.random.default_rng(1926)
    drum(cx, far, rng)
    body = Polygon(OUT)
    skirt(m, "brick", body, BASE, TERRACE, BRICK2)
    skirt(m, "stone", body.buffer(.06, join_style=2), BASE, 37.9, STONE)
    flat(m, "stone", body.difference(Point(C).buffer(23.5)), TERRACE, FLOOR)
    cx.solid(body, BASE, TERRACE)
    ring = OUT
    corner = lambda x, z: z > -8971.5  # noqa: E731  steps and paths run close to the wall there
    buttresses(cx, (-6547.2, -9023.5), (-6549.0, -8972.0), 3.4, 46.3, far, True, rng, corner)
    buttresses(cx, (-6473.1, -8972.0), (-6472.1, -9021.5), 3.1, 46.3, far, True, rng, lambda x, z: z > -8971.5 or -9003.5 < z < -8989.0)
    buttresses(cx, ring[7], (-6503.0, -9035.8), 3.0, 46.2, far)
    buttresses(cx, (-6514.3, -9036.1), ring[10], 3.0, 46.2, far)
    for a, b in (((-6551.0, -9034.3), (-6551.0, -9025.0)), ((-6538.0, -9034.3), (-6551.0, -9034.3)), ((-6467.0, -9032.0), (-6480.0, -9032.0)), ((-6467.0, -9023.0), (-6467.0, -9032.0))):  # stone corner halls
        f, L = Frame.edge(a, b, 0)
        rect(m, "stone", f, 0, L, BASE, TERRACE + 1.0, .1, STONE)
        rect(m, "stone", Frame(f(L, 0, 0), -f.t), 0, L, TERRACE, TERRACE + 1.0, .25, STONE)
        quad(m, "stone", f, (0, TERRACE + 1.0, .1), (L, TERRACE + 1.0, .1), (L, TERRACE + 1.0, -.25), (0, TERRACE + 1.0, -.25), STONE)
        for i in range(3):
            rect(m, "trim", f, L * (.16 + .26 * i), L * (.32 + .26 * i), 36.5, 44.0, .13, DARK)
    # entrance block to the Ehrenhof with its own lower row of buttresses
    g, L = Frame.edge((-6503.2, -9040.3), (-6514.0, -9040.6), 0)
    porch = Polygon([(-6503.2, -9035.8), (-6503.2, -9040.3), (-6514.0, -9040.6), (-6514.0, -9036.1)])
    skirt(m, "brick", porch, BASE, 42.6, BRICK2)
    flat(m, "stone", porch, 42.6, FLOOR)
    cx.solid(porch, BASE, 42.6)
    for t in np.linspace(.45, L - .45, 6):
        box(m, "brick", g, t - .42, t + .42, BASE, 43.4, -.4, .55, BRICK, "flrb")
        box(m, "stone", g, t - .46, t + .46, 43.4, 43.54, -.4, .6, STONE, "flrbt")
    for t0, t1 in ((2.6, 4.1), (4.9, 5.9), (6.9, 8.2)):
        m.add("glass", g([t0, t1, t1, t0, t1, t0], [37.9, 37.9, 40.6, 37.9, 40.6, 40.6], .06), PANE, uv=lit(6, WARM, -2.0))
    for i in range(5):
        box(m, "stone", g, 1.6, L - 1.6, BASE, 37.85 - i * .19, 0, .35 + i * .32, STONE, "flrt")
    for x, sgn in ((-6521.6, 1), (-6496.4, -1)):  # the stone groups on their pedestals
        f = Frame((x, 0, -9040.6), (-1, 0, 0))
        box(m, "stone", f, -1.45, 1.45, BASE, 37.9, -1.05, 1.05, shade(STONE, .85), "flrbt")
        box(m, "stone", f, -1.25, 1.25, 37.9, 40.5, -.9, .9, STONE, "flrbt")
        cx.solid(Polygon([f(u, 0, v)[[0, 2]] for u, v in ((-1.45, -1.05), (1.45, -1.05), (1.45, 1.05), (-1.45, 1.05))]), BASE, 42.0, top=False)
        s = sgn
        figure(m, f, [((-.9 * s, .25, 0), (.9 * s, .25, 0), .32, .3), ((-.55 * s, .4, 0), (-.5 * s, 1.35, 0), .36, .33), ((-.48 * s, 1.85, .03), .24), ((.15 * s, .4, .05), (.12 * s, 1.3, .05), .33, .3), ((.12 * s, 1.8, .08), .23),
                      ((-.75 * s, 1.3, .1), (-1.05 * s, .5, .2), .14, .1), ((-.3 * s, 1.25, .2), (.1 * s, .9, .45), .12, .1), ((.15 * s, .5, .2), (.75 * s, .75, .55), .2, .16), ((.75 * s, .75, .55), (.95 * s, .1, .6), .15, .11),
                      ((.4 * s, 1.25, .1), (.75 * s, 1.0, .3), .12, .1), ((.75 * s, 1.0, .3), (.8 * s, 1.5, .3), .1, .1)], shade(STONE, .62), .22 if far else .11, 40.5)
    # tall brick pier at the ramp, and Pallas Athene on a low one at the end of the wall (place after the aerial photo)
    f = Frame((-6486.9, 0, -8959.8), (1, 0, 0))
    box(m, "brick", f, -.8, .8, 42.5, 54.1, -.75, .75, BRICK, "flrb")
    box(m, "stone", f, -.85, .85, 54.1, 54.3, -.8, .8, STONE, "flrbtd")
    cx.solid(Polygon([f(u, 0, v)[[0, 2]] for u, v in ((-.8, -.75), (.8, -.75), (.8, .75), (-.8, .75))]), 42.5, 54, top=False)
    f = Frame((-6464.4, 0, -8963.3), (.87, 0, -.5))
    box(m, "brick", f, -.6, .6, 36.5, 44.9, -.6, .6, BRICK, "flrb")
    box(m, "stone", f, -.65, .65, 44.9, 45.1, -.65, .65, STONE, "flrbt")
    cx.solid(Polygon([f(u, 0, v)[[0, 2]] for u, v in ((-.6, -.6), (.6, -.6), (.6, .6), (-.6, .6))]), 36.5, 47.5, top=False)
    k = .62
    limbs = [((0, .1, 0), (0, 2.6, 0), .56, .4), ((0, 2.6, 0), (0, 3.6, 0), .38, .48), ((0, 3.75, 0), (0, 4.1, 0), .16, .15), ((0, 4.4, .02), .29), ((0, 4.4, -.22), .18), ((-.2, .05, .4), (-.2, .05, .7), .13, .1), ((.2, .05, .4), (.2, .05, .7), .13, .1),
             ((-.45, 3.6, 0), (-.7, 2.95, .15), .16, .13), ((-.7, 2.95, .15), (-.95, 3.1, .62), .12, .09), ((.45, 3.6, 0), (.62, 2.8, .02), .16, .13), ((.62, 2.8, .02), (.55, 1.95, .15), .12, .1)]
    figure(m, f, [tuple(tuple(k * w for w in v) if isinstance(v, tuple) else k * v for v in p) for p in limbs], GOLD, .16 if far else .075, 45.1, .04)
    tube(m, "trim", [f(-.6, 45.1, .4), f(-.6, 49.0, .4)], .025, GOLD, 4)
    # canopy of the east entrance, open below
    can = Polygon([(-6471.4, -9001.6), (-6457.0, -9001.3), (-6456.8, -8990.2), (-6471.4, -8990.5)])
    skirt(m, "trim", can, 41.5, 42.1, lin("#8C8C8C"))
    flat(m, "trim", can, 42.1, lin("#777777"))
    with lit_parts(m, WARM, 1.0) as q:
        flat(q, "x", can, 41.5, lin("#BDB8AC"), up=False)
    cx.solid(can, 41.5, 42.1, top=False)
    for x, z in ((-6460.0, -9000.6), (-6460.0, -8991.3)):
        post(m, x, z, BASE, 41.5, .3, lin("#6C6C6C"), 8)
        cx.solid(Point(x, z).buffer(.2, 1), BASE, 41.5, top=False)
    m.add("glass", (d := Frame.edge((-6472.6, -8990.6), (-6472.4, -9001.4), 0)[0])([.4, 10.4, 10.4, .4, 10.4, .4], [37.7, 37.7, 41.3, 37.7, 41.3, 41.3], .3), PANE, uv=lit(6, WARM, -1.8))
    _ = d
    for x, z in [(-6547.6, z) for z in np.arange(-9018, -8965, 13.0)] + [(x, -8962.2) for x in (-6535, -6521, -6499)]:  # globe lamps of the terrace
        post(m, x, z, TERRACE, 48.6, .1, DARK, 4)
        for s in (-.35, .35):
            ball(m, (x, 48.7, z + s), .24, lin("#D9D4C0"), WARM, 3.0, 6 if far else 8, 4)
    cx.replaced += ["DENW20AL00009RVg", "DENW20AL0000ChUM"]
    cx.notes = {"clears": {"points": ["n829887219", "n831256462", "n829887218", "n831256456", "n829879411"]}}  # stand-ins for the stone groups
    return cx


_ = (WHITE, fill)
NOTES = {"farDistance": 380, "skyline": True}
CREDITS = """Tonhalle Düsseldorf, state of 2005. Own model, built in code (tools/bake/landmarks/tonhalle.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Pillars, windows, dome, figures and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/tonhalle/CREDITS.txt); no photo is part of the model.
"""
