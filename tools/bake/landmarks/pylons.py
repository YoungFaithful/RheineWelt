"""Shared by the two cable-stayed bridges over the Rhine: tapered steel pylon, straight cables and their anchors on the deck.
The decks, piers and railings belong to tools/bake/bridges.py; here stands only what rises above them."""
import numpy as np
from city import RED, ball
from geom import Frame, box, lin, shade, tube
from shapely.geometry import Polygon


def pylon(cx, f, y0, y1, along, across, col, far, lamp=True):
    """Pylon in frame f (origin at its middle, first axis along the bridge). along, across: half sizes at the foot and at the top."""
    m = cx.m
    ring = lambda y, k: f(np.array([-1, 1, 1, -1]) * along[k], y, np.array([1, 1, -1, -1]) * across[k])  # noqa: E731
    n = 1 if far else 12
    y = np.linspace(y0, y1, n + 1)
    lo, hi = ring(y0, 0), ring(y1, 1)
    at = lambda v: lo + (hi - lo) * (v - y0) / (y1 - y0)  # noqa: E731
    for i in range(n):
        a, b = at(y[i]), at(y[i + 1])
        for k in range(4):
            j = (k + 1) % 4
            m.add("trim", [a[k], a[j], b[j], a[k], b[j], b[k]], shade(col, (1, .82)[k % 2] * (1 if i % 2 else .97)))
    m.add("trim", [hi[0], hi[1], hi[2], hi[0], hi[2], hi[3]], shade(col, .7))
    if lamp:
        ball(m, f(0, y1 + .9, 0), .7 if far else .3, lin("#8C3B30"), RED, 7.9, 6, 3)
        tube(m, "trim", [f(0, y1, 0), f(0, y1 + .9, 0)], .08, col, 4, caps=False)
    cx.solid(Polygon([p[[0, 2]] for p in lo]), y0, y1, top=False)  # no floor up there: the road reads its deck from the topmost one


def cables(cx, f, n, levels, col, far, pair=.0, r=.11):
    """levels: (distance along the bridge, height on the deck, height on the pylon). n: offset of the cable plane."""
    m = cx.m
    for d, yd, yp in levels:
        for s in (0,) if far or not pair else (-pair, pair):
            tube(m, "trim", [f(0, yp, n + s), f(d, yd, n + s)], r * 1.8 if far else r, col, 3 if far else 6, caps=False)
        if not far:
            k = np.sign(d)
            box(m, "trim", f, min(d - k * 2.6, d + k * .5), max(d - k * 2.6, d + k * .5), yd - .6, yd + .35, n - pair - .22, n + pair + .22, shade(col, .8), "flrbt")
            box(m, "trim", f, -1.2, 1.2, yp - .5, yp + .5, n - pair - .2, n + pair + .2, shade(col, .8), "flrbtd")


def frame(p, u):
    return Frame((p[0], 0, p[1]), (u[0], 0, u[1]))
