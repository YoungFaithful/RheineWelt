"""The lying lion before the palace of Benrath: `blender -b -noaudio --python tools/assets/props/lion.py` writes
public/models/props/lion.glb (`lion.near|mid|far`). Made by hand from a photo of the work of the 18th century: forelegs crossed, head
raised and turned to the visitor, heavy curls beside the face, a cloth with broad borders over the back, the tail along the side. Origin = middle of the
slab's underside; long side along x, the head at -x and looking to -z. The game mirrors it for the other side.
Not seen in any photo and built like the seen side: the back of the mane, the far flank and the far hind leg."""
import math
import os
import sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from shapes import Part, export, rough  # noqa: E402
from sculpt import Clay, finish  # noqa: E402

S = 0.40  # the slab's top above the origin


def unit(v):
    v = np.array(v, float)
    return v / np.linalg.norm(v)


def lion(step=0.0075):
    """Places are read off the photo through its own camera, metres: u to the right, v above the slab's top, w towards the eye."""
    c = Clay((-1.27, -0.01, -0.62), (1.18, 1.68, 0.70), step)
    P = lambda u, v, w=0.0: np.array((u, v + S, w))
    ball = lambda at, r, k=0.03, **o: c.ball(P(*at), r, k, **o)
    limb = lambda pts, r, k=0.03, **o: c.limb([P(*p) for p in pts], r, k, **o)
    # ---- body: the back rises from the rump to the neck
    limb([(-0.62, 0.24, -0.03), (-0.25, 0.27, -0.03), (0.12, 0.35, -0.02)], [0.245, 0.240, 0.285], 0.05)
    ball((0.41, 0.55, -0.01), (0.33, 0.39, 0.265), 0.08)                         # neck under the mane
    ball((0.50, 0.30, 0.05), (0.25, 0.31, 0.235), 0.07)                          # chest
    limb([(-0.60, 0.03, -0.05), (0.45, 0.03, -0.05)], 0.17, 0.05)
    cloth(c)
    ball((-0.60, 0.240, 0.10), (0.365, 0.255, 0.215), 0.02)                     # the great thigh, its fold towards the belly stays sharp
    ball((-0.60, 0.20, -0.15), (0.34, 0.24, 0.17), 0.04)
    limb([(-0.84, 0.09, 0.12), (-0.62, 0.065, 0.24), (-0.36, 0.07, 0.275), (-0.20, 0.07, 0.29)], [0.115, 0.096, 0.086, 0.080], 0.018)
    ball((-0.150, 0.074, 0.300), (0.115, 0.080, 0.095), 0.02)
    for i in range(3):
        ball((-0.080 + 0.006 * i, 0.060, 0.240 + 0.055 * i), (0.066, 0.056, 0.031), 0.008)
    limb([(-0.60, 0.05, -0.25), (-0.15, 0.05, -0.28)], [0.07, 0.055], 0.03)
    # ---- crossed forelegs: the near one lies over the other paw
    limb([(0.40, 0.10, -0.17), (0.62, 0.08, -0.04), (0.76, 0.085, 0.14)], [0.12, 0.10, 0.095], 0.03)
    ball((0.785, 0.086, 0.225), (0.155, 0.092, 0.105), 0.02)
    for u, w, r in ((0.682, 0.300, 0.056), (0.784, 0.315, 0.060), (0.880, 0.293, 0.054)):
        ball((u, 0.082, w - 0.008), (r, 0.084, 0.066), 0.012)
    ball((0.35, 0.28, 0.14), (0.20, 0.26, 0.155), 0.05)                         # shoulder
    limb([(0.33, 0.20, 0.17), (0.34, 0.085, 0.20), (0.52, 0.135, 0.215), (0.70, 0.215, 0.18), (0.84, 0.205, 0.13), (0.925, 0.12, 0.09), (0.945, 0.05, 0.08)],
         [0.150, 0.118, 0.108, 0.104, 0.099, 0.084, 0.064], 0.018)
    # ---- head: s to its left ear in the photo's right, u up from the eyes, d along the look
    f = unit((0.36, -0.08, 0.93))
    side = unit(np.cross((0, 1, 0), f))
    up = np.cross(f, side)
    turn = (side, up, f)
    H = np.array((0.585, 0.775, 0.10))
    on = lambda s, u, d: tuple(H + side * s + up * u + f * d)
    ball(on(0, -0.06, -0.08), (0.300, 0.400, 0.185), 0.05, turn=turn)            # the mass of the mane round the face
    ball(on(0, 0.03, 0.00), (0.225, 0.255, 0.185), 0.03, turn=turn)              # the head is broad and square
    ball(on(0, 0.125, 0.080), (0.180, 0.120, 0.095), 0.03, turn=turn)            # forehead
    for s in (-1, 1):
        ball(on(0.135 * s, -0.090, 0.100), (0.100, 0.115, 0.108), 0.04, turn=turn)  # full cheeks
    ball(on(0, -0.135, 0.170), (0.168, 0.108, 0.145), 0.04, turn=turn)           # the muzzle, a wide block that stands well forward
    for s in (-1, 1):                                                         # the bridge of the nose: broad and flat
        limb([on(0.034 * s, 0.075, 0.130), on(0.040 * s, -0.02, 0.205), on(0.042 * s, -0.090, 0.268)], [0.054, 0.053, 0.052], 0.022)
    ball(on(0, -0.280, 0.170), (0.150, 0.076, 0.118), 0.035, turn=turn)          # lower jaw, closed against the upper lips
    limb([on(-0.120, -0.240, 0.205), on(-0.065, -0.262, 0.262), on(0, -0.268, 0.278), on(0.065, -0.262, 0.262), on(0.120, -0.240, 0.205)], [0.032, 0.040, 0.042, 0.040, 0.032], 0.02)
    for s in (-1, 1):
        ball(on(0.068 * s, -0.176, 0.226), (0.096, 0.068, 0.090), 0.028, turn=turn)  # upper lips
    ball(on(0, -0.102, 0.306), (0.086, 0.042, 0.036), 0.012, turn=turn)          # the leather of the nose
    skin = lambda s, u, out=0.0: c.onto(P(*on(s, u, 0.02)), f) + f * out         # a place on the face as it is so far
    mouth = [skin(q, v, 0.003) for q, v in ((-0.152, -0.206), (-0.118, -0.230), (-0.058, -0.244), (0.0, -0.236), (0.058, -0.244), (0.118, -0.230), (0.152, -0.206))]
    split = [skin(0, -0.146, 0.002), skin(0, -0.232, 0.002)]
    furrow = [skin(0, 0.215, 0.004), skin(0, 0.085, 0.004)]
    c.eyes = []
    sockets = [(s, skin(0.116 * s, 0.000)) for s in (-1, 1)]
    c.limb(mouth, [0.004, 0.0075, 0.0085, 0.0075, 0.0085, 0.0075, 0.004], 0.008, cut=True)
    c.limb(split, 0.007, 0.008, cut=True)
    c.limb(furrow, [0.016, 0.012], 0.03, cut=True)
    for s in (-1, 1):
        c.ball(P(*on(0.044 * s, -0.114, 0.336)), (0.016, 0.011, 0.017), 0.008, turn=turn, cut=True)  # nostrils
    for s, e in sockets:                                                      # a smooth ball under heavy lids, the brow above
        out = unit(f + side * 0.22 * s)
        a_ = unit(np.cross(up, out))
        c.ball(e + f * 0.020, (0.062, 0.050, 0.027), 0.030, turn=turn, cut=True)
        limb([on(0.036 * s, 0.062, 0.182), on(0.108 * s, 0.084, 0.172), on(0.185 * s, 0.050, 0.108)], [0.034, 0.044, 0.034], 0.025)  # a heavy brow that shades the eye
        o = e - out * 0.025
        c.ball(o, 0.038, 0.008)                                               # the ball itself and the lids come as own pieces, see `eyes`
        c.eyes.append((o, out, a_, up))
        for tilt, r in ((64, 0.017), (-60, 0.014)):                           # flesh behind the lids, so that they grow out of brow and cheek
            arc = [o + 0.046 * (out * math.cos(q) * math.cos(h) + a_ * math.sin(q) * 1.15 + up * math.sin(h))
                   for q in np.radians(np.linspace(-80, 80, 11)) for h in (math.radians(tilt) * max(0, math.cos(q)) ** 0.5,)]
            c.limb(arc, r, 0.018)
    for s in (-1, 1):                                                         # ears: round cups that stand clear of the mane
        n = unit(f * 0.85 + side * 0.5 * s + up * 0.1)
        a_ = unit(np.cross(up, n))
        b_ = np.cross(n, a_)
        at = P(*on(0.262 * s, 0.262, 0.010))
        c.limb([P(*on(0.17 * s, 0.17, 0.0)), at - n * 0.02], [0.060, 0.050], 0.02)
        c.ball(at, (0.090, 0.086, 0.046), 0.012, turn=(a_, b_, n))
        c.ball(at + n * 0.040, (0.066, 0.062, 0.046), 0.006, turn=(a_, b_, n), cut=True)
    # ---- mane: strands beside the face, tufts on the crown, clumps down the neck
    rng = np.random.default_rng(4)
    def clumps(rows):
        """Heavy soft locks that fall from the crown over neck and shoulders to the cloth: (from, to, number, thickness, turn of the row)."""
        ahead = math.atan2(f[0], f[2])
        for v0, v1, count, thick, shift in rows:
            for i in range(count):
                a = ahead + 2 * math.pi * (i + shift) / count
                if abs((a - ahead + math.pi) % (2 * math.pi) - math.pi) < math.radians(44 if v0 > 0.75 else 20):
                    continue                                                  # the face
                pts, r = [], []
                for t in np.linspace(0, 1, 10):
                    v = v0 + (v1 - v0) * t
                    q = a + 0.17 * math.sin(6.0 * t + i * 1.9)
                    axis = P(0.52 - 0.17 * np.clip((0.95 - v) / 0.6, 0, 1), v, 0.02)
                    d = np.array((math.sin(q), 0, math.cos(q)))
                    spot = c.onto(axis, d)
                    if np.linalg.norm(spot - axis) > 0.37 or spot[0] < np.interp(v, (0.137, 0.397, 0.633), (0.214, 0.134, 0.005)) + 0.05:
                        break                                                 # the cloth begins, or the back
                    pts.append(spot - d * thick * 0.35)
                    r.append(thick * float(np.interp(t, (0, 0.25, 0.75, 1), (0.75, 1, 0.85, 0.35))))
                if len(pts) > 3:
                    r[-1] = min(r[-1], thick * 0.4)
                    locks.append((pts, r, thick))
    locks = []
    clumps(((0.62, 0.22, 11, 0.066, 0.5), (0.82, 0.46, 12, 0.064, 0.0), (1.02, 0.68, 11, 0.060, 0.5)))
    for pts, r, thick in locks:                                               # all are laid on the bare neck, the upper rows over the lower
        c.limb(pts, r, 0.008)
    strands = []                                                             # all are found on the bare mass first, so none hangs in the air
    for s in (-1, 1):
        for i, turn_ in enumerate((62, 76, 91, 107, 124, 142)):
            if s > 0 and i == 0:
                continue                                                      # its end would stick out beside the jaw
            low = (-0.27, -0.33, -0.31, -0.38, -0.36, -0.40)[i]
            t = np.linspace(0, 1, 18)
            high = (0.175, 0.165, 0.130, 0.100, 0.080, 0.060)[i]
            rise = high + (low - high) * t
            a = np.radians(turn_ + (16 if s > 0 else 2) + 9.0 * np.sin(i * 0.4 + 2 * math.pi * 1.35 * t))
            ways = [side * s * math.sin(q) + f * math.cos(q) for q in a]
            axes = [P(*on(0, u, -0.06)) for u in rise]
            reach = np.minimum([np.linalg.norm(c.onto(o, d) - o) for o, d in zip(axes, ways)], 0.37)
            reach = np.convolve(np.pad(reach, 3, 'edge'), np.ones(7) / 7, 'valid')  # hangs in one sweep over cheek and neck
            pts = [o + d * (r_ + 0.013 * min(1, 5 * q)) for o, d, r_, q in zip(axes, ways, reach, t)]
            across = unit(np.cross(up, ways[-1])) * (1 if i % 2 else -1)
            for q in (50, 105, 160, 215):                                     # the end rolls up into a curl
                q = math.radians(q)
                pts.append(pts[17] + across * 0.036 * (1 - math.cos(q)) - up * 0.036 * math.sin(q) + ways[-1] * 0.010)
            c.limb([q_ - ways[min(k, 17)] * 0.050 for k, q_ in enumerate(pts[:18])], 0.047, 0.02)  # flesh under it: the strand lies on the neck as relief
            strands.append((pts, np.interp(np.linspace(0, 1, len(pts)), (0, 0.15, 0.6, 0.85, 1), (0.022, 0.035, 0.036, 0.027, 0.018)), side * s))
    crown = []
    for row, (v, d, reach, count, high) in enumerate(((0.235, 0.110, 0.105, 5, 0.060), (0.285, 0.060, 0.150, 6, 0.075), (0.300, -0.010, 0.150, 5, 0.070), (0.280, -0.085, 0.150, 5, 0.050))):
        for i in range(count):
            q = (i - (count - 1) / 2) / ((count - 1) / 2)
            foot = P(*on(reach * q + rng.uniform(-.014, .014), v - 0.050 * q * q, d + rng.uniform(-.015, .015)))
            tall, lean = high * rng.uniform(0.45, 0.85), side * (0.020 * q + rng.uniform(-.022, .022)) - f * rng.uniform(0.020, 0.050)
            crown.append(([foot - up * 0.03 + f * 0.012, foot + up * tall * 0.35, foot + up * tall * 0.8 + lean * 0.6, foot + up * tall + lean * 1.5], [0.034, 0.037, 0.028, 0.012]))
    for pts, r, away in strands:
        c.limb(pts, r, 0.002)
    for pts, r in crown:
        c.limb(pts, r, 0.007)
    for i in range(5):                                                        # beard, down on the chest
        q = (i - 2) / 2
        c.limb([P(*on(0.075 * q, -0.315, 0.10)), P(*on(0.085 * q + 0.015, -0.41, 0.075)), P(*on(0.075 * q - 0.01, -0.50 + 0.03 * abs(q), 0.055))], [0.034, 0.032, 0.010], 0.008)
    # ---- the end of the cloth, rolled, hangs over the slab's edge
    limb([(-0.23, 0.13, 0.275), (-0.12, 0.13, 0.315), (0.00, 0.045, 0.34), (0.12, 0.035, 0.32)], [0.022, 0.026, 0.034, 0.034], 0.02)
    limb([(0.125, 0.030, 0.315), (0.130, -0.03, 0.385), (0.130, -0.145, 0.475)], [0.052, 0.062, 0.058], 0.012)
    # ---- the tail lies on the slope of the slab
    limb([(-0.88, 0.26, -0.03), (-1.00, 0.12, 0.01), (-1.085, -0.02, 0.10), (-1.03, -0.075, 0.27), (-0.86, -0.055, 0.375), (-0.68, -0.085, 0.42), (-0.46, -0.085, 0.435), (-0.28, -0.080, 0.445)],
         [0.100, 0.088, 0.080, 0.075, 0.070, 0.066, 0.062, 0.058], 0.016)
    limb([(-0.30, -0.080, 0.445), (-0.16, -0.095, 0.455), (0.02, -0.135, 0.490)], [0.058, 0.090, 0.020], 0.014)  # its tuft
    for i in range(4):
        q = (i - 1.5) / 1.5
        limb([(-0.26, -0.070 - 0.02 * q, 0.480 + 0.012 * q), (-0.13, -0.080 - 0.050 * q, 0.525 - 0.016 * abs(q)), (0.03, -0.140 - 0.025 * q, 0.505)], [0.020, 0.030, 0.008], 0.008)
    chips(c)
    return c


def chips(c):
    """Dents, spalls and washed-out places: real ones, so that the outline is uneven too."""
    if c.step > 0.02:
        return
    rng = np.random.default_rng(1771)
    p = c.surface()[0]
    p = p[(p[:, 1] > S + 0.02) & ~((p[:, 0] > 0.10) & (p[:, 1] > S + 0.38))]     # none in the face and the curls
    top = p[:, 1] - S
    for i in rng.choice(len(p), 26, p=(0.3 + top) / (0.3 + top).sum()):          # wide and shallow: a small sharp dent tears when the form is thinned
        r = 0.035 + 0.030 * rng.random()
        away = unit(c.at(p[i] + np.eye(3) * 0.012) - c.at(p[i] - np.eye(3) * 0.012))
        c.ball(p[i] + away * r * 0.93, r, 0.012, cut=True)


def eyes(places, fine):
    """Eyeball and lids as small exact pieces: no thinning blunts them. Each ball a patch of a sphere, each lid a rope over it."""
    pts, faces = [], []

    def sheet(rows):
        base, n = len(pts), len(rows[0])
        pts.extend(q for r in rows for q in r)
        faces.extend((base + i * n + k, base + i * n + k + 1, base + (i + 1) * n + k + 1, base + (i + 1) * n + k) for i in range(len(rows) - 1) for k in range(n - 1))
    for o, out, a, up in places:
        on = lambda q, h, r: o + r * (out * math.cos(q) * math.cos(h) + a * math.sin(q) * math.cos(h) * 1.1 + up * math.sin(h))  # noqa: B023
        turns, tall = np.radians(np.linspace(-72, 72, 9 if fine else 5)), np.radians(np.linspace(-54, 54, 7 if fine else 4))
        sheet([[on(q, h, 0.0465) for q in turns] for h in tall])
        for tilt, r, lift in ((48, 0.0120, 0.002), (-45, 0.0085, 0.000)):
            line = [on(q, math.radians(tilt) * max(0, math.cos(q * 1.12)) ** 0.55, 0.0465 + lift) for q in np.radians(np.linspace(-78, 78, 11 if fine else 6))]
            rows = []
            for i, m in enumerate(line):
                along = unit(line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)])
                away = unit(m - o - along * ((m - o) @ along))
                across = np.cross(along, away)
                t = r * (0.55 + 0.45 * math.sin(math.pi * i / (len(line) - 1)))
                rows.append([m + t * (away * math.cos(w) * 0.8 + across * math.sin(w) * 1.15) for w in np.radians((-110, -55, 0, 55, 110) if fine else (-100, 0, 100))])
            sheet(rows)
    return np.array(pts), np.array(faces)


def cloth(c):
    """The cloth over the back: a layer on the body between two hems, each with a broad flat border. Hems as (angle round the body, place along it)."""
    p = np.stack(np.meshgrid(*[c.low[i] + c.step * np.arange(c.n[i]) for i in range(3)], indexing='ij'), -1).astype(np.float32)
    u, v = p[..., 0], p[..., 1] - S
    a = np.degrees(np.arctan2(np.abs(p[..., 2] + 0.03), v - 0.28))               # round the body, 0 = on the spine
    front = np.interp(a, (0, 65, 115, 135), (0.005, 0.134, 0.214, 0.215))
    rear = np.interp(a, (0, 65, 120), (-0.470, -0.262, -0.244))
    fold = 0.007 * np.sin((u - front) * 42 + v * 9) * np.clip((0.45 - v) / 0.3, 0, 1)
    body = c.f.copy()
    for thick, low, high in ((0.017, rear, front), (0.036, front - 0.070, front), (0.034, rear, rear + 0.055)):
        d = np.maximum.reduce([body - thick - (fold if thick < 0.02 else 0), low - u, u - high, 0.03 - v]).astype(np.float32)
        k = 0.006
        h = np.clip(0.5 + 0.5 * (c.f - d) / k, 0, 1)
        c.f = (c.f * (1 - h) + d * h - k * h * (1 - h)).astype(np.float32)


def weathered(p, n, free):
    """White paint, nearly even, after the photo of 2012: a faint grey where rain stands (upper edges, back, crown), the dark sits in
    the creases, between the locks and under the body."""
    paint, tint, dirt = np.array((0.80, 0.780, 0.715)), np.array((0.40, 0.375, 0.325)), np.array((0.10, 0.095, 0.075))
    rain = max(0, n[1]) ** 1.5 * free
    fine = 0.5 + 0.5 * rough(p, 13, 3)
    rim = np.clip(1 - abs(p[1] - (S - 0.19)) / 0.03, 0, 1) + np.clip(1 - p[1] / 0.04, 0, 1)
    c = paint * (1 + 0.03 * rough(p, 6, 1))
    c = c + (tint - c) * min(0.45, 0.30 * rain * fine + 0.38 * rim * fine)
    hollow = np.clip((0.90 - free) / 0.66, 0, 1) ** 1.15
    c = c + (np.array((0.205, 0.215, 0.165)) - c) * 0.5 * np.clip((0.62 - free) / 0.3, 0, 1) * np.clip(0.5 + rough(p, 8, 9), 0, 1)   # moss-grey
    under = max(0, -n[1]) * np.clip(1.15 - free, 0, 1)
    c = c + (dirt - c) * min(0.88, 0.84 * hollow + 0.35 * under)
    return (*c, 0.9)


OUTLINE = ((0.92, 0.32, S), (0.945, 0.352, S - 0.05), (0.985, 0.405, S - 0.10), (1.035, 0.478, S - 0.15), (1.09, 0.55, S - 0.20), (1.092, 0.552, S - 0.22),
           (1.092, 0.552, S - 0.30), (1.092, 0.552, 0.0))  # half length, half depth, height: a slope round the upper edge, then upright


def slab(step):
    """The slab as squares of about `step`: enough corners for the weather to lie in. Returns points and faces, seen from outside."""
    nu, nw = max(2, round(1.95 / step)), max(2, round(0.8 / step))
    pts, faces = [], []
    rubbed = lambda q, i: 0.0 if step > 0.1 or i in (6, 7) else max(0, rough(q, 8, 2) + 0.5 * rough(q, 21, 6) - 0.10) * (0.075 if i in (4, 5) else 0.045 if i == 0 else 0.012)

    def sheet(rows):
        base, n = len(pts), len(rows[0])
        pts.extend(q for r in rows for q in r)
        for i in range(len(rows) - 1):
            for k in range(n - 1):
                faces.append((base + i * n + k, base + i * n + k + 1, base + (i + 1) * n + k + 1, base + (i + 1) * n + k))
    line = lambda a, b, n: [tuple(np.array(a) + (np.array(b) - np.array(a)) * t) for t in np.linspace(0, 1, n + 1)]
    rows = [line((-0.92, S, w), (0.92, S, w), nu) for w in np.linspace(-0.32, 0.32, nw + 1)][::-1]
    for row in rows:
        for k, q in enumerate(row):
            if abs(q[0]) > 0.919 or abs(q[2]) > 0.319:
                d = rubbed(q, 0)
                row[k] = (q[0] * (1 - d / 0.92), q[1] - d * 0.7, q[2] * (1 - d / 0.32))
    sheet(rows)
    for s, n, across in ((1, nu, 0), (-1, nu, 0), (1, nw, 1), (-1, nw, 1)):
        rows = [line((-a * s, v, b * s), (a * s, v, b * s), n) if not across else line((a * s, v, b * s), (a * s, v, -b * s), n) for a, b, v in OUTLINE]
        for i, (row, (a, b, v)) in enumerate(zip(rows, OUTLINE)):              # chipped and rounded edges
            for k, q in enumerate(row):
                d = rubbed(q, i)
                row[k] = (q[0] * (1 - d / a), q[1] - d * 0.7, q[2] * (1 - d / b))
        sheet(rows[::-1])
    return np.array(pts), np.array(faces)


def care(p):
    """Where triangles are worth most: face and curls, then the paws."""
    head = (p[:, 1] > S + 0.40) & (p[:, 0] > 0.12)
    paws = (p[:, 0] > 0.55) & (p[:, 1] < S + 0.32) & (p[:, 2] > 0)
    return np.where(head, 0.90, np.where(paws, 0.55, 0.30))


def whole_only(points, faces):
    """Only the largest connected body: loose crumbs go."""
    name = np.arange(len(points))
    while True:                                                               # each point takes the lowest number among its neighbours
        low = name[faces].min(1)
        new = name.copy()
        for k in range(4):
            np.minimum.at(new, faces[:, k], low)
        new = new[new]
        if (new == name).all():
            break
        name = new
    main = np.bincount(name).argmax()
    keep = name[faces[:, 0]] == main
    print('  crumbs dropped:', int((~keep).sum()), 'faces')
    return points, faces[keep]


FACE = np.array((0.655, 0.735 + S, 0.25))                                      # between eyes and mouth


def magnified(p, back=False):
    """The face three times as large, for the thinning only: it then keeps its triangles for lids, lips and nose. `back` undoes it."""
    true, large = (0, 0.19, 0.42, 4), (0, 0.57, 0.90, 4.48)
    d = np.asarray(p, float) - FACE
    r = np.maximum(1e-9, np.linalg.norm(d, axis=-1, keepdims=True))
    return FACE + d / r * np.interp(r, *((large, true) if back else (true, large)))


if __name__ == '__main__':
    whole = slab(0.05)

    def body(step):
        form = lion(step)
        skin = whole_only(*form.surface())
        keep = (skin[0][skin[1]][:, :, 1] > S - 0.24).any(1)                  # what is deep in the slab goes
        top = skin[0][skin[1]]
        inside = ((np.abs(top[..., 0]) < 0.90) & (np.abs(top[..., 2]) < 0.30) & (top[..., 1] < S - 0.015)).all(1)
        return (skin[0], skin[1][keep & ~inside]), form.eyes
    (fine, places), (coarse, _), parts = body(0.0075), body(0.034), []
    for name, budget, step in (('near', 10050, 0.082), ('mid', 3100, 0.16), ('far', 600, 0.5)):
        part, skin = Part(f'lion.{name}'), coarse if name == 'far' else fine
        finish(part, None, budget, weathered, skin, around=[whole], care=care, warp=magnified)
        if name != 'far':
            finish(part, None, 10 ** 9, weathered, eyes(places, name == 'near'), around=[skin], sure=True)
        finish(part, None, 10 ** 9, weathered, slab(step), around=[skin])
        parts.append(part)
    export(os.path.join(HERE, '../../../public/models/props/lion.glb'), parts, box=(0.36, 0.28))
