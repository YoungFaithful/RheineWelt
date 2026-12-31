# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""What makes the west gatehouse of Schloss Benrath a museum shop (switch `palaceShop`): the glazed door stands open, a rack of
cards and a table of books before it, a folding board, two clipped trees in green tubs. Invented; no real name, picture or text.

  uv run tools/bake/landmarks/palace_shop.py --world W [--out public/models/landmarks/schloss-shop.glb]"""
import argparse
from pathlib import Path

import numpy as np
from build import MATS, ground_fn
from geom import Frame, Mesh, box, lin, shade, tube, write_glb
from schloss import ANCHOR, L2, W, tub

ROOT = Path(__file__).resolve().parents[3]
IRON, PAPER, WOOD, SLATE = lin("#3A3D40"), lin("#E9E3D3"), lin("#8A6B4A"), lin("#22282A")
COVERS = [lin(c) for c in ("#A8473D", "#2F5F7F", "#D9B65A", "#5E7F56", "#E4DCC8", "#7C5A7A", "#C97B4A", "#365048", "#C9A8A0")]
rng = np.random.default_rng(41)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks/schloss-shop.glb")
    o = ap.parse_args()
    grids = {}

    def tile(i, j):
        if (i, j) not in grids:
            grids[i, j] = np.fromfile(o.world / f"tiles/{i}_{j}/height.bin", "<f4").reshape(251, 251)
        return grids[i, j]
    ground = ground_fn(tile)
    m = Mesh()
    m.group, m.eave, m.base = "shop", 60.0, 30.0
    # place and direction of the house: schloss.py `build_west_gatehouse`
    p = L2((221.27, -991.93))
    c = W((-p[0], p[1]))
    a = np.radians(2 * 1.97 - 1.55)
    n = np.array([np.cos(a), np.sin(a)])
    t = np.array([n[1], -n[0]])
    front = c + n * 5.975
    at = lambda s, d: front + t * s + n * d  # noqa: E731  s along the front, d before it

    def frame(s, d, turn=0.0):
        q = at(s, d)
        k = np.array([np.cos(turn) * t[0] + np.sin(turn) * n[0], np.cos(turn) * t[1] + np.sin(turn) * n[1]])
        return Frame((q[0], ground(*q), q[1]), (k[0], 0, k[1]))
    floor = 41.55
    # two leaves of the glazed door, folded back before the pilasters
    for s in (-1, 1):
        q = at(s * 1.40, 0.03)
        k = n * 0.94 + t * s * 0.34
        f = Frame((q[0], floor, q[1]), (k[0], 0, k[1]))
        for x0, x1, y0, y1 in ((0, 0.055, 0, 2.62), (0.625, 0.68, 0, 2.62), (0, 0.68, 0, 0.16), (0, 0.68, 2.56, 2.62), (0, 0.68, 1.02, 1.07), (0, 0.68, 1.78, 1.82)):
            box(m, "trim", f, x0, x1, y0, y1, -0.022, 0.022, IRON, "flrbtd")
        tube(m, "trim", [f(0.6, 0.95, 0.05), f(0.6, 1.35, 0.05)], 0.012, lin("#B9BEC2"), 6)
    # towards the avenue: a white double door with a stone frame and a step, over the closed middle window of the model
    e = c - n * 5.975
    f = Frame((e[0], floor, e[1]), (-t[0], 0, -t[1]))
    out = 1 if (f(0, 0, 1) - f(0, 0, 0))[[0, 2]] @ -n > 0 else -1
    b = lambda s0, s1, y0, y1, d0, d1, col, faces="flrbtd": box(m, "trim", f, s0, s1, y0, y1, *sorted((out * d0, out * d1)), col, faces)  # noqa: E731
    frame_, white = lin("#A5A294"), lin("#D9D8D0")
    for s0, s1, y0, y1 in ((-1.12, -0.86, -0.3, 3.3), (0.86, 1.12, -0.3, 3.3), (-1.12, 1.12, 3.02, 3.3)):
        b(s0, s1, y0, y1, 0, 0.27, frame_)
    b(-1.24, 1.24, 3.3, 3.42, 0, 0.36, shade(frame_, 1.08))
    b(-1.3, 1.3, -0.3, 0.08, 0, 0.62, shade(frame_, 0.8))
    for s0, s1 in ((-0.86, -0.008), (0.008, 0.86)):
        b(s0, s1, 0.08, 3.02, 0, 0.17, white)
        for y0, y1 in ((0.22, 0.85), (1.0, 2.1), (2.25, 2.88)):  # panels: a dark joint round a raised field
            b(s0 + 0.11, s1 - 0.11, y0, y1, 0.17, 0.173, shade(white, 0.42))
            b(s0 + 0.13, s1 - 0.13, y0 + 0.02, y1 - 0.02, 0.17, 0.192, white)
    tube(m, "trim", [f(0.07, 1.05, out * 0.24), f(0.2, 1.05, out * 0.24)], 0.012, IRON, 6)
    # mat
    f = frame(0, 0.55)
    box(m, "trim", f, -0.9, 0.9, 0.0, 0.03, -0.4, 0.4, lin("#4A4038"), "flrbt")
    # table with books in rows and piles
    f = frame(2.75, 1.0)
    for x in (-0.72, 0.72):
        for y in (-0.3, 0.3):
            box(m, "trim", f, x - 0.03, x + 0.03, 0, 0.72, y - 0.03, y + 0.03, WOOD, "flrb")
    box(m, "trim", f, -0.8, 0.8, 0.72, 0.76, -0.38, 0.38, WOOD, "flrbtd")
    box(m, "trim", f, -0.76, 0.76, 0.2, 0.23, -0.33, 0.33, shade(WOOD, 0.8), "flrbtd")
    for x in np.arange(-0.70, 0.62, 0.225):
        for y in (-0.19, 0.14):
            h = 0.76 + 0.022 * rng.integers(1, 6)
            col = COVERS[rng.integers(len(COVERS))]
            w, d = rng.uniform(0.08, 0.095), rng.uniform(0.115, 0.13)
            box(m, "trim", f, x, x + 2 * w, 0.76, h, y - d, y + d, PAPER, "flrb")
            box(m, "trim", f, x - 0.002, x + 2 * w + 0.002, h, h + 0.006, y - d - 0.002, y + d + 0.002, col, "flrbt")
            box(m, "trim", f, x + 0.03, x + 2 * w - 0.03, h + 0.006, h + 0.0075, y - 0.02, y + d * 0.7, shade(PAPER, 0.9), "t")
    # rack that turns, four sides of cards
    q = at(-2.75, 1.05)
    y = ground(*q)
    tube(m, "trim", [(q[0], y, q[1]), (q[0], y + 1.78, q[1])], 0.018, IRON, 8)
    for k in range(3):
        b = k * 2 * np.pi / 3
        tube(m, "trim", [(q[0], y + 0.1, q[1]), (q[0] + 0.33 * np.cos(b), y + 0.02, q[1] + 0.33 * np.sin(b))], 0.014, IRON, 6)
    for k in range(4):
        b = 0.35 + k * np.pi / 2
        f = Frame((q[0] - np.sin(b) * 0.17, y, q[1] + np.cos(b) * 0.17), (np.cos(b), 0, np.sin(b)))
        side = 1 if (f(0, 0, 1) - f(0, 0, 0))[[0, 2]] @ np.array([-np.sin(b), np.cos(b)]) > 0 else -1
        for r in range(6):
            h = 0.42 + r * 0.22
            box(m, "trim", f, -0.17, 0.17, h - 0.012, h, *sorted((0, side * 0.04)), IRON, "flrbtd")
            for x in (-0.155, 0.01):
                box(m, "trim", f, x, x + 0.145, h, h + 0.105 + 0.09 * (r % 2), *sorted((side * 0.012, side * 0.02)), COVERS[rng.integers(len(COVERS))], "flrbtd")
    # folding board: slate in a wooden frame, a few chalk strokes
    q = at(-1.9, 3.1)
    y = ground(*q)
    for s in (-1, 1):
        k = t * np.cos(0.5) + n * np.sin(0.5)
        g = np.array([-k[1], k[0]])
        P = lambda u, h: np.array([q[0] + k[0] * u + g[0] * s * (0.26 - 0.25 * h), y + h * 1.02, q[1] + k[1] * u + g[1] * s * (0.26 - 0.25 * h)])  # noqa: B023, E731

        def plate(u0, u1, h0, h1, col, out):
            V = [P(u0, h0), P(u1, h0), P(u1, h1), P(u0, h1)]
            V = [v + np.array([g[0], 0.24, g[1]]) * out * np.array([s, 1, s]) for v in V]  # noqa: B023
            T = np.array([[V[0], V[1], V[2]], [V[0], V[2], V[3]]])
            m.add("trim", T, col)
            m.add("trim", T[:, ::-1], col)
        plate(-0.31, 0.31, 0.03, 1.0, WOOD, 0.0)
        plate(-0.26, 0.26, 0.16, 0.95, SLATE, 0.006)
        for h, w in ((0.84, 0.17), (0.70, 0.21), (0.62, 0.15), (0.54, 0.19), (0.34, 0.12)):
            plate(-w, w * rng.uniform(0.6, 1.0), h, h + (0.045 if h > 0.8 else 0.018), PAPER if h != 0.34 else COVERS[2], 0.01)

    class Stand:  # what schloss.py `tub` asks for
        def __init__(self):
            self.m = m

        def ground(self, x, z):
            return ground(x, z)

        def solid(self, *_):
            pass
    for s in (-4.9, 4.9):
        tub(Stand(), at(s, 1.1), 0.9)
    o.out.parent.mkdir(parents=True, exist_ok=True)
    print(o.out.name, write_glb(o.out, m, ANCHOR, {k[1]: MATS[k[1]] for k in m.b}), o.out.stat().st_size, "bytes", "ground", round(ground(*at(0, 1)), 2))


if __name__ == "__main__":
    main()
