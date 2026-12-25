"""Düsseldorfer Schauspielhaus (1970), state of 2005: three curved, closed drums of white ribbed sheet with small square windows, floating
on columns over a recessed glazed foyer. The passage between the large and the small house is open."""
import numpy as np
from city import WARM, WHITE, lit, lit_parts, post
from geom import Frame, box, flat, lin, rect, shade
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ANCHOR = (-5760.0, 0.0, -8535.0)
# outer lines of the low band, the step behind it and the main body, from the building model (x, z from the anchor)
LOW = """-41.2,2.6 -40.9,5.3 -40.6,6.4 -40.1,7.7 -39.3,9.0 -38.7,9.8 -37.7,10.5 -36.7,14.8 -35.8,19.6 -35.6,26.1 -35.2,28.1 -34.8,29.4 -34.3,30.4 -33.3,31.5 -32.4,32.1 -31.2,32.6 -29.5,33.0 -27.9,33.2 -25.3,33.3 -22.3,33.2 -7.1,31.8 -5.8,31.9 -0.0,31.6 1.8,31.7 2.8,32.0 4.9,32.6 9.8,34.6 13.3,35.9 13.4,36.1 13.7,37.2 14.1,38.1 14.9,39.4 15.9,40.3 17.2,41.0 19.8,41.7 22.5,42.0 25.9,42.0 27.5,41.8 28.8,41.5 30.0,41.0 31.2,40.0 32.0,38.9 32.8,37.0 34.8,36.6 36.1,36.2 37.3,35.7 38.7,34.7 39.6,33.7 40.4,32.4 40.8,31.3 41.2,30.0 41.5,26.9 41.8,20.9 44.0,-17.7 43.9,-20.8 43.7,-22.4 43.4,-23.8 43.0,-24.7 42.4,-25.6 42.0,-26.2 41.0,-27.1 39.6,-27.9 37.6,-28.5 35.5,-28.7 33.6,-28.7 24.8,-27.9 21.8,-27.8 20.2,-27.9 18.9,-28.1 17.3,-28.6 15.9,-29.2 14.6,-29.8 8.3,-33.8 4.1,-35.9 2.2,-37.8 1.0,-38.7 -1.7,-40.0 -4.1,-40.8 -7.1,-41.4 -10.1,-41.6 -12.7,-41.7 -14.0,-41.6 -16.0,-41.5 -17.8,-41.1 -19.1,-40.8 -20.6,-40.2 -22.0,-39.6 -23.6,-38.5 -24.9,-37.4 -29.1,-35.9 -31.8,-34.6 -32.9,-34.0 -34.7,-32.9 -35.6,-32.2 -36.4,-31.2 -37.3,-29.9 -37.9,-28.3 -38.0,-26.7 -37.8,-24.6 -36.7,-17.8 -36.5,-15.3 -36.7,-12.9 -37.2,-10.1 -38.4,-9.2 -39.6,-8.0 -40.3,-6.6 -40.7,-5.6 -41.0,-4.1 -41.2,-1.8 -41.3,0.4"""
MID = """-41.2,2.6 -40.9,5.3 -40.7,6.1 -39.8,8.2 -38.9,9.5 -38.2,10.1 -36.5,11.2 -35.2,11.7 -33.4,12.2 -32.3,12.6 -30.5,13.5 -28.9,14.7 -28.1,15.4 -26.9,16.6 -25.7,18.8 -24.2,22.1 -23.8,22.7 -23.2,23.5 -22.5,24.1 -21.8,24.5 -18.4,26.0 -15.9,26.6 -13.1,26.9 -10.7,26.8 -8.0,26.3 -7.0,26.1 -5.3,25.0 -3.2,23.3 -2.0,21.8 -1.1,21.0 -0.1,20.3 1.2,19.6 2.7,19.2 4.3,19.0 5.9,19.0 7.1,19.1 8.3,19.3 8.7,19.6 9.9,20.4 10.7,21.2 11.5,22.3 12.1,23.5 12.4,24.9 12.7,26.5 13.0,31.7 13.4,35.9 13.9,37.6 14.3,38.5 14.9,39.4 15.9,40.3 17.2,41.0 19.8,41.7 22.5,42.0 25.0,42.0 27.5,41.8 28.8,41.5 29.6,41.2 30.3,40.8 31.2,40.0 32.2,38.5 32.8,37.0 33.3,34.9 33.8,31.6 35.9,30.7 37.3,29.9 37.7,29.5 38.2,28.9 38.8,27.7 38.9,27.2 41.1,-15.4 41.0,-16.6 40.3,-18.3 39.7,-19.3 39.1,-20.2 38.4,-20.8 37.3,-21.5 36.3,-22.0 35.2,-22.4 33.9,-22.6 32.5,-22.5 26.5,-21.5 23.7,-21.3 20.5,-21.2 18.9,-21.3 17.5,-21.6 16.1,-22.0 14.6,-22.7 6.5,-27.9 6.4,-28.1 6.3,-30.1 5.9,-31.9 4.8,-34.5 4.1,-35.9 2.2,-37.8 1.0,-38.6 -1.7,-40.0 -5.1,-41.0 -7.1,-41.4 -9.3,-41.5 -14.0,-41.6 -16.0,-41.5 -17.8,-41.1 -19.6,-40.6 -21.4,-39.9 -23.2,-38.9 -24.5,-37.8 -25.4,-36.8 -26.3,-35.8 -27.5,-33.9 -28.2,-31.7 -28.6,-29.4 -28.8,-29.3 -29.7,-29.2 -30.5,-29.1 -31.7,-28.6 -32.7,-27.8 -33.7,-26.5 -34.0,-25.7 -34.0,-25.1 -33.1,-22.0 -32.5,-18.7 -32.1,-15.3 -31.9,-12.6 -32.1,-12.4 -37.8,-9.6 -38.7,-8.9 -39.6,-8.0 -40.3,-6.6 -40.9,-4.6 -41.1,-2.9 -41.3,-0.7"""
MAIN = """-40.5,-6.1 -40.9,-4.6 -41.1,-2.9 -41.3,0.4 -41.2,2.8 -40.8,5.9 -40.1,7.7 -39.5,8.7 -38.7,9.8 -37.1,10.8 -35.6,11.5 -33.4,12.2 -31.8,12.8 -30.0,13.8 -28.5,15.0 -26.9,16.6 -25.7,18.8 -24.2,22.0 -23.8,22.7 -23.0,23.7 -22.1,24.3 -19.0,25.8 -17.8,26.2 -15.9,26.6 -14.2,26.8 -12.5,26.9 -10.7,26.8 -9.3,26.6 -7.1,26.1 -5.7,25.3 -3.6,23.6 -3.0,23.0 -2.0,21.8 -1.1,21.0 -0.1,20.3 1.2,19.6 2.7,19.2 4.3,19.0 6.3,19.0 8.3,19.4 9.6,20.2 10.5,20.9 11.4,22.0 12.1,23.5 12.4,24.9 12.7,26.5 13.0,31.7 13.4,35.9 13.7,37.2 14.1,38.1 14.9,39.4 15.2,39.7 15.9,40.3 16.8,40.8 17.7,41.1 19.0,41.5 21.7,42.0 25.0,42.0 27.5,41.8 29.2,41.3 30.0,41.0 31.0,40.3 31.8,39.3 32.5,37.7 33.0,36.3 33.5,33.6 33.8,31.5 36.1,-9.4 36.0,-10.6 35.7,-11.5 35.3,-12.4 34.9,-13.1 34.4,-13.7 33.6,-14.4 32.7,-14.9 32.0,-15.3 31.2,-15.5 30.3,-15.6 28.8,-15.6 21.4,-14.2 18.6,-13.5 16.8,-13.2 15.3,-13.2 13.0,-13.2 10.7,-13.6 7.9,-14.4 7.0,-14.9 6.4,-15.5 6.0,-16.1 5.6,-17.0 5.5,-17.8 5.5,-20.3 6.4,-26.3 6.4,-29.1 6.0,-31.4 5.6,-32.8 4.7,-34.9 4.1,-35.9 2.2,-37.8 1.0,-38.7 -1.7,-40.0 -5.1,-41.0 -8.0,-41.4 -12.7,-41.7 -14.0,-41.6 -16.0,-41.5 -18.5,-41.0 -21.4,-39.9 -22.6,-39.2 -23.6,-38.5 -25.4,-36.8 -26.7,-35.2 -27.7,-33.4 -28.3,-31.2 -28.5,-30.2 -28.6,-28.3 -28.6,-25.5 -28.4,-23.4 -27.9,-20.2 -27.8,-19.2 -28.1,-17.5 -28.7,-15.7 -29.7,-14.3 -30.3,-13.6 -31.2,-13.0 -31.9,-12.5 -37.2,-10.0 -38.4,-9.2 -39.6,-8.0"""
GROUND, UNDER, LOW_TOP, MID_TOP, MAIN_TOP, TOWER_TOP = 34.6, 40.2, 44.1, 47.6, 55.8, 65.6
SHEET, SOFFIT, DARK, FRAME = lin("#E9E8E3"), lin("#B9B6AE"), lin("#2A2C2E"), lin("#B4B6B5")
PANE = [lin(c) for c in ("#2B343B", "#36424A", "#232B31", "#44525A")]
# ways that run under the overhang or through the ground floor: line, half width kept free
PASSAGES = [
    ([(-5756.4, -8498.0), (-5755.1, -8502.3), (-5751.2, -8515.3), (-5748.9, -8523.2), (-5747.9, -8528.1), (-5747.5, -8533.5), (-5747.1, -8543.0), (-5746.3, -8548.7), (-5743.8, -8554.8), (-5739.0, -8565.6)], 2.0),  # Bernhard-Pfau-Passage between the two houses
    ([(-5726.6, -8523.0), (-5712.0, -8522.3)], 2.6),  # loading entrance on the east side
    ([(-5789.8, -8500.0), (-5789.6, -8507.5)], 1.5),
    ([(-5784.4, -8501.7), (-5784.7, -8505.5), (-5779.9, -8505.9)], 1.4),
    ([(-5763.5, -8503.2), (-5763.8, -8505.7), (-5768.2, -8505.6)], 1.4),
    ([(-5778.8, -8575.8), (-5771.5, -8575.8), (-5760.7, -8574.6), (-5738.7, -8570.2)], 1.4),
]
BLANK = -5751.0  # the great bulge at the east end has no windows


def plan(s):
    return Polygon([(float(a) + ANCHOR[0], float(b) + ANCHOR[2]) for a, b in (p.split(",") for p in s.split())]).buffer(0)


def tower_plan(n=72):
    k = np.linspace(0, 2 * np.pi, n, endpoint=False)
    e = 2 / 2.7
    return Polygon(np.column_stack([-5772.5 + 15.8 * np.sign(np.cos(k)) * abs(np.cos(k)) ** e, -8534.3 + 15.5 * np.sign(np.sin(k)) * abs(np.sin(k)) ** e]))


def outline(poly, step):
    """Points along the outer line, left to right seen from outside."""
    r = poly.exterior
    n = max(12, int(round(r.length / step)))
    p = np.array([r.interpolate(t).coords[0] for t in np.linspace(0, r.length, n + 1)])
    p[-1] = p[0]
    out = Frame.edge(p[0], p[1], 0)[0].n
    if poly.contains(Point(*((p[0] + p[1]) / 2 + out[[0, 2]] * .3))):
        p = p[::-1]
    return p


def drum(m, poly, y0, y1, far, skip=None, above=None):
    """Curved wall of ribbed sheet: one strip per rib, lighter and darker in turn. skip: line where another
    wall already stands; above: line of a wall that goes on above, so no coping there."""
    p = outline(poly, 3.5 if far else .6)
    near = .9 if far else .2
    V, C = [], []
    for i, (a, b) in enumerate(zip(p, p[1:])):
        if skip is not None and skip.distance(Point(*((a + b) / 2))) < near:
            continue
        q = [(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])]
        V.append([q[0], q[1], q[2], q[0], q[2], q[3]])
        C += [shade(SHEET, 1 if far or i % 2 else .955)] * 6
        if not far and (above is None or above.distance(Point(*((a + b) / 2))) > near):  # coping
            f, L = Frame.edge(a, b, 0)[0], float(np.hypot(*(b - a)))
            rect(m, "trim", f, 0, L, y1 - .02, y1 + .12, .06, FRAME)
    m.add("trim", np.array(V).reshape(-1, 3, 3), np.array(C).reshape(-1, 3, 3), crease=40)


def windows(m, poly, y, h, w, rng, far, keep, on):
    """keep(point) = distance to the next window, 0 = no window here."""
    p = outline(poly, .5)
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = 1.0
    while t < s[-1] - 1.5:
        c = np.array([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])])
        d = np.array([np.interp(t + .4, s, p[:, 0]), np.interp(t + .4, s, p[:, 1])]) - c
        g = keep(c)
        t += g or 1.0
        if not g:
            continue
        f = Frame((c[0], 0, c[1]), (d[0], 0, d[1]))
        if not far:
            box(m, "trim", f, -w / 2 - .12, w / 2 + .12, y - h / 2 - .12, y + h / 2 + .12, -.3, .07, FRAME, "flrtd")
        warm = rng.random() < on
        m.add("glass", f([-w / 2, w / 2, w / 2, -w / 2, w / 2, -w / 2], [y - h / 2, y - h / 2, y + h / 2, y - h / 2, y + h / 2, y + h / 2], .1), PANE[rng.integers(4)],
              uv=lit(6, WARM if warm else WHITE, -(rng.uniform(.7, 1.6) if warm else .03)))


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "theater", TOWER_TOP, 36.0
    rng = np.random.default_rng(1970)
    low, mid, main, tower = plan(LOW), plan(MID), plan(MAIN), tower_plan()
    drum(m, low, UNDER, LOW_TOP, far, above=main.exterior)
    drum(m, mid, LOW_TOP, MID_TOP, far, skip=main.exterior)
    drum(m, main, LOW_TOP, MAIN_TOP, far)
    drum(m, tower, MAIN_TOP - .5, TOWER_TOP, far)
    for poly, y, c in ((low, LOW_TOP, "#6B4F45"), (mid, MID_TOP, "#6B4F45"), (main, MAIN_TOP, "#6B4F45"), (tower, TOWER_TOP, "#6F7476")):
        flat(m, "stone", poly.simplify(.5 if far else .1), y - .35, lin(c))
    # small square windows: a row high up in the main body, a close row in the low band
    windows(m, main, 52.0, 1.7, 1.3, rng, far, lambda c: 0 if c[0] > BLANK else 3.3, .3)
    windows(m, low, 42.5, 1.75, 1.35, rng, far, lambda c: 0 if c[0] > BLANK else 1.75 if -5786 < c[0] < -5766 and c[1] > -8520 else 3.4, .4)
    windows(m, mid, 46.0, 1.5, 1.2, rng, far, lambda c: 3.4 if main.exterior.distance(Point(*c)) > .8 else 0, .25)
    # open ground floor
    with lit_parts(m, WARM, .22) as q:
        flat(q, "x", low.simplify(.5 if far else .1), UNDER, SOFFIT, up=False)
    free = unary_union([LineString(q).buffer(w, cap_style="flat", join_style="mitre") for q, w in PASSAGES])
    inner = low.buffer(-5.5).simplify(.4).difference(free)
    halls = [g for g in getattr(inner, "geoms", [inner]) if g.area > 25]
    for hall in halls:
        p = outline(hall, 6 if far else 2.4)
        for i, (a, b) in enumerate(zip(p, p[1:])):
            f, L = Frame.edge(a, b, 0)[0], float(np.hypot(*(b - a)))
            if L < .05:
                continue
            if i % 9 in (6, 7):
                rect(m, "trim", f, 0, L, GROUND, UNDER, 0, shade(DARK, 1.6))
            else:
                m.add("glass", f([0, L, L, 0, L, 0], [GROUND, GROUND, UNDER, GROUND, UNDER, UNDER], 0), PANE[i % 4], uv=lit(6, WARM, -rng.uniform(.9, 1.9)))
            if not far:
                box(m, "trim", f, -.05, .05, GROUND, UNDER, 0, .12, DARK, "flr")
                rect(m, "trim", f, 0, L, 38.4, 38.5, .06, DARK)
        cx.solid(Polygon(p).buffer(0), GROUND, UNDER, top=False)
    edge = low.exterior
    for x, z in outline(low.buffer(-1.4), 8.5)[:-1]:
        q, r = np.array([x, z]), np.array(edge.interpolate(edge.project(Point(x, z))).coords[0])
        q = next((c for c in (q, q + (q - r) * 1.2, q + (q - r) * 2) if free.distance(Point(*c)) > .4 and all(h.distance(Point(*c)) > .4 for h in halls)), None)
        if q is None:
            continue
        x, z = q
        post(m, x, z, GROUND, UNDER, .45, shade(SHEET, .8), 5 if far else 12)
        cx.solid(Polygon([(x - .22, z - .22), (x + .22, z - .22), (x + .22, z + .22), (x - .22, z + .22)]), GROUND, UNDER, top=False)
    cx.solid(low.simplify(.4), UNDER, LOW_TOP)
    cx.solid(mid.simplify(.4), LOW_TOP, MID_TOP)
    cx.solid(main.simplify(.4), LOW_TOP, MAIN_TOP)
    cx.solid(tower.simplify(.4), MAIN_TOP, TOWER_TOP)
    cx.replaced += ["DENW20AL0000" + i for i in "qYIS qYJw qYIp qYJe qYJy qYJd qYJb qYJc".split()]
    return cx


NOTES = {"farDistance": 350, "skyline": True}
CREDITS = """Düsseldorfer Schauspielhaus, state of 2005. Own model, built in code (tools/bake/landmarks/schauspielhaus.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Windows, colours and columns after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/schauspielhaus/CREDITS.txt); no photo is part of the model.
"""
