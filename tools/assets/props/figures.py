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


def head(b, eyes, yaw, pitch, roll=0, woman=False):
    """`eyes` = the place between the eyes, on the skin; `roll` leans the head towards its left ear."""
    a, p = math.radians(yaw), math.radians(pitch)
    f = np.array((math.sin(a) * math.cos(p), math.sin(p), math.cos(a) * math.cos(p)))
    side = unit(np.cross((0, 1, 0), f))
    up = np.cross(f, side)
    q = math.radians(roll)
    side, up = side * math.cos(q) - up * math.sin(q), up * math.cos(q) + side * math.sin(q)
    turn, c = (side, up, f), b.c
    H = np.array(eyes, float) - f * 0.100
    on = lambda s, u, d: H + side * s + up * u + f * d  # noqa: E731
    b.ball(on(0, 0.045, -0.030), (0.116, 0.140, 0.142), 0.02, turn=turn)                    # skull
    if woman:                                                                 # an oval, a small chin, a straight thin nose
        b.ball(on(0, -0.045, 0.028), (0.082, 0.110, 0.080), 0.04, turn=turn)
        b.ball(on(0, -0.136, 0.060), (0.032, 0.026, 0.032), 0.032, turn=turn)
        for s in (-1, 1):
            b.ball(on(0.050 * s, -0.056, 0.054), (0.036, 0.042, 0.036), 0.045, turn=turn)
            b.limb([on(0.082 * s, -0.040, -0.015), on(0.052 * s, -0.102, 0.022), on(0.018 * s, -0.134, 0.056)], [0.026, 0.024, 0.022], 0.035)
        b.ball(on(0, -0.090, 0.066), (0.044, 0.036, 0.034), 0.030, turn=turn)   # an even ground for the mouth
        b.limb([on(0, 0.030, 0.100), on(0, -0.012, 0.117), on(0, -0.045, 0.134)], [0.009, 0.0100, 0.0120], 0.010)
    else:
        b.ball(on(0, -0.050, 0.030), (0.085, 0.112, 0.078), 0.04, turn=turn)                    # face
        b.ball(on(0, -0.140, 0.062), (0.046, 0.031, 0.035), 0.030, turn=turn)                    # chin
        for s in (-1, 1):
            b.ball(on(0.062 * s, -0.052, 0.050), (0.040, 0.042, 0.036), 0.040, turn=turn)        # cheeks, raised by the smile
            b.limb([on(0.088 * s, -0.045, -0.020), on(0.060 * s, -0.106, 0.020), on(0.026 * s, -0.138, 0.056)], [0.028, 0.027, 0.024], 0.035)  # jaw
        b.limb([on(0, 0.026, 0.100), on(0, -0.012, 0.118), on(0, -0.044, 0.138)], [0.011, 0.0125, 0.0150], 0.010)  # nose
    for s in (-1, 1):
        b.ball(on((0.013 if woman else 0.017) * s, -0.050, 0.118), (0.0090, 0.0085, 0.0130) if woman else (0.0115, 0.0100, 0.0150), 0.005, turn=turn)
        c.ball(on(0.010 * s, -0.062, 0.126), (0.006, 0.006, 0.009), 0.004, turn=turn, cut=True)
        if woman:
            b.limb([on(0.016 * s, 0.036, 0.098), on(0.052 * s, 0.051, 0.090), on(0.092 * s, 0.032, 0.054)], [0.009, 0.0125, 0.010], 0.016)
        else:
            b.limb([on(0.018 * s, 0.030, 0.104), on(0.052 * s, 0.047, 0.096), on(0.094 * s, 0.026, 0.056)], [0.012, 0.0155, 0.011], 0.010)  # brow
        e = c.onto(on(0.054 * s, 0.0, 0), f, True)
        out = unit(f + side * 0.28 * s)
        c.ball(e + f * 0.005, (0.035, 0.026, 0.021), 0.010, turn=turn, cut=True)
        c.ball(e - out * 0.021, 0.0235, 0.004)
        b.eyes.append((e - out * 0.0232, out, unit(np.cross(up, out)), up))
    skin = lambda s, u, o=0.0: c.onto(on(s, u, 0.02), f, True) + f * o  # noqa: E731
    lips = [skin(q, v) for q, v in (((-0.034, -0.088), (-0.018, -0.089), (0, -0.091), (0.018, -0.089), (0.034, -0.088)) if woman else ((-0.043, -0.079), (-0.023, -0.088), (0, -0.092), (0.023, -0.088), (0.043, -0.079)))]
    if woman:                                                                 # both sides alike, on an even bow
        lips = [lips[2] + side * q + up * v - f * (0.009 * (q / 0.028) ** 2) for q, v in ((-0.028, 0.003), (-0.015, 0.002), (0, 0), (0.015, 0.002), (0.028, 0.003))]
    c.limb([q + up * (0.0078 if woman else 0.0065) for q in lips], [0.0045, 0.0090, 0.0094, 0.0090, 0.0045] if woman else [0.0025, 0.0086, 0.0088, 0.0086, 0.0025], 0.006 if woman else 0.004)
    c.limb([q - up * h for q, h in zip(lips, (0.001, 0.0095, 0.0125, 0.0095, 0.001))], [0.0025, 0.0098, 0.0122, 0.0098, 0.0025], 0.004)
    c.limb([skin(-0.030, -0.119, 0.004), skin(0, -0.124, 0.005), skin(0.030, -0.119, 0.004)], [0.003, 0.0050, 0.003], 0.012, cut=True)  # the hollow over the chin
    for s in (-1, 1):                                                         # the corners go in, drawn up
        c.ball(lips[0 if s < 0 else 4] + f * (0.005 if woman else 0.003) + up * 0.002, 0.0035, 0.006, cut=True)
    b.mouth = [q - up * 0.002 + f * 0.004 for q in lips]                      # a little open
    c.limb(b.mouth, [0.003, 0.0050, 0.0056, 0.0050, 0.003] if woman else [0.002, 0.0048, 0.0060, 0.0048, 0.002], 0.002, cut=True)
    b.small.append((lips[2] - up * 0.003, 0.058, 850))
    return on


def bosom(b, hips, waist, chest, left, right, neck):
    """A woman's trunk, `left`, `right` = the shoulders."""
    H, W, C, L, R, N = (np.array(q, float) for q in (hips, waist, chest, left, right, neck))
    across = unit(L - R)
    spine = unit(C - W)
    out = unit(np.cross(across, spine))
    turn = (across, np.cross(out, across), out)
    b.ball(H, (0.240, 0.190, 0.215), 0.06)
    b.ball((H + W) / 2, (0.205, 0.180, 0.175), 0.10, turn=turn)
    b.ball(W, (0.195, 0.200, 0.180), 0.10, turn=turn)
    b.ball(C, (0.225, 0.225, 0.190), 0.10, turn=turn)
    top = (L + R) / 2
    b.limb([R + across * 0.03, top - out * 0.01, L - across * 0.03], [0.078, 0.092, 0.078], 0.08)
    for s in (-1, 1):
        b.limb([N - spine * 0.02, top + across * 0.17 * s + spine * 0.035 - out * 0.02], [0.080, 0.066], 0.07)
        b.ball(C + across * (0.128 * s) + spine * 0.022 + out * 0.170, (0.098, 0.096, 0.094), 0.035, turn=turn)
        b.ball(C + across * (0.146 * s) + spine * 0.022 + out * 0.264, 0.0115, 0.010)
    b.limb([C - out * 0.195 + spine * 0.18, W - out * 0.185], [0.014, 0.016], 0.03, cut=True)
    b.ball(W + out * 0.182 - spine * 0.05, 0.010, 0.012, cut=True)
    return across, spine, out


def blossom(b, at, way, size, petals=5, open=0.55):
    """A flower: petals round a button. `way` = where it looks, `open` 0 = a bud, 1 = flat."""
    n = unit(way)
    e = unit(np.cross(n, (0.31, 0.9, 0.2)))
    g, m = np.cross(n, e), np.array(at, float)
    b.ball(m, (size * 0.62, size * 0.62, size * 0.45), size * 0.08, turn=(e, g, n))
    for i in range(petals):
        a = math.tau * i / petals
        d = e * math.cos(a) + g * math.sin(a)
        lie = unit(d * open + n * (1 - open))
        side = unit(np.cross(d, n))
        b.ball(m + d * size * 0.52 + n * size * 0.10, (size * 0.36, size * 0.48, size * 0.15), size * 0.03, turn=(side, lie, unit(np.cross(side, lie))))
    b.ball(m + n * size * 0.42, size * 0.20, size * 0.02)


def rose(b, at, way, size):
    """A rose: petals that wrap round each other, open in the middle."""
    n = unit(way)
    e = unit(np.cross(n, (0.31, 0.9, 0.2)))
    g, m = np.cross(n, e), np.array(at, float)
    b.ball(m, size * 0.80, size * 0.08)
    for ring, (many, r, up, big) in enumerate(((5, 0.74, -0.05, 0.52), (4, 0.52, 0.34, 0.42), (3, 0.28, 0.58, 0.30))):
        for i in range(many):
            a = math.tau * (i / many) + ring * 0.7
            d = e * math.cos(a) + g * math.sin(a)
            side = unit(np.cross(d, n))
            lie = unit(n * 0.9 + d * (0.35 - 0.2 * ring))
            b.ball(m + (d * r + n * up) * size, (size * big, size * big, size * 0.13), size * 0.03, turn=(side, lie, unit(np.cross(side, lie))))
    b.c.ball(m + n * size * 0.92, size * 0.20, size * 0.05, cut=True)


def leaf_on(b, root, tip, out, wide=0.022):
    root, tip = np.array(root, float), np.array(tip, float)
    n = unit(out)
    b.limb([root, root * 0.55 + tip * 0.45 + n * 0.006, tip], [wide * 0.55, wide, wide * 0.18], 0.003, flat=(n, 0.40))
    b.c.limb([root + n * 0.010, root * 0.3 + tip * 0.7 + n * 0.010], [0.0028, 0.0022], 0.003, cut=True)


class Larger:
    """The same clay with everything `k` times as large about a point: for a head whose recipe is written in one size."""
    def __init__(self, b, k, about):
        self.b, self.k, self.o, self.small, self.eyes, self.c = b, k, np.array(about, float), [], [], self

    def out(self, p):
        return self.o + (np.array(p, float) - self.o) * self.k

    def ball(self, m, size, k=0.0, **o):
        self.b.c.ball(self.out(m), tuple(np.array(size, float) * self.k) if np.ndim(size) else size * self.k, k * self.k, **o)

    def limb(self, pts, radii, k=0.0, **o):
        self.b.c.limb([tuple(self.out(p)) for p in pts], [q * self.k for q in radii] if np.ndim(radii) else radii * self.k, k * self.k, **o)

    def bend(self, pts, radii, k=0.03, steps=14, **o):
        self.b.bend([tuple(self.out(p)) for p in pts], [q * self.k for q in radii], k * self.k, steps, **o)

    def onto(self, m, way, last=False):
        return self.o + (self.b.c.onto(self.out(m), way, last) - self.o) / self.k

    def done(self):
        self.b.small += [(self.out(m), reach * self.k, n) for m, reach, n in self.small]
        self.b.eyes += [(self.out(o), out, a, up, self.k) for o, out, a, up in self.eyes]
        self.b.mouth = [self.out(q) for q in self.mouth]
        self.b.old = lambda p: self.old(self.o + (p - self.o) / self.k)


def flora_hair(b, on):
    """Full waves from the parting back over the ears to a knot at the nape, a rose with leaves over the brow on her left."""
    c = b.c
    zero = on(0, 0, 0)
    way = lambda q: on(*q) - zero  # noqa: E731
    turn = (way((1, 0, 0)), way((0, 1, 0)), way((0, 0, 1)))
    b.ball(on(0, 0.074, -0.050), (0.132, 0.124, 0.140), 0.02, turn=turn)
    for s in (-1, 1):
        b.ball(on(0.116 * s, -0.004 - 0.014 * (s < 0), -0.050), (0.052, 0.084, 0.080), 0.04, turn=turn)       # it stands off over the ears
        b.small.append((on(0.115 * s, 0.020, 0.010), 0.085, 560))
        b.limb([on(0.094 * s, -0.030, 0.026), on(0.099 * s, -0.056, 0.030), on(0.092 * s, -0.080, 0.032)], [0.015, 0.013, 0.012], 0.005)  # the ear's lobe shows
    centre = on(0, 0.020, -0.045)
    lay = lambda q, o=0.0: (lambda w: c.onto(centre, w, True) + w * o)(unit(on(*q) - centre))  # noqa: E731
    locks = []
    for s in (-1, 1):
        for i in range(9):                                                    # each from the parting along the face, over the ear and back
            t = i / 8
            way_ = np.array([(0.010 * s, 0.112 + 0.03 * t, 0.085 - 0.19 * t), (s * (0.056 + 0.02 * t), 0.098 + 0.022 * t, 0.076 - 0.15 * t), (s * (0.098 + 0.02 * t), 0.048 + 0.034 * t, 0.046 - 0.11 * t),
                             (s * (0.126 + 0.008 * t), -0.012 + 0.040 * t, 0.006 - 0.08 * t), (s * (0.124 - 0.01 * t), -0.074 + 0.040 * t, -0.034 - 0.07 * t), (s * (0.080 - 0.02 * t), -0.100 + 0.030 * t, -0.105 - 0.03 * t)])
            lock = []
            for q in np.linspace(0, 5, 14):
                x, y, z = (np.interp(q, range(6), way_[:, j]) for j in range(3))
                bow = math.sin(3.3 * q + 0.22 * i + 0.9 * (s < 0)) * min(1, q)
                lock.append(lay((x, y + 0.010 * bow, z + 0.006 * bow), 0.005 + 0.0060 * math.cos(3.3 * q + 0.22 * i)))
            locks.append(lock)
    for i, pts in enumerate(locks):                                           # raised locks, and between them grooves
        if i % 9 % 2 == 0:
            b.bend(pts, [0.009 + 0.0115 * math.sin(math.pi * min(1, 0.08 + 0.9 * k / 13)) for k in range(14)], 0.004, 3)
    for i, pts in enumerate(locks):
        if i % 9 % 2:
            b.bend([np.array(q) + unit(np.array(q) - centre) * 0.003 for q in pts], [0.004 + 0.0065 * math.sin(math.pi * min(1, 0.08 + 0.9 * k / 13)) for k in range(14)], 0.005, 3, cut=True)
    for s in (-1, 1):                                                         # seen from below: grooves run out from the face over the front of it
        for j in range(6):
            y = 0.040 - 0.026 * j
            b.bend([lay((s * (0.086 + 0.015 * k), y - 0.006 * k + 0.006 * math.sin(2.2 * k + j), 0.052 - 0.020 * k), 0.005) for k in range(5)], [0.004, 0.0100, 0.0115, 0.0110, 0.004], 0.006, 4, cut=True)
    b.ball(on(0.0, -0.070, -0.160), (0.080, 0.066, 0.058), 0.02)                 # the knot
    for i in range(5):
        a = math.tau * i / 5
        b.bend([on(0.052 * math.cos(a + k), -0.070 + 0.046 * math.sin(a + k), -0.190 + 0.012 * abs(k - 1)) for k in (0, 0.8, 1.6, 2.4)], [0.010, 0.016, 0.016, 0.009], 0.003, 5)
    rose(b, on(0.026, 0.186, 0.098), way((0.10, 0.36, 0.93)), 0.052)
    for x, y, z, u, v, w_, wide in ((0.000, 0.176, 0.090, -0.072, 0.156, 0.092, 0.027), (-0.012, 0.196, 0.075, -0.098, 0.182, 0.050, 0.026), (-0.060, 0.166, 0.070, -0.124, 0.128, 0.040, 0.022), (0.016, 0.152, 0.106, -0.030, 0.114, 0.112, 0.022),
                                    (0.034, 0.146, 0.106, 0.046, 0.092, 0.108, 0.023), (0.058, 0.156, 0.094, 0.098, 0.104, 0.078, 0.025), (0.072, 0.176, 0.076, 0.134, 0.136, 0.036, 0.025), (0.090, 0.130, 0.064, 0.130, 0.064, 0.044, 0.022),
                                    (0.050, 0.216, 0.066, 0.078, 0.250, 0.030, 0.024), (0.004, 0.220, 0.066, -0.030, 0.240, 0.030, 0.024)):   # broad leaves along the brow, one over the other
        leaf_on(b, on(x, y, z), on(u, v, w_), way((0.1, 0.40, 0.9)), wide)
    m0, u0, f0 = on(0, 0.03, -0.03), way((0, 1, 0)), way((0, 0, 1))

    def old(p):
        d = p - m0
        return 0.62 * float(np.clip(((d @ u0) * 0.55 - (d @ f0) + 0.022) / 0.03, 0, 1) * np.clip((0.26 - np.linalg.norm(d)) / 0.03, 0, 1) * np.clip((d @ u0 + 0.17) / 0.02, 0, 1))
    b.old = old


def flora(step=0.0085):
    b = Body(step, (-0.64, -0.01, -0.62), (0.66, 2.66, 0.66))
    ball, limb, bend, c = b.ball, b.limb, b.bend, b.c
    # ---- the rock she sits on, and the flat step hewn for her left foot
    limb([(0.02, 0.14, -0.14), (0.01, 0.55, -0.16), (0.02, 0.90, -0.17)], [0.310, 0.270, 0.260], 0.06)
    for y, a, e, w, far in ((0.428, 0.105, 0.265, 0.040, 0.290), (0.350, 0.110, 0.270, 0.075, 0.262), (0.270, 0.100, 0.285, 0.085, 0.265), (0.205, 0.085, 0.305, 0.085, 0.285)):
        b.sheet([[(a, y, -0.12), (a - 0.005, y, 0.10), (a + 0.010, y, far)], [(e + 0.06, y, -0.12), (e, y, 0.10), (e - 0.010, y, far)]], 7, (w, w, w), 0.035)
    rng = np.random.default_rng(3)
    for i in range(420):                                                      # chiselled pits
        a, y = rng.uniform(-2.6, 1.9), rng.uniform(0.21, 0.76)
        w = np.array((math.sin(a), 0, math.cos(a)))
        c.ball(c.onto(np.array((0.12, y, 0.02)), w, True), (0.009, 0.012, 0.010), 0.004, cut=True)
    # ---- the body: the breast turned to her right, the face to her left
    bosom(b, (0.095, 1.160, -0.230), (0.075, 1.480, -0.215), (0.010, 1.770, -0.165), (0.175, 1.920, -0.065), (-0.255, 1.870, -0.150), (-0.065, 2.005, -0.075))
    for s in (-1, 1):
        ball((0.090 + 0.12 * s, 1.110, -0.270), (0.160, 0.160, 0.185), 0.05)
    b.leg((0.165, 1.110, -0.130), (0.180, 1.105, 0.335), (0.125, 0.640, 0.075))
    b.foot((0.125, 0.630, 0.075), (0.105, 0.550, 0.010), (0.135, 0.510, 0.335), (0.235, 0.506, 0.275))
    b.leg((-0.050, 1.110, -0.130), (-0.350, 0.965, 0.225), (0.030, 0.385, 0.255))
    b.foot((0.030, 0.360, 0.255), (0.095, 0.262, 0.245), (-0.290, 0.236, 0.425), (-0.270, 0.232, 0.315))
    b.arm((0.180, 1.905, -0.045), (0.262, 1.575, 0.175), (-0.110, 1.630, 0.150))
    b.arm((-0.265, 1.855, -0.140), (-0.350, 1.490, -0.070), (-0.310, 1.300, 0.045))
    limb([(0.180, 1.900, -0.050), (0.250, 1.620, 0.140)], [0.094, 0.086], 0.03)        # hers are full arms
    limb([(0.252, 1.590, 0.165), (0.080, 1.600, 0.185), (-0.080, 1.630, 0.160)], [0.078, 0.074, 0.053], 0.02)
    limb([(-0.265, 1.850, -0.140), (-0.350, 1.520, -0.075)], [0.088, 0.074], 0.03)
    b.hand((-0.165, 1.640, 0.130), (-0.90, 0.10, -0.38), (-0.38, 0.25, 0.88), 0.80, 1.42, 0.6)
    b.hand((-0.305, 1.255, 0.075), (0.05, -0.50, 0.85), (-0.3, 0.8, 0.4), 0.35, 1.35)
    limb([(-0.070, 1.950, -0.060), (-0.050, 2.150, 0.005)], [0.108, 0.099], 0.06)
    # ---- her cloth: round the hips, smooth over the raised thigh and knee, swinging below it, and down behind to the ground
    ball((0.085, 1.145, -0.205), (0.275, 0.175, 0.255), 0.04)
    limb([(0.160, 1.115, -0.120), (0.178, 1.110, 0.150), (0.182, 1.105, 0.320)], [0.198, 0.184, 0.146], 0.03)
    limb([(-0.040, 1.115, -0.120), (-0.180, 1.045, 0.040)], [0.186, 0.160], 0.02)
    shin = lambda y: 0.420 - (1.100 - y) * 0.62  # noqa: E731
    b.sheet([[(0.070, 1.110, 0.345), (0.045, 0.950, shin(0.95) - 0.030), (0.045, 0.800, shin(0.80) - 0.005)], [(0.180, 1.110, 0.410), (0.165, 0.950, shin(0.95) + 0.045), (0.130, 0.790, shin(0.79) + 0.050)],
             [(0.275, 1.090, 0.320), (0.285, 0.950, 0.225), (0.245, 0.820, 0.140)], [(0.320, 1.080, 0.120), (0.335, 0.960, 0.060), (0.320, 0.880, -0.020)]], 19, (0.034, 0.034, 0.028), 0.045)
    for i, (low, out, size) in enumerate(((0.930, 0.022, 0.022), (0.870, 0.044, 0.030), (0.805, 0.056, 0.034), (0.750, 0.036, 0.025))):  # deep folds swing from the lap under the knee to the hip
        way = [(-0.075 - 0.045 * i, 1.235 - 0.018 * i, 0.010 + 0.040 * i), (-0.045 - 0.045 * i, 1.140 - 0.050 * i, 0.190 + 0.020 * i), (0.020 - 0.030 * i, low + 0.110, shin(low + 0.11) + out - 0.02), (0.110 + 0.010 * i, low, shin(low) + out + 0.012),
               (0.225 + 0.024 * i, low + 0.045, 0.235 - 0.036 * i), (0.318 + 0.022 * i, 1.030 - 0.030 * i, 0.130 - 0.050 * i), (0.318 + 0.026 * i, 1.185 - 0.020 * i, 0.040 - 0.060 * i), (0.200 + 0.022 * i, 1.270 - 0.020 * i, -0.080 - 0.050 * i)]
        bend(way, [0.010, size * 0.8, size, size, size * 1.15, size, size * 0.9, 0.004], 0.005, 8)
        if i < 3:                                                             # and a groove under each
            bend([(x - 0.012 * (k < 3) + 0.010 * (k > 3), y - 0.032, z + 0.014) for k, (x, y, z) in enumerate(way[:6])], [0.004, 0.011, 0.015, 0.016, 0.014, 0.004], 0.006, 8, cut=True)
    for i in range(2):                                                        # the cloth clings to the knee and is drawn from it to the hip
        bend([(0.215 + 0.040 * i, 1.215 - 0.045 * i, 0.330 - 0.02 * i), (0.268 + 0.030 * i, 1.120 - 0.060 * i, 0.300 - 0.03 * i), (0.285 + 0.020 * i, 1.000 - 0.040 * i, 0.215 - 0.02 * i)], [0.006, 0.019, 0.007], 0.008, 7, cut=True)
    for x, w in ((0.120, 0.010), (0.085, 0.012)):                             # and creases run down from the knee
        bend([c.onto(np.array((0.150, y, 0.10)), unit((x - 0.150 + 0.020 * k, 0, 0.30)), True) for k, y in enumerate((1.060, 0.990, 0.920, 0.860))], [0.004, w, w, 0.004], 0.007, 6, cut=True)
    b.sheet([[(0.320, 1.150, 0.000), (0.335, 0.860, -0.070), (0.345, 0.600, -0.130), (0.360, 0.450, -0.180)], [(0.370, 1.180, -0.160), (0.400, 0.850, -0.220), (0.410, 0.500, -0.265), (0.420, 0.245, -0.275)],
             [(0.340, 1.180, -0.310), (0.380, 0.800, -0.370), (0.400, 0.450, -0.390), (0.415, 0.240, -0.375)], [(0.230, 1.160, -0.410), (0.260, 0.800, -0.450), (0.290, 0.450, -0.455), (0.310, 0.240, -0.440)]], 21, (0.032, 0.036, 0.036, 0.028), 0.022)
    for i in range(9):                                                        # its folds, deep and few, with grooves between
        t, cut = i / 8, i % 2 == 1
        w, o = math.sin(3 * t), 0.022 if cut else 0.0
        bend([(0.330 + 0.045 * w + o, 1.150, -0.010 - 0.340 * t), (0.378 + 0.045 * w + o, 0.850, -0.075 - 0.330 * t), (0.393 + 0.045 * w + o, 0.560 - 0.100 * w, -0.140 - 0.285 * t), (0.408 + 0.040 * w + o, 0.450 - 0.200 * min(1, 2 * t), -0.185 - 0.235 * t)],
             [0.006, 0.014, 0.020, 0.018] if cut else [0.014, 0.027, 0.036, 0.030], 0.006, 8, cut=cut)
    ball((0.430, 0.238, -0.310), (0.080, 0.050, 0.110), 0.03)
    b.sheet([[(-0.190, 0.920, -0.050), (-0.255, 0.620, -0.020), (-0.290, 0.330, 0.020)], [(-0.170, 0.920, -0.150), (-0.245, 0.620, -0.120), (-0.280, 0.340, -0.080)]], 7, (0.026, 0.030, 0.024), 0.014)  # the end behind her right calf
    bend([(-0.110, 1.600, 0.100), (-0.060, 1.460, 0.000), (-0.060, 1.330, 0.000), (-0.120, 1.210, 0.060)], [0.030, 0.038, 0.046, 0.044], 0.012)   # stems and a ribbon from the hand to the lap, close to the belly
    # ---- flowers
    limb([(-0.130, 1.215, 0.120), (-0.240, 1.190, 0.160), (-0.350, 1.160, 0.175), (-0.370, 1.100, 0.230)], [0.045, 0.058, 0.055, 0.040], 0.02)   # they lie on a mound, none hangs loose
    rose(b, (-0.345, 1.312, 0.120), (-0.15, 0.95, 0.30), 0.056)                  # a large bud
    for i, (x, y, z, k) in enumerate(((-0.240, 1.275, 0.120, 0.056), (-0.170, 1.240, 0.165, 0.048), (-0.265, 1.235, 0.195, 0.056), (-0.350, 1.235, 0.180, 0.050), (-0.215, 1.200, 0.235, 0.044), (-0.305, 1.175, 0.250, 0.050), (-0.385, 1.165, 0.225, 0.046), (-0.355, 1.115, 0.270, 0.042))):
        blossom(b, (x, y, z), (-0.25 + 0.25 * math.sin(2 * i), 0.75, 0.55 + 0.2 * math.cos(3 * i)), k)
    rose(b, (-0.200, 1.722, 0.130), (-0.35, 0.65, 0.65), 0.036)                 # in her hand
    leaf_on(b, (-0.250, 1.665, 0.120), (-0.300, 1.625, 0.110), (-0.5, 0.2, 0.8))
    limb([(-0.360, 0.190, 0.290), (-0.240, 0.195, 0.220), (-0.060, 0.200, 0.120)], [0.040, 0.045, 0.060], 0.02)      # what lies beside the foot is one with the ground
    for i, (x, z, k) in enumerate(((-0.315, 0.250, 0.046), (-0.240, 0.215, 0.044), (-0.375, 0.320, 0.040), (-0.170, 0.200, 0.040))):
        blossom(b, (x, 0.245, z), (-0.4, 0.8, 0.3 * math.sin(i)), k)
    eyes = (-0.016, 2.312, 0.158)
    big = Larger(b, 1.10, eyes)
    on = head(big, eyes, 25, 2, 9, True)
    flora_hair(big, on)
    big.done()
    bend([on(0.01, -0.10, -0.17), (-0.070, 2.060, -0.170), (-0.030, 1.950, -0.235), (-0.050, 1.850, -0.225)], [0.034, 0.030, 0.026, 0.010], 0.008)   # a loose lock down her back
    b.small += [((-0.300, 1.225, 0.185), 0.150, 1150), ((-0.200, 1.722, 0.130), 0.055, 200), ((0.046, 2.485, 0.180), 0.078, 520)]
    return b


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
    for o, out, a, up, *k in places:
        size, wide = R * (k[0] if k else 1), 0.84 if k else 1                 # hers are longer than high
        on = lambda q, h, r: o + size * r * (out * math.cos(q) * math.cos(h) + a * math.sin(q) * math.cos(h) * 1.12 + up * math.sin(h))  # noqa: B023
        xs = np.linspace(-1, 1, 13 if fine else 7)
        turn = [math.radians(62) * x for x in xs]
        top = [math.radians(42) * wide * max(0, 1 - abs(x) ** 2.3) ** 0.8 for x in xs]
        low = [-math.radians(38) * wide * max(0, 1 - abs(x) ** 2.2) ** 0.8 for x in xs]
        sheet([[on(q, b + (t - b) * k, 1.0) for q, t, b in zip(turn, top, low)] for k in np.linspace(-0.15, 1.15, 6 if fine else 3)])
        d = math.radians
        sheet([[on(q, t + d(h), r) for q, t in zip(turn, top)] for h, r in (((-1, 0.98), (0, 1.12), (9, 1.17), (17, 1.09), (24, 1.13), (40, 0.94)) if fine else ((-1, 0.98), (4, 1.16), (36, 0.94)))])
        sheet([[on(q, b - d(h), r) for q, b in zip(turn, low)] for h, r in reversed(((-1, 0.99), (2, 1.030), (9, 1.035), (30, 0.92)) if fine else ((-1, 0.99), (4, 1.035), (28, 0.92)))])
    return np.array(pts), np.array(faces)


FIGURES = {  # clay, face, parts with a number of triangles of their own: (middle, reach, number), the number for the rest, half the slab's width if it is not 0.545
    'pan': (pan, (-0.085, 2.135, 0.055),
            (((-0.060, 2.020, 0.030), 0.075, 480), ((-0.078, 2.125, 0.060), 0.118, 1750), ((0.0, 2.20, -0.06), 0.26, 2000), ((-0.48, 0.84, -0.03), 0.24, 1250), ((-0.255, 1.82, 0.03), 0.16, 800),
             ((-0.50, 1.02, -0.19), 0.14, 350), ((0.055, 0.42, 0.40), 0.15, 520), ((0.26, 0.30, -0.18), 0.16, 420), ((-0.19, 0.48, 0.02), 0.24, 500), ((0, 0.20, 0.40), 0.34, 560), ((0.315, 1.80, -0.15), 0.155, 480)), 2790),
    'flora': (flora, (-0.020, 2.250, 0.150),
              (((-0.035, 2.140, 0.140), 0.075, 300), ((-0.020, 2.250, 0.140), 0.125, 1420), ((-0.05, 2.34, 0.03), 0.31, 1900), ((-0.215, 1.655, 0.115), 0.120, 650), ((-0.15, 0.26, 0.33), 0.23, 620), ((0.17, 0.52, 0.27), 0.16, 400)), 4560, 0.512),
}


def build(name):
    clay, face, own, rest, *half = FIGURES[name]
    half = half[0] if half else 0.545
    slab = lambda step: block(((half, SLAB), (half + 0.015, SLAB - 0.025), (half + 0.020, 0.0)), step, 5)  # noqa: E731
    whole = slab(0.05)

    def body(step):
        b = clay(step)
        skin = whole_only(*b.c.surface(True))
        top = skin[0][skin[1]]
        gone = ((np.abs(top[..., 0]) < half - 0.015) & (np.abs(top[..., 2]) < half - 0.015) & (top[..., 1] < SLAB - 0.012)).all(1)
        return skin, (skin[0], skin[1][~gone]), b

    (closed, fine, b), parts = body(0.0056), []
    places, colour = b.eyes, weathered((face, 0.20), b.old, getattr(b, 'mouth', None), b.eyes)
    for level, share, step in (('near', 0.865, 0.14), ('mid', 0.25, 0.28), ('far', 0.062, 1.2)):
        part, skin = Part(f'{name}.{level}'), fine
        if level == 'far':
            finish(part, None, 700, colour, closed, around=[whole], soft=0.022, lift=0.005)
        else:
            finish(part, None, round(rest * share), colour, closed, around=[whole], soft=0.0050, lift=0.004, keep=lambda p: ~((np.abs(p[:, 0]) < half - 0.015) & (np.abs(p[:, 2]) < half - 0.015) & (p[:, 1] < SLAB - 0.012)), shares=[(ball_of(m, r), round(n * share)) for m, r, n in (*b.small, *own)])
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
