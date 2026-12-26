"""Household wheelie bins, litter bins, letter boxes and traffic lights for the street, and the bin, letter box, bell plate and
plant tub at house doors.
  blender -b --python tools/assets/finer/bins.py      -> public/models/finer/bins.glb
Street models follow tools/assets/street: foot = origin, front = -z, uv in the cells of kit_color.jpg (neutral grain only),
colour, dirt and wear in the vertex colours. Names `<model>.<near|far>.opaque`; a letter at the end of a model is another look of it.
`house.*` go into the kit of the houses (tools/bake/facade_kit.py): wall at z = 0, front = +z, and the fourth colour channel
times four is the kind of surface there (0 own colour, 2 tinted by the house)."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from mathutils import Matrix

clear()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/models/finer/bins.glb')
PARTS = []


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(q / 12.92 if q <= 0.04045 else ((q + 0.055) / 1.055) ** 2.4 for q in c)


GREY, LIDGREY, BLUE, YELLOW, BROWN = lin('#3a3e41'), lin('#43484b'), lin('#1f4f94'), lin('#d9ae12'), lin('#5b4030')
BLACK, RUBBER, ZINC, MUD, PALE = lin('#101112'), lin('#232425'), lin('#a9adae'), lin('#77695a'), lin('#dedfda')
GREEN, POST = lin('#1f5f44'), lin('#efb70c')


def worn(base, much=1.0, seed=0, foot=0.45, top=2.0):
    """Paint or plastic with splashed mud at the foot, runs from the rim and bleached patches."""
    def at(p, n):
        k = 1 + 0.10 * rough(p, 7, seed) + 0.07 * rough(p, 23, seed + 3)
        k *= 1 + 0.10 * max(0, n[1])                                                   # the sun bleaches what looks up
        mud = max(0, 1 - p[1] / foot) ** 1.6 * (0.30 + 0.35 * rough(p, 9, seed + 5))
        run = max(0, rough((p[0] * 22, p[1] * 1.6, p[2] * 22), 1.0, seed + 8)) * max(0, 1 - (top - p[1]) / 0.55) * 0.55 if p[1] < top else 0
        m = min(0.75, max(0, mud * much + run * much * 0.6))
        return tuple(b * k * (1 - m) + d * m for b, d in zip(base, MUD))
    return at


def ring(hx, zf, zb, r, y, n=3, bow=0.0):
    """A rounded rectangle at height y from -hx to hx and from zf (front) to zb; `bow` lets the front swell."""
    out = []
    for cx, cz, a0 in ((hx - r, zb - r, 0), (-hx + r, zb - r, 90), (-hx + r, zf + r, 180), (hx - r, zf + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            x, z = cx + r * math.cos(a), cz + r * math.sin(a)
            out.append((x, y, z - (bow * (1 - (x / hx) ** 2) if z < (zf + zb) / 2 else 0)))
    return out


def loft(rings, low=True, high=True):
    """Skin over rings of equal length, closed at the ends."""
    m, b = bpy.data.meshes.new('loft'), bmesh.new()
    rows = [[b.verts.new(B(p)) for p in q] for q in rings]
    n = len(rows[0])
    for s, t in zip(rows, rows[1:]):
        for i in range(n):
            b.faces.new((s[i], s[(i + 1) % n], t[(i + 1) % n], t[i]))
    if low:
        b.faces.new(rows[0])
    if high:
        b.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(m)
    b.free()
    return m


def turned(mesh, angle, y, z):
    """Turned about a line across the bin at (y, z): plus lifts the front."""
    at = B((0, y, z))
    mesh.transform(Matrix.Translation(at) @ Matrix.Rotation(math.radians(angle), 4, 'X') @ Matrix.Translation(-at))
    return mesh


def bar(a, b, wide, deep, out):
    """A flat strip from a to b, `wide` across, standing `deep` off the wall whose outward direction is `out`."""
    a, b, o = Vector(a), Vector(b), Vector(out).normalized()
    s = (b - a).cross(o).normalized() * wide / 2
    lift = o * deep
    return loft([[tuple(q) for q in (e - s, e - s * 0.6 + lift, e + s * 0.6 + lift, e + s)] for e in (a, b)])


def wheel(x, y, z, r, sides):
    m = lathe([(0, -0.022), (r * 0.50, -0.022), (r * 0.56, -0.010), (r * 0.78, -0.010), (r * 0.82, -0.024), (r * 0.97, -0.022), (r, -0.010), (r, 0.010), (r * 0.97, 0.022), (0, 0.022)] if sides > 8
              else [(0, -0.022), (r, -0.022), (r, 0.022), (0, 0.022)], sides)
    m.transform(Matrix.Translation(B((x, y, z))) @ Matrix.Rotation(math.radians(90 if x < 0 else -90), 4, 'Y'))
    return m


def scratches(part, r, body, place, count):
    """Thin bright or dark strokes a hair above the front. `place(u, t)` = a point of it."""
    for _ in range(count):
        u, t = r.uniform(-0.75, 0.75), r.uniform(0.25, 0.9)
        long, slope = r.uniform(0.02, 0.10), r.uniform(-0.7, 0.7)
        a, b = Vector(place(u, t)), Vector(place(max(-.9, min(.9, u + long * 4 * math.cos(slope))), t + long * math.sin(slope)))
        n, w = Vector((0, 0.08, -1)).normalized(), Vector((0, r.uniform(0.0008, 0.0018), 0))
        k = 1.45 if r.random() < 0.7 else 0.55
        base = len(part.v)
        x, y, cw, ch = CELLS['flat']
        for q in (a - w, b - w * 0.3, b + w * 0.3, a + w):
            part.v.append(B(tuple(q + n * 0.002)))
            part.nor.append(B(tuple(n)))
            part.col.append((*[min(1, c * k + (0.03 if k > 1 else 0)) for c in body], 0))
            part.uv.append(((x + cw / 2) / ATLAS, 1 - (y + ch / 2) / ATLAS))
            part.wind.append((0, 0, 0))
        face = Vector.cross(part.v[base + 1] - part.v[base], part.v[base + 2] - part.v[base])
        order = (0, 1, 2, 3) if face.dot(part.nor[base]) > 0 else (3, 2, 1, 0)
        part.f.append(tuple(base + i for i in order))


def wheelie(part, size, body, lid, level, lift=0.0, dirt=1.0, seed=1, full=False, cells=True, house=False):
    """Two-wheeled bin after the common 120 l and 240 l shapes. level 0 near, 1 house, 2 far."""
    hw, front, back, h = (0.240, -0.275, 0.235, 0.93) if size == 120 else (0.288, -0.365, 0.300, 1.00)
    r = rng(seed)
    cell = (lambda c: c) if cells else (lambda c: None)
    own, tint = (0, 2) if house else (0, 0)
    n = (4, 2, 1)[level]
    low = 0.055
    at = lambda t: (hw * (0.80 + 0.20 * t), front * (0.80 + 0.20 * t), back * (0.66 + 0.34 * t))
    paint = worn(body, dirt, seed, top=h)
    # the tub: narrower below, a step above the wheels, a folded rim
    steps = {0: (0, 0.06, 0.2, 0.4, 0.6, 0.8, 0.965), 1: (0, 0.35, 0.965), 2: (0, 0.965)}[level]
    rows = []
    for t in steps:
        a, f, b = at(t)
        rows.append(ring(a * (0.93 if t == 0 else 1), f * (0.93 if t == 0 else 1), b, 0.055, low + (h - low) * t, n, 0.008))
    part.put(loft(rows, high=False), paint, cell('plastic'), own)
    a, f, b = at(1)
    e = 0.020
    if level < 2:
        rim = [ring(a + 0.002, f - 0.002, b + 0.002, 0.055, h - 0.055, n, 0.008), ring(a + e, f - e, b + e, 0.06, h - 0.048, n, 0.008), ring(a + e, f - e, b + e, 0.06, h, n, 0.008)]
        if level == 0:
            rim += [ring(a - 0.012, f + 0.012, b - 0.012, 0.05, h, n, 0.008), ring(a - 0.03, f + 0.03, b - 0.03, 0.05, h - 0.10, n, 0.008)]
        part.put(loft(rim, low=False), paint, cell('plastic'), own)
    else:
        part.put(loft([ring(a + e, f - e, b + e, 0.05, h - 0.05, n), ring(a + e, f - e, b + e, 0.05, h, n)]), (lambda p, q: BLACK if q[1] > 0.7 else paint(p, q)) if lift > 90 else paint, cell('plastic'), own)
    if level == 0:
        # ribs: three on the front, three on each side
        for u in (-0.55, 0, 0.55):
            (a0, f0, _), (a1, f1, _) = at(0.10), at(0.80)
            bow = 0.008 * (1 - u * u)
            part.put(bar((u * a0, low + (h - low) * 0.10, f0 - bow + 0.001), (u * a1, low + (h - low) * 0.80, f1 - bow + 0.001), 0.030, 0.009, (0, 0.05, -1)), paint, cell('plastic'), own)
        for s in (-1, 1):
            for v in (0.2, 0.5, 0.8):
                (a0, f0, b0), (a1, f1, b1) = at(0.14), at(0.88)
                part.put(bar((s * (a0 - 0.001), low + (h - low) * 0.14, f0 + (b0 - f0) * v), (s * (a1 - 0.001), low + (h - low) * 0.88, f1 + (b1 - f1) * v), 0.034, 0.009, (s, 0, 0)), paint, cell('plastic'), own)
        a0, f0, b0 = at(0.9)
        part.put(box((0.13, 0.055, 0.008), (0, h - 0.125, f0 - 0.010), 0.002, 1), tuple(c * 0.8 for c in body), cell('flat'), own)    # raised field, left blank
        scratches(part, r, body, lambda u, t: (u * at(t)[0], low + (h - low) * t, at(t)[1] - 0.008 * (1 - u * u) - 0.001), int(2 + 4 * dirt))
    # wheels on an axle, in the notch at the back
    wz, wx, wr = back * 0.66 + 0.055, hw * 0.93, 0.100
    if level < 2:
        part.put(tube([(-wx, wr, wz), (wx, wr, wz)], 0.011, 6), ZINC, cell('galv'), own)
        part.put(box((hw * 1.3, 0.06, 0.09), (0, wr + 0.01, wz - 0.045)), paint, cell('plastic'), own)
    for x in (-wx, wx):
        part.put(wheel(x, wr, wz, wr, (18, 8, 6)[level]), worn(RUBBER, 1.3, seed, 0.25), cell('rubber'), own)
    # handle: a bar between two cheeks behind the rim; the lid hangs on it
    hz, hy = back + 0.068, h - 0.012
    part.put(tube([(-hw * 0.86, hy, hz), (hw * 0.86, hy, hz)], 0.0145, (8, 4, 4)[level], level == 0), paint, cell('plastic'), own)
    if level < 2:
        for x in (-hw * 0.80, -hw * 0.28, hw * 0.28, hw * 0.80) if level == 0 else (-hw * 0.8, hw * 0.8):
            part.put(box((0.026, 0.050, 0.075), (x, hy - 0.006, hz - 0.032), 0.006 if level == 0 else 0, 1), paint, cell('plastic'), own)
    # lid: a lip that falls over the rim, a shallow vault with a raised field, a grip in front, two knuckles
    o = 0.030
    top = worn(lid, dirt * 0.8, seed + 2, foot=0.01, top=0)
    lo, hi = h + 0.004, h + 0.060
    f, b = front - o, back + o
    aa = a + o - 0.002
    pieces = [(loft([ring(aa, f, b, 0.065, lo - 0.022, n, 0.010), ring(aa, f, b, 0.065, lo + 0.014, n, 0.010), ring(aa - 0.02, f + 0.02, b - 0.015, 0.06, lo + 0.034, n, 0.010),
                     ring(aa - 0.075, f + 0.085, b - 0.05, 0.05, hi - 0.010, n), ring(aa - 0.10, f + 0.115, b - 0.075, 0.045, hi, n)]) if level == 0 else
               loft([ring(aa, f, b, 0.06, lo - 0.022, n), ring(aa, f, b, 0.06, lo + 0.018, n), ring(aa - 0.09, f + 0.10, b - 0.06, 0.05, hi, n)]), top, 'plastic')]
    if level < 2:
        pieces.append((box((hw * 1.05, 0.020, 0.034), (0, lo - 0.004, f - 0.018), 0.007 if level == 0 else 0, 1), top, 'plastic'))
    if level == 0:
        pieces += [(bar((x, hi - 0.012, f + 0.10), (x, hi - 0.006, b - 0.07), 0.024, 0.008, (0, 1, 0)), top, 'plastic') for x in (-hw * 0.42, hw * 0.42)]
        pieces += [(tube([(x - 0.035, hy + 0.002, hz), (x + 0.035, hy + 0.002, hz)], 0.024, 8, True), top, 'plastic') for x in (-hw * 0.54, hw * 0.54)]
        pieces += [(box((0.05, 0.022, 0.06), (x, h + 0.010, hz - 0.03), 0.004, 1), top, 'plastic') for x in (-hw * 0.54, hw * 0.54)]
    for m, c, k in pieces:
        part.put(turned(m, lift, hy, hz) if lift else m, c, cell(k), tint)
    if full:
        # a sack that looks out: the lid rests on it
        m, b_ = bpy.data.meshes.new('sack'), bmesh.new()
        bmesh.ops.create_icosphere(b_, subdivisions=2 if level == 0 else 1, radius=1)
        for v in b_.verts:
            q = v.co.copy()
            k = 1 + 0.16 * noise.noise(q * 2.4 + Vector((seed, 0, 0)))
            v.co = B((0, h - 0.01, -0.04)) + Vector((q.x * hw * 0.80 * k, q.y * 0.19 * k, q.z * 0.105 * k))
        b_.to_mesh(m)
        b_.free()
        part.put(m, worn(full, 0.3, seed, 0.01, 0), cell('plastic'), own, angle=20 if level == 0 else 60)


def pair(name):
    out = Part(f'{name}.near.opaque'), Part(f'{name}.far.opaque')
    PARTS.extend(out)
    return out


SACK = {'rest': lin('#1b1c1f'), 'yellow': lin('#e2d27c'), 'paper': lin('#a58560')}
for i, (kind, body, lid) in enumerate((('rest', GREY, LIDGREY), ('paper', GREY, BLUE), ('bio', BROWN, tuple(c * 0.9 for c in BROWN)), ('yellow', GREY, YELLOW))):
    looks = (('', dict(size=120, dirt=0.6)), ('-b', dict(size=120, dirt=1.7, lift=1.2)), ('-c', dict(size=240, dirt=0.9)),
             ('-d', dict(size=120, dirt=1.0, lift=262) if kind == 'bio' else dict(size=240 if kind == 'paper' else 120, dirt=1.0, lift=15, full=SACK[kind])))
    for k, (letter, look) in enumerate(looks):
        near, far = pair(f'wheelie-{kind}{letter}')
        shade = 1 + 0.10 * math.sin(i * 5 + k * 2)
        look = dict(look, body=tuple(c * shade for c in body), lid=tuple(c * shade for c in lid), seed=3 + i * 7 + k)
        wheelie(near, level=0, **look)
        wheelie(far, level=2, **look)


# ---------------------------------------------------------------- litter bins
def half(part, near, base, dirt, seed, back):
    """The 50 l bin on a post: flat back, round belly, hood with a slot; its front looks along -z."""
    paint = worn(base, dirt, seed, foot=0.75, top=0.98)
    n = 14 if near else 6

    def d(r, y):
        return [(r * math.cos(a), y, -0.045 - r * 0.96 * math.sin(a)) for a in [math.pi * k / n for k in range(n + 1)]]

    def put(m, c, cell):
        if back:
            m.transform(Matrix.Rotation(math.pi, 4, 'Z'))
        part.put(m, c, cell)
    if near:
        put(loft([d(0.130, 0.520), d(0.170, 0.535), d(0.184, 0.575), d(0.187, 0.640), d(0.194, 0.646), d(0.194, 0.660), d(0.188, 0.666), d(0.191, 0.780), d(0.198, 0.786), d(0.198, 0.800), d(0.192, 0.806), d(0.194, 0.862)]), paint, 'plastic')
        put(loft([d(0.160, 0.862), d(0.160, 0.945)], False, False), BLACK, 'flat')                       # dark behind the slot
        for u in (-1, 1):
            put(box((0.055, 0.10, 0.10), (u * 0.166, 0.905, -0.095), 0.012, 1), paint, 'plastic')          # cheeks of the slot
        put(loft([d(0.198, 0.860), d(0.203, 0.866), d(0.203, 0.880), d(0.196, 0.884)]), paint, 'plastic')
        put(loft([d(0.203, 0.935), d(0.209, 0.945), d(0.209, 0.975), d(0.196, 1.005), d(0.150, 1.030), d(0.060, 1.042)]), paint, 'plastic')
        put(box((0.120, 0.016, 0.050), (0, 0.888, -0.245), 0.004, 1), lin('#8c9091'), 'steel')               # plate to stub a cigarette
        put(tube([(0, 0.72, -0.045 - 0.180), (0, 0.72, -0.045 - 0.196)], 0.012, 8, True), ZINC, 'galv')   # lock
        for y in (0.62, 0.90):
            put(box((0.110, 0.030, 0.020), (0, y, -0.036), 0.003, 1), ZINC, 'galv')                       # clamps
    else:
        put(loft([d(0.150, 0.520), d(0.186, 0.58), d(0.194, 0.862)]), paint, 'plastic')
        put(loft([d(0.160, 0.862), d(0.160, 0.945)], False, False), BLACK, 'flat')
        put(loft([d(0.208, 0.940), d(0.205, 0.985), d(0.08, 1.040)]), paint, 'plastic')


def post(part, near, r=0.030, top=1.10):
    part.put(lathe([(r, -0.03), (r, top * 0.5), (r, top), (r * 0.7, top + 0.008), (0, top + 0.010)] if near else [(r, -0.03), (r, top)], 10 if near else 5), worn(ZINC, 0.8, 4), 'galv')
    if near:
        part.put(lathe([(r + 0.022, -0.01), (r + 0.022, 0.006), (r, 0.016)], 10), worn(ZINC, 1.4, 4, 0.1), 'galv')


for letter, dirt, seed in (('', 0.5, 5), ('-b', 1.6, 11)):
    base = tuple(c * (1 if not letter else 1.18) for c in GREEN)
    for name, sides in (('bin-green-single', (0,)), ('bin-green-pole', (0, 1))):
        for p, near in zip(pair(name + letter), (True, False)):
            post(p, near)
            for s in sides:
                half(p, near, base, dirt, seed + s, s)


def city(part, near, dirt, seed):
    """The standing bin of squares and shopping streets: ribbed drum, steel ring, sunk mouth."""
    paint = worn(lin('#7b7e80'), dirt, seed, foot=0.4, top=0.80)
    n = 26 if near else 10
    drum = []
    for y, r in ((0.045, 0.222), (0.075, 0.232), (0.40, 0.250), (0.74, 0.266), (0.760, 0.258)):
        if near:
            drum.append([((r - 0.010 * (k % 4 in (0, 3))) * math.cos(a), y, (r - 0.010 * (k % 4 in (0, 3))) * math.sin(a)) for k, a in enumerate([math.tau * (j // 4 + (0.0, 0.10, 0.62, 0.72)[j % 4]) / n for j in range(4 * n)])])
        elif y in (0.045, 0.74):
            drum.append([(r * math.cos(math.tau * k / n), y, r * math.sin(math.tau * k / n)) for k in range(n)])
    part.put(loft(drum), paint, 'paint', angle=25 if near else 60)
    s = 26 if near else 10
    part.put(lathe([(0.205, 0), (0.205, 0.05)], s), BLACK, 'flat')
    part.put(lathe([(0.262, 0.745), (0.283, 0.758), (0.288, 0.775), (0.288, 0.850), (0.280, 0.868), (0.262, 0.878), (0.165, 0.884), (0.152, 0.876), (0.146, 0.850), (0.140, 0.70)] if near
                   else [(0.262, 0.745), (0.288, 0.77), (0.285, 0.860), (0.155, 0.884), (0.145, 0.80)], s), worn(lin('#b9bcb9'), dirt * 0.6, seed + 2, 0.01, 0.80), 'steel', angle=50)
    part.put(lathe([(0, 0.71), (0.142, 0.71)] if near else [(0, 0.80), (0.147, 0.80)], s), BLACK, 'flat')
    if near:
        part.put(box((0.085, 0.120, 0.012), (0, 0.60, -0.262), 0.003, 1), tuple(c * 0.75 for c in lin('#7b7e80')), 'flat')    # door plate, blank
        part.put(tube([(0.028, 0.60, -0.262), (0.028, 0.60, -0.274)], 0.009, 8, True), ZINC, 'galv')
        part.put(box((0.085, 0.014, 0.060), (0.215, 0.884, 0.0), 0.004, 1), lin('#3b3d3e'), 'steel')                       # stub plate on the ring


for letter, dirt, seed in (('', 0.5, 21), ('-b', 1.5, 27)):
    for p, near in zip(pair('bin-city' + letter), (True, False)):
        city(p, near, dirt, seed)


# ---------------------------------------------------------------- the yellow letter box on its post
def letterbox(part, near, dirt, seed):
    yellow = worn(POST, dirt, seed, foot=0.55, top=1.36)
    dark = tuple(c * 0.60 for c in POST)
    n = 4 if near else 1
    if near:
        part.put(box((0.090, 0.72, 0.090), (0, 0.35, 0.03), 0.010, 2), worn(ZINC, 1.2, seed), 'galv')
        part.put(box((0.230, 0.012, 0.230), (0, 0.004, 0.03), 0.003, 1), worn(ZINC, 1.5, seed, 0.1), 'galv')
        for x, z in ((-.09, -.06), (.09, -.06), (-.09, .12), (.09, .12)):
            part.put(lathe([(0.011, 0.009), (0.011, 0.022), (0, 0.024)], 6, (x, 0, z)), ZINC, 'galv')
    else:
        part.put(box((0.090, 0.74, 0.090), (0, 0.35, 0.03)), ZINC, 'galv')

    def q(e, y, tilt=0.0):
        return [(x, y + tilt * z, z) for x, _, z in ring(0.205 + e, -0.150 - e, 0.150 + e, 0.030, y, n)]
    # body with round edges, lid that falls to the front
    part.put(loft([q(-0.012, 0.690), q(0, 0.702), q(0, 0.95), q(0, 1.20), q(0, 1.365)] if near else [q(0, 0.69), q(0, 1.365)], high=False), yellow, 'paint')
    part.put(loft([q(0.010, 1.352, 0.05), q(0.022, 1.360, 0.05), q(0.022, 1.392, 0.05), q(0.008, 1.410, 0.05), q(-0.05, 1.424, 0.05)] if near else [q(0.02, 1.355, 0.05), q(0.02, 1.395, 0.05), q(-0.03, 1.42, 0.05)]), yellow, 'paint')
    f = -0.150
    if near:
        # hooded slot with its flap
        part.put(box((0.330, 0.056, 0.008), (0, 1.255, f - 0.002), 0.002, 1), BLACK, 'flat')
        part.put(loft([[(-0.180, 1.285, f + 0.004), (0.180, 1.285, f + 0.004), (0.180, 1.302, f + 0.004), (-0.180, 1.302, f + 0.004)],
                       [(-0.176, 1.262, f - 0.042), (0.176, 1.262, f - 0.042), (0.176, 1.274, f - 0.044), (-0.176, 1.274, f - 0.044)]]), yellow, 'paint')
        for x in (-0.178, 0.178):
            part.put(box((0.008, 0.052, 0.034), (x, 1.262, f - 0.014), 0.002, 1), yellow, 'paint')
        part.put(turned(box((0.318, 0.044, 0.005), (0, 1.246, f - 0.012), 0.002, 1), -12, 1.268, f - 0.012), dark, 'paint')
        # door: a joint all round, hinges, lock
        for x0, y0, x1, y1 in ((-.175, .735, .175, .735), (-.175, 1.215, .175, 1.215), (-.175, .735, -.175, 1.215), (.175, .735, .175, 1.215)):
            part.put(box((max(0.004, x1 - x0), max(0.004, y1 - y0), 0.003), ((x0 + x1) / 2, (y0 + y1) / 2, f - 0.0006)), tuple(c * 0.25 for c in POST), 'flat')
        for y in (0.80, 1.15):
            part.put(tube([(-0.184, y - 0.03, f - 0.004), (-0.184, y + 0.03, f - 0.004)], 0.007, 6, True), dark, 'paint')
        part.put(tube([(0.150, 0.98, f), (0.150, 0.98, f - 0.008)], 0.014, 10, True), ZINC, 'steel')
        # plate with the hours: a frame, a pale field, grey bars instead of words
        part.put(box((0.200, 0.250, 0.010), (-0.010, 1.035, f - 0.004), 0.004, 1), lin('#4a4c4d'), 'steel')
        part.put(box((0.180, 0.230, 0.004), (-0.010, 1.035, f - 0.0095)), worn(PALE, 0.3, seed, 0.01, 0), 'flat')
        for k in range(6):
            w = (0.13, 0.15, 0.15, 0.11, 0.15, 0.08)[k]
            part.put(box((w, 0.010 if k else 0.020, 0.003), (-0.010 - (0.15 - w) / 2, 1.120 - k * 0.033, f - 0.0120)), lin('#6b6f72') if k else lin('#2c2f31'), 'flat')
        scratches(part, rng(seed), POST, lambda u, t: (u * 0.19, 0.70 + 0.06 * t, f - 0.001), int(5 * dirt))
    else:
        part.put(box((0.330, 0.050, 0.030), (0, 1.262, f - 0.008)), BLACK, 'flat')
        part.put(box((0.190, 0.240, 0.010), (-0.010, 1.035, f - 0.002)), PALE, 'flat')


for letter, dirt, seed in (('', 0.4, 31), ('-b', 1.4, 37)):
    for p, near in zip(pair('post-box' + letter), (True, False)):
        letterbox(p, near, dirt, seed)


# ---------------------------------------------------------------- at the houses
bin_ = Part('house.bin')
wheelie(bin_, 120, GREY, (1, 1, 1), 1, dirt=0.8, seed=51, cells=False, house=True)
for i, (v, n) in enumerate(zip(bin_.v, bin_.nor)):                   # the house looks along +z, its wall is at z = 0
    bin_.v[i], bin_.nor[i] = Vector((-v.x, -v.y - 0.42, v.z)), Vector((-n.x, -n.y, n.z))
PARTS.append(bin_)

mail = Part('house.mailbox')                                          # 0.36 x 0.34 x 0.11 m, painted by the house
PAINT, INK = (1, 1, 1), lin('#17181a')
mail.put(loft([[(-.18, 0, 0), (.18, 0, 0), (.18, 0, .100), (-.18, 0, .100)], [(-.18, .285, 0), (.18, .285, 0), (.18, .285, .108), (-.18, .285, .108)]]), lambda p, n: (0.90 + 0.10 * min(1, p[1] / 0.2),) * 3, None, 2)
mail.put(loft([[(-.188, .283, 0), (.188, .283, 0), (.188, .275, .124), (-.188, .275, .124)], [(-.188, .345, 0), (.188, .345, 0), (.188, .292, .124), (-.188, .292, .124)]]), PAINT, None, 2)     # roof that throws the rain off
mail.put(box((0.30, 0.026, 0.004), (0, 0.252, 0.107)), INK, None, 0)
mail.put(turned(box((0.31, 0.034, 0.005), (0, 0.252, 0.114)), 10, 0.27, 0.11), (0.86, 0.86, 0.86), None, 2)
mail.put(box((0.115, 0.034, 0.006), (0, 0.185, 0.106)), lin('#d9d8d0'), None, 0)
mail.put(tube([(0, 0.10, 0.100), (0, 0.10, 0.111)], 0.011, 6, True), ZINC, None, 0)
for x in (-0.13, 0.13):
    mail.put(box((0.014, 0.10, 0.012), (x, -0.045, 0.012)), INK, None, 0)
mail.put(tube([(-0.165, -0.060, 0.058), (0.165, -0.060, 0.058)], 0.047, 8), (0.80, 0.80, 0.80), None, 2)                       # roll for the newspaper
mail.put(tube([(-0.150, -0.060, 0.058), (0.150, -0.060, 0.058)], 0.036, 6, True), INK, None, 0)
PARTS.append(mail)

bell = Part('house.doorplate')                                        # 0.10 x 0.22 m, number plate and lamp above it
bell.put(box((0.105, 0.225, 0.016), (0, 0.11, 0.008), 0.005, 1), lin('#b4b7b7'), None, 0)
for k in range(4):
    bell.put(box((0.060, 0.004, 0.003), (0, 0.185 - 0.011 * k, 0.0165)), INK, None, 0)                                    # where the voice comes out
for y in (0.105, 0.060):
    bell.put(box((0.050, 0.022, 0.004), (-0.016, y, 0.0165)), lin('#e6e4d8'), None, 0)                                     # name, left blank
    bell.put(tube([(0.034, y, 0.015), (0.034, y, 0.024)], 0.010, 8, True), lin('#e9e9e4'), None, 0)
bell.put(box((0.225, 0.190, 0.012), (0, 0.365, 0.008), 0.004, 1), lin('#d9d9d4'), None, 0)
bell.put(box((0.205, 0.170, 0.004), (0, 0.365, 0.015)), (0.030, 0.055, 0.180), None, 0)
bell.put(box((0.090, 0.150, 0.022), (0, 0.67, 0.011), 0.004, 1), lin('#3a3d3f'), None, 0)
bell.put(lathe([(0.030, 0.585), (0.056, 0.600), (0.060, 0.640), (0.056, 0.700), (0.030, 0.722)], 10, (0, 0, 0.080)), lin('#efeadb'), None, 0, angle=60)
bell.put(lathe([(0, 0.722), (0.068, 0.722), (0.050, 0.745), (0, 0.750)], 10, (0, 0, 0.075)), lin('#3a3d3f'), None, 0)
PARTS.append(bell)

tub = Part('house.planter')                                            # 0.52 x 0.96 x 0.52 m: a tub with a clipped box ball
r = rng(77)
tub.put(loft([ring(a, -a, a, .03, y, 2) for a, y in ((.165, 0), (.17, .012), (.205, .30), (.215, .305), (.215, .345), (.190, .345), (.186, .310))], high=False), worn(lin('#8d8a83'), 0.7, 3, 0.25, 0.34))
tub.put(loft([ring(.187, -.187, .187, .03, .318, 2)] * 1 + [ring(.02, -.02, .02, .005, .335, 2)], low=False), (.045, .030, .020))
tub.put(tube([(0, .32, 0), (.008, .48, .004)], .013, 6), (.10, .075, .05))
ball = bpy.data.meshes.new('ball')
b = bmesh.new()
bmesh.ops.create_icosphere(b, subdivisions=2, radius=1)
for v in b.verts:
    q = G(v.co)
    k = .220 * (1 + .07 * rough(q, 2.6, 5))
    v.co = B((q[0] * k, .675 + q[1] * k * 1.05, q[2] * k))
b.to_mesh(ball)
b.free()
tub.put(ball, lambda p, n: tuple(c * (.55 + .5 * max(0, n[1])) for c in (.018, .036, .008)), angle=180)
for i in range(620):                                                     # its leaves, each a small folded-out diamond
    y = 1 - 2 * (i + .5) / 620
    a, w = i * 2.39996 + r.uniform(-.2, .2), math.sqrt(1 - y * y)
    n = Vector((math.cos(a) * w, y, math.sin(a) * w))
    c = Vector((0, .675, 0)) + Vector((n.x, n.y * 1.05, n.z)) * (.236 * (1 + .05 * rough(tuple(n), 2.6, 5)) + r.uniform(-.012, .012))
    lean = (n + Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))) * .55).normalized()
    u = (lean.cross(Vector((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1))))).normalized() * r.uniform(.022, .034)
    v = lean.cross(u) * .62
    k = r.uniform(.60, 1.35) * (.62 + .38 * (y * .5 + .5))
    base = len(tub.v)
    for q in (c - u, c + v, c + u, c - v):
        tub.v.append(B(tuple(q)))
        tub.nor.append(B(tuple(n)))
        tub.col.append((.075 * k, .140 * k, .030 * k, 0))
        tub.uv.append((0, 0))
        tub.wind.append((0, 0, 0))
    flip = (tub.v[base + 1] - tub.v[base]).cross(tub.v[base + 2] - tub.v[base]).dot(tub.nor[base]) < 0
    tub.f.append(tuple(base + q for q in ((3, 2, 1, 0) if flip else (0, 1, 2, 3))))
for i, v in enumerate(tub.v):                                            # it stands a hand's breadth before the wall
    tub.v[i] = v + B((0, 0, .25))
PARTS.append(tub)

# ---------------------------------------------------------------- traffic lights
# The lenses keep the places of tools/assets/street/edges_signs.py: src/signals/lenses.ts lays the light on them.
HOUSING, INSIDE, SIGNAL = lin('#2c3533'), lin('#0f1211'), {'red': ((1, .022, .010), lin('#3a0f0c')), 'amber': ((1, .434, 0), lin('#3a2a08')), 'green': ((.014, 1, .323), lin('#0a3022'))}
LENS = -0.2436
# people on the walking lights: standing with the feet together, and striding out
STAND = [(-.016, .044), (.016, .044), (.025, .034), (.030, -.012), (.022, -.014), (.017, .016), (.015, -.066), (.002, -.066), (0, -.014), (-.002, -.066), (-.015, -.066), (-.017, .016), (-.022, -.014), (-.030, -.012), (-.025, .034)]
WALK = [(-.012, .044), (.012, .044), (.022, .032), (.040, .004), (.033, -.002), (.014, .018), (.012, -.012), (.032, -.040), (.036, -.066), (.022, -.066), (.018, -.044), (-.001, -.022), (-.018, -.048), (-.040, -.064), (-.046, -.052), (-.030, -.040), (-.014, -.010), (-.014, .018), (-.030, .000), (-.036, .006), (-.022, .034)]


def stencil(figure):
    """A round dark sheet with a person cut out of it."""
    cu = bpy.data.curves.new('stencil', 'CURVE')
    cu.dimensions, cu.fill_mode = '2D', 'BOTH'
    rim = [(.104 * math.cos(math.tau * k / 28), .104 * math.sin(math.tau * k / 28)) for k in range(28)]
    head = [(.0135 * math.cos(math.tau * k / 12), .062 + .0135 * math.sin(math.tau * k / 12)) for k in range(12)]
    for line_ in (rim, head, figure):
        s = cu.splines.new('POLY')
        s.points.add(len(line_) - 1)
        for p, (x, y) in zip(s.points, line_):
            p.co = (x, y, 0, 1)
        s.use_cyclic_u = True
    o = bpy.data.objects.new('stencil', cu)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    m = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    b = bmesh.new()
    b.from_mesh(m)
    bmesh.ops.dissolve_degenerate(b, dist=1e-6, edges=b.edges)
    bmesh.ops.triangulate(b, faces=b.faces)
    for f in list(b.faces):                                              # one side only, towards the reader
        if f.normal.z < 0:
            f.normal_flip()
    seen = set()
    for f in list(b.faces):
        key = tuple(sorted((round(v.co.x, 5), round(v.co.y, 5)) for v in f.verts))
        if key in seen:
            b.faces.remove(f)
        seen.add(key)
    b.to_mesh(m)
    b.free()
    return m


def signal_head(part, near, low, lamps, lit, dirt, seed, walk):
    """Chambers one above the other, each with door, hinges, lens and hood. It looks along -z, or along -x for people on foot."""
    way = Matrix.Rotation(math.radians(-90), 4, 'Z') if walk else Matrix.Identity(4)

    def put(m, colour, cell='plastic', kind=0, angle=40):
        m.transform(way)
        part.put(m, colour, cell, kind, angle)
    paint = worn(HOUSING, dirt * .8, seed, foot=0.01, top=low + len(lamps) * .27 + .03)
    high = low + len(lamps) * .27 + .03
    n = 3 if near else 1
    if near:
        put(loft([ring(e, -.170 - g, -.080 + g, .022, y, n) for e, g, y in ((.120, -.012, low), (.132, 0, low + .012), (.132, 0, high - .012), (.118, -.014, high))]), paint)
    else:
        put(box((.27, high - low, .16), (0, (low + high) / 2, -.16)), HOUSING)
    for i, lamp in enumerate(lamps):
        cy = high - .15 - i * .27
        bright, off = SIGNAL[lamp]
        if near:
            put(loft([[(x, y, z) for x, y in square] for z, square in (((-.170), [(-.135, cy - .132), (.135, cy - .132), (.135, cy + .132), (-.135, cy + .132)]), ((-.228), [(-.135, cy - .132), (.135, cy - .132), (.135, cy + .132), (-.135, cy + .132)]), ((-.238), [(-.125, cy - .122), (.125, cy - .122), (.125, cy + .122), (-.125, cy + .122)]))]), paint)   # the door
            for y in (-.09, .09):
                put(tube([(-.138, cy + y - .018, -.200), (-.138, cy + y + .018, -.200)], .008, 6, True), HOUSING)
            put(box((.012, .030, .020), (.139, cy, -.205), .003, 1), ZINC, 'galv')
            m = lathe([(.101, 0), (.104, .009), (.112, .009), (.117, 0)], 24)
            m.transform(Matrix.Translation(B((0, cy, -.238))) @ Matrix.Rotation(math.radians(90), 4, 'X'))
            put(m, INSIDE)
        sides = 24 if near else 8
        d = bpy.data.meshes.new('lens')
        b = bmesh.new()
        b.faces.new([b.verts.new(B((.102 * math.cos(math.tau * k / sides), cy + .102 * math.sin(math.tau * k / sides), LENS))) for k in range(sides)])
        b.normal_update()
        for f in b.faces:
            if f.normal.dot(B((0, 0, -1))) < 0:
                f.normal_flip()
        b.to_mesh(d)
        b.free()
        put(d, bright if i == lit else off, 'flat', 3 if i == lit else 0)
        # the hood: long above, cut back towards the lower edge
        rows = []
        for a in [math.radians(-24 + 228 * k / (14 if near else 5)) for k in range(15 if near else 6)]:
            long = .045 + .090 * max(0, math.sin(a)) ** .8 if near else .11 * (.35 + .65 * max(0, math.sin(a)))
            rows.append([(q * math.cos(a), cy + q * math.sin(a), z) for q, z in ((.119, -.236), (.119, -.238 - long), (.1155, -.238 - long), (.1135, -.236))])
        put(loft(rows), (lambda p, q, cy=cy: INSIDE if (p[0] * q[0] if not walk else p[2] * q[2]) + (p[1] - cy) * q[1] < 0 else paint(p, q)))
        if near and walk:
            m = stencil(STAND if lamp == 'red' else WALK)
            m.transform(Matrix.Translation(B((0, cy, LENS - .0045))) @ Matrix.Rotation(math.radians(90), 4, 'X'))
            put(m, INSIDE, 'flat')
    # arms that hold it to the post, with their straps
    for y in (low + .05, high - .05):
        if near:
            put(tube([(0, y, -.045), (0, y, -.095)], .021, 8), worn(ZINC, dirt, seed, .01), 'galv')
            put(lathe([(.056, y - .022), (.061, y - .020), (.061, y + .020), (.056, y + .022)], 14), worn(ZINC, dirt, seed, .01), 'galv')
        else:
            put(box((.04, .04, .06), (0, y, -.065)), ZINC, 'galv')
    if near:
        put(tube([(.035, low - .10, -.040), (.040, low - .115, -.075), (.045, low - .070, -.110), (.045, low + .004, -.120)], .008, 6), INSIDE)


def traffic_light(part, near, lit, walks, dirt, seed):
    zinc = worn(lin('#a3a8a7'), dirt, seed, foot=.35, top=3.2)
    if near:
        part.put(lathe([(.057, -.06), (.057, .4), (.057, .9), (.057, 1.6), (.056, 2.3), (.056, 3.225), (.061, 3.228), (.061, 3.250), (.040, 3.266), (0, 3.270)], 16), zinc, 'galv')
        part.put(lathe([(.080, -.02), (.080, .010), (.060, .022)], 16), worn(ZINC, 1.5, seed, .1), 'galv')
        part.put(box((.075, .30, .014), (0, .55, -.057), .005, 1), zinc, 'galv')
        part.put(tube([(0, .64, -.060), (0, .64, -.068)], .009, 6, True), ZINC, 'steel')
        # the box one presses: yellow, a dark sunk field, a pale plate to touch
        yellow = worn(lin('#e0ad08'), dirt, seed + 4, .01, 1.14)
        part.put(loft([ring(e, -.112 - g, -.040, .012, y, 3, .004) for e, g, y in ((.040, -.008, .955), (.048, 0, .963), (.048, 0, 1.137), (.038, -.010, 1.147))]), yellow, 'paint')
        part.put(box((.066, .085, .006), (0, 1.075, -.1165), .003, 1), INSIDE, 'flat')
        part.put(tube([(0, 1.075, -.117), (0, 1.075, -.124)], .024, 16, True), lin('#c9ccca'), 'steel')
        part.put(tube([(0, 1.005, -.113), (0, 1.005, -.118)], .008, 8, True), lin('#5a1410'), 'flat')
        for y in (.985, 1.115):
            part.put(lathe([(.057, y - .008), (.060, y - .007), (.060, y + .007), (.057, y + .008)], 14), ZINC, 'steel')
        part.put(box((.060, .085, .055), (-.020, 2.20, .080), .008, 1), HOUSING, 'plastic')            # what clicks for the blind
    else:
        part.put(lathe([(.057, -.05), (.057, 1.6), (.056, 3.25), (0, 3.27)], 6), zinc, 'galv', angle=60)
        part.put(box((.09, .18, .07), (0, 1.05, -.08)), lin('#e0ad08'), 'paint')
    signal_head(part, near, 2.35, ('red', 'amber', 'green'), lit, dirt, seed + 1, False)
    signal_head(part, near, 2.25, ('red', 'green'), walks, dirt, seed + 2, True)


for name, lit, walks in (('traffic-light-red', 0, 1), ('traffic-light-green', 2, 0)):
    for letter, dirt, seed in (('', .5, 61), ('-b', 1.4, 67)):
        for p, near in zip(pair(name + letter), (True, False)):
            traffic_light(p, near, lit, walks, dirt, seed)

export_small(OUT, PARTS, fine_normals=True)
