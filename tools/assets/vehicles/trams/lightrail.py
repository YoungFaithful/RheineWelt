"""Builds the high-floor car of the U lines, near, middle and far, with the tools of the trams (build.py, skin.py).
  blender -b --python tools/assets/vehicles/trams/lightrail.py -- --out public/models/vehicles/lightrail.glb
Own drawing after free photographs, plain colours, without badges, letters or numbers. Each half has its driver's place in
front, on its left a grille behind the driver's window, on its right a narrow door; the rear half is drawn turned round.
The arms of the collector are a piece of their own: how high they reach is the game's affair."""
import argparse, math, pathlib, sys
import numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import build
from build import FAR, FARGLASS, Form, GLASS, MID, NEAR, RUBBER, around, crate, ends, mirror, seat, window
from skin import Geo, Side, disc, lin, rect, write_glb

WINE, SEAM, WHITE, ROOF = "#96162a", "#5f0d1a", "#dcdbd6", "#303336"
DUST, CAST, GEAR = "#5d564c", "#494540", "#33373a"
HALF, SILL, HEAD, BAR = 7.0, 1.9, 2.77, 2.46
DOORS = [-1.1, 3.3]
#: The narrow door behind the driver, on the right only.
SLIM = -5.08
WINDOWS = [(-4.62, -3.36), (-3.24, -1.98), (-.22, 1.04), (1.16, 2.42), (4.18, 5.5)]
#: Dark, for the lit cabin at night shows every colour one and a half times as bright.
CLOTH = ("#25282e", "#2f3239")
HOLE = "none"
#: Skirt over a bogie: along (= -z) of its middle, and the outline it leaves free.
OVER = {3: [(1.86, .5), (1.86, .74), (2.12, .885), (3.98, .885), (4.3, .74), (4.3, .5)], -7: [(-7.2, .5), (-7.2, .885), (-5.95, .885), (-5.62, .74), (-5.62, .5)]}


# ------------------------------------------------------------------ what the years leave on it
FILM, RUST, SOOT, DULL = (lin(c) for c in ("#5b4a3c", "#5e3d2a", "#4d4a45", "#6a6762"))
def ease(a, b, v): t = min(1, max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t)
def cloud(*q):
    """Soft patches, 0 to 1."""
    x, y = q
    return .5 + .22 * math.sin(x * 2.1 + 1.3 * math.sin(y * 1.7 + .4)) + .17 * math.sin(x * 5.3 + y * 3.1 + 2) + .11 * math.sin(x * 11.7 - y * 6.3)
def over(c, soil, a): return tuple(u + (v - u) * a for u, v in zip(c, soil))


class Dirt:
    """Colours the points of a side: brown film from below, rust thrown up by the wheels, runs below rubbers and gutter, a dull roof."""
    def __init__(s, side, runs, seed): s.side, s.runs, s.seed = side, runs, seed

    def __call__(s, p, c):
        x, y, z = p
        k = cloud(z + s.seed, y * .8 + s.side * 4)
        if y > 3.2:  # dust of the carbon strips, most around the collector
            return over(c, DULL, .5 * ease(.35, .8, cloud(z * .8 + s.seed, x * 2.2))) if y > 3.26 else over(c, SOOT, .16 * k)
        front = ease(-5.9, -6.7, z)
        c = over(c, FILM, (.16 + .55 * k) * (1 - ease(.72, 1.62, y)) * (1 - .45 * front))
        near = max(math.exp(-((z - b) / 1.25) ** 2) for b in (-3, 7))
        c = over(c, RUST, .5 * near * (.5 + .7 * k) * (1 - ease(.78, 1.3, y)))
        run = max([r * max(0, 1 - abs(-z - a) / w) * ease(v - l, v, y) for a, v, l, w, r in s.runs if y <= v + .001 and z > -6.2] or [0])
        return over(c, SOOT, run)


def soiled(g, start, dirt):
    """Takes `dirt` over what was drawn into the paint since `start`."""
    bag = g.bags.get("paint", [])
    for i in range(start, len(bag)):
        p, n, c, uv = bag[i]
        bag[i] = (p, n, tuple(dirt(q, k) for q, k in zip(p, c)), uv)


def runs_of(side, seed):
    """Where water runs down one side: (along, from, length, half width, strength)."""
    out, r = [], np.random.default_rng(int(seed * 10) + (3 if side > 0 else 8))
    for a, b in WINDOWS:
        for e in (-b + .07, -a - .07): out.append((e + r.uniform(-.03, .03), SILL - .035, r.uniform(.22, .52), r.uniform(.03, .055), r.uniform(.22, .42)))
        if r.random() < .7: out.append((r.uniform(-b + .3, -a - .3), SILL - .035, r.uniform(.12, .3), .035, .22))
    for _ in range(9): out.append((r.uniform(-6.6, 5.3), 3.15, r.uniform(.1, .28), r.uniform(.03, .07), r.uniform(.2, .4)))
    return out


class Car(Form):
    """Upright sides that draw in over the last 1.75 m, tight corners, a flat face."""
    def __init__(s):
        super().__init__(1.325, .52, 2.92, 3.35, HALF, True, (1.15, .055), (2.46, .008), lambda y: .085 * max(0, y - 1.84), D=1.75, back=.2, face=.25)
        def arc(x, y): return x, y, np.concatenate(([0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))))
        w = s.W * s.w(s.yw)
        s.rx, s.ry, s.rl = arc(np.array([w, 1.309, 1.29, 1.27, 1.215, .95, .5, 0]), np.array([2.92, 3.0, 3.17, 3.235, 3.275, 3.31, 3.34, 3.35]))
        t = np.linspace(0, 1, 30)
        x, z = list(1.325 - .125 * t ** 1.35), list(1.62 * t)
        u = np.linspace(0, math.pi / 2, 9)[1:]
        x += list(1.1 + .1 * np.cos(u)); z += list(1.62 + .1 * np.sin(u))
        q = np.linspace(1.1, 0, 16)[1:]
        x += list(q); z += list(1.72 + .03 * (1 - (q / 1.1) ** 2))
        nx, nz, s.nl = arc(np.array(x), np.array(z))
        s.nx, s.nz = nx / s.W, nz / s.W
        s.set, s.floor = .22, 1.0
        s.a1, s.v1 = s.nose + s.nl[-1], s.yw + s.rl[-1]
        #: along: where the corner begins, and where the face does
        s.corner, s.face0 = s.nose + float(s.nl[29]), s.nose + float(s.nl[37])

    def v(s, y): return y if y <= s.yw else s.yw + float(np.interp(y, s.ry, s.rl))


def side_of(f, side, level):
    s = Side(f.at(side), f.a0, f.a1, f.y0, f.v1, lambda a, v: WINE)
    s.nose = f.corner
    for l in f.rl[1:-1] if level != FAR else f.rl[[2, 4]]: s.cut((f.a0, f.yw + l), (f.a1, f.yw + l))
    for y in (f.tuck[0], f.bulge[0], f.yw) + ((.8,) if level == NEAR else ()): s.cut((f.a0, y), (f.a1, y))
    for k in {NEAR: (0, 3, 7, 12, 18, 24, 29, 30, 31, 32, 33, 34, 35, 36, 37, 41, 46), MID: (0, 9, 18, 29, 31, 33, 35, 37, 44), FAR: (0, 29, 37)}[level]:
        s.cut((f.nose + float(f.nl[k]), f.y0), (f.nose + float(f.nl[k]), f.v1))
    return s


def leaf(S, a, b, level, wide=.27, deep=None):
    """One leaf of a door from z = a to b: white below, red above, a tall narrow pane."""
    deep = deep or (.026 if level == NEAR else 0.)
    m = -(a + b) / 2
    S.add(rect(-b, 1.03, -a, 2.84), WINE, depth=deep)
    S.add(rect(-b, 1.03, -a, 1.84), WHITE, depth=deep)
    n = 5 if level == NEAR else 2
    if level == NEAR and wide < .3: S.add(rect(-b, 1.03, -b + .02, 2.84) if abs(b) < .01 else rect(-a - .02, 1.03, -a, 2.84), RUBBER, depth=deep)
    if level != FAR: S.add(rect(m - wide / 2 - .028, 1.87, m + wide / 2 + .028, 2.79, .11, n), RUBBER, depth=deep)
    S.add(rect(m - wide / 2, 1.9, m + wide / 2, 2.76, .09 if level != FAR else 0, n), FARGLASS if level == FAR else GLASS, "glass", deep + (.01 if level == NEAR else 0))


#: The two leaves of a door, z from its middle.
LEAVES = [(-.655, -.003), (.003, .655)]
#: Where a leaf turns: so far from the middle of the car.
HINGE = 1.262
#: The buttons, z from the middle of the door, and their height.
BUTTON = (.78, 1.56)


def wing(k):
    """A leaf of a door on the right, `k` 0 = the one in front; the place where it turns is x = z = 0."""
    f, g = Car(), Geo()
    a, b = LEAVES[k]
    for deep in (.026, .062):
        S = Side(f.at(1), -b, -a, 1.03, 2.84, lambda *_: WINE); S.nose = math.inf
        leaf(S, a, b, NEAR, deep=deep)
        q = Geo(); S.build(q)
        for s, bag in q.bags.items():
            if deep > .03 and s == "glass": continue
            for p, n, c, uv in bag: g.bags.setdefault(s, []).append((p, n, c, uv) if deep < .03 else (p[::-1], tuple(-m for m in n), c[::-1], uv[::-1]))
    ys = [1.03, 1.84, 2.84]
    x = lambda y, d: f.at(1)(0, y)[0] - d
    for z in (a, b):
        for y0, y1 in zip(ys, ys[1:]): g.quad((x(y0, .026), y0, z), (x(y1, .026), y1, z), (x(y1, .062), y1, z), (x(y0, .062), y0, z), RUBBER, out=(1.2, 1.9, (a + b) / 2))
    z = a if k == 0 else b
    for bag in g.bags.values():
        for i, (p, n, c, uv) in enumerate(bag): bag[i] = (tuple(q - np.array((HINGE, 0, z)) for q in p), n, c, uv)
    return g


def ring():
    """What lights up round a button on the right side, outside and inside."""
    g, f = Geo(), Car()
    out = f.at(1)(0, BUTTON[1])[0] + .0145
    for x, way in ((out, 1), (f.W - .07 - .0165, -1)):
        for i in range(16):
            t = [2 * math.pi * j / 16 for j in (i, i + 1)]
            q = [(x, BUTTON[1] + r * math.sin(u), r * math.cos(u)) for r, u in ((.03, t[0]), (.046, t[0]), (.046, t[1]), (.03, t[1]))]
            g.quad(*q, "#ffffff", "lamp", (x - way, BUTTON[1], 0))
    return g


def door(S, g, f, side, d, level, slim=False):
    w = .32 if slim else .68
    S.add(rect(-d - w, .99, -d + w, 2.87, .04 if level == NEAR else 0, 2), RUBBER)
    if slim: leaf(S, d - w + .035, d + w - .035, level, .3)
    elif level == NEAR: S.add(rect(-d - w + .02, 1.02, -d + w - .02, 2.85), None, HOLE, .03, RUBBER)  # the leaves are pieces of their own
    else:
        for a, b in LEAVES: leaf(S, d + a, d + b, level)
    # the skirt opens for the steps
    S.add(rect(-d - w, f.y0, -d + w, .97), SEAM if level == FAR else "#1a1214", depth=.0 if level == FAR else .16, wall=SEAM)
    if level == FAR: return
    x = side * f.W
    for y, out in ((.58, .02), (.79, -.05)):
        g.box(x + side * out - (.2 if side > 0 else 0), y - .035, d - w + .02, x + side * out + (0 if side > 0 else .2), y, d + w - .02, "#4b4d4e")
        if level == NEAR: g.box(x + side * (out + .004) - .012, y - .03, d - w + .02, x + side * (out + .004) + .012, y + .004, d + w - .02, "#b59a3a")
    if slim: return
    for e in (-1, 1):
        q = -d + e * .78
        S.add(disc(q, 2.2, .052, 14 if level == NEAR else 8), "#d8d6cf", depth=-.008 if level == NEAR else 0, wall="#8f8d88")
        S.add(disc(q, 2.2, .034, 12 if level == NEAR else 6), "#7a1018", depth=-.012 if level == NEAR else 0)
        if level == NEAR:
            S.add(disc(q, BUTTON[1], .05, 14), "#25282a", depth=-.012, wall="#25282a")
            S.add(disc(q, BUTTON[1], .029, 10), "#a01a22", depth=-.02, wall="#55585a")
            # the same on the post inside
            i = side * (f.W - .07)
            g.drum(i - side * .007, BUTTON[1], -q, .05, .014, "#25282a", "#25282a", 14, faces=(-side,))
            g.drum(i - side * .012, BUTTON[1], -q, .029, .02, "#a01a22", "#55585a", 10, faces=(-side,))


def face(S, g, f, s, level):
    """Windscreen in rubber, the red bumper with its square lamps."""
    n = 6 if level == NEAR else 2
    def field(w, y0, y1, r): return around(f, [(max(0, x), f.v(y)) for x, y in rect(-w, y0, w, y1, r, n)])
    S.add(field(1.07, 1.865, 3.12, .14), RUBBER)
    S.add(field(1.03, 1.905, 3.08, .11), FARGLASS if level == FAR else GLASS, "glass", .012 if level == NEAR else 0)
    # the dark upper part, with the sign behind it
    S.add(field(1.03, 2.735, 3.08, .11), "#0d0f10", depth=.012 if level == NEAR else 0)
    a, y0, y1, out = f.corner, .74, 1.25, .1
    def swell(x, y): return -out * min(1, max(0, (x - a) / (f.face0 - a))) * min(1, max(0, (y1 - y) / .03), max(0, (y - y0) / .03))
    far = level == FAR
    S.add([(a, y0), (f.a1, y0), (f.a1, y1), (a, y1)], WINE, depth=0 if far else swell, wall=SEAM)
    if not far:
        for y in (y0 + .03, y1 - .03): S.cut((a, y), (f.a1, y))
    k = 0. if far else out
    def lampfield(x0, x1, y0, y1, r=.0): return [(f.front(-x), y) for x, y in rect(-x1, y0, -x0, y1, r, 4 if level == NEAR else 1)]
    S.add(lampfield(.6, .97, .95, 1.185, .045), "#aeb2b4", depth=-k - (.018 if level == NEAR else 0), wall="#7d8183")
    S.add(lampfield(.63, .94, .98, 1.155, .03), "#35393b", depth=-k + (.012 if level == NEAR else 0))
    for x, r in ((.845, .066), (.705, .05)):
        S.add([(f.front(p), y) for p, y in disc(x, 1.068, r * 1.18, 16 if level == NEAR else 8)], "#8f9496", depth=-k + (.02 if level == NEAR else 0))
        if x > .8: S.add([(f.front(p), y) for p, y in disc(x, 1.068, r, 16 if level == NEAR else 8)], "#ffffff", "lamp", -k + (.014 if level == NEAR else 0))
        # behind, the small one is red
        else: S.add([(f.front(p), y) for p, y in disc(x, 1.068, r * 1.05, 16 if level == NEAR else 8)], "#d3170c", "tail", -k + (.013 if level == NEAR else 0))
    S.add(lampfield(.62, .95, .85, .925), "#d3170c", "tail", -k - (.006 if level == NEAR else 0), "#3a3d3f")


def bogie(g, z, level):
    """Two axles in an open cast frame, dusty from the track; one sees it below the skirt."""
    r, base = .37, 2.1
    n = {NEAR: 26, MID: 12, FAR: 8}[level]
    for dz in (-base / 2, base / 2):
        for s in (-1, 1):
            x = s * .74
            if level == FAR: g.drum(x, r, z + dz, r, .12, CAST, "#3a3632", n, faces=(s,)); continue
            g.drum(x, r, z + dz, r, .12, "#9a958c", "#4a443d", n, faces=(s,))
            g.drum(x - s * .06, r, z + dz, r + .026, .024, "#57534d", "#2a2725", n, faces=(s,))
            if level == NEAR:
                g.drum(x + s * .014, r, z + dz, r * .8, .12, "#3a3632", "#57504a", 20, faces=(s,))
                g.drum(x + s * .05, r, z + dz, r * .32, .13, "#2a2826", "#6a6257", 12, faces=(s,))
        if level == NEAR: g.tube([(-.74, r, z + dz), (.74, r, z + dz)], .07, "#24221f", 8)
    for s in (-1, 1):
        x = s * .99
        def beam(pts, w, c):
            """A plate with this outline (z, y), `w` thick."""
            o, i = x + s * w / 2, x - s * w / 2
            m = (x, sum(p[1] for p in pts) / len(pts), z + sum(p[0] for p in pts) / len(pts))
            for (za, ya), (zb, yb) in zip(pts, pts[1:] + pts[:1]): g.quad((i, ya, z + za), (o, ya, z + za), (o, yb, z + zb), (i, yb, z + zb), c, out=m)
            top, low = sorted((p for p in pts if p[1] >= .5)), sorted((p for p in pts if p[1] < .5))
            for (a, b), (c0, d) in zip(zip(top, top[1:]), zip(low, low[1:])): g.quad((o, a[1], z + a[0]), (o, b[1], z + b[0]), (o, d[1], z + d[0]), (o, c0[1], z + c0[0]), c, out=(0, .5, z))
        # high over the axles, hanging down between them
        e = base / 2
        if level == FAR: g.box(x - .05, .3, z - e - .2, x + .05, .66, z + e + .2, CAST); continue
        beam([(-e - .32, .62), (-e + .3, .64), (-.52, .56), (.52, .56), (e - .3, .64), (e + .32, .62), (e + .32, .46), (e - .3, .45), (.52, .24), (-.52, .24), (-e + .3, .45), (-e - .32, .46)], .09, DUST)
        for dz in (-e, e):
            g.box(x - .07, .22, z + dz - .14, x + .07, .54, z + dz + .14, CAST, bevel=.03)
            if level != NEAR: continue
            g.drum(x + s * .07, r, z + dz, .1, .05, "#3b3733", "#6f675b", 14, faces=(s,))
            for q in (-.2, .2): g.tube([(x, .5, z + dz + q), (x, .7, z + dz + q)], .055, "#6a6358", 8)
            k = dz - math.copysign(r + .06, dz)
            g.box(x - .26, .2, z + k - .045, x - .12, .56, z + k + .045, "#3a2f28", bevel=.01)
        if level == NEAR:
            for dz in (-.2, .2):
                g.tube([(x + s * .01, .5, z + dz), (x + s * .01, .82, z + dz)], .085, "#37393a", 10)
                for i in range(4): g.tube([(x + s * .01, .54 + .07 * i, z + dz), (x + s * .01, .565 + .07 * i, z + dz)], .1, "#5a5c5b", 10)
            g.box(x - .03, .1, z - .42, x + .05, .2, z + .42, "#3f3a34", bevel=.02)  # the magnet over the rail
            g.tube([(x + s * .06, .42, z - .5), (x + s * .07, .34, z), (x + s * .06, .42, z + .5)], .016, "#2b2927", 5)
    g.box(-.9, .3, z - .3, .9, .62, z + .3, "#2a2825")
    if level != FAR: g.box(-.55, .28, z - .85, .55, .6, z + .85, "#252321")


def saloon(g, f, level, win, doors, z0, z1, seats):
    """Inside: pale walls, two rows of light, blue-grey poles, seats two and two, a panel beside each entrance."""
    fl, ce, x, near = f.floor, 3.02, f.W - .07, level == NEAR
    wall, low, pole = "#a19c8c", "#837f73", "#5d6f86"
    build.YELLOW = "#2b333d"  # the handles on the seats
    g.quad((-x, fl, z0), (x, fl, z0), (x, fl, z1), (-x, fl, z1), "#2c3032", "room", (0, 0, 0))
    g.quad((-x, ce, z0), (x, ce, z0), (x, ce, z1), (-x, ce, z1), "#a9a69a", "room", (0, 9, 0))
    for s in (-1, 1):
        g.box(s * .62 - .1, ce - .05, z0 + .1, s * .62 + .1, ce, z1 - .1, "#fff8e4", "room", 0, "t")
        inner = (s * 9, 1.7, 0)
        D = doors[s]
        gaps = sorted([(d - w, d + w) for d, w in D])
        cuts = [z0] + [min(z1, max(z0, q)) for p in gaps for q in p] + [z1]
        for a, b in zip(cuts[::2], cuts[1::2]):
            if b - a > .05: g.quad((s * x, fl, a), (s * x, fl, b), (s * x, SILL, b), (s * x, SILL, a), low, "room", inner)
        g.quad((s * x, HEAD, z0), (s * x, HEAD, z1), (s * (x - .26), ce, z1), (s * (x - .26), ce, z0), wall, "room", inner)
        at = z0
        for a, b in sorted([w for w in win[s] if w[0] >= z0 - .01] + gaps) + [(z1, z1)]:
            if a - at > .02: g.quad((s * x, SILL, at), (s * x, SILL, a), (s * x, HEAD, a), (s * x, HEAD, at), wall, "room", inner)
            at = max(at, b)
        # rows between the doors
        a = z0 + .08
        for d, w in sorted(D) + [(math.inf, 0)]:
            b = z1 - .15 if d == math.inf else d - w - .1
            if b - a > .7:
                n = max(1, int((b - a) / .82)); step = (b - a) / n
                for i in range(n):
                    z = a + step * (i + .5); way = -1 if i % 2 == 0 else 1
                    for k, off in enumerate((.27, .72)):
                        seat(g, s * (x - off), fl, z, way, CLOTH, level, "#5e5c54")
                        if not k: seats.append([round(s * (x - off), 3), round(fl, 3), round(z, 3), way])
            a = d + w + .1
        for d, w in D:
            if w < .5: continue
            for e in (-1, 1):
                p = d + e * (w + .06)
                g.tube([(s * (x - .92), fl, p), (s * (x - .92), ce, p)], .019, pole, 6 if near else 4, "room")
                # a panel below, glass above it is left out
                g.box(min(s * (x - .04), s * (x - .9)), fl + .05, p - .015, max(s * (x - .04), s * (x - .9)), fl + .92, p + .015, "#aaa594", "room")
        if near: g.tube([(s * .4, ce - .2, z0 + .15), (s * .4, ce - .2, z1 - .15)], .015, pole, 5, "room")


def arms(level):
    """The four arms and the bow, folded so far that all of it stays under 4.4 m, for the tubes."""
    g, keep = Geo(), build.WIRE
    build.WIRE = 4.35
    build.scissors(g, 3.52, 3.4, level)
    build.WIRE = keep
    return g


def roof(g, end, level):
    top = 3.33
    for s in (-1, 1):
        if level != FAR: g.box(s * 1.15 - .02, 3.255, -5.2, s * 1.15 + .02, 3.3, 6.75, "#8d9091", skip="b")
    if level != FAR:
        g.drum(.0, 3.42, -6.05, .07, .001, None, "#c27a1c", 10, "z", faces=(-1,))
        g.tube([(0, 3.3, -6.0), (0, 3.47, -6.0)], .07, "#c27a1c", 10 if level == NEAR else 6)
        g.box(-.75, 3.3, -6.25, -.5, 3.45, -5.95, GEAR, bevel=.02); g.tube([(.55, 3.3, -5.9), (.55, 3.5, -5.9)], .09, GEAR, 8)
        if level == NEAR: g.tube([(-.3, 3.3, -5.4), (-.3, 3.72, -5.3)], .012, "#1c1d1e", 4)
    def cover(a, b, w, high, c, ribs=5): crate(g, -w, a, w, b, top, 3.32 + high, level, c, ribs)
    if end == "rear":
        cover(-3.6, -2.1, .62, .24, "#3d4144"); cover(.4, 2.2, .8, .2, "#5d6265", 7); cover(3.6, 5, .62, .26, "#3d4144")
        return
    cover(-1.6, .1, .72, .28, "#3d4144"); cover(.5, 1.2, .34, .22, "#5d6265", 3)
    if level != FAR:
        for z in (5.0,): cover(z, z + .5, .45, .18, "#2a2d2f", 0)
    if level == NEAR:
        for x in (-.35, .35): g.tube([(x, 3.44, 4.2), (x, 3.42, 6.6)], .022, "#1c1e20", 5)


def half(end, level, seats):
    f, g = Car(), Geo()
    near, far = level == NEAR, level == FAR
    glazed, all_doors = {}, {}
    for s in (-1, 1):
        S = side_of(f, s, level)
        # nothing hangs below the skirt but its corner in front and the steps
        S.add(rect(f.a0, f.y0, f.a1, .74), None, HOLE)
        S.add([(5.42, f.y0), (f.corner + .04, f.y0), (f.face0, .74), (5.3, .74)], WINE)
        S.add(rect(f.a0, 1.25, f.a1, 1.84), WHITE)
        S.add(rect(f.a0, 2.865, f.corner - .02, f.v(2.965)), WHITE)
        S.add(rect(f.a0, f.v(3.255), f.a1, f.v1), ROOF)
        if not far:
            S.add(rect(f.a0, 1.246, f.corner - .05, 1.254), SEAM)
            S.add(rect(f.a0, 2.858, f.corner - .02, 2.866), SEAM)
        W = list(WINDOWS)
        for a, b in W:
            window(S, a, b, SILL - .035, HEAD + .03, level, r=.09)
            if not far: S.add(rect(-b + .035, BAR - .02, -a - .035, BAR + .02), RUBBER)  # the part above tilts
        drive = (-6.3, -5.55) if s > 0 else (-6.33, -5.4)
        window(S, *drive, SILL - .035, HEAD + .03, level, r=.1)
        D = [(d, .68) for d in DOORS] + ([(SLIM, .32)] if s > 0 else [])
        for d in DOORS: door(S, g, f, s, d, level)
        if s > 0: door(S, g, f, s, SLIM, level, True)
        else:
            S.add(rect(4.8, 1.9, 5.1, 2.76, .015, 1), WINE if far else SEAM)
            if not far:
                n = 12 if near else 6
                for i in range(n):
                    y = 1.925 + i * .82 / n
                    S.add(rect(4.825, y, 5.075, y + .82 / n * .62), "#a01a2c", depth=-.012 if near else 0, wall=SEAM)
        if not far:
            S.add(rect(4.655 if s < 0 else 5.44, 1.98, 4.725 if s < 0 else 5.5, 2.16, .02, 2), "#d9730e", depth=-.02 if near else 0, wall="#7a3c08")
            # the sign over a window
            S.add(rect(-1.64, 2.825, -.56, f.v(3.03), .02, 1), RUBBER, depth=-.012 if near else 0)
            at = f.at(s)
            q = [at(a, f.v(y)) + np.array((s * .016, 0, 0)) for a, y in ((-1.6, 2.845), (-.6, 2.845), (-.6, 3.01), (-1.6, 3.01))]
            uv = [(0, 0), (1, 0), (1, 1), (0, 1)] if s > 0 else [(1, 0), (0, 0), (0, 1), (1, 1)]
            for t in ((0, 1, 2), (0, 2, 3)):
                p, w = [q[i] for i in t], [uv[i] for i in t]
                if np.cross(p[1] - p[0], p[2] - p[0])[0] * s < 0: p, w = p[::-1], w[::-1]
                g.tri("display", p, (np.array((float(s), 0, 0)),) * 3, (1., 1., 1.), w)
        if near:
            # flaps and locks in the skirt and in the white
            for a, b in ((2.1, 2.95), (3.1, 4.4), (-2.35, -.2), (-5.9, -4.2)):
                for e in (a, b): S.add(rect(e - .004, .77, e + .004, 1.2), SEAM)
                S.add(rect(a, .985, b, .992), SEAM)
                for e in (a + .08, b - .08): S.add(disc(e, 1.12, .012, 6), "#2a2d2f")
            for a in (2.25, -.12):
                S.add(rect(a, 1.36, a + .15, 1.62, .015, 2), "#8f8e89"); S.add(rect(a + .008, 1.368, a + .142, 1.612, .012, 2), WHITE)
        for q in OVER.values(): S.add([(max(f.a0, a), max(f.y0, y)) for a, y in q], None, HOLE)
        face(S, g, f, s, level)
        runs = runs_of(s, 2.7 if end == "front" else 8.3)
        for y in (.98, 1.35, 1.55) if near else (1.45,) if not far else (): S.cut((f.a0, y), (f.corner - .05, y))
        if not far:
            for a in np.arange(-6.6, 5.4, .7 if near else 1.6): S.cut((a, .74), (a, 1.84)); S.cut((a, f.v(3.262)), (a, f.v1))
        if near:
            for a, v, l, w, _ in runs:
                for e in (a - w, a, a + w): S.cut((e, f.v(v)), (e, f.v(v - l)))
        start = len(g.bags.get("paint", []))
        S.build(g)
        soiled(g, start, Dirt(s, runs if near else [], 2.7 if end == "front" else 8.3))
        build.board(g, f, s, .8, 2.79, f.v(3.045), level)
        glazed[s], all_doors[s] = W, D
    g.bags.pop(HOLE, None)
    ends(g, f, level, f.back, 1)
    # below the floor: the frame, boxes with the electrics between the bogies
    g.box(-1.12, .8, -6.2, 1.12, f.floor - .02, f.back - .05, "#17181a", skip="t")
    if not far:
        for s in (-1, 1):
            for z0, z1, y, c in ((-.3, .95, .4, "#4a4b48"), (1.05, 2.5, .36, "#6f6a5b"), (4.1, 5.0, .5, "#3c3d3b")):
                g.box(min(s * .55, s * 1.13), y, z0, max(s * .55, s * 1.13), .8, z1, c, bevel=0, skip="t")
                if near:
                    for k in range(3): g.box(s * 1.13 - .008, y + .08, z0 + .1 + k * (z1 - z0) / 3, s * 1.13 + .008, .7, z0 + .1 + (k + .72) * (z1 - z0) / 3, "#35352f")
    start = len(g.bags["paint"])
    bogie(g, -3, level)
    if end == "front": bogie(g, HALF, level)
    # brake dust, thickest beside the wheels
    soiled(g, start, lambda p, c: over(c, RUST, .5 * cloud(p[2] * 2, p[1] * 5) * ease(.3, .9, abs(p[0]))))
    # the coupling, its hoses
    g.box(-.12, .5, -6.95, .12, .7, -5.9, "#3b3e40")
    g.box(-.26, .44, -7.0, .26, .8, -6.78, "#62676a", bevel=0 if far else .03)
    if not far:
        g.box(-.17, .52, -7.03, .17, .72, -6.98, "#2d3032")
        for s in (-1, 1):
            g.tube([(s * .2, .46, -6.98), (s * .2, .46, -6.74)], .05, "#7b8082", 8 if near else 5)
            if near: g.tube([(s * .3, .72, -6.6), (s * .34, .4, -6.75), (s * .24, .3, -6.62), (s * .2, .62, -6.35)], .022, "#17191b", 6)
        g.box(-1.0, .5, -6.35, 1.0, .74, -6.25, "#1d1f20")
        saloon(g, f, level, glazed, all_doors, -5.42, f.back, seats)
        # the driver's place is no lit room: it stays dark in the evening
        cab = Geo(); build.cabin(cab, f, -5.42, 1.86, level, seats, .98, .3)
        g.bags["paint"] += [t for bag in cab.bags.values() for t in bag]
        for s in (-1, 1):
            # a red arm holds the mirror before the driver's window
            g.tube([(s * 1.2, 2.86, -6.52), (s * 1.42, 2.82, -6.5), (s * 1.45, 2.62, -6.46)], .017, "#a01a2c", 6 if near else 4)
            g.box(s * 1.45 - .06, 2.28, -6.52, s * 1.45 + .06, 2.64, -6.43, "#777b7c", bevel=.03 if near else 0)
            if near: g.quad((s * 1.45 - .045, 2.31, -6.428), (s * 1.45 + .045, 2.31, -6.428), (s * 1.45 + .045, 2.59, -6.428), (s * 1.45 - .045, 2.59, -6.428), "#aab4b9", out=(s * 1.45, 2.4, -6.6))
        if near:
            z = -HALF + f.face
            g.tube([(-.86, 1.79, z - .03), (-.8, 1.9, z - .03), (-.74, 2.62, z + .035)], .012, RUBBER, 5)
            g.tube([(.86, 1.79, z - .03), (.74, 1.92, z - .035), (-.02, 2.02, z - .035)], .012, RUBBER, 5)
            for s in (-1, 1): g.drum(s * .86, 1.79, z - .02, .035, .05, RUBBER, RUBBER, 8, "z", faces=(-1,))
    roof(g, end, level)
    return g


def rib(level):
    """One fold of the bellows, as those of the trams, in the outline of this car."""
    g, f = Geo(), Car()
    pts = [(1.16, .8), (1.22, 1.3), (1.22, 2.9)] + ([(1.16, 3.1), (1.0, 3.2), (0, 3.24)] if level != FAR else [(0, 3.22)])
    ring = pts + [(-x, y) for x, y in pts[-2::-1]]
    outer, inner = lin("#3b3f43"), lin("#0d0e10")
    steps = ((-.036, .055, inner), (-.012, 0, outer), (.012, 0, outer), (.036, .055, inner)) if level == NEAR else ((-.036, .05, inner), (0, 0, outer), (.036, .05, inner))
    def shrunk(x, y, d):
        l = math.hypot(x, y - 1.9); return x - x / l * d, y - (y - 1.9) / l * d
    for a, b in zip(ring, ring[1:]):
        for (z0, d0, c0), (z1, d1, c1) in zip(steps, steps[1:]):
            q = [np.array((*shrunk(*a, d0), z0)), np.array((*shrunk(*b, d0), z0)), np.array((*shrunk(*b, d1), z1)), np.array((*shrunk(*a, d1), z1))]
            m = np.cross(q[2] - q[0], q[3] - q[1]); m /= np.linalg.norm(m)
            c = [c0, c0, c1, c1]
            if np.dot(m, sum(q) / 4 - np.array((0, 1.9, 0))) < 0: q, m, c = q[::-1], -m, c[::-1]
            for t in ((0, 1, 2), (0, 2, 3)): g.tri("paint", [q[i] for i in t], (m,) * 3, tuple(c[i] for i in t))
    return g


#: Most triangles of one half, 14 m long, near, middle, far.
BUDGET = (26000, 8000, 2000)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True)
    o = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
    nodes, seats = {}, {}
    for level, name in enumerate(("near", "mid", "far")):
        for end in ("front", "rear"):
            q = []
            g = nodes[f"u_{end}.{name}"] = half(end, level, q)
            if level == NEAR: seats[f"u_{end}"] = q
            n = sum(g.count().values()); print(f"u_{end} {name}: {n}", g.count())
            assert n <= BUDGET[level], n
        nodes[f"u_arms.{name}"], nodes[f"rib_u_f.{name}"] = arms(level), rib(level)
        if level == NEAR:
            nodes["u_wing_a.near"], nodes["u_wing_b.near"], nodes["u_ring.near"] = wing(0), wing(1), ring()
            print("leaf", nodes["u_wing_a.near"].count(), "ring", nodes["u_ring.near"].count())
        print(name, "arms", nodes[f"u_arms.{name}"].count(), "fold", nodes[f"rib_u_f.{name}"].count())
    write_glb(o.out, nodes, {"seats": seats})
    print("written", pathlib.Path(o.out).stat().st_size)
