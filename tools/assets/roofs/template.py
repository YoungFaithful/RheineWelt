"""Shared by the scripts of this folder: parts of roofs that take any size (docs/dev/roof-kit.md), run in Blender.

A dormer has a width, a height and a roof of its own, so it is not kept as a finished shape. Each point says how it goes with them:
  offset (metres) + ax * width, and one of
  ride 0   y = ay * height + offset
  ride 1   y = the dormer's own top at that place + offset
  ride 2   y = the roof of the house at that place + offset
  ride 3   the same along the line where the dormer's top runs into that roof
  ride 4   y = ay * height + offset, z = offset + back * depth: plant, from the middle of its foot
  ride 5   the same place, but y = the roof of the house there + offset
  back     0 at the front, 1 where that point's own height meets the roof of the house
`place` here and `fit` in src/world/roof-kit.ts are the same rule. Faces that share no points stay flat, others are round.
Colours are shades: how dirty, mossy and hidden from the sky a point is; the game brings the paint (ROLE).
"""
import copy
import json
import math
import random
import struct

import numpy as np
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

ROLE = {'own': 0, 'front': 1, 'side': 2, 'edge': 3, 'metal': 4, 'roof': 5, 'frame': 6, 'wall': 7}
HIP = 0.55  # metres from the front to the point of a hipped gable's ridge
SUNK = 0.2


class Size:
    def __init__(self, kind, w=1.5, h=1.45, rise=0.9, more=None, deep=1.0):
        self.kind, self.w, self.h, self.rise, self.deep = kind, w, h, rise, deep
        self.more = more if more is not None else {'gable': 0.75, 'hip': 0.75, 'shed': 0.26, 'flat': 0.0}.get(kind, 0.0)
        self.lean = self.more if kind == 'shed' else 0.0

    def top(self, x, z):
        if self.kind in ('gable', 'hip'):
            y = self.h + self.more * (1 - abs(x) / (self.w / 2))
            return min(y, self.h - self.more * z / HIP) if self.kind == 'hip' else y
        return self.h - self.lean * z

    def place(self, p, bays=1, bay=None):
        ox, oy, oz, ax, ay, back, ride = p
        field = self.w / bays
        x = ox + ax * (self.w if bay is None else field) + (0 if bay is None else (bay + 0.5) * field - self.w / 2)
        if ride >= 4:
            z = oz + back * self.deep
            return Vector((x, oy + ay * self.h if ride == 4 else oy - self.rise * z, z))
        if ride == 1:
            foot = -(self.top(x, 0) + oy) / max(self.rise - self.lean, 0.1) if self.kind != 'hip' else -(self.h + self.more * (1 - abs(x) / (self.w / 2)) + oy) / self.rise
            z = oz + back * foot
            return Vector((x, self.top(x, z) + oy, z))
        if ride >= 2:
            high = self.h if ride == 2 else self.h + self.more * (1 - abs(x) / (self.w / 2)) if self.kind in ('gable', 'hip') else self.h
            z = oz - back * high / max(self.rise - self.lean, 0.1)
            return Vector((x, oy - self.rise * z, z))
        y = oy + ay * self.h
        return Vector((x, y, oz - back * y / self.rise))


class Piece:
    """The faces of one surface: `trim` (paint and metal), `top` and `clad` (what a roof or a side is covered with), `bay` (once for every window)."""

    def __init__(self):
        self.p, self.role, self.dirt, self.f = [], [], [], []

    def point(self, p, role, dirt=1.0):
        self.p.append(tuple(p))
        self.role.append(ROLE[role])
        self.dirt.append(dirt if isinstance(dirt, tuple) else (dirt,) * 3)
        return len(self.p) - 1

    def quad(self, a, b, c, d, role, dirt=1.0):
        """Corners go round against the clock, seen from outside. `dirt`: one for all, or a list."""
        q = dirt if isinstance(dirt, list) else [dirt] * 4
        self.f.append([self.point(p, role, k) for p, k in zip((a, b, c, d), q)])

    def tri(self, a, b, c, role, dirt=1.0):
        q = dirt if isinstance(dirt, list) else [dirt] * 3
        self.f.append([self.point(p, role, k) for p, k in zip((a, b, c), q)])


MOSS, SOOT, DUST = (0.55, 0.57, 0.47), (0.55, 0.53, 0.5), (0.8, 0.78, 0.73)


class Template:
    def __init__(self, name, kind, size=None):
        self.name, self.kind, self.pieces, self.size = name, kind, {}, size or Size(kind)

    def __getitem__(self, surface):
        return self.pieces.setdefault(surface, Piece())

    def faces(self, size, bays=1):
        """Nominal shape: list of (surface, role, shades, points)."""
        out = []
        for s, piece in self.pieces.items():
            for bay in range(bays) if s.startswith('bay') else (None,):
                at = [size.place(p, bays, bay) for p in piece.p]
                out += [(s, i, [at[k] for k in i]) for i in piece.f]
        return out

    def shade(self, rays=72, reach=0.7, seed=3):
        """Light from the sky at every point, then grime where water stands and runs."""
        size = self.size
        wide = copy.copy(size)
        wide.w *= 3  # what repeats is looked at in the middle of three, without the corners

        def stands(size, bays):
            verts, faces = [], []
            for _, _, q in self.faces(size, bays):
                faces.append(tuple(range(len(verts), len(verts) + len(q))))
                verts += q
            n = len(verts)
            verts += [Vector((x, -size.rise * z, z)) for x, z in ((-6, 3), (6, 3), (6, -6), (-6, -6))]
            return BVHTree.FromPolygons(verts, [*faces, (n, n + 1, n + 2, n + 3)])
        one, three = stands(size, 1), stands(wide, 3)
        rnd = random.Random(seed)
        sky = []
        while len(sky) < rays:
            d = Vector([rnd.uniform(-1, 1) for _ in range(3)])
            if 0.1 < d.length < 1:
                sky.append(d.normalized())
        self.colour = {}
        for s, piece in self.pieces.items():
            bay = s.startswith('bay')
            tree = three if bay else one
            at = [wide.place(p, 3, 1) if bay else size.place(p) for p in piece.p]
            normal = [Vector() for _ in at]
            middle = [Vector() for _ in at]
            for f in piece.f:
                q = [at[i] for i in f]
                m = (q[1] - q[0]).cross(q[2] - q[0])
                if m.length < 1e-9 and len(q) > 3:
                    m = (q[2] - q[0]).cross(q[3] - q[0])
                for i in f:
                    normal[i] += m
                    middle[i] = sum(q, Vector()) / len(q)
            col = []
            for i, p in enumerate(at):
                m = normal[i].normalized() if normal[i].length else Vector((0, 1, 0))
                o = p.lerp(middle[i], 0.06) + m * 0.004
                got = whole = 0.0
                for d in sky:
                    d = d if d.dot(m) > 0 else -d
                    k = d.dot(m) * (0.35 + 0.65 * max(d.y, 0))
                    whole += k
                    if tree.ray_cast(o, d, reach)[0] is None:
                        got += k
                open_ = got / whole if whole else 1
                v = 0.42 + 0.58 * open_
                v *= 1 + 0.10 * noise.noise(Vector((p.x * 2.3 + seed, p.y * 1.7, p.z * 2.1)))
                col.append([min(1.0, v * k) for k in piece.dirt[i]])
            self.colour[s] = col

    def triangles(self, bays=1):
        return sum((len(f) - 2) * (bays if s.startswith('bay') else 1) for s, p in self.pieces.items() for f in p.f)


def tube(piece, points, radius, role, sides=6, dirt=1.0):
    """A round pipe through template points (they share place rules, so only the offsets are bent)."""
    rings = []
    for i, p in enumerate(points):
        a, b = points[max(i - 1, 0)], points[min(i + 1, len(points) - 1)]
        d = Vector((b[0] - a[0], (b[1] - a[1]) + (b[4] - a[4]) * 1.4, b[2] - a[2])).normalized()
        u = d.cross(Vector((0, 0, 1)) if abs(d.z) < 0.8 else Vector((0, 1, 0))).normalized()
        v = d.cross(u)
        ring = []
        for k in range(sides):
            t = 2 * math.pi * k / sides
            q = (u * math.cos(t) + v * math.sin(t)) * radius
            ring.append(piece.point((p[0] + q.x, p[1] + q.y, p[2] + q.z, *p[3:]), role, dirt))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(sides):
            piece.f.append([r0[k], r0[(k + 1) % sides], r1[(k + 1) % sides], r1[k]])


def write(path, templates, extras):
    """A small GLB: points in whole millimetres, rules as shares, shades with the role in the fourth channel."""
    blob, views, accs, meshes, nodes = bytearray(), [], [], [], []

    def add(arr, target, ctype, kind, norm, box=False):
        arr = np.ascontiguousarray(arr)
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': arr.nbytes, 'target': target}
        if target == 34962:
            view['byteStride'] = arr.dtype.itemsize * arr.shape[1]
        blob.extend(arr.tobytes() + b'\0' * (-arr.nbytes % 4))
        views.append(view)
        a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr) if target == 34962 else arr.size, 'type': kind}
        if norm:
            a['normalized'] = True
        if box:
            a['min'], a['max'] = arr[:, :3].min(0).tolist(), arr[:, :3].max(0).tolist()
        accs.append(a)
        return len(accs) - 1

    for t in templates:
        for s, piece in t.pieces.items():
            if not piece.f:
                continue
            n = len(piece.p)
            at = np.zeros((n, 4), np.int16)
            at[:, :3] = np.round(np.array([p[:3] for p in piece.p]) * 1000)
            rule = np.zeros((n, 4), np.int16)
            rule[:, :3] = np.round(np.array([p[3:6] for p in piece.p]) * 32767)
            rule[:, 3] = [p[6] for p in piece.p]
            col = np.zeros((n, 4), np.uint8)
            col[:, :3] = np.round(np.array(t.colour[s]) * 255)
            col[:, 3] = piece.role
            idx = np.array([(f[0], f[k], f[k + 1]) for f in piece.f for k in range(1, len(f) - 1)], np.uint16).reshape(-1)
            prim = {'attributes': {'POSITION': add(at, 34962, 5122, 'VEC3', False, True), '_RULE': add(rule, 34962, 5122, 'VEC4', False), 'COLOR_0': add(col, 34962, 5121, 'VEC4', True)},
                    'indices': add(idx, 34963, 5123, 'SCALAR', False)}
            meshes.append({'name': f'{t.name}.{s}', 'primitives': [prim]})
            nodes.append({'name': f'{t.name}.{s}', 'mesh': len(meshes) - 1, 'scale': [0.001] * 3})
    doc = {'asset': {'version': '2.0', 'generator': 'tools/assets/roofs'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
           'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': accs, 'bufferViews': views,
           'buffers': [{'byteLength': len(blob)}], 'extras': extras}
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + bytes(blob))
