"""Oberkasseler Brücke (moved to its place in 1976): the one steel pylon in the middle of the deck, between the tracks, with four parallel
cables to each side, and the river pier under it. No deck."""
import numpy as np
from geom import lin, shade
from pylons import cables, frame, pylon
from schloss import Ctx
from shapely.geometry import Polygon

U = np.array([.99974, .02264])  # along the bridge towards the town
MID = np.array([-6885.6, -8950.3])
ANCHOR = (float(MID[0]), 0.0, float(MID[1]))
STEEL = lin("#8E9896")
# outline of the river pier in the building survey, which draws it up to the top of the pylon
PIER = np.array([(-6887.8, -8937.3), (-6890.4, -8940.3), (-6890.0, -8958.4), (-6886.4, -8963.5), (-6880.5, -8963.3), (-6877.1, -8958.4), (-6877.5, -8940.0), (-6880.2, -8937.2)])
LEVELS = [(50, 47.0, 71.5), (100, 46.8, 96), (151, 46.6, 120.3), (202, 46.2, 144.6), (-48, 46.6, 71.5), (-100, 45.9, 96), (-150.5, 45.0, 120.3), (-202, 44.0, 144.6)]


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    cx.m.group, cx.m.eave, cx.m.base = "pylon", 149, 24
    f = frame(MID, U)
    pylon(cx, f, 46.0, 147.6, (1.9, 1.5), (1.05, .95), STEEL, far)
    cables(cx, f, 0, LEVELS, STEEL, far, .3)
    mid = PIER.mean(0)
    lo, hi = PIER, mid + (PIER - mid) * .86
    pt = lambda q, y: np.array([q[0], y, q[1]])  # noqa: E731
    for i in range(len(PIER)):
        j = (i + 1) % len(PIER)
        a, b, c, d = pt(lo[i], 24), pt(lo[j], 24), pt(hi[j], 45.2), pt(hi[i], 45.2)
        out = np.array([*(lo[i] + lo[j]) / 2 - mid, 0])[[0, 2, 1]]
        if np.cross(b - a, c - a) @ out < 0:
            a, b, c, d = b, a, d, c
        cx.m.add("stone", [a, b, c, a, c, d], shade(lin("#9A968C"), 1 if i % 2 else .94))
    cx.solid(Polygon(lo), 24, 45.2, top=False)
    cx.replaced.append("DENW20AL0000HU5c")
    return cx


NOTES = {"farDistance": 600, "skyline": True}
CREDITS = """Pylon and cables of the Oberkasseler Brücke, state of 2005. Own model, built in code (tools/bake/landmarks/oberkasseler.py).
Positions and heights: surface model nDOM50, terrain model DGM1, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Shape and colour after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/oberkasseler-bruecke/CREDITS.txt); no photo is part of the model.
"""
