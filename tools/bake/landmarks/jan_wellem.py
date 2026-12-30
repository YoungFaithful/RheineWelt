# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""The monument to Jan Wellem on the Marktplatz: horse and rider in bronze, plinth and railing. Two small files of their own,
laid over the published town hall (rathaus.py, whose own rider is cut out when it loads) by the switch `janWellem`.

  uv run tools/bake/landmarks/jan_wellem.py [--blender PATH] [--out public/models/landmarks] [--keep DIR]

Horse and rider come from jan_wellem_form.py (runs in Blender). Everything wears the landmarks' `glass` material with codes for
lit walls (src/world/landmarks.ts): one mesh, no texture; the colour lies in the corners, the floodlight in the second coordinate.
Measured off free photographs, with the horse's own height as the scale: good to about 5 percent. The ring of the railing is that of
rathaus.py, because the published collision stands there; the survey (w54561540) has it 9.45 x 11.36 m, up to 1.6 m further south."""
import argparse
import math
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from build import MATS
from geom import Mesh, write_glb
from geom import lin as linear
from rathaus import ANCHOR, Q

ROOT = Path(__file__).resolve().parents[3]
A = np.array
lin = lambda h: A(linear(h))  # noqa: E731
TOP, GROUND = 38.9, 34.9
T, UP = A([.993, 0, -.115]) / np.hypot(.993, .115), A([0, 1.0, 0])
R = np.cross(T, UP)  # to the rider's right
RING = [(-6577.5, -8305.25), (-6565.0, -8306.6), (-6563.6, -8295.5), (-6576.0, -8294.0)]
WARM, GILT = 7.0, 4.375  # codes of the material
MARBLE, WARMER, SOOT, JOINT = lin("#C8BBA6"), lin("#CDB38F"), lin("#5C5A57"), lin("#4A4744")
GOLD, GOLDD = lin("#E0A83A"), lin("#7E5716")
COPPER, COPPERD, BLOCK = lin("#8FBD92"), lin("#4F7566"), lin("#2B332F")
IRON = lin("#1C211E")
VERDIGRIS = A([.90, 1.10, .80])  # the game's noon light is bluer than that of the photographs: the bronze a little yellower
BRONZE_NIGHT = .3  # share of the floodlight that reaches the bronze: warm light on pale patina shines yellow-green when it is strong
RIGHT = ["IOANNI. GUILIELMO.", "COM. PAL. RHEN. S. R. I. ARCHIDAP. ET. EL.", "BAV. IUL. CLIV. MONT. DUCI. PRINC. OPT.", "MERITO. URBIS. AMPLIFICATORI.", "PINACOTHECAE. FUNDATORI."]
LINES = [(1.39, -1.51), (2.80, -1.695), (2.84, -1.885), (2.25, -2.075), (2.08, -2.265)]  # width and foot of each line


def hashes(*v):
    return np.modf(np.abs(np.sin(sum(a * k for a, k in zip(v, (127.1, 311.7, 74.7)))) * 43758.5453))[0]


def noise(x, y):
    i, j = np.floor(x), np.floor(y)
    u, v = x - i, y - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    return (hashes(i, j) * (1 - u) + hashes(i + 1, j) * u) * (1 - v) + (hashes(i, j + 1) * (1 - u) + hashes(i + 1, j + 1) * u) * v


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))  # noqa: E731


class Stone:
    """Triangles in the own frame of the monument (x forward, y up from the bronze slab, z to the right)."""

    def __init__(self, mesh, fine):
        self.m, self.fine = mesh, fine

    def add(self, P, col, code=WARM, light=.0, N=None, world=False):
        P = np.asarray(P, float).reshape(-1, 3, 3)
        if not len(P):
            return
        col = np.broadcast_to(np.asarray(col, float), P.shape)
        light = np.broadcast_to(np.asarray(light, float), P.shape[:2])
        put = lambda q: q if world else q[..., :1] * T + q[..., 1:2] * UP + q[..., 2:] * R  # noqa: E731
        W = put(P) + (0 if world else A([Q[0], TOP, Q[1]]))
        uv = np.stack([np.full(light.shape, code), light], -1)
        self.m.add("glass", W, col, N=None if N is None else put(np.asarray(N, float).reshape(-1, 3, 3)), uv=uv.reshape(-1, 2))

    def sheet(self, G, col, code=WARM, light=.0, smooth=False, world=False, close=False):
        """A grid of points [rows, columns, 3], seen from the side where columns run right and rows run up. col, light: per point."""
        if close:
            G = np.concatenate([G, G[:, :1]], 1)
            col, light = (np.concatenate([v, v[:, :1]], 1) if np.ndim(v) > 1 else v for v in (col, light))
        n, k = G.shape[:2]
        col = np.broadcast_to(col, (n, k, 3))
        light = np.broadcast_to(light, (n, k))
        cut = lambda v: np.stack([v[:-1, :-1], v[:-1, 1:], v[1:, 1:], v[:-1, :-1], v[1:, 1:], v[1:, :-1]], 2).reshape(-1, 3, *v.shape[2:])  # noqa: E731
        N = None
        if smooth:
            du = np.gradient(G, axis=1)
            if close:
                du[:, 0] = du[:, -1] = (G[:, 1] - G[:, -2]) / 2
            N = np.cross(du, np.gradient(G, axis=0))
            N = cut(N / (np.linalg.norm(N, axis=2)[..., None] + 1e-12))
        self.add(cut(G), cut(col), code, cut(light), N, world)

    # -------------------------------------------------------------- marble
    def marble(self, G, normal, base=0.0):
        """Colour of weathered marble: cloudy, black runs under the ledges, soot where rain does not reach."""
        x, y, z = G[..., 0] + 40, G[..., 1] + 40, G[..., 2] + 40
        along = x + z
        c = MARBLE + (WARMER - MARBLE) * step(.35, .75, noise(along * .9, y * 1.3))[..., None]
        c = c * (.86 + .22 * noise(along * 3.1, y * 2.2) + .08 * noise(along * 17, y * 15))[..., None]
        under = np.min([np.where(G[..., 1] < e + .001, e - G[..., 1], 9) for e in (-.72, -2.74, -3.12)], 0)
        run = step(.38, .72, noise(along * 7, y * .5) * .65 + noise(along * 19, y * 1.1) * .35)
        dirt = run * np.exp(-under * 1.5) * .62 + np.exp(-under * 16) * .35 + base
        dirt = dirt + .5 * step(-3.0, -4.05, G[..., 1]) * noise(along * 2.7, y * 3)
        if normal is not None and normal < -.5:
            dirt = dirt + .55
        return c + (SOOT - c) * np.clip(dirt, 0, .92)[..., None]

    def lamp(self, G):
        """Floodlight from low lamps: strongest at the foot, almost gone under the cornice. (No photograph by night: an assumption.)"""
        return .025 + .20 * np.exp(-(np.clip(G[..., 1] + 3.4, 0, 9) / 1.55)**2)

    def ring(self, plan, rows, colour=None):
        """Surfaces round the plan: rows of (offset outwards, height); plan(d) = corner points, seen from above, clockwise in x-z."""
        cell = .17 if self.fine else 9
        for (d0, y0), (d1, y1) in zip(rows[:-1], rows[1:]):
            a, b = plan(d0), plan(d1)
            for i in range(len(a)):
                p0, p1, q0, q1 = a[i], a[(i + 1) % len(a)], b[i], b[(i + 1) % len(b)]
                L = max(np.hypot(*(p1 - p0)), np.hypot(*(q1 - q0)))
                n = max(2, int(L / cell) + 1)
                k = max(2, int(math.hypot(y1 - y0, d1 - d0) / cell) + 1)
                u, v = np.linspace(0, 1, n), np.linspace(0, 1, k)[:, None]
                lo, hi = p0 + (p1 - p0) * u[:, None], q0 + (q1 - q0) * u[:, None]
                xz = lo + (hi - lo) * v[..., None]
                G = np.stack([xz[..., 0], np.broadcast_to(y0 + (y1 - y0) * v, xz.shape[:2]), xz[..., 1]], -1)
                ny = -1 if abs(y1 - y0) < 1e-6 and d1 > d0 else 0
                self.sheet(G, colour(G, ny) if colour else self.marble(G, ny), light=self.lamp(G) * (.4 if ny else 1))


def box_plan(a, b):
    return lambda d: A([(a + d, b + d), (a + d, -b - d), (-a - d, -b - d), (-a - d, b + d)], float)


def pier_plan(a, b, w, back):
    """A rectangle with a pier at every corner: the fields between stand back."""
    def go(d):
        x, z, i, j = a + d, b + d, a + d - back, b + d - back
        p, q = a - w - d * .5, b - w - d * .5
        return A([(x, z), (x, q), (i, q), (i, -q), (x, -q), (x, -z), (p, -z), (p, -j), (-p, -j), (-p, -z), (-x, -z), (-x, -q), (-i, -q), (-i, q), (-x, q), (-x, z), (-p, z), (-p, j), (p, j), (p, z)], float)
    return go


# ------------------------------------------------------------------ letters: strokes in a field of height 1
def arc(cx, cy, rx, ry, a, b, n=9):
    t = np.radians(np.linspace(a, b, n))
    return [(cx + rx * math.cos(v), cy + ry * math.sin(v)) for v in t]


THICK, THIN = .135, .065
FOOT = lambda x, y, w=.13: ([(x - w, y), (x + w, y)], .045)  # noqa: E731
I_ = lambda x: [([(x, 0), (x, 1)], THICK), FOOT(x, .02), FOOT(x, .98)]  # noqa: E731
GLYPH = {
    ".": (.24, [([(.05, .5), (.15, .5)], .10)]),
    "A": (.86, [([(.10, 0), (.43, 1)], THIN), ([(.43, 1), (.76, 0)], THICK), ([(.22, .36), (.62, .36)], .05), FOOT(.10, .02, .10), FOOT(.76, .02)]),
    "B": (.68, [*I_(.17), (arc(.17, .745, .33, .235, 90, -90), .09), (arc(.17, .26, .40, .24, 90, -90), .10)]),
    "C": (.84, [(arc(.48, .5, .38, .48, 45, 315, 15), .105), ([(.75, .68), (.75, .90)], .045), ([(.75, .10), (.75, .30)], .045)]),
    "D": (.88, [*I_(.17), (arc(.17, .5, .60, .47, 90, -90, 13), .105)]),
    "E": (.62, [*I_(.17), ([(.17, .97), (.55, .97)], .055), ([(.17, .52), (.47, .52)], .055), ([(.17, .03), (.57, .03)], .055), ([(.55, .82), (.55, .99)], .04), ([(.57, .01), (.57, .19)], .04)]),
    "F": (.58, [*I_(.17), ([(.17, .97), (.54, .97)], .055), ([(.17, .52), (.45, .52)], .055), ([(.54, .82), (.54, .99)], .04)]),
    "G": (.88, [(arc(.48, .5, .38, .48, 45, 330, 15), .105), ([(.78, .08), (.78, .42)], .11), ([(.62, .43), (.90, .43)], .045), ([(.75, .70), (.75, .90)], .045)]),
    "H": (.90, [*I_(.18), *I_(.72), ([(.18, .52), (.72, .52)], .055)]),
    "I": (.34, I_(.17)),
    "L": (.60, [*I_(.17), ([(.17, .03), (.55, .03)], .055), ([(.55, .01), (.55, .22)], .04)]),
    "M": (1.02, [([(.17, 0), (.21, 1)], THIN), ([(.21, 1), (.52, .05)], THICK), ([(.52, .05), (.81, 1)], THIN), ([(.81, 1), (.87, 0)], THICK), FOOT(.17, .02, .10), FOOT(.87, .02, .11)]),
    "N": (.92, [([(.18, 0), (.18, 1)], THIN), ([(.18, 1), (.74, 0)], THICK), ([(.74, 0), (.74, 1)], THIN), FOOT(.18, .02, .10), FOOT(.74, .98, .10)]),
    "O": (.96, [(arc(.48, .5, .40, .48, 0, 360, 21), .10)]),
    "P": (.64, [*I_(.17), (arc(.17, .73, .37, .25, 90, -90), .095)]),
    "R": (.76, [*I_(.17), (arc(.17, .745, .34, .235, 90, -90), .09), ([(.32, .50), (.70, .01)], .12)]),
    "S": (.58, [([(.47, .84), (.40, .95), (.27, .97), (.14, .88), (.12, .74), (.22, .60), (.38, .46), (.47, .30), (.44, .13), (.30, .03), (.16, .05), (.09, .17)], .10)]),
    "T": (.78, [([(.39, 0), (.39, 1)], THICK), FOOT(.39, .02), ([(.05, .97), (.73, .97)], .055), ([(.05, .80), (.05, .98)], .04), ([(.73, .80), (.73, .98)], .04)]),
    "U": (.86, [([(.17, 1), (.17, .34), (.22, .13), (.36, .03), (.52, .03), (.66, .13), (.71, .34), (.71, 1)], .10), FOOT(.17, .98, .11), FOOT(.71, .98, .11)]),
    "V": (.84, [([(.09, 1), (.43, .0)], THICK), ([(.43, .0), (.76, 1)], THIN), FOOT(.09, .98, .11), FOOT(.76, .98, .09)]),
}


def text(line):
    """Quads (n, 4, 2) of a line of capitals of height 1, and its length."""
    x, out = 0.0, []
    for ch in line:
        if ch == " ":
            x += .20
            continue
        w, strokes = GLYPH[ch]
        for path, thick in strokes:
            p = A(path, float)
            d = np.gradient(p, axis=0)
            d /= np.linalg.norm(d, axis=1)[:, None]
            s = np.column_stack([-d[:, 1], d[:, 0]]) * thick / 2
            for i in range(len(p) - 1):
                out.append(np.array([p[i] - s[i], p[i + 1] - s[i + 1], p[i + 1] + s[i + 1], p[i] + s[i]]) + [x, 0])
        x += w + .07
    return np.array(out), x


# ------------------------------------------------------------------ gilded ornaments
def leaf(s, o, u, n, h0, h1, half):
    """A palm leaf laid on a pier: o = foot of the face's middle line, u to the right, n outwards."""
    k, c = (31, 5) if s.fine else (4, 3)
    v, w = np.linspace(0, 1, k), np.linspace(-1, 1, c)
    wide = np.interp(v, [0, .12, .16, .3, .6, .86, .96, 1], [.10, .10, .35, .70, 1, .95, .6, .15])
    barb = np.where(np.arange(k)[:, None] % 2, 1.0, -1.0) * np.ones(c)  # every second row a rib: they slant with the points below
    G = o + (w * wide[:, None] * half)[..., None] * u + (h0 + (h1 - h0) * (v[:, None] + .055 * np.abs(w) * wide[:, None]))[..., None] * UP
    lift = .014 + .020 * (1 - np.abs(w)**2) + .009 * barb * (np.abs(w) > .2)
    lift = np.where(np.abs(w) > .99, .001, lift)
    shade = np.where(barb > 0, 1.0, .12) * (1 - .35 * (np.abs(w) > .99)) + .35 * (np.abs(w) < .1)
    s.sheet(G + lift[..., None] * n, GOLDD + (GOLD - GOLDD) * np.clip(shade, 0, 1)[..., None], GILT, .09)


def acanthus(s, a, b, n, y0, y1):
    """A band of upright leaves that bend outwards, from a to b along a face."""
    L = np.linalg.norm(b - a)
    k = max(2, int(L / .018)) if s.fine else 2
    u, v = np.linspace(0, 1, k), np.linspace(0, 1, 5 if s.fine else 2)[:, None]
    w = np.abs(np.sin(u * round(L / .085) * np.pi))
    G = a + (b - a) * u[:, None] + (y0 + (y1 - y0) * v * (.88 + .12 * w))[..., None] * UP
    out = .006 + .048 * v**2 * (.75 + .25 * w) + .012 * w * np.sin(np.pi * v)
    s.sheet(G + out[..., None] * n, GOLDD + (GOLD - GOLDD) * ((np.clip(w * 1.5 - .25, 0, 1) if s.fine else .7 + 0 * w) * (.7 + .3 * v))[..., None], GILT, .09)


def torus(s, path, r, col, code=GILT, light=.09, k=8, bumps=0, world=False, up=UP, close=False):
    """A round moulding along points; bumps: leaves laid round it."""
    P = np.asarray(path, float)
    d = np.gradient(np.vstack([P[-2:-1], P, P[1:2]]) if close else P, axis=0)
    d = d[1:-1] if close else d
    d /= np.linalg.norm(d, axis=1)[:, None]
    e = np.cross(d, up)
    e /= np.linalg.norm(e, axis=1)[:, None]
    f = np.cross(e, d)
    th = np.linspace(0, 2 * np.pi, k, endpoint=False)
    t = np.linspace(0, 1, len(P))[:, None]
    b = np.abs(np.sin(t * bumps * np.pi + th * 1.0)) if bumps else np.ones((len(P), k))
    rad = np.broadcast_to(np.asarray(r, float).reshape(-1, 1), (len(P), 1)) * (1 if not bumps else .72 + .38 * b)
    G = P[:, None] + (rad * np.cos(th))[..., None] * e[:, None] + (rad * np.sin(th))[..., None] * f[:, None]
    c = np.broadcast_to(col, (len(P), k, 3)) if not bumps else GOLDD + (GOLD - GOLDD) * (.35 + .65 * b)[..., None]
    s.sheet(G[:, ::-1], c[:, ::-1], code, light, smooth=True, world=world, close=True)


def lathe(s, at, rows, k, col, code=WARM, light=.0, wave=None, smooth=True):
    """Turned round an upright axis in the world: rows of (radius, height)."""
    th = np.linspace(0, 2 * np.pi, k, endpoint=False)
    r, y = np.asarray(rows, float).T
    q = r[:, None] * (wave(th) if wave else np.ones(k))
    G = np.stack([at[0] + q * np.sin(th), np.broadcast_to(at[1] + y[:, None], q.shape), at[2] + q * np.cos(th)], -1)
    s.sheet(G, col, code, light, smooth=smooth, world=True, close=True)


# ------------------------------------------------------------------ plinth and railing
def plinth(s):
    s.ring(box_plan(2.72, 1.27), [(0, GROUND - TOP - .15), (0, -3.57), (-.015, -3.55), (-.12, -3.55), (-.12, -3.14), (-.135, -3.12), (-.24, -3.12)])
    w, back = .46, .055
    pier = pier_plan(2.40, .97, w, back)
    s.ring(pier, [(.10, -3.12), (.10, -2.84), (.085, -2.82), (.05, -2.80), (.045, -2.765), (.012, -2.74), (0, -2.72)])
    capital = lambda G, ny: s.marble(G, ny, .12)  # noqa: E731
    # the long fields hold a framed panel, let in twice
    fields = [i for i, _ in enumerate(pier(0)) if i in (7, 17)] if s.fine else []
    a = pier(0)
    for i in range(len(a)):
        p0, p1 = a[i], a[(i + 1) % len(a)]
        if i not in fields:
            wall(s, p0, p1, -2.72, -.94)
            continue
        half = np.hypot(*(p1 - p0)) / 2
        mid, u = (p0 + p1) / 2, (p1 - p0) / (2 * half)
        n = A([0, 0, np.sign(mid[1])])
        o = A([mid[0], 0, mid[1]])
        U = A([u[0], 0, u[1]])
        frame(s, o, U, n, (half, -2.72, -.94), (1.62, -2.47, -1.20), 0, 0)
        frame(s, o, U, n, (1.62, -2.47, -1.20), (1.62, -2.47, -1.20), 0, .030)
        frame(s, o, U, n, (1.62, -2.47, -1.20), (1.52, -2.37, -1.30), .030, .030)
        frame(s, o, U, n, (1.52, -2.37, -1.30), (1.52, -2.37, -1.30), .030, .055)
        patch(s, o - n * .055, U, -1.52, 1.52, -2.37, -1.30)
        letters(s, o - n * .052, U, n, n[2] > 0)
    # mouldings under the piers' leaves, then the cornice that carries over them
    s.ring(pier, [(0, -.94), (.018, -.935), (.018, -.915), (.004, -.91), (.004, -.76), (.02, -.74)], capital)
    s.ring(box_plan(2.42, .99), [(-.055, -.745), (.05, -.74), (.06, -.69), (.085, -.665), (.09, -.63), (.215, -.625), (.225, -.60), (.225, -.52), (.255, -.50), (.262, -.475)], capital)
    roof = lambda G, ny: BLOCK + (SOOT - BLOCK) * (.25 + .5 * noise(G[..., 0] * 3 + 40, G[..., 2] * 3 + 40))[..., None]  # noqa: E731
    s.ring(box_plan(2.42, .99), [(.262, -.475), (.275, -.47), (.275, -.445), (-.44, -.42)], roof)

    def bronze(G, ny):  # the dark block under the slab, streaked green
        q = step(.40, .75, noise((G[..., 0] + G[..., 2]) * 5 + 50, G[..., 1] * 1.5 + 50))
        return BLOCK + (COPPERD - BLOCK) * (q * step(-.45, -.17, G[..., 1]) * .8)[..., None]

    def slab(G, ny):
        q = step(.35, .8, noise((G[..., 0] + G[..., 2]) * 6 + 50, G[..., 1] * 2 + 50))
        return COPPER + (COPPERD - COPPER) * (q * .45)[..., None]
    s.ring(box_plan(1.98, .72), [(0, -.46), (0, -.175), (-.02, -.165), (-.165, -.165)], bronze)
    s.ring(box_plan(1.815, .60), [(0, -.18), (0, -.035), (-.03, 0)], slab)
    n, k = (28, 10) if s.fine else (2, 2)
    G = np.stack(np.meshgrid(np.linspace(-1.785, 1.785, n), [0.0], np.linspace(.57, -.57, k), indexing="ij"), -1)[:, 0].transpose(1, 0, 2)
    near_feet = step(.6, .2, np.min([np.hypot(G[..., 0] - x, G[..., 2] - z) for x, z in ((.78, -.25), (-.96, .25), (-.12, -.24), (-1.5, 0))], 0))
    c = COPPER + (COPPERD * .7 - COPPER) * (near_feet * .75 + .25 * noise(G[..., 0] * 4 + 50, G[..., 2] * 4 + 50))[..., None]
    s.sheet(G, c, light=.10)

    # gilding: a leaf on every pier's face, a band of leaves over it, a wreath with ribbons at the ends
    X, Z = A([1.0, 0, 0]), A([0, 0, 1.0])
    for sx in (1, -1):
        for sz in (1, -1):
            leaf(s, A([sx * (2.40 - w / 2), 0, sz * .97]), X * sz, Z * sz, -2.22, -1.17, .115)
            leaf(s, A([sx * 2.40, 0, sz * (.97 - w / 2)]), -Z * sx, X * sx, -2.34, -1.17, .115)
            for a0, a1, m in ((A([sx * (2.40 - w), 0, sz * .975]), A([sx * 2.405, 0, sz * .975]), Z * sz), (A([sx * 2.405, 0, sz * (.97 - w)]), A([sx * 2.405, 0, sz * .975]), X * sx)):
                if np.cross(UP, m) @ (a1 - a0) < 0:
                    a0, a1 = a1, a0
                acanthus(s, a0, a1, m, -.905, -.765)
        o = A([sx * (2.40 - back + .02), -1.40, 0])
        t = np.linspace(0, 2 * np.pi, 41 if s.fine else 9)
        torus(s, o + np.outer(np.sin(t) * .175, Z) + np.outer(np.cos(t) * .195, UP), .036, GOLD, k=8 if s.fine else 4, bumps=22 if s.fine else 0, up=X, close=True)
        x = np.linspace(-1, 1, 33 if s.fine else 3)
        torus(s, o + np.outer(x * .43, Z) + np.outer(-.225 + .016 * np.sin(x * 8), UP), .030 * (1.05 - .55 * np.abs(x)), GOLD, k=7 if s.fine else 3, bumps=16 if s.fine else 0, up=X)
    if s.fine:
        joints(s)


def patch(s, o, U, x0, x1, y0, y1, dirt=0.0):
    if x1 - x0 < 1e-6 or y1 - y0 < 1e-6:
        return
    cell = .16 if s.fine else 9
    x, y = np.linspace(x0, x1, max(2, int((x1 - x0) / cell) + 1)), np.linspace(y0, y1, max(2, int((y1 - y0) / cell) + 1))[:, None]
    G = o + x[:, None] * U + (y[..., None] * UP) + 0
    s.sheet(G, s.marble(G, 0, dirt), light=s.lamp(G))


def wall(s, p0, p1, y0, y1):
    L = np.hypot(*(p1 - p0))
    patch(s, A([p0[0], 0, p0[1]]), A([p1[0] - p0[0], 0, p1[1] - p0[1]]) / L, 0, L, y0, y1)


def frame(s, o, U, n, big, small, d0, d1):
    """The surface between two rectangles (half width, foot, top) that lie d0 and d1 behind the face: level or a reveal."""
    if d0 == d1:
        (a, y0, y1), (b, v0, v1) = big, small
        q = o - n * d0
        patch(s, q, U, -a, -b, y0, y1)
        patch(s, q, U, b, a, y0, y1)
        patch(s, q, U, -b, b, y0, v0)
        patch(s, q, U, -b, b, v1, y1)
        return
    a, y0, y1 = big
    c = [o - U * a + UP * y0, o + U * a + UP * y0, o + U * a + UP * y1, o - U * a + UP * y1]
    for i, dark in enumerate((.95, .75, .35, .75)):  # foot, right, top, left: the reveal under the top lies in shade
        p, q = c[i], c[(i + 1) % 4]
        G = A([[p - n * d0, q - n * d0], [p - n * d1, q - n * d1]])
        s.sheet(G, MARBLE * dark, light=.06 * dark)


def letters(s, o, U, n, readable):
    if readable:
        for line, (width, foot) in zip(RIGHT, LINES):
            q, L = text(line)
            k = width / L
            put(s, o, U, q * [k, .108] + [-width / 2, foot])
        return
    # the left side: only gilded remains of four lines can be made out in the photographs, so nothing is made up here
    rng = np.random.default_rng(1831)
    for half, foot in ((.82, -1.62), (.24, -1.80), (.70, -1.98), (.42, -2.16)):
        x, out = -half, []
        while x < half:
            for _ in range(rng.integers(1, 3)):
                y, h, lean = rng.random() * .03, .03 + .06 * rng.random(), rng.normal(0, .012)
                out.append([(x, foot + y), (x + .009, foot + y), (x + .009 + lean, foot + y + h), (x + lean, foot + y + h)])
                x += .018 + .02 * rng.random()
            x += .035 + .03 * rng.random()
        put(s, o, U, A(out), .55)


def put(s, o, U, q, worn=1.0):
    P = o + q[..., :1] * U + q[..., 1:] * UP
    s.add(P[:, [0, 1, 2, 0, 2, 3]], GOLDD + (GOLD - GOLDD) * worn * .8, GILT, .10)


def joints(s):
    """The seams between the blocks, as dark lines a hair before the stone."""
    rows = [(2.72, 1.27, GROUND - TOP, -3.57, (-1.95, -.95, .1, 1.05, 1.95), (-.55, .35)), (2.60, 1.15, -3.55, -3.14, (-2.2, -1.35, -.35, .6, 1.5), (-.25, .62)),
            (2.44, 1.01, -3.12, -2.85, (-1.45, -.55, .35, 1.25), (0,))]
    for a, b, y0, y1, xs, zs in rows:
        for x in xs:
            for sz in (1, -1):
                bar(s, A([x + .13 * sz, 0, sz * b]), A([sz, 0, 0]), A([0, 0, sz]), y0, y1)
        for z in zs:
            for sx in (1, -1):
                bar(s, A([sx * a, 0, z * sx]), A([0, 0, -sx]), A([sx, 0, 0]), y0, y1)
    for y, a, b in ((-3.548, 2.602, 1.152), (-3.118, 2.502, 1.072)):
        s.ring(box_plan(a, b), [(0, y), (0, y + .012)], lambda G, ny: np.broadcast_to(JOINT, G.shape))
    for sz in (1, -1):  # upright seams of the long fields
        for x, y0, y1 in ((-.65, -1.17, -.95), (.62, -1.17, -.95), (-1.0, -2.72, -2.49), (.25, -2.72, -2.49)):
            bar(s, A([x, 0, sz * .915]), A([sz, 0, 0]), A([0, 0, sz]), y0, y1, .004)
        bar(s, A([0, 0, sz * .860]), A([sz, 0, 0]), A([0, 0, sz]), -2.37, -1.30, .004)


def bar(s, o, u, n, y0, y1, w=.006):
    p = o + n * .002
    s.sheet(A([[p - u * w + UP * y0, p + u * w + UP * y0], [p - u * w * .7 + UP * y1, p + u * w * .7 + UP * y1]]), JOINT, light=.05)


TIP = [(.031, 0), (.033, .020), (.024, .060), (.011, .075), (.024, .125), (.017, .170), (.001, .235)]


def railing(s):
    g = GROUND
    for i, (a, b) in enumerate(zip(RING, RING[1:] + RING[:1])):
        a, b = A([a[0], 0, a[1]]), A([b[0], 0, b[1]])
        L, bays = np.linalg.norm(b - a), 5 if i % 2 == 0 else 4
        d = (b - a) / L
        for y in (g + .13, g + 1.20):
            torus(s, [a + UP * y, b + UP * y], .021, IRON, WARM, .02, 4, world=True)
        if not s.fine:  # far away the row of gilded tips is a fine line
            torus(s, [a + UP * (g + 1.33), b + UP * (g + 1.33)], .016, GOLDD + (GOLD - GOLDD) * .3, WARM, .05, 3, world=True)
        # the kerb inside
        inside = np.cross(UP, d) * (1 if np.cross(UP, d) @ (A([Q[0], 0, Q[1]]) - a) > 0 else -1)
        for y0, y1, p, q in ((g - .1, g + .085, .10, .10), (g + .085, g + .085, .10, .40), (g + .085, g - .1, .40, .40)):
            k = max(2, int(L / 1.2)) if s.fine else 2
            u = np.linspace(.02, .98, k)[:, None]
            G = np.stack([a + (b - a) * u + inside * p + UP * y0, a + (b - a) * u + inside * q + UP * y1])
            c = MARBLE * (.55 + .25 * hashes(np.arange(k) * 1.0, np.full(k, i * 1.0)))[None, :, None]
            if np.cross(G[0, 1] - G[0, 0], G[1, 0] - G[0, 0]) @ (UP if p != q else inside * (1 if p == .40 else -1)) < 0:
                G, c = G[:, ::-1], c[:, ::-1]
            s.sheet(G, np.broadcast_to(c, G.shape), light=.03, world=True)
        for j in range(bays):
            p0, p1 = a + (b - a) * j / bays, a + (b - a) * (j + 1) / bays
            post(s, p0 + UP * g)
            n = int(round(L / bays / .16)) if s.fine else 0
            for k in range(1, n):
                p = p0 + (p1 - p0) * k / n + UP * g
                lathe(s, p, [(.0165, .02), (.0165, 1.215)], 4, IRON, light=.02)
                lathe(s, p + UP * 1.215, TIP, 4, A([[GOLDD + (GOLD - GOLDD) * v] * 4 for v in (.4, .9, .9, .0, .9, 1, 1)]), GILT, .035)
    if s.fine:  # two small floodlights in every corner
        mid = A([Q[0], g, Q[1]])
        for c in RING:
            c = A([c[0], g, c[1]])
            v = (mid - c) / np.linalg.norm(mid - c)
            w = np.cross(UP, v)
            for y in (.32, .78):
                o, r = c + v * .42 + UP * y, []
                for f, h in ((0, .075), (.17, .115)):
                    r.append(A([o + v * f + w * x * h + UP * (z * h * .8 + f * .5) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]))
                s.sheet(A(r)[:, ::-1] if np.cross(r[0][1] - r[0][0], v) @ (o - UP * 9 - o) > 0 else A(r), IRON * .5, world=True, close=True)
                lens = r[1] if np.cross(r[1][1] - r[1][0], r[1][2] - r[1][0]) @ v > 0 else r[1][::-1]
                s.add(lens[[0, 1, 2, 0, 2, 3]], A([.5, .5, .47]), light=.95, world=True)


def post(s, p):
    """A bundle of rods with crossed gilded bands under a crown of leaves."""
    k = 16 if s.fine else 5
    lathe(s, p, [(.074, 0), (.074, .05), (.062, .06), (.062, 1.18)], k, IRON, light=.02, wave=(lambda th: .90 + .13 * np.abs(np.sin(th * 4))) if s.fine else None)
    lathe(s, p + UP * 1.17, [(.066, 0), (.076, .02), (.080, .10), (.070, .13), (.082, .15), (.066, .165)], 12 if s.fine else 5, A([[GOLDD + (GOLD - GOLDD) * v] * (12 if s.fine else 5) for v in (.3, .7, 1, .2, 1, .3)]), GILT, .035)
    if not s.fine:
        lathe(s, p + UP * 1.33, [(.066, 0), (.05, .16)], 5, GOLD, GILT, .035)
        return
    for i in range(8):
        a = i * np.pi / 4
        lathe(s, p + UP * 1.325 + A([math.sin(a), 0, math.cos(a)]) * .050, [(.013, 0), (.026, .06), (.001, .185)], 4, A([[GOLDD + (GOLD - GOLDD) * v] * 4 for v in (.1, .8, 1)]), GILT, .035)
    for y in (.12, .30, .86, 1.12):
        lathe(s, p + UP * y, [(.069, .002), (.069, .026)], 10, GOLD * .85, GILT, .05)
    for y0, y1 in ((.145, .30), (.885, 1.12)):
        for turn in (1, -1):
            for start in (0, np.pi):
                t = np.linspace(0, np.pi, 5)
                q = lambda dy: A([p + A([math.sin(start + turn * v) * .069, y0 + (y1 - y0) * v / np.pi + dy, math.cos(start + turn * v) * .069]) for v in t])  # noqa: E731, B023
                G = np.stack([q(-.013), q(.013)])
                s.sheet(G if turn > 0 else G[:, ::-1], GOLD * .85, GILT, .05, world=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--blender", default="blender")
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks")
    ap.add_argument("--keep", type=Path, help="folder with bronze-near.npz and bronze-far.npz: used if there, written if not")
    o = ap.parse_args()
    keep = o.keep or Path(tempfile.mkdtemp())
    for level, name in (("far", "jan-wellem.glb"), ("near", "jan-wellem-near.glb")):
        form = keep / f"bronze-{level}.npz"
        if not form.exists():
            subprocess.run([o.blender, "-b", "--python-exit-code", "3", "--python", str(Path(__file__).with_name("jan_wellem_form.py")), "--", str(form), level], check=True)
        m = Mesh(level == "far")
        m.group, m.eave, m.base = "monument", 60.0, GROUND
        s = Stone(m, level == "near")
        d = np.load(form)
        s.add(d["P"], np.clip(d["C"] * VERDIGRIS, 0, 1), WARM, d["L"] * BRONZE_NIGHT, d["N"])
        bronze = len(d["P"])
        plinth(s)
        base = sum(len(x[0]) for v in m.b.values() for x in v) - bronze
        railing(s)
        total = write_glb(o.out / name, m, ANCHOR, {"glass": MATS["glass"]})
        print(name, total, "bronze", bronze, "plinth", base, (o.out / name).stat().st_size, "bytes")
        if o.keep:
            P, N, C = (np.concatenate([x[i] for x in m.b[("monument", "glass")]]) for i in (0, 1, 3))
            f = lambda v: np.stack([v @ T, v @ UP, v @ R], -1)  # noqa: E731
            np.savez_compressed(keep / f"bronze-all-{level}.npz", P=f(P - A([Q[0], TOP, Q[1]])), N=f(N), C=np.asarray(C).reshape(-1, 3, 3))


if __name__ == "__main__":
    main()
