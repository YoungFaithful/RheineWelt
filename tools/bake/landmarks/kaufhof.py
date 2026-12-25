"""Department store at the north end of the Königsallee (Olbrich, 1909), state of 2005: tall stone pillars with narrow windows between
them, green mansard roofs over the two ends, two curved gables to the south, five dormers with little domes to the Kö."""
import numpy as np
from city import WARM, WHITE, ball, lit, lit_parts, name, revolve
from geom import Frame, box, fill, flat, lin, quad, rect, roof, shade, skirt
from schloss import Ctx
from shapely.geometry import Polygon

ANCHOR = (-6162.0, 0.0, -8291.0)
SW, SE, NE, NW = (np.array(p) for p in ((-6203.4, -8266.0), (-6122.2, -8262.6), (-6119.85, -8317.5), (-6201.0, -8321.0)))
BASE, SHOP, SILL, HEAD, CORNICE = 35.4, 40.0, 41.5, 52.0, 55.9
STONE, STONE2, COPPER, COPPER2, IRON, PANE = lin("#A8937A"), lin("#93806A"), lin("#79A08C"), lin("#5C8270"), lin("#4A585A"), lin("#2B3538")
AWNING, ROOF, LETTER = lin("#4B5450"), lin("#7C7F7E"), lin("#E6EAE4")


def glass(m, f, t0, t1, y0, y1, n, on, col=PANE):
    m.add("glass", f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), col, uv=lit(6, WARM, -on))


def bay(m, f, t0, t1, rng, far, k=3, high=False, awning=True):
    """Field between two pillars: shop window, k tall windows, above them a small storey behind an iron balcony (or none when high)."""
    head = 55.0 if high else HEAD
    w, on = (t1 - t0) / k, rng.random() < .35
    glass(m, f, t0 + .15, t1 - .15, 36.4, SHOP - .5, -.35, rng.uniform(1.4, 2.6) if awning else .8, lin("#5C5A52") if awning else lin("#2E2C29"))
    rect(m, "stone", f, t0, t1, BASE, SHOP - .5, -.37, STONE2)
    if not far:
        box(m, "stone", f, t0, t1, BASE, 36.4, -.37, -.1, STONE2, "ft")
        rect(m, "stone", Frame(f(t0, 0, 0), -f.n), 0, .37, BASE, SHOP - .5, 0, STONE2)
        rect(m, "stone", Frame(f(t1, 0, 0), f.n), -.37, 0, BASE, SHOP - .5, 0, STONE2)
        quad(m, "stone", f, (t0, SHOP - .5, -.37), (t1, SHOP - .5, -.37), (t1, SHOP - .5, 0), (t0, SHOP - .5, 0), STONE2)
    floors = np.linspace(SILL, head, 4)
    if far:
        for a, b in zip(floors, floors[1:]):
            glass(m, f, t0 + .5, t1 - .5, a, b - .3, .05, .5 if rng.random() < .3 else .03)
    else:
        for i in range(k):
            a, b = t0 + i * w + .28, t0 + (i + 1) * w - .28
            for y0, y1 in zip(floors, floors[1:]):
                glass(m, f, a, b, y0 + .55, y1, -.3, rng.uniform(.5, 1.0) if on and rng.random() < .7 else .03)
                rect(m, "trim", f, a, b, y0, y0 + .55, -.25, IRON)
                for y in (y0 + 1.4, y1 - .75):
                    rect(m, "trim", f, a, b, y, y + .06, -.27, IRON)
                rect(m, "trim", f, (a + b) / 2 - .03, (a + b) / 2 + .03, y0, y1, -.26, IRON)
            for x, s in ((a, 1), (b, -1)):  # stone cheeks of the window
                g = Frame(f(x, 0, 0), f.n * -s)
                rect(m, "stone", g, *((0, .3) if s > 0 else (-.3, 0)), SILL, head, 0, STONE2)
        for i in range(k + 1):
            x = t0 + i * w
            x0, x1 = max(t0, x - .28), min(t1, x + .28)
            rect(m, "stone", f, x0, x1, SILL, head, 0, STONE2)
            if 0 < i < k:
                box(m, "stone", f, x - .16, x + .16, SILL, head + .15, 0, .28, STONE, "flrt")
    rect(m, "stone", f, t0, t1, SHOP - .5, SILL, 0, STONE)
    rect(m, "stone", f, t0, t1, head, 57.0 if high else CORNICE, 0, STONE)
    if awning:
        for s in (0, -.05):
            p = [(t0 + .1, 40.9 + s, .2), (t1 - .1, 40.9 + s, .2), (t1 - .1, 40.1 + s, 2.2), (t0 + .1, 40.1 + s, 2.2)]
            quad(m, "trim", f, *(p[::-1] if not s else p), AWNING)
    if high or far:
        return
    for i in range(k):
        glass(m, f, t0 + i * w + .3, t0 + (i + 1) * w - .3, 53.1, 54.7, .02, .5 if rng.random() < .25 else .03)
    box(m, "stone", f, t0, t1, 52.3, 52.6, 0, .75, STONE2, "ftd")
    balcony(m, f, t0 + .1, t1 - .1, 52.6, .7)


def balcony(m, f, t0, t1, y, n, h=1.0):
    """Iron parapet: rail, foot and upright bars."""
    for a, b in ((y, y + .1), (y + h - .1, y + h)):
        box(m, "trim", f, t0, t1, a, b, n - .06, n, IRON, "ftbd")
    for x in np.linspace(t0, t1, max(3, int((t1 - t0) / .42))):
        rect(m, "trim", f, x - .08, x + .08, y, y + h, n, IRON)
        rect(m, "trim", Frame(f.o, -f.t), -x - .08, -x + .08, y, y + h, -n + .06, IRON)


def pillar(m, f, t, w, top, far, cap=False):
    n = .55
    with lit_parts(m, WARM, lambda y: np.where(y < 45, .5, .03)) as q:  # floodlit from the awnings
        box(q, "x", f, t - w / 2, t + w / 2, SILL, 47.0, 0, n, STONE, "flr")
    box(m, "stone", f, t - w / 2, t + w / 2, BASE, SILL, 0, n + .08, STONE, "flrt")
    box(m, "stone", f, t - w / 2, t + w / 2, 47.0, top, 0, n, STONE, "flrt")
    if far:
        return
    for s in (-.22, 0, .22):
        box(m, "stone", f, t + s * w - .07, t + s * w + .07, 44.2, 46.2, n, n + .14, STONE2, "flrt")
    if cap:
        box(m, "stone", f, t - w / 2 - .1, t + w / 2 + .1, top - 1.8, top - .5, 0, n + .14, STONE2, "flrtd")
        ball(m, f(t, top, .2), w * .45, STONE2, None, 0, 8, 4)


def front(m, f, L, bays, rng, far, dormers=False, middle=()):
    """bays: (t0, t1, windows); pillars fill what lies between them."""
    edge = [0.0] + [v for b in bays for v in b[:2]] + [L]
    n = len(bays)
    for i, (a, b, k) in enumerate(bays):
        bay(m, f, a, b, rng, far, k, high=(dormers and 1 < i < n - 2) or k == 5, awning=i not in (0, n - 1))
    for i in range(n + 1):
        a, b = edge[2 * i], edge[2 * i + 1]
        if b - a < .3:
            continue
        rect(m, "stone", f, a, b, BASE, CORNICE, 0, STONE)
        tall = dormers and 2 <= i <= n - 2
        if b - a > 2:
            box(m, "stone", f, a, b, BASE, 53.8, 0, .4, STONE, "flrt")
        else:
            pillar(m, f, (a + b) / 2, min(1.1, b - a), 59.3 if tall else 54.2, far, tall)
    runs = [(0, edge[4]), (edge[-5], L)] if dormers else [(0, L)]
    for a, b in runs:  # cornice with the long parapet
        box(m, "stone", f, a, b, CORNICE, 56.6, -.2, .6, STONE2, "flrtd")
        if not far:
            balcony(m, f, a, b, 56.6, .5, 1.05)
    if not dormers:
        return
    for a, b, _k in bays[2:-2]:  # waved parapet, carved field, dormer with its green dome
        c, h = (a + b) / 2, (b - a) / 2 + .55
        r = [(-h, 57.0), (h, 57.0), (h, 58.8), (h * .62, 58.0), (h * .38, 58.1), (h * .2, 59.3), (-h * .2, 59.3), (-h * .38, 58.1), (-h * .62, 58.0), (-h, 58.8)]
        fill(m, "stone", f, [np.array(r) + (c, 0)], .1, STONE)
        fill(m, "stone", Frame(f.o, -f.t), [np.array([(-x - c, y) for x, y in r])[::-1]], .3, STONE2)
        if not far:
            box(m, "stone", f, c - .55, c + .55, 56.0, 58.9, .1, .3, STONE2, "flrtd")
        with lit_parts(m, WARM, lambda y: np.where(y < 61, .7, .15)) as q:
            box(q, "x", f, c - 1.75, c + 1.75, 58.0, 64.2, -6.0, -1.6, STONE, "flr")
        glass(m, f, c - 1.1, c + 1.1, 61.6, 63.3, -1.57, .8 if rng.random() < .5 else .03)
        box(m, "stone", f, c - 1.95, c + 1.95, 64.0, 64.3, -6, -1.35, STONE2, "flrtd")
        o = f(c, 0, -3.0)
        revolve(m, "slate", (o[0], 0, o[2]), [(1.75, 64.3), (1.6, 65.1), (1.15, 65.8), (.5, 66.2), (.01, 66.3)], 8 if far else 14, COPPER)


def gable(m, f, c, far):
    """Curved gable with a mask at its top and the hollow green roof behind it."""
    h = [(9.4, 57.2), (7.4, 58.0), (5.9, 59.3), (4.7, 61.0), (3.8, 63.0), (3.0, 65.2), (2.3, 66.8), (1.5, 67.4), (0, 67.6)]
    h = h[::2] if far else h
    ring = np.array([(c + a, y) for a, y in h] + [(c - a, y) for a, y in h[-2::-1]])
    fill(m, "stone", f, [ring], -.7, STONE)
    for (a, ya), (b, yb) in zip(ring, ring[1:]):
        quad(m, "slate", f, (a, ya, -.6), (a, ya, -9.0), (b, yb, -9.0), (b, yb, -.6), COPPER)
        if not far:
            quad(m, "stone", f, (a, ya - .5, -.45), (a, ya, -.45), (b, yb, -.45), (b, yb - .5, -.45), STONE2)
    if not far:
        for y, r, n in ((65.6, .95, -.5), (64.7, .7, -.35), (63.6, .6, -.5), (66.6, .8, -.5)):
            ball(m, f(c, y, n), r, STONE2, None, 0, 8, 5)
        for i in range(3):
            glass(m, f, c - 1.5 + i, c - .8 + i, 57.7, 58.9, -.66, .03)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "kaufhof", 75, 36.0
    rng = np.random.default_rng(1909)
    sx = lambda *p: [((a + 6203.4) / .99914, (b + 6203.4) / .99914, k) for a, b, k in p]  # noqa: E731
    south = sx((-6200.6, -6196.3, 3), (-6195.1, -6188.9, 5), (-6187.0, -6182.1, 3), (-6180.9, -6175.9, 3), (-6174.6, -6169.6, 3), (-6168.4, -6163.5, 3), (-6162.3, -6157.3, 3),
               (-6156.1, -6151.1, 3), (-6149.8, -6144.8, 3), (-6143.6, -6138.7, 3), (-6137.5, -6130.4, 5), (-6129.3, -6125.0, 3))
    f, L = Frame.edge(SW, SE, 0)
    front(m, f, L, south, rng, far)
    for c in (-6191.9, -6134.0):
        gable(m, f, c + 6203.4, far)
    ez = [(2.3, 6.7)] + [(7.75 + 5.56 * i, 12.4 + 5.56 * i) for i in range(7)] + [(46.7, 51.8)]
    g, LE = Frame.edge(SE, NE, 0)
    front(m, g, LE, [(a, b, 3) for a, b in ez], rng, far, True)
    h, LW = Frame.edge(NW, SW, 0)
    front(m, h, LW, [(LW - b, LW - a, 3) for a, b in ez[::-1]], rng, far, True)
    b, LN = Frame.edge(NE, NW, 0)
    rect(m, "stone", b, 0, LN, BASE, 60.3, 0, STONE2)
    body = Polygon([SW, SE, NE, NW])
    flat(m, "slate", body, 57.2, ROOF)
    P = lambda r, t0, t1, n0, n1: Polygon([r(t, 0, n)[[0, 2]] for t, n in ((t0, n0), (t1, n0), (t1, n1), (t0, n1))])  # noqa: E731
    for r, W in ((g, LE), (h, LW)):  # the two end blocks
        q = P(r, 2.4 if r is g else .2, W - .2 if r is g else W - 2.4, -2.6, -20.4)
        skirt(m, "stone", q, 57.0, 61.4, STONE)
        flat(m, "stone", q.buffer(.45, join_style=2), 61.4, STONE2, up=False)
        roof(m, q.buffer(.45, join_style=2), [(0, 61.4, "slate", COPPER), (3.9, 68.3, "slate", COPPER), (8.7, 73.2, "slate", COPPER2), (9.0, 73.4, "slate", ROOF)], 0, 20)
        cx.solid(q, 57, 70)
    mid = P(f, 23.0, 58.5, -3.0, -54)
    skirt(m, "stone", mid, 57.0, 60.4, STONE)
    roof(m, mid.buffer(.3, join_style=2), [(0, 60.4, "slate", COPPER), (1.4, 62.2, "slate", ROOF)])
    hall = P(f, 22.0, 60.0, -10.0, -53)
    skirt(m, "trim", hall, 61.0, 68.0, shade(PANE, 1.6))
    flat(m, "slate", hall, 68.0, ROOF)
    if not far:
        for i in range(12):
            glass(m, f, 24.2 + i * 2.85, 26.2 + i * 2.85, 58.0, 59.8, -2.97, .5 if rng.random() < .3 else .03)
    # the name on the roof edge to the Kö, in plain capitals
    for x in np.arange(17, 40, 3.0):
        box(m, "trim", g, x - .05, x + .05, 73.0, 74.0, -10.9, -10.8, IRON, "flr")
    name(m, g, 27.5, 74.0, -10.7, "KAUFHOF AN DER KÖ", 1.9, LETTER, 2.2, WHITE)
    cx.solid(body, BASE, 57.2)
    cx.replaced += ["DENW20AL00009T" + i for i in "2V 4G 4H 4E 4F 4D 4A 4r 4z 4q 4n 4C 4o 4p 4s 4m 4B".split()]
    cx.replaced += ["DENW20AL0000RYzg"]  # roof over the corner entrance, a 22 m sliver in the state model
    return cx


NOTES = {"farDistance": 260}
CREDITS = """Department store at the Königsallee, state of 2005. Own model, built in code (tools/bake/landmarks/kaufhof.py).
Plan, pillars and heights: building model LoD2, terrain model DGM1, surface model nDOM50 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions, gables, roofs and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/kaufhof/CREDITS.txt); no photo is part of the model. The name on the roof is written in plain capitals; no brand sign is used.
"""
