# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "pillow"]
# ///
"""Graffiti, drawn from nothing: letters of our own strokes, invented and silly words, no names of real writers or crews, no signs of any group.

    uv run tools/bake/motorway/weeds/atlas.py [folder for a look at it in colour]

Writes public/textures/graffiti/graffiti.webp (two channels, colours come with each copy) and graffiti.json (its cells).
Red = how much paint covers the wall. Green = which paint: 0 outline, 0.25 to 0.75 the filling from its foot to its head, 1 highlight.
"""
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from scipy import ndimage as ndi
from shapely import affinity

W, H, UP = 1024, 512, 3  # the picture; drawn three times as large
OUT = Path(__file__).resolve().parents[4] / "public/textures/graffiti"


def arc(cx, cy, rx, ry, a, b, n=14):
    t = np.radians(np.linspace(a, b, n))
    return list(zip(cx + rx * np.cos(t), cy + ry * np.sin(t)))


# strokes in a box 0..w across, 0..1 up
LETTERS = {
    "A": (0.8, [[(0, 0), (0.4, 1), (0.8, 0)], [(0.12, 0.34), (0.7, 0.34)]]),
    "B": (0.68, [[(0.05, 0), (0.05, 1), (0.4, 1)] + arc(0.4, 0.77, 0.24, 0.23, 90, -90) + [(0.1, 0.54), (0.4, 0.54)] + arc(0.4, 0.27, 0.28, 0.27, 90, -90) + [(0.05, 0)]]),
    "D": (0.72, [[(0.05, 0), (0.05, 1), (0.3, 1)] + arc(0.3, 0.5, 0.42, 0.5, 90, -90) + [(0.05, 0)]]),
    "E": (0.6, [[(0.6, 1), (0.05, 1), (0.05, 0), (0.6, 0)], [(0.05, 0.52), (0.5, 0.52)]]),
    "F": (0.58, [[(0.6, 1), (0.05, 1), (0.05, 0)], [(0.05, 0.52), (0.48, 0.52)]]),
    "G": (0.76, [arc(0.4, 0.5, 0.38, 0.5, 50, 320, 20) + [(0.72, 0.45), (0.42, 0.45)]]),
    "H": (0.72, [[(0.05, 1), (0.05, 0)], [(0.67, 1), (0.67, 0)], [(0.05, 0.5), (0.67, 0.52)]]),
    "I": (0.16, [[(0.08, 0), (0.08, 1)]]),
    "K": (0.7, [[(0.05, 1), (0.05, 0)], [(0.66, 1), (0.08, 0.45), (0.7, 0)]]),
    "L": (0.56, [[(0.05, 1), (0.05, 0), (0.56, 0)]]),
    "M": (0.92, [[(0.02, 0), (0.1, 1), (0.46, 0.35), (0.82, 1), (0.9, 0)]]),
    "N": (0.74, [[(0.05, 0), (0.05, 1), (0.68, 0), (0.68, 1)]]),
    "O": (0.8, [arc(0.4, 0.5, 0.38, 0.5, 90, 450, 24)]),
    "P": (0.66, [[(0.05, 0), (0.05, 1), (0.36, 1)] + arc(0.36, 0.73, 0.28, 0.27, 90, -90) + [(0.05, 0.46)]]),
    "R": (0.72, [[(0.05, 0), (0.05, 1), (0.36, 1)] + arc(0.36, 0.75, 0.28, 0.25, 90, -90) + [(0.12, 0.5), (0.7, 0)]]),
    "S": (0.66, [arc(0.34, 0.76, 0.3, 0.24, 20, 235, 14) + arc(0.32, 0.26, 0.32, 0.26, 70, -150, 14)]),
    "T": (0.74, [[(0, 1), (0.74, 1)], [(0.37, 1), (0.37, 0)]]),
    "U": (0.72, [[(0.05, 1), (0.05, 0.35)] + arc(0.36, 0.34, 0.31, 0.34, 180, 360) + [(0.67, 1)]]),
    "W": (0.96, [[(0, 1), (0.22, 0), (0.48, 0.7), (0.74, 0), (0.96, 1)]]),
    "Z": (0.7, [[(0.02, 1), (0.68, 1), (0.02, 0), (0.7, 0)]]),
}


def smooth(p, n=60):
    p = np.asarray(p, float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    t = np.linspace(0, s[-1], n)
    q = np.stack([np.interp(t, s, p[:, k]) for k in (0, 1)], 1)
    e = q[[0, -1]].copy()
    q = ndi.gaussian_filter1d(q, n / 40, axis=0, mode="nearest")
    q[[0, -1]] = e
    return q


def write(word, r, gap, bounce, slant, turn, round_=True):
    """→ per letter its strokes as point lists; the word starts at 0 and stands on 0."""
    x, out = 0.0, []
    for ch in word:
        w, strokes = LETTERS[ch]
        sx, sy = r.uniform(0.9, 1.18), r.uniform(0.92, 1.1)
        a, dy = np.radians(r.normal(0, turn)), r.normal(0, bounce)
        L = []
        for s in strokes:
            p = smooth(s) if round_ else np.asarray(s, float)
            p = p * [sx, sy] + r.normal(0, 0.008, (len(p), 2)) * (0 if not round_ else 0.3)
            c = np.array([w * sx / 2, 0.5])
            p = (p - c) @ np.array([[np.cos(a), np.sin(a)], [-np.sin(a), np.cos(a)]]) + c
            L.append(np.stack([p[:, 0] + slant * p[:, 1] + x, p[:, 1] + dy], 1))
        out.append(L)
        x += w * sx + gap
    return out


class Cell:
    def __init__(self, w, h):
        self.w, self.h = w * UP, h * UP
        self.red, self.green = np.zeros((self.h, self.w)), np.zeros((self.h, self.w))

    def raster(self, g):
        """Coverage of a shape in cell pixels, soft at its edge like paint from a can."""
        from PIL import ImageDraw
        im = Image.new("L", (self.w, self.h))
        d = ImageDraw.Draw(im)
        for p in getattr(g, "geoms", [g]):
            if p.is_empty or p.geom_type != "Polygon":
                continue
            d.polygon([tuple(q) for q in p.exterior.coords], fill=255)
            for i in p.interiors:
                d.polygon([tuple(q) for q in i.coords], fill=0)
        return np.asarray(im, float) / 255

    def put(self, g, tone, soft=1.2, much=1.0):
        a = ndi.gaussian_filter(self.raster(g) if hasattr(g, "geom_type") else g, soft) * much
        self.green = self.green * (1 - a) + tone * a
        # colour also just outside the paint, so a blurred copy has no dark rim
        self.red = self.red + a - self.red * a

    def done(self):
        im = lambda a: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((self.w // UP, self.h // UP), Image.LANCZOS), float) / 255  # noqa: E731
        return im(self.red), im(self.green)


def fit(shapes, cell, margin):
    """Turns shapes (word units, up = up) into cell pixels, filling it. → (shapes, pixels per unit)"""
    x0, y0, x1, y1 = shapely.union_all(shapes).bounds
    k = min((cell.w - 2 * margin) / (x1 - x0), (cell.h - 2 * margin) / (y1 - y0))
    kx = min((cell.w - 2 * margin) / (x1 - x0), k * 1.25)
    ox, oy = (cell.w - kx * (x1 - x0)) / 2 - kx * x0, (cell.h + k * (y1 - y0)) / 2 + k * y0
    return [affinity.affine_transform(s, [kx, 0, 0, -k, ox, oy]) for s in shapes], k


def noise(shape, size, r):
    return ndi.zoom(r.random((shape[0] // size + 3, shape[1] // size + 3)), size, order=1)[:shape[0], :shape[1]]


def drips(cell, body, r, n, tone):
    x0, y0, x1, y1 = body.bounds
    for _ in range(n):
        x = r.uniform(x0, x1)
        hit = body.intersection(shapely.LineString([(x, y0), (x, y1)]))
        if hit.is_empty:
            continue
        y = hit.bounds[3] - 2
        end = min(cell.h - 6, y + r.uniform(0.08, 0.3) * cell.h)
        w = r.uniform(1.6, 3.2)
        cell.put(shapely.LineString([(x, y), (x, end)]).buffer(w).union(shapely.Point(x, end).buffer(w * 1.4)), tone, 0.8)


def tag(word, w, h, r):
    """One line from the wrist: thin, slanted, with a tail; the can spits and drips."""
    c = Cell(w, h)
    letters = write(word, r, r.uniform(-0.08, 0.04), 0.06, r.uniform(0.1, 0.35), 5)
    lines = [p for l in letters for p in l]
    x1 = max(p[:, 0].max() for p in lines)
    form = r.integers(3)
    if form == 0:  # a swing under the word
        t = np.linspace(0, 1, 40)
        lines.append(np.stack([x1 * (1.05 - 1.1 * t), -0.2 - 0.14 * np.sin(t * np.pi) + 0.1 * t], 1))
    elif form == 1:  # an arrow off the last letter
        a = np.array([[x1 - 0.1, 0.02], [x1 + 0.25, 0.1], [x1 + 0.6, 0.55]])
        lines += [smooth(a), np.array([[x1 + 0.32, 0.5], [x1 + 0.62, 0.58], [x1 + 0.62, 0.24]])]
    else:
        lines += [np.array([[-0.25, 1.12], [x1 + 0.3, 1.2]])] + [np.array([[x1 + 0.25 + 0.1 * k, 0.1], [x1 + 0.27 + 0.1 * k, 0.13]]) for k in range(3)]
    shapes, k = fit([shapely.LineString(p) for p in lines], c, 26)
    m = c.h * r.uniform(0.022, 0.034)
    body = shapely.union_all([s.buffer(m * r.uniform(0.85, 1.15)) for s in shapes])
    c.put(body, 0.5, 2.2)
    c.put(body.buffer(m * 1.3), 0.5, 6, 0.16)
    drips(c, body, r, 5, 0.5)
    return c.done()


def throwup(word, w, h, r):
    """Fat round letters that lie over one another, filled in a hurry."""
    c = Cell(w, h)
    letters = write(word, r, -0.02, 0.06, r.uniform(-0.05, 0.12), 7)
    fat = [shapely.union_all([shapely.LineString(p).buffer(0.2) for p in l]).buffer(0.09).buffer(-0.09) for l in letters]
    fat = [f.simplify(0.004) for f in fat]
    shapes, k = fit(fat, c, 22)
    line = c.h * 0.024
    c.put(shapely.union_all(shapes).buffer(line * 2.1), 1.0 if r.random() < 0.5 else 0.0, 2)
    streak = noise((c.h, c.w), 5, r) * 0.5 + 0.5 * ndi.gaussian_filter1d(r.random((c.h, c.w)), 26, axis=1) / 0.5
    for i in np.argsort(r.random(len(shapes))):
        c.put(shapes[i].buffer(line), 0.0, 1.6)
        a = c.raster(shapes[i]) * np.clip((streak - 0.33) * 9, 0.25, 1)  # not covered everywhere
        yy = np.linspace(0.75, 0.25, c.h)[:, None]
        c.put(a, yy, 1.4)
        x0, y0, x1, y1 = shapes[i].bounds
        # a gleam up on the left
        g = shapes[i].buffer(-line * 1.1).boundary.intersection(shapely.box(x0, y0, x0 + (x1 - x0) * 0.42, y0 + (y1 - y0) * 0.34))
        if not g.is_empty:
            c.put(shapely.union_all([g.buffer(line * 0.33)]), 1.0, 1)
    drips(c, shapely.union_all(shapes), r, 6, 0.0)
    return c.done()


def piece(word, w, h, r):
    """Letters with edges, a block behind them, a cloud, bars that run on."""
    c = Cell(w, h)
    letters = write(word, r, 0.16, 0.03, r.uniform(-0.08, 0.2), 4, False)
    fat = []
    for l in letters:
        g = shapely.union_all([shapely.LineString(p).buffer(0.17, cap_style="square", join_style="mitre", mitre_limit=2.2) for p in l])
        x0, y0, x1, y1 = g.bounds
        # one corner pulled out, one bar with an arrow
        a = np.array([[x1 - 0.1, y0 + 0.02], [x1 + 0.2, y0 - 0.12], [x1 - 0.02, y0 + 0.3]])
        fat.append(g.union(shapely.Polygon(a)) if r.random() < 0.6 else g)
    x1 = max(f.bounds[2] for f in fat)
    fat[-1] = fat[-1].union(shapely.Polygon([(x1 - 0.15, 0.36), (x1 + 0.2, 0.36), (x1 + 0.2, 0.2), (x1 + 0.55, 0.52), (x1 + 0.2, 0.84), (x1 + 0.2, 0.66), (x1 - 0.15, 0.66)]))
    n = len(fat)
    shapes, k = fit(fat + [shapely.box(-0.45, -0.35, x1 + 0.7, 1.35)], c, 10)
    shapes = shapes[:n]
    allof = shapely.union_all(shapes)
    x0, y0, x9, y1 = allof.bounds
    cloud = shapely.union_all([shapely.Point(r.uniform(x0, x9), r.uniform(y0 + 0.1 * c.h, y1)).buffer(r.uniform(0.13, 0.26) * c.h) for _ in range(34)])
    cloud = cloud.union(allof.buffer(0.05 * c.h)).intersection(shapely.box(8, 8, c.w - 8, c.h - 8))
    yy = np.linspace(0.42, 0.6, c.h)[:, None]
    c.put(c.raster(cloud), yy * 0 + 1.0, 4, 0.9)
    line, deep = c.h * 0.017, c.h * 0.055
    block = shapely.union_all([affinity.translate(allof, deep * t, deep * t) for t in np.linspace(0, 1, 9)])
    c.put(block.buffer(line), 0.0, 1.5)
    for s in shapes:
        c.put(s.buffer(line), 0.0, 1.2)
        a = c.raster(s.buffer(-line * 0.2))
        wave = noise((c.h, c.w), 40, r)
        c.put(a, 0.25 + 0.5 * np.clip(np.linspace(1.15, -0.15, c.h)[:, None] + (wave - 0.5) * 0.3, 0, 1), 1)
        e = s.buffer(-line * 1.6)
        lit = e.boundary.difference(affinity.translate(e, line * 1.2, line * 1.2).buffer(0.01))
        c.put(shapely.union_all([lit.buffer(line * 0.28)]) if not lit.is_empty else shapely.Point(-9, -9).buffer(1), 1.0, 0.8)
    return c.done()


def scrawl(form, w, h, r):
    """Small things: a face, a heart, a flower, a toadstool."""
    c = Cell(w, h)
    if form == "face":
        L = [arc(0.5, 0.5, 0.48, 0.46, 0, 370, 40), [(0.3, 0.6), (0.33, 0.72)], [(0.66, 0.6), (0.66, 0.73)], arc(0.5, 0.42, 0.25, 0.2, 200, 345), [(0.68, 0.3), (0.72, 0.18), (0.8, 0.2), (0.77, 0.36)]]
    elif form == "heart":
        t = np.linspace(0, 2 * np.pi, 50)
        L = [list(zip(0.5 + 0.5 * np.sin(t) ** 3, 0.55 + (13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t)) / 30))]
    elif form == "flower":
        t = np.linspace(0, 2 * np.pi, 70)
        k = 0.32 + 0.14 * np.cos(5 * t)
        L = [list(zip(0.5 + k * np.cos(t), 0.65 + k * np.sin(t))), arc(0.5, 0.65, 0.1, 0.1, 0, 370), [(0.5, 0.2), (0.52, -0.05), (0.47, -0.3)]]
    else:  # a toadstool
        L = [arc(0.5, 0.45, 0.5, 0.5, 0, 180, 24) + [(0, 0.45), (1, 0.45)], [(0.36, 0.45), (0.33, 0), (0.67, 0), (0.64, 0.45)], arc(0.35, 0.68, 0.07, 0.07, 0, 370), arc(0.65, 0.72, 0.09, 0.09, 0, 370)]
    shapes, k = fit([shapely.LineString(np.asarray(p) + r.normal(0, 0.006, (len(p), 2))) for p in L], c, 26)
    body = shapely.union_all([s.buffer(c.h * 0.03) for s in shapes])
    c.put(body, 0.5, 2)
    drips(c, body, r, 3, 0.5)
    return c.done()


def patch(w, h, r):
    """What the cleaners leave: a rectangle from the roller, with its lanes."""
    c = Cell(w, h)
    y = np.arange(c.h)[:, None]
    lanes = 5
    edge = np.repeat(r.uniform(6, 30, lanes * 2), 1)
    a = np.zeros((c.h, c.w))
    for k in range(lanes):
        a[int(8 + k * (c.h - 16) / lanes):int(8 + (k + 1) * (c.h - 16) / lanes) + 2, int(edge[k]):c.w - int(edge[k + lanes])] = 1
    a *= np.clip(0.86 + 0.5 * (noise(a.shape, 9, r) - 0.35), 0, 1)
    c.put(a, 0.5 + 0.18 * np.sin(y / c.h * lanes * 2 * np.pi) + (noise(a.shape, 30, r) - 0.5) * 0.2, 2)
    return c.done()


#                                      x    y    w    h
CELLS = [("piece", "MUFFE", 0, 0, 384, 144), ("piece", "ATSCH", 384, 0, 384, 144), ("throw", "WUMS", 768, 0, 256, 144),
         ("throw", "PLOPP", 0, 144, 288, 128), ("throw", "FUDEL", 288, 144, 288, 128), ("throw", "ZONK", 576, 144, 224, 128), ("throw", "BLOB", 800, 144, 224, 128),
         ("tag", "KNORZ", 0, 272, 192, 96), ("tag", "NULPE", 192, 272, 192, 96), ("tag", "WUSEL", 384, 272, 192, 96), ("tag", "GNARF", 576, 272, 192, 96), ("tag", "SCHMU", 768, 272, 256, 96),
         ("tag", "ZAPP", 0, 368, 160, 80), ("tag", "MURKS", 160, 368, 192, 80), ("tag", "OHA", 352, 368, 128, 80), ("tag", "TRALLA", 480, 368, 224, 80), ("tag", "DEPP", 704, 368, 160, 80), ("tag", "HUI", 864, 368, 160, 80),
         ("face", "", 0, 448, 64, 64), ("heart", "", 64, 448, 80, 64), ("flower", "", 144, 448, 64, 64), ("toadstool", "", 208, 448, 96, 64),
         ("patch", "a", 304, 448, 192, 64), ("patch", "b", 496, 448, 192, 64), ("throw", "UFF", 688, 448, 144, 64), ("throw", "ALTA", 832, 448, 192, 64)]
LETTERS["C"] = (0.7, [arc(0.42, 0.5, 0.4, 0.5, 45, 315, 20)])


def main():
    red, green, cells = np.zeros((H, W)), np.zeros((H, W)), []
    for kind, word, x, y, w, h in CELLS:
        r = np.random.default_rng(zlib.crc32(f"{kind}{word}".encode()))
        a, b = {"piece": piece, "throw": throwup, "tag": tag}[kind](word, w, h, r) if kind in ("piece", "throw", "tag") else patch(w, h, r) if kind == "patch" else scrawl(kind, w, h, r)
        # nothing bleeds over a cell's edge when it is made smaller
        a[:2], a[-2:], a[:, :2], a[:, -2:] = 0, 0, 0, 0
        red[y:y + h, x:x + w], green[y:y + h, x:x + w] = a, b
        cells.append({"kind": kind if kind in ("piece", "throw", "tag", "patch") else "scrawl", "at": [x, y, w, h]})
    OUT.mkdir(parents=True, exist_ok=True)
    im = np.stack([red, green, np.zeros((H, W))], 2)
    Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(OUT / "graffiti.webp", quality=88, method=6)
    (OUT / "graffiti.json").write_text(json.dumps({"size": [W, H], "cells": cells}))
    print((OUT / "graffiti.webp").stat().st_size, "bytes,", len(cells), "cells,", round(W * H * 2 * 4 / 3 / 1e6, 2), "MB on the graphics card")
    if len(sys.argv) > 1:
        show(red, green, Path(sys.argv[1]))


def show(red, green, folder):
    out = np.full((H, W, 3), [0.62, 0.61, 0.58])
    sets = [((0.05, 0.05, 0.07), (0.75, 0.12, 0.1), (0.98, 0.75, 0.15)), ((0.06, 0.05, 0.05), (0.72, 0.74, 0.76), (0.9, 0.91, 0.92)), ((0.1, 0.05, 0.2), (0.1, 0.35, 0.75), (0.35, 0.85, 0.85))]
    for n, (kind, _, x, y, w, h) in enumerate(CELLS):
        o, a, b = (np.array(v) for v in ((0.08,) * 3, (0.5,) * 3, (0.6,) * 3) if kind == "patch") if kind == "patch" else (np.array(v) for v in sets[n % 3])
        if kind not in ("piece", "throw", "patch"):
            a = b = o
        s = np.s_[y:y + h, x:x + w]
        t = green[s][..., None]
        fill = a + (b - a) * np.clip((t - 0.25) * 2, 0, 1)
        k1, k2 = np.clip(t / 0.22, 0, 1), np.clip((t - 0.78) / 0.2, 0, 1)
        col = o + (fill - o) * k1
        col = col + (0.95 - col) * k2
        out[s] = out[s] * (1 - red[s][..., None]) + col * red[s][..., None]
    folder.mkdir(parents=True, exist_ok=True)
    Image.fromarray((out * 255).astype(np.uint8)).save(folder / "atlas.png")


if __name__ == "__main__":
    main()
