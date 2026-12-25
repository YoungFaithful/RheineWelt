"""Mannesmann-Hochhaus at the Rhine (1958), state of 2005: a slim slab of 22 office floors with a net of white steel, dark windows and
grey-blue panels, standing on round steel columns above an open ground floor. A glazed footbridge leads to the old head office."""
import numpy as np
from city import RED, WHITE, ball, lit, lit_parts, post
from geom import Frame, box, flat, lin, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Polygon

ANCHOR = (-6848.0, 0.0, -7717.0)
NE, NW, SW, SE = (np.array(p) for p in ((-6828.3, -7717.6), (-6862.6, -7730.8), (-6867.8, -7716.55), (-6833.5, -7703.8)))
RING = [NE, NW, SW, SE]
SIDES = [(NE, NW, 20), (NW, SW, 8), (SW, SE, 20), (SE, NE, 8)]  # left and right corner seen from outside, window bays
BASE, FIRST, H, N = 35.4, 43.9, 3.42, 22
TOP, ROOF = FIRST + N * H + 1.0, 124.2
WHITE_, PANEL, SOFFIT, BLACK, GRANITE = lin("#E4E6E3"), lin("#8FA3AC"), lin("#5B6063"), lin("#24282B"), lin("#8B8A87")
GLASS = [lin(c) for c in ("#33454C", "#3C5058", "#2C3C43", "#4A626A", "#57727A")]
BLIND = lin("#A9B8B8")
# In December lit offices on the long side to the town drew a Christmas tree (photo of 23 December 2001): bays lit per floor, top first.
TREE = [0, 0, 1, 1, 2, 2, 3, 3, 2, 3, 4, 4, 5, 4, 5, 6, 7, 1, 1, 0, 0, 0]


def front(m, a, b, bays, rng, far, tree):
    f = Frame.edge(a, b, 0)[0]
    L = float(np.hypot(*(b - a)))
    if far:
        for i in range(N):
            y = FIRST + i * H
            rect(m, "trim", f, 0, L, y, y + 1.35, 0, shade(PANEL, 1.15))
            k = tree[N - 1 - i] if tree else 0
            t = np.linspace(0, L, 6) if not k else np.array([0, L / 2 - k * L / bays / 2, L / 2 + k * L / bays / 2, L])
            for j, (u, v) in enumerate(zip(t, t[1:])):
                p = 2.6 if k and j == 1 else .55 if not tree and rng.random() < .16 else .03
                f4 = f([u, v, v, u, v, u], [y + 1.35, y + 1.35, y + H, y + 1.35, y + H, y + H], 0)
                m.add("glass", f4, GLASS[j % 5], uv=lit(6, WHITE, -p))
        rect(m, "trim", f, 0, L, FIRST + N * H, TOP, 0, shade(PANEL, 1.15))
        return
    w = L / bays
    V, C, U = [], [], []
    for i in range(N):
        y = FIRST + i * H
        k = tree[N - 1 - i] if tree else 0
        busy = rng.random() < .16
        for j in range(bays):
            u, v = j * w + .07, (j + 1) * w - .07
            on = abs(j + .5 - bays / 2) < k / 2 + .01 if tree else rng.random() < (.55 if busy else .07)
            low = [f(u, y + .22, .02), f(v, y + .22, .02), f(v, y + 1.3, .02), f(u, y + .22, .02), f(v, y + 1.3, .02), f(u, y + 1.3, .02)]
            m.add("trim", low, shade(PANEL, rng.uniform(.92, 1.08)))
            y1, y2 = y + 1.36, y + H - .06
            cut = y2 - (0 if rng.random() < .62 else rng.uniform(.3, 1.5))  # blinds let down
            for g0, g1, c in ((y1, cut, GLASS[rng.integers(5)]), (cut, y2, BLIND)):
                if g1 - g0 > .02:
                    V.append(f([u, v, v, u, v, u], [g0, g0, g1, g0, g1, g1], -.05))
                    C += [c] * 6
                    U.append(lit(6, WHITE, -((3.0 if tree else rng.uniform(.4, 1.0)) if on else .03)))
        rect(m, "trim", f, 0, L, y - .06, y + .22, .06, WHITE_)
        rect(m, "trim", f, 0, L, y + 1.3, y + 1.36, .05, WHITE_)
    m.add("glass", np.array(V).reshape(-1, 3, 3), np.repeat(np.array(C)[::6], 6, 0).reshape(-1, 3, 3), uv=np.vstack(U))
    y = FIRST + N * H
    rect(m, "trim", f, 0, L, y - .06, y + .1, .06, WHITE_)
    rect(m, "trim", f, 0, L, y + .1, TOP - .12, .02, shade(PANEL, 1.1))
    rect(m, "trim", f, 0, L, TOP - .12, TOP, .06, WHITE_)
    for j in range(bays + 1):
        x = j * w
        box(m, "trim", f, x - .07, x + .07, FIRST, TOP, -.05, .12, WHITE_, "flr")


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "hochhaus", TOP + 5, BASE
    rng = np.random.default_rng(1958)
    whole = Polygon(RING)
    for k, (a, b, bays) in enumerate(SIDES):
        front(m, a, b, bays, rng, far, TREE if k == 0 else None)
    skirt(m, "trim", whole, FIRST - 1.0, FIRST - .06, BLACK)
    with lit_parts(m, WHITE, .35) as q:
        flat(q, "x", whole, FIRST - 1.0, SOFFIT, up=False)
    # open ground floor: granite core, glass hall towards the river, columns along the edge
    mid = (NE + SW) / 2
    u, v = (NE - NW) / np.hypot(*(NE - NW)), (SW - NW) / np.hypot(*(SW - NW))
    at = lambda x, y: mid + x * u + y * v  # noqa: E731
    core = Polygon([at(-6, -4.6), at(15, -4.6), at(15, 4.6), at(-6, 4.6)])
    hall = Polygon([at(-15.5, -5), at(-6, -5), at(-6, 5), at(-15.5, 5)])
    skirt(m, "stone", core, BASE, FIRST - 1, GRANITE)
    with lit_parts(m, WHITE, .8) as q:
        skirt(q, "x", hall.buffer(-1.5), BASE, FIRST - 1, lin("#A8A49B"))
    skirt(m, "water", hall, BASE, FIRST - 1, lin("#7C9094"))
    for x in np.linspace(-17, 17, 4 if far else 8):
        for y in (-6.6, 6.6):
            post(m, *at(x, y), BASE, FIRST - 1, .62, shade(PANEL, .55), 6 if far else 10)
    # footbridge to the old head office
    c = np.array([(-6846.6, -7724.8), (-6841.5, -7737.9), (-6839.5, -7737.1), (-6844.3, -7724.3)])
    foot = Polygon(c)
    skirt(m, "trim", foot, 40.3, 40.8, BLACK)
    skirt(m, "water", foot, 40.8, 43.1, lin("#8EA2A6"))
    skirt(m, "trim", foot, 43.1, 43.5, BLACK)
    flat(m, "trim", foot, 43.5, SOFFIT)
    flat(m, "trim", foot, 40.3, SOFFIT, up=False)
    with lit_parts(m, WHITE, .5) as q:
        flat(q, "x", foot, 40.85, lin("#A5A29B"))
    # roof: white plant box, dishes and masts
    flat(m, "stone", whole, TOP - .35, lin("#77797A"))
    cap = Polygon([at(-10.5, -5.4), at(10.0, -5.4), at(10.0, 5.4), at(-10.5, 5.4)])
    skirt(m, "trim", cap, TOP - .35, ROOF, WHITE_)
    flat(m, "stone", cap, ROOF, lin("#7D7F80"))
    masts = [(-4.0, 0, 9.5), (-6.5, 1.8, 5.2), (-2.0, -2.2, 5.6), (3.5, 1.0, 3.0), (7.5, -1.5, 2.6)]
    for x, y, h in masts[:1] if far else masts:
        p = at(x, y)
        post(m, *p, ROOF, ROOF + h, .5 if far else .22, STEEL, 4 if far else 6)
        if h > 5:
            ball(m, (p[0], ROOF + h, p[1]), .7 if far else .22, lin("#8C3B30"), RED, 7.9, 6, 3)
    if not far:
        for x, y, h, r in ((-8.5, -3.5, 1.6, 1.3), (-7.0, 3.6, 1.7, 1.5), (-5.6, 1.8, 3.4, .8), (-3.0, 0, 5.0, .9), (-3.2, -2.0, 3.4, .7), (1.5, -4.2, 1.2, .5), (5.0, 4.2, 1.2, .5)):
            p = at(x, y)
            ball(m, (p[0], ROOF + h, p[1]), r, lin("#D5D7D3"), None, 0, 10, 5)
            post(m, *p, ROOF, ROOF + h, .14, STEEL, 4)
        for a, b, _ in SIDES:
            f, L = Frame.edge(a, b, 0)[0], np.hypot(*(b - a))
            tube(m, "trim", [f(0, TOP + .7, -.5), f(L, TOP + .7, -.5)], .03, STEEL, 4)
    cx.solid(whole, FIRST - 1, TOP)
    cx.solid(core.union(hall), BASE, FIRST - 1)
    for x in np.linspace(-17, 17, 8):
        for y in (-6.6, 6.6):
            p = at(x, y)
            cx.solid(Polygon([p + d for d in ((-.3, -.3), (.3, -.3), (.3, .3), (-.3, .3))]), BASE, FIRST - 1)
    cx.solid(foot, 40.3, 43.5)
    cx.replaced += ["DENW20AL00009U5Y"]
    return cx


STEEL = lin("#8C9194")
NOTES = {"farDistance": 450, "skyline": True}
CREDITS = """Mannesmann-Hochhaus, state of 2005. Own model, built in code (tools/bake/landmarks/mannesmann.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/mannesmann/CREDITS.txt); no photo is part of the model. The company sign of 2005 on the roof is left out.
"""
