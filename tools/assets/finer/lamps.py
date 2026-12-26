"""Two electric street lamps for the street kit: a tall mast with an arm for main roads and a lower post with a light on
its top for parks and paths.
  blender -b --python tools/assets/finer/lamps.py      -> public/models/finer/lamps.glb
Same conventions as tools/assets/street: the foot is the origin, the arm points to -z (over the road), uv lie in the cells
of kit_color.jpg, and the fourth colour channel says what a point is made of (3 = it lights up at night)."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

clear()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/models/finer/lamps.glb')
ZINC, DARK, HEAD = (0.50, 0.52, 0.53), (0.16, 0.17, 0.18), (0.36, 0.38, 0.39)
GREEN, GREEN2 = (0.055, 0.105, 0.080), (0.035, 0.070, 0.052)
WARM, OPAL = (1.0, 0.76, 0.46), (1.0, 0.80, 0.55)


def weathered(base, foot=0.5):
    """Streaks down the mast, splashed dirt at the foot."""
    def at(p, n):
        k = 1 + 0.16 * rough((p[0] * 9, p[1] * 0.8, p[2] * 9), 1.0, 2) + 0.10 * rough(p, 11, 7)
        k *= 1 - 0.42 * max(0, 1 - p[1] / foot) - 0.12 * max(0, -n[1])
        return tuple(c * k for c in base)
    return at


def ringed(profile, step=1.15):
    """More rings on long pieces, so that the picture on them is not drawn out."""
    out = [profile[0]]
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        n = max(1, math.ceil((y1 - y0) / step))
        out += [(r0 + (r1 - r0) * k / n, y0 + (y1 - y0) * k / n) for k in range(1, n + 1)]
    return out


# --- the tall mast: conical steel, arm in a wide bend, flat head with a shallow bowl
near, glass, far = Part('lamp-led-street.near.opaque'), Part('lamp-led-street.near.glass'), Part('lamp-led-street.far.opaque')
near.put(lathe(ringed([(0.100, -0.12), (0.098, 0.02), (0.096, 1.25), (0.090, 1.30), (0.072, 1.36), (0.066, 4.2), (0.052, 7.35)]), 14), weathered(ZINC), 'galv')
near.put(lathe([(0.135, -0.05), (0.135, 0.012), (0.118, 0.028), (0.100, 0.030)], 14), weathered(DARK), 'galv')      # collar at the ground
near.put(box((0.092, 0.34, 0.022), (0, 0.78, 0.092), 0.008), weathered(ZINC), 'galv')                                  # service door
near.put(box((0.022, 0.022, 0.012), (0.026, 0.86, 0.106), 0.003, 1), DARK, 'flat')
near.put(lathe([(0.070, 1.98), (0.074, 1.985), (0.074, 2.015), (0.070, 2.02)], 14), weathered(DARK), 'galv')           # strap
arm = [(0, 7.30, 0)] + [(0, 7.55 + 0.75 * math.sin(math.radians(a)), -0.95 + 0.95 * math.cos(math.radians(a))) for a in range(0, 81, 10)] + [(0, 8.335, -1.18), (0, 8.355, -1.36)]
near.put(tube(arm, [0.052 - 0.022 * i / (len(arm) - 1) for i in range(len(arm))], 12, True), weathered(ZINC), 'galv', angle=60)
near.put(lathe([(0.058, 7.26), (0.062, 7.27), (0.062, 7.37), (0.057, 7.38)], 14), weathered(DARK), 'galv')

HY, HZ = 8.345, -1.72  # middle of the head


def head(width, high, length, rings, sides, droop=0.0):
    """Housing of the head: an egg-shaped loft, flat below, widest towards the front."""
    m = bpy.data.meshes.new('head')
    b = bmesh.new()
    loops = []
    for i in range(rings + 1):
        t = i / rings
        z = 0.40 - length * t                       # from the arm forwards
        w = width * (0.30 + 0.70 * math.sin(math.pi * min(1, 0.12 + 0.62 * t)) ** 0.9) * (1 if t < 0.93 else 0.80)
        h = high * (0.55 + 0.45 * math.sin(math.pi * min(1, 0.2 + 0.7 * t))) * (1 if t < 0.93 else 0.66)
        ring = []
        for k in range(sides):
            a = math.tau * k / sides
            x, y = math.copysign(abs(math.cos(a)) ** 0.7, math.cos(a)) * w, math.copysign(abs(math.sin(a)) ** 0.8, math.sin(a))
            ring.append(b.verts.new(B((x, HY + (y * h if y > 0 else y * 0.032) - droop * t, HZ + z))))
        loops.append(ring)
    for p, q in zip(loops, loops[1:]):
        for k in range(sides):
            b.faces.new((p[k], p[(k + 1) % sides], q[(k + 1) % sides], q[k]))
    b.faces.new(reversed(loops[0]))
    b.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(m)
    b.free()
    return m


near.put(head(0.155, 0.115, 0.80, 8, 16), weathered(HEAD, 0.01), 'flat', angle=50)
near.put(tube([(0, 8.35, -1.24), (0, 8.35, -1.42)], 0.040, 10, True), weathered(DARK, 0.01), 'galv')


def bowl(y, z, w, length, deep, rings, sides):
    m = bpy.data.meshes.new('bowl')
    b = bmesh.new()
    bmesh.ops.create_uvsphere(b, u_segments=sides, v_segments=rings * 2, radius=1)
    bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.z > 1e-4], context='VERTS')
    for v in b.verts:
        v.co = B((v.co.x * w, y + v.co.z * deep, z - v.co.y * length))
    b.to_mesh(m)
    b.free()
    return m


near.put(bowl(HY - 0.028, HZ - 0.10, 0.085, 0.20, 0.035, 2, 12), WARM, 'flat', part=3)      # the lit reflector
glass.put(bowl(HY - 0.026, HZ - 0.10, 0.118, 0.25, 0.080, 3, 14), (1, 1, 1), 'flat', part=0)

far.put(lathe(ringed([(0.095, -0.05), (0.090, 1.3), (0.066, 1.36), (0.050, 7.5)], 3), 6), weathered(ZINC), 'galv', angle=60)
far.put(tube([arm[0], arm[3], arm[5], arm[7], arm[-1]], 0.040, 4), ZINC, 'galv', angle=60)
far.put(box((0.27, 0.12, 0.72), (0, HY + 0.03, HZ - 0.01)), HEAD, 'flat')
far.put(bowl(HY - 0.03, HZ - 0.10, 0.10, 0.23, 0.05, 1, 6), WARM, 'flat', part=3)

# --- the low post: cast foot, slim shaft, clear cylinder with a lit core under a wide flat hat
near2, glass2, far2 = Part('lamp-park.near.opaque'), Part('lamp-park.near.glass'), Part('lamp-park.far.opaque')
near2.put(lathe(ringed([(0.105, -0.10), (0.105, 0.03), (0.088, 0.05), (0.080, 0.10), (0.078, 0.62), (0.086, 0.64), (0.086, 0.68), (0.062, 0.72), (0.046, 0.80), (0.036, 3.30)]), 14), weathered(GREEN), 'paint')
near2.put(box((0.062, 0.26, 0.018), (0, 0.36, 0.077), 0.006), weathered(GREEN2), 'paint')
near2.put(lathe([(0.037, 3.24), (0.058, 3.26), (0.058, 3.31), (0.085, 3.35), (0.112, 3.36), (0.112, 3.385), (0.02, 3.39)], 18), weathered(GREEN2), 'paint')
near2.put(lathe([(0.030, 3.385), (0.046, 3.40), (0.046, 3.66), (0.030, 3.70)], 12), OPAL, 'flat', part=3)
for k in range(3):
    a = math.tau * k / 3 + 0.5
    near2.put(tube([(0.103 * math.cos(a), 3.37, 0.103 * math.sin(a)), (0.128 * math.cos(a), 3.76, 0.128 * math.sin(a))], 0.0065, 6), GREEN2, 'paint')
near2.put(lathe([(0.02, 3.725), (0.225, 3.742), (0.265, 3.750), (0.270, 3.762), (0.262, 3.776), (0.17, 3.812), (0.06, 3.846), (0.028, 3.858), (0.024, 3.885), (0, 3.892)], 24), weathered(GREEN, 0.01), 'paint', angle=45)
near2.put(lathe([(0.0, 3.722), (0.225, 3.740)], 24), (0.72, 0.71, 0.66), 'flat')                                 # white below, it throws the light down
glass2.put(lathe([(0.100, 3.385), (0.127, 3.735)], 20), (1, 1, 1), 'flat', part=0)
far2.put(lathe(ringed([(0.095, -0.05), (0.080, 0.66), (0.044, 0.80), (0.036, 3.34)], 3), 6), weathered(GREEN), 'paint', angle=60)
far2.put(lathe([(0.060, 3.36), (0.075, 3.72)], 6), OPAL, 'flat', part=3)
far2.put(lathe([(0.0, 3.735), (0.265, 3.75), (0.05, 3.86), (0, 3.88)], 8), GREEN, 'paint')
export(OUT, [near, glass, far, near2, glass2, far2])
