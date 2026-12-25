"""Registry and shared helpers of the model files."""
import math
import numpy as np
from cells import CELLS, SIZE
from meshkit import lin

K = {}        # id -> fn(m, q), what it is, map tags, collision hint, placement
def model(id, what, tags, hint, place, far=True, **kw):
    def deco(fn): K[id] = dict(fn=fn, what=what, tags=tags, collision=hint, place=place, far=far, **kw); return fn
    return deco
def segment(*a, L, post, **k): return model(*a, length=L, post=post, **k)
cyl = lambda r, h: {"shape": "cylinder", "radius": r, "height": h}
box = lambda x, y, z, cx=0, cz=0: {"shape": "box", "size": [x, y, z], "center": [cx, y / 2, cz]}
none = {"shape": "none"}
DG, DG2, MG = "#2b4a3c", "#1e332b", "#48604f"         # lamp greens: head, cast iron, weathered mast (from photographs)
GAS, LED = "#ffe2ad", "#ffe9cc"
arc = lambda cy, cz, r, a0, a1, n: [(0, cy + r * math.sin(math.radians(t)), cz + r * math.cos(math.radians(t))) for t in np.linspace(a0, a1, n)]
circle = lambda r, n, cx=0, cy=0: [(cx + r * math.cos(t), cy + r * math.sin(t)) for t in np.arange(n) * 2 * math.pi / n]
def rrect(w, h, r, n=3, cx=0, cy=0):
    return [(cx + sx * (w / 2 - r) + r * math.cos(t), cy + sy * (h / 2 - r) + r * math.sin(t)) for sx, sy, a in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for t in np.radians(np.linspace(a, a + 90, n + 1))]
def tint(m, col, k): return np.clip(lin(col) * (1 + (m.rng.random() * 2 - 1) * k * 2), 0, 1)
def quad(m, mat, P, n, uv=None, col="#ffffff"):
    for k in (1, -1) if mat == "cutout" else (1,): m.add(mat, P, [np.array(n) * k] * 4, np.zeros((4, 2)) if uv is None else uv, [[0, 1, 2], [0, 2, 3]], col)   # cut-outs get a back
def cell_uv(tex, u0, u1, v0, v1):
    """fractions of an atlas cell, v from the bottom -> uv of a quad (left-bottom, right-bottom, right-top, left-top)"""
    x, y, w, h = CELLS[tex]; b = 3; X = lambda u: x + b + (w - 2 * b) * u; Y = lambda v: y + h - b - (h - 2 * b) * v
    return np.array([(X(u0), Y(v0)), (X(u1), Y(v0)), (X(u1), Y(v1)), (X(u0), Y(v1))]) / SIZE
def feet(m, q, r, h, seg=10, tex="paint", col="#ffffff", foot=-.03, cap=.01):
    m.lathe([(r, foot), (r, h), (0, h + cap)], seg if q else 4, tex, col)
