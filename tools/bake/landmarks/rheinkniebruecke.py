"""Rheinkniebrücke (1969): the two free-standing steel pylons beside the deck with four parallel cables to each side. No deck."""
import numpy as np
from geom import box, lin
from pylons import cables, frame, pylon
from schloss import Ctx

U = np.array([.5757, .8177])  # along the bridge towards the town
V = np.array([-U[1], U[0]])
MID = np.array([-7253.3, -7909.1])  # between the pylons
ANCHOR = (float(MID[0]), 0.0, float(MID[1]))
STEEL = lin("#4A5A5C")
# distance from the pylons, height of the deck, height on the pylon: from the surface model
LEVELS = [(63, 46.6, 69), (126, 46.6, 90.5), (189, 46.6, 112), (253, 46.6, 133), (-48.75, 46.4, 69), (-97.5, 46.2, 90.5), (-146.25, 45.8, 112), (-195, 45.3, 133)]


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    cx.m.group, cx.m.eave, cx.m.base = "pylone", 142, 26
    for s in (-1, 1):
        f = frame(MID + V * s * 16.3, U)
        pylon(cx, f, 26, 141, (1.9, 1.35), (1.45, 1.1), STEEL, far)
        cables(cx, f, s * -.95 * float(np.sign(f.n @ np.array([V[0], 0, V[1]]))), LEVELS, STEEL, far, .22)
        if not far:
            box(cx.m, "stone", f, -4.2, 4.2, 25, 30.2, -3.4, 3.4, lin("#8D8A82"), "flrbt")
    return cx


NOTES = {"farDistance": 600, "skyline": True}
CREDITS = """Pylons and cables of the Rheinkniebrücke, state of 2005. Own model, built in code (tools/bake/landmarks/rheinkniebruecke.py).
Positions and heights: surface model nDOM50, terrain model DGM1, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Shape and colour after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/rheinkniebruecke/CREDITS.txt); no photo is part of the model.
"""
