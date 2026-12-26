"""Grows the model trees in Blender: skeleton, bark tubes and cards at three levels, and the pictures for the far cards.

  /Applications/Blender.app/Contents/MacOS/Blender -b --python tools/assets/trees/grow.py -- <work folder> [species,...] [seeds] [--no-far]

Own generator, no add-ons. Everything is reckoned in the game's frame (metres, y up, foot of the trunk at 0,0,0) and only
turned for Blender when the far cards are rendered. Writes <work>/<species>.bin and .json for pack.mjs and <work>/far/*.png.
"""
import json, math, sys, time
from pathlib import Path
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
WORK = Path(ARGS[0]); WORK.mkdir(parents=True, exist_ok=True)
FAR = '--no-far' not in ARGS
ROOT = Path(__file__).parents[3]
TEX = ROOT / 'public/vegetation/trees/textures'
UP = np.array([0, 1.0, 0])

# h: height of the three sizes; r: crown radius / height; base: foot of the crown / height; trunk: radius at breast height (large tree)
# peak: where in the crown it is widest (0 foot .. 1 top); full: how round (small = full); fork: where the trunk splits into leaders (1 = runs through)
# boughs: number, angle low and high in the crown (from the vertical, degrees), up: how boughs bend upwards; wild: crookedness
# n2, n3: side branches per bough, per branch; a2: their angle; flat: 1 = side branches lie in one plane; hang: thin branches droop
# spray: metres of a near card (large tree); twigs: winter sheet; rep: metres of one bark picture
S = dict
SPECIES = {
    'lime': S(latin='Tilia', h=(8, 14, 22), r=0.27, base=(0.24, 0.3, 0.22), trunk=0.33, peak=0.36, full=0.6, fork=0.72, boughs=(17, 24, 29), angle=(64, 24), up=0.09, wild=0.055, n2=8, n3=3, a2=50, flat=0.6, hang=0.03, spray=1.25, twigs='fine', wood=(0.95, 0.9, 0.86), rep=1.5),
    'maple': S(latin='Acer platanoides', h=(7, 12, 18), r=0.33, base=(0.26, 0.3, 0.25), trunk=0.27, peak=0.42, full=0.5, fork=0.6, boughs=(14, 19, 23), angle=(66, 24), up=0.09, wild=0.06, n2=8, n3=3, a2=46, flat=0.35, hang=0.0, spray=1.2, twigs='fine', wood=(0.95, 0.88, 0.8), rep=1.2),
    'plane': S(latin='Platanus x hispanica', h=(9, 15, 24), r=0.33, base=(0.27, 0.3, 0.24), trunk=0.42, peak=0.5, full=0.5, fork=0.5, boughs=(12, 16, 20), angle=(66, 30), up=0.07, wild=0.10, n2=8, n3=4, a2=54, flat=0.2, hang=0.03, spray=1.4, twigs='strong', wood=(0.62, 0.55, 0.42), rep=1.6),
    'oak': S(latin='Quercus robur', h=(8, 14, 21), r=0.4, base=(0.24, 0.27, 0.2), trunk=0.42, peak=0.42, full=0.45, fork=0.5, boughs=(13, 17, 20), angle=(82, 34), up=0.06, wild=0.17, n2=9, n3=4, a2=58, flat=0.15, hang=0.0, spray=1.25, twigs='strong', wood=(0.85, 0.82, 0.76), rep=1.4),
    'chestnut': S(latin='Aesculus hippocastanum', h=(7, 13, 20), r=0.35, base=(0.25, 0.27, 0.19), trunk=0.37, peak=0.4, full=0.42, fork=0.62, boughs=(14, 19, 23), angle=(80, 28), up=0.05, wild=0.08, n2=8, n3=3, a2=52, flat=0.3, hang=-0.09, spray=1.25, twigs='strong', wood=(0.9, 0.82, 0.74), rep=1.3),
    'birch': S(latin='Betula pendula', h=(7, 12, 19), r=0.2, base=(0.2, 0.24, 0.2), trunk=0.17, peak=0.3, full=0.7, fork=0.98, boughs=(17, 24, 30), angle=(52, 26), up=0.02, wild=0.06, n2=8, n3=3, a2=36, flat=0.1, hang=0.2, spray=1.2, twigs='birch', wood=(0.2, 0.13, 0.11), rep=1.0),
    'beech': S(latin='Fagus sylvatica', h=(8, 15, 25), r=0.31, base=(0.2, 0.26, 0.22), trunk=0.38, peak=0.42, full=0.48, fork=0.7, boughs=(16, 22, 27), angle=(70, 22), up=0.05, wild=0.05, n2=9, n3=3, a2=48, flat=0.85, hang=0.02, spray=1.3, twigs='fine', wood=(0.8, 0.74, 0.7), rep=1.6),
}
# near level: at most this many triangles for wood and cards per size; middle and far level for all sizes
WOOD0, CARDS0 = (3000, 5000, 6900), (900, 1700, 2500)
CARDS1, CARDS2 = (420, 560, 650), (120, 150, 170)


def unit(v): return v / max(1e-9, float(np.linalg.norm(v)))
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


class Noise:
    """Smooth noise on a sphere of directions and heights: a few random waves."""
    def __init__(self, R, n=9, f=2.2): self.k = R.normal(0, f, (n, 3)); self.p = R.uniform(0, 6.283, n)
    def __call__(self, *v): return float(np.sin(self.k @ np.array(v) + self.p).mean() * 2.2)


class Branch:
    __slots__ = ('p', 'order', 'parent', 'at', 'r', 'phase', 'kids', 'tip', 'id')
    def __init__(self, p, order, parent, at, phase):
        self.p, self.order, self.parent, self.at, self.phase, self.kids = p, order, parent, at, phase, []
        if parent: parent.kids.append(self)
    @property
    def length(self): return float(np.linalg.norm(np.diff(self.p, axis=0), axis=1).sum())
    def point(self, t):
        q = t * (len(self.p) - 1); i = min(int(q), len(self.p) - 2); f = q - i
        return self.p[i] * (1 - f) + self.p[i + 1] * f, unit(self.p[i + 1] - self.p[i])


class Tree:
    def __init__(self, name, seed, size):
        s = self.s = SPECIES[name]; self.name, self.size = name, size
        self.R = R = np.random.default_rng([sum(map(ord, name)), seed, size])
        self.H = H = s['h'][size]
        self.base = s['base'][size] * R.uniform(0.92, 1.1) * H
        young = (0.82, 0.93, 1.0)[size]
        self.rad = s['r'] * H * young * R.uniform(0.92, 1.1)
        self.lobes = Noise(R); self.peak = np.clip(s['peak'] + R.normal(0, 0.05), 0.2, 0.7); self.full = s['full'] * R.uniform(0.88, 1.12)
        self.branches = []
        self.grow(); self.thickness(); self.cards()

    def envelope(self, y, x=0.0, z=0.0):
        t = (y - self.base) / (self.H - self.base)
        if t <= -0.12 or t >= 1: return 0.0
        k = self.peak
        f = (1 - ((k - t) / (k + 0.14)) ** 2) if t < k else (1 - ((t - k) / (1 - k)) ** 2)
        a = math.atan2(z, x)
        return self.rad * max(0.0, f) ** self.full * (1 + 0.2 * self.lobes(math.cos(a), math.sin(a), t * 1.6))

    def reach(self, p, d):
        """How far one can go from p along d inside the crown."""
        l, step = 0.0, self.H / 60
        while l < self.H:
            q = p + d * (l + step)
            if math.hypot(q[0], q[2]) > self.envelope(q[1], q[0], q[2]): break
            l += step
        return l

    def curve(self, p, d, length, steps, wild, up):
        pts, d, own = [p], unit(d), unit(d)
        for i in range(steps):
            q = (i + 1) / steps
            d = unit(d + self.R.normal(0, wild, 3) + (own - d) * 0.15 + UP * up * (0.4 + q))
            p = p + d * length / steps; pts.append(p)
        return np.array(pts)

    def side(self, d, angle, roll):
        s = np.cross(d, UP); s = unit(s) if np.linalg.norm(s) > 0.05 else np.array([1.0, 0, 0]); b = np.cross(s, d)
        return unit(d * math.cos(angle) + (s * math.cos(roll) + b * math.sin(roll)) * math.sin(angle))

    def grow(self):
        s, R, H = self.s, self.R, self.H
        # trunk: runs up to the fork, thinner from there
        n = 16 if self.size else 12
        lean = R.normal(0, 0.012, 2); w = R.normal(0, 1, (3, 2)); ys = np.linspace(0, 1, n + 1) ** 1.05 * H * 0.985
        bend = lambda y: np.array([sum(w[k][c] * math.sin((k + 1) * 1.9 * y / H + k) for k in range(3)) * 0.006 * H * (1 + 3 * s['wild'] * 3) * (y / H) + lean[c] * y for c in (0, 1)])
        fork = self.fork = s['fork'] * R.uniform(0.92, 1.08) * H if s['fork'] < 0.9 else 0.97 * H
        # above the fork the trunk is only one of the leaders: it leans off to one side and is no longer a pole
        off, sway = R.uniform(0, 6.283), R.uniform(0.1, 0.22) * (1 if s['fork'] < 0.9 else 0.15)
        aside = lambda y: np.array([math.cos(off), math.sin(off)]) * sway * max(0.0, y - fork * 0.94) + np.array([math.sin(y * 9 / H + off), math.cos(y * 7 / H)]) * 0.012 * max(0.0, y - fork * 0.7) * (1 + 6 * s['wild'])
        trunk = Branch(np.array([[(bend(y) + aside(y))[0], y, (bend(y) + aside(y))[1]] for y in ys]), 0, None, 0, 0.0); self.branches.append(trunk)
        leaders = 0 if s['fork'] >= 0.9 else (2, 3, int(R.integers(3, 6)))[self.size]
        nb = int(s['boughs'][self.size]); az = R.uniform(0, 6.283)
        top = 0.97
        for i in range(nb):
            u = (i + R.uniform(-0.3, 0.3)) / (nb - 1); u = min(max(u, 0), 1)
            # below the crown's foot nothing; boughs of a forking tree leave the trunk within a shorter stretch
            y = self.base * 0.93 + (min(top * H, fork) - self.base * 0.93) * u ** 0.9
            leader = i >= nb - leaders
            if leader: y = fork * R.uniform(0.82, 1.0)
            t = float(np.interp(y, trunk.p[:, 1], np.linspace(0, 1, len(trunk.p))))
            p, _ = trunk.point(t)
            az += 2.4 + R.normal(0, 0.35)
            v = u if s['fork'] < 0.9 else smooth(0, 1, u)
            ang = math.radians(s['angle'][0] + (s['angle'][1] - s['angle'][0]) * v + R.normal(0, 6))
            if leader: ang = math.radians(R.uniform(14, 34))
            d = np.array([math.cos(az) * math.sin(ang), math.cos(ang), math.sin(az) * math.sin(ang)])
            L = self.reach(p, unit(d + UP * s['up'] * 3)) * R.uniform(0.86, 1.02)
            if L < 0.05 * H: L = 0.05 * H * R.uniform(0.8, 1.3)
            b = Branch(self.curve(p, d, L, 7, s['wild'] * (1.25 if leader else 1), s['up'] * (0.5 if leader else 1)), 1, trunk, t, R.random()); self.branches.append(b)
        self.fill(1, s['n2'], 2); self.fill(2, s['n3'], 3)

    def fill(self, order, n, new):
        s, R = self.s, self.R
        parents = [b for b in self.branches if b.order == order]
        mean = np.mean([b.length for b in parents])
        budget = (n * (0.75, 0.9, 1.0)[self.size]) * len(parents)
        weight = np.array([b.length for b in parents]) ** 0.8; weight /= weight.sum()
        for b, w in zip(parents, weight):
            k = max(2 if order == 1 else 1, int(round(budget * w))); side = R.integers(2)
            for i in range(k):
                t = 0.2 + 0.76 * (i + R.uniform(0.1, 0.9)) / k if order == 1 else 0.25 + 0.7 * (i + R.uniform(0.1, 0.9)) / k
                p, d = b.point(t); side = 1 - side
                roll = R.normal(0, 0.35) + math.pi * side if R.random() < s['flat'] else R.uniform(0, 6.283)
                a = math.radians(s['a2'] * R.uniform(0.75, 1.25))
                e = self.side(d, a, roll)
                hang = s['hang'] * (1 if new == 2 else 1.6)
                L = min(self.reach(p, e) * 1.0 + 0.12 * b.length, b.length * (0.62 if order == 1 else 0.6) * (1.12 - 0.72 * t)) * R.uniform(0.75, 1.15)
                L = max(L, 0.28 * s['spray'])
                c = Branch(self.curve(p, e, L, 4 if new == 2 else 2, s['wild'] * 1.5, (0.05 if s['hang'] <= 0 else 0) - hang), new, b, t, R.random())
                c.p[:, 1] = np.maximum(c.p[:, 1], self.base * 0.8)
                self.branches.append(c)

    def thickness(self):
        """Each branch is as thick as what it carries (pipe model), then the whole is set to the trunk's measured girth."""
        P = 2.2; target = self.s['trunk'] * (self.H / self.s['h'][2]) ** 1.35 * self.R.uniform(0.92, 1.1)
        for b in sorted(self.branches, key=lambda b: -b.order):
            n = len(b.p); own = 0.0045 + 0.0012 * b.length * (4 - b.order)
            flow = np.full(n, own ** P)
            t = np.linspace(0, 1, n)
            for c in b.kids: flow[t <= c.at + 1e-6] += c.r[0] ** P
            flow += (0.0035 * b.length * (1 - t) * (3.2 - 0.8 * b.order)) ** P
            b.r = flow ** (1 / P)
        root = self.branches[0]
        at = np.interp(1.3, root.p[:, 1], root.r); tip = 0.0045
        q = math.log(target / tip) / math.log(at / tip)
        for b in self.branches: b.r = tip * (b.r / tip) ** q
        # a trunk gets thinner all the way up, and quicker where it hands over to its leaders
        y = root.p[:, 1]; root.r = np.minimum(root.r, target * 1.1 * np.clip(1 - 0.62 * y / self.fork, 0.02, 1) * np.where(y > self.fork, np.clip(1 - 0.85 * (y - self.fork) / (self.H - self.fork + 0.01), 0.05, 1), 1))
        root.r = np.maximum(root.r, 0.006)
        for b in self.branches[1:]:  # never thicker than what it grows from
            pr = np.interp(b.at, np.linspace(0, 1, len(b.parent.r)), b.parent.r); most = min(pr * 0.72, 0.004 + b.length / (58 if b.order == 1 else 85)); b.r = b.r * min(1.0, most / b.r[0])
            b.r[-1] *= 0.55

    def sway(self, p):
        """How far wind moves a place: nothing at the foot, most at the outer tips. A function of place, so wood and twigs stay together."""
        p = np.atleast_2d(p)
        return np.clip(smooth(0.08, 1, p[:, 1] / self.H) * (0.25 + 0.75 * np.minimum(1, np.hypot(p[:, 0], p[:, 2]) / self.rad)), 0, 1)

    def light(self, p):
        p = np.atleast_2d(p); mid = np.array([0, self.base + (self.H - self.base) * 0.42, 0])
        q = (p - mid) / np.array([self.rad, (self.H - self.base) * 0.58, self.rad])
        return np.clip(np.linalg.norm(q, axis=1) * 0.8 + 0.22 * q[:, 1], 0, 1)

    def outward(self, p):
        mid = np.array([0, self.base + (self.H - self.base) * 0.4, 0]); q = (p - mid) / np.array([self.rad, (self.H - self.base) * 0.62, self.rad]); q[1] += 0.25
        return unit(q)

    # -- wood -----------------------------------------------------------------------------------------------------------
    def wood(self, level):
        s = self.s; m = Mesh(); budget = WOOD0[self.size]
        order = sorted(self.branches, key=lambda b: (b.order, -b.r[0]))
        for b in order:
            r = b.r[0]
            if level == 0:
                sides = {0: 12 if self.size else 9, 1: 6 if r > 0.05 else 5, 2: 4 if r > 0.03 else 3, 3: 3}[b.order]; keep = {0: 99, 1: 7, 2: 3, 3: 1}[b.order]
            elif level == 1:
                if b.order == 3: continue
                sides = {0: 7, 1: 4, 2: 3}[b.order]; keep = {0: 7, 1: 3, 2: 1}[b.order]
            else:
                if b.order >= 2: continue
                sides = {0: 4, 1: 3}[b.order]; keep = {0: 4, 1: 2}[b.order]
            cost = 2 * sides * min(keep, len(b.p) - 1)
            limit = (budget, 1700 - (0 if self.size else 500), 270)[level]
            if m.triangles + cost > limit and b.order: continue
            self.tube(m, b, sides, keep, level)
        return m

    def tube(self, m, b, sides, keep, level):
        s, foot = self.s, b.order == 0
        p, r = b.p, b.r
        if len(p) - 1 > keep:
            t = np.linspace(0, len(p) - 1, keep + 1); i = np.arange(len(p)); p = np.stack([np.interp(t, i, p[:, k]) for k in range(3)], 1); r = np.interp(t, i, r)
        if foot:  # more rings at the foot for a round root flare
            ys = [(-0.3, 0.0, 0.12, 0.3, 0.6, 1.1), (-0.3, 0.25, 0.9), (-0.3,)][level]; rest = p[:, 1] > ys[-1] + 0.4
            extra = np.array([[np.interp(max(y, 0), p[:, 1], p[:, 0]), y, np.interp(max(y, 0), p[:, 1], p[:, 2])] for y in ys])
            r = np.concatenate([np.interp(np.maximum(ys, 0), p[:, 1], r), r[rest]]); p = np.concatenate([extra, p[rest]])
            flare = Noise(self.R if level == 0 else np.random.default_rng(1), f=1.5) if level == 0 else self.flare
            self.flare = flare
        elif level < 2:  # collar where it leaves its parent
            r = r.copy(); r[0] *= 1.25
        n = len(p); rep = max(1, round(2 * math.pi * r[0] / (s['rep'] * 0.75))) if foot else 1
        rr = np.random.default_rng([int(b.phase * 1e6)]); u0, v = (0.0 if foot else rr.random()), rr.random()
        # a thin branch shows a narrow strip of the picture, not all of it squeezed together
        wide = rep if foot else min(1.0, max(0.12, 2 * math.pi * float(r[0]) / s['rep']))
        T = np.gradient(p, axis=0); ref = None; rings = []
        ls = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        sway = self.sway(p); lit = self.light(p)
        for i in range(n):
            t = unit(T[i]); ref = np.cross(t, [1.0, 0, 0] if abs(t[1]) > 0.8 else UP) if ref is None else ref - t * (ref @ t); ref = unit(ref); bi = np.cross(t, ref)
            thin = float(smooth(0.07 if self.size else 0.045, 0.015, r[i])); y = p[i][1]
            shade = 0.74 + 0.26 * lit[i]
            soil = 0.7 + 0.3 * float(smooth(-0.1, 1.0, y)) if foot else 1.0
            col = np.array([1.0, 1, 1]) * (1 - thin) + np.array(s['wood']) * thin
            if self.name == 'birch': # dark and cracked at the foot of an old birch, white above
                old = float(smooth(1.6, 0.2, y)) * (0, 0.3, 0.62)[self.size] if foot else 0; col = col * (1 - old)
            ring = []
            for k in range(sides + 1):
                a = k / sides * 2 * math.pi; e = ref * math.cos(a) + bi * math.sin(a); q = r[i]
                if foot:
                    fall = math.exp(-max(y, 0) / (3.2 * self.s['trunk'] * self.H / self.s['h'][2])); q *= 1 + 0.55 * fall * (0.75 + 1.1 * self.flare(math.cos(a), y * 0.15, math.sin(a))) + 0.09 * self.flare(math.cos(a) + 3, y * 0.35, math.sin(a))
                ring.append(m.vert(p[i] + e * q, e, u0 + (k / sides) * wide, (v + ls[i] / s['rep']), np.clip(col * shade * soil, 0, 1), (sway[i], 0, b.phase)))
            if rings:
                a, c = rings[-1], ring
                for k in range(sides): m.tri(a[k], c[k + 1], a[k + 1]); m.tri(a[k], c[k], c[k + 1])
            rings.append(ring)

    # -- cards ----------------------------------------------------------------------------------------------------------
    def cards(self):
        """Sprays at the ends of the wood. Each: foot, direction, side, size, tile, phase, hue."""
        s, R = self.s, self.R
        size0 = s['spray'] * (0.72, 0.88, 1.0)[self.size]; want = CARDS0[self.size]
        thin = [b for b in self.branches if b.order >= 1]
        # ends first, then along the branches in proportion to their length
        seats = [(b, 0.97) for b in thin] + [(self.branches[0], 0.99)] * 3
        run = np.array([b.length * (0.35 if b.order == 1 else 1.0) for b in thin]); run /= run.sum()
        for b, k in zip(thin, R.multinomial(max(0, want - len(seats)), run)):
            lo = 0.45 if b.order == 1 else 0.15
            seats += [(b, lo + (0.97 - lo) * (j + R.random()) / k) for j in range(k)]
        if len(seats) > want: seats = [seats[i] for i in sorted(R.permutation(len(seats))[:want])]
        out = []
        for b, t in seats:
            p, d = b.point(min(t, 1)); end = t > 0.95
            e = unit(d + R.normal(0, 0.2, 3)) if end else self.side(d, math.radians(s['a2'] * R.uniform(0.6, 1.2)), R.uniform(0, 6.283))
            e = unit(e + UP * (0.12 if s['hang'] <= 0 else -s['hang'] * R.uniform(1.0, 6.0) if s['hang'] > 0.1 else 0.03) + 0.22 * self.outward(p))
            if s['hang'] < 0: e = unit(e + UP * 0.25 * R.random())
            w = np.cross(e, R.normal(0, 1, 3)); w = unit(w)
            out.append((p, e, w, size0 * R.uniform(0.72, 1.2) * (1 if b.order > 1 else 0.9), int(R.integers(5)), b.phase, R.random()))
        self.near = out

    def foliage(self, level):
        m = Mesh(); R = np.random.default_rng([7, level, self.size])
        if level == 0: cards = self.near
        else:
            want = (CARDS1, CARDS2)[level - 1][self.size]; mids = np.array([c[0] + c[1] * c[3] * 0.5 for c in self.near])
            # an even subset: farthest from those already chosen, in order of a grown spacing
            pick = [int(np.argmax(mids[:, 1]))]; d = np.linalg.norm(mids - mids[pick[0]], axis=1)
            while len(pick) < min(want, len(mids)): i = int(np.argmax(d)); pick.append(i); d = np.minimum(d, np.linalg.norm(mids - mids[i], axis=1))
            s0 = sum(c[3] ** 2 for c in self.near) * COVER[0]
            k = math.sqrt(s0 / (sum(self.near[i][3] ** 2 for i in pick) * COVER[1])) * (0.94, 0.9)[level - 1]
            cards = []
            for i in pick:
                p, e, w, z, _, ph, hue = self.near[i]; big = z * k
                cards.append((p - e * (big - z) * 0.72, e, w, big, 5 + int(R.integers(3)), ph, 0.5 + (hue - 0.5) * 0.4))
        for p, e, w, z, tile, ph, hue in cards:
            mid = p + e * z * 0.5; o = self.outward(mid); f = np.cross(e, w); f = f if f @ o >= 0 else -f
            lit = float(self.light(mid)[0]); v = (0.5 + 0.5 * lit) * (0.84 + 0.16 * hue); warm = 0.45 * hue + 0.4 * lit
            col = np.clip([v * (0.84 + 0.16 * warm), v * (0.92 + 0.08 * warm), v * (0.9 - 0.12 * warm)], 0, 1)
            tx, ty = tile % 4, tile // 4; ids = []; flip = hue * 7 % 1 < 0.5
            sag = (0.05 if self.s['hang'] < 0.1 else 0.0) * z
            for y in (0, 1):
                for x in (-1, 1):
                    q = p + e * (y * z) + w * (x * z / 2) - UP * sag * y
                    if q[1] < self.base * 0.72: q = np.array([q[0], self.base * 0.72, q[2]])
                    n = unit(o * 0.9 + unit(q - mid + o * z) * 0.5 + f * (0.3 if level == 0 else 0.08))
                    u = 0.5 + (x if not flip else -x) * 0.496
                    ids.append(m.vert(q, n, (tx + u) / 4, (ty + 1 - (0.004 + y * 0.992)) / 2, col, (float(self.sway(q)[0]), 0.12 + 0.5 * y, ph)))
            m.tri(ids[0], ids[1], ids[3]); m.tri(ids[0], ids[3], ids[2])
        return m


class Mesh:
    def __init__(self): self.pos, self.nor, self.uv, self.col, self.wind, self.idx = [], [], [], [], [], []
    def vert(self, p, n, u, v, c, w):
        self.pos.append(p); self.nor.append(n); self.uv.append((u, v)); self.col.append(c); self.wind.append(w); return len(self.pos) - 1
    def tri(self, a, b, c): self.idx.append((a, b, c))
    @property
    def triangles(self): return len(self.idx)
    def arrays(self): return {k: np.array(getattr(self, k), 'float32' if k != 'idx' else 'uint32') for k in ('pos', 'nor', 'uv', 'col', 'wind', 'idx')}


# covered share of a near tile and of a bough tile (pictures.py prints them)
COVER = (0.24, 0.3)


def main():
    only = ARGS[1].split(',') if len(ARGS) > 1 and not ARGS[1].startswith('-') else list(SPECIES)
    seeds = [int(x) for x in ARGS[2].split(',')] if len(ARGS) > 2 and not ARGS[2].startswith('-') else [1, 2, 3, 4]
    far = None
    if FAR:
        sys.path.insert(0, str(Path(__file__).parent)); import far as farmod; far = farmod.Studio(TEX, WORK / 'far')
    for name in only:
        t0 = time.time(); arrays, info = {}, []
        for size in range(3):
            for seed in seeds:
                t = Tree(name, seed, size); vid = f"{name}_{'sml'[size]}{seed}"
                lods = [(t.wood(l).arrays(), t.foliage(l).arrays()) for l in range(3)]
                P = lods[0][1]['pos']; W = np.concatenate([lods[0][0]['pos'], P])
                rad = float(np.percentile(np.hypot(P[:, 0], P[:, 2]), 95)); top = float(P[:, 1].max())
                info.append(dict(id=vid, size=size, height=round(top, 3), crownRadius=round(rad, 3), triangles=[len(w['idx']) + len(f['idx']) for w, f in lods], wood=[len(w['idx']) for w, _ in lods],
                                 leafFrom=round(float(np.percentile(P[:, 1], 0.3)), 2), crownFrom=round(float(np.percentile(P[:, 1], 5)), 2), trunk=round(float(np.interp(1.3, t.branches[0].p[:, 1], t.branches[0].r)), 3), thinnest=round(float(min(b.r[0] for b in t.branches)), 4), branches=len(t.branches)))
                for l, parts in enumerate(lods):
                    for part, a in zip(('wood', 'cards'), parts):
                        for k, v in a.items(): arrays[f'{vid}/{l}/{part}/{k}'] = v
                if far: info[-1]['far'] = far.shoot(name, vid, SPECIES[name]['twigs'], lods, max(top, 2 * rad) * 1.04)
                print(vid, info[-1]['triangles'], 'r', info[-1]['crownRadius'], 'h', info[-1]['height'], 'trunk', info[-1]['trunk'], 'thinnest', info[-1]['thinnest'], 'branches', info[-1]['branches'], flush=True)
        index, at = {}, 0
        with open(WORK / f'{name}.bin', 'wb') as f:
            for k, v in arrays.items(): f.write(v.tobytes()); index[k] = [at, v.size]; at += v.nbytes
        (WORK / f'{name}.json').write_text(json.dumps(dict(latin=SPECIES[name]['latin'], twigs=SPECIES[name]['twigs'], height=SPECIES[name]['h'][2], variants=info, index=index)))
        print(name, f'{time.time() - t0:.0f} s', flush=True)


if __name__ == '__main__': main()
