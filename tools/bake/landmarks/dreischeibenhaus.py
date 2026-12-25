"""Dreischeibenhaus (1960), state of 2005: three thin slabs side by side, the middle one higher and longer; long sides of glass with
pale blue-green panels, closed narrow ends of ribbed stainless steel. The company sign of 2005 on the ends is left out."""
import numpy as np
from city import RED, STEEL, WARM, WHITE, ball, lit, lit_parts, post
from geom import Frame, box, flat, lin, rect, shade
from schloss import Ctx
from shapely.geometry import Polygon

ANCHOR = (-5841.0, 0.0, -8513.0)
MID = [(-5846.4, -8471.1), (-5839.1, -8470.9), (-5836.6, -8555.4), (-5843.9, -8555.6)]  # south-west, south-east, north-east, north-west
EAST = [(-5838.8, -8479.3), (-5831.0, -8479.0), (-5829.5, -8530.0), (-5837.4, -8530.2)]
WEST = [(-5853.4, -8496.5), (-5845.6, -8496.3), (-5844.1, -8547.2), (-5851.9, -8547.5)]
BASE, FIRST, H = 36.0, 41.4, 3.69
GLASS = [lin(c) for c in ("#2C3A45", "#32424D", "#26323C", "#3A4C58", "#445863")]
PANEL, METAL, PLATE, DARK = lin("#A9BFC1"), lin("#C3C8C9"), lin("#A7ABAB"), lin("#22282C")


def front(m, a, b, floors, rng, far, covered=None):
    """Long side from a to b (left to right seen from outside). covered: (t0, t1, floors) hidden behind the neighbour slab."""
    f, L = Frame.edge(a, b, 0)[0], float(np.hypot(b[0] - a[0], b[1] - a[1]))
    n = int(round(L / 1.76))
    w = L / n
    V, C, U = [], [], []
    for i in range(floors):
        y = FIRST + i * H
        runs = [(0, covered[0]), (covered[1], L)] if covered and i < covered[2] else [(0, L)]
        for t0, t1 in runs:
            if t1 - t0 < .2:
                continue
            rect(m, "trim", f, t0, t1, y, y + 1.95, 0, shade(PANEL, rng.uniform(.95, 1.04)))
            if far:
                for u, v in zip(np.linspace(t0, t1, 6), np.linspace(t0, t1, 6)[1:]):
                    m.add("glass", f([u, v, v, u, v, u], [y + 1.95, y + 1.95, y + H, y + 1.95, y + H, y + H], 0), GLASS[rng.integers(5)], uv=lit(6, WHITE, -(.5 if rng.random() < .2 else .03)))
                continue
            rect(m, "trim", f, t0, t1, y + 1.0, y + 1.06, .03, METAL)
            busy, on = rng.random() < .2, False
            for j in range(int(t0 / w), int(np.ceil(t1 / w))):
                if j % 3 == 0:
                    on = rng.random() < (.5 if busy else .1)
                u, v = max(j * w + .06, t0), min((j + 1) * w - .06, t1)
                if v - u < .1:
                    continue
                V.append(f([u, v, v, u, v, u], [y + 2.0, y + 2.0, y + H - .05, y + 2.0, y + H - .05, y + H - .05], -.06))
                C += [GLASS[rng.integers(5)]] * 6
                U.append(lit(6, WHITE, -(rng.uniform(.4, 1.0) if on else .03)))
            rect(m, "trim", f, t0, t1, y + 1.95, y + 2.0, .02, METAL)
            rect(m, "trim", f, t0, t1, y + H - .05, y + H, .02, METAL)
    top = FIRST + floors * H
    if V:
        m.add("glass", np.array(V).reshape(-1, 3, 3), np.array(C).reshape(-1, 3, 3), uv=np.vstack(U))
        for j in range(n + 1):
            t = j * w
            y0 = FIRST + covered[2] * H if covered and covered[0] - .1 < t < covered[1] + .1 else FIRST
            box(m, "trim", f, t - .05, t + .05, y0, top, -.06, .09, METAL, "flr")
    rect(m, "trim", f, 0, L, top, top + .55, 0, METAL)
    # glazed hall at the foot
    for t0, t1 in [(0, L)] if not covered else [(0, covered[0]), (covered[1], L)]:
        if t1 - t0 < .2:
            continue
        k = max(1, int(round((t1 - t0) / (8 if far else 3.52))))
        for u, v in zip(np.linspace(t0, t1, k + 1), np.linspace(t0, t1, k + 1)[1:]):
            m.add("glass", f([u, v, v, u, v, u], [BASE - 1, BASE - 1, FIRST - .3, BASE - 1, FIRST - .3, FIRST - .3], -.3), GLASS[rng.integers(3)], uv=lit(6, WARM, -rng.uniform(.5, 1.1)))
            if not far:
                box(m, "trim", f, u - .09, u + .09, BASE - 1, FIRST - .3, -.3, .02, METAL, "flr")
        rect(m, "trim", f, t0, t1, FIRST - .3, FIRST, 0, DARK)
        if not far:
            rect(m, "trim", f, t0, t1, BASE - 1, BASE + .75, -.2, DARK)


def end(m, a, b, y1, far):
    """Closed narrow end: upright ribs of polished steel, in plates two floors high."""
    f, L = Frame.edge(a, b, 0)[0], float(np.hypot(b[0] - a[0], b[1] - a[1]))
    ys = [BASE - 1, y1] if far else [BASE - 1, FIRST] + [FIRST + 2 * H * k for k in range(1, 40) if FIRST + 2 * H * k < y1 - 2] + [y1]
    n = 1 if far else int(L / .36)
    x = np.linspace(0, L, n + 1)
    for k, (y0, y2) in enumerate(zip(ys, ys[1:])):
        for i in range(n):
            c = PLATE if far else shade(PLATE, (1.06 if i % 2 else .9) * (.97 if k % 2 else 1.02))
            m.add("glass", f([x[i], x[i + 1], x[i + 1], x[i], x[i + 1], x[i]], [y0, y0, y2, y0, y2, y2], .06 if i % 2 and not far else 0), c, uv=lit(6, STEEL, -.03))
        if not far and k:
            rect(m, "trim", f, 0, L, y0 - .03, y0 + .03, .075, shade(PLATE, .6))


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "scheiben", 131, BASE
    rng = np.random.default_rng(1960)
    sw, se, ne, nw = (np.array(p) for p in MID)
    e, w = [np.array(p) for p in EAST], [np.array(p) for p in WEST]
    top_m, top_s = FIRST + 24 * H, FIRST + 21 * H
    along = lambda a, b, p: float((p - a) @ (b - a) / np.hypot(*(b - a)))  # noqa: E731
    # seen from the east the left end is the south; seen from the west it is the north
    front(m, se, ne, 24, rng, far, (along(se, ne, e[0]), along(se, ne, e[3]), 21))
    front(m, nw, sw, 24, rng, far, (along(nw, sw, w[2]), along(nw, sw, w[1]), 21))
    front(m, e[1], e[2], 21, rng, far)
    front(m, w[3], w[0], 21, rng, far)
    for a, b, y in ((sw, se, top_m), (ne, nw, top_m), (e[0], e[1], top_s), (e[2], e[3], top_s), (w[0], w[1], top_s), (w[2], w[3], top_s)):
        end(m, a, b, y + .55, far)
    for ring, y in ((MID, top_m), (EAST, top_s), (WEST, top_s)):
        flat(m, "stone", Polygon(ring), y + .3, lin("#8A8C8B"))
        cx.solid(Polygon(ring), BASE - 1, y + .5)
    # canopy over the entrance on the east side
    roof = [(-5830.1, -8508.8), (-5829.9, -8517.0), (-5822.2, -8516.8), (-5822.4, -8508.5)]
    q = Polygon(roof)
    f = Frame.edge(np.array(roof[0]), np.array(roof[3]), 0)[0]
    box(m, "trim", f, 0, 7.7, 40.0, 40.4, -8.3, 0, METAL, "flrbt")
    with lit_parts(m, WARM, .6) as s:
        flat(s, "x", q, 40.0, lin("#C9C6BC"), up=False)
    for x, z in ((-5823.4, -8509.6), (-5823.2, -8515.7)):
        post(m, x, z, BASE - 1, 40.0, .22, METAL, 5 if far else 8)
        cx.solid(Polygon([(x - .15, z - .15), (x + .15, z - .15), (x + .15, z + .15), (x - .15, z + .15)]), BASE - 1, 40.0, top=False)
    cx.solid(q, 40.0, 40.4)
    c = (sw + se + ne + nw) / 4
    u = (ne - se) / np.hypot(*(ne - se))
    if not far:
        for d in (-34, -12, 15, 33):  # plant on the roof of the middle slab
            g = Frame((c[0] + u[0] * d, 0, c[1] + u[1] * d), (u[0], 0, u[1]))
            box(m, "trim", g, -2.2, 2.2, top_m + .3, top_m + 1.7, -1.3, 1.3, shade(METAL, .8), "flrbt")
    for p in (sw, ne):
        r = p + (c - p) * .03
        ball(m, (r[0], top_m + 1.4, r[1]), .5 if far else .25, lin("#8C3B30"), RED, 7.9, 6, 3)
    cx.replaced += ["DENW20AL0000" + i for i in ("qYYX", "qYYU", "qYYW", "qYYV")]
    return cx


NOTES = {"farDistance": 450, "skyline": True}
CREDITS = """Dreischeibenhaus, state of 2005. Own model, built in code (tools/bake/landmarks/dreischeibenhaus.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/dreischeibenhaus/CREDITS.txt); no photo is part of the model. The company sign of 2005 is left out.
"""
