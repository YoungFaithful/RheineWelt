"""What stands on roofs besides dormers: cooling units, stair heads, domes, chimneys, pipes, dishes, masts, hatches, snow guards.
Goes into the same file as the dormers: dormers.py calls it. Original work: the usual build and sizes of such parts; the dish
was compared with a freely licensed photograph, the units and heads only with far views of roofs.
x along the front, y up, z out of the front, from the middle of the foot; every bound is (share of the size, metres).
"""
import math

from mathutils import noise, Vector

from template import DUST, MOSS, SOOT, Size, Template, tube

DARK, BLACK, WHITEWASH = (0.16, 0.16, 0.165), (0.05, 0.05, 0.055), (0.78, 0.78, 0.74)
LOW, HIGH = (0.55, 0.55, 0.5), 1.0


def Q(x, y, z, ride=4):
    return (x[1], y[1], z[1], x[0], y[0], z[0], ride)


def stained(c, seed):
    k = 0.92 + 0.5 * noise.noise(Vector((seed, 0.7, seed * 0.3)))
    return tuple(min(1.0, v * k) for v in (c if isinstance(c, tuple) else (c,) * 3))


def box(piece, x0, x1, y0, y1, z0, z1, role='metal', faces='flrtb', low=1.0, high=1.0, foot=4, runs=0):
    """`foot` 5: its lower edge follows the roof of the house. `runs`: in so many strips, some darker where rain comes down."""
    a = lambda x, z: Q(x, y0, z, foot)  # noqa: E731
    b = lambda x, z: Q(x, y1, z)  # noqa: E731
    sides = {'f': (x0, z1, x1, z1), 'r': (x1, z1, x1, z0), 'b': (x1, z0, x0, z0), 'l': (x0, z0, x0, z1)}
    for f in faces:
        if f in sides:
            xa, za, xb, zb = sides[f]
            n = max(runs, 1)
            way = lambda p, q, k: (p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k)  # noqa: E731
            for i in range(n):
                (u, v), (g, h) = [(way(xa, xb, k), way(za, zb, k)) for k in (i / n, (i + 1) / n)]
                d0, d1 = [stained(low, k * 1.9 + 'flrb'.index(f) * 3.3) if runs else low for k in (i, i + 1)]
                piece.quad(a(u, v), a(g, h), b(g, h), b(u, v), role, [d0, d1, high, high])
        elif f == 't':
            piece.quad(b(x0, z1), b(x1, z1), b(x1, z0), b(x0, z0), role, high)
        elif f == 'd':
            piece.quad(a(x0, z0), a(x1, z0), a(x1, z1), a(x0, z1), role, low)


def turned(piece, x, z, profile, role='metal', sides=8, dirt=1.0, y=0.0, lean=None):
    """A round thing standing up: (radius, share of the height, metres) from below; the last ring is closed when its radius is 0."""
    rings = []
    for rad, ay, oy in profile:
        rings.append([piece.point(Q((x[0], x[1] + rad * math.cos(t)), (ay, oy), (z[0], z[1] + rad * math.sin(t)), 4), role, dirt if not isinstance(dirt, list) else dirt[len(rings)])
                      for t in (2 * math.pi * k / sides for k in range(sides))])
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            piece.f.append([a[j], a[k], b[k], b[j]])


def disc(piece, x, y, z, rad, role, dirt=1.0, sides=8, up=True):
    pts = [2 * math.pi * k / sides for k in range(sides)]
    at = lambda t: Q((x[0], x[1] + rad * math.cos(t)), y, (z[0], z[1] - rad * math.sin(t))) if up else Q((x[0], x[1] + rad * math.cos(t)), (y[0], y[1] + rad * math.sin(t)), z)  # noqa: E731
    piece.f.append([piece.point(at(t), role, dirt) for t in pts])


def slats(piece, x0, x1, y0, y1, z, n, role='metal', side='f', inset=0.015):
    """A dark field with slanting blades before it."""
    share = lambda k: (y0[0] + (y1[0] - y0[0]) * k, y0[1] + (y1[1] - y0[1]) * k)  # noqa: E731
    s = 1 if side in 'fr' else -1

    def at(u, y, d):
        return Q(u, y, (z[0], z[1] + d * s)) if side in 'fb' else Q((z[0], z[1] + d * s), y, u)
    a, b = (x0, x1) if side in 'fl' else (x1, x0)
    piece.quad(at(a, y0, 0.004), at(b, y0, 0.004), at(b, y1, 0.004), at(a, y1, 0.004), 'own', BLACK)
    for i in range(n):
        lo, hi = share((i + 0.1) / n), share((i + 0.85) / n)
        piece.quad(at(a, lo, 0.03), at(b, lo, 0.03), at(b, hi, inset), at(a, hi, inset), role, [0.95, 0.95, 0.6, 0.6])


def droppings(piece, spots, y, z=0.0):
    """Where birds sit: small white splashes, no two alike."""
    for i, (x, dz, size) in enumerate(spots):
        pts = []
        for k in range(6):
            t = 2 * math.pi * k / 6
            r = size * (0.7 + 0.5 * noise.noise(Vector((i * 3.1, k * 1.3, 0.4))))
            pts.append(piece.point(Q((x, r * math.cos(t)), (y[0], y[1] + 0.006), (dz, z - r * math.sin(t))), 'own', WHITEWASH))
        piece.f.append(pts)


def fan(t, y, rad=0.36):
    b = t['bay.trim']
    turned(b, (0, 0), (0, 0), [(rad + 0.03, *y), (rad + 0.03, y[0], y[1] + 0.13), (rad, y[0], y[1] + 0.13), (rad, y[0], y[1] + 0.03)], 'metal', 10, [0.7, 1.0, 1.0, 0.4])
    disc(b, (0, 0), (y[0], y[1] + 0.03), (0, 0), rad, 'own', BLACK, 10)
    for k in range(4):  # blades
        a, c = math.pi / 2 * k + 0.3, math.pi / 2 * k + 1.1
        b.tri(Q((0, 0), (y[0], y[1] + 0.06), (0, 0)), Q((0, rad * 0.95 * math.cos(a)), (y[0], y[1] + 0.05), (0, -rad * 0.95 * math.sin(a))), Q((0, rad * 0.95 * math.cos(c)), (y[0], y[1] + 0.085), (0, -rad * 0.95 * math.sin(c))), 'own', (0.13, 0.13, 0.135))
    for x0, x1, z0, z1 in ((-rad, rad, -0.012, 0.012), (-0.012, 0.012, -rad, rad)):
        b.quad(*(Q((0, x), (y[0], y[1] + 0.125), (0, z)) for x, z in ((x0, z1), (x1, z1), (x1, z0), (x0, z0))), 'metal', 1.0)


def rails(t, high=0.18):
    s = t['trim']
    for z in ((-0.5, 0.18), (0.5, -0.18)):
        box(s, (-0.5, 0.05), (0.5, -0.05), (0, 0), (0, high), (z[0], z[1] - 0.05), (z[0], z[1] + 0.05), 'own', 'flrb', (0.1, 0.1, 0.1), (0.2, 0.2, 0.2))


def unit_a():
    """Cooler on rails: a fan on top and a coil behind slats for each metre or so."""
    t = Template('unit-a', 'plant', Size('plant', 1.3, 1.3, 0, 0, 1.3))
    s, b = t['trim'], t['bay.trim']
    rails(t)
    y0, y1 = (0, 0.18), (1, -0.13)
    box(s, (-0.5, 0), (0.5, 0), y0, y1, (-0.5, 0), (0.5, 0), 'metal', 'flrbtd', SOOT, DUST, runs=3)
    for side, z in (('f', (0.5, 0)), ('b', (-0.5, 0))):
        slats(b, (-0.5, 0.07), (0.5, -0.07), (0, 0.3), (1, -0.24), z, 6, 'metal', side)
    fan(t, y1)
    for i, z in enumerate((-0.12, 0.02)):
        tube(s, [Q((-0.5, 0.0), (0, 0.42 - i * 0.1), (0, z)), Q((-0.5, -0.1), (0, 0.42 - i * 0.1), (0, z)), Q((-0.5, -0.13), (0, 0.3), (0, z)), Q((-0.5, -0.13), (0, -0.05), (0, z))], 0.028, 'own', 5, (0.12, 0.12, 0.12))
    droppings(s, [(-0.42, 0.4, 0.07), (0.3, -0.42, 0.05), (0.44, 0.2, 0.06)], y1)
    return t


def unit_b():
    """Air handling box in panels, with a hood of slats at one end and a square duct that bends down into the roof at the other."""
    t = Template('unit-b', 'plant', Size('plant', 2.4, 1.3, 0, 0, 1.4))
    s, b = t['trim'], t['bay.trim']
    rails(t)
    l = (-0.5, 0.62)
    y0, y1 = (0, 0.18), (1, 0)
    box(s, l, (0.5, 0), y0, y1, (-0.5, 0), (0.5, 0), 'metal', 'flrbtd', SOOT, DUST, runs=5)
    slats(s, (-0.5, 0.15), (0.5, -0.15), (0, 0.36), (1, -0.15), (0.5, 0), 7, 'metal', 'r')
    # doors of the box: thin joints and handles
    for x in (0.0, 0.25, 0.5):
        box(s, (x, -0.02 if x else 0.35), (x, 0.0 if x else 0.37), (0, 0.2), (1, -0.02), (0.5, 0), (0.5, 0.012), 'metal', 'flr', 0.6, 0.7)
    for x in (0.06, 0.31):
        box(s, (x, 0), (x, 0.03), (0.5, 0), (0.5, 0.14), (0.5, 0), (0.5, 0.05), 'own', 'flrt', DARK, DARK)
    # the duct
    yt, hw = (1, -0.12), 0.27
    box(s, (-0.5, 2 * hw), l, (1, -0.13 - 2 * hw), (1, -0.13), (0, -hw), (0, hw), 'metal', 'ftbd', 0.75, 0.95)
    box(s, (-0.5, 0.0), (-0.5, 0.0 + 2 * hw), (0, -0.05), yt, (0, -hw - 0.001), (0, hw + 0.001), 'metal', 'flrbt', SOOT, 1.0)
    for y in ((0, 0.12), (0.5, 0.0)):
        box(s, (-0.5, -0.03), (-0.5, 2 * hw + 0.03), y, (y[0], y[1] + 0.05), (0, -hw - 0.03), (0, hw + 0.03), 'metal', 'flrbtd', 0.8, 1.0)
    droppings(s, [(0.1, 0.38, 0.08), (0.42, -0.3, 0.06), (-0.12, -0.42, 0.07)], y1)
    return t


def unit_c():
    """A row of small outdoor units, each with its fan to the front, on one frame."""
    t = Template('unit-c', 'plant', Size('plant', 1.1, 0.95, 0, 0, 0.8))
    s, b = t['trim'], t['bay.trim']
    rails(t, 0.22)
    y0, y1, z0, z1 = (0, 0.22), (1, 0), (0, -0.17), (0, 0.17)
    box(b, (0, -0.44), (0, 0.44), y0, y1, z0, z1, 'front', 'flrbtd', DUST, 1.0)
    disc(b, (0, -0.11), (0.58, 0.06), (0, 0.176), 0.27, 'own', BLACK, 10, False)
    for r in (0.11, 0.2):
        for k in range(10):
            a, c = 2 * math.pi * k / 10, 2 * math.pi * (k + 1) / 10
            b.quad(*(Q((0, -0.11 + q * math.cos(v)), (0.58, 0.06 + q * math.sin(v)), (0, 0.185)) for q, v in ((r, a), (r + 0.012, a), (r + 0.012, c), (r, c))), 'front', 0.8)
    box(b, (0, 0.24), (0, 0.4), (0.58, -0.2), (0.58, 0.05), z1, (0, 0.183), 'front', 'flrt', 0.8, 0.8)
    tube(s, [Q((-0.5, 0.1), (0, 0.1), (0, -0.26)), Q((0, 0), (0, 0.09), (0, -0.27)), Q((0.5, -0.1), (0, 0.1), (0, -0.26)), Q((0.5, 0.02), (0, -0.05), (0, -0.26))], 0.045, 'own', 5, (0.07, 0.07, 0.07))
    return t


def lid(t, over=0.1, thick=0.16, role='edge'):
    s, x0, x1, z0, z1 = t['trim'], (-0.5, -over), (0.5, over), (-0.5, -over), (0.5, over)
    box(s, x0, x1, (1, -thick), (1, 0), z0, z1, role, 'flrbd', 0.8, DUST)
    r = 0.09
    a = [(x0, z1), (x1, z1), (x1, z0), (x0, z0)]
    i = [((-0.5, r - over), (0.5, over - r)), ((0.5, over - r), (0.5, over - r)), ((0.5, over - r), (-0.5, r - over)), ((-0.5, r - over), (-0.5, r - over))]
    for k in range(4):
        j = (k + 1) % 4
        s.quad(Q(a[k][0], (1, 0), a[k][1]), Q(a[j][0], (1, 0), a[j][1]), Q(i[j][0], (1, 0.0), i[j][1]), Q(i[k][0], (1, 0.0), i[k][1]), 'metal', 1.0)
    t['top'].quad(*(Q(p[0], (1, -0.03), p[1]) for p in i), 'roof', [1.0, 0.85, MOSS, 0.9])


def door(t, x=0.0):
    s, z = t['trim'], (0.5, 0)
    box(s, (x, -0.52), (x, 0.52), (0, 0.12), (1, -0.46), z, (0.5, 0.03), 'edge', 'flrt', SOOT, 0.9)
    box(s, (x, -0.45), (x, 0.45), (0, 0.16), (1, -0.52), (0.5, 0.03), (0.5, 0.036), 'metal', 'f', (0.6, 0.58, 0.55), 0.95)
    box(s, (x, 0.32), (x, 0.36), (0, 1.1), (0, 1.24), (0.5, 0.036), (0.5, 0.09), 'own', 'flrtd', DARK, DARK)
    box(s, (x, -0.6), (x, 0.6), (0, 0), (0, 0.12), (0.5, 0), (0.5, 0.45), 'own', 'flrt', (0.22, 0.23, 0.19), (0.36, 0.36, 0.33))
    box(s, (x, -0.1), (x, 0.1), (1, -0.38), (1, -0.27), z, (0.5, 0.1), 'own', 'flrtd', (0.6, 0.6, 0.55), (0.2, 0.2, 0.2))


def head_a():
    """Stair head: rendered walls with a dirty foot, door with a step and a lamp, a grille, a flat lid and its downpipe."""
    t = Template('head-a', 'plant', Size('plant', 4, 2.7, 0, 0, 3))
    w = t['trim']  # smooth: the trowel marks of the houses' render look like plywood on a box this small
    for lo, hi, a, b in (((0, -0.2), (0, 0.35), SOOT, DUST), ((0, 0.35), (1, -0.5), DUST, 1.0), ((1, -0.5), (1, -0.16), 1.0, 0.85)):
        box(w, (-0.5, 0), (0.5, 0), lo, hi, (-0.5, 0), (0.5, 0), 'front', 'flrb', a, b, runs=6)
    door(t, 0.15)
    lid(t)
    slats(t['trim'], (-0.28, 0), (0.28, 0), (1, -1.1), (1, -0.45), (0.5, 0), 6, 'metal', 'r')
    tube(t['trim'], [Q((-0.5, 0.15), (1, -0.16), (0.5, 0.06)), Q((-0.5, 0.15), (0, 0.1), (0.5, 0.06)), Q((-0.5, 0.15), (0, 0.02), (0.5, 0.2))], 0.04, 'metal', 6, 0.9)
    return t


def head_b():
    """Lift head clad in sheet metal: ribs, a band of slats all round under the lid, a ladder."""
    t = Template('head-b', 'plant', Size('plant', 1.0, 2.7, 0, 0, 3))
    s, b = t['trim'], t['bay.trim']
    box(s, (-0.5, 0), (0.5, 0), (0, -0.2), (0, 0.3), (-0.5, 0), (0.5, 0), 'edge', 'flrb', SOOT, 0.8)
    box(s, (-0.5, 0), (0.5, 0), (0, 0.3), (1, -0.1), (-0.5, 0), (0.5, 0), 'side', 'flrb', DUST, 1.0, runs=6)
    for z, side in (((0.5, 0), 'f'), ((-0.5, 0), 'b')):
        slats(b, (-0.5, 0.06), (0.5, -0.06), (1, -0.85), (1, -0.2), z, 5, 'side', side)
        out = 0.03 if side == 'f' else -0.03
        for x in (-0.5, -0.25, 0.0, 0.25):
            q = [(x, 0.0), (x, 0.05)]
            lo, hi = (0, 0.32), (1, -0.9)
            zz = [z, (z[0], z[1] + out)]
            c = [Q(q[0], lo, zz[1]), Q(q[1], lo, zz[1]), Q(q[1], hi, zz[1]), Q(q[0], hi, zz[1])]
            b.quad(*(c if side == 'f' else c[::-1]), 'side', [0.8, 0.8, 1.0, 1.0])
            for i, d in ((0, 1), (1, -1)):
                c = [Q(q[i], lo, zz[0]), Q(q[i], lo, zz[1]), Q(q[i], hi, zz[1]), Q(q[i], hi, zz[0])]
                b.quad(*(c if (d > 0) == (side == 'f') else c[::-1]), 'side', 0.75)
    for x, side in (((0.5, 0), 'r'), ((-0.5, 0), 'l')):
        slats(s, (-0.42, 0), (0.42, 0), (1, -0.85), (1, -0.2), x, 5, 'side', side)
    lid(t, 0.08, 0.12, 'side')
    for z in (-0.2, 0.2):  # the ladder on its right side
        box(s, (0.5, 0.14), (0.5, 0.18), (0, 0), (1, 0.7), (0, z - 0.02), (0, z + 0.02), 'metal', 'flrbt', 0.8, 1.0)
    for i in range(8):
        y = (i + 0.5) / 8
        box(s, (0.5, 0.15), (0.5, 0.17), (y, 0), (y, 0.03), (0, -0.2), (0, 0.2), 'metal', 'rlt', 0.8, 0.9)
    return t


def dome_a():
    """A row of light domes on a kerb with a collar of felt."""
    t = Template('dome-a', 'plant', Size('plant', 1.2, 0.5, 0, 0, 1.2))
    b = t['bay.trim']
    box(b, (-0.5, 0.0), (0.5, 0.0), (0, 0), (0, 0.02), (-0.5, -0.08), (0.5, 0.08), 'roof', 'flrbt', 0.7, 0.8)
    box(b, (-0.5, 0.08), (0.5, -0.08), (0, 0), (0.45, 0), (-0.5, 0.08), (0.5, -0.08), 'metal', 'flrb', SOOT, 1.0)
    steps = [((0.45, 0), 0.05), ((0.55, 0), 0.05), ((0.82, 0), 0.16), ((1, 0), 0.36)]
    glass = [(0.42, 0.45, 0.46), (0.5, 0.54, 0.55), (0.56, 0.6, 0.6), (0.6, 0.64, 0.63)]
    for (ya, a), (yb, c), ga, gb in zip(steps, steps[1:], glass, glass[1:]):
        ra, rb = [[((-0.5, i), (0.5, -i)), ((0.5, -i), (0.5, -i)), ((0.5, -i), (-0.5, i)), ((-0.5, i), (-0.5, i))] for i in (a, c)]
        for k in range(4):
            j = (k + 1) % 4
            b.quad(Q(ra[k][0], ya, ra[k][1]), Q(ra[j][0], ya, ra[j][1]), Q(rb[j][0], yb, rb[j][1]), Q(rb[k][0], yb, rb[k][1]), 'own', [ga, ga, gb, gb])
    b.quad(*(Q(p[0], (1, 0), p[1]) for p in rb), 'own', glass[-1])
    return t


def apron(t, over=0.1):
    """Lead round the foot on a sloping roof."""
    s = t['trim']
    x0, x1, z0, z1 = (-0.5, -over), (0.5, over), (-0.5, -over), (0.5, over + 0.06)
    a = [(x0, z1), (x1, z1), (x1, z0), (x0, z0)]
    i = [((-0.5, 0), (0.5, 0)), ((0.5, 0), (0.5, 0)), ((0.5, 0), (-0.5, 0)), ((-0.5, 0), (-0.5, 0))]
    for k in range(4):
        j = (k + 1) % 4
        s.quad(Q(a[k][0], (0, 0.03), a[k][1], 5), Q(a[j][0], (0, 0.03), a[j][1], 5), Q(i[j][0], (0, 0.09), i[j][1], 5), Q(i[k][0], (0, 0.09), i[k][1], 5), 'metal', [MOSS, 0.75, 0.9, 0.9])


def shaft(t, surface, role, top, foot=-0.35):
    p = t[surface]
    box(p, (-0.5, 0), (0.5, 0), (0, foot), (0.55, 0), (-0.5, 0), (0.5, 0), role, 'flrb', 0.95, 1.0, 5)
    box(p, (-0.5, 0), (0.5, 0), (0.55, 0), top, (-0.5, 0), (0.5, 0), role, 'flrb', 1.0, SOOT)


SOOTY = (0.35, 0.33, 0.31)


def chimney_a():
    """Brick with two courses that step out, a slab and a clay pot for each flue."""
    t = Template('chimney-a', 'plant', Size('plant', 0.6, 1.5, 0.9, 0, 0.6))
    shaft(t, 'brick', 'wall', (1, -0.34))
    box(t['brick'], (-0.5, -0.045), (0.5, 0.045), (1, -0.34), (1, -0.2), (-0.5, -0.045), (0.5, 0.045), 'wall', 'flrbd', SOOTY, SOOT)
    box(t['trim'], (-0.5, -0.09), (0.5, 0.09), (1, -0.2), (1, -0.12), (-0.5, -0.09), (0.5, 0.09), 'own', 'flrbtd', (0.2, 0.2, 0.17), (0.3, 0.31, 0.26))
    turned(t['bay.trim'], (0, 0), (0, 0), [(0.12, 1, -0.12), (0.1, 1, 0.12), (0.125, 1, 0.13), (0.125, 1, 0.17), (0.085, 1, 0.17), (0.08, 1, 0.05)], 'own', 8, [(0.28, 0.13, 0.08), (0.26, 0.12, 0.08), (0.2, 0.1, 0.07), (0.12, 0.08, 0.06), (0.06, 0.05, 0.05), (0.02, 0.02, 0.02)])
    apron(t)
    return t


def chimney_b():
    """Clad in slate, with a sheet metal hood on four legs."""
    t = Template('chimney-b', 'plant', Size('plant', 0.7, 1.6, 0.9, 0, 0.6))
    shaft(t, 'clad', 'side', (1, -0.3))
    s = t['trim']
    box(s, (-0.5, -0.04), (0.5, 0.04), (1, -0.3), (1, -0.24), (-0.5, -0.04), (0.5, 0.04), 'metal', 'flrbtd', 0.6, 0.7)
    for x in ((-0.5, 0.02), (0.5, -0.05)):
        for z in ((-0.5, 0.02), (0.5, -0.05)):
            box(s, x, (x[0], x[1] + 0.03), (1, -0.24), (1, -0.02), z, (z[0], z[1] + 0.03), 'metal', 'flrb', 0.7, 0.7)
    c = [((-0.5, -0.12), (0.5, 0.12)), ((0.5, 0.12), (0.5, 0.12)), ((0.5, 0.12), (-0.5, -0.12)), ((-0.5, -0.12), (-0.5, -0.12))]
    for k in range(4):
        a, b = c[k], c[(k + 1) % 4]
        s.tri(Q(a[0], (1, -0.03), a[1]), Q(b[0], (1, -0.03), b[1]), Q((0, 0), (1, 0.1), (0, 0)), 'metal', DUST)
    s.quad(*(Q(p[0], (1, -0.035), p[1]) for p in c[::-1]), 'metal', SOOTY)
    apron(t)
    return t


def chimney_c():
    """Rendered and stained, with a steel flue put in later."""
    t = Template('chimney-c', 'plant', Size('plant', 0.55, 1.5, 0.9, 0, 0.55))
    shaft(t, 'trim', 'front', (1, -0.45))
    s = t['trim']
    box(s, (-0.5, -0.06), (0.5, 0.06), (1, -0.45), (1, -0.38), (-0.5, -0.06), (0.5, 0.06), 'own', 'flrbtd', (0.2, 0.2, 0.18), (0.3, 0.31, 0.27))
    turned(s, (0, 0), (0, 0), [(0.1, 1, -0.38), (0.1, 1, 0.12), (0.075, 1, 0.12), (0.07, 1, 0.0)], 'own', 10, [(0.42, 0.42, 0.42), (0.5, 0.5, 0.5), (0.3, 0.3, 0.3), BLACK])
    turned(s, (0, 0), (0, 0), [(0.0, 1, 0.17), (0.17, 1, 0.17), (0.17, 1, 0.19), (0.0, 1, 0.25)], 'own', 10, [(0.15, 0.15, 0.15), (0.2, 0.2, 0.2), (0.5, 0.5, 0.5), (0.55, 0.55, 0.55)])
    apron(t)
    return t


def pipe_a():
    """Three vent pipes of kitchens and baths, no two of one height."""
    t = Template('pipe-a', 'plant', Size('plant', 0.6, 0.5, 0.0, 0, 0.3))
    s = t['trim']
    for x, r, top, c in ((-0.35, 0.055, 1.0, 0.24), (0.05, 0.07, 0.8, 0.16), (0.4, 0.045, 0.65, 0.3)):
        turned(s, (x, 0), (0, 0.02 * x), [(r + 0.06, 0, -0.1), (r + 0.05, 0, 0.05), (r, 0, 0.1), (r, top, -0.05), (r + 0.03, top, -0.05), (r + 0.03, top, 0.0), (0.0, top, 0.035)], 'own', 6, [(c * k,) * 3 for k in (0.4, 0.6, 0.7, 1, 0.7, 1, 1.1)])
    return t


def dish_a():
    """A satellite dish on a bent tube, looking south and up."""
    t = Template('dish-a', 'plant', Size('plant', 0.85, 1.1, 0.9, 0, 0.5))
    s = t['trim']
    tilt, centre = math.radians(28), 0.72
    tube(s, [Q((0, 0), (0, -0.25), (0, -0.12)), Q((0, 0), (centre, 0.1), (0, -0.09))], 0.026, 'metal', 6, 0.9)
    c, sn = math.cos(tilt), math.sin(tilt)

    def at(r, a, d):
        x, y, z = r * math.cos(a), r * 1.08 * math.sin(a), d
        return Q((x, 0), (centre, y * c + z * sn), (0, 0.02 + z * c - y * sn))
    rings = [(0.5, 0.10), (0.33, 0.035), (0.0, 0.0)]
    for front in (True, False):
        rows = [[s.point(at(r, 2 * math.pi * k / 12, d - (0 if front else 0.012)), 'frame', (0.95 if front else 0.55) * (1 - 0.12 * i)) for k in range(12)] for i, (r, d) in enumerate(rings)]
        for a, b in zip(rows, rows[1:]):
            for k in range(12):
                j = (k + 1) % 12
                f = [a[k], a[j], b[j], b[k]]
                s.f.append(f if front else f[::-1])
    tube(s, [Q((0, 0), (centre, -0.42), (0, 0.24)), Q((0, 0), (centre, -0.24), (0, 0.5))], 0.014, 'metal', 5, 0.9)
    box(s, (0, -0.04), (0, 0.04), (centre, -0.27), (centre, -0.18), (0, 0.44), (0, 0.56), 'own', 'flrbtd', (0.4, 0.4, 0.38), (0.5, 0.5, 0.48))
    return t


def mast_a():
    """An old aerial mast: two rakes for television, one small one for radio."""
    t = Template('mast-a', 'plant', Size('plant', 0.3, 3.0, 0.0, 0, 0.3))
    s = t['trim']
    tube(s, [Q((0, 0), (0, -0.4), (0, 0)), Q((0, 0), (1, 0), (0, 0))], 0.025, 'metal', 6, 0.9)
    turned(s, (0, 0), (0, 0), [(0.1, 0, -0.1), (0.09, 0, 0.06), (0.03, 0, 0.14)], 'metal', 8, 0.6)
    for y, long, n, span, turn in ((0.95, 1.3, 9, 0.3, 0.3), (0.78, 0.9, 6, 0.36, -0.7), (0.62, 0.0, 1, 1.4, 0.3)):
        c, sn = math.cos(turn), math.sin(turn)
        place = lambda u, v, d=0.0: Q((0, u * c - v * sn), (y, d), (0, u * sn + v * c))  # noqa: E731, B023
        bar = lambda p, q, w: [s.quad(*f, 'metal', 0.85) for f in (  # noqa: E731
            (place(p[0], p[1], -w), place(q[0], q[1], -w), place(q[0], q[1], w), place(p[0], p[1], w)), (place(q[0], q[1], -w), place(p[0], p[1], -w), place(p[0], p[1], w), place(q[0], q[1], w)),
            (place(p[0] - w, p[1] - w), place(p[0] + w, p[1] + w), place(q[0] + w, q[1] + w), place(q[0] - w, q[1] - w)))]
        if long:
            bar((-long * 0.35, 0), (long * 0.65, 0), 0.009)
        for i in range(n):
            u = -long * 0.33 + long * 0.96 * i / max(n - 1, 1)
            k = span * (1 - 0.35 * i / max(n - 1, 1))
            bar((u, -k / 2), (u, k / 2), 0.006)
    return t


def hatch_a():
    """The sweep's way out: a small pane in a sheet metal frame that lies on the slope."""
    t = Template('hatch-a', 'plant', Size('plant', 0.6, 0.12, 0.9, 0, 0.55))
    s = t['trim']
    R = lambda x, o, z: Q(x, (0, o), z, 5)  # noqa: E731
    ring = lambda i, o: [R((-0.5, i), o, (0.5, -i)), R((0.5, -i), o, (0.5, -i)), R((0.5, -i), o, (-0.5, i)), R((-0.5, i), o, (-0.5, i))]  # noqa: E731
    rows = [(ring(-0.14, 0.03), 'metal', 0.7), (ring(0.0, 0.05), 'metal', 0.8), (ring(0.0, 0.16), 'metal', 1.0), (ring(0.05, 0.17), 'metal', 1.0)]
    for (a, role, da), (b, _, db) in zip(rows, rows[1:]):
        for k in range(4):
            j = (k + 1) % 4
            s.quad(a[k], a[j], b[j], b[k], role, [da, da, db, db])
    s.quad(*ring(0.05, 0.165), 'own', [(0.05, 0.06, 0.07), (0.05, 0.06, 0.07), (0.12, 0.14, 0.16), (0.12, 0.14, 0.16)])
    return t


def snow_a():
    """Snow guard: a grating on brackets, one length for each metre."""
    t = Template('snow-a', 'plant', Size('plant', 1.0, 0.2, 0.9, 0, 0.1))
    b = t['bay.trim']
    for y in (0.07, 0.14, 0.21):
        ring = [(y - 0.012, 0.012), (y + 0.012, 0.012), (y, -0.012)]
        for (ya, za), (yb, zb) in zip(ring, ring[1:] + ring[:1]):
            b.quad(Q((-0.5, 0), (0, ya), (0, za), 5), Q((0.5, 0), (0, ya), (0, za), 5), Q((0.5, 0), (0, yb), (0, zb), 5), Q((-0.5, 0), (0, yb), (0, zb), 5), 'metal', 0.9)
    for x in (-0.25, 0.25):
        for s in (1, -1):
            c = [Q((x, 0.012 * s), (0, 0.02), (0, 0.02), 5), Q((x, 0.012 * s), (0, 0.02), (0, -0.2), 5), Q((x, 0.012 * s), (0, 0.23), (0, 0.0), 5)]
            b.tri(*(c if s > 0 else c[::-1]), 'metal', 0.8)
    return t


ALL = [unit_a, unit_b, unit_c, head_a, head_b, dome_a, chimney_a, chimney_b, chimney_c, pipe_a, dish_a, mast_a, hatch_a, snow_a]
