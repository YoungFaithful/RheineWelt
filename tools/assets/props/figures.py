"""The figures in the garden of the palace of Benrath: `blender -b -noaudio --python tools/assets/props/figures.py [-- name ...]` writes
public/models/props/figure-<name>.glb (`<name>.near|mid|far`). Made by hand after free photos of the works of the 18th century: each
place on a body was measured in several photos at once, through their own cameras (docs/dev/statues.md). A figure stands on its own
slab, whose underside is the origin. Here: u to the right of whoever stands before it, v up, w towards them, metres."""
import math
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lion import whole_only  # noqa: E402
from sculpt import Clay, finish  # noqa: E402
from shapes import Part, export, rough  # noqa: E402

SLAB = 0.20


def unit(v):
    v = np.array(v, float)
    return v / np.linalg.norm(v)


class Body:
    """Clay, and words for the parts of a person half as large again as life."""

    def __init__(self, step, low=(-0.68, -0.01, -0.70), high=(0.62, 2.50, 0.66)):
        self.c, self.eyes, self.old, self.small = Clay(low, high, step), [], None, []
        self.ball, self.limb = self.c.ball, self.c.limb

    def bend(self, pts, radii, k=0.03, steps=14, **o):
        """A limb rounded through its points."""
        p, r = [np.array(q, float) for q in pts], list(radii) if not np.isscalar(radii) else [radii] * len(pts)
        p, r = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]], [r[0], *r, r[-1]]
        out, thick = [], []
        for i in range(1, len(p) - 2):
            for t in np.arange(steps) / steps:
                a, b, c, d = p[i - 1:i + 3]
                out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
                thick.append(r[i] + (r[i + 1] - r[i]) * t)
        return self.limb([*out, p[-2]], [*thick, r[-2]], k, **o)

    def sheet(self, rails, count, thick, k=0.02):
        """A skin or cloth between lines that run down it, laid from ropes side by side."""
        rails = [np.array(q, float) for q in rails]
        for i in range(count):
            t = i / (count - 1) * (len(rails) - 1)
            j = min(int(t), len(rails) - 2)
            self.bend(rails[j] + (rails[j + 1] - rails[j]) * (t - j), thick, k, 4)

    def trunk(self, hips, waist, chest, left, right, neck):
        """A man's trunk; `left`, `right` = the shoulders. The chest looks to where the shoulders do, across the spine."""
        H, W, C, L, R, N = (np.array(q, float) for q in (hips, waist, chest, left, right, neck))
        across = unit(L - R)
        spine = unit(C - W)
        out = unit(np.cross(across, spine))
        turn = (across, np.cross(out, across), out)
        low = (np.array((1.0, 0, 0)), np.array((0, 1.0, 0)), np.array((0, 0, 1.0)))
        self.ball(H, (0.235, 0.180, 0.225), 0.05, turn=low)
        self.ball(W, (0.212, 0.215, 0.200), 0.09, turn=turn)
        self.ball(C, (0.245, 0.235, 0.190), 0.09, turn=turn)
        top = (L + R) / 2
        self.limb([R + across * 0.03, top + spine * 0.02 - out * 0.02, L - across * 0.03], [0.100, 0.105, 0.100], 0.07)
        for s in (-1, 1):
            self.limb([N - spine * 0.02, top + across * 0.17 * s + spine * 0.055 - out * 0.03], [0.070, 0.060], 0.06)       # from the neck to the shoulder
            self.ball(C + across * 0.108 * s + spine * 0.055 + out * 0.125, (0.122, 0.092, 0.060), 0.030, turn=turn)     # breast
            self.limb([C + across * 0.215 * s + spine * 0.05 + out * 0.02, C + across * 0.200 * s - spine * 0.18 + out * 0.0], [0.050, 0.040], 0.05)  # flank
            for q in (-0.10, -0.19):                                          # belly
                self.ball(C + across * 0.052 * s + spine * q + out * (0.168 + 0.05 * (q + 0.1)), (0.054, 0.044, 0.026), 0.022, turn=turn)
            self.limb([top + out * 0.115 + across * 0.02 * s - spine * 0.02, top + out * 0.070 + across * 0.22 * s + spine * 0.030], [0.017, 0.016], 0.03)  # collarbone
            self.limb([C + across * 0.09 * s - out * 0.165 + spine * 0.12, C + across * 0.11 * s - out * 0.150 - spine * 0.05], [0.050, 0.030], 0.05)  # shoulder blade
        self.limb([C - out * 0.205 + spine * 0.18, W - out * 0.215], [0.016, 0.018], 0.03, cut=True)                        # spine
        self.limb([C + out * 0.205 + spine * 0.10, C + out * 0.205 - spine * 0.20], [0.010, 0.010], 0.03, cut=True)
        return across, spine, out

    def leg(self, hip, knee, ankle):
        h, k, a = (np.array(q, float) for q in (hip, knee, ankle))
        front = unit(unit(k - h) + unit(k - a))                              # the bent knee points there
        self.bend([h, h + (k - h) * 0.5 + front * 0.02, k], [0.172, 0.150, 0.112], 0.045)
        self.ball(k + front * 0.028, (0.080, 0.088, 0.080), 0.035)
        for s in (-1, 1):                                                    # the heads of the bones beside the kneecap
            self.ball(k + unit(np.cross(k - h, a - k)) * 0.062 * s + front * 0.002, 0.060, 0.03)
        self.bend([k, k + (a - k) * 0.30 - front * 0.036, k + (a - k) * 0.68 - front * 0.006, a], [0.098, 0.106, 0.074, 0.056], 0.03)
        self.limb([k + (a - k) * 0.12 + front * 0.062, k + (a - k) * 0.85 + front * 0.022], [0.030, 0.026], 0.03)            # shin

    def foot(self, ankle, heel, big, little):
        """`big`, `little` = the tips of the outer toes; the others stand between them."""
        a, h, b, l = (np.array(q, float) for q in (ankle, heel, big, little))
        ahead = unit((b + l) / 2 - h)
        self.bend([a, h], [0.056, 0.052], 0.03)
        for i in range(5):
            t = i / 4
            tip = b + (l - b) * t + ahead * 0.030 * math.sin(math.pi * min(1, t * 1.4 + 0.25))
            ball = tip - ahead * 0.085 + np.array((0, 0.012, 0))
            self.limb([a * (1 - 0.35) + h * 0.35 + (ball - h) * 0.12, a * 0.45 + ball * 0.55 + (0, 0.010 - 0.018 * t, 0), ball], [0.050, 0.043 - 0.006 * t, 0.029], 0.02)
            r = (0.028, 0.021, 0.020, 0.019, 0.018)[i]
            self.limb([ball, ball + (tip - ball) * 0.55 + (0, 0.010, 0), tip], [r * 0.95, r, r * 0.85], 0.006)
        for s in (-1, 1):
            self.ball(a + unit(np.cross(ahead, (0, 1, 0))) * 0.046 * s, 0.026, 0.02)                                          # ankle bones

    def arm(self, shoulder, elbow, wrist):
        s, e, h = (np.array(q, float) for q in (shoulder, elbow, wrist))
        away = unit((e - h) / np.linalg.norm(e - h) + (e - s) / np.linalg.norm(e - s))
        self.ball(s, (0.108, 0.108, 0.104), 0.05)
        self.bend([s, s + (e - s) * 0.45, e], [0.100, 0.093, 0.068], 0.04)
        self.ball(s + (e - s) * 0.55 - away * 0.028, 0.070, 0.05)            # the muscle inside the bend
        self.ball(e + away * 0.020, 0.052, 0.03)
        self.bend([e, e + (h - e) * 0.30, h], [0.070, 0.080, 0.046], 0.03)

    def hand(self, at, ahead, back, curl=0.3, w=1.0, first=1.0):
        """`ahead` = from the wrist to the fingers, `back` = the back of the hand; `curl` 0 = flat, 1 = a fist; `first` = share of it at the knuckles."""
        f, n, p = unit(ahead), unit(back), np.array(at, float)
        n = unit(n - f * (n @ f))
        q = np.cross(f, n)
        self.ball(p, (0.052 * w, 0.030 * w, 0.058 * w), 0.018, turn=(q, n, f))
        for i in range(4):
            o = p + q * (0.037 - 0.0247 * i) * w + f * 0.045 * w
            a, line = 0.0, [o - f * 0.05 * w + n * 0.004 * w, o + n * 0.004 * w]
            for k, length in enumerate((0.047, 0.034, 0.026)):
                a += curl * 1.45 * (first if k == 0 else 1)
                o = o + (f * math.cos(a) - n * math.sin(a)) * length * w * (1 - 0.08 * abs(i - 1.5))
                line.append(o)
            self.limb(line, [0.0115 * w, 0.0126 * w, 0.0124 * w, 0.0118 * w, 0.0102 * w], 0.002)
        return p, q, n, f


def pan(step=0.0085):
    b = Body(step)
    ball, limb, bend, c = b.ball, b.limb, b.bend, b.c
    # ---- the stump he sits on, wider above, and the mound with leaves under his right foot
    limb([(-0.170, 0.15, -0.24), (-0.155, 0.45, -0.25), (-0.185, 0.72, -0.26), (-0.17, 0.96, -0.28)], [0.205, 0.195, 0.255, 0.295], 0.05)
    ball((-0.03, 0.80, -0.13), (0.17, 0.21, 0.17), 0.05)
    limb([(-0.05, 0.70, -0.34), (0.02, 0.98, -0.40)], [0.10, 0.19], 0.06)
    ball((-0.02, 0.17, 0.27), (0.50, 0.150, 0.34), 0.05)
    ball((0.05, 0.235, 0.375), (0.20, 0.118, 0.20), 0.05)
    # ---- the body
    b.trunk((0.05, 1.150, -0.36), (0.035, 1.400, -0.330), (0.035, 1.660, -0.300), (0.325, 1.800, -0.150), (-0.290, 1.840, -0.310), (0.045, 1.930, -0.210))
    ball((0.10, 1.76, -0.42), (0.20, 0.17, 0.115), 0.08)                          # he bends forward: the back is round under the neck
    b.leg((0.150, 1.130, -0.36), (0.236, 0.985, 0.120), (0.230, 0.500, -0.350))
    b.foot((0.238, 0.480, -0.350), (0.232, 0.440, -0.415), (0.195, 0.262, -0.100), (0.330, 0.250, -0.190))
    b.leg((-0.075, 1.130, -0.32), (-0.140, 1.100, 0.275), (0.055, 0.510, 0.180))
    b.foot((0.055, 0.490, 0.180), (0.050, 0.420, 0.110), (0.125, 0.365, 0.480), (-0.020, 0.370, 0.420))
    b.arm((0.325, 1.785, -0.150), (0.205, 1.480, 0.060), (-0.120, 1.675, 0.085))
    b.arm((-0.300, 1.840, -0.310), (-0.430, 1.500, -0.415), (-0.434, 1.165, -0.280))
    b.hand((-0.195, 1.735, 0.075), (-0.80, 0.58, -0.10), (-0.10, 0.10, 1.0), 0.90, 1.50, 0.35)
    b.hand((-0.460, 1.075, -0.235), (-0.55, -0.70, 0.35), (-0.35, 0.80, 0.30), 0.35, 1.5)
    limb([(0.045, 1.880, -0.215), (0.022, 2.080, -0.120)], [0.098, 0.090], 0.05)
    goatskin(b)
    pipes(b, ((-0.280, 0.650, -0.085), (-0.092, 0.672, 0.010)), ((-0.325, 0.300, -0.005), (-0.042, 0.305, 0.055)))
    leaves(c, (0.02, 0.10, 0.34), ((-96, 0.28, 1.1), (-58, 0.27, 1.1), (-20, 0.20, 1.0), (22, 0.19, 1.0), (62, 0.22, 1.05), (100, 0.24, 1.0)), 0.150)
    on = head(b, (-0.052, 2.190, 0.020), -42, 11)
    pan_hair(b, on)
    return b


def goatskin(b):
    """The skin he sits on: its head hangs down the stump under his hand, one leg is drawn over the shoulder and held."""
    ball, limb, bend, c = b.ball, b.limb, b.bend, b.c
    # ---- over the right thigh like a wide sleeve, its hem turned up behind the knee
    hip, knee = np.array((-0.075, 1.130, -0.32)), np.array((-0.140, 1.100, 0.275))
    along = unit(knee - hip)
    mid = hip + (knee - hip) * 0.70
    limb([hip, mid], [0.196, 0.160], 0.012)
    u_ = unit(np.cross(along, (0, 1, 0)))
    v_ = np.cross(u_, along)
    hem = [mid + along * (0.045 * math.cos(q) - 0.02) + (v_ * math.cos(q) + u_ * math.sin(q)) * (0.158 + 0.012 * math.sin(3 * q)) for q in np.radians(np.linspace(-150, 125, 16))]
    limb(hem, 0.021, 0.008)
    for i in range(11):                                                       # its hair, in long soft strands
        t = 0.20 + 0.072 * i
        axis = hip + (mid - hip) * t
        way = [v_ * math.cos(q) + u_ * math.sin(q) for q in np.radians((-20, 10, 40, 68, 92))]
        bend([c.onto(axis + along * 0.012 * math.sin(2.2 * k + i), w, True) + w * 0.002 for k, w in enumerate(way)], [0.008, 0.014, 0.016, 0.014, 0.006], 0.006)
    b.sheet([[(-0.300, 1.150, -0.20), (-0.355, 1.02, -0.14), (-0.345, 0.93, -0.10)], [(-0.290, 1.120, 0.02), (-0.325, 1.02, 0.03), (-0.270, 0.93, 0.02)]], 7, (0.028, 0.028, 0.022))
    for x, low in ((0.045, 1.01), (0.080, 0.985), (0.112, 1.02)):              # a bunch of it between the legs
        bend([(x - 0.01, 1.215, -0.115), (x, 1.12, -0.095), (x - 0.01, low, -0.12)], [0.028, 0.034, 0.014], 0.010)
    # ---- over the shoulder: down behind the arm, the leg held in front
    b.sheet([[(-0.330, 1.925, -0.320), (-0.400, 1.800, -0.440), (-0.450, 1.640, -0.530), (-0.430, 1.500, -0.560)],
             [(-0.250, 1.945, -0.370), (-0.300, 1.780, -0.500), (-0.360, 1.600, -0.560), (-0.360, 1.450, -0.540)],
             [(-0.170, 1.950, -0.400), (-0.200, 1.760, -0.520), (-0.240, 1.580, -0.540), (-0.270, 1.420, -0.480)]], 13, (0.030, 0.034, 0.032, 0.022))
    bend([(-0.275, 1.52, -0.50), (-0.272, 1.44, -0.44), (-0.272, 1.385, -0.42)], [0.040, 0.036, 0.022], 0.02)
    ball((-0.225, 1.925, -0.250), (0.105, 0.050, 0.120), 0.03)
    for i in range(5):                                                       # the fur's edge on the breast
        x = -0.270 + 0.034 * i
        bend([(x, 1.955, -0.230), (x + 0.010, 1.935, -0.120), (x + 0.014, 1.880 - 0.012 * (i % 2), -0.105)], [0.026, 0.027, 0.012], 0.008)
    bend([(-0.290, 1.940, -0.290), (-0.270, 1.982, -0.200), (-0.256, 1.970, -0.100), (-0.260, 1.900, -0.025), (-0.262, 1.780, 0.020)], [0.034, 0.034, 0.033, 0.033, 0.030], 0.010)
    # ---- the head on the stump: s to the right in the photo of it, u up, d out of the stump; metres from the place between its eyes
    f = unit((-0.75, 0.06, 0.66))
    side = unit(np.cross((0, 1, 0), f))
    up = np.cross(f, side)
    O, turn = np.array((-0.478, 0.857, -0.045)), (side, up, f)
    on = lambda s, u, d=0.0: O + side * s + up * u + f * d  # noqa: E731
    ball(on(0, -0.02, -0.12), (0.190, 0.260, 0.110), 0.04, turn=turn)          # the skin round it lies on the stump
    ball(on(0, 0.045, -0.050), (0.072, 0.105, 0.078), 0.035, turn=turn)          # brow
    limb([on(0, 0.03, -0.020), on(0, -0.070, -0.012), on(0, -0.130, 0.004)], [0.074, 0.062, 0.050], 0.03)
    ball(on(0, -0.140, 0.012), (0.062, 0.036, 0.044), 0.02, turn=turn)         # muzzle
    ball(on(0, -0.172, -0.004), (0.050, 0.022, 0.034), 0.015, turn=turn)       # lower lip
    for s in (-1, 1):
        ball(on(0.050 * s, 0.000, 0.022), (0.026, 0.036, 0.026), 0.012, turn=turn)
        c.limb([on((0.047 + 0.0165 * math.sin(q)) * s, 0.000 + 0.027 * math.cos(q), 0.044 - 0.014 * math.sin(q)) for q in np.linspace(0, math.tau, 11)], 0.0065, 0.004)
        c.ball(on(0.048 * s, 0.000, 0.052), (0.012, 0.021, 0.026), 0.003, turn=turn, cut=True)
        b.small.append((on(0.048 * s, 0.000, 0.036), 0.038, 230))
        c.ball(on(0.027 * s, -0.136, 0.060), (0.014, 0.011, 0.020), 0.004, turn=turn, cut=True)
    b.small.append((on(0, -0.148, 0.045), 0.055, 260))
    c.limb([on(-0.052, -0.150, 0.030), on(-0.025, -0.163, 0.050), on(0.025, -0.163, 0.050), on(0.052, -0.150, 0.030)], [0.007, 0.0105, 0.0105, 0.007], 0.003, cut=True)
    skin = lambda s, u: c.onto(on(s, u, -0.05), f, True) + f * 0.005  # noqa: E731
    ball(on(0, 0.095, 0.004), (0.058, 0.060, 0.034), 0.02, turn=turn)
    for i in range(6):                                                       # tuft on the brow
        x = (i - 2.5) / 2.5
        bend([skin(0.030 * x + 0.004, 0.150), skin(0.052 * x + 0.007, 0.120), skin(0.050 * x - 0.007, 0.085), skin(0.058 * x + 0.006, 0.052), skin(0.050 * x, 0.022 + 0.022 * abs(x))], [0.008, 0.0100, 0.0100, 0.0095, 0.004], 0.001)
    for i in range(6):                                                       # beard
        x = (i - 2.5) / 2.5
        bend([on(0.046 * x, -0.165, 0.004), on(0.058 * x + 0.008 * (-1) ** i, -0.205, 0.016), on(0.070 * x - 0.006 * (-1) ** i, -0.245, 0.008), on(0.062 * x, -0.292 + 0.045 * abs(x), -0.012)], [0.0120, 0.0130, 0.0120, 0.005], 0.001)
    for pts in ([(-0.045, 0.145, 0.01), (-0.090, 0.182, 0.02), (-0.140, 0.150, 0.01), (-0.160, 0.075, -0.005), (-0.176, -0.012, -0.015)],
                [(0.030, 0.150, 0.01), (0.070, 0.178, 0.025), (0.115, 0.145, 0.025), (0.150, 0.092, 0.015), (0.192, 0.062, 0.005)]):
        bend([on(*q) for q in pts], [0.036, 0.034, 0.030, 0.025, 0.013], 0.008)  # horns
    for s, top, low in ((-1, (0.088, 0.105), (0.118, -0.012)), (1, (0.070, 0.100), (0.098, -0.040))):  # ears: long hanging cups
        a, z = on(s * top[0], top[1], 0.008), on(s * low[0], low[1], 0.006)
        w = unit(z - a)
        q = unit(np.cross(w, f))
        m = (a + z) / 2
        c.ball(m, (0.038, 0.088, 0.024), 0.008, turn=(q, w, np.cross(q, w)))
        c.ball(m + f * 0.022 - w * 0.012, (0.022, 0.058, 0.021), 0.005, turn=(q, w, np.cross(q, w)), cut=True)
    for s, x in ((-1, 0.112), (1, 0.090)):                                     # forelegs hang beside it
        bend([on(s * x, -0.02, -0.045), on(s * x, -0.12, -0.020), on(s * (x - 0.004), -0.205, -0.012)], [0.031, 0.026, 0.029], 0.010)
        limb([on(s * (x - 0.004), -0.205, -0.008), on(s * (x + 0.004), -0.250, 0.002)], [0.032, 0.036], 0.008)
        c.limb([on(s * (x + 0.002), -0.215, 0.034), on(s * (x + 0.005), -0.290, 0.040)], [0.004, 0.007], 0.004, cut=True)


def pipes(b, top, low):
    """Seven reeds in a row, bulging outwards, tied by two bands; `top`, `low` = the ends of the row."""
    t0, t1, l0, l1 = (np.array(q, float) for q in (*top, *low))
    out = unit(np.cross(t1 - t0, (0, 1, 0)))
    at = lambda i, v: (t0 + (t1 - t0) * i / 6) * v + (l0 + (l1 - l0) * i / 6) * (1 - v) + out * 0.030 * math.sin(math.pi * i / 6)  # noqa: E731
    for v in np.linspace(0.02, 0.95, 9):                                      # the stone behind them
        b.limb([at(i, v) - out * 0.040 for i in range(7)], 0.036, 0.012)
    for i in range(7):
        b.limb([at(i, 0.0), at(i, 1.0)], 0.0225, 0.004)
    for v in (0.27, 0.73):
        b.limb([at(i, v + d) + out * 0.013 for d in (-0.018, 0.018) for i in (range(7) if d < 0 else range(6, -1, -1))], 0.0165, 0.004)


def leaves(c, middle, where, size):
    """Leaves with five pointed lobes on a mound: `where` = (angle from the front, distance of the stalk, size); they point outwards and lie on the clay."""
    m = np.array(middle, float)
    lie = lambda q, o=0.0: c.onto((q[0], m[1], q[1]), (0, 1, 0), True) + np.array((0, o, 0))  # noqa: E731
    plan = []
    for a, r, k in where:
        a = math.radians(a)
        root = m[[0, 2]] + np.array((math.sin(a), math.cos(a))) * r
        for turn, long in ((-78, 0.62), (78, 0.62), (-38, 0.86), (38, 0.86), (0, 1.0)):
            q = a + math.radians(turn)
            d = np.array((math.sin(q), math.cos(q))) * size * k * long
            plan.append([lie(root + d * t, o) for t, o in ((0, 0.004), (0.30, 0.010), (0.62, 0.010), (1.0, 0.001))])
    for line in plan:
        n = unit(np.cross(line[3] - line[0], np.cross((0, 1, 0), line[3] - line[0])))
        c.limb(line, [0.012, 0.027, 0.024, 0.003], 0.0025, flat=(n, 0.45))
    for line in plan:
        n = unit(np.cross(line[3] - line[0], np.cross((0, 1, 0), line[3] - line[0])))
        c.limb([q + n * 0.013 for q in line[:3]], [0.004, 0.004, 0.002], 0.004, cut=True)


def pan_hair(b, on):
    """Pointed ears, waves combed back over the temples, short curls behind, and a wreath of broken reeds that stands off the head."""
    c, rng = b.c, np.random.default_rng(12)
    for s in (-1, 1):
        root, tip = on(0.106 * s, -0.062, 0.000), on(0.152 * s, 0.072, -0.030)
        w = unit(tip - root)
        n = unit(on(0.55 * s, 0, 1) - on(0, 0, 0))
        q = unit(np.cross(w, n))
        c.limb([root, root + (tip - root) * 0.45, tip], [0.020, 0.036, 0.006], 0.010, flat=(np.cross(q, w), 0.5))
        c.ball(root + (tip - root) * 0.42 + n * 0.018, (0.018, 0.040, 0.016), 0.006, turn=(q, w, np.cross(q, w)), cut=True)
    centre = on(0, 0.040, -0.030)
    lay = lambda q, o=0.0: (lambda w: c.onto(centre, w, True) + w * o)(unit(on(*q) - centre))  # noqa: E731
    e, n = np.array((0, 0.72, 0.69)), np.array((0, 0.69, -0.72))              # the wreath runs from above the brow to the nape: its long way, and what it looks to
    mid = np.array((0, 0.040, -0.030))
    locks = []
    for s in (-1, 1):                                                         # combed back from the brow and the temples to the wreath
        b.small.append((on(0.090 * s, 0.075, 0.050), 0.062, 380))
        for i in range(8):
            a0 = math.radians(6 + 13.5 * i)
            foot = np.array((s * 0.100 * math.sin(a0), 0.082 * math.cos(a0) + 0.028, 0.082 - 0.062 * math.sin(a0) ** 2))
            goal = mid + 0.135 * (np.array((s, 0, 0)) * math.sin(a0) + e * math.cos(a0))
            pts = [foot + (goal - foot) * t + np.array((0.007 * math.sin(6 * t + i), 0.006 * math.sin(5 * t + 2 * i), 0)) for t in np.linspace(0, 1, 5)]
            locks.append(([lay(q, 0.008) for q in pts], (0.005, 0.0100, 0.0115, 0.0115, 0.011)))
    for i in range(64):                                                      # short curls above and behind the wreath
        w = rng.normal(size=3)
        w /= np.linalg.norm(w)
        if w @ n < 0.12 or (w[1] < -0.55):
            continue
        p = mid + w * 0.14
        t0, way, e1 = rng.uniform(0, math.tau), rng.choice((-1, 1)), unit(np.cross(w, (0.2, 1, 0.1)))
        e2 = np.cross(w, e1)
        locks.append(([lay(p + (e1 * math.cos(t0 + way * q) + e2 * math.sin(t0 + way * q)) * 0.031, 0.004 + 0.004 * math.sin(q)) for q in (0, 0.9, 1.8, 2.7, 3.6)], (0.012, 0.019, 0.021, 0.018, 0.010)))
    for pts, r in locks:
        c.limb(pts, r, 0.0025)
    ring = lambda a, o=0.0: mid + (np.array((1.0, 0, 0)) * (0.128 + o) * math.sin(a) + e * (0.146 + o) * math.cos(a)) + n * 0.012  # noqa: E731
    c.limb([on(*ring(a)) for a in np.linspace(0, math.tau, 33)], 0.012, 0.006)
    zero = on(0, 0, 0)
    m0, e0, s0 = on(*mid), on(*e) - zero, on(1, 0, 0) - zero
    n0 = on(*n) - zero

    def old(p):
        d = p - m0
        h, far = d @ n0, math.hypot(d @ e0, d @ s0)
        wreath = np.clip((far - 0.122) / 0.016, 0, 1) * np.clip((0.085 - abs(h - 0.015)) / 0.02, 0, 1)
        return max(wreath, 0.28 * np.clip(h / 0.05, 0, 1) * (np.linalg.norm(d) < 0.21))  # the hair behind it is grey too
    b.old = old
    for i in range(19):                                                       # broken bundles of reed, three and three
        a = math.tau * (i + 0.5) / 19
        out = unit(ring(a, 0.1) - ring(a))
        lean = e - out * (e @ out)                                            # they lie along the head, their ends towards the brow
        tilt = unit(out * 0.62 + n * rng.uniform(0.10, 0.35) + lean * 0.62 + np.cross(n, out) * rng.uniform(-0.18, 0.18))
        across = unit(np.cross(tilt, n))
        for k in (-1, 0, 1):
            tall = rng.uniform(0.040, 0.062)
            c.limb([on(*(ring(a) + across * 0.0150 * k)), on(*(ring(a) + across * 0.0165 * k + tilt * tall))], (0.0115, 0.0120), 0.0025)
    b.bend([lay((0.045, -0.06, -0.15), 0.004), on(0.050, -0.135, -0.125), on(0.075, -0.190, -0.115)], [0.018, 0.020, 0.008], 0.008)


def head(b, eyes, yaw, pitch):
    """`eyes` = the place between the eyes, on the skin."""
    a, p = math.radians(yaw), math.radians(pitch)
    f = np.array((math.sin(a) * math.cos(p), math.sin(p), math.cos(a) * math.cos(p)))
    side = unit(np.cross((0, 1, 0), f))
    up = np.cross(f, side)
    turn, c = (side, up, f), b.c
    H = np.array(eyes, float) - f * 0.100
    on = lambda s, u, d: H + side * s + up * u + f * d  # noqa: E731
    b.ball(on(0, 0.045, -0.030), (0.116, 0.140, 0.142), 0.02, turn=turn)                    # skull
    b.ball(on(0, -0.050, 0.030), (0.085, 0.112, 0.078), 0.04, turn=turn)                    # face
    b.ball(on(0, -0.140, 0.062), (0.046, 0.031, 0.035), 0.030, turn=turn)                    # chin
    for s in (-1, 1):
        b.ball(on(0.062 * s, -0.052, 0.050), (0.040, 0.042, 0.036), 0.040, turn=turn)        # cheeks, raised by the smile
        b.limb([on(0.088 * s, -0.045, -0.020), on(0.060 * s, -0.106, 0.020), on(0.026 * s, -0.138, 0.056)], [0.028, 0.027, 0.024], 0.035)  # jaw
    b.limb([on(0, 0.026, 0.100), on(0, -0.012, 0.118), on(0, -0.044, 0.138)], [0.011, 0.0125, 0.0150], 0.010)  # nose
    for s in (-1, 1):
        b.ball(on(0.017 * s, -0.050, 0.118), (0.0115, 0.0100, 0.0150), 0.005, turn=turn)
        c.ball(on(0.010 * s, -0.062, 0.126), (0.006, 0.006, 0.009), 0.004, turn=turn, cut=True)
        b.limb([on(0.018 * s, 0.030, 0.104), on(0.052 * s, 0.047, 0.096), on(0.094 * s, 0.026, 0.056)], [0.012, 0.0155, 0.011], 0.010)  # brow
        e = c.onto(on(0.054 * s, 0.0, 0), f, True)
        out = unit(f + side * 0.28 * s)
        c.ball(e + f * 0.005, (0.035, 0.026, 0.021), 0.010, turn=turn, cut=True)
        c.ball(e - out * 0.021, 0.0235, 0.004)
        b.eyes.append((e - out * 0.0232, out, unit(np.cross(up, out)), up))
    skin = lambda s, u, o=0.0: c.onto(on(s, u, 0.02), f, True) + f * o  # noqa: E731
    lips = [skin(q, v) for q, v in ((-0.043, -0.079), (-0.023, -0.088), (0, -0.092), (0.023, -0.088), (0.043, -0.079))]
    c.limb([q + up * 0.0065 for q in lips], [0.0025, 0.0086, 0.0088, 0.0086, 0.0025], 0.004)
    c.limb([q - up * h for q, h in zip(lips, (0.001, 0.0095, 0.0125, 0.0095, 0.001))], [0.0025, 0.0098, 0.0122, 0.0098, 0.0025], 0.004)
    c.limb([skin(-0.030, -0.119, 0.004), skin(0, -0.124, 0.005), skin(0.030, -0.119, 0.004)], [0.003, 0.0050, 0.003], 0.012, cut=True)  # the hollow over the chin
    for s in (-1, 1):                                                         # the corners go in, drawn up
        c.ball(lips[0 if s < 0 else 4] + f * 0.003 + up * 0.002, 0.0035, 0.006, cut=True)
    b.mouth = [q - up * 0.002 + f * 0.004 for q in lips]                      # a little open
    c.limb(b.mouth, [0.002, 0.0048, 0.0060, 0.0048, 0.002], 0.002, cut=True)
    b.small.append((lips[2] - up * 0.003, 0.058, 850))
    return on


def block(profile, step, seed=1):
    """A square stone: `profile` = (half its width, height) from the top edge down. Edges are rubbed off. Returns points and faces, seen from outside."""
    pts, faces, fine = [], [], step < 0.2
    rubbed = lambda q, sharp: max(0, rough(q, 8, seed) + 0.5 * rough(q, 21, seed + 4) - 0.10) * (0.045 if sharp else 0.012) if fine else 0.0  # noqa: E731

    def sheet(rows):
        base, n = len(pts), len(rows[0])
        pts.extend(q for r in rows for q in r)
        faces.extend((base + i * n + k, base + i * n + k + 1, base + (i + 1) * n + k + 1, base + (i + 1) * n + k) for i in range(len(rows) - 1) for k in range(n - 1))
    n = max(1, round(2 * profile[0][0] / step))
    side = np.linspace(-1, 1, n + 1)

    def worn(u, v, w, h, sharp):
        d = rubbed((u, v, w), sharp)
        corner = max(0, min(abs(u), abs(w)) / h - 0.93) * 1.6 if fine else 0
        return (u * (1 - d / h - corner * d * 6), v - d * 0.5 * sharp, w * (1 - d / h - corner * d * 6))
    a, v = profile[0]
    sheet([[worn(a * x, v, a * z, a, 1) if max(abs(x), abs(z)) == 1 else (a * x, v, a * z) for x in side] for z in side[::-1]])
    for ca, sa in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        run = [0]                                                             # a sheet of its own from edge to edge, so that edges stay sharp
        for i in range(1, len(profile)):
            run.append(i)
            way = [math.atan2(profile[b][1] - profile[a][1], profile[b][0] - profile[a][0]) for a, b in zip((i - 1, i), (i, i + 1)) if b < len(profile)]
            if len(way) < 2 or abs(math.remainder(way[1] - way[0], math.tau)) > 0.6:
                sheet([[worn((ca * x + sa) * profile[k][0], profile[k][1], (-sa * x + ca) * profile[k][0], profile[k][0], k in (0, 1)) for x in side] for k in reversed(run)])
                run = [i]
    return np.array(pts), np.array(faces)


def weathered(green=None, old=None, mouth=None, eyes=()):
    """White paint after the photos of 2012: grey where rain stands, dark in the creases, fine dark runs below knees, elbows and breast;
    `green` = (place, reach) where orange lichen sits; `old(p)` = 0..1, how far a place has lost its paint, as the wreath; `mouth` = the line between the lips, which stays dark."""
    line = np.array(mouth) if mouth else None
    if mouth:                                                                 # no lichen on mouth, eyes and nose
        between = np.mean([q[0] for q in eyes], 0)
        bare = np.array([*mouth, *(q[0] for q in eyes), between, between * 0.45 + np.array(mouth[2]) * 0.55])
    paint, tint, dirt = np.array((0.80, 0.780, 0.715)), np.array((0.40, 0.375, 0.325)), np.array((0.10, 0.095, 0.075))

    def at(p, n, free):
        fine = 0.5 + 0.5 * rough(p, 13, 3)
        rain = max(0, n[1]) ** 1.5 * free
        low = np.clip(1 - (p[1] - SLAB) / 0.10, 0, 1)
        c = paint * (1 + 0.03 * rough(p, 6, 1))
        c = c + (tint - c) * min(0.62, 0.30 * rain * fine + 0.36 * low * fine)
        fleck = np.clip(3.0 * rough(p, 24, 31) + 0.9 * rough(p, 7, 32) - 0.05, 0, 1) * np.clip(n[1] * 1.3 + 0.35, 0, 1)
        c = c + (np.array((0.19, 0.18, 0.13)) - c) * 0.62 * fleck * np.clip(1.3 - 0.6 * free, 0.5, 1)  # where rain dries: knees, shoulders, feet
        run = max(0, rough((p[0] * 34, p[1] * 1.8, p[2] * 34), 1, 7) - 0.15) * np.clip(-n[1] * 1.6 + 0.35, 0, 1)
        c = c + (dirt * 1.8 - c) * min(0.62, 1.25 * run)
        if old:
            c = c + (np.array((0.160, 0.152, 0.108)) * max(0.35, 0.95 + 1.5 * rough(p, 17, 14)) - c) * 0.92 * old(np.array(p))
        hollow = np.clip((0.95 - free) / 0.52, 0, 1)
        mild = np.clip(1.6 - math.dist(p, green[0]) / 0.075, 0, 1) if green else 0          # in the face deep dirt looks like a grimace
        c = c + (np.array((0.205, 0.215, 0.165)) - c) * (0.5 - 0.35 * mild) * np.clip((0.62 - free) / 0.3, 0, 1) * np.clip(0.5 + rough(p, 8, 9), 0, 1)
        chin = np.clip(2.2 - math.dist(p, np.array(green[0]) - (0, 0.115, 0)) / 0.075, 0, 1) if green else 0
        under = np.clip(-n[1] * (1.5 + 1.3 * chin) - 0.05 + 0.25 * chin, 0, 1)                           # under chin, wrist and arm a dark fringe in upright stripes, which rain never washes
        fringe = under * np.clip(0.70 + 2.2 * rough((p[0] * 46, p[1] * 5, p[2] * 46), 1, 21), 0.08 + 0.77 * chin, 1) * np.clip(1.5 + 0.4 * chin - 0.7 * free, 0, 1)
        if line is not None and math.dist(p, green[0]) < 0.16:                 # under the chin, not under the cheeks
            fringe *= 0.12 + 0.88 * np.clip((line[2][1] - 0.022 - p[1]) / 0.020, 0, 1)
        c = c + (np.array((0.070, 0.074, 0.038)) - c) * (0.80 + 0.14 * chin) * min(1, fringe)
        if line is not None:
            a, d = line[:-1], line[1:] - line[:-1]
            t = np.clip(((np.array(p) - a) * d).sum(1) / (d * d).sum(1), 0, 1)
            c = c + (dirt * 1.6 - c) * 0.60 * np.clip((0.0065 - np.linalg.norm(a + d * t[:, None] - p, axis=1).min()) / 0.004, 0, 1)
        c = c + (dirt - c) * min(0.90, 0.88 * hollow) * (1 - 0.75 * mild)
        for o, out, _, up in (q[:4] for q in eyes):                            # the ball lies in the upper lid's shade, whatever the light
            d = np.array(p) - o
            if np.linalg.norm(d) < 0.0262 * (eyes[0][4] if len(eyes[0]) > 4 else 1) and d @ out > 0:
                c = c * (1 - 0.62 * np.clip((d @ up / 0.025 - 0.20) / 0.34, 0, 1))
        if green:
            near = np.clip(1.4 - math.dist(p, green[0]) / green[1], 0, 1) * max(0, n[1] + 0.2) * max(0, rough(p, 26, 5) + 0.05) * (1 if line is None else np.clip(np.linalg.norm(bare - p, axis=1).min() / 0.034 - 1, 0, 1))
            c = c + (np.array((0.44, 0.27, 0.05)) - c) * min(0.75, 3.2 * near)
        return (*c, 0.9)
    return at


def ball_of(middle, reach):
    m = np.array(middle, float)
    return lambda p, less=0: np.linalg.norm(p - m, axis=1) < reach - less


def small_eyes(places, fine):
    """A person's open eyes: the ball shows in an almond between two lids, the upper one with a fold over it. Exact pieces, no thinning blunts them."""
    pts, faces, R = [], [], 0.0250

    def sheet(rows):
        base, n = len(pts), len(rows[0])
        pts.extend(q for r in rows for q in r)
        faces.extend((base + i * n + k, base + i * n + k + 1, base + (i + 1) * n + k + 1, base + (i + 1) * n + k) for i in range(len(rows) - 1) for k in range(n - 1))
    for o, out, a, up in places:
        on = lambda q, h, r: o + R * r * (out * math.cos(q) * math.cos(h) + a * math.sin(q) * math.cos(h) * 1.12 + up * math.sin(h))  # noqa: B023
        xs = np.linspace(-1, 1, 13 if fine else 7)
        turn = [math.radians(62) * x for x in xs]
        top = [math.radians(42) * max(0, 1 - abs(x) ** 2.3) ** 0.8 for x in xs]
        low = [-math.radians(38) * max(0, 1 - abs(x) ** 2.2) ** 0.8 for x in xs]
        sheet([[on(q, b + (t - b) * k, 1.0) for q, t, b in zip(turn, top, low)] for k in np.linspace(-0.15, 1.15, 6 if fine else 3)])
        d = math.radians
        sheet([[on(q, t + d(h), r) for q, t in zip(turn, top)] for h, r in (((-1, 0.98), (0, 1.12), (9, 1.17), (17, 1.09), (24, 1.13), (40, 0.94)) if fine else ((-1, 0.98), (4, 1.16), (36, 0.94)))])
        sheet([[on(q, b - d(h), r) for q, b in zip(turn, low)] for h, r in reversed(((-1, 0.99), (2, 1.030), (9, 1.035), (30, 0.92)) if fine else ((-1, 0.99), (4, 1.035), (28, 0.92)))])
    return np.array(pts), np.array(faces)


FIGURES = {  # clay, face, parts with a number of triangles of their own: (middle, reach, number), and the number for the rest
    'pan': (pan, (-0.085, 2.135, 0.055),
            (((-0.060, 2.020, 0.030), 0.075, 480), ((-0.078, 2.125, 0.060), 0.118, 1750), ((0.0, 2.20, -0.06), 0.26, 2000), ((-0.48, 0.84, -0.03), 0.24, 1250), ((-0.255, 1.82, 0.03), 0.16, 800),
             ((-0.50, 1.02, -0.19), 0.14, 350), ((0.055, 0.42, 0.40), 0.15, 520), ((0.26, 0.30, -0.18), 0.16, 420), ((-0.19, 0.48, 0.02), 0.24, 500), ((0, 0.20, 0.40), 0.34, 560), ((0.315, 1.80, -0.15), 0.155, 480)), 2790),
}


def build(name):
    clay, face, own, rest = FIGURES[name]
    slab = lambda step: block(((0.545, SLAB), (0.560, SLAB - 0.025), (0.565, 0.0)), step, 5)  # noqa: E731
    whole = slab(0.05)

    def body(step):
        b = clay(step)
        skin = whole_only(*b.c.surface(True))
        top = skin[0][skin[1]]
        gone = ((np.abs(top[..., 0]) < 0.53) & (np.abs(top[..., 2]) < 0.53) & (top[..., 1] < SLAB - 0.012)).all(1)
        return skin, (skin[0], skin[1][~gone]), b

    (closed, fine, b), parts = body(0.0056), []
    places, colour = b.eyes, weathered((face, 0.20), b.old, getattr(b, 'mouth', None), b.eyes)
    for level, share, step in (('near', 0.865, 0.14), ('mid', 0.25, 0.28), ('far', 0.062, 1.2)):
        part, skin = Part(f'{name}.{level}'), fine
        if level == 'far':
            finish(part, None, 700, colour, closed, around=[whole], soft=0.022, lift=0.005)
        else:
            finish(part, None, round(rest * share), colour, closed, around=[whole], soft=0.0050, lift=0.004, keep=lambda p: ~((np.abs(p[:, 0]) < 0.53) & (np.abs(p[:, 2]) < 0.53) & (p[:, 1] < SLAB - 0.012)), shares=[(ball_of(m, r), round(n * share)) for m, r, n in (*b.small, *own)])
            finish(part, None, 10 ** 9, colour, small_eyes(places, level == 'near'), around=[skin], sure=True)
        finish(part, None, 10 ** 9, colour, slab(step), around=[skin], sure=True, crisp=True)
        parts.append(part)
    export(os.path.join(HERE, f'../../../public/models/props/figure-{name}.glb'), parts, box=(0.36, 0.28))


PLINTH = ((0.615, 0.0), (0.630, -0.012), (0.630, -0.094), (0.594, -0.100), (0.575, -0.125), (0.545, -0.165), (0.540, -0.196), (0.562, -0.204), (0.568, -0.220),
          (0.560, -0.238), (0.528, -0.248), (0.524, -0.262), (0.517, -0.877), (0.532, -0.884), (0.545, -0.925), (0.590, -0.975), (0.612, -0.985), (0.614, -1.000),
          (0.636, -1.008), (0.641, -1.026), (0.636, -1.044), (0.638, -1.197), (0.655, -1.204), (0.672, -1.245), (0.710, -1.286), (0.718, -1.300), (0.718, -1.509),
          (0.719, -1.516), (0.719, -1.750))  # half its width and height under the figure's slab, measured in two photos (the foot 0.737, here 0.719: its corners reach out of the baked solid body, an octagon of 0.75); the last piece stands in the ground


def garland(step=0.007):
    """One side of the plinth: rings at the corners, a bunch hanging from each, and a swag of leaves and fruit between them. u along the side, v as above, w out of it."""
    c, rng, face = Clay((-0.56, -0.86, -0.03), (0.56, -0.24, 0.13), step), np.random.default_rng(6), 0.0
    c.ball((0, -0.55, -0.55), (3.0, 3.0, 0.52), 0.01)                          # stone behind; it stays inside the block

    def leaf(at, way, long, wide, lift):
        d = np.array((math.cos(way), math.sin(way), 0))
        a = np.array((*at, face + lift))
        c.limb([a - d * long * 0.4, a + d * long * 0.1 + (0, 0, 0.008), a + d * long * 0.6 - (0, 0, 0.012)], [wide * 0.5, wide, wide * 0.18], 0.0025, flat=((0, 0, 1), 0.55))
    for s in (-1, 1):
        x = 0.425 * s
        c.limb([(x + 0.047 * math.sin(a), -0.318 + 0.050 * math.cos(a), face + 0.016) for a in np.linspace(0, math.tau, 13)], 0.0155, 0.004)
        c.limb([(x, -0.255, face + 0.01), (x, -0.290, face + 0.024)], 0.017, 0.004)
        c.limb([(x, -0.37, face), (x, -0.50, face + 0.012), (x, -0.70, face)], [0.044, 0.070, 0.030], 0.01, flat=((0, 0, 1), 0.55))
        for i in range(13):
            t = i / 12
            leaf((x + 0.048 * math.sin(i * 2.4), -0.385 - 0.29 * t), -math.pi / 2 + 0.9 * math.sin(i * 2.4), 0.078, 0.027, 0.034 - 0.014 * t)
        c.ball((x, -0.715, face + 0.012), (0.022, 0.030, 0.020), 0.004)
    line = lambda t: np.array((0.40 * t, -0.355 - 0.300 * (1 - abs(t) ** 1.9)))  # noqa: E731
    thick = lambda t: 0.034 + 0.076 * (1 - abs(t) ** 1.2)  # noqa: E731
    ts = np.linspace(-1, 1, 15)
    c.limb([(*line(t), face) for t in ts], [thick(t) for t in ts], 0.012, flat=((0, 0, 1), 0.55))
    for i in range(34):
        t = -0.97 + 1.94 * i / 33
        side = (-1, 0, 1)[i % 3]
        p, q = line(t), line(t + 0.02) - line(t - 0.02)
        way = math.atan2(q[1], q[0]) + (math.pi if t > 0 else 0)
        off = np.array((-math.sin(way), math.cos(way))) * side * thick(t) * 0.75
        leaf(p + off, way + side * 0.75 + rng.uniform(-0.25, 0.25), 0.092, 0.029, 0.026 + 0.012 * (side == 0) * (1 - abs(t)))
    for t, o, size in ((0.0, 0.0, 0.046), (-0.17, 0.035, 0.038), (0.16, 0.038, 0.036), (-0.15, -0.045, 0.040), (0.15, -0.042, 0.038), (0.0, 0.074, 0.030), (0.01, -0.082, 0.032),
                       (-0.32, 0.012, 0.036), (0.31, -0.008, 0.038), (-0.30, -0.055, 0.026), (0.30, 0.055, 0.026), (-0.47, 0.0, 0.028), (0.46, 0.012, 0.028)):  # fruit and flowers, thickest in the middle
        c.ball((*(line(t) + (0, o)), face + 0.052 - 0.030 * abs(t)), (size, size, size * 0.9), 0.002)
        if size > 0.037:                                                      # a flower: a dent with a bud in it
            c.ball((*(line(t) + (0, o)), face + 0.052 - 0.030 * abs(t) + size), size * 0.55, 0.003, cut=True)
            c.ball((*(line(t) + (0, o)), face + 0.052 - 0.030 * abs(t) + size * 0.62), size * 0.30, 0.001)
    return c


def stepped(colour):
    """The plinth's own weather: cap and steps have lost their paint and are grey and green, most where they lie flat and near the ground."""
    grey, moss = np.array((0.115, 0.112, 0.088)), np.array((0.070, 0.082, 0.034))

    def at(p, n, free):
        c = np.array(colour(p, n, free)[:3])
        spots = 0.5 + 0.5 * rough(p, 5, 11)
        cap, foot = np.clip((p[1] + 0.12) / 0.03, 0, 1), np.clip((-1.02 - p[1]) / 0.06, 0, 1)
        bare = max(cap * (0.55 + 0.35 * spots), foot * (0.55 + 0.35 * spots + 0.20 * np.clip((-1.25 - p[1]) / 0.05, 0, 1)), max(0, n[1]) * 0.6 * spots)
        c = c + (grey * (0.85 + 0.4 * spots) - c) * min(0.92, bare)
        green = np.clip((-1.05 - p[1]) / 0.6, 0, 1) * np.clip(rough(p, 7, 12) + 0.35, 0, 1) * 1.0 + max(0, n[1]) * foot * 0.55 * spots
        c = c + (moss - c) * min(0.7, green)
        return (*c, 0.9)
    return at


def build_plinth():
    fine, parts, colour = whole_only(*garland().surface(True)), [], stepped(weathered())
    out = lambda p, k: np.stack([p[:, 0] * (1, 0, -1, 0)[k] + (p[:, 2] + 0.516) * (0, 1, 0, -1)[k], p[:, 1], -p[:, 0] * (0, 1, 0, -1)[k] + (p[:, 2] + 0.516) * (1, 0, -1, 0)[k]], 1)  # noqa: E731
    whole = block(PLINTH, 0.2, 9)
    for level, budget, step in (('near', 1100, 0.26), ('mid', 280, 0.64), ('far', 0, 9)):
        part = Part(f'garland-plinth.{level}')
        shape = PLINTH if level != 'far' else tuple(PLINTH[i] for i in (0, 2, 11, 12, 17, 21, 25, 28))
        finish(part, None, 10 ** 9, colour, block(shape, step, 9), around=[(out(fine[0], k), fine[1]) for k in range(4)] if budget else None, sure=True, crisp=True)
        for k in range(4 if budget else 0):
            finish(part, None, budget, colour, (out(fine[0], k), fine[1]), around=[whole], soft=0.0065 if level == 'near' else 0.020, lift=0.003, keep=lambda p, k=k: (p @ np.array(((0, 0, 1), (1, 0, 0), (0, 0, -1), (-1, 0, 0))[k])) > 0.516 - 0.004)
        parts.append(part)
    export(os.path.join(HERE, '../../../public/models/props/garland-plinth.glb'), parts, box=(0.36, 0.28))


if __name__ == '__main__':
    asked = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for one in asked or ('plinth', *FIGURES):
        build_plinth() if one == 'plinth' else build(one)
