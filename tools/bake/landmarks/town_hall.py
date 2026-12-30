# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""The old town hall at the Marktplatz, second and finer model: takes the place of the hall in rathaus.py when the game loads it
(region content landmarks/finish.json, switch `townHall`).   uv run tools/bake/landmarks/town_hall.py [--out DIR]

Plan, eaves and ridge are the surveyed ones of rathaus.py. Places of windows, bands, gables and tower were measured in free
photographs, scaled by the surveyed length of the front (docs/dev/town-hall.md). No photo is part of the model.
State of today: the creeper of older photographs is gone. The coats of arms are left out."""
import argparse
from pathlib import Path

import numpy as np
from build import MATS
from city import WARM, ball, lit, lit_parts, revolve, smooth_profile
from geom import Frame, Mesh, Op, band, box, fill, glazing, lin, railing, rect, shade, tube, write_glb
from rathaus import ANCHOR, BASE, E2, EAVE, N1, N2, R1, R2, RIDGE, A, B, T

ROOT = Path(__file__).resolve().parents[3]
RED, OCHRE, BURNT = lin("#724F3E"), lin("#846A52"), lin("#4B3A31")  # bricks
STONE, WORN, SLATE, SLATE2 = lin("#8F8676"), lin("#5F5A50"), lin("#595A58"), lin("#43464A")
BLUE, WHITE, COPPER, GOLD, IRON = lin("#22323F"), lin("#D5D6D0"), lin("#6FA08C"), lin("#C9A23C"), lin("#25292C")
DOOR, LEAF, WOOD = lin("#214A64"), lin("#3F5A2A"), lin("#5C5348")
PALE, MID, DEEP = lin("#A5A297"), lin("#6E716E"), lin("#33322F")  # panes: a blind behind the glass, a bright room, a dark one

EDGE = .5  # light along gable edges and courses at night: faint, the windows stay brighter
JOINT = 18.4  # along the front, metres from its west corner: the plain west part ends, the old hall begins
WEST = (1.3, 3.3, 5.5, 8.2, 11.0, 13.65, 16.35)
LEFT, PORTAL, RIGHT = (20.0, 22.6, 27.7), 25.25, (34.2, 36.25, 38.8, 41.35)
ROWS_WEST, ROWS = ((36.0, 38.85), (40.4, 42.8), (44.75, 46.45)), ((36.15, 38.7), (40.45, 42.9), (44.5, 46.35))
W_WEST, W_HALL = 1.3, 1.2
GABLES, RT = (23.8, 37.95), 2.35  # half width of the tower
PROUD = .06  # the old hall stands this much before the west part


# ------------------------------------------------------------------ walls
def noise(seed, size):
    """Smooth random field over the wall, -1 to 1."""
    g = np.random.default_rng(seed).uniform(-1, 1, (97, 97))

    def at(t, y):
        a, b = np.asarray(t, float) / size, np.asarray(y, float) / size
        i, j = np.floor(a).astype(int), np.floor(b).astype(int)
        u, v = a - i, b - j
        G = lambda p, q: g[p % 97, q % 97]  # noqa: E731
        return (G(i, j) * (1 - u) + G(i + 1, j) * u) * (1 - v) + (G(i, j + 1) * (1 - u) + G(i + 1, j + 1) * u) * v
    return at


N_BIG, N_MID, N_ROW, N_SLATE = noise(1, 3.1), noise(2, .8), noise(3, .55), noise(4, 1.3)


def tone(t, y, warm=0.0):
    """Colour of the brickwork at a place: hand-made bricks, repaired many times, from ochre over red to burnt."""
    k = np.clip(.45 + warm + .25 * N_BIG(t, y) + .35 * N_MID(t, y), 0, 1)[..., None]
    d = np.clip(.2 + .28 * N_ROW(t, y) + .16 * N_BIG(np.asarray(t) + 50, y), 0, .6)[..., None]
    return ((np.array(RED) * (1 - k) + np.array(OCHRE) * k) * (1 - d) + np.array(BURNT) * d)


def bricks(m, fr, t0, t1, y0, y1, holes, n, warm=0.0, s0=0.0, step=.5):
    """Wall in small fields, so that the tone can change from place to place; holes = (t0, t1, y0, y1)."""
    if m.far:
        holes, step = [], 2.6

    def cuts(a, b, more):
        k = sorted({round(v, 4) for v in [a, b, *more] if a <= v <= b})
        return np.concatenate([np.linspace(p, q, max(1, int(np.ceil((q - p) / step))) + 1)[:-1] for p, q in zip(k, k[1:])] + [[b]])
    ts, ys = cuts(t0, t1, [v for h in holes for v in h[:2]]), cuts(y0, y1, [v for h in holes for v in h[2:]])
    a, c = (v.ravel() for v in np.meshgrid(ts[:-1], ys[:-1]))
    b, d = (v.ravel() for v in np.meshgrid(ts[1:], ys[1:]))
    keep = np.ones(len(a), bool)
    for h in holes:
        keep &= ~((a + b > 2 * h[0]) & (a + b < 2 * h[1]) & (c + d > 2 * h[2]) & (c + d < 2 * h[3]))
    a, b, c, d = a[keep], b[keep], c[keep], d[keep]
    X, Y = np.stack([a, b, b, a, b, a], 1), np.stack([c, c, d, c, d, d], 1)
    m.add("brick", fr(X, Y, n).reshape(-1, 3, 3), tone(X + s0, Y, warm).reshape(-1, 3, 3))


def edge_course(m, fr, t0, t1, y, h, n, rng, arch=.0, warm=0.0):
    """Row of bricks standing on edge over a window, laid flat or as a shallow arch."""
    if m.far:
        return
    k = int(round((t1 - t0) / .085))
    x = np.linspace(t0, t1, k + 1)
    lift = lambda v: arch * (1 - ((v - t0) / (t1 - t0) * 2 - 1) ** 2)  # noqa: E731
    splay = lambda v: (v - (t0 + t1) / 2) * .13  # noqa: E731
    for a, b in zip(x, x[1:]):
        c = tone(np.array(rng.uniform(0, 60)), np.array(y), warm) * rng.uniform(.62, 1.05)
        p = [(a + .006, y + lift(a) - arch), (b - .006, y + lift(b) - arch), (b - .006 + splay(b), y + h + lift(b)), (a + .006 + splay(a), y + h + lift(a))]
        fill(m, "trim", fr, [np.array(p)], n + .012, tuple(c))


# ------------------------------------------------------------------ windows
def pane(m, fr, t0, t1, y0, y1, n, col, light):
    k = max(col)
    m.add("glass", fr([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n), col, uv=lit(6, WARM, -min(7.9, light / k)))


def window(m, fr, t, y0, y1, w, rng, n=0.0, rows=8, cols=5, stone=False, blind=None, deep=.13, warm=0.0, arch=0.0):
    """Sash window: dark blue frame set back in the wall, thin white bars, behind it a blind or a room."""
    a, b = t - w / 2, t + w / 2
    light = rng.uniform(.16, .34) if rng.random() < .3 else .006
    down = rng.choice([0, .3, .5, 1.0], p=[.3, .2, .25, .25]) if blind is None else blind  # how far the blind is let down
    room = np.array(DEEP) * rng.uniform(.8, 1.6)
    pale = np.array(PALE) * rng.uniform(.8, 1.1)
    if m.far:  # bars are finer than a pixel: their white is part of the pane
        mix = np.array(BLUE) * .1 + np.array(WHITE) * .16 + (pale * down + room * (1 - down)) * .74
        if stone:
            rect(m, "stone", fr, a - .2, b + .2, y0 - .16, y1 + .2, n + .03, STONE)
        rect(m, "trim", fr, a, b, y0, y1, n + .045, BLUE)
        return pane(m, fr, a + .07, b - .07, y0 + .07, y1 - .07, n + .06, tuple(mix), light)
    back = n - deep
    for p0, p1, q0, q1 in ((a, a, y0, y1), (b, b, y1, y0), (a, b, y1, y1)):  # sides and head of the opening
        c = STONE if stone else shade(RED, .8)
        m.add("stone" if stone else "trim", fr([p0, p0, p1, p0, p1, p1], [q0, q0, q1, q0, q1, q1], [n, back, back, n, back, n]), c)
    if stone:
        for r in ((a - .2, a, y0, y1), (b, b + .2, y0, y1), (a - .2, b + .2, y1, y1 + .2)):
            box(m, "stone", fr, *r, n - .02, n + .03, STONE, "flrtd")
    else:
        edge_course(m, fr, a - .06, b + .06, y1, .25, n, rng, arch, warm)
    box(m, "stone", fr, a - (.2 if stone else .05), b + (.2 if stone else .05), y0 - .12, y0, back, n + .06, STONE, "flrtd")
    yb = y1 - (y1 - y0) * down
    if down > 0:
        pane(m, fr, a, b, yb, y1, back, tuple(pale), light)
    if down < 1:
        pane(m, fr, a, b, y0, yb, back, tuple(room), light * .9)
    k, mid = .07, y0 + (y1 - y0) * .5
    for r in ((a, a + k, y0, y1), (b - k, b, y0, y1), (a + k, b - k, y0, y0 + k + .02), (a + k, b - k, y1 - k, y1), (a + k, b - k, mid - .03, mid + .03)):
        box(m, "trim", fr, *r, back, back + .06, BLUE, "flrtd")
    h = .014
    for x in np.linspace(a + k, b - k, cols + 1)[1:-1]:
        box(m, "trim", fr, x - h, x + h, y0 + k, y1 - k, back, back + .025, WHITE, "flr")
    for y in np.linspace(y0 + k, y1 - k, rows + 1)[1:-1]:
        if abs(y - mid) > .05:
            box(m, "trim", fr, a + k, b - k, y - h, y + h, back, back + .025, WHITE, "ftd")


def flowers(m, fr, t, y, w, n, rng):
    """Box of red geraniums hanging below a sill; summer only."""
    m.group = "summer_hall"
    box(m, "trim", fr, t - w / 2 + .06, t + w / 2 - .06, y - .24, y + .02, n + .02, n + .22, shade(LEAF, .5), "flrt")
    k = 110  # few and large: these boxes were a third of the whole building
    a, b = rng.uniform(-1, 1, k), rng.uniform(-.75, 1.1, k) * np.pi / 2  # along the box; from its underside over the front to the top
    r = (1 - .35 * a ** 4) * rng.uniform(.82, 1.12, k)
    ct, cy, cn = t + a * w / 2, y - .22 + .36 * r * np.sin(b), n + .1 + .26 * r * np.maximum(np.cos(b), 0)
    out = np.column_stack([a * .4, np.sin(b), np.cos(b) + .3]) + rng.normal(0, .35, (k, 3))
    out /= np.linalg.norm(out, axis=1)[:, None]
    e = np.cross(out, rng.normal(0, 1, (k, 3)))
    e /= np.linalg.norm(e, axis=1)[:, None]
    g = np.cross(out, e)
    red = rng.random(k) < .58
    s = np.where(red, rng.uniform(.085, .135, k), rng.uniform(.10, .155, k))[:, None]
    c = np.column_stack([ct, cy, cn])
    P = np.stack([c - e * s, c + g * s * .8, c + e * s, c - g * s * .8], 1)
    P = fr(P[..., 0], P[..., 1], P[..., 2])
    col = np.where(red[:, None], np.array(lin("#B3211A")) * rng.uniform(.7, 1.25, (k, 1)), np.array(LEAF) * rng.uniform(.6, 1.2, (k, 1)))
    tri = np.concatenate([P[:, [0, 2, 1]], P[:, [0, 3, 2]]])
    face = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    want = fr(out[:, 0], out[:, 1], out[:, 2]) - fr.o
    turn = np.einsum("ij,ij->i", face, np.concatenate([want, want])) < 0
    tri[turn] = tri[turn][:, ::-1]
    m.add("trim", tri, np.repeat(np.concatenate([col, col]), 3, 0).reshape(-1, 3, 3), N=np.repeat(np.concatenate([want, want]), 3, 0).reshape(-1, 3, 3))
    m.group = "hall"


# ------------------------------------------------------------------ gables
def gable_line(far):
    """Right half of the outline from the eaves to the tip: quarter round, pier, hollow, pier, ogee."""
    k = 3 if far else 9
    q = np.linspace(0, np.pi / 2, k)
    round_ = [(3.0 + .85 * np.cos(v), EAVE + .1 + 1.75 * np.sin(v)) for v in q]
    hollow = [(2.55 - .95 * np.sin(v), 51.2 - 1.75 * np.cos(v)) for v in q]
    ogee = [(1.3, 51.45), (1.24, 51.75), (1.05, 52.05), (.75, 52.3), (.48, 52.5), (.3, 52.75), (.2, 53.05), (.2, 53.35)]
    return [(3.85, EAVE)] + round_ + [(2.98, 49.6), (2.62, 49.6)] + hollow + [(1.6, 51.5), (1.3, 51.5)] + (ogee[1::2] if far else ogee)


def gable(m, f, t, rng, east):
    r = gable_line(m.far)
    ring = np.array(r + [(-a, y) for a, y in r][::-1]) + (t, 0)
    n, far = PROUD + .02, m.far
    w0, w1, hw = 47.55, 49.3, .62
    holes = [] if far else [np.array([(t - hw, w0), (t - hw, w1), (t + hw, w1), (t + hw, w0)])]
    eye = lambda s, k: np.column_stack([t + s * 1.68 + k * np.cos(v := np.linspace(0, 2 * np.pi, 15)[:-1]), 48.4 + k * np.sin(v)])  # noqa: E731
    fill(m, "brick", f, [ring, *holes], n, tuple(tone(np.array(t), np.array(49.0))))
    if not far:  # tone in fields over the plain face
        for _ in range(150):
            a, y = rng.uniform(-3.3, 3.3), rng.uniform(47.6, 52.4)
            lim = np.interp(y, [47.5, 49.2, 49.6, 51.3, 52.2], [3.6, 2.7, 2.0, 1.2, .5])
            k, h = rng.uniform(.12, .3), rng.uniform(.035, .1)
            if abs(a) + k > lim or (abs(a) < hw + k + .1 and y < w1 + .4) or abs(abs(a) - 1.68) < .4 + k and abs(y - 48.4) < .5:
                continue
            rect(m, "brick", f, t + a - k, t + a + k, y - h, y + h, n + .006, tuple(tone(np.array(rng.uniform(0, 80)), np.array(y)) * rng.uniform(.75, 1.15)))
    fill(m, "brick", Frame(f.o, -f.t), [np.column_stack([-ring[:, 0], ring[:, 1]])[::-1]], .3, shade(RED, .9))
    # thickness and stone coping
    line = np.array(r)
    for s in (-1, 1):
        p = np.column_stack([t + s * line[:, 0], line[:, 1]])
        p = p if s < 0 else p[::-1]
        a, b = p[:-1], p[1:]
        for u0, u1, off, c, mat in ((-.32, n, 0, WORN, "stone"), (-.36, n + .06, .07, COPPER if east else STONE, "trim")):
            d = b - a
            o = np.column_stack([-d[:, 1], d[:, 0]]) / np.maximum(np.hypot(*d.T), 1e-6)[:, None] * off
            q0, q1 = a + o, b + o
            m.add(mat, np.stack([f(q0[:, 0], q0[:, 1], u1), f(q1[:, 0], q1[:, 1], u1), f(q1[:, 0], q1[:, 1], u0), f(q0[:, 0], q0[:, 1], u1), f(q1[:, 0], q1[:, 1], u0), f(q0[:, 0], q0[:, 1], u0)], 1).reshape(-1, 3, 3), shade(c, .85))
            if off:  # front edge of the coping
                with lit_parts(m, WARM, EDGE) as q:
                    q.add(mat, np.stack([f(a[:, 0], a[:, 1], u1), f(b[:, 0], b[:, 1], u1), f(q1[:, 0], q1[:, 1], u1), f(a[:, 0], a[:, 1], u1), f(q1[:, 0], q1[:, 1], u1), f(q0[:, 0], q0[:, 1], u1)], 1).reshape(-1, 3, 3), shade(c, .8))
    if not far:
        for s in (-1, 1):
            for x, y in ((2.8, 49.6), (1.45, 51.5)):  # piers with their green cones
                box(m, "brick", f, t + s * x - .17, t + s * x + .17, y - .75, y + .12, -.3, n + .07, shade(RED, 1.05))
                revolve(m, "trim", tuple(f(t + s * x, y + .12, -.12)), [(.25, 0), (.22, .06), (.05, .34), (.012, .75)], 4, COPPER, a0=45 + 8.75, a1=405 + 8.75)
            band(m, "trim", f, eye(s, .24), eye(s, .33), n, n + .03, WORN)
            fill(m, "trim", f, [eye(s, .24)], n + .012, shade(MID, .6))
        window(m, f, t, w0, w1, 2 * hw, rng, n, 6, 5, blind=.5 if east else .3)
        arc = np.linspace(0, np.pi, 15)
        for a, b in zip(arc, arc[1:]):  # blind arch over the window
            p = [(t + q * np.cos(v), 49.75 + q * .62 * np.sin(v)) for q, v in ((1.0, a), (1.22, a), (1.22, b), (1.0, b))]
            fill(m, "trim", f, [np.array(p)], n + .012, tuple(tone(np.array(rng.uniform(0, 60)), np.array(50.0)) * rng.uniform(.75, 1.05)))
        rect(m, "trim", f, t - .13, t + .13, 50.75, 51.55, n + .012, shade(IRON, .5))
        tube(m, "trim", f([t, t + (.9 if east else 0)], [51.0, 52.0], [n, n + 1.5]), .035, IRON, 5)
    else:
        window(m, f, t, w0, w1, 2 * hw, rng, n)
    revolve(m, "trim", tuple(f(t, 53.35, -.13)), [(.3, 0), (.26, .08), (.1, .3), (.02, .5)] if far else [(.3, 0), (.28, .07), (.15, .2), (.07, .36), (.05, .42), (.11, .52), (.05, .62), (.012, .7), (.01, 1.35)], 4 if far else 8, COPPER)
    # its roof, running back into the main one
    slope, d = (RIDGE - EAVE) / 6.9, 3.55
    top = 52.2
    a, b, c, e = f(t - d, EAVE, -.3), f(t + d, EAVE, -.3), f(t, top, -.3), f(t, top, -(top - EAVE) / slope)
    m.add("slate", [a, c, e], SLATE2)
    m.add("slate", [c, b, e], SLATE2)


# ------------------------------------------------------------------ tower
def tower(m, rng):
    far = m.far
    u = (B - A) / np.hypot(*(B - A))
    front = -90 - np.degrees(np.arctan2(u[1], u[0]))
    R, half = RT / np.cos(np.pi / 8), RT * np.tan(np.pi / 8)
    P = [T + R * np.array([np.cos(a := np.radians(front - 22.5 + 45 * k)), -np.sin(a)]) for k in range(8)]
    at, turn = (T[0], 0, T[1]), dict(a0=front - 22.5, a1=front + 337.5, flat=True)
    F = [Frame(((P[k] + P[(k + 1) % 8])[0] / 2, 0, (P[k] + P[(k + 1) % 8])[1] / 2), (*(d := P[(k + 1) % 8] - P[k])[:1], 0, d[1])) for k in range(8)]
    g = F[0]
    panel, win, niche = (-.78, .78, 48.65, 50.2), (44.45, 46.2, .98), Op(0, .98, 41.0, 43.35, .49, 8)
    for k, h in enumerate(F):
        holes = [(-win[2] / 2, win[2] / 2, *win[:2]), (-.5, .5, 41.0, 43.36)] if k == 0 else []
        bricks(m, h, -half, half, BASE, 50.6, holes, 0, -.05, 60 + 2 * k, .5)
        if far:
            rect(m, "stone", h, -half, half, 50.6, 51.4, .008, STONE)
            continue
        if k in (0, 1, 2, 6, 7):  # corner stones, small and in turn long and short
            for i, y in enumerate(np.arange(40.45, 50.4, .3)):
                for s in (-1, 1):
                    l = .3 if (i + (s > 0) + k) % 2 else .17
                    a, b = sorted((s * half, s * (half - l)))
                    if k == 0 and panel[2] - .3 < y < panel[3]:
                        continue
                    rect(m, "stone", h, a, b, y, y + .22, .012, shade(STONE, rng.uniform(.95, 1.3)))
        # blind arcade under the eaves
        rect(m, "stone", h, -half, half, 50.55, 51.4, .05, shade(STONE, 1.1))
        for x in np.linspace(-half, half, 5)[:-1] + half / 4:
            fill(m, "trim", h, [Op(x, half / 2 - .14, 50.55, 51.18, .22, 6).ring()], .056, shade(RED, .55))
            box(m, "stone", h, x + half / 4 - .05, x + half / 4 + .05, 50.4, 51.2, .02, .1, shade(STONE, 1.15), "flrd")
    for y in (40.15, 43.95, 47.45):
        revolve(m, "stone", at, [(RT, y - .1), (RT + .1, y), (RT + .1, y + .08), (RT, y + .16)], 8, WORN, **turn)
    # hood, lantern, spire
    eave = 51.4
    hood = [(RT + .5, eave - .28), (RT + .12, eave + .35), (1.98, 52.3), (1.6, 53.2), (1.2, 54.05), (.88, 54.95)]
    revolve(m, "slate", at, hood[::2] + hood[-1:] if far else hood, 8, SLATE, **turn)
    revolve(m, "trim", at, [(RT, eave), (RT + .5, eave - .28)], 8, IRON, **turn)
    revolve(m, "trim", at, [(.9, 54.9), (.9, 55.1), (.74, 55.12), (.74, 56.35), (.95, 56.4)], 8, WOOD, **turn)
    if not far:
        for k in range(8):
            a = np.radians(front + 45 * k)
            h = Frame((T[0] + .74 * np.cos(a), 0, T[1] - .74 * np.sin(a)), (-np.sin(a), 0, -np.cos(a)))
            for y in np.arange(55.22, 56.2, .13):
                rect(m, "trim", h, -.2, .2, y, y + .09, .02, shade(COPPER, .75))
    spire = [(1.02, 56.38), (.8, 56.75), (.62, 57.1), (.36, 57.6), (.2, 58.1), (.07, 58.75)]
    revolve(m, "slate", at, spire[::2] + spire[-1:] if far else spire, 8, SLATE, **turn)
    tube(m, "trim", [(T[0], 58.6, T[1]), (T[0], 60.5, T[1])], .035, IRON, 4)
    ball(m, (T[0], 59.1, T[1]), .13, GOLD, None, 0, 6, 4)
    if not far:
        for h in (Frame((T[0], 0, T[1]), (1, 0, .15)), Frame((T[0], 0, T[1]), (-1, 0, -.15))):  # the vane: a lion, a hand's breadth of gilded sheet
            s = 1 if h.t[0] > 0 else -1
            for q in ([(-.28, 59.75), (.2, 59.75), (.26, 60.1), (-.24, 60.05)], [(.1, 60.0), (.42, 60.0), (.45, 60.3), (.2, 60.4)], [(-.5, 60.1), (-.24, 59.95), (-.24, 60.05), (-.46, 60.4)],
                      [(-.28, 59.5), (-.18, 59.5), (-.12, 59.8), (-.28, 59.8)], [(.1, 59.5), (.2, 59.5), (.2, 59.8), (.08, 59.8)], [(.3, 60.0), (.55, 59.85), (.55, 59.95), (.36, 60.1)]):
                fill(m, "trim", h, [np.array([(s * x, y) for x, y in q])], .01, GOLD)
            rect(m, "trim", h, -.4, .4, 59.38, 59.41, .01, IRON)
    clock(m, g, 49.42, panel, rng)
    window(m, g, 0, *win[:2], win[2], rng, 0, 6, 5, blind=.5)
    if far:
        rect(m, "trim", g, -.6, .6, 34.7, 36.8, .05, DOOR)
        rect(m, "stone", g, -.7, .7, 37.7, 39.9, .05, STONE)
        return
    # niche with its figure
    deep = .45
    ring = niche.ring()
    fill(m, "brick", g, [np.array([(-.5, 41.0), (.5, 41.0), (.5, 43.36), (-.5, 43.36)]), ring[::-1]], 0, tuple(tone(np.array(3.0), np.array(43.0))))
    i, j = np.arange(len(ring)), (np.arange(len(ring)) + 1) % len(ring)
    a, b = ring[i], ring[j]
    m.add("trim", np.stack([g(a[:, 0], a[:, 1], 0), g(b[:, 0], b[:, 1], 0), g(b[:, 0], b[:, 1], -deep), g(a[:, 0], a[:, 1], 0), g(b[:, 0], b[:, 1], -deep), g(a[:, 0], a[:, 1], -deep)], 1).reshape(-1, 3, 3), shade(RED, .6))
    fill(m, "trim", g, [ring], -deep, shade(RED, .5))
    pale = lin("#8E8570")
    revolve(m, "stone", tuple(g(0, 40.3, .02)), [(.2, 0), (.24, .15), (.34, .55), (.36, .72), (.0, .74)], 8, shade(pale, 1.2))
    o = lambda x, y, z=.0: tuple(g(x, 41.02 + y, -.08 + z))  # noqa: E731
    revolve(m, "stone", o(0, 0), smooth_profile([(.27, 0), (.25, .3), (.19, .8), (.2, 1.0), (.25, 1.28), (.21, 1.47), (.08, 1.56), (.07, 1.64), (.13, 1.76), (.12, 1.88), (.02, 1.96)], .05), 14, pale)
    for x in (-.17, -.06, .06, .16):  # folds of the cloak
        tube(m, "stone", [o(x * .75, 1.3, .2), o(x, .75, .2), o(x * 1.35, .03, .24)], .035, shade(pale, .85), 5)
    for p in ([o(-.22, 1.42), o(-.34, 1.1, .05), o(-.2, .92, .2)], [o(.22, 1.42), o(.33, 1.12, .05), o(.28, .85, .18)]):
        tube(m, "stone", p, .065, pale, 6)
    tube(m, "stone", [o(.3, 1.0, .2), o(.33, .05, .2)], .025, shade(pale, .8), 5)
    # two tablets, the upper carved, the lower a sundial; the door in its stone porch
    for y0, y1, c in ((39.15, 40.0, STONE), (37.75, 39.0, pale)):
        box(m, "stone", g, -.72, .72, y0, y1, 0, .07, shade(STONE, 1.05))
        rect(m, "stone", g, -.58, .58, y0 + .1, y1 - .1, .075, c)
    scrolls(m, "stone", g, 0, 39.57, .09, .9, shade(STONE, 1.2), .03)
    tube(m, "trim", g([0, 0], [38.75, 38.35], [.08, .3]), .015, IRON, 4)
    for v in np.radians(np.linspace(200, 340, 9)):
        tube(m, "trim", g([.3 * np.cos(v), .5 * np.cos(v)], [38.75 + .3 * np.sin(v), 38.75 + .9 * np.sin(v)], .08), .008, IRON, 3)
    porch = Op(0, 1.35, 34.5, 36.8, .16, 8)
    fill(m, "stone", g, [np.array([(-.93, 34.5), (.93, 34.5), (.93, 37.15), (-.93, 37.15)]), porch.ring()[::-1]], .16, STONE)
    band(m, "stone", g, porch.ring(), porch.grow(.1, 0).ring(), .16, .2, shade(STONE, 1.12))
    for s in (-1, 1):
        box(m, "stone", g, *sorted((s * .93, s * .9)), 34.5, 37.15, 0, .16, STONE, "lr")
    box(m, "stone", g, -1.02, 1.02, 37.15, 37.32, 0, .28, shade(STONE, 1.1))
    door(m, g, 0, 34.6, porch, .06, rng)


def door(m, f, t, y0, op, n, rng):
    """Two leaves with three panels each."""
    r = op.ring() if isinstance(op, Op) else np.array([(op[0], y0), (op[1], y0), (op[1], op[2]), (op[0], op[2])])
    fill(m, "trim", f, [r], n, DOOR)
    w, top = (r[:, 0].max() - r[:, 0].min()) / 2, r[:, 1].max() - .25
    for s in (-1, 1):
        x0, x1 = sorted((t + s * .07, t + s * (w - .1)))
        for a, b in ((.08, .3), (.36, .68), (.74, .98)):
            box(m, "trim", f, x0, x1, y0 + (top - y0) * a, y0 + (top - y0) * b, n, n + .03, shade(DOOR, 1.15), "flrtd")
            rect(m, "trim", f, x0 + .07, x1 - .07, y0 + (top - y0) * a + .07, y0 + (top - y0) * b - .07, n + .034, shade(DOOR, .8))
    rect(m, "trim", f, t - .012, t + .012, y0, r[:, 1].max() - .06, n + .036, shade(DOOR, .3))
    ball(m, f(t + .1, y0 + 1.05, n + .06), .035, GOLD, None, 0, 6, 4)


def clock(m, g, y, panel, rng):
    """Dark blue square with gold corners, white ring with gold hours, blue middle."""
    ring = lambda r, k=24: np.column_stack([r * np.cos(v := np.linspace(0, 2 * np.pi, k + 1)[:-1]), y + r * np.sin(v)])  # noqa: E731
    k = 12 if m.far else 32
    box(m, "trim", g, *panel, 0, .07, lin("#1C3A55"), "flrtd")
    with lit_parts(m, WARM, .9) as q:
        fill(q, "x", g, [ring(.7, k), ring(.4, k)[::-1]], .085, lin("#D6D3C6"))
    if m.far:
        return
    band(m, "trim", g, ring(.7, k), ring(.74, k), .07, .1, GOLD)
    band(m, "trim", g, ring(.37, k), ring(.41, k), .07, .1, GOLD)
    for sx in (-1, 1):
        for sy in (-1, 1):
            c = np.array([(0, 0), (.2, 0), (.15, .12), (0, .2)]) * (sx, sy) * (-1, -1) + (sx * .74, y + sy * .74)
            fill(m, "trim", g, [c if sx * sy > 0 else c[::-1]], .078, GOLD)
    for h in range(60):
        v = np.radians(6 * h)
        d, big = np.array([np.sin(v), np.cos(v)]), h % 5 == 0
        s = np.array([d[1], -d[0]]) * (.028 if big else .006)
        r0, r1 = (.46, .63) if big else (.65, .68)
        fill(m, "trim", g, [np.array([(0, y) + d * r0 - s, (0, y) + d * r0 + s, (0, y) + d * r1 + s, (0, y) + d * r1 - s])], .092, shade(GOLD, .75) if big else IRON)
    hall = m.group
    for m.group, r, w, n in (("clock_hour", .42, .05, .11), ("clock_minute", .62, .035, .12)):  # parts of their own, at twelve: the game turns them
        fill(m, "trim", g, [np.array([(0, y - .12), (w, y + r * .7), (0, y + r), (-w, y + r * .7)])], n, GOLD)
    m.group = hall


def scrolls(m, mat, f, t, y, n, size, col, r):
    """Plain oval between two standing volutes: where the real front carries a coat of arms."""
    v = np.linspace(0, 2 * np.pi, 13)
    tube(m, mat, f(t + size * .15 * np.cos(v), y + size * .22 * np.sin(v), n), r, col, 4)
    for s in (-1, 1):
        for up in (-1, 1):  # an S of two spirals that meet half way
            k = np.linspace(0, 2 * np.pi, 13)
            q = .15 * (1 - k / 8)
            tube(m, mat, f(t + s * size * (.36 + up * .04 - q * np.cos(k)), y + up * size * (.13 + q * .75 * np.sin(k)), n), r, col, 4)


# ------------------------------------------------------------------ portal
def portal(m, f, rng):
    """Stone bay over two storeys: double door, iron lunette, balcony, tall arched window."""
    t, n, far = PORTAL, PROUD + .14, m.far
    a, b = t - 1.32, t + 1.32
    if far:
        box(m, "stone", f, a, b, BASE, 43.8, 0, n, STONE)
        box(m, "stone", f, t - 1.6, t + 1.6, 39.75, 40.1, 0, n + .8, STONE)
        rect(m, "trim", f, t - .72, t + .72, 35.2, 37.6, n + .02, DOOR)
        pane(m, f, t - .6, t + .6, 40.4, 43.1, n + .02, tuple(np.array(DEEP) * 1.5 + np.array(BLUE) * .3), .5)
        return
    tall = Op(t, 1.25, 40.25, 43.3, .5, 12)
    low, lun = (t - .75, t + .75, 35.2, 37.55), (t - .75, t + .75, 37.8, 38.95)
    sq = lambda r: np.array([(r[0], r[2]), (r[0], r[3]), (r[1], r[3]), (r[1], r[2])])  # noqa: E731
    fill(m, "stone", f, [np.array([(a, BASE), (b, BASE), (b, 43.8), (a, 43.8)]), sq(low), sq(lun), tall.ring()[::-1]], n, STONE)
    box(m, "stone", f, a, b, BASE, 43.8, 0, n, STONE, "lr")
    for r in (low, lun, tall):
        g = r.ring() if isinstance(r, Op) else sq(r)[::-1]
        i, j = np.arange(len(g)), (np.arange(len(g)) + 1) % len(g)
        p, q = g[i], g[j]
        m.add("stone", np.stack([f(p[:, 0], p[:, 1], n), f(q[:, 0], q[:, 1], n), f(q[:, 0], q[:, 1], n - .2), f(p[:, 0], p[:, 1], n), f(q[:, 0], q[:, 1], n - .2), f(p[:, 0], p[:, 1], n - .2)], 1).reshape(-1, 3, 3), shade(STONE, .85))
    band(m, "stone", f, tall.ring(), tall.grow(.16, 0).ring(), n, n + .06, shade(STONE, 1.1))
    for s in (-1, 1):  # pilasters, consoles
        for y0, y1 in ((BASE, 39.2), (40.2, 43.4)):
            box(m, "stone", f, *sorted((t + s * 1.3, t + s * .98)), y0, y1, n, n + .08, shade(STONE, 1.05))
        for k in range(4):
            box(m, "stone", f, *sorted((t + s * 1.28, t + s * 1.0)), 39.2 + .14 * k, 39.34 + .14 * k, n, n + .15 + .16 * k, shade(STONE, 1.05))
    for y0, y1, w, o in ((43.45, 43.6, 1.4, .16), (43.6, 43.8, 1.5, .26), (39.02, 39.16, .95, .1)):
        box(m, "stone", f, t - w, t + w, y0, y1, n - .05, n + o, shade(STONE, 1.08))
    for y0, y1, w, o in ((39.76, 39.9, 1.55, .68), (39.9, 40.08, 1.65, .8)):  # slab
        box(m, "stone", f, t - w, t + w, y0, y1, 0, n + o, STONE)
    railing(m, np.array([f(x, 0, z)[[0, 2]] for x, z in ((t - 1.58, PROUD), (t - 1.58, n + .72), (t + 1.58, n + .72), (t + 1.58, PROUD))]), 40.08, 1.0, IRON, .13)
    for y, z in ((40.55, n + .75), (38.37, n - .08)):  # gilded ornament on railing and lunette
        scrolls(m, "trim", f, t, y, z, 1, GOLD, .02)
    glazing(m, f, tall, .2 - n, BLUE, (4, 6), 41.6, .07, light=(.3, .19, .09), drape=False)
    rect(m, "trim", f, *lun, n - .17, shade(IRON, .35))
    for x in np.linspace(lun[0], lun[1], 12)[1:-1]:
        rect(m, "trim", f, x - .012, x + .012, lun[2], lun[3], n - .12, IRON)
    door(m, f, t, 35.2, (low[0], low[1], low[3]), n - .17, rng)
    for k in range(3):
        box(m, "stone", f, t - 1.45 - .3 * k, t + 1.45 + .3 * k, BASE, 35.2 - .15 * k, 0, n + .5 + .32 * k, shade(STONE, .8))


# ------------------------------------------------------------------ the whole
def roof_field(m, o, a, b, k, j, s):
    """Slate surface between two lines (o, a at the eaves, b at the ridge) in fields of slightly different tone."""
    U, V = np.meshgrid(np.linspace(0, 1, k + 1), np.linspace(0, 1, j + 1), indexing="ij")
    P = (o[0] * (1 - U[..., None]) + o[1] * U[..., None]) * (1 - V[..., None]) + (a * (1 - U[..., None]) + b * U[..., None]) * V[..., None]
    L, H = np.linalg.norm(o[1] - o[0]), np.linalg.norm(a - o[0])
    h = np.clip(.5 + .5 * N_SLATE(U * L + s, V * H) + .25 * N_MID(U * L + s, V * H), 0, 1)[..., None]
    C = (np.array(SLATE) * h + np.array(SLATE2) * (1 - h)) * (1 + .12 * N_BIG(U * L, V * H + s))[..., None]
    q = lambda X: np.stack([X[:-1, :-1], X[1:, :-1], X[1:, 1:], X[:-1, :-1], X[1:, 1:], X[:-1, 1:]], 2).reshape(-1, 3, 3)  # noqa: E731
    m.add("slate", q(P), q(C))


def build(far):
    m = Mesh(far)
    m.group, m.eave, m.base = "hall", 65, BASE
    rng = np.random.default_rng(1573)
    f, L = Frame.edge(A, B, 0)
    # nothing may cut: windows stay clear of the tower, the portal and each other
    mid = float((T - A) @ (f.t[[0, 2]]))
    spans = [(t - W_WEST / 2 - .2, t + W_WEST / 2 + .2) for t in WEST] + [(t - W_HALL / 2, t + W_HALL / 2) for t in LEFT + RIGHT] + [(PORTAL - 1.32, PORTAL + 1.32), (mid - RT, mid + RT), (JOINT - .06, JOINT + .06)]
    spans.sort()
    assert spans[0][0] > 0 and spans[-1][1] < L and all(p[1] <= q[0] + 1e-6 for p, q in zip(spans, spans[1:])), [(round(p[1], 2), round(q[0], 2)) for p, q in zip(spans, spans[1:]) if p[1] > q[0]]
    top = EAVE - .28
    hole = lambda t, w, r, k: (t - w / 2, t + w / 2, *r)  # noqa: E731
    bricks(m, f, 0, JOINT, 35.55, top, [hole(t, W_WEST, r, 0) for t in WEST for r in ROWS_WEST], 0, .22)
    bricks(m, f, JOINT, L, 35.55, top, [hole(t, W_HALL, r, 0) for t in LEFT + RIGHT for r in ROWS] + [hole(PORTAL, W_HALL, ROWS[2], 0), (PORTAL - 1.3, PORTAL + 1.3, 35.55, 43.78)], PROUD, .02)
    box(m, "stone", f, 0, JOINT, BASE, 35.55, 0, .04, shade(WORN, 1.15))
    for t0, t1 in ((JOINT, PORTAL - 1.3), (PORTAL + 1.3, L)):
        box(m, "stone", f, t0, t1, BASE, 35.55, 0, PROUD + .04, shade(STONE, .75))
    rect(m, "brick", Frame(f(JOINT, 0, 0), -f.n), -PROUD, 0, BASE, EAVE, 0, RED)
    for row, (r, h) in enumerate(zip(ROWS_WEST, (8, 8, 6))):
        for t in WEST:
            window(m, f, t, *r, W_WEST, rng, 0, h, 5, stone=True)
            if row and not far:
                flowers(m, f, t, r[0] - .05, 2.1, .06, rng)
    for row, (r, h) in enumerate(zip(ROWS, (8, 8, 6))):
        for t in LEFT + RIGHT + ((PORTAL,) if row == 2 else ()):
            window(m, f, t, *r, W_HALL, rng, PROUD, h, 5, arch=.05 if row == 1 else .02)
            if not far and (row == 2 and t != PORTAL or row == 1 and t in RIGHT):
                flowers(m, f, t, r[0] - .2, 1.7 if t == RIGHT[0] else 2.0, PROUD + .1, rng)
    a, b = mid - RT, mid + RT
    for t0, t1 in ((JOINT, PORTAL - 1.32), (PORTAL + 1.32, a), (b, L)):  # thin weathered courses, on the old hall only
        for y in (40.18, 44.2):
            if not (y > 44 and t0 == JOINT):
                with lit_parts(m, WARM, EDGE) as q:
                    box(q, "stone", f, t0, t1, y, y + .11, 0, PROUD + .07, WORN, "flrtd")
    if not far:
        box(m, "stone", f, JOINT, PORTAL + 1.32, 44.2, 44.31, 0, PROUD + .07, WORN, "flrtd")
        for x in (6.85, 12.3, 15.0, 21.3, 24.1, 26.5, 35.2, 37.5, 40.1, 42.4):  # wall anchors
            for y in (39.6, 43.45, 46.75):
                if x < JOINT and y < 43 or abs(x - PORTAL) < 1.35 and y < 44:
                    continue
                o = 0 if x < JOINT else PROUD
                tube(m, "trim", f([x, x], [y - .3, y + .3], o + .03), .022, IRON, 4)
        for x, o in ((JOINT + .16, PROUD), (L - .75, PROUD)):  # rain pipes with their hoppers
            tube(m, "trim", f([x, x], [35.0, 46.7], o + .1), .06, lin("#3B332E"), 6, caps=False)
            box(m, "trim", f, x - .14, x + .14, 46.6, 46.95, o + .01, o + .26, lin("#3B332E"))
    for t0, t1, o in ((0, JOINT, 0), (JOINT, L, PROUD)):
        box(m, "stone", f, t0, t1, top, EAVE - .1, -.1, o + .1, WORN, "flrd")
        box(m, "stone", f, t0, t1, EAVE - .1, EAVE + .02, -.1, o + .24, shade(WORN, 1.15), "flrtd")
    portal(m, f, rng)
    for k, t in enumerate(GABLES):
        gable(m, f, t, rng, k == 1)
    # east end with its half gable
    g, W = Frame.edge(B, E2, 0)
    e = [(0, EAVE), (.1, 48.6), (.9, 49.6), (1.6, 50.3), (2.0, 51.6), (3.2, 52.6), (4.4, 53.6), (5.8, 54.4), (6.0, 55.6), (6.9, 55.7), (7.7, 55.6), (7.8, 54.6), (W, 53.2), (W, EAVE)]
    side = [(t, 1.2, r) for t in (2.0, 4.4, 6.8) for r in ROWS]
    bricks(m, g, 0, W, BASE, EAVE, [hole(t, w, r, 0) for t, w, r in side], 0, 0, 120)
    fill(m, "brick", g, [np.array(e)[::-1]], 0, shade(RED, 1.0))
    fill(m, "brick", Frame(g.o, -g.t), [np.array([(-a, y) for a, y in e])], .45, shade(RED, .9))
    for (a0, y0), (a1, y1) in zip(e[:-1], e[1:-1]):
        d = np.array([y0 - y1, a1 - a0]) / np.hypot(a1 - a0, y1 - y0) * .06
        for n0, n1 in ((-.5, .08),):
            p = [(a0 + d[0], y0 + d[1]), (a1 + d[0], y1 + d[1])]
            m.add("trim", g([p[0][0], p[1][0], p[1][0], p[0][0], p[1][0], p[0][0]], [p[0][1], p[1][1], p[1][1], p[0][1], p[1][1], p[0][1]], [n1, n1, n0, n1, n0, n0]), COPPER)
            for z, s in ((n1, 1), (n0, -1)):
                q = [(a0 - d[0], y0 - d[1]), (a1 - d[0], y1 - d[1]), p[1], p[0]][::s]
                m.add("trim", g([q[k][0] for k in (0, 1, 2, 0, 2, 3)], [q[k][1] for k in (0, 1, 2, 0, 2, 3)], z), shade(COPPER, .85))
    revolve(m, "brick", tuple(g(6.85, 54.6, -.22)), [(.42, 0), (.42, 2.0), (.5, 2.05), (.5, 2.2)], 6 if far else 10, shade(RED, .9))
    revolve(m, "trim", tuple(g(6.85, 56.8, -.22)), [(.55, 0), (.3, .4), (.1, .75), (.06, .85), (.12, 1.0), (.02, 1.15), (.012, 1.9)], 6 if far else 10, COPPER)
    for t, w, r in side:
        window(m, g, t, *r, w, rng, 0, 7, 5)
    for t in (4.4, 6.6):
        rect(m, "trim", g, t - .5, t + .5, 49.0, 50.6, .02, BLUE)
        pane(m, g, t - .43, t + .43, 49.07, 50.53, .035, tuple(np.array(MID)), .006)
    # back and west end: seen from the lanes behind only
    for a, b in ((np.array([-6569.0, -8338.2]), N1), (N1, N2), (N2, A)):
        h, W = Frame.edge(a, b, 0)
        bricks(m, h, 0, W, BASE, EAVE - .7, [], 0, 0, 160, 1.6)
        if W > 20:
            keep, m.far = m.far, True
            for r in ((36.3, 38.3), (40.2, 42.3), (44.2, 46.0)):
                for t in np.linspace(2, W - 2, 6 if keep else 11):
                    window(m, h, t, *r, 1.2, rng)
            m.far = keep
    # main roof
    up = lambda p, y: np.array((p[0], y, p[1]), float)  # noqa: E731
    o = f(np.array([0, L]), EAVE + .015, .22)
    back, ridge = up(np.array([-6569.0, -8338.2]), 53.2), up(R1 + (R2 - R1) * .74, RIDGE)
    roof_field(m, o, up(R1, RIDGE), up(R2, RIDGE), 6 if far else 48, 2 if far else 11, 0)
    roof_field(m, (up(N1, EAVE - .8), up(N2, EAVE - .8)), ridge, up(R1, RIDGE), 4 if far else 16, 2 if far else 5, 70)
    for tri in ((back, up(N1, EAVE - .8), ridge), (up(E2, 52.8), back, ridge), (up(E2, 52.8), ridge, up(R2, RIDGE))):
        p = np.array(tri)
        m.add("slate", p if np.cross(p[1] - p[0], p[2] - p[0])[1] > 0 else p[::-1], SLATE2)
    m.add("brick", [up(A, EAVE - .7), up(R1, RIDGE), up(N2, EAVE - .7)], shade(RED, .9))
    tube(m, "trim", [up(R1, RIDGE + .02), up(R2, RIDGE + .02)], .08, WORN, 4)
    tower(m, rng)
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks")
    o = ap.parse_args()
    for name, far in (("town-hall.glb", True), ("town-hall-near.glb", False)):
        m = build(far)
        used = {k[1]: MATS[k[1]] for k in m.b}
        total = write_glb(o.out / name, m, ANCHOR, used)
        print(name, total, {f"{a}:{b}": sum(len(x[0]) for x in v) for (a, b), v in m.b.items()}, (o.out / name).stat().st_size, "bytes")


if __name__ == "__main__":
    main()
