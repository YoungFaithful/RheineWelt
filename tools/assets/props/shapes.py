"""Shared by the Blender scripts of this folder: simple shapes, wear in the vertices, a small GLB writer.
Everything is given in the game's axes (x right, y up, front = -z, metres); `B` turns a point into Blender's."""
import json
import math
import struct
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise


def B(p):
    return Vector((p[0], -p[2], p[1]))


def G(v):
    return (v.x, v.z, -v.y)


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(q / 12.92 if q <= 0.04045 else ((q + 0.055) / 1.055) ** 2.4 for q in c)


def rough(p, scale, seed=0.0):
    """Smooth noise, -1 … 1."""
    return noise.noise(Vector((p[0] * scale + seed * 3.7, p[1] * scale - seed * 1.3, p[2] * scale + seed * 0.7)))


def mix(a, b, t):
    return tuple(p + (q - p) * t for p, q in zip(a, b))


def _mesh(fill, name='piece'):
    m, b = bpy.data.meshes.new(name), bmesh.new()
    fill(b)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(m)
    b.free()
    return m


def loft(rings, low=False, high=False, around=True):
    """Skin over rows of equally many points, closed at the ends if asked."""
    def fill(b):
        rows = [[b.verts.new(B(p)) for p in q] for q in rings]
        n = len(rows[0])
        for s, t in zip(rows, rows[1:]):
            for i in range(n if around else n - 1):
                b.faces.new((s[i], s[(i + 1) % n], t[(i + 1) % n], t[i]))
        if low:
            b.faces.new(rows[0])
        if high:
            b.faces.new(rows[-1])
    return _mesh(fill)


def box(size, at, bevel=0.0, segments=1):
    def fill(b):
        bmesh.ops.create_cube(b, size=1)
        for v in b.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1])) + B(at)
        if bevel:
            bmesh.ops.bevel(b, geom=list(b.edges), offset=bevel, segments=segments, affect='EDGES', profile=0.5)
    return _mesh(fill)


def turned_on(profile, sides, at, axis='x', start=0.0):
    """A turned part: profile [(radius, place along the axis)], its axis through `at`."""
    rows = []
    for r, s in profile:
        row = []
        for k in range(sides):
            a = start + math.tau * k / sides
            u, v = r * math.cos(a), r * math.sin(a)
            row.append({'x': (at[0] + s, at[1] + u, at[2] + v), 'y': (at[0] + u, at[1] + s, at[2] + v), 'z': (at[0] + u, at[1] + v, at[2] + s)}[axis])
        rows.append(row)
    return loft(rows, low=profile[0][0] > 1e-4, high=profile[-1][0] > 1e-4)


def moved(mesh, about, angle=(0, 0, 0)):
    """Turned about a point: angle = degrees about the game's x (plus lifts the front), y and z."""
    at = B(about)
    r = Matrix.Rotation(math.radians(angle[1]), 4, 'Z') @ Matrix.Rotation(math.radians(-angle[2]), 4, 'Y') @ Matrix.Rotation(math.radians(angle[0]), 4, 'X')
    mesh.transform(Matrix.Translation(at) @ r @ Matrix.Translation(-at))
    return mesh


class Part:
    """One mesh of the finished file, collected from pieces. A piece brings its colour: (r, g, b, roughness) in linear light,
    or a function of place and normal that gives it. `kind` goes into the fourth colour channel, in quarters."""

    def __init__(self, name, points=None, tris=None):
        self.name = name
        self.points, self.tris = [] if points is None else points, [] if tris is None else tris

    def put(self, mesh, colour, kind=0, angle=40, metal=0.0):
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(angle))
        mesh.calc_loop_triangles()
        normals = [G(Vector(n.vector)) for n in mesh.corner_normals]
        for t in mesh.loop_triangles:
            corners = []
            for i in t.loops:
                p, n = G(mesh.vertices[mesh.loops[i].vertex_index].co), normals[i]
                c = colour(p, n) if callable(colour) else colour
                corners.append(len(self.points))
                self.points.append((*p, *n, *[min(1, max(0, q)) for q in c[:3]], kind / 4, c[3], metal))
            self.tris.append(corners)
        bpy.data.meshes.remove(mesh)
        return self


def export(path, parts, uv=(0.9375, 0.875), box=None):
    """Points as floats, the rest in bytes, laid out as in public/models/vehicles/parked.glb, whose material draws them.
    `uv` = a white spot in the picture of that material. `box` = (metres of one tile on upright faces, on level ones): a picture that tiles
    is laid on from the six sides instead, for the material of the street kit (KitMaterials.repaint)."""
    blob, views, accs, meshes, nodes, counts = bytearray(), [], [], [], [], {}

    def add(arr, ctype, kind, norm=False, target=34962, bounds=False):
        arr = np.ascontiguousarray(arr)
        v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': arr.nbytes, 'target': target}
        if target == 34962:
            v['byteStride'] = arr.dtype.itemsize * arr.shape[1]
        blob.extend(arr.tobytes() + b'\0' * (-arr.nbytes % 4))
        views.append(v)
        a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': int(arr.size if target == 34963 else len(arr)), 'type': kind}
        if norm:
            a['normalized'] = True
        if bounds:
            a['min'], a['max'] = arr.min(0).tolist(), arr.max(0).tolist()
        accs.append(a)
        return len(accs) - 1

    for part in parts:
        q = np.array(part.points)
        if box:  # every triangle takes the side it looks to most; corners between two sides are doubled
            t = np.array(part.tris)
            a, b, c = (q[t[:, i], :3] for i in range(3))
            n = np.abs(np.cross(b - a, c - a)) * (1, 1.15, 1)
            side = np.repeat(n.argmax(1), 3)
            q = np.column_stack([q[t.reshape(-1)], np.zeros((len(side), 2))])
            size = np.where(side == 1, box[1], box[0])[:, None]
            q[:, 12:14] = np.where((side == 0)[:, None], q[:, [2, 1]], np.where((side == 1)[:, None], q[:, [0, 2]], q[:, [0, 1]])) / size + side[:, None] * 0.37
            part = Part(part.name, q, np.arange(len(q)).reshape(-1, 3))
        key = np.round(np.column_stack([q[:, :3] * 1e4, q[:, 3:6] * 100, q[:, 6:] * 255])).astype(np.int64)
        _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
        tris = inverse.reshape(-1)[np.array(part.tris)]
        tris = tris[(tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])]
        q = q[first]
        four = np.zeros((len(q), 4), np.int8)
        four[:, :3] = np.round(q[:, 3:6] * 127)
        surf = np.zeros((len(q), 4), np.uint8)
        surf[:, :2] = np.round(q[:, 10:12] * 255)
        attributes = {
            'POSITION': add(q[:, :3].astype('<f4'), 5126, 'VEC3', bounds=True), 'NORMAL': add(four, 5120, 'VEC3', True),
            'TEXCOORD_0': add(q[:, 12:14].astype('<f4'), 5126, 'VEC2') if box else add(np.tile(np.round(np.array([uv]) * 65535).astype('<u2'), (len(q), 1)), 5123, 'VEC2', True),
            'COLOR_0': add(np.round(q[:, 6:10] * 255).astype(np.uint8), 5121, 'VEC4', True), '_SURF': add(surf, 5121, 'VEC2', True)}
        meshes.append({'name': part.name, 'primitives': [{'attributes': attributes, 'indices': add(tris.astype('<u2').reshape(-1), 5123, 'SCALAR', target=34963)}]})
        nodes.append({'name': part.name, 'mesh': len(meshes) - 1})
        counts[part.name] = (len(tris), len(q))
    doc = {'asset': {'version': '2.0', 'generator': 'tools/assets/props'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0,
           'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
    for n, (t, v) in counts.items():
        print(f'  {n}: {t} triangles, {v} points')
    return counts
