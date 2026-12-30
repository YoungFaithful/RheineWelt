"""Sculpture from simple bodies: ellipsoids and tapering limbs melt into one distance field, grooves are cut into it, and its
surface becomes a mesh. The light forms keep the normals of the fine one and carry shade and weather in the points' colours.
Places are in the frame of whoever looks at the work: u to the right, v up, w towards the eye, metres. Game: x = -u, y = v, z = -w."""
import math
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from shapes import rough, turned_on  # noqa: F401


class Clay:
    def __init__(self, low, high, step):
        self.low, self.step = np.array(low, float), step
        self.n = tuple(int(math.ceil((b - a) / step)) + 1 for a, b in zip(low, high))
        self.f = np.full(self.n, 0.2, np.float32)
        self.grow = 1.0  # makes what follows thicker: for a head that was measured at another size

    def _do(self, low, high, far, k, cut):
        """`far` gives the distance; only the cells near the body are touched."""
        reach = k + 0.06
        a = [max(0, int((q - reach - o) / self.step)) for q, o in zip(low, self.low)]
        b = [min(n, int((q + reach - o) / self.step) + 2) for q, o, n in zip(high, self.low, self.n)]
        if any(i >= j for i, j in zip(a, b)):
            return self
        p = np.stack(np.meshgrid(*[self.low[i] + self.step * np.arange(a[i], b[i]) for i in range(3)], indexing='ij'), -1)
        d = far(p)
        box = tuple(slice(i, j) for i, j in zip(a, b))
        f = self.f[box]
        s = -1 if cut else 1
        h = np.clip(0.5 + 0.5 * (s * f - d) / k, 0, 1)
        self.f[box] = s * (s * f * (1 - h) + d * h - k * h * (1 - h))
        return self

    def ball(self, at, r, k=0.03, turn=None, cut=False):
        """An ellipsoid; `turn` = (x', y', z') its axes as rows."""
        at, r = np.array(at, float), np.array([r] * 3 if np.isscalar(r) else r, float) * self.grow
        t = np.eye(3) if turn is None else np.array(turn, float)

        def far(p):
            q = (p - at) @ t.T
            a, b = np.linalg.norm(q / r, axis=-1), np.linalg.norm(q / r ** 2, axis=-1)
            return a * (a - 1) / np.maximum(b, 1e-6)
        return self._do(at - r.max(), at + r.max(), far, k, cut)

    def limb(self, points, radii, k=0.03, cut=False, flat=None):
        """A rope through points, its thickness given at each. `flat` = (direction, factor) presses it."""
        pts = [np.array(p, float) for p in points]
        radii = [q * self.grow for q in ([radii] * len(pts) if np.isscalar(radii) else radii)]

        def far(p):
            best = None
            for a, b, ra, rb in zip(pts, pts[1:], radii, radii[1:]):
                ab = b - a
                t = np.clip(((p - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
                d = p - a - t[..., None] * ab
                if flat is not None:
                    n = np.array(flat[0], float)
                    d = d + ((d @ n) * (1 / flat[1] - 1))[..., None] * n
                d = np.linalg.norm(d, axis=-1) - (ra + (rb - ra) * t)
                best = d if best is None else np.minimum(best, d)
            return best if flat is None else best * min(1, flat[1])
        r = max(radii)
        return self._do(np.min(pts, 0) - r, np.max(pts, 0) + r, far, k, cut)

    def at(self, p):
        """The field at places between the cells."""
        q = np.clip((np.asarray(p, float) - self.low) / self.step, 0, np.array(self.n) - 1.001)
        i, t = q.astype(int), q % 1
        out = 0
        for c in np.ndindex(2, 2, 2):
            w = np.prod(np.where(c, t, 1 - t), axis=-1)
            out = out + w * self.f[tuple((i + c).T)].T
        return out

    def onto(self, inner, direction, first=False):
        """Walks outwards from a place inside until the last surface on the way, or until the `first` one."""
        p, d = np.array(inner, float), np.array(direction, float)
        d /= np.linalg.norm(d)
        last = p
        for i in range(400):
            q = p + d * self.step * 0.5 * i
            if self.at(q[None])[0] < 0:
                last = q
            elif first and i:
                break
        return last

    def surface(self, closed=False):
        """Surface nets: a point in each cell that the surface crosses, a square for each crossed edge. `closed` = with a skin also where
        the box cuts the form, which an even new skin (`soft` in finish) needs: on an open form it comes out hollow."""
        f, n = self.f, self.n
        if closed:
            f = np.full_like(f, self.step)
            f[1:-1, 1:-1, 1:-1] = self.f[1:-1, 1:-1, 1:-1]
        inside = f < 0
        cells = np.zeros([k - 1 for k in n], np.int8)
        for c in np.ndindex(2, 2, 2):
            cells += inside[tuple(slice(o, k - 1 + o) for o, k in zip(c, n))]
        where = np.argwhere((cells > 0) & (cells < 8))
        number = np.full(cells.shape, -1, np.int64)
        number[tuple(where.T)] = np.arange(len(where))
        total, count = np.zeros((len(where), 3)), np.zeros(len(where))
        corners = list(np.ndindex(2, 2, 2))
        for a in corners:
            for axis in range(3):
                if a[axis]:
                    continue
                b = tuple(1 if i == axis else v for i, v in enumerate(a))
                fa, fb = f[tuple((where + a).T)], f[tuple((where + b).T)]
                hit = (fa < 0) != (fb < 0)
                t = np.where(hit, fa / np.where(hit, fa - fb, 1), 0)
                p = np.tile(np.array(a, float), (len(where), 1))
                p[:, axis] += t
                total += p * hit[:, None]
                count += hit
        points = self.low + self.step * (where + total / count[:, None])
        faces = []
        for axis in range(3):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            s0 = tuple(slice(0, -1) if i == axis else slice(None) for i in range(3))
            s1 = tuple(slice(1, None) if i == axis else slice(None) for i in range(3))
            e = np.argwhere(inside[s0] != inside[s1])
            e = e[(e[:, u] > 0) & (e[:, v] > 0) & (e[:, u] < n[u] - 1) & (e[:, v] < n[v] - 1)]
            du, dv = np.eye(3, dtype=int)[u], np.eye(3, dtype=int)[v]
            q = np.stack([number[tuple((e - a).T)] for a in (0 * du, du, du + dv, dv)], 1)
            flip = ~inside[tuple(e.T)]
            q[flip] = q[flip][:, ::-1]
            faces.append(q)
        return points, np.concatenate(faces)


def by_shares(o, points, shares, rest):
    """Thins one part after the other inside the same mesh: only edges whose ends are both chosen go, so no seam opens."""
    taken, jobs = [], []
    for chosen, count in [*shares, (lambda p, less=0: np.ones(len(p), bool), rest)]:
        jobs.append((chosen, list(taken), count))
        taken.append(chosen)
    for chosen, before, count in jobs:
        for _ in range(5):                                                    # one pass stops early, two or three reach the number
            me = o.data
            co = np.array([v.co for v in me.vertices])
            mine = chosen(co)
            for b in before:
                mine &= ~b(co, 0.016)                                         # with the border of the part before, which is still fine
            me.calc_loop_triangles()
            tris = np.array([t.vertices for t in me.loop_triangles])
            own = int(mine[tris].all(1).sum())
            if own <= count * 1.03:
                break
            g = o.vertex_groups.new(name='share')
            g.add([int(i) for i in np.flatnonzero(mine)], 1.0, 'REPLACE')
            m = o.modifiers.new('share', 'DECIMATE')
            m.vertex_group, m.vertex_group_factor = 'share', 1.0
            m.ratio = (len(tris) - own + count) / len(tris)
            o.data = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            o.modifiers.clear()
            o.vertex_groups.clear()                                           # after the swap: the new mesh brings the old choice with it
            if me.name != 'fine':
                bpy.data.meshes.remove(me)
    total = rest + sum(n for _, n in shares)
    for _ in range(6):                                                        # what is left of the borders
        o.data.calc_loop_triangles()
        now = len(o.data.loop_triangles)
        if now <= total * 1.02:
            break
        m = o.modifiers.new('all', 'DECIMATE')
        m.ratio = total / now
        me, o.data = o.data, bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        o.modifiers.clear()
        bpy.data.meshes.remove(me)


def finish(part, clay, budget, colour, extra=None, seed=0, around=None, care=None, warp=None, sure=False, shares=None, soft=None, keep=None, lift=0.012, crisp=False):
    """Thins the surface to `budget` triangles; points take normal and shade from the fine one. `colour(p, n, open)` in the frame of the eye."""
    points, faces = clay.surface() if extra is None else extra
    used, faces = np.unique(faces, return_inverse=True)
    points, faces = points[used], faces.reshape(-1, 4)
    G = lambda p: (-p[0], p[1], -p[2])
    # `care(points)` = 0..1, where the form keeps more of its triangles
    # `warp(points, back=False)` = the form for the thinning, some of it magnified, and the way back
    # `shares` = [(chosen(points, less=0) -> yes or no for each, `less` = that much smaller; triangles)]: every part of the form has its own number, `budget` is for the rest
    # `soft` = metres: the closed form gets a new even skin of this size first, for the far level; without it the thinning gets stuck where
    #          the fine skin touches itself or was cut
    # `lift` = how far over the skin the light is looked for: small, and narrow grooves get dark too
    # `crisp` = cut stone: every sheet of the form keeps its own direction, nothing is rounded over an edge
    # `keep(points)` = which points stay after the thinning: cut here, not before, for the same reason
    # `sure` = the faces are already seen from outside
    # `around` = surface that takes light away besides its own: a list of (points, faces)
    fine = bpy.data.meshes.new('fine')
    fine.from_pydata([Vector(p) for p in points], [], faces.tolist())
    fine.validate()
    fine.shade_smooth()
    normals = np.array([v.normal for v in fine.vertices])
    centre = points.mean(0)
    if not sure and np.mean(np.sum((points - centre) * normals, 1)) < 0:
        fine.flip_normals()
        normals = -normals
    tree = BVHTree.FromPolygons([Vector(p) for p in points], faces.tolist())
    others = [BVHTree.FromPolygons([Vector(p) for p in a], b.tolist()) for a, b in around or ()]
    if warp:
        fine.vertices.foreach_set('co', warp(points).astype(np.float32).ravel())
        fine.update()
    o = bpy.data.objects.new('fine', fine)
    bpy.context.collection.objects.link(o)
    if soft:
        m = o.modifiers.new('soft', 'REMESH')
        m.mode, m.voxel_size = 'VOXEL', soft
        o.data = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        o.modifiers.clear()
    if shares:
        by_shares(o, points, shares, budget)
        care, budget = None, 10 ** 9
    m = o.modifiers.new('thin', 'DECIMATE')
    if care is not None:
        group = o.vertex_groups.new(name='care')
        for i, w in enumerate(care(points)):
            group.add([i], float(w), 'REPLACE')
        m.vertex_group, m.vertex_group_factor, m.invert_vertex_group = 'care', 1.0, True
    o.data.calc_loop_triangles()
    m.ratio = min(1, budget / len(o.data.loop_triangles))
    thin = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    if warp:
        co = np.array([v.co for v in thin.vertices])
        thin.vertices.foreach_set('co', warp(co, back=True).astype(np.float32).ravel())
        thin.update()
    thin.calc_loop_triangles()
    rng = np.random.default_rng(seed)
    rays = rng.normal(size=(56, 3))
    rays /= np.linalg.norm(rays, axis=1)[:, None]
    base = len(part.points)
    stays = keep(np.array([v.co for v in thin.vertices])) if keep else np.ones(len(thin.vertices), bool)
    for v in thin.vertices:
        hit, _, face, _ = tree.find_nearest(v.co)
        ring = faces[face]
        n = Vector(normals[ring[np.argmin(np.linalg.norm(points[ring] - np.array(hit), axis=1))]])
        if crisp or n.dot(v.normal) < 0.3:
            n = v.normal.copy()                                               # the nearest place lies across a crease
        n = (n + v.normal * 0.35).normalized()
        start, free, sky = hit + n * lift, 0, 0
        for d in rays:
            d = Vector(d)
            if d.dot(n) < 0.05:
                d = -d
            w = d.dot(n)
            sky += w
            if tree.ray_cast(start, d, 0.6)[0] is None and all(t.ray_cast(start, d, 0.6)[0] is None for t in others):
                free += w
        c = colour(tuple(v.co), tuple(n), free / max(1e-6, sky))
        part.points.append((*G(v.co), *G(n), *[min(1, max(0, q)) for q in c[:3]], c[4] if len(c) > 4 else 0, c[3], 0))
    part.tris.extend([base + i for i in t.vertices] for t in thin.loop_triangles if stays[list(t.vertices)].any())
    o.to_mesh_clear()
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(fine)
    return part


def stone(white, seed=0.0, lichen=None):
    """Lime-white paint on stone after some winters: dark in the hollows, a grey-green film on what lies flat and looks north (`w` > 0 is
    taken as the sunny side), thin dark runs, orange lichen near `lichen` = (place, reach)."""
    def at(p, n, free):
        c = np.array(white) * (0.42 + 0.58 * free ** 0.8) * (1 + 0.05 * rough(p, 7, seed))
        flat = max(0, n[1]) ** 2 * (0.25 + 0.5 * max(0, rough(p, 5, seed + 2) + 0.2))
        shade = max(0, -n[2]) * 0.35 * max(0, rough(p, 4, seed + 5) + 0.35)
        c = c + (np.array([0.20, 0.205, 0.15]) - c) * min(0.6, flat * 0.55 + shade)
        run = max(0, rough((p[0] * 30, p[1] * 1.6, p[2] * 30), 1, seed + 7) - 0.25) * (1 - abs(n[1]))
        c = c * (1 - 0.5 * run) * (1 - 0.35 * (1 - free) * max(0, rough(p, 18, seed)))
        if lichen:
            near = max(0, 1 - math.dist(p, lichen[0]) / lichen[1]) * max(0, rough(p, 16, seed + 3) - 0.1) * 1.6
            c = c + (np.array([0.42, 0.26, 0.05]) - c) * min(0.6, near)
        return (*c, 0.8)
    return at
