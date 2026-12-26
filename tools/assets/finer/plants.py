"""Hedge pieces with an uneven top and thin places, three shrubs and two small street trees, each near, middle and far.
  blender -b --python tools/assets/finer/plants.py      -> public/models/finer/plants.glb
No pictures of its own: the uv fit the leaf pictures of public/vegetation (two by two sprays, whole boughs in the lower
half of the uv, loose twigs above), whose materials the game puts on. Colour = how much light gets there, _WIND as in
tools/assets/vegetation-viewer: sway of the limb, flutter of the leaf, phase."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

clear()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/models/finer/plants.glb')
PARTS = []
V = Vector


def unit(v):
    v = V(v)
    return v / (v.length or 1)


def spray(part, r, at, grow, size, normal, light, sway, near=False):
    """One card with leaves: its foot at `at`, growing along `grow`, turned about it by chance."""
    grow = unit(grow)
    side = unit(grow.cross(V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1)))))
    a, b = V(at), V(at) + grow * size
    w = side * size / 2
    col, row = r.randrange(2), 0 if not near else r.randrange(2)
    u0, u1, v0, v1 = col / 2 + 0.004, col / 2 + 0.496, row / 2 + 0.496, row / 2 + 0.004
    n = [tuple(unit(V(normal) + 0.35 * q)) for q in (-side, side, side + grow, grow - side)]
    c = (light * 0.97, light, light * 0.82)
    ph = r.random()
    part.raw([tuple(a - w), tuple(a + w), tuple(b + w), tuple(b - w)], n, c, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
             [(sway, 0.15, ph), (sway, 0.15, ph), (min(1, sway + 0.08), 0.8, ph), (min(1, sway + 0.08), 0.8, ph)])


# ---------------------------------------------------------------- hedges, 2 m long, clipped at 1.5 m
def outline(kind, x):
    """Height of the clipped top and half the depth of the leafy body at x (-1 … 1); alike at both ends, so that pieces join."""
    pin = 1 - abs(x) ** 6
    high = 1.40 + pin * (0.055 * math.sin(3.1 * x + kind) + 0.05 * rough((x * 2.3, kind * 7, 0), 1.0))
    half = 0.38 + pin * 0.05 * rough((x * 2.1, 3, kind * 5), 1.0)
    if kind == 1:
        high -= 0.20 * math.exp(-((x + 0.25) / 0.30) ** 2)      # somebody leaned on it
    if kind == 2:
        dip = math.exp(-((x - 0.1) / 0.38) ** 2)               # a thin place, one sees into it
        high -= 0.17 * dip
        half -= 0.12 * dip
    return high, half


def body(name, kind, nx, around, bump):
    p = Part(name)
    grid = []
    for i in range(nx + 1):
        x = -1 + 2 * i / nx
        high, half = outline(kind, x)
        ring = []
        for k in range(around + 1):
            a = -1.15 + 2.30 * k / around                       # from the foot over the top to the other foot
            s = max(-1, min(1, a * 1.55))
            y = high * min(1, max(0, (1.15 - abs(a)) / 0.55))
            z = half * s * (0.86 + 0.14 * min(1, y / 0.5))
            q = 1 + (bump * rough((x * 3, y * 3, z * 3), 1.6, kind) if 0 < i < nx else 0)
            ring.append((x, y * (q if y > 0.3 else 1) if y > 0 else -0.10, z * q))
        grid.append(ring)
    m = bpy.data.meshes.new('body')
    n = around + 1
    m.from_pydata([B(q) for ring in grid for q in ring], [], [(i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k) for i in range(nx) for k in range(around)])
    # which way round: the top must look up
    m.update()
    if sum(f.normal.z * f.area for f in m.polygons) < 0:
        m.flip_normals()

    def light(q, nn):
        g = 0.42 + 0.58 * min(1, max(0, q[1]) / 1.25) ** 1.2
        g *= 1 - 0.18 * max(0, rough(q, 4.5, kind + 3))
        return (g, g, g)
    p.put(m, light, angle=180, part=None, uvs=lambda q, nn: (q[0] / 2 + 0.5, 1 - (0.1 + (q[2] + 0.5) / 2 if nn[1] > 0.75 else q[1] / 2)))
    PARTS.append(p)


def leaves(name, kind, count, size, seed):
    p, r = Part(name), rng(seed)
    for _ in range(count):
        x = r.uniform(-1.02, 1.02)
        high, half = outline(kind, max(-1, min(1, x)))
        thin = math.exp(-((x - 0.15) / 0.24) ** 2) if kind == 2 else 0
        if r.random() < 0.45 * thin:
            continue
        if r.random() < 0.30:                                    # on top: shoots that stand up unevenly
            at, n = (x, high - 0.10, r.uniform(-half, half)), (r.uniform(-.4, .4), 1, r.uniform(-.4, .4))
            long = size * r.uniform(0.75, 1.25)
        else:
            s, y = r.choice((-1, 1)), high * r.random() ** 0.85
            at, n = (x, y, s * (half - 0.09)), (r.uniform(-.7, .7), r.uniform(-.15, .8), s)
            long = size * r.uniform(0.7, 1.1)
        spray(p, r, at, n, long, n, 0.50 + 0.5 * min(1, at[1] / 1.2) * r.uniform(0.85, 1), 0.03 * at[1], near=True)
    PARTS.append(p)


for kind in range(3):
    body(f'hedge_{kind}.0.face', kind, 14, 8, 0.10)
    leaves(f'hedge_{kind}.0.leaf', kind, 430, 0.26, 10 + kind)
    body(f'hedge_{kind}.1.face', kind, 8, 6, 0.10)
    leaves(f'hedge_{kind}.1.leaf', kind, 120, 0.42, 20 + kind)
    body(f'hedge_{kind}.2.face', kind, 5, 6, 0.09)


# ---------------------------------------------------------------- shrubs and small trees
def limb(part, r, a, b, r0, r1, sides, bend, sway=(0, 0.1)):
    """A bough from a to b, thinner towards its end, bent a little."""
    a, b = V(a), V(b)
    off = V((r.uniform(-1, 1), r.uniform(0, 0.6), r.uniform(-1, 1))) * bend * (b - a).length
    pts = [a.lerp(b, t) + off * math.sin(math.pi * t) for t in (0, 0.33, 0.67, 1)]
    before = len(part.v)
    part.put(tube([tuple(q) for q in pts], [r0 + (r1 - r0) * t for t in (0, 0.33, 0.67, 1)], sides), (0.68, 0.68, 0.68), angle=180, part=None,
             uvs=lambda q, n: (2 * math.atan2(q[2] - a.z, q[0] - a.x) / math.tau, q[1] * 1.6))
    for i in range(before, len(part.v)):
        t = min(1, max(0, (V(G(part.v[i])) - a).length / ((b - a).length or 1)))
        part.wind[i] = (sway[0] + (sway[1] - sway[0]) * t, 0, 0)
    return pts


def plant(name, seed, level, shape):
    """`shape`: stems, crown (centre height, half width, half height), density per level, foot of the crown …"""
    r = rng(seed)
    wood, leaf = Part(f'{name}.{level}.bark'), Part(f'{name}.{level}.leaf')
    cy, rx, ry = shape['crown']
    tips = []
    trunk = shape.get('trunk')
    lots = shape['limbs']
    if trunk:
        top = (r.uniform(-.05, .05), trunk[0], r.uniform(-.05, .05))
        limb(wood, r, (0, -0.12, 0), top, trunk[1], trunk[1] * 0.72, (10, 6, 5)[level], 0.012, (0, 0.03))
    for i in range(lots):
        a = math.tau * (i * 0.618) + r.uniform(-.3, .3)
        up = (i + 0.5) / lots
        foot = (0.08 * math.cos(a), -0.05, 0.08 * math.sin(a)) if not trunk else (top[0] * 0.98, trunk[0] - 0.02 - 0.5 * (1 - up) * trunk[1], top[2])
        pitch = math.asin(max(-0.35, min(1, -0.15 + 1.15 * up))) if trunk else math.asin(0.25 + 0.75 * up)
        k = shape.get('reach', 0.82) * r.uniform(0.88, 1.05)
        tip = (rx * k * math.cos(pitch) * math.cos(a), max(0.12, cy + ry * k * math.sin(pitch)), rx * k * math.cos(pitch) * math.sin(a))
        thick = (trunk[1] * 0.42 if trunk else shape['stem']) * r.uniform(0.8, 1.1)
        pts = None
        rand = r.getstate()
        if level < 2 or i % 2 == 0:
            pts = limb(wood, r, foot, tip, thick, thick * 0.35, (6, 4, 4)[level], shape['bend'], (0.03, 0.35))
        r.setstate(rand)
        base = V(foot).lerp(V(tip), 0.55)
        for j in range(shape['twigs']):
            q = V((r.gauss(0, 1), r.gauss(0.25, 0.8), r.gauss(0, 1)))
            q = unit(q)
            end = V(tip) * 0.55 + V((0, cy * 0.45, 0)) + V((q.x * rx * 0.42, q.y * ry * 0.42, q.z * rx * 0.42))
            end.y = max(0.12, end.y)
            if level == 0:
                limb(wood, r, tuple(pts[2] if j % 2 else pts[1]), tuple(end), thick * 0.38, thick * 0.12, 4, 0.10, (0.15, 0.5))
            tips.append(end)
        tips.append(V(tip))
    count, size = shape['cards'][level], shape['size'][level]
    lump = seed * 1.7
    for i in range(count):
        q = unit((r.gauss(0, 1), r.gauss(0.12, 1), r.gauss(0, 1)))
        deep = r.random() ** 0.45
        swell = 1 + 0.20 * rough(tuple(q * 1.7), 1.0, lump)
        rad = (0.42 + 0.58 * deep) * swell
        at = V((q.x * rx * rad, cy + q.y * ry * rad, q.z * rx * rad))
        if at.y < shape['foot']:
            at.y = shape['foot'] + r.random() * 0.25 * ry
        out = V((q.x, q.y * 0.8 + shape.get('lift', 0.35), q.z))
        long = size * r.uniform(0.75, 1.15)
        light = (0.42 + 0.58 * deep) * (0.80 + 0.20 * min(1, max(0, 0.5 + 0.5 * q.y)))
        spray(leaf, r, tuple(at - unit(out) * long * 0.55), tuple(out + 0.5 * V((r.uniform(-1, 1), r.uniform(-.6, .6), r.uniform(-1, 1)))), long, tuple(q + V((0, 0.25, 0))), light, 0.15 + 0.3 * deep, near=level == 0 and i % 3 == 0)
    PARTS.extend([wood, leaf])


SHAPES = {
    # a dense round evergreen, as clipped once a year
    'laurel_round': dict(crown=(0.82, 0.95, 0.80), limbs=9, twigs=2, stem=0.022, bend=0.10, cards=(620, 190, 46), size=(0.42, 0.72, 1.35), foot=0.08),
    # low and wide, for verges and the feet of walls
    'laurel_low': dict(crown=(0.36, 1.25, 0.42), limbs=11, twigs=1, stem=0.016, bend=0.14, cards=(520, 160, 40), size=(0.38, 0.62, 1.10), foot=0.05, lift=0.6),
    # many arching rods from one foot; bare in winter
    'rods': dict(crown=(1.15, 1.05, 1.05), limbs=16, twigs=3, stem=0.016, bend=0.16, reach=0.95, cards=(420, 130, 40), size=(0.55, 0.85, 1.45), foot=0.25, lift=0.7),
    # two small street trees of 6 m: a globe and an egg, clear of walkers' heads
    'tree_globe': dict(crown=(4.25, 1.75, 1.70), trunk=(2.65, 0.085), limbs=12, twigs=4, bend=0.10, cards=(1150, 420, 120), size=(0.80, 1.25, 2.1), foot=2.55),
    'tree_egg': dict(crown=(4.05, 1.40, 1.95), trunk=(2.35, 0.080), limbs=13, twigs=4, bend=0.08, cards=(1100, 400, 115), size=(0.78, 1.2, 2.0), foot=2.2, lift=0.6),
}
for k, (name, shape) in enumerate(SHAPES.items()):
    for level in range(3):
        plant(name, 41 + k * 13, level, shape)
export(OUT, PARTS, wind=True)
