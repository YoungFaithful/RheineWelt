"""Mesh helpers of roads_geom.py: cut polygons along the terrain's triangles, strips along a line, glb files."""
import json
import struct
from collections import defaultdict

import mapbox_earcut as earcut
import numpy as np
import shapely

import roads_common as rc


def polys(g):
    p = shapely.get_parts(g) if g is not None else []
    if len(p) and any(shapely.get_type_id(p) == 7):
        p = shapely.get_parts(p)
    return [q for q in p if q.geom_type == "Polygon" and q.area > 1e-6]


_CELL = np.array([[[0, 0], [0, 2], [2, 0], [0, 0]], [[2, 0], [0, 2], [2, 2], [2, 0]]], float)


def _split(g, x0, z0, size, step):
    n = int(size / step)
    ii, jj = np.meshgrid(np.arange(n), np.arange(n))
    x, z = x0 + ii.ravel() * step, z0 + jj.ravel() * step
    b = shapely.bounds(g)
    m = (x < b[2]) & (x + step > b[0]) & (z < b[3]) & (z + step > b[1])
    x, z = x[m], z[m]
    if not len(x):
        return
    parts = shapely.intersection(g, shapely.box(x, z, x + step, z + step))
    for p, a, c in zip(parts, x, z):
        if not p.is_empty and p.area > 1e-5:
            yield p, a, c


def drape(geom):
    """Triangles (n, 3, 2) covering a polygon, cut along the terrain's own triangles, facing up."""
    out = []
    for g in polys(geom):
        for a, ax, az in _split(g, rc.X0, rc.Z0, 1000, 250):
            for b, bx, bz in _split(a, ax, az, 250, 50):
                for c, cx, cz in _split(b, bx, bz, 50, 10):
                    ii, jj = np.meshgrid(np.arange(5) * 2.0 + cx, np.arange(5) * 2.0 + cz)
                    org = np.stack([ii.ravel(), jj.ravel()], 1)
                    t = (_CELL[None] + org[:, None, None, :]).reshape(-1, 4, 2)
                    if c.area > 99.9999:
                        out.append(t[:, :3])
                        continue
                    tp = shapely.polygons(t)
                    r = shapely.intersection(tp, c)
                    ar = shapely.area(r)
                    full = ar > 1.99999
                    out.append(t[full][:, :3])
                    for q in polys(r[~full & (ar > 1e-4)]):
                        if q.area < 1e-4:
                            continue
                        rings = [np.asarray(q.exterior.coords)[:-1]] + [np.asarray(h.coords)[:-1] for h in q.interiors]
                        v = np.concatenate(rings)
                        idx = earcut.triangulate_float64(v, np.cumsum([len(h) for h in rings]).astype(np.uint32))
                        out.append(v[np.asarray(idx).reshape(-1, 3)])
    if not out:
        return np.zeros((0, 3, 2))
    t = np.concatenate(out)
    e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    cr = e1[:, 1] * e2[:, 0] - e1[:, 0] * e2[:, 1]  # y of the normal with x east, z south
    t = t[np.abs(cr) > 2e-6]
    cr = cr[np.abs(cr) > 2e-6]
    t[cr < 0] = t[cr < 0][:, ::-1]
    return t


class Bag:
    """Triangle soup per (tile, node), welded and written as glb. mask = (dirt, opacity) in the second uv."""

    def __init__(self):
        self.d = defaultdict(list)

    def add(self, kind, pos, nrm, uv, mask, chunk=250):
        """pos (n,3,3), nrm (n,3,3), uv (n,3,2), mask (n,3,2)"""
        if not len(pos):
            return
        c = pos.mean(1)
        ix = np.clip((c[:, 0] // chunk).astype(int), 0, int(1000 / chunk) - 1)
        iz = np.clip(((c[:, 2] + 1000) // chunk).astype(int), 0, int(1000 / chunk) - 1)
        k = iz * 1000 + ix
        per = int(500 / chunk)
        data = np.concatenate([pos, nrm, uv, mask], 2)
        for v in np.unique(k):
            i, j = v % 1000, v // 1000
            tile = f"{i // per}_{j // per - 2}"
            self.d[tile, f"{kind}_{i % per}{j % per}"].append(data[k == v])

    def tris(self, tile):
        n = defaultdict(int)
        for (t, name), l in self.d.items():
            if t == tile:
                n[name.rsplit("_", 1)[0]] += sum(len(a) for a in l)
        return dict(n)

    def write(self, path, tile, extras):
        g = {"asset": {"version": "2.0", "generator": "roads_geom.py"}, "extensionsUsed": ["KHR_mesh_quantization"],
             "extensionsRequired": ["KHR_mesh_quantization"], "scene": 0, "scenes": [{"nodes": [], "extras": extras}], "nodes": [], "meshes": [],
             "materials": [], "accessors": [], "bufferViews": [], "buffers": []}
        blob, mats = bytearray(), {}

        def acc(a, ctype, kind, target, norm=False, mm=None):
            while len(blob) % 4:
                blob.append(0)
            raw = a.tobytes()
            bv = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw), "target": target}
            if a.ndim == 2:
                bv["byteStride"] = a.dtype.itemsize * a.shape[1]
            g["bufferViews"].append(bv)
            blob.extend(raw)
            q = {"bufferView": len(g["bufferViews"]) - 1, "componentType": ctype, "count": len(a), "type": kind}
            if norm:
                q["normalized"] = True
            if mm:
                q |= {"min": mm[0], "max": mm[1]}
            g["accessors"].append(q)
            return len(g["accessors"]) - 1

        for (t, name), l in sorted(self.d.items()):
            if t != tile:
                continue
            kind = name.rsplit("_", 1)[0]
            v = np.concatenate(l).reshape(-1, 10)
            key = np.round(v / [.001, .001, .001, .05, .05, .05, .002, .002, .02, .02]).astype(np.int64)
            _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
            tri = inv.reshape(-1, 3)
            tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
            v = v[first]
            p = np.round(v[:, :3] + [rc.SHIFT[0], 0, rc.SHIFT[1]], 3).astype("<f4")
            nb = np.zeros((len(v), 4), np.int8)
            nb[:, :3] = np.round(v[:, 3:6] * 127)
            mb = np.zeros((len(v), 4), np.uint8)
            mb[:, :2] = np.round(np.clip(v[:, 8:10], 0, 1) * 255)
            if kind not in mats:
                mats[kind] = len(mats)
                g["materials"].append({"name": kind, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.95}})
            at = {"POSITION": acc(p, 5126, "VEC3", 34962, mm=(p.min(0).tolist(), p.max(0).tolist())), "NORMAL": acc(nb, 5120, "VEC3", 34962, True),
                  "TEXCOORD_0": acc(v[:, 6:8].astype("<f4"), 5126, "VEC2", 34962), "TEXCOORD_1": acc(mb, 5121, "VEC2", 34962, True)}
            i = tri.ravel().astype("<u4") if len(v) > 65535 else tri.ravel().astype("<u2")
            g["meshes"].append({"name": name, "primitives": [{"attributes": at, "indices": acc(i, 5125 if len(v) > 65535 else 5123, "SCALAR", 34963), "material": mats[kind]}]})
            g["nodes"].append({"name": name, "mesh": len(g["meshes"]) - 1, "extras": {"kind": kind}})
            g["scenes"][0]["nodes"].append(len(g["nodes"]) - 1)
        while len(blob) % 4:
            blob.append(0)
        g["buffers"] = [{"byteLength": len(blob)}]
        js = json.dumps(g, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(js) + len(blob), len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))


def miter(p, closed=False):
    """Unit normals to the right at each point of a polyline, lengthened at bends so offsets stay parallel."""
    d = np.diff(p, axis=0)
    d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    a = np.concatenate([n[-1:] if closed else n[:1], n])
    b = np.concatenate([n, n[:1] if closed else n[-1:]])
    m = a + b
    m /= np.maximum(np.hypot(*m.T), 1e-6)[:, None]
    return m / np.clip((m * b).sum(1), 0.6, 1)[:, None]


def strip(p, n, s, off, lift, terrain, mask=None, uvx=0.0):
    """Quads between the offsets of a line (t > 0 right of it). off (M) or (N,M), lift (N,M). Returns pos, nrm, uv, mask as triangles."""
    off = np.broadcast_to(np.asarray(off, float), (len(p), np.shape(off)[-1]))
    lift = np.broadcast_to(lift, off.shape)
    q = p[:, None] + n[:, None] * off[..., None]
    y = terrain.at(q[..., 0], q[..., 1]) + lift
    P = np.stack([q[..., 0], y, q[..., 1]], 2)
    mask = np.broadcast_to(np.zeros(2) if mask is None else mask, off.shape + (2,))
    acr = np.concatenate([[0], np.cumsum(np.hypot(np.diff(off.mean(0)), np.diff(lift.mean(0))))])
    uv = np.stack([np.broadcast_to(acr + uvx, off.shape), np.broadcast_to(s[:, None], off.shape)], 2)
    out = []
    for k in range(off.shape[1] - 1):
        across = P[:, k + 1] - P[:, k]
        along = np.gradient(P[:, k] + P[:, k + 1], axis=0)
        nn = np.cross(across, along)
        nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
        A = [np.concatenate([a[:, k:k + 2], ] , 1) for a in (P, uv, mask)]
        N2 = np.repeat(nn[:, None], 2, 1)
        i = np.arange(len(p) - 1)
        for tri in (((0, 0), (0, 1), (1, 0)), ((1, 0), (0, 1), (1, 1))):
            f = lambda a: np.stack([a[i + di, dk] for di, dk in tri], 1)
            out.append((f(A[0]), f(N2), f(A[1]), f(A[2])))
    pos, nrm, uv, msk = (np.concatenate(z) for z in zip(*out))
    fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])
    flip = (fn * nrm.mean(1)).sum(1) < 0
    for a in (pos, nrm, uv, msk):
        a[flip] = a[flip][:, ::-1]
    ok = np.linalg.norm(fn, axis=1) > 1e-7
    return pos[ok], nrm[ok], uv[ok], msk[ok]
