"""Görres-Gymnasium, the grammar school of 1906 between Königsallee and Breite Straße (architect Johannes Radke), DRAFT.

Plan, ridges and most eaves from the state building model (LoD2). Storeys, gables and the tower were measured in photos of 1907, 2009,
2020 and December 2026, from all streets and from the yard, whose cameras were solved on corners of the plan: heights are good to about 0.3 m. Heights are metres above sea level.
What had to be guessed is listed in NOTES["guessed"]; REBUILT chooses between the two possible states of 2005."""
import numpy as np
from geom import (
    Clay,
    Frame,
    Op,
    band,
    box,
    fill,
    flat,
    lathe,
    lin,
    offset_ring,
    oval,
    railing,
    rect,
    reveal,
    rings_of,
    shade,
    skirt,
    sweep,
    tube,
)
from house_fronts import cornice, courses, front, pane, window
from schloss import Ctx
from shapely.geometry import Point, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

ANCHOR = (-6187.0, 0.0, -7776.0)
REBUILT = True  # the zinc lantern stands on the tower again (work of 2003 to 2006). False: the tower ends at its deck
FOOT, STREET = 35.8, 36.65
SILL1, BELT, MAIN, UPPER, HALL = 38.1, 42.6, 53.0, 57.0, 57.0  # plinth, ledge over the ground floor, main cornice, 4th floor, west wing
STONE, LOW, TRIM, PLASTER = lin("#BDA680"), lin("#B49C74"), lin("#C5AF8A"), lin("#B8A88A")
SLATE, ZINC, COPPER, DOOR, FELT = lin("#50525A"), lin("#AEB9C0"), lin("#64796F"), lin("#38211D"), lin("#6A6B6D")
BASALT, WHITE, BLIND = lin("#4B4A4A"), lin("#EDECE6"), lin("#2F373C")
LEAD = lin("#8B949A")  # sheet metal of the lantern, darker than on the dormers
OCHRE, ROUGH, FRAME = lin("#CBBB90"), lin("#B09A6B"), lin("#D0A466")  # the yard: smooth plaster on top, coarse below, stone round the windows

EAST = [(-6161.2, -7788.8), (-6172.5, -7789.3), (-6172.9, -7775.2), (-6173.8, -7757.2), (-6162.5, -7756.6)]  # four storeys, gables north and south
KOE = [(-6154.3, -7786.7), (-6161.2, -7787.0), (-6162.4, -7759.4), (-6155.6, -7759.0)]  # three storeys and a mansard
KOE_MID = [(-6154.7, -7778.1), (-6154.2, -7778.0), (-6154.7, -7767.7), (-6155.2, -7767.7)]
MIDDLE = [(-6172.5, -7788.4), (-6198.8, -7789.6), (-6199.3, -7776.4), (-6172.9, -7775.2)]
WEST = [(-6206.5, -7793.8), (-6219.0, -7794.4), (-6220.3, -7767.5), (-6199.8, -7766.5), (-6198.8, -7789.6), (-6206.3, -7789.9)]
WEST_MID = [(-6219.4, -7787.1), (-6221.3, -7787.2), (-6222.0, -7773.9), (-6220.0, -7773.8)]
SOUTH = [(-6220.4, -7766.6), (-6207.0, -7766.0), (-6207.0, -7766.9), (-6220.3, -7767.5)]  # southern gable wall of the west wing
TX0, TX1, TZ0, TZ1 = -6206.5, -6198.6, -7792.6, -7784.6  # tower shaft; the north side bows out


def edge(a, b):
    return Frame.edge(np.array(a, float), np.array(b, float), 0)


# ================================================================== parts of the fronts
def ledges(m, f, a, b, far, top=MAIN, main=True):
    """The three ledges that run round the whole house."""
    cornice(m, f, a, b, BELT - .45, .45, .3, TRIM, far)
    if not far:
        box(m, "stone", f, a, b, 43.3, 43.5, 0, .1, TRIM, "ftdlr")
        box(m, "stone", f, a, b, FOOT, SILL1 - .2, 0, .14, shade(LOW, .85), "flr")
        box(m, "stone", f, a, b, SILL1 - .2, SILL1, 0, .2, TRIM, "ftdlr")
        box(m, "stone", f, a, b, FOOT, STREET + .3, 0, .17, BASALT, "ftlr")
        if main:
            box(m, "stone", f, a, b, MAIN - 1.15, MAIN - .97, 0, .1, TRIM, "ftdlr")
    if main:
        cornice(m, f, a, b, top - .6, .6, .6, TRIM, far)


def pilaster(m, f, t, y0, y1, w=.5, n=.12):
    if not m.far:
        box(m, "stone", f, t - w / 2, t + w / 2, y0, y1, 0, n, shade(STONE, 1.04), "flr")


def mould(m, f, x, top, high, n, col=TRIM):
    """Moulding whose upper edge follows the line (x, top); closed in front, above and below."""
    if m.far:
        return
    q = np.column_stack([x, top])
    a, b = q[:-1], q[1:]
    P = lambda q, y, n: f(q[:, 0], q[:, 1] + y, n)  # noqa: E731
    for c, k in (((P(a, -high, n), P(b, -high, n), P(b, 0, n), P(a, 0, n)), 1), ((P(a, 0, n), P(b, 0, n), P(b, 0, 0), P(a, 0, 0)), 1.05), ((P(a, -high, 0), P(b, -high, 0), P(b, -high, n), P(a, -high, n)), .7)):
        m.add("stone", np.stack([c[0], c[1], c[2], c[0], c[2], c[3]], 1).reshape(-1, 3, 3), shade(col, k))


def hood(m, f, t, w, y, rise=.4):
    """Curved little roof of stone over a window of the first floor, with ears at the ends and a broad keystone."""
    x = np.array([-1, -.74, -.5, -.25, 0, .25, .5, .74, 1]) * w / 2
    up = np.array([0, 0, .4, .83, 1, .83, .4, 0, 0]) * rise + y
    mould(m, f, t + x, up, .2, .28)
    if not m.far:
        box(m, "stone", f, t - .2, t + .2, y - .3, y + rise + .08, 0, .36, TRIM, "flrtd")


def crown(m, f, o):
    """Curved surround with shoulders over a window of the second floor; its keystone meets the main cornice."""
    if m.far:
        return
    x = np.linspace(-1, 1, 9)
    lo = [(o.t + o.w / 2 * a, o.top(o.t + o.w / 2 * a * .999)) for a in x[::-1]]
    w = o.w / 2 + .34
    out = [(o.t - w, o.y1 - .55), (o.t - o.w / 2, o.y1 - .55), *lo[::-1], (o.t + o.w / 2, o.y1 - .55), (o.t + w, o.y1 - .55)]
    top = [(o.t + w * a, o.y1 + .32 + .42 * np.cos(a * np.pi / 2)) for a in np.linspace(1, -1, 9)]
    fill(m, "stone", f, [np.array([*out, *top])], .13, TRIM)
    mould(m, f, *np.array(top[::-1]).T, .12, .24)
    box(m, "stone", f, o.t - .17, o.t + .17, o.y1 - .05, o.y1 + .72, 0, .3, TRIM, "flrd")


def panel(m, f, t, w, y0, y1, n=.05, col=TRIM):
    """Raised edge of a sunk panel."""
    if not m.far:
        o = Op(t, w, y0, y1)
        band(m, "stone", f, o.grow(-.09).ring(), o.ring(), 0, n, col)


def sash(m, f, o, rng, far, deep=.3, stone=STONE, on=.4, lights=2, cross=(.64,), cut=((1, 2), (2, 2)), xs=None):
    """White wooden window: thick posts between the lights, thick transoms at the heights cross (parts of the straight height), and in
    every row (from below) thin bars that cut each light into (across, up) panes."""
    if far:
        return window(m, f, o, rng, True, on=on)
    window(m, f, o, rng, False, deep, (1, 1), stone=stone, on=on)
    a, w, h = o.t - o.w / 2, o.w, o.y1 - o.rise - o.y0
    xs = [a + w * i / lights for i in range(lights + 1)] if xs is None else xs
    ys = [o.y0, *[o.y0 + h * c for c in cross], o.y1 - o.rise]
    for t in xs[1:-1]:
        box(m, "trim", f, t - .06, t + .06, o.y0, o.top(t), -deep, -deep + .11, WHITE, "flr")
    for y in ys[1:-1]:
        box(m, "trim", f, a, a + w, y - .07, y + .07, -deep, -deep + .12, WHITE, "ftd")
    for (y0, y1), (nx, ny) in zip(zip(ys, ys[1:]), cut):
        last = y1 == ys[-1]
        for j in range(1, ny):
            y = y0 + (y1 - y0) * j / ny
            box(m, "trim", f, a, a + w, y - .02, y + .02, -deep, -deep + .06, WHITE, "ft")
        for u, v in zip(xs, xs[1:]):
            for i in range(1, nx):
                t = u + (v - u) * i / nx
                box(m, "trim", f, t - .02, t + .02, y0, o.top(t) if last else y1, -deep, -deep + .06, WHITE, "flr")


def sill(m, f, o, w=.12):
    if not m.far:
        box(m, "stone", f, o.t - o.w / 2 - w, o.t + o.w / 2 + w, o.y0 - .16, o.y0, 0, .16, TRIM, "ftdlr")


def frame(m, f, o, w=.16, n=.07, col=TRIM):
    if not m.far:
        band(m, "stone", f, o.ring(), o.grow(w, 0).ring(), 0, n, col, skip_first=True)


def storeys(m, f, L, axes, rng, far, top=MAIN, four=False, skip=(), w=1.45, extra=(), low_skip=(), french=False):
    """The regular front: straight windows below, arched ones above, on every axis (t or (t, width))."""
    ax = [(a, w) if np.isscalar(a) else a for a in axes]
    g = [Op(t, v, 38.75, 41.45) for i, (t, v) in enumerate(ax) if i not in low_skip]
    a1 = [Op(t, v, 43.88, 46.7, .35, 6) for i, (t, v) in enumerate(ax) if i not in skip]
    a2 = [Op(t, v, 49.05, 51.6, .3, 6) for t, v in ax]
    a3 = [Op(t, v, 53.12 if french else 53.7, 55.95) for t, v in ax] if four else []
    front(m, "stone", f, 0, L, FOOT, BELT, [*g, *[o for o in extra if o.y0 < BELT]], shade(LOW, .8), far)
    front(m, "stone", f, 0, L, BELT, top, [*a1, *a2, *a3, *[o for o in extra if o.y0 >= BELT]], STONE, far)
    courses(m, f, 0, L, SILL1, BELT - .45, [*g, *extra], LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    n = lambda o: 3 if o.w > 1.9 else 2  # noqa: E731
    for o in g:
        sash(m, f, o, rng, far, stone=LOW, lights=n(o))
        sill(m, f, o)
        if not far:
            box(m, "stone", f, o.t - o.w / 2, o.t + o.w / 2, SILL1, o.y0 - .16, 0, .22, shade(LOW, .92), "flr")  # rough block
            box(m, "trim", f, o.t - .5, o.t + .5, STREET + .38, STREET + .8, .14, .15, BLIND, "f")  # cellar window
    for o in a1:
        sash(m, f, o, rng, far, lights=n(o), cross=(.7,))
        frame(m, f, o, .2)
        hood(m, f, o.t, o.w + .6, 47.1)
    for o in a2:
        sash(m, f, o, rng, far, lights=n(o), cross=(.69,))
        crown(m, f, o)
        sill(m, f, o)
        panel(m, f, o.t, o.w, 47.85, 48.75)
    for o in a3:
        sash(m, f, o, rng, far, lights=n(o))
        frame(m, f, o, .22)
        if french and not far:  # low railing between the reveals
            for y in (53.25, 54.05):
                box(m, "trim", f, o.t - o.w / 2, o.t + o.w / 2, y, y + .05, -.12, -.06, BLIND, "ftd")
            for t in np.linspace(o.t - o.w / 2, o.t + o.w / 2, 9)[1:-1]:
                box(m, "trim", f, t - .015, t + .015, 53.25, 54.05, -.1, -.07, BLIND, "flr")
        elif not far:
            sill(m, f, o)
    return ax


# ================================================================== curved gables
# half outlines as measured: (part of the width from the middle, part of the height)
GABLE_HALL = [(.5, 0), (.495, .08), (.483, .19), (.468, .255), (.436, .297), (.37, .363), (.305, .45), (.256, .55), (.226, .66), (.211, .78), (.221, .835), (.18, .9), (.115, .955), (.055, .99), (0, 1)]
GABLE_EAST = [(.5, 0), (.495, .19), (.48, .285), (.455, .365), (.42, .425), (.38, .46), (.328, .545), (.286, .655), (.257, .78), (.248, .81), (.258, .855), (.18, .925), (.12, .965), (.06, .99), (0, 1)]
GABLE_KOE = [(.5, 0), (.5, .19), (.485, .29), (.462, .36), (.42, .42), (.36, .54), (.315, .64), (.28, .74), (.256, .81), (.25, .84), (.262, .88), (.18, .94), (.115, .97), (.055, .992), (0, 1)]


def outline(shape, w, h):
    """Left to right over the top."""
    return np.array([(-x * w, y * h) for x, y in shape] + [(x * w, y * h) for x, y in shape[-2::-1]])


def curved_gable(m, f, shape, t, w, y, h, thick=.55, holes=()):
    """Free-standing gable wall; its front lies in the plane of f."""
    o = outline(shape, w, h) + (t, y)
    if m.far:
        o = o[[0, 3, 6, 10, 14, 18, 22, 25, 28]]
    ring = o[::-1]  # anticlockwise seen from outside: starts at the right foot
    fill(m, "render", f, [ring, *([] if m.far else [np.asarray(q)[::-1] for q in holes])], 0, PLASTER)
    back = Frame(f.o - f.n * thick, -f.t)
    fill(m, "render", back, [np.column_stack([-ring[:, 0], ring[:, 1]])[::-1]], 0, shade(PLASTER, .9))
    a, b = ring[:-1], ring[1:]
    e = 0 if m.far else .16
    P = [f(a[:, 0], a[:, 1], e), f(b[:, 0], b[:, 1], e), f(b[:, 0], b[:, 1], -thick), f(a[:, 0], a[:, 1], -thick)]
    m.add("trim", np.stack([P[0], P[2], P[1], P[0], P[3], P[2]], 1).reshape(-1, 3, 3)[:, ::-1], shade(ZINC, .72), crease=50)
    if not m.far:  # raised rim along the curve
        c = np.array([t, y + h * .35])
        q = c + (ring - c) * (.93, .945)
        for i in range(len(ring) - 1):
            A, B, C, D = ring[i], ring[i + 1], q[i + 1], q[i]
            m.add("render", f([A[0], B[0], C[0], A[0], C[0], D[0]], [A[1], B[1], C[1], A[1], C[1], D[1]], e), shade(PLASTER, 1.05))
            m.add("render", f([D[0], C[0], C[0], D[0], C[0], D[0]], [D[1], C[1], C[1], D[1], C[1], D[1]], [e, e, 0, e, 0, 0]), shade(PLASTER, .85))


def faces(m, mat, quads, col, up=(0, 1, 0)):
    """Flat roof faces, turned so that they look up."""
    for q in quads:
        q = np.array(q, float)
        if np.cross(q, np.roll(q, -1, 0)).sum(0) @ np.array(up) < 0:
            q = q[::-1]
        m.add(mat, [q[[0, i, i + 1]] for i in range(1, len(q) - 1)], col)


V = lambda p, y: (p[0], y, p[1])  # noqa: E731
mid = lambda a, b, s=.5: tuple(np.array(a, float) * (1 - s) + np.array(b, float) * s)  # noqa: E731


def pitched(m, a, b, c, d, y, ridge):
    """Roof over a b c d with the ridge from the middle of a-b to the middle of c-d."""
    r, s = mid(a, b), mid(d, c)
    faces(m, "slate", [[V(a, y), V(d, y), V(s, ridge), V(r, ridge)], [V(b, y), V(c, y), V(s, ridge), V(r, ridge)]], SLATE)


def swung(m, f, x, top, y0, holes, depth, e, col=STONE, cap=ZINC):
    """Front whose upper edge follows the curve (x, top), with a cornice along it and a metal cap back to the wall."""
    ring = np.r_[[(x[0], y0), (x[-1], y0)], np.column_stack([x, top])[::-1]]
    fill(m, "stone", f, [ring, *([] if m.far else [h[::-1] for h in holes])], 0, col)
    q = np.column_stack([x, top])
    a, b = q[:-1], q[1:]
    P = lambda q, y, n: f(q[:, 0], q[:, 1] + y, n)  # noqa: E731
    strip = lambda *c: np.stack([c[0], c[1], c[2], c[0], c[2], c[3]], 1).reshape(-1, 3, 3)  # noqa: E731
    h = e * 1.25
    for lo, hi, n in ((-h, 0, e), *(() if m.far else ((-h * 1.7, -h, e * .5),))):
        m.add("stone", strip(P(a, lo, n), P(b, lo, n), P(b, hi, n), P(a, hi, n)), TRIM)
        m.add("stone", strip(P(a, lo, 0), P(b, lo, 0), P(b, lo, n), P(a, lo, n)), shade(TRIM, .6))
        for k, t in ((0, x[0]), (1, x[-1])):  # ends
            y = top[0 if k == 0 else -1]
            c = [f(t, y + lo, 0), f(t, y + lo, n), f(t, y + hi, n), f(t, y + hi, 0)][::1 if k == 0 else -1]
            m.add("stone", [c[0], c[1], c[2], c[0], c[2], c[3]], TRIM)
    m.add("trim", strip(P(a, 0, e), P(b, 0, e), P(b, 0, -depth), P(a, 0, -depth)), cap)


def carve(m, clay, step, col):
    T, N, soft = clay.mesh(step)
    m.add("stone", T, np.asarray(soft)[..., None] * np.array(col), N=N)


def bee(k, g, u, v, n, s=1.0):
    """Bee seen from above, head up, two pairs of wings; added to the clay k."""
    k.limb(g(u, v + .06 * s, n), g(u, v - .17 * s, n), .042 * s, .02 * s).ball(g(u, v + .12 * s, n), .036 * s)
    for q in (-1, 1):
        k.ball(g(u + q * .1 * s, v + .055 * s, n - .01), (.07 * s, .034 * s, .016)).ball(g(u + q * .075 * s, v - .015 * s, n - .015), (.045 * s, .026 * s, .014))


LETTERS = {"C": ([[(.5, .85), (.3, 1), (.12, .9), (0, .6), (0, .4), (.12, .1), (.3, 0), (.5, .15)]], .5), "A": ([[(0, 0), (.3, 1), (.6, 0)], [(.12, .36), (.48, .36)]], .6),
           "R": ([[(0, 0), (0, 1), (.35, 1), (.5, .8), (.35, .5), (0, .5)], [(.28, .5), (.55, 0)]], .55), "P": ([[(0, 0), (0, 1), (.35, 1), (.5, .78), (.35, .48), (0, .48)]], .5),
           "E": ([[(.45, 1), (0, 1), (0, 0), (.45, 0)], [(0, .52), (.38, .52)]], .45), "D": ([[(0, 0), (0, 1), (.3, 1), (.55, .7), (.55, .3), (.3, 0), (0, 0)]], .55),
           "I": ([[(0, 0), (0, 1)]], .02), "M": ([[(0, 0), (.08, 1), (.35, .3), (.62, 1), (.7, 0)]], .7), ".": ([[(0, 0), (0, .08)]], .02)}


def motto(m, g, word, c, R, mid_, h, col):
    """Raised letters on a circle round c (t, y), centred on the angle mid_ (degrees, 90 = top)."""
    gap = .28 * h
    width = sum(LETTERS[ch][1] * h + gap for ch in word) - gap
    x = -width / 2
    for ch in word:
        lines, w = LETTERS[ch]
        for q in lines:
            q = np.array(q) * h + (x, 0)
            a, rr = np.radians(mid_) - q[:, 0] / R, R + q[:, 1]
            q = np.column_stack([c[0] + rr * np.cos(a), c[1] + rr * np.sin(a)])
            for u, v in zip(q, q[1:]):
                d = (v - u) / max(np.hypot(*(v - u)), 1e-6)
                o = np.array([-d[1], d[0]]) * h * .075
                P = np.array([u - d * h * .05 - o, v + d * h * .05 - o, v + d * h * .05 + o, u - d * h * .05 + o])
                fill(m, "stone", g, [P], .03, col)
        x += w * h + gap


# ================================================================== the wings
def bay_head(m, g, far):
    """Swung head of the bay window: CARPE DIEM, a winged hourglass, two snails, bees and a woman's head."""
    x = np.linspace(-1.75, 1.75, 5 if far else 19)
    s = np.clip(1 - np.abs(x) / 1.45, 0, 1)
    swung(m, g, x, 49.75 + 1.3 * s * s * (3 - 2 * s), 48.75, [], 1.35, .22, cap=COPPER)
    for a, b in ((-1.75, 1), (1.75, -1)):
        c = [g(a, 48.75, -1.35), g(a, 48.75, 0), g(a, 49.75, 0), g(a, 49.75, -1.35)][::b]
        m.add("stone", [c[0], c[1], c[2], c[0], c[2], c[3]], STONE)
    if far:
        return
    rim = oval(0, 49.45, .98, .56, 28)
    band(m, "stone", g, rim, oval(0, 49.45, 1.07, .64, 28), 0, .07, TRIM)
    fill(m, "stone", g, [rim], .02, shade(STONE, 1.3))
    dark = shade(STONE, .5)
    motto(m, g, "CARPE", (0, 48.75), 1.0, 116, .17, dark)
    motto(m, g, "DIEM.", (0, 48.75), 1.0, 65, .17, dark)
    k = Clay(.012).ball(g(0, 50.17, .14), (.125, .19, .13)).limb(g(0, 50.2, .27), g(0, 50.12, .3), .014, .026)  # face, nose, brows, mouth, eyes
    k.limb(g(-.045, 50.045, .25), g(.045, 50.045, .25), .016).limb(g(0, 50.0, .06), g(0, 49.88, .04), .07, .1)
    k.limb(g(0, 50.36, .16), g(0, 50.4, .02), .05)
    for q in (-1, 1):
        k.limb(g(q * .03, 50.235, .265), g(q * .1, 50.235, .225), .015).ball(g(q * .055, 50.195, .25), .017)
        k.limb(g(q * .02, 50.35, .16), g(q * .13, 50.27, .13), .05, .045)
    for q in (-1, 1):
        k.limb(g(q * .15, 50.28, .1), g(q * .22, 50.1, .08), .08, .06).limb(g(q * .2, 50.1, .08), g(q * .2, 49.8, .05), .045, .03)
        bee(k, g, q * .5, 50.12, .06, 1.0)
    carve(m, k, .024, shade(TRIM, .8))
    k = Clay(.015)
    k.limb(g(0, 49.62, .06), g(0, 49.45, .06), .09, .03).limb(g(0, 49.45, .06), g(0, 49.28, .06), .03, .09)  # hourglass
    k.limb(g(-.12, 49.66, .06), g(.12, 49.66, .06), .025).limb(g(-.12, 49.24, .06), g(.12, 49.24, .06), .025)
    for q in (-1, 1):
        for y in (0, .05, .1):
            k.limb(g(q * .11, 49.45 + y * .6, .05), g(q * (.3 + y * 1.4), 49.53 + y * .7, .05), .022, .012)
        k.ball(g(q * .5, 49.27, .05), (.1, .1, .06)).limb(g(q * .52, 49.18, .05), g(q * .3, 49.2, .05), .035).limb(g(q * .3, 49.2, .05), g(q * .22, 49.33, .05), .035, .022)
    carve(m, k, .024, shade(TRIM, .75))


def east_wing(cx, rng):
    """Four storeys, narrow end with bay window and small portal to Bastionstraße."""
    m, far = cx.m, cx.m.far
    f, L = edge(EAST[0], EAST[1])
    c = 5.67
    door = Op(c, 2.3, STREET + .25, 40.3, .75, 8)
    storeys(m, f, L, [2.27, (c, 2.1), 9.05], rng, far, UPPER, True, skip=(1,), extra=[door], low_skip=(1,), w=1.5)
    ledges(m, f, 0, L, far)
    cornice(m, f, -.1, L + .1, UPPER - .45, .45, .45, TRIM, far)
    for t, w in ((.54, .85), (3.74, .78), (7.52, .78), (L - .54, .85)):
        pilaster(m, f, t, 43.72, MAIN - 1.15, w)
        pilaster(m, f, t, MAIN, UPPER - .45, w)
    pane(m, f, door.ring(), .02 if far else -.35, DOOR, .02)
    if not far:
        reveal(m, "stone", f, door.ring(), .35, TRIM)
        frame(m, f, door, .6, .1)
        frame(m, f, door, .3, .2)
        pane(m, f, [(c - 1.05, 38.98), (c + 1.05, 38.98), (c + 1.05, 39.5), (c + .6, 40.02), (c, 40.18), (c - .6, 40.02), (c - 1.05, 39.5)], -.33, lin("#35434C"), .3)
        for x in (-.36, .36):
            box(m, "trim", f, c + x - .02, c + x + .02, 38.98, 40.08, -.33, -.29, DOOR, "flr")
        box(m, "trim", f, c - 1.15, c + 1.15, 38.86, 38.98, -.35, -.27, shade(DOOR, 1.3), "ftd")
        box(m, "trim", f, c - .05, c + .05, door.y0, 38.86, -.35, -.27, shade(DOOR, 1.3), "flr")
        for x in (-.58, .58):
            for y, h in ((37.05, .75), (37.95, .8)):
                box(m, "trim", f, c + x - .4, c + x + .4, y, y + h, -.34, -.3, shade(DOOR, 1.5), "f")
        k = Clay(.05).ball(f(c, 40.75, .2), (.34, .36, .16))  # shield over the door
        for q in (-1, 1):
            k.limb(f(c + q * .3, 41.05, .2), f(c + q * .62, 40.75, .16), .1, .07).limb(f(c + q * .62, 40.75, .16), f(c + q * .4, 40.45, .16), .07, .05)
        carve(m, k, .07, TRIM)
    # bay window over the portal: flat in front, hollow sides
    R = [(c - 2.2, 0), (c - 1.65, 1.15), (c + 1.65, 1.15), (c + 2.2, 0)] if far else [(c - 2.2, 0), (c - 1.87, .3), (c - 1.65, 1.15), (c + 1.65, 1.15), (c + 1.87, .3), (c + 2.2, 0)]
    pts = [tuple(f(t, 0, n)[[0, 2]]) for t, n in R]
    for p, q in zip(pts, pts[1:]):
        g, w = edge(p, q)
        big = w > 3
        ops = [Op(w / 2, 1.66, 44.3, 47.55, .35, 8)] if big else [Op(w / 2, .42, 44.35, 46.2, .1, 3)] if w > .8 else []
        eyes = [oval(w / 2, 46.95, .2, .3, 10)] if w > .8 and not big else []
        front(m, "stone", g, 0, w, 42.95, 47.85, [*ops, *eyes], STONE, far)
        for o in ops:
            sash(m, g, o, rng, far, .2, lights=2 if big else 1, cross=(.72,), cut=((1, 2), (2, 1)), on=.8 if big else .2)
        for o in eyes:
            pane(m, g, o, .02 if far else -.12, lin("#35434C"), .1)
            band(m, "stone", g, o, w_ring(o, 1.4), -.12 if not far else 0, .05, TRIM)
        if big and not far:
            frame(m, g, ops[0], .2, .1)
            for t in (.3, w - .3):  # strips with garlands
                box(m, "stone", g, t - .24, t + .24, 44.1, 47.6, 0, .09, TRIM, "flrt")
                carve(m, Clay(.03).ball(g(t, 47.2, .12), (.15, .17, .1)).limb(g(t, 47.0, .13), g(t, 45.9, .12), .1, .04), .06, shade(TRIM, .9))
            panel(m, g, w / 2, 1.7, 43.15, 43.85)
    plan = Polygon([*pts, tuple(f(c + 2.2, 0, -.1)[[0, 2]]), tuple(f(c - 2.2, 0, -.1)[[0, 2]])]).buffer(0)
    steps = [(1.45, .4, 41.65, 41.95), (1.93, .75, 41.95, 42.45), (2.27, 1.25, 42.45, 42.95)]  # corbel in three steps
    for w, n, y0, y1 in steps[2:] if far else steps:
        q = Polygon([tuple(f(t, 0, v)[[0, 2]]) for t, v in ((c - w, -.1), (c + w, -.1), (c + w, n * .5), (c + w * .8, n), (c - w * .8, n), (c - w, n * .5))])
        skirt(m, "stone", q, y0, y1, TRIM)
        flat(m, "stone", q, y0, shade(LOW, .6), up=False)
        flat(m, "stone", q, y1, TRIM)
    flat(m, "trim", plan, 47.85, COPPER)
    if not far:
        for q in (-1, 1):  # small domes of metal on the hollow sides
            x_, _, z_ = f(c + q * 1.9, 0, .22)
            lathe(m, "trim", (x_, 0, z_), [(.42, 47.8), (.42, 47.95), (.36, 48.25), (.2, 48.5), (.0, 48.6)], shade(COPPER, .55), 10)
    bay_head(m, f.at(c, -.95, 1.33), far)
    # gable
    o = Op(c, 1.47, 57.95, 59.95, .15, 6)
    curved_gable(m, f, GABLE_EAST, L / 2, L - .1, UPPER, 6.4, holes=[o.ring()])
    sash(m, f, o, rng, far, .2, PLASTER, lights=3, cut=((1, 1), (1, 2)))
    if not far:
        frame(m, f, o, .2, .1)
        box(m, "stone", f, c - .17, c + .17, 59.85, 60.4, 0, .16, TRIM, "flrtd")
        for t in (3.85, 7.49):  # strips beside the raised middle
            box(m, "stone", f, t - .35, t + .35, UPPER, 61.9, 0, .1, shade(PLASTER, 1.05), "flrt")
        for q in (-1, 1):  # sunk fields at the sides
            tri = np.array([(L / 2 + q * 2.4, 57.4), (L / 2 + q * 4.3, 57.4), (L / 2 + q * 3.9, 58.75), (L / 2 + q * 3.1, 59.35), (L / 2 + q * 2.4, 60.6)])[::q]
            band(m, "stone", f, w_ring(tri, .88), tri, 0, .06, shade(PLASTER, 1.06))
    # yard side: windows on every storey; the first axes stand back behind the rest
    y = UPPER - .2
    g, w = edge(EAST[2], EAST[3])
    k, n = 5.5, .3
    court(m, g, k, y, [1.55, 4.0], rng, far, stair=True)
    g = g.at(k, 0, n)
    court(m, g, w - k, y, [1.75, 4.45, 7.15, 9.85], rng, far, low=((36.8, 38.2), (40.2, 41.7)), returns=((w - k - 1.1, w - k),), piers=(.35,), ashlar=True)
    for q in (Frame(g(0, 0, -n), g.n), Frame(g(w - k, 0, 0), -g.n)):  # cheeks of the part that stands forward
        rect(m, "stone", q, 0, n, FOOT, y, 0, STONE)
    # end wall in the yard: ashlar, one row of windows over a door
    g, w = edge(EAST[3], EAST[4])
    door = Op(w - 1.75, 1.45, STREET + .1, 40.3, .72, 8)
    ops = [Op(w - 1.75, 1.2, 43.6, 46.4, .4, 6), Op(w - 1.75, 1.2, 48.5, 51.1, .3, 6), Op(w - 1.75, 1.2, 53.75, 55.7)]
    front(m, "stone", g, 0, w, FOOT, BELT, [door], shade(LOW, .85), far)
    front(m, "stone", g, 0, w, BELT, y, ops, STONE, far)
    courses(m, g, 0, w, SILL1, BELT - .45, [door], LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    courses(m, g, 0, w, 43.6, 51.8, ops, STONE, rng, far, 1.5, .62, .02, .02, spread=.05)
    ledges(m, g, 0, w, far)
    for o in ops:
        sash(m, g, o, rng, far)
        frame(m, g, o)
        sill(m, g, o)
        if o.rise:
            hood(m, g, o.t, 1.95, o.y1 + .35)
    pane(m, g, door.ring(), .02 if far else -.35, DOOR, .02)
    if not far:
        reveal(m, "stone", g, door.ring(), .35, TRIM)
        frame(m, g, door, .3, .12)
        pane(m, g, [(door.t - .6, 39.1), (door.t + .6, 39.1), (door.t + .4, 40.0), (door.t - .4, 40.0)], -.33, lin("#35434C"), .3)
    for t in (.4, 1.3, w - 3.1, w - .4):
        pilaster(m, g, t, 43.5, MAIN - 1.15)
        pilaster(m, g, t, MAIN, y - .3)
    for a, b, t0, t1 in ((1, 2, 0, 1.0), (4, 0, -1.85, 0)):  # stone where the front turns the corner
        g, w = edge(EAST[a], EAST[b])
        rect(m, "stone", g, 0, w, FOOT, BELT, 0, LOW)
        rect(m, "stone", g, 0, w, BELT, UPPER, 0, STONE)
        t0, t1 = (t0, t1) if a == 1 else (w + t0, w)
        ledges(m, g, t0, t1, far)
        cornice(m, g, 0, w, UPPER - .45, .45, .45, TRIM, far)
    s = mid(EAST[3], EAST[4])
    n = mid(EAST[0], EAST[1])
    faces(m, "slate", [[V(EAST[0], y), V(EAST[4], y), V(s, 61.6), V(n, 61.6)], [V(EAST[1], y), V(EAST[2], y), V(EAST[3], y), V(s, 61.6), V(n, 61.6)]], SLATE)
    g, w = edge(EAST[3], EAST[4])
    half = np.array([(0, 0), (.1, .55), (.35, 1.05), (.8, 1.5), (1.45, 1.9), (w / 2, 5.2)])  # hollow foot, straight to the point
    ring = np.r_[[(w, 0)], half[1:-1] * (-1, 1) + (w, 0), [(w / 2, 5.2)], half[-2:0:-1], [(0, 0)]] + (0, y)
    slits = [Op(w / 2 + x, .55, 58.3, 59.9 + (.35 if x == 0 else 0), .15, 3) for x in (-1.0, 0, 1.0)]
    fill(m, "render", g, [ring, *([] if far else [o.ring()[::-1] for o in slits])], 0, PLASTER)
    fill(m, "render", Frame(g.o - g.n * .5, -g.t), [np.column_stack([-ring[:, 0], ring[:, 1]])[::-1]], 0, shade(PLASTER, .9))
    a, b = ring[:-1], ring[1:]
    e = 0 if far else .2
    P = [g(a[:, 0], a[:, 1], e), g(b[:, 0], b[:, 1], e), g(b[:, 0], b[:, 1], -.5), g(a[:, 0], a[:, 1], -.5)]
    m.add("trim", np.stack([P[0], P[1], P[2], P[0], P[2], P[3]], 1).reshape(-1, 3, 3), shade(ZINC, 1.05))
    if not far:
        for o in slits:
            window(m, g, o, rng, far, .2, (1, 3), stone=PLASTER, on=.2)
        q = (ring - (w / 2, y)) * (.955, .94) + (w / 2, y)
        for i in range(len(ring) - 1):  # raised rim
            fill(m, "render", g, [np.array([ring[i], ring[i + 1], q[i + 1], q[i]])], e, shade(PLASTER, 1.05))
        for t in (w / 2 - 2.7, w / 2 + 2.7):  # blind round fields
            band(m, "render", g, oval(t, 58.0, .7, .9, 20), oval(t, 58.0, .85, 1.05, 20), 0, .06, shade(PLASTER, 1.06))
    cx.solid(Polygon(EAST), FOOT, UPPER)


def court(m, f, L, top, axes, rng, far, low=(), blind=(), returns=(), piers=(), ashlar=False, stair=False, fields=(ROUGH, OCHRE)):
    """Side to the yard (photos of 2005 and 2020): ochre plaster between stone frames, two rows of arched windows, straight ones above the cornice."""
    w = 1.3 if len(axes) > 6 else 1.2
    row = lambda y0, y1, rise=0.0: [Op(t, w, y0, y1, rise, 6) if rise else Op(t, w, y0, y1) for t in axes]  # noqa: E731
    a, b, c = row(43.9, 46.55, .35), row(48.75, 51.4, .3), row(53.55, 55.65)
    g = [o for q in low for o in row(*q)]
    dead = [r[i] for r in (a, b, c) for i in blind]
    open_ = [o for o in (*g, *a, *b, *c) if o not in dead]
    front(m, "stone" if ashlar else "render", f, 0, L, FOOT, BELT, g, shade(LOW, .85) if ashlar else ROUGH, far)
    if ashlar:
        courses(m, f, 0, L, 37.0, BELT - .45, g, LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    front(m, "render", f, 0, L, BELT, MAIN, [o for o in open_ if BELT < o.y0 < MAIN], fields[0], far)
    front(m, "render", f, 0, L, MAIN, top, [o for o in open_ if o.y0 > MAIN], fields[1], far)
    for o in open_:
        window(m, f, o, rng, far, .22, (2, 4), stone=FRAME)
    for t0, t1 in returns:  # ashlar at the outer corner
        for y0, y1, col in ((FOOT, BELT, LOW), (BELT, top, STONE)):
            box(m, "stone", f, t0, t1, y0, y1, 0, .05, col, "flr")
    cornice(m, f, 0, L, MAIN - .55, .55, .5, TRIM, far)
    cornice(m, f, 0, L, top - .35, .35, .4, FRAME, far)
    cornice(m, f, 0, L, BELT - .4, .4, .22, FRAME, far)
    if far:
        return
    box(m, "trim", f, 0, L, top, top + .12, .1, .5, ZINC, "ftdb")  # gutter
    box(m, "trim", f, 0, L, MAIN, MAIN + .05, 0, .52, ZINC, "ft")
    for t in piers:
        for y0, y1 in ((BELT, MAIN - .55), (MAIN, top - .35)):
            box(m, "stone", f, t - .3, t + .3, y0, y1, 0, .14, shade(TRIM, .97), "flr")
    for o in dead:
        fill(m, "render", f, [o.ring()], .02, shade(OCHRE, 1.12))
    for o in (*(() if ashlar else g), *a, *b, *c):
        frame(m, f, o, .2, .08, FRAME)
        box(m, "stone", f, o.t - .13, o.t + .13, o.y1 - .05, o.y1 + .38, 0, .17, FRAME, "flrd")
        if stair and (o is a[0] or o is b[0]):
            continue
        box(m, "stone", f, o.t - w / 2 - .22, o.t + w / 2 + .22, o.y0 - .14, o.y0, 0, .15, shade(FRAME, .6), "ftdlr")
    if ashlar:
        for o in g:
            sill(m, f, o, .1)
            for t in np.linspace(o.t - .5, o.t + .5, 8) if o.y0 < 38 else ():  # bars
                box(m, "trim", f, t - .012, t + .012, o.y0, o.y1, .0, .025, lin("#D9DADA"), "flr")
    for o in (a[0], b[0]) if stair else ():  # the stairs run behind these: sills on a slope
        x0, x1 = o.t - w / 2, o.t + w / 2
        fill(m, "render", f, [np.array([(x0, o.y0), (x1, o.y0), (x0, o.y0 + 1.3)])], .02, ROUGH)
        fill(m, "stone", f, [np.array([(x0 - .2, o.y0 + 1.3), (x1 + .1, o.y0 - .05), (x1 + .1, o.y0 + .1), (x0 - .2, o.y0 + 1.47)])], .16, shade(FRAME, 1.1))
    for o in (*a, *b):  # strips up the sides, a curved ledge over the arch, a sunk panel below
        for q in (-1, 1):
            t = o.t + q * (w / 2 + .3)
            box(m, "stone", f, t - .1, t + .1, o.y0 - 1.15, o.y1 - .12, 0, .06, FRAME, "flr")
        x = np.linspace(-1, 1, 9)
        y = o.y1 + .08 + .3 * np.cos(x * np.pi / 2)
        P = np.column_stack([o.t + x * (w / 2 + .42), y])
        for i in range(8):
            (t0, y0), (t1, y1) = P[i], P[i + 1]
            fill(m, "stone", f, [np.array([(t0, y0 - .14), (t1, y1 - .14), (t1, y1), (t0, y0)])], .14, FRAME)
            m.add("stone", f([t0, t1, t1, t0, t1, t0], [y0, y1, y1, y0, y1, y0], [.14, .14, 0, .14, 0, 0]), FRAME)
        for t0, t1 in zip([0, *[e + w / 2 + .42 for e in axes]], [*[e - w / 2 - .42 for e in axes], L]):
            if o is a[0] or o is b[0]:
                if t1 - t0 > .05:
                    box(m, "stone", f, t0, t1, o.y1 - .06, o.y1 + .08, 0, .1, FRAME, "ftdlr")


def annex(cx, rng):
    """Low building along the yard side of the middle wing: small barred windows and a round-headed door at each end."""
    m, far = cx.m, cx.m.far
    f, L = edge((-6199.6, -7770.6), (-6173.2, -7769.3))
    top = 39.95
    doors = [Op(1.75, 1.25, STREET + .1, 39.6, .6, 8), Op(L - 1.75, 1.25, STREET + .1, 39.6, .6, 8)]
    mid_ = Op(L / 2, 1.1, STREET + .1, 38.8)
    ops = [Op(t, 1.35, 38.75, 39.35) for t in (4.6, 7.2, 9.8, L - 9.8, L - 7.2, L - 4.6)]
    front(m, "render", f, 0, L, FOOT, top, [*doors, mid_, *ops], ROUGH, far)
    for a, b in (((-6173.2, -7769.3), (-6172.9, -7775.2)), ((-6199.3, -7776.4), (-6199.6, -7770.6))):
        g, w = edge(a, b)
        rect(m, "render", g, 0, w, FOOT, top + .3, 0, ROUGH)
    a, b, c, d = (-6199.6, -7770.6), (-6173.2, -7769.3), (-6172.9, -7775.2), (-6199.3, -7776.4)
    faces(m, "trim", [[V(a, top), V(b, top), V(c, 40.29), V(d, 40.29)]], FELT)
    cornice(m, f, 0, L, top - .3, .3, .3, shade(FRAME, .8), far)
    for o in (*doors, mid_):
        pane(m, f, o.ring(), .02 if far else -.3, shade(DOOR, .5), .02)
    for o in ops:
        window(m, f, o, rng, far, .2, (3, 1), stone=ROUGH)
    if not far:
        box(m, "stone", f, 0, L, FOOT, 36.95, 0, .08, shade(LOW, .8), "ft")
        for o in ops:
            frame(m, f, o, .12, .05, FRAME)
            for t in np.linspace(o.t - .55, o.t + .55, 9):
                box(m, "trim", f, t - .012, t + .012, o.y0, o.y1, .0, .025, lin("#D9DADA"), "flr")
        for o in doors:  # round canopy, stone at the sides
            reveal(m, "stone", f, o.ring(), .3, FRAME)
            frame(m, f, o, .2, .2, FRAME)
            for q in (-1, 1):
                box(m, "stone", f, o.t + q * 1.15 - .25, o.t + q * 1.15 + .25, FOOT, 39.7, 0, .25, FRAME, "flrt")
        for o in doors:
            x = np.linspace(-1.55, 1.55, 11)
            up = 39.75 + 1.05 * np.cos(x / 1.55 * np.pi / 2) ** .8
            swung(m, f.at(0, 0, .28), o.t + x, up, 39.7, [], 1.6, .2, col=ROUGH, cap=shade(ZINC, .6))
    cx.solid(Polygon([a, b, c, d]), FOOT, top)


def dormer(m, f, t, y, rng, back=2.3):
    """Round-headed dormer of zinc in the mansard; f stands on the wall below."""
    n = -.55
    o = Op(t, 1.2, y + .3, y + 2.75, .6, 8)
    if m.far:
        box(m, "trim", f, t - 1.05, t + 1.05, y, y + 3.0, n - back, n, ZINC, "flrt")
        return pane(m, f, o.ring(), n + .03, lin("#35434C"), .3)
    g = f.at(0, 0, n)
    out = Op(t, 2.1, y, y + 3.35, 1.05, 10)
    fill(m, "trim", g, [out.ring(), o.ring()[::-1]], 0, ZINC)
    sash(m, g, o, rng, False, .15, ZINC, cut=((1, 1), (1, 1)))
    band(m, "trim", g, out.grow(-.3, 0).ring(), out.ring(), 0, .2, shade(ZINC, .9), skip_first=True)
    for a in np.radians(np.arange(18, 180, 24)):  # joints of the hood, and its keystone
        u, v = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)]) * .025
        q = np.array([(t, y + 2.3)] * 4) + [u * .76 - v, u * 1.04 - v, u * 1.04 + v, u * .76 + v]
        fill(m, "trim", g, [q], .21, shade(ZINC, .6))
    box(m, "trim", g, t - .15, t + .15, y + 2.95, y + 3.5, 0, .3, ZINC, "flrtd")
    for q in (-1, 1):  # pillars with a small cornice
        box(m, "trim", g, t + q * 1.27 - .22, t + q * 1.27 + .22, y, y + 2.05, -.5, .2, shade(ZINC, .95), "flr")
        box(m, "trim", g, t + q * 1.27 - .28, t + q * 1.27 + .28, y + 2.05, y + 2.25, -.5, .28, shade(ZINC, .85), "flrtd")
    r = out.ring()[1:]
    r = np.vstack([r, out.ring()[:1]])
    a, b = r[:-1], r[1:]
    P = [g(a[:, 0], a[:, 1], .12), g(b[:, 0], b[:, 1], .12), g(b[:, 0], b[:, 1], -back), g(a[:, 0], a[:, 1], -back)]
    m.add("trim", np.stack([P[0], P[3], P[2], P[0], P[2], P[1]], 1).reshape(-1, 3, 3), shade(ZINC, .8), crease=40)


def koe_block(cx, rng):
    """Three storeys to the Königsallee, mansard, and in the middle a fourth storey with the large gable."""
    m, far = cx.m, cx.m.far
    # north side: blank but for one window
    f, L = edge(KOE[0], KOE[1])
    o = Op(3.7, 1.25, 38.9, 41.45)
    front(m, "stone", f, 0, L, FOOT, BELT, [o], shade(LOW, .8), far)
    courses(m, f, 0, L, SILL1, BELT - .45, [o], LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    sash(m, f, o, rng, far, stone=LOW)
    sill(m, f, o)
    front(m, "stone", f, 0, L, BELT, MAIN, [], STONE, far)
    courses(m, f, .5, L, 43.7, 51.8, [], STONE, rng, far, 1.5, .62, .02, .02, spread=.05)
    ledges(m, f, 0, L, far)
    # east front, both sides of the middle (frames run from south to north)
    for p, q, axes in ((KOE_MID[0], KOE[0], (1.9, 4.35, 6.8)), (KOE[3], KOE_MID[3], (1.9, 4.35, 6.8))):
        f, L = edge(p, q)
        storeys(m, f, L, axes, rng, far)
        ledges(m, f, 0, L, far)
        for t in (.35, 3.12, 5.58, L - .4):
            pilaster(m, f, t, 43.5, MAIN - 1.15, .42)
    # the middle
    f, L = edge(KOE_MID[2], KOE_MID[1])
    storeys(m, f, L, (2.3, 5.12, 7.95), rng, far, UPPER, True, french=True, w=1.48)
    ledges(m, f, 0, L, far)
    cornice(m, f, -.1, L + .1, UPPER - .45, .45, .45, TRIM, far)
    for t, w in ((.62, 1.1), (3.71, .66), (6.54, .66), (L - .62, 1.1)):
        pilaster(m, f, t, 43.72, MAIN - 1.15, w)
        pilaster(m, f, t, MAIN, UPPER - .45, w)
    c = 5.12
    o = Op(c, 1.15, 61.2, 62.75, .2, 6)
    eyes = [oval(t, 58.45, .56, .5, 14) for t in (2.2, c, 8.0)]
    curved_gable(m, f, GABLE_KOE, L / 2, L, UPPER, 7.7, holes=[*eyes, o.ring()])
    sash(m, f, o, rng, far, .2, PLASTER, on=.2, cut=((1, 1), (1, 1)))
    for h in eyes:
        pane(m, f, h, .03 if far else -.18, lin("#35434C"), .1)
        if not far:
            band(m, "stone", f, h, w_ring(h, 1.28), -.18, .09, TRIM)
            t = h[:, 0].mean()
            box(m, "stone", f, t - .13, t + .13, 58.9, 59.3, 0, .16, TRIM, "flrtd")
            box(m, "trim", f, t - .03, t + .03, 57.95, 58.95, -.18, -.12, WHITE, "flr")
    if not far:
        frame(m, f, o, .2, .1)
        box(m, "stone", f, c - .15, c + .15, 62.65, 63.2, 0, .16, TRIM, "flrtd")
        for t in (3.5, 6.72):
            box(m, "stone", f, t - .3, t + .3, UPPER, 63.4, 0, .1, shade(PLASTER, 1.05), "flrt")
    for p, q in ((KOE_MID[1], (-6157.7, -7778.2)), ((-6158.2, -7767.8), KOE_MID[2])):  # cheeks of the fourth storey
        g, w = edge(p, q)
        rect(m, "stone", g, 0, w, FOOT, UPPER, 0, STONE)
    a, b, c, d = KOE_MID[1], KOE_MID[2], (-6167.6, -7768.2), (-6167.1, -7778.6)
    pitched(m, a, b, c, d, UPPER - .1, 61.0)
    # mansard: hollow at the foot, flat on top
    for z0, z1, north in ((-7786.7, -7778.0, True), (-7767.7, -7759.0, False)):
        x0 = lambda z: -6154.35 - .05 * (z + 7786.7)  # noqa: E731
        s = 1 if north else -1
        zo, zi = (z0, z1) if north else (z1, z0)
        prof = [(0, MAIN - .02), (.75, 54.0), (1.3, 55.2), (1.75, 56.7), (2.0, 57.3), (2.6, 57.65)]
        if far:
            prof = [prof[0], prof[2], prof[-1]]
        for (d0, y0), (d1, y1) in zip(prof, prof[1:]):
            A = lambda d, y, w=1.0: (x0(zo) - d, y, zo + s * d * w)  # noqa: E731
            B = lambda d, y: (x0(zi) - d, y, zi)  # noqa: E731
            C = lambda d, y: (-6162.2, y, zo + s * d - .3)  # noqa: E731
            faces(m, "slate" if y1 < 57.4 else "trim", [[A(d0, y0), B(d0, y0), B(d1, y1), A(d1, y1)], [A(d0, y0), C(d0, y0), C(d1, y1), A(d1, y1)]], SLATE if y1 < 57.4 else shade(ZINC, .7))
        faces(m, "slate", [[(x0(zo) - 2.6, 57.65, zo + s * 2.6), (x0(zi) - 2.6, 57.65, zi), (-6162.4, 57.65, zi), (-6162.4, 57.65, zo + s * 2.3)]], FELT)
        f, L = edge((x0(z1), z1), (x0(z0), z0))
        dormer(m, f, L / 2, MAIN - .1, rng)
    f, L = edge(KOE[0], KOE[1])
    dormer(m, f, 4.0, MAIN - .1, rng)
    g, w = edge(KOE[2], KOE[3])
    rect(m, "stone", g, 0, w, FOOT, BELT, 0, LOW)
    rect(m, "stone", g, 0, w, BELT, MAIN, 0, STONE)
    courses(m, g, 0, w, SILL1, BELT - .45, [], LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    courses(m, g, 0, w, 43.6, 51.8, [], STONE, rng, far, 1.5, .62, .02, .02, spread=.05)
    ledges(m, g, 0, w, far)
    cx.solid(Polygon(KOE), FOOT, 57.6)


def middle_wing(cx, rng):
    """Nine axes of classrooms; above the cornice the set-back glass storey."""
    m, far = cx.m, cx.m.far
    f, L = edge(MIDDLE[0], MIDDLE[1])
    storeys(m, f, L, [1.65 + 2.875 * i for i in range(9)], rng, far, w=1.38)
    ledges(m, f, 0, L, far)
    for i in range(10):
        pilaster(m, f, np.clip(.21 + 2.875 * i, .25, L - .25), 43.5, MAIN - 1.15, .42)
    g, top, metal = f.at(0, 0, -1.1), 56.0, lin("#8E9599")
    rect(m, "trim", g, 0, L, MAIN - .1, 53.4, 0, metal)
    for i in range(9):  # three panes over every axis, broad posts between
        a, b = max(.21 + 2.875 * i, .25) + .2, min(.21 + 2.875 * (i + 1), L - .25) - .2
        for j in range(3):
            q = (a + (b - a) * j / 3, a + (b - a) * (j + 1) / 3)
            pane(m, g, [(q[0], 53.4), (q[1], 53.4), (q[1], 55.25), (q[0], 55.25)], 0, lin("#6F8C9A"), .7 if (i * 3 + j) % 4 else .05)
            if j and not far:
                box(m, "trim", g, q[0] - .04, q[0] + .04, 53.4, 55.25, 0, .08, metal, "flr")
    for i in range(10):
        t = np.clip(.21 + 2.875 * i, .2, L - .2)
        box(m, "trim", g, t - .24, t + .24, 53.4, 55.25, 0, .02 if far else .12, metal, "f" if far else "flr")
    rect(m, "stone", g, 0, L, 55.25, top, .05, shade(TRIM, .95))  # band of slabs
    if not far:
        for t in np.arange(.96, L, .96):
            box(m, "stone", g, t - .02, t + .02, 55.25, top, .05, .055, shade(TRIM, .6), "f")
    box(m, "trim", g, 0, L, top - .12, top, 0, .4, shade(ZINC, .7), "ftd")
    e0, e1 = (g(t, 0, .4) for t in (0, L))
    faces(m, "slate", [[V(MIDDLE[0], MAIN), V(MIDDLE[1], MAIN), (*g(L, MAIN, 0),), (*g(0, MAIN, 0),)]], FELT)
    r0, r1 = (-6172.7, 60.3, -7781.0), (-6199.1, 60.3, -7782.2)
    faces(m, "slate", [[(e0[0], top, e0[2]), (e1[0], top, e1[2]), r1, r0], [r0, r1, V(MIDDLE[2], 56.8), V(MIDDLE[3], 56.8)]], SLATE)
    b, w = edge(MIDDLE[2], MIDDLE[3])
    court(m, b, w, 56.8, [1.7 + 2.9 * i for i in range(9)], rng, far, low=((40.45, 41.55),), blind=(4,))
    if not far:  # skylight and hatch on the roof to the yard
        for t, v, y0, y1, col in ((8.6, 1.2, 57.2, 58.0, ZINC), (13.6, 2.4, 57.0, 58.25, SLATE)):
            box(m, "trim", b, t - v / 2, t + v / 2, y0 - .6, y1, -1.9, -.75, col, "flrt")
    annex(cx, rng)
    cx.solid(Polygon(MIDDLE), FOOT, 56.8)


def hall_front(m, f, L, c, k, rng, far, gable_h):
    """Front of the assembly hall, measured on the western one: five windows below, three between half columns and two arched ones above, then the
    tall window of three lights and a curved gable. k: scale of the widths."""
    P = lambda x: c + x * k  # noqa: E731
    low = [Op(P(x), w * k, 38.3, 41.55) for x, w in ((-4.5, 1.37), (-1.85, 1.12), (0, 1.12), (1.87, 1.12), (4.5, 1.37))]
    arch = [Op(P(x), 1.4 * k, 43.85, 46.62, .5, 8) for x in (-4.52, 4.52)]
    trio = [Op(P(x), 1.25 * k, 43.85, 46.46) for x in (-1.85, 0, 1.85)]
    tall = [Op(P(x), w * k, 48.36, 54.35) for x, w in ((-1.8, 1.08), (0, 1.73), (1.8, 1.08))]
    front(m, "stone", f, 0, L, FOOT, BELT, low, shade(LOW, .8), far)
    front(m, "stone", f, 0, L, BELT, HALL, [*arch, *trio, *tall], STONE, far)
    courses(m, f, 0, L, SILL1, BELT - .45, low, LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
    for o in low:
        sash(m, f, o, rng, far, stone=LOW, cross=(.72,))
        sill(m, f, o)
        if not far:
            box(m, "trim", f, o.t - .5, o.t + .5, STREET + .38, STREET + .8, .14, .15, BLIND, "f")
    for o in arch:
        sash(m, f, o, rng, far, cross=(.75,))
        frame(m, f, o, .22, .1)
        hood(m, f, o.t, 2.0 * k, 47.05, .32)
    for o in trio:
        sash(m, f, o, rng, far, .35, cross=(.72,))
    for o in tall:
        sash(m, f, o, rng, far, .45, on=.7, lights=2 if o.w > 1.3 else 1, cross=(.254, .778), cut=((2, 2), (2, 5), (2, 2)))
    ledges(m, f, 0, L, far, main=False)
    cornice(m, f, -.1, L + .1, HALL - .55, .55, .55, TRIM, far)
    slits = [Op(P(x), w * k, 57.9, y) for x, w, y in ((-1.28, .75, 60.4), (0, 1.15, 60.05), (1.28, .75, 60.4))]
    q = [(-.9, 61.35), (-.75, 61.15), (.75, 61.15), (.9, 61.35), (.88, 61.55), (.68, 62.1), (.57, 62.6), (.55, 63.05), (.4, 63.28), (0, 63.37), (-.4, 63.28), (-.55, 63.05), (-.57, 62.6), (-.68, 62.1), (-.88, 61.55)]
    bell = np.array([(P(x), y) for x, y in q])
    curved_gable(m, f, GABLE_HALL, L / 2, L, HALL, gable_h, holes=[*[o.ring() for o in slits], bell])
    for o in slits:
        sash(m, f, o, rng, far, .2, PLASTER, on=.2, lights=2 if o.w > .9 else 1, cut=((1, 2), (2, 1)))
    pane(m, f, bell, .03 if far else -.2, lin("#35434C"), .05)
    if far:
        return
    for x in (-4.45, 4.45):  # blind oval medallions
        o = oval(P(x), 53.45, .62, .92, 20)
        fill(m, "stone", f, [o], .05, shade(STONE, 1.06))
        band(m, "stone", f, o, oval(P(x), 53.45, .75, 1.05, 20), 0, .12, TRIM)
    # ledge over the first floor, swinging up over the arched windows
    u = np.linspace(-1, 1, 9)
    up = .92 * np.cos(u * np.pi / 2) ** 1.3
    x = np.r_[-L / 2 / k, -4.5 + 1.4 * u, 4.5 + 1.4 * u, L / 2 / k]
    mould(m, f, np.clip(P(x), 0, L), 47.75 + np.r_[0, up, up, 0], .25, .32)
    box(m, "stone", f, P(-2.75), P(2.75), 46.62, 47.06, 0, .22, TRIM, "flrtd")
    for x in (-2.7, -.92, .92, 2.72):  # columns between the three windows
        x_, _, z_ = f(P(x), 0, .02)
        lathe(m, "stone", (x_, 0, z_), [(.24, 43.8), (.24, 43.95), (.18, 44.05), (.16, 46.2), (.23, 46.35), (.23, 46.62)], TRIM, 8)
        box(m, "stone", f, P(x) - .27, P(x) + .27, 46.3, 46.5, 0, .27, TRIM, "flrtd")
    for x, w in ((-1.85, 1.3), (0, 1.3), (1.85, 1.3), (-4.52, 1.5), (4.52, 1.5)):
        panel(m, f, P(x), w * k, 42.85, 43.25)
    # frame of the tall window, and the posts between its lights
    o = Op(c, 5.0 * k, 48.0, 54.4)
    band(m, "stone", f, o.ring(), o.grow(.24).ring(), 0, .13, TRIM)
    for x in (-1.07, 1.07):
        box(m, "stone", f, P(x) - .12, P(x) + .12, 48.36, 54.35, 0, .1, TRIM, "flr")
    box(m, "stone", f, 0, L, 54.9, 55.2, 0, .14, TRIM, "ftdlr")
    for t in (.42 * k, L - .42 * k):
        pilaster(m, f, t, 43.72, HALL - .55, .7)
    # gable: sill, surround of the bell-shaped window, raised middle, sunk fields at the sides
    box(m, "stone", f, P(-1.95), P(1.95), 57.6, 57.9, 0, .2, TRIM, "ftdlr")
    band(m, "stone", f, bell, w_ring(bell, 1.32), -.2, .1, TRIM)
    box(m, "stone", f, c - .16, c + .16, 63.3, 63.85, 0, .2, TRIM, "flrtd")
    for y in (61.95, 62.75):
        box(m, "trim", f, P(-.62 if y < 62.5 else -.52), P(.62 if y < 62.5 else .52), y - .03, y + .03, -.2, -.13, WHITE, "ftd")
    for x in (-.2, .2):
        box(m, "trim", f, P(x) - .025, P(x) + .025, 61.15, 63.3, -.2, -.13, WHITE, "flr")
    for q in (-1, 1):
        s = np.array([(2.05, HALL), (2.4, HALL), (2.4, 60.8), (1.75, 63.65), (1.45, 63.65), (2.05, 60.8)]) * (q, 1)
        fill(m, "stone", f, [np.array([(P(a), b) for a, b in s])[::q]], .1, shade(PLASTER, 1.06))
        tri = np.array([(P(q * a), b) for a, b in ((3.7, 57.55), (5.75, 57.55), (5.6, 58.7), (4.6, 59.35), (3.7, 60.2))])[::q]
        band(m, "stone", f, w_ring(tri, .88), tri, 0, .06, shade(PLASTER, 1.06))


def west_wing(cx, rng):
    m, far = cx.m, cx.m.far
    f, L = edge(WEST[0], WEST[1])
    hall_front(m, f, L, 6.17, .95, rng, far, 8.7)
    f, L = edge(WEST_MID[1], WEST_MID[2])
    hall_front(m, f, L, L / 2, 1.0, rng, far, 9.1)
    for a, b in ((WEST_MID[0], WEST_MID[1]), (WEST_MID[2], WEST_MID[3])):
        g, w = edge(a, b)
        front(m, "stone", g, 0, w, FOOT, BELT, [], LOW, far)
        front(m, "stone", g, 0, w, BELT, HALL, [], STONE, far)
        ledges(m, g, 0, w, far, main=False)
        cornice(m, g, 0, w, HALL - .55, .55, .55, TRIM, far)
    for a, b, t in ((WEST[1], WEST_MID[0], 4.2), (WEST_MID[3], SOUTH[0], 3.08)):  # one axis beside the projection
        g, w = edge(a, b)
        ops = [Op(t, 1.75, 38.3, 41.55), Op(t, 1.75, 43.86, 46.7, .5, 8), Op(t, 1.8, 48.63, 54.5)]
        front(m, "stone", g, 0, w, FOOT, BELT, ops[:1], shade(LOW, .8), far)
        front(m, "stone", g, 0, w, BELT, HALL, ops[1:], STONE, far)
        courses(m, g, 0, w, SILL1, BELT - .45, ops, LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
        for o, cross, cut in zip(ops, ((.72,), (.75,), (.23, .753)), (((1, 2), (2, 2)), ((1, 2), (2, 2)), ((2, 2), (2, 5), (2, 2)))):
            sash(m, g, o, rng, far, cross=cross, cut=cut)
            sill(m, g, o)
        for o, q in zip(ops[1:], (.2, .3)):
            frame(m, g, o, q, .1)
        hood(m, g, t, 2.5, 47.1)
        if not far:
            box(m, "stone", g, 0, w, 47.5, 47.75, 0, .25, TRIM, "ftdlr")
            box(m, "stone", g, 0, w, 54.95, 55.2, 0, .14, TRIM, "ftdlr")
            pilaster(m, g, .75 if t > 4 else w - .72, 43.72, HALL - .55, .88)
        ledges(m, g, 0, w, far, main=False)
        cornice(m, g, 0, w, HALL - .55, .55, .55, TRIM, far)
    # yard side: three narrow axes between ashlar corners; south of it a strip of ashlar beside the new stair house
    g, w = edge(WEST[3], WEST[4])
    rect(m, "stone", g, 9.9, w, FOOT, 59.4, 0, STONE)
    court(m, g, 9.9, 56.8, [2.5, 4.75, 7.0], rng, far, low=((38.9, 41.2),), returns=((0, 1.35), (8.2, 9.9)), fields=(lin("#D5CDB8"), lin("#D9D2BF")))
    g, w = edge(WEST[4], WEST[5])
    rect(m, "stone", g, 0, w, FOOT, 59.4, 0, STONE)
    g, w = edge(WEST[2], WEST[3])
    k = np.hypot(-6215.4 + 6220.3, .2)
    rect(m, "render", g, 0, w - 4.2, FOOT, 56.8, 0, PLASTER)
    rect(m, "stone", g, w - 4.2, w, FOOT, BELT, 0, LOW)
    rect(m, "stone", g, w - 4.2, w, BELT, 56.8, 0, STONE)
    cornice(m, g, w - 4.2, w, MAIN - .55, .55, .5, TRIM, far)
    cornice(m, g, w - 4.2, w, 56.45, .35, .4, TRIM, far)
    cornice(m, g, w - 4.2, w, BELT - .4, .4, .22, TRIM, far)
    if not far:
        pilaster(m, g, w - .75, 43.5, MAIN - 1.0, .9)
        pilaster(m, g, w - .75, MAIN, 56.45, .9)
    q = (-6207.0 + 6220.3)
    fill(m, "render", g, [np.array([(0, 56.8), (w, 56.8), (q, 60.7), (k, 62.3)])], 0, PLASTER)  # up to the slope of the roof
    g, w = edge(WEST[5], WEST[0])
    rect(m, "stone", g, 0, w, FOOT, 60.8, 0, STONE)
    cornice(m, g, 0, w, HALL - .55, .55, .55, TRIM, far)
    # southern gable behind the stair house, curved like the others (aerial photo of 2010)
    g, w = edge(SOUTH[0], SOUTH[1])
    rect(m, "render", g, 0, w, FOOT, HALL, 0, PLASTER)
    curved_gable(m, g, GABLE_HALL, w / 2, w, HALL, 8.7, thick=.9)
    g, w = edge(SOUTH[1], SOUTH[2])
    rect(m, "render", g, 0, w, FOOT, HALL, 0, PLASTER)
    # roof: long ridge from north to south, lower to the yard; a cross roof behind the western gable
    n, s = (-6214.2, 62.3, -7794.0), (-6215.4, 62.3, -7767.4)
    faces(m, "slate", [[V(WEST[1], HALL - .1), V(WEST[2], HALL - .1), s, n]], SLATE)
    faces(m, "slate", [[n, s, (-6207.0, 60.7, -7766.9), (-6206.3, 60.7, -7789.9), (-6206.5, 60.8, -7793.8)], [(-6207.0, 60.7, -7766.9), (-6199.8, 56.8, -7766.5), (-6198.8, 56.8, -7789.6), (-6206.3, 60.7, -7789.9)]], SLATE)
    a, d = WEST_MID[1], WEST_MID[2]
    r0, r1 = (-6221.6, 62.3, -7780.6), (-6214.8, 62.3, -7780.2)
    faces(m, "slate", [[V(a, HALL - .1), r0, r1, V((-6219.4, -7787.1), HALL - .1)], [V(d, HALL - .1), r0, r1, V((-6220.0, -7773.8), HALL - .1)]], SLATE)
    cx.solid(Polygon(WEST), FOOT, 59.5)
    cx.solid(Polygon(WEST_MID), FOOT, HALL)


# ================================================================== the tower
def shaft(d=0.0, k=8, bow=1.0):
    """Plan of the tower, north and south side bowed; order for walls that look outwards. d: wider by so much."""
    a = np.array([-1, -.76, -.54, -.18, .18, .54, .76, 1]) if k == 8 else np.linspace(-1, 1, k)
    c = (TX0 + TX1) / 2
    hw = (TX1 - TX0) / 2 - 1.15
    north = [(c - hw * s, TZ0 - bow * (1 - s * s)) for s in a]
    south = [(c + hw * s, TZ1 + bow * (1 - s * s)) for s in a]
    r = [(TX1, TZ0), *north, (TX0, TZ0), (TX0, TZ1), *south, (TX1, TZ1)]
    p = Polygon(r)
    return [tuple(q) for q in rings_of(p.buffer(d, join_style=2) if d else p)[0]]


def w_ring(o, k):
    c = o.mean(0)
    return c + (o - c) * k


def around(m, ring, y0, y1, col, mat="stone"):
    for a, b in zip(ring, [*ring[1:], ring[0]]):
        g, w = edge(a, b)
        rect(m, mat, g, 0, w, y0, y1, 0, col)


def ledge(m, ring, y, high, deep, col=TRIM, mat="stone", lift=None):
    """Moulding round a plan; lift: how much higher it runs at each corner."""
    prof = [(0, 0), (deep * .4, high * .2), (deep * .55, high * .5), (deep, high * .7), (deep, high), (0, high + .08)]
    if lift is None:
        return sweep(m, mat, ring, prof, col, y)
    P = []
    for d, h in prof if not m.far else (prof[0], prof[3], prof[5]):
        q = offset_ring(ring, d)
        P.append(np.column_stack([q[:, 0], y + h + np.array(lift), q[:, 1]]))
    i = np.arange(len(ring))
    j = (i + 1) % len(ring)
    for a, b in zip(P, P[1:]):
        m.add(mat, np.stack([a[i], a[j], b[j], a[i], b[j], b[i]], 1).reshape(-1, 3, 3), col, crease=30)


def eagle(m, p, a, far):
    """Stone eagle on a corner under the deck, looking outwards at angle a."""
    d = np.array([np.cos(a), 0, np.sin(a)])
    s = np.array([-d[2], 0, d[0]])
    P = lambda out, y, side=0.0: np.array(p) + d * out + np.array([0, y, 0]) + s * side  # noqa: E731
    if far:
        return
    c = Clay(.05)
    c.limb(P(.3, 0), P(.45, .8), .26, .28).limb(P(.45, .8), P(1.05, 1.2), .2, .13).ball(P(1.15, 1.24), .17).limb(P(1.2, 1.22), P(1.5, 1.1), .09, .05)
    for q in (-1, 1):
        c.limb(P(.3, .95, q * .3), P(.2, 1.35, q * .62), .13, .12).limb(P(.2, 1.35, q * .62), P(.1, .1, q * .6), .14, .08)
        c.limb(P(.5, .1, q * .15), P(.7, -.1, q * .18), .12, .1).limb(P(1.1, 1.33, q * .08), P(1.02, 1.5, q * .13), .05, .03)
    T, N, soft = c.mesh(.13)
    m.add("stone", T, np.asarray(soft)[..., None] * np.array(shade(STONE, .7)), N=N)


def tower(cx, rng):
    m, far = cx.m, cx.m.far
    c = np.array([(TX0 + TX1) / 2, (TZ0 + TZ1) / 2])
    C1, C2 = 61.3, 66.5  # ledge over the shaft, deck
    ring = shaft(k=5 if far else 8)
    N = len(ring)
    for i, (a, b) in enumerate(zip(ring, [*ring[1:], ring[0]])):
        g, w = edge(a, b)
        north = g.n[2] < -.8 and w < 5 and not far
        tall = [Op(w / 2, min(w * .84, 1.0), y0, y1, q, 6) for y0, y1, q in ((46.9, 49.5, 0), (51.2, 54.1, 0), (56.1, 58.8 + (.25 if abs((a[0] + b[0]) / 2 - c[0]) < .3 else 0), .14))] if north and abs((a[0] + b[0]) / 2 - c[0]) < 1.5 else []
        rect(m, "stone", g, 0, w, FOOT, BELT, 0, LOW)
        front(m, "stone", g, 0, w, BELT, C1, tall, STONE, far)
        for o in tall:
            sash(m, g, o, rng, far, .22, lights=1, cross=(.66,), cut=((3, 3), (3, 2)))
            box(m, "stone", g, 0, w, o.y0 - .2, o.y0, 0, .16, TRIM, "ftd")
            box(m, "stone", g, 0, w, o.y1 + .06, o.y1 + .2, 0, .1, TRIM, "ftd")
        for y0, y1 in ((49.85, 50.85), (54.45, 55.75)) if tall else ():
            panel(m, g, w / 2, w - .1, y0, y1)
        if not far and abs(g.n[2] + 1) < .01 and abs((a[0] + b[0]) / 2 - c[0]) > 2.7 and w < 5:  # flat parts beside the bow: rough courses, on top a pilaster with a garland
            courses(m, g, .02, w - .02, 46.6, 56.6, [], STONE, rng, far, 1.6, .5, .05, .05, spread=.07)
            box(m, "stone", g, .2, w - .2, 56.7, C1 - 1.4, 0, .12, TRIM, "flrtd")
            carve(m, Clay(.03).ball(g(w / 2, 59.4, .14), (.22, .2, .1)).limb(g(w / 2, 59.2, .15), g(w / 2, 57.6, .14), .13, .05), .07, shade(TRIM, .9))
        if w > 5:
            courses(m, g, 0, w, SILL1, BELT - .45, [], LOW, rng, far, 1.5, .5, .05, .05, spread=.05)
            courses(m, g, 0, w, 44, C1 - 1.4, [], STONE, rng, far, 1.5, .62, .02, .02, spread=.05)
    if not far:
        for x, z in ((TX1, TZ0), (TX0, TZ0)):  # bundled pilasters on the corners
            for g, w, t in (((*edge((x, z + 4), (x, z)), 1) if x == TX1 else (*edge((x, z), (x, z + 4)), -1)),):
                for q in (.3, .85):
                    s = (w - q) if t > 0 else q
                    box(m, "stone", g, s - .2, s + .2, BELT, C1 - .9, 0, .1, shade(STONE, 1.05), "flr")
        ledge(m, ring, C1 - 1.35, .22, .12)
        ledge(m, ring, BELT - .45, .45, .3)
        around(m, shaft(.12), FOOT, SILL1, shade(LOW, .85))
        flat(m, "stone", Polygon(shaft(.12)), SILL1, shade(LOW, .85))
    lift = [.75 * max(0, 1 - ((x - c[0]) / 2.6) ** 2) ** 1.5 if z < TZ0 - .05 else 0 for x, z in ring]  # the ledge swings up over the bow
    ledge(m, ring, C1 - .75, .75, .65, lift=lift)
    if not far:
        for i, (a, b) in enumerate(zip(ring, [*ring[1:], ring[0]])):
            if lift[i] + lift[(i + 1) % N] > 0:
                g, w = edge(a, b)
                fill(m, "stone", g, [np.array([(0, C1 - .8), (w, C1 - .8), (w, C1 + .05 + lift[(i + 1) % N]), (0, C1 + .05 + lift[i])])], .01, STONE)
        g = Frame((c[0], 0, TZ0 - 1.0), (-1, 0, 0))  # carved shield under it
        k = Clay(.05).ball(g(0, 60.75, .08), (.3, .42, .14))
        for q in (-1, 1):
            k.limb(g(q * .3, 61.1, .06), g(q * .5, 60.7, .04), .1, .08).limb(g(q * .5, 60.7, .04), g(q * .25, 60.2, .05), .08, .05).limb(g(q * .4, 60.9, .05), g(q * .85, 60.55, -.02), .08, .04)
        carve(m, k, .07, TRIM)
    flat(m, "stone", Polygon(ring).buffer(.05, join_style=2), C1 + .05, TRIM)
    # upper room: three windows and two niches to the east and west, two windows in the bow
    up = shaft(-.45, 5 if far else 8, .8)
    for a, b in zip(up, [*up[1:], up[0]]):
        g, w = edge(a, b)
        ops, niches, eyes = [], [], []
        if w > 5:
            ops = [Op(w / 2 + x, .95, 63.0, 65.2) for x in (-1.4, 0, 1.4)]
            niches = [Op(w / 2 + x, .42, 62.5, 64.0) for x in (-2.75, 2.75)] if not far else []
            eyes = [oval(w / 2 + x, 64.65, .24, .33, 12) for x in (-2.75, 2.75)] if not far else []
        elif not far and g.n[2] < -.8 and abs((a[0] + b[0]) / 2 - c[0]) < 1.5:
            ops = [Op(w / 2, min(w * .84, .95), 62.9, 65.3)]
        if not far and g.n[2] > .3 and a[0] > c[0] + 2.2:  # slim window and round eye beside the corner to the yard
            niches, eyes = [Op(w / 2, min(w * .6, .4), 62.6, 64.2)], [oval(w / 2, 64.85, min(w * .3, .22), .28, 12)]
        if not far and abs(g.n[2] + 1) < .01 and abs((a[0] + b[0]) / 2 - c[0]) > 2.7 and w < 5:  # the same on both sides of the bow
            niches, eyes = [Op(w / 2, .42, 62.5, 64.0)], [oval(w / 2, 64.65, .24, .33, 12)]
        front(m, "stone", g, 0, w, C1, C2, [*ops, *niches, *eyes], STONE, far)
        for o in ops:
            sash(m, g, o, rng, far, .22, lights=1, cross=(.66,), cut=((2, 2), (2, 2)))
        for o in niches:
            window(m, g, o, rng, far, .2, (1, 3), stone=STONE)
        for o in eyes:
            pane(m, g, o, -.15, lin("#35434C"), .1)
            band(m, "stone", g, o, w_ring(o, 1.35), -.15, .07, TRIM)
        for x in (-.7, .7) if ops and w > 5 and not far else ():
            q = g(w / 2 + x, 0, .02)
            lathe(m, "stone", (q[0], 0, q[2]), [(.26, 62.95), (.26, 63.1), (.19, 63.25), (.17, 64.75), (.25, 64.9), (.25, 65.2)], TRIM, 10)
        if ops and w < 5 and abs((a[0] + b[0]) / 2 - c[0]) < .3:  # two columns in the bow
            for t in (0, w):
                q = g(t, 0, .0)
                lathe(m, "stone", (q[0], 0, q[2]), [(.26, 62.75), (.26, 62.95), (.19, 63.1), (.17, 64.9), (.25, 65.05), (.25, 65.3)], TRIM, 10)
        if ops and w > 5 and not far:
            box(m, "stone", g, w / 2 - 2.05, w / 2 + 2.05, 62.75, 62.95, 0, .14, TRIM, "ftdlr")
            box(m, "stone", g, 0, w, 61.9, 62.1, 0, .1, TRIM, "ftd")
    if not far:  # window of four lobes to the yard
        g = Frame((c[0], 0, TZ1 - .45 + .8), (1, 0, 0))
        four = unary_union([Point(x, y).buffer(q, 4) for x, y, q in ((-.62, 64.6, .42), (.62, 64.6, .42), (0, 64.85, .55), (0, 64.35, .55))])
        ring_ = lambda q: np.array(orient(q).exterior.coords)[:-1]  # noqa: E731
        pane(m, g, ring_(four), .02, lin("#35434C"), .1)
        fill(m, "stone", g, [ring_(four.buffer(.17, 3)), ring_(four)[::-1]], .1, TRIM)
        for q in ((-.03, .03, 64.0, 65.2), (-.95, .95, 64.57, 64.63)):
            box(m, "trim", g, *q, 0, .05, lin("#B9BBB8"), "flrtd")
    ledge(m, up, C2 - .7, .7, .6)
    flat(m, "stone", Polygon(up).buffer(.45, join_style=2), C2, FELT)
    x0, x1, z0, z1 = TX0 + .45, TX1 - .45, TZ0 + .45, TZ1 - .45
    for x, z, a in ((x1, z0, -45), (x0, z0, -135), (x0, z1, 135), (x1, z1, 45)):
        eagle(m, (x, C2 - 1.7, z), np.radians(a), far)
    cx.solid(Polygon(shaft()), FOOT, C2)
    if not REBUILT:
        return
    rail = [tuple(p) for p in rings_of(Polygon(shaft(.0, 8, .9)))[0]]
    around(m, rail, C2, C2 + .4, shade(LEAD, .9), "trim")
    flat(m, "trim", Polygon(rail), C2 + .4, shade(LEAD, .75))
    railing(m, [*rail, rail[0]], C2 + .4, 1.0, lin("#C3C8CB"), .3, 1.6)
    # lantern: square with cut corners, all of zinc, a round field with twelve ribs in place of the clock to the north and to the yard
    H, K = 2.95, 1.75  # half width, half length of a main side
    plan = lambda h, k: [(c[0] + x, c[1] + z) for x, z in ((k, -h), (-k, -h), (-h, -k), (-h, k), (-k, h), (k, h), (h, k), (h, -k))]  # noqa: E731
    drum = plan(H, K)
    eave = 73.0
    around(m, drum, C2, eave, LEAD, "trim")
    for i, (a, b) in enumerate(zip(drum, [*drum[1:], drum[0]])):
        g, w = edge(a, b)
        if far:
            continue
        for y in (70.7, 71.1):
            box(m, "trim", g, -.05, w + .05, y, y + .16, 0, .14, shade(LEAD, .92), "ftd")
        for y in (0, 1) if i in (2, 6) else ():  # a light louvre on top, a dark grille below, to the east and west
            y0, y1, col = ((67.9, 69.9, lin("#4A5054")), (71.5, 72.5, lin("#DDE1E3")))[y]
            rect(m, "trim", g, w / 2 - .56, w / 2 + .56, y0 - .06, y1 + .06, .03, shade(col, .8))
            for v in np.arange(y0, y1 - .05, (.125, .2)[y]):
                box(m, "trim", g, w / 2 - .5, w / 2 + .5, v, v + (.06, .13)[y], .03, .1, col, "ftd")
        k = 6 if i % 2 == 0 else 3
        for j in range(k + 1):  # standing seams
            t = w * j / k
            for y0, y1 in ((67.0, 70.7), (71.26, 72.7)):
                if i in (0, 4) and abs(t - w / 2) < 1.5:
                    y1 = min(y1, 70.2)
                if y1 > y0 and not (i in (2, 6) and abs(t - w / 2) < .55 and y0 > 71):
                    box(m, "trim", g, t - .02, t + .02, y0, y1, 0, .05, shade(LEAD, .8), "flr")
    if not far:
        ledge(m, drum, eave - .3, .3, .28, shade(LEAD, .9), "trim")
    prof = [(1.09, 73.0), (1.0, 74.15), (1.02, 74.15), (.87, 75.3), (.89, 75.3), (.7, 76.4), (.72, 76.4), (.47, 77.4), (.49, 77.4), (.4, 78.0), (.02, 78.1)]  # tiers of sheet metal
    if far:
        prof = [prof[i] for i in (0, 3, 6, 9, 10)]
    R = [[(p[0], y, p[1]) for p in plan(H * r, K * r)] for r, y in prof]
    for A, B in zip(R, R[1:]):
        for i in range(8):
            j = (i + 1) % 8
            m.add("trim", [[A[i], A[j], B[j]], [A[i], B[j], B[i]]], shade(LEAD, 1.0 if i % 2 == 0 else .93))
    Y = 71.85
    for i in (0, 4):  # the round field breaks through the eaves under a hood
        g, w = edge(drum[i], drum[i + 1])
        fill(m, "trim", g, [oval(w / 2, Y, 1.5, 1.5, 12 if far else 28)], .16, shade(LEAD, .85))
        if far:
            continue
        fill(m, "trim", g, [oval(w / 2, Y, 1.15, 1.15, 28)], .18, shade(LEAD, .95))
        k = np.radians(np.linspace(-20, 200, 13))
        q = np.column_stack([w / 2 + 1.55 * np.cos(k), Y + 1.55 * np.sin(k)])
        a, b = q[:-1], q[1:]
        P = [g(a[:, 0], a[:, 1], .55), g(b[:, 0], b[:, 1], .55), g(b[:, 0], b[:, 1], -1.2), g(a[:, 0], a[:, 1], -1.2)]
        m.add("trim", np.stack([P[0], P[2], P[1], P[0], P[3], P[2]], 1).reshape(-1, 3, 3)[:, ::-1], shade(LEAD, .8), crease=40)
        band(m, "trim", g, oval(w / 2, Y, 1.2, 1.2, 28), oval(w / 2, Y, 1.55, 1.55, 28), .16, .3, shade(LEAD, .75))
        spokes(m, g, w / 2, Y, 1.17, 12, .18)
    if far:
        return
    for i in (1, 3, 5, 7):  # small round ornaments on the cut corners
        g, w = edge(drum[i], drum[i + 1 if i < 7 else 0])
        band(m, "trim", g, oval(w / 2, 72.0, .36, .36, 16), oval(w / 2, 72.0, .43, .43, 16), 0, .07, shade(LEAD, .6))
        spokes(m, g, w / 2, 72.0, .36, 8, 0)


def spokes(m, g, t, y, r, k, n):
    """Ribs like those of a wheel, with a small hub."""
    for h in range(k):
        s, q = np.sin(h * 2 * np.pi / k), np.cos(h * 2 * np.pi / k)
        o = np.array([q, -s]) * .035
        A, B = np.array([t, y]), np.array([t + r * s, y + r * q])
        fill(m, "trim", g, [np.array([A + o, A - o, B - o, B + o])[::-1]], n + .045, shade(ZINC, .55))
    fill(m, "trim", g, [oval(t, y, r * .14, r * .14, 10)], n + .08, shade(ZINC, .7))


def portal(cx, rng):
    """Western main door at the foot of the tower: door, round-headed window of three lights, swung cornice, owl and bees."""
    m, far = cx.m, cx.m.far
    f, L = edge((TX1, -7794.3), (TX0, -7794.3))
    c = L / 2
    # the front ends in a swung line, high in the middle
    x = np.linspace(0, L, 5 if far else 17)
    s = np.clip(1 - np.abs(x - c) / 2.9, 0, 1)
    top = 46.0 + 1.7 * (s * s * (3 - 2 * s))
    door = Op(c, 2.0, STREET + .3, 40.3)
    arch = Op(c, 3.0, 42.3, 45.3, 1.45, 12)
    for a, b in (((TX1, TZ0), (TX1, -7794.3)), ((TX0, -7794.3), (TX0, TZ0))):  # cheeks back to the shaft
        g, w = edge(a, b)
        rect(m, "stone", g, 0, w, FOOT, 44.20, 0, STONE)
    swung(m, f, x, top, FOOT, [door.ring(), arch.ring()], 1.75, .35, cap=shade(ZINC, .7))
    if far:
        pane(m, f, door.ring(), .03, DOOR, .02)
        pane(m, f, arch.ring(), .03, lin("#35434C"), .6)
        return
    courses(m, f, 0, L, SILL1, 45.2, [Op(c, 3.9, 30, 60)], STONE, rng, far, 1.5, .56, .05, .05, spread=.07)
    for t in (1.05, L - 1.05):  # pilasters with a sleeping head
        box(m, "stone", f, t - .42, t + .42, 38.2, 44.4, 0, .22, TRIM, "flrt")
        box(m, "stone", f, t - .55, t + .55, FOOT, 38.2, 0, .3, LOW, "flrt")
        box(m, "stone", f, t - .6, t + .6, 44.4, 44.8, 0, .42, TRIM, "flrtd")
        T, N, soft = Clay(.03).ball(f(t, 43.92, .3), (.23, .34, .2)).limb(f(t, 44.02, .48), f(t, 43.84, .54), .03, .05).limb(f(t - .07, 43.72, .47), f(t + .07, 43.72, .47), .03).limb(
            f(t - .15, 44.06, .43), f(t - .05, 44.06, .47), .03).limb(f(t + .15, 44.06, .43), f(t + .05, 44.06, .47), .03).limb(f(t - .2, 44.22, .3), f(t + .2, 44.22, .3), .13).limb(
            f(t - .32, 44.20, .2), f(t - .36, 43.55, .2), .1, .04).limb(f(t + .32, 44.20, .2), f(t + .36, 43.55, .2), .1, .04).mesh(.05)
        m.add("stone", T, np.asarray(soft)[..., None] * np.array(TRIM), N=N)
    # door
    pane(m, f.at(0, 0, 0), [(door.t - 1, 39.1), (door.t + 1, 39.1), (door.t + 1, 40.3), (door.t - 1, 40.3)], -.5, lin("#3F4A42"), .6)
    rect(m, "trim", f, c - 1, c + 1, door.y0, 39.1, -.5, DOOR)
    for q in (-.5, .5):
        for y, h in ((37.1, .6), (37.8, .55), (38.45, .55)):
            box(m, "trim", f, c + q - .36, c + q + .36, y, y + h, -.5, -.45, shade(DOOR, 1.5), "ftlr")
    box(m, "trim", f, c - .04, c + .04, door.y0, 39.1, -.5, -.42, shade(DOOR, .6), "flr")
    for t in np.linspace(c - 1, c + 1, 6):
        box(m, "trim", f, t - .025, t + .025, 39.1, 40.3, -.5, -.44, DOOR, "flr")
    for y in (39.1, 39.7):
        box(m, "trim", f, c - 1, c + 1, y - .05, y + .05, -.5, -.42, DOOR, "ftd")
    reveal(m, "stone", f, door.ring(), .5, TRIM)
    band(m, "stone", f, door.ring(), door.grow(.4, 0).ring(), 0, .15, TRIM, skip_first=True)
    window(m, f, arch, rng, far, .6, (6, 4), stone=TRIM, on=1)
    band(m, "stone", f, arch.ring(), arch.grow(.45, 0).ring(), 0, .16, TRIM, skip_first=True)
    for t in (-.55, .55):
        box(m, "stone", f, c + t - .17, c + t + .17, 42.3, arch.top(c + t), -.6, -.2, TRIM, "flr")
    # shield with three bees between two scrolls; the owl with its glasses on top (after photos from close by)
    g = f.at(c, 41.45, .1)
    for q in (-1, 1):  # hollow flanks down to the door frame
        u = np.linspace(0, 1, 9)
        curve = np.column_stack([q * (.75 + 1.05 * u), .62 - 1.2 * np.sqrt(np.clip(1 - (1 - u) ** 2, 0, 1))])
        R = np.vstack([[(q * .6, -.62), (q * .6, .62)], curve, [(q * 1.8, -.62)]])
        area = np.sum(R[:, 0] * np.roll(R[:, 1], -1) - np.roll(R[:, 0], -1) * R[:, 1])
        fill(m, "stone", g, [R if area > 0 else R[::-1]], .12, shade(TRIM, .95))
        a, b = (curve[:-1], curve[1:]) if q < 0 else (curve[1:], curve[:-1])
        P = [g(b[:, 0], b[:, 1], .2), g(a[:, 0], a[:, 1], .2), g(a[:, 0], a[:, 1], -.1), g(b[:, 0], b[:, 1], -.1)]
        m.add("stone", np.stack([P[0], P[2], P[1], P[0], P[3], P[2]], 1).reshape(-1, 3, 3)[:, ::-1], TRIM)
        x_, _, z_ = g(q * .74, 0, .28)
        lathe(m, "stone", (x_, 41.45, z_), [(.0, .42), (.11, .42), (.11, .56), (.13, .58), (.1, .6), (.1, .85), (.13, .87), (.11, .9), (.11, 1.0), (.0, 1.03)], shade(TRIM, 1.05), 10)
        carve(m, Clay(.02).limb(g(q * .74, .42, .2), g(q * .68, .2, .16), .04).limb(g(q * .68, .2, .16), g(q * .78, .02, .16), .05).limb(g(q * .78, .02, .16), g(q * .7, -.18, .14), .045, .03), .04, TRIM)
        tube(m, "stone", [g(q * .28, -.62, .34), g(q * .5, -.55, .36), g(q * .72, -.5, .34)], [.15, .15, .15], shade(TRIM, 1.02), 10)
    fill(m, "stone", g, [np.array([(-.66, -.5), (.66, -.5), (.66, .55), (.5, .85), (-.5, .85), (-.66, .55)])], .22, TRIM)
    body = oval(0, .02, .46, .66, 24)
    fill(m, "stone", g, [body], .3, shade(STONE, 1.3))
    band(m, "stone", g, body, oval(0, .02, .55, .76, 24), .2, .36, TRIM)
    k = Clay(.012)
    for u, v in ((-.2, .25), (.2, .25), (0, -.17)):
        bee(k, g, u, v, .33, 1.05)
    carve(m, k, .02, shade(TRIM, .75))
    k = Clay(.035).limb(g(0, .95, .3), g(0, 1.2, .32), .19, .17).ball(g(0, 1.42, .36), (.21, .19, .19))
    k.limb(g(-.45, .86, .3), g(.45, .86, .3), .09)  # the roll it sits on
    for q in (-1, 1):
        k.limb(g(q * .13, 1.52, .36), g(q * .23, 1.62, .38), .06, .025)
        k.limb(g(q * .17, 1.25, .24), g(q * .45, 1.45, .2), .09, .1).limb(g(q * .45, 1.45, .2), g(q * .68, 1.15, .2), .1, .06)
        k.limb(g(q * .4, 1.35, .18), g(q * .42, 1.0, .18), .08, .05).limb(g(q * .55, 1.3, .18), g(q * .56, 1.02, .18), .07, .04)
        k.limb(g(q * .08, .95, .44), g(q * .08, .92, .48), .045)
    k.limb(g(0, 1.42, .54), g(0, 1.32, .58), .035, .02)
    carve(m, k, .04, shade(TRIM, .92))
    for q in (-.095, .095):
        band(m, "stone", g, oval(q, 1.4, .06, .055, 12), oval(q, 1.4, .09, .08, 12), .5, .585, shade(TRIM, .55))
    for i in range(2):
        box(m, "stone", f, c - 1.5, c + 1.5, FOOT, STREET + .3 - .15 * i, 0, .35 + .35 * i, LOW, "ftlr")


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.base = STREET
    rng = np.random.default_rng(1906)
    for go, eave in ((koe_block, MAIN), (east_wing, UPPER), (middle_wing, MAIN), (west_wing, HALL), (tower, 61.3), (portal, 46.0)):
        m.group, m.eave = go.__name__, eave
        go(cx, rng)
    f, L = edge((TX1, -7794.3), (TX0, -7794.3))
    cx.solid(Polygon([tuple(f(t, 0, n)[[0, 2]]) for t, n in ((0, 0), (L, 0), (L, -2), (0, -2))]), FOOT, 46.0)
    cx.replaced += ["DENW20AL00009T96", "DENW20AL00009T97", "DENW20AL00009T98", "DENW20AL00009T99"]
    return cx


NOTES = {"farDistance": 350, "state": "tower top rebuilt" if REBUILT else "before the rebuilding: tower without lantern",
         "guessed": ["shown as it looks today, with the rebuilt tower top; it was missing on 4 May 2003 and there on 28 April 2007 (aerial photos), the architects date the project 2005, no exact day known", "ground floor of the west wing to the yard, hidden by trees in the photos",
                     "windows in the south gable of the west wing: none seen, left out", "carvings and heads simplified", "heights from photos, about 0.3 m"]}
CREDITS = """Görres-Gymnasium, Düsseldorf. Own model, built in code (tools/bake/landmarks/goerres.py).
Plan and roof heights: building model LoD2, aerial photos DOP and historical DOP (1999, 2003, 2007, 2010) of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Looked at while modelling, no photo is part of the model (Wikimedia Commons, if not said otherwise):
  Görres-Gymnasium in Düsseldorf Fassade Bastionstr.jpg, Eberhard Dilba, 2009, CC BY-SA 3.0
  Görres-Gymnasium in Düsseldorf Westeingang Bastionstr.jpg, Eberhard Dilba, 2009, CC BY-SA 3.0 de
  Bastionstraße ang. Königsallee - panoramio.jpg, b.lastorina, 2009, CC BY-SA 3.0
  photos by the contributor, 2016 (tower, bay window, portal), 2020 (street corner, yard) and 31 December 2026 (all streets, yard), photos of the yard taken in June 2005; not published
  Düsseldorf - Gorres-Gymnasium.jpg, (2).jpg, (3).jpg, Fred Romero, 2012, CC BY 2.0
  Hohenzollern Gymnasium, Foto Julius Söhn, 1906.jpg, Julius Söhn, public domain
  Hohenzollern-Gymnasium, Ansicht Bastions- Breitestraße, Foto von 1907.jpg, unknown, CC0
"""
