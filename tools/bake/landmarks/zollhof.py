"""Neuer Zollhof, state of 2005: three houses by the harbour basin, one of white plaster, one of polished steel, one of red brick. Each is a
cluster of leaning towers with bent walls; every window is a steel box that sticks upright out of the slanting wall."""
import numpy as np
from city import STEEL, WARM, WHITE, lit
from geom import Frame, box, flat, lin, rings_of, shade, tube
from schloss import Ctx
from shapely import contains_xy
from shapely.geometry import Polygon

ANCHOR = (-7580.0, 0.0, -7262.0)
FLOOR, STOREY = 36.5, 3.5
# house, number of the roof in the state model, height of the wall's top above FLOOR, its slope (east, south; metres per metre), plan (x + 7600, z + 7260)
PARTS = [
    ("white", 0, 13.5, (-0.13, 0.06), "71.5,-16.7 72.0,-16.5 71.7,-15.7 71.8,-15.3 72.2,-13.9 72.8,-12.8 74.1,-11.2 75.8,-10.0 77.4,-9.5 79.5,-9.4 81.4,-9.8 83.2,-10.8 81.9,-22.0 80.1,-21.8 77.0,-21.1 75.3,-20.4 74.6,-20.7"),
    ("white", 1, 35.6, (0.05, 0.03), "43.4,-25.8 37.5,-28.3 33.0,-20.7 34.2,-20.3 33.4,-18.4 33.3,-16.6 33.7,-14.7 34.6,-13.3 35.8,-12.1 37.9,-10.6 40.1,-9.5 41.9,-8.9 44.6,-11.8 46.5,-14.4 48.6,-17.7 49.3,-19.1 48.9,-19.4 49.6,-20.1 52.7,-17.7 56.4,-20.8 58.5,-22.9 60.4,-25.2 60.8,-24.9 60.5,-24.5 61.7,-21.9 65.6,-14.4 68.6,-15.4 71.5,-16.7 74.6,-20.7 74.9,-22.7 74.9,-24.0 74.7,-25.3 74.0,-27.3 72.3,-30.1 70.0,-32.6 69.5,-32.4 69.3,-32.6 62.5,-28.6 59.2,-31.3 52.0,-23.4 45.3,-27.7"),
    ("white", 2, 14.6, (0.115, 0.045), "31.0,-33.8 28.3,-36.0 25.2,-43.4 22.6,-43.1 20.0,-42.5 17.4,-41.6 15.1,-40.4 18.2,-32.5 19.7,-30.1 21.4,-27.9 28.4,-30.2"),
    ("white", 3, 7.6, (0.05, 0), "31.0,-33.8 28.4,-30.2 21.4,-27.9 23.5,-26.1 26.7,-23.8 29.6,-22.2 33.0,-20.7 37.5,-28.3"),
    ("white", 4, 47.8, (-0.05, -0.03), "62.5,-28.6 69.6,-32.8 71.3,-34.5 72.5,-36.0 74.6,-39.4 70.9,-43.0 66.7,-45.9 60.2,-46.0 58.1,-44.8 56.1,-43.4 54.4,-41.7 52.9,-39.8 59.2,-31.3"),
    ("white", 5, 52.0, (0.05, 0), "43.8,-34.7 43.5,-31.3 45.3,-27.7 52.0,-23.4 59.2,-31.3 52.4,-40.6 50.2,-39.5 48.2,-38.1 46.4,-36.4 44.9,-34.6 44.5,-34.8 45.0,-35.4 44.5,-36.1"),
    ("white", 6, 29.4, (0, -0.09), "66.7,-45.9 72.7,-49.1 72.4,-51.4 71.7,-53.5 70.7,-55.6 69.5,-57.4 68.2,-58.4 66.9,-59.1 65.3,-59.5 63.8,-59.6 61.5,-59.2 59.9,-58.6 58.6,-57.9 57.0,-56.7 55.7,-55.3 56.0,-53.2 56.6,-51.2 57.3,-49.7 58.4,-47.9 59.4,-46.8 60.2,-46.0"),
    ("white", 7, 23.1, (0.035, -0.12), "37.5,-28.3 43.4,-25.8 45.3,-27.7 43.5,-31.3 43.8,-34.7 44.5,-36.1 43.5,-37.3 42.2,-38.6 40.9,-39.5 39.2,-40.4 37.4,-40.9 35.9,-41.2 34.3,-41.1 32.9,-40.6 31.1,-39.7 29.9,-38.7 29.0,-37.5 28.3,-36.0"),
    ("red", 0, 30.4, (0.057, -0.2), "-42.9,37.0 -44.2,33.4 -47.0,33.9 -55.1,40.7 -55.6,42.4 -44.2,49.0 -41.7,49.9 -35.9,40.9 -38.6,38.0"),
    ("red", 1, 44.6, (0, 0.03), "-45.9,29.3 -44.2,33.4 -42.9,37.0 -30.8,32.3 -35.5,20.5 -45.4,24.8"),
    ("red", 2, 14.6, (0, 0.04), "-48.9,12.0 -43.9,10.5 -42.4,10.5 -41.6,1.4 -46.3,-7.8 -59.4,-0.9 -53.0,11.1 -49.7,9.3"),
    ("red", 3, 35.3, (-0.2, -0.07), "-35.1,21.7 -30.8,32.3 -42.9,37.0 -38.6,38.0 -30.0,34.2 -29.4,36.4 -24.9,38.4 -19.9,39.3 -17.2,33.9 -15.6,24.4 -19.8,23.9 -27.4,24.6 -29.9,26.8 -32.6,20.8"),
    ("red", 4, 27.6, (-0.2, 0.15), "-48.9,12.0 -47.6,15.9 -51.3,16.4 -55.8,13.9 -59.2,22.4 -59.2,25.9 -50.1,29.7 -48.3,29.3 -48.1,27.9 -46.5,28.0 -45.9,29.3 -45.4,24.8 -43.8,24.1 -47.4,11.6"),
    ("red", 5, 23.8, (-0.04, -0.16), "-42.4,10.5 -35.1,10.7 -34.0,13.7 -28.0,8.7 -23.9,1.4 -27.8,-1.3 -38.8,-3.4 -41.6,1.4"),
    ("red", 6, 10.8, (-0.15, 0.138), "-52.3,44.3 -60.1,48.5 -58.7,53.6 -54.6,61.5 -49.1,58.5 -43.3,54.2 -46.8,47.5"),
    ("red", 7, 40.6, (-0.05, 0.05), "-43.8,24.1 -35.5,20.5 -35.1,21.7 -31.0,20.2 -34.0,13.7 -35.1,10.7 -43.9,10.5 -47.4,11.6"),
    ("metal", 4, 26.7, (0.02, 0.03), "2.5,-8.8 1.5,-8.6 0.2,-8.1 -0.9,-7.3 -1.9,-6.2 -2.9,-5.7 -4.1,-4.9 -5.1,-3.9 -5.8,-3.0 -6.1,-2.2 -6.4,-1.1 -6.4,-0.2 -6.0,0.9 -4.9,2.8 -4.3,3.8 -3.9,4.1 -3.2,4.2 -2.4,4.0 -1.9,3.5 -0.9,1.4 -0.5,1.8 0.4,2.8 1.1,4.2 1.6,5.2 2.1,6.8 2.4,8.4 1.3,8.2 0.4,8.4 -0.5,8.9 -0.8,9.1 -1.2,9.6 -1.6,10.4 -1.9,11.1 -2.0,12.0 -2.1,12.6 -1.8,13.7 -1.5,14.9 -0.6,16.6 -0.5,16.9 -0.7,17.1 -0.9,17.2 -1.1,17.2 -1.5,16.8 -2.4,16.3 -2.8,16.4 -2.9,16.6 -2.6,18.6 -2.6,19.1 -2.8,20.6 -3.3,21.9 -3.3,22.6 -3.2,23.3 -2.8,23.9 -2.3,24.6 -2.3,25.0 -2.5,25.5 -3.1,26.1 -3.3,26.5 -3.3,26.8 -3.1,27.2 -2.4,28.3 -1.5,29.5 2.8,27.0 2.9,26.6 3.1,26.3 3.4,26.2 3.8,26.4 9.4,23.1 8.9,22.0 9.5,22.1 9.7,20.6 10.1,19.2 10.6,17.9 11.3,16.7 10.8,16.3 12.7,14.5 13.9,13.5 14.8,12.9 16.8,11.8 18.9,11.0 19.1,11.8 20.6,11.6 22.1,11.4 25.0,11.6 25.3,10.5 26.8,12.8 30.8,10.3 31.5,9.3 32.0,9.2 32.4,9.4 37.9,6.1 37.6,5.4 37.1,4.8 36.5,4.2 34.9,3.3 34.2,2.7 33.3,1.8 32.3,0.3 32.0,-0.1 31.2,-0.6 30.1,-0.7 28.3,-0.5 26.7,-0.7 25.4,-1.1 23.4,-2.1 22.7,-2.2 21.9,-2.2 21.5,-2.1 19.0,-0.9 18.0,-0.6 17.5,-0.5 16.9,-0.6 16.0,-0.8 15.5,-1.0 14.3,-1.8 13.5,-2.5 12.9,-3.5 12.6,-4.2 12.4,-6.2 12.2,-6.8 11.8,-7.4 11.2,-7.7 11.7,-8.1 12.1,-8.5 12.6,-9.5 12.7,-10.0 12.8,-10.7 12.6,-11.7 12.2,-12.4 11.8,-12.9 11.1,-13.4 10.7,-13.6 9.7,-13.8 9.0,-13.6 8.7,-13.5 8.4,-13.1 7.9,-12.4 7.4,-12.1 6.7,-12.0 6.0,-12.3 5.7,-12.2 5.4,-11.8 5.1,-9.2 4.9,-9.0 4.7,-8.8 4.3,-8.7 3.5,-8.8"),]
# lean of a part's walls: (side it belongs to, shift of the wall's top on that side), both (east, south)
LEAN = {
    ("white", 0): [((1, 0), (3.5, -1.0))],
    ("white", 2): [((-1, 0), (-3.6, 0)), ((0, -1), (0, -2.0))],
    ("white", 6): [((-1, 0), (3.4, 0)), ((0, -1), (0, 2.0)), ((1, 0), (2.3, -1.0))],
    ("white", 7): [((0, -1), (0, -1.6))],
    ("red", 3): [((1, 0), (-3.4, 0))],
    ("red", 5): [((1, -.4), (-2.6, .6))],
}
WALL = {"white": lin("#ECEBE6"), "red": lin("#94402F"), "metal": lin("#E4E8EA")}
ROOF = {"white": lin("#D5D5D0"), "red": lin("#9A4A39"), "metal": lin("#A9B2B8")}
FRAME = {"white": lin("#A9ADAE"), "red": lin("#DAD8D0"), "metal": lin("#B4B9BB")}
LEAF, PANE, GRAVEL, ALU = lin("#7D8385"), lin("#3D4A50"), lin("#85837D"), lin("#B4BBBB")
SPACE = {"white": 3.05, "red": 2.95, "metal": 3.0}
CANOPY = [  # glass roofs over the doors
    [(-7546.3, -7277.5), (-7540.9, -7281.3), (-7538.1, -7274.4), (-7544.4, -7273.9)],
    [(-7637.0, -7222.5), (-7630.0, -7225.0), (-7628.0, -7220.5), (-7634.5, -7217.2)],
    [(-7588.5, -7244.0), (-7581.5, -7246.5), (-7578.0, -7243.0), (-7583.0, -7239.0)],
]


class Part:
    def __init__(self, house, k, h, slope, plan):
        self.house, self.k, self.h = house, k, h
        p = Polygon([(float(a) - 7600, float(b) - 7260) for a, b in (q.split(",") for q in plan.split())])
        r = rings_of(p)[0]
        if house == "metal":  # closer points: the sheets follow the waves
            s = np.r_[0, np.cumsum(np.hypot(*(np.roll(r, -1, 0) - r).T))]
            q = np.vstack([r, r[:1]])
            u = np.linspace(0, s[-1], int(s[-1] / 1.05) + 1)[:-1]
            r = np.column_stack([np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1])])
        self.r0, t = r, r.copy()
        for side, shift in LEAN.get((house, k), []):
            v = r @ np.array(side, float)
            mid = (v.min() + v.max()) / 2
            t += np.clip((v - mid) / (v.max() - mid), 0, 1)[:, None] * np.array(shift)
        if house == "metal":  # the bays swing in and out on their way up
            e = np.roll(r, -1, 0) - np.roll(r, 1, 0)
            self.n = np.column_stack([-e[:, 1], e[:, 0]]) / np.hypot(*e.T)[:, None]
            self.s = np.r_[0, np.cumsum(np.hypot(*(np.roll(r, -1, 0) - r).T))][:-1]
        self.r1 = t
        c = r.mean(0)
        self.y0, self.y1 = FLOOR - .7, FLOOR + h + (t - c) @ np.array(slope)

    def ring(self, y):
        f = np.clip((y - self.y0) / (self.y1 - self.y0), 0, 1)[:, None]
        q = self.r0 + (self.r1 - self.r0) * f
        if self.house == "metal":
            q = q + self.n * (.55 * np.sin((y - FLOOR) / 4.4 + self.s / 6.5) * np.minimum(1, f[:, 0] * 3))[:, None]
        return q

    def poly(self, y):
        return Polygon(self.ring(y)).buffer(0)


def walls(m, p, far):
    n = len(p.r0)
    a, b = np.arange(n), (np.arange(n) + 1) % n
    if p.house != "metal":
        lo, hi = np.column_stack([p.r0[:, 0], np.full(n, p.y0), p.r0[:, 1]]), np.column_stack([p.r1[:, 0], p.y1, p.r1[:, 1]])
        m.add("render" if p.house == "white" else "brick", np.stack([lo[a], lo[b], hi[b], lo[a], hi[b], hi[a]], 1).reshape(-1, 3, 3), WALL[p.house], crease=32)
        return
    rng = np.random.default_rng(1999)
    streak = np.interp(np.arange(n), np.arange(0, n + 3, 3), rng.uniform(.6, 1.1, len(np.arange(0, n + 3, 3))))  # what the steel mirrors runs down in stripes
    k = 4 if far else 18
    f = np.linspace(0, 1, k + 1)
    P = []
    for v in f:  # a grid of sheets, each a little dented
        y = p.y0 + (p.y1 - p.y0) * v
        q = p.ring(y) + p.n * rng.normal(0, 0 if far else .035, n)[:, None]
        P.append(np.column_stack([q[:, 0], y, q[:, 1]]))
    for i in range(k):
        A, B = P[i], P[i + 1]
        V = np.stack([A[a], A[b], B[b], A[a], B[b], B[a]], 1).reshape(-1, 3, 3)
        c = np.array(WALL["metal"]) * (streak * rng.uniform(.8, 1.15, n))[:, None]
        m.add("glass", V, np.repeat(c, 6, 0).reshape(-1, 3, 3), uv=lit(6 * n, STEEL, -.02), crease=None if not far else 40)


def runs(ring, bend):
    """Stretches of the outline without a corner sharper than `bend` degrees, as point lists."""
    n = len(ring)
    e = np.roll(ring, -1, 0) - ring
    w = np.degrees(np.arctan2(e[:, 1], e[:, 0]))
    turn = np.abs((w - np.roll(w, 1) + 180) % 360 - 180)
    cut = np.flatnonzero(turn > bend)
    if not len(cut):
        return [np.vstack([ring, ring[:1]])]
    return [ring[np.arange(i, j + 1) % n] for i, j in zip(cut, np.r_[cut[1:], cut[0] + n])]


def window(m, house, o, t, w, h, back, glow, tall, far):
    """One window: steel box upright in the slanting wall, two leaves, a rail across the lower part."""
    f = Frame(o, t)
    hue = WARM if glow[1] else WHITE
    front = .15 if house == "red" else .26
    V = lambda t0, t1, n: f([t0, t1, t1, t0, t1, t0], [0, 0, h, 0, h, h], n)  # noqa: E731
    tint = shade(PANE, glow[2])
    if far:
        m.add("glass", V(-w / 2 - .1, w / 2 + .1, front + .05), tint, uv=lit(6, hue, -glow[0]))
        return
    b, c = .11, FRAME[house]
    box(m, "trim", f, -w / 2 - b, w / 2 + b, -b, h + b, -back, front - .1, c, "lrtd")
    for q in ((-w / 2 - b, -w / 2, -b, h + b), (w / 2, w / 2 + b, -b, h + b), (-w / 2, w / 2, -b, 0), (-w / 2, w / 2, h, h + b)):
        box(m, "trim", f, *q, 0, front, c, "f")
    m.add("glass", V(-w / 2, w / 2, front - .08), tint, uv=lit(6, hue, -glow[0]))
    box(m, "trim", f, -.05, .05, 0, h, 0, front - .02, LEAF if house != "red" else c, "f")
    if not tall:
        box(m, "trim", f, -w / 2, w / 2, .62, .68, 0, front + .02, LEAF, "f")


def windows(m, parts, far):
    rng = np.random.default_rng(1998)
    count = 0
    for p in parts:
        near = [q for q in parts if q is not p and q.house == p.house]
        for fl in range(int((p.h - 1.0) / STOREY)):
            tall = fl == 0
            w, h = (1.65, 2.9) if tall else (1.55, 1.95)
            y = FLOOR + (.35 if tall else fl * STOREY + .95)
            ym = y + h / 2
            others = [q.poly(ym) for q in near if q.y1.max() > y]
            for run in runs(p.ring(ym), 38):
                s = np.r_[0, np.cumsum(np.hypot(*np.diff(run, axis=0).T))]
                k = int((s[-1] - .5) / SPACE[p.house])
                if s[-1] < 2.6:
                    continue
                k = max(k, 1)
                at = lambda u: np.array([np.interp(u, s, run[:, 0]), np.interp(u, s, run[:, 1])])  # noqa: E731, B023
                room = rng.random(k // 2 + 1)
                for i in range(k):
                    u = (i + .5) * s[-1] / k + (.22 * (-1) ** fl if p.house != "red" and k > 2 else 0)
                    a, b = at(max(u - .8, 0)), at(min(u + .8, s[-1]))
                    t = b - a
                    if np.hypot(*t) < 1.0:
                        continue
                    t /= np.hypot(*t)
                    n = np.array([-t[1], t[0]])
                    c = at(u)
                    if any(contains_xy(q, *(c + n * d + t * e)) for q in others for d, e in ((.7, 0), (.4, 1.0), (.4, -1.0))):
                        continue
                    # the wall's outermost point between sill and head carries the frame
                    pts = np.vstack([p.ring(np.full(len(p.r0), v)) for v in (y, y + h)])
                    d = pts - c
                    close = np.abs(d @ t) < w / 2 + 1.2
                    close &= np.abs(d @ n) < 1.2
                    lean = 0.0
                    if close.sum() > 3:
                        lean = min(float(np.ptp((d @ n)[close])), .7)
                    if y + h + .5 > np.interp(u, s, np.full(len(s), p.y1.min())) and y + h + .5 > min(p.y1):
                        near_top = p.y1[np.argmin(np.hypot(*(p.r1 - c).T))]
                        if y + h + .5 > near_top:
                            continue
                    on = room[i // 2] < (.5 if tall else .27)
                    glow = (rng.uniform(.5, 1.3) if on else .03, rng.random() < .6, rng.uniform(.8, 1.25))
                    o = c + n * lean * .5
                    window(m, p.house, (o[0], y, o[1]), (t[0], 0, t[1]), w, h, lean + .5, glow, tall, far)
                    count += 1
    return count


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "zollhof", 95, FLOOR
    parts = [Part(*q) for q in PARTS]
    for p in parts:
        walls(m, p, far)
        poly = Polygon(p.r1).buffer(0)
        high = p.h > 40
        c = p.r0.mean(0)
        slope = np.linalg.lstsq(np.column_stack([np.ones(len(p.r1)), p.r1 - c]), p.y1, rcond=None)[0]
        drop = 1.3 if high else .12
        top = lambda x, z: slope[0] + (x - c[0]) * slope[1] + (z - c[1]) * slope[2] - drop  # noqa: E731, B023
        flat(m, "stone" if high else "trim", poly, top, GRAVEL if high else ROOF[p.house])
        if high and not far:  # inside of the parapet and plant on the roof
            for r in rings_of(poly.buffer(-.25)):
                a, b = np.arange(len(r)), (np.arange(len(r)) + 1) % len(r)
                Y = top(r[:, 0], r[:, 1])
                lo, hi = np.column_stack([r[:, 0], Y, r[:, 1]]), np.column_stack([r[:, 0], Y + drop, r[:, 1]])
                m.add("trim", np.stack([lo[b], lo[a], hi[a], lo[b], hi[a], hi[b]], 1).reshape(-1, 3, 3), shade(WALL[p.house], .9), crease=30)
            box(m, "trim", Frame((c[0], top(*c), c[1]), (1, 0, .6)), -2.5, 2.5, 0, 1.2, -1.6, 1.6, ALU, "flrbt")
        if not far:  # sheet edge along the wall's top
            q = np.column_stack([p.r1[:, 0], p.y1, p.r1[:, 1]])
            tube(m, "trim", list(q) + [q[0]], .09, shade(ROOF[p.house], .85), 4)
        cx.solid(Polygon(p.r0).buffer(0), p.y0, float(p.y1.max()))
    if not far:
        flat(m, "stone", Polygon([(-7599.0, -7264.8), (-7590.5, -7267.6), (-7587.6, -7260.6), (-7595.8, -7256.5)]), FLOOR + 27.1, lin("#A5705C"))
    build.windows = windows(m, parts, far)
    for q in CANOPY:
        pl = Polygon(q)
        flat(m, "water", pl, FLOOR + 4.5, lin("#8FA3A6"))
        if not far:
            r = rings_of(pl)[0]
            for a, b in zip(r, np.roll(r, -1, 0)):
                tube(m, "trim", [(a[0], FLOOR + 4.5, a[1]), (b[0], FLOOR + 4.5, b[1])], .08, ALU, 4)
                for v in (.33, .67):
                    s = a + (b - a) * v
                    e = pl.centroid
                    tube(m, "trim", [(s[0], FLOOR + 4.52, s[1]), (e.x, FLOOR + 4.52, e.y)], .04, ALU, 4)
            for a in r:
                tube(m, "trim", [(a[0], FLOOR - .3, a[1]), (a[0], FLOOR + 4.5, a[1])], .08, ALU, 5)
    cx.replaced += ["DENW20AL0000" + k for k in ("rPhr", "rPht", "rPhv", "rPhp", "rPhq", "rPho", "rPhu", "rPhs")]
    return cx


NOTES = {"farDistance": 420}
CREDITS = """Neuer Zollhof, state of 2005. Own model, built in code (tools/bake/landmarks/zollhof.py).
Plans and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/zollhof/CREDITS.txt); no photo is part of the model.
"""
