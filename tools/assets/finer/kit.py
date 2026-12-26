"""Shared by the Blender scripts of this folder: shapes from curves and modifiers, vertex colours, export.
Everything is given in the game's axes (x right, y up, front = -z, metres); `put` turns it into Blender's."""
import math
import random
import bpy
import bmesh
from mathutils import Vector, noise

ATLAS = 1024
# cells of public/models/street/kit_color.jpg: x, y, width, height (tools/assets/street/cells.py)
CELLS = {'paint': (0, 256, 512, 256), 'galv': (512, 256, 256, 256), 'iron': (768, 256, 256, 256), 'flat': (896, 512, 128, 128)}


def B(p):
    return Vector((p[0], -p[2], p[1]))


def G(v):
    return (v.x, v.z, -v.y)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _object(data, name='part'):
    o = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(o)
    return o


def _baked(o):
    """The mesh of an object with its modifiers applied; the object goes."""
    dg = bpy.context.evaluated_depsgraph_get()
    m = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    bpy.data.objects.remove(o)
    return m


def lathe(profile, sides, at=(0, 0, 0)):
    """A turned part: profile [(radius, height)] from bottom to top, through the Screw modifier."""
    m = bpy.data.meshes.new('profile')
    m.from_pydata([(r, 0, h) for r, h in profile], [(i, i + 1) for i in range(len(profile) - 1)], [])
    o = _object(m)
    s = o.modifiers.new('turn', 'SCREW')
    s.steps = s.render_steps = sides
    s.use_merge_vertices = True
    s.merge_threshold = 1e-4
    s.use_normal_calculate = True
    o.location = B(at)
    bpy.context.view_layer.update()
    return _moved(o)


def _moved(o):
    w = o.matrix_world.copy()
    m = _baked(o)
    m.transform(w)
    return m


def tube(points, radius, sides=8, caps=False):
    """A bent pipe along points: a curve with a round bevel. `radius` one number or one per point."""
    c = bpy.data.curves.new('pipe', 'CURVE')
    c.dimensions = '3D'
    c.bevel_depth = 1
    c.use_fill_caps = caps
    c.bevel_mode = 'PROFILE' if False else 'ROUND'
    c.bevel_resolution = max(0, sides // 2 - 2) if sides > 4 else 0
    s = c.splines.new('POLY')
    s.points.add(len(points) - 1)
    for i, p in enumerate(points):
        s.points[i].co = (*B(p), 1)
        s.points[i].radius = radius[i] if isinstance(radius, (list, tuple)) else radius
    return _moved(_object(c))


def box(size, at, bevel=0.0, segments=2):
    m = bpy.data.meshes.new('box')
    b = bmesh.new()
    bmesh.ops.create_cube(b, size=1)
    for v in b.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1]))
    b.to_mesh(m)
    b.free()
    o = _object(m)
    if bevel:
        e = o.modifiers.new('edge', 'BEVEL')
        e.width, e.segments = bevel, segments
    o.location = B(at)
    bpy.context.view_layer.update()
    return _moved(o)


class Part:
    """One mesh of the finished file, collected from pieces that each bring their colour."""

    def __init__(self, name):
        self.name = name
        self.v, self.f, self.col, self.uv, self.wind, self.nor = [], [], [], [], [], []
        self.smooth = []

    def put(self, mesh, colour, cell=None, part=0, angle=40, uvs=None):
        """`colour` = (r, g, b) in linear light or a function of place and normal; `cell` = where in the kit's picture."""
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(angle))
        normals = [Vector(n.vector) for n in mesh.corner_normals]
        box_ = [Vector(v.co) for v in mesh.vertices]
        mid = sum(box_, Vector()) / max(1, len(box_))
        for poly in mesh.polygons:
            at = [box_[i] for i in poly.vertices]
            places = None
            if cell:
                places = []
                n = poly.normal
                for p in at:
                    if abs(n.z) > 0.8:
                        places.append((p.x * 1.5, p.y * 1.5))
                    else:
                        places.append((math.atan2(p.y - mid.y, p.x - mid.x) / math.tau, p.z / 1.2))
                us = [u for u, _ in places]
                if max(us) - min(us) > 0.5:
                    places = [(u + 1 if u < 0 else u, w) for u, w in places]
                lo = [math.floor(min(q[k] for q in places)) for k in (0, 1)]
                x, y, w, h = CELLS[cell]
                places = [((x + 4 + (w - 8) * min(1, a - lo[0])) / ATLAS, 1 - (y + 4 + (h - 8) * min(1, b - lo[1])) / ATLAS) for a, b in places]
            base = len(self.v)
            for k, i in enumerate(poly.vertices):
                p, n = box_[i], normals[poly.loop_indices[k]]
                c = colour(G(p), G(n)) if callable(colour) else colour
                self.v.append(p)
                self.nor.append(n)
                self.col.append((*[min(1, max(0, q)) for q in c], part / 4 if part is not None else 1))
                self.uv.append(places[k] if places else (uvs(G(p), G(poly.normal)) if uvs else (0, 0)))
                self.wind.append((0, 0, 0))
            self.f.append(tuple(range(base, base + len(poly.vertices))))
        bpy.data.meshes.remove(mesh)
        return self

    def raw(self, corners, normal, colour, uv, wind):
        """A flat piece given by its corners (a card with leaves)."""
        base = len(self.v)
        for k, p in enumerate(corners):
            self.v.append(B(p))
            self.nor.append(B(normal[k] if isinstance(normal[0], (tuple, list)) else normal).normalized())
            self.col.append((*colour[k], 1) if isinstance(colour[0], (tuple, list)) else (*colour, 1))
            self.uv.append((uv[k][0], 1 - uv[k][1]))
            self.wind.append(wind[k])
        self.f.append(tuple(range(base, base + len(corners))))

    def finish(self):
        # corners that are alike in everything become one point
        index, keep, faces = {}, [], []
        for face in self.f:
            q = []
            for i in face:
                key = tuple(round(a, 4) for a in (*self.v[i], *self.nor[i], *self.uv[i], *self.col[i], *self.wind[i]))
                if key not in index:
                    index[key] = len(keep)
                    keep.append(i)
                q.append(index[key])
            if len(set(q)) > 2:
                faces.append(q)
        m = bpy.data.meshes.new(self.name)
        m.from_pydata([self.v[i] for i in keep], [], faces)
        uv = m.uv_layers.new(name='uv')
        c = m.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
        w = m.attributes.new(name='_WIND', type='FLOAT_VECTOR', domain='POINT')
        for loop in m.loops:
            i = keep[loop.vertex_index]
            uv.data[loop.index].uv = self.uv[i]
            c.data[loop.index].color = self.col[i]
        for k, i in enumerate(keep):
            w.data[k].vector = self.wind[i]
        m.color_attributes.active_color = c
        m.normals_split_custom_set_from_vertices([self.nor[i] for i in keep])
        o = _object(m, self.name)
        m.calc_loop_triangles()
        return self.name, len(m.loop_triangles)


def export(path, parts, wind=False):
    counts = dict(p.finish() for p in parts)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False, export_normals=True, export_tangents=False,
                              export_materials='NONE', export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
                              export_attributes=wind, export_animations=False, export_skins=False, export_morph=False, export_extras=False)
    for n, t in counts.items():
        print(f'  {n}: {t} triangles')
    return counts


def rough(p, scale, seed=0.0):
    """Smooth noise, -1 … 1."""
    return noise.noise(Vector((p[0] * scale + seed, p[1] * scale - seed, p[2] * scale + seed * 0.7)))


def rng(seed):
    return random.Random(seed)
