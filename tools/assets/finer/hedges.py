"""Clipped hedges, each near, middle and far: a flat top, sides that lean in a little towards it, closed ends.
  blender -b --python tools/assets/finer/hedges.py      -> public/models/finer/hedges.glb
No pictures of its own (see plants.py): the closed picture of leaves and the leafy sprays of public/vegetation lie on it.
A piece is 2 m long and 1.5 m high. The low ones are drawn knee-high and stretched to 1.5 m here: the game shrinks a piece
in height and depth but not in length, so their leaves come out even again."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

clear()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/models/finer/hedges.glb')
PARTS = []
TOP, FOOT, EDGE = 1.45, 0.50, 0.06      # height; half depth at the foot; rounding of the upper edge. The body goes on into the ground: on a slope no gap opens
LEAN = 0.09                              # so much narrower at the top, for light down to the foot
LOW = 3.0                                # a low piece is this much smaller in truth


def half(y):
    return FOOT - LEAN * min(1, max(0, y / TOP))


def light(q, n=None):
    return 0.74 + 0.26 * min(1, max(0, q[1]) / 1.1)


def body(name, seed, low, nx, bump):
    p = Part(name)
    k = LOW if low else 1
    top = half(TOP)
    side = [(-0.50, FOOT + 0.02), (0.35, half(0.35)), (0.80, half(0.80)), (1.15, half(1.15)), (TOP - EDGE, half(TOP - EDGE)), (TOP - 0.3 * EDGE, top - 0.3 * EDGE), (TOP, top - EDGE)]
    if nx < 4:
        side = [side[0], side[4], side[6]]
    ring = [(y, z) for y, z in side] + ([(TOP, 0.0)] if nx >= 4 else []) + [(y, -z) for y, z in reversed(side)]
    n = len(ring)
    pts, faces = [], []
    for i in range(nx + 1):
        x = -1 + 2 * i / nx
        for y, z in ring:
            # the cut is even, the leaves are not: a few centimetres, nothing at the joints
            q = bump * rough((x * 2.4, y * 2.4, z * 2.4), 1.3, seed) if 0 < i < nx and 0.1 < y < TOP - EDGE else 0
            pts.append((x, y, z + math.copysign(q, z) if z else 0))
    faces += [(i * n + a, i * n + a + 1, (i + 1) * n + a + 1, (i + 1) * n + a) for i in range(nx) for a in range(n - 1)]
    m = bpy.data.meshes.new('body')
    m.from_pydata([B(q) for q in pts], [], faces)
    m.update()
    if sum(f.normal.z * f.area for f in m.polygons) < 0:
        m.flip_normals()

    def uv(q, nn):
        # one picture on 2 m; on a low piece as large as the leaves of box
        s = 0.5 * (1.6 if low else 1)
        y, z = q[1] / k, q[2] / k
        return (q[0] * s + 0.5 + seed * 0.37, 1 - (z * s if nn[1] > 0.75 else y * s))
    p.put(m, lambda q, nn: (light(q),) * 3, angle=180, part=None, uvs=uv)
    for e in (-1, 1):                    # the two ends
        c = bpy.data.meshes.new('end')
        c.from_pydata([B((e, y, z)) for y, z in ring], [], [tuple(range(n))])
        c.update()
        if c.polygons[0].normal.x * e < 0:
            c.flip_normals()
        s = 0.5 * (1.6 if low else 1)
        p.put(c, lambda q, nn: (light(q),) * 3, angle=180, part=None, uvs=lambda q, nn: (q[2] / k * s + 0.5, 1 - q[1] / k * s))
    PARTS.append(p)


def sprays(name, seed, low, count, size):
    """Leafy twigs that lie on the cut faces and lift off them a little; none stands up like a shoot."""
    p, r = Part(name), rng(seed)
    k = LOW if low else 1
    area = {'side': 2 * 2 * TOP / k, 'top': 2 * 2 * half(TOP) / k, 'end': 2 * 2 * FOOT / k * TOP / k}
    whole = sum(area.values())
    for _ in range(count):
        pick, x = r.random() * whole, r.uniform(-1, 1)
        if pick < area['side']:
            s, y = r.choice((-1, 1)), TOP * (0.03 + 0.95 * r.random())
            at, out = Vector((x, y, s * half(y))), Vector((0, 0.06, s))
        elif pick < area['side'] + area['top']:
            at, out = Vector((x, TOP, r.uniform(-1, 1) * half(TOP))), Vector((0, 1, 0))
        else:
            s, y = r.choice((-1, 1)), TOP * (0.03 + 0.95 * r.random())
            at, out = Vector((s, y, r.uniform(-1, 1) * half(y))), Vector((s, 0.06, 0))
        out.normalize()
        turn = Vector((r.uniform(-1, 1), r.uniform(-0.4, 1), r.uniform(-1, 1)))
        along = turn - out * turn.dot(out)
        if along.length < 0.05:
            continue
        along.normalize()
        grow = (along + out * r.uniform(0.12, 0.42)).normalized()
        wide = grow.cross(out).normalized()
        long = size * r.uniform(0.75, 1.15)
        real = lambda v: Vector((v.x, v.y * k, v.z * k))
        foot = at - out * 0.03 - real(grow) * long * 0.45
        a, b, w = foot, foot + real(grow) * long, real(wide) * long / 2
        col, row = r.randrange(2), r.randrange(2)
        u0, u1, v0, v1 = col / 2 + 0.004, col / 2 + 0.496, row / 2 + 0.496, row / 2 + 0.004
        nn = [tuple((out + 0.25 * q).normalized()) for q in (-wide, wide, wide + along, along - wide)]
        g, ph, sway = light(at) * r.uniform(0.92, 1), r.random(), 0.02 * at.y
        p.raw([tuple(a - w), tuple(a + w), tuple(b + w), tuple(b - w)], nn, (g, g, g), [(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
              [(sway, 0.05, ph), (sway, 0.05, ph), (sway, 0.35, ph), (sway, 0.35, ph)])
    PARTS.append(p)


for n, low in enumerate((False, False, True, True)):
    name = f'clipped_{n}'
    size = 0.085 if low else 0.20
    body(f'{name}.0.face', n, low, 8, 0.020)
    sprays(f'{name}.0.leaf', 10 + n, low, 380, size)
    body(f'{name}.1.face', n, low, 4, 0.015)
    sprays(f'{name}.1.leaf', 20 + n, low, 90, size * 1.5)
    body(f'{name}.2.face', n, low, 2, 0)
export_small(OUT, PARTS)
