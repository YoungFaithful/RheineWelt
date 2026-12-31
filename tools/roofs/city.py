"""Dormers and boxes on roofs as the city's textured building model (LoD2) has them: bodies of their own. Used by parts.py (--city).

<folder> is a copy of the model's 3D Tiles: files/<level>/<x>/<y>.glb and all-leaves.json (url, transforms, region of every finest tile).
Source: Landeshauptstadt Duesseldorf, Vermessungs- und Katasteramt, 3D-Stadtmodell, dl-de/zero-2-0. Only read. Rules: docs/dev/roof-parts.md.
"""
import io
import json
import struct
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree

EARTH = Transformer.from_crs("EPSG:4978", "EPSG:4979", always_xy=True)
MAP = Transformer.from_crs(4326, 25832, always_xy=True)
SORT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
STRINGS = {None: "<u4", "UINT8": "u1", "UINT16": "<u2", "UINT32": "<u4", "UINT64": "<u8"}


class Mesh:
    """One tile: triangles in map metres (east, north, height), the house of each, and the picture on them."""

    def __init__(self, path, transforms, pictures=False):
        b = path.read_bytes()
        k = struct.unpack("<I", b[12:16])[0]
        j, data = json.loads(b[20:20 + k]), b[28 + k:]
        views = j["bufferViews"]

        def view(i):
            v = views[i]
            return data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]

        def read(i):
            a = j["accessors"][i]
            t, m, raw = np.dtype(SORT[a["componentType"]]), WIDE[a["type"]], view(a["bufferView"])
            step, at = views[a["bufferView"]].get("byteStride") or m * t.itemsize, a.get("byteOffset", 0)
            rows = np.lib.stride_tricks.as_strided(np.frombuffer(raw, "u1", (a["count"] - 1) * step + m * t.itemsize, at), (a["count"], m * t.itemsize), (step, 1))
            return np.frombuffer(rows.tobytes(), t).reshape(a["count"], m)

        world = np.eye(4)
        for m in transforms:
            world = world @ np.array(m).reshape(4, 4).T
        table = j["extensions"]["EXT_structural_metadata"]["propertyTables"][0]
        ids = table["properties"]["id"]
        at, text = np.frombuffer(view(ids["stringOffsets"]), STRINGS[ids.get("stringOffsetType")], table["count"] + 1), view(ids["values"])
        self.names = [text[int(at[i]):int(at[i + 1])].decode() for i in range(table["count"])]
        tri, house, uv, pic, self.pictures = [], [], [], [], []
        for node in j["nodes"]:
            if "mesh" not in node:
                continue
            own = np.array(node.get("matrix", np.eye(4).ravel())).reshape(4, 4).T
            for p in j["meshes"][node["mesh"]]["primitives"]:
                a = p["attributes"]
                v = read(a["POSITION"]).astype(float)
                i = read(p["indices"]).ravel() if "indices" in p else np.arange(len(v))
                v = (own @ np.c_[v, np.ones(len(v))].T).T
                v = (world @ np.c_[v[:, 0], -v[:, 2], v[:, 1], v[:, 3]].T).T  # y up -> z up
                lon, lat, h = EARTH.transform(*v[:, :3].T)
                tri.append(np.c_[(*MAP.transform(lon, lat), h)][i].reshape(-1, 3, 3))
                house.append(read(a["_FEATURE_ID_0"]).ravel().astype(int)[i].reshape(-1, 3)[:, 0])
                look = j["materials"][p["material"]]["pbrMetallicRoughness"].get("baseColorTexture")
                known = look is not None and pictures and "TEXCOORD_0" in a
                uv.append(read(a["TEXCOORD_0"])[i].reshape(-1, 3, 2) if known else np.zeros((len(i) // 3, 3, 2)))
                pic += [len(self.pictures) if known else -1] * (len(i) // 3)
                if known:
                    image = j["images"][j["textures"][look["index"]]["source"]]
                    self.pictures.append(np.asarray(Image.open(io.BytesIO(view(image["bufferView"]))).convert("RGB")))
        self.tri, self.house, self.uv, self.pic = np.concatenate(tri), np.concatenate(house), np.concatenate(uv), np.array(pic)


class Face:
    """A plane of a roof: height = a e + b n + c round `mid`, its outline on the map, its corners."""

    def __init__(self, tri, n, mid, look=None):
        self.tri, self.mid, self.corners, self.look = tri, mid, tri.reshape(-1, 3), look
        self.n = n
        self.a, self.b = -n[0] / n[2], -n[1] / n[2]
        self.c = float((self.corners[:, 2] - (self.corners[:, :2] - mid) @ [self.a, self.b]).mean())
        self.shape = unary_union([p for t in tri if (p := Polygon(t[:, :2])).area > 1e-4]).buffer(0.01, join_style=2)
        self.area, self.tan = self.shape.area, float(np.hypot(self.a, self.b))

    def at(self, p):
        return (np.asarray(p) - self.mid) @ [self.a, self.b] + self.c

    def colours(self, p, pictures):
        """What the picture shows at places on this face; nan beside it or without a picture."""
        out = np.full((len(p), 3), np.nan)
        for t, uv, k in zip(self.tri[:, :, :2], *self.look):
            m = np.c_[t[1] - t[0], t[2] - t[0]]
            if k < 0 or abs(np.linalg.det(m)) < 1e-6:
                continue
            b = (p - t[0]) @ np.linalg.inv(m).T
            ok = (b >= -1e-3).all(1) & (b.sum(1) < 1.001)
            at, image = uv[0] + b[ok] @ (uv[1:] - uv[0]), pictures[k]
            h, w = image.shape[:2]
            out[ok] = image[(at[:, 1] % 1 * h).astype(int).clip(0, h - 1), (at[:, 0] % 1 * w).astype(int).clip(0, w - 1)]
        return out


def faces_of(tri, uv=None, pic=None):
    """The upward planes of one house: triangles that share an edge and lie in one plane."""
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    size = np.linalg.norm(n, axis=1)
    keep = (size > 1e-3) & (n[:, 2] > 0.17 * size)
    tri, n = tri[keep], n[keep] / size[keep, None]
    if not len(tri):
        return []
    key = np.unique(np.round(tri.reshape(-1, 3), 2), axis=0, return_inverse=True)[1].reshape(-1, 3)
    edge = np.sort(np.concatenate([key[:, [0, 1]], key[:, [1, 2]], key[:, [2, 0]]]), axis=1)
    who = np.tile(np.arange(len(tri)), 3)
    order = np.lexsort(edge.T)
    same = (edge[order[1:]] == edge[order[:-1]]).all(1)
    i, j = who[order[1:]][same], who[order[:-1]][same]
    flat = (n[i] * n[j]).sum(1) > 0.9985
    lab = connected_components(coo_matrix((np.ones(flat.sum()), (i[flat], j[flat])), (len(tri),) * 2), False)[1]
    mid = tri[0, 0, :2]
    out = []
    for k in range(lab.max() + 1):
        t = tri[lab == k]
        m = (n[lab == k] * size[keep][lab == k, None]).sum(0)
        out.append(Face(t, m / np.linalg.norm(m), mid, None if uv is None else (uv[keep][lab == k], pic[keep][lab == k])))
    return [f for f in out if f.area > 0.15]


def one_plane(f, g, off=0.15):
    """A roof that a dormer cuts in two is two faces."""
    return f is g or (f.n @ g.n > 0.999 and abs(f.at(g.corners[0, :2]) - g.corners[0, 2]) < off)


def bodies(faces):
    """(host, faces) of everything that stands on a larger face of the same house."""
    on = {}
    for i, f in enumerate(faces):
        best = None
        for g in faces:
            if g is f or f.area > 45 or g.area < (max(4, 0.4 * f.area) if g.tan > 0.45 else max(8, 1.3 * f.area)) or f.shape.distance(g.shape) > 0.15:
                continue
            up = f.corners[:, 2] - g.at(f.corners[:, :2])
            # a dormer's top ends in the slope; a box has its foot all round lower
            if up.max() < 0.5 or up.max() > 6 or up.min() < -0.3 or np.mean(up) < 0.25:
                continue
            touch = f.shape.buffer(0.15).intersection(g.shape).area
            if best is None or touch > best[0]:
                best = touch, g
        if best:
            on[i] = best[1]
    # faces of one body meet at an edge of the same height
    ids = list(on)
    pairs = []
    corner = {i: {tuple(p) for p in np.round(faces[i].corners, 2)} for i in ids}
    for a, i in enumerate(ids):
        for b in range(a):
            if one_plane(on[i], on[ids[b]]) and len(corner[i] & corner[ids[b]]) >= 2:
                pairs.append((a, b))
    if not ids:
        return
    lab = connected_components(coo_matrix((np.ones(len(pairs)), tuple(np.array(pairs).T) if pairs else ([], [])), (len(ids),) * 2), False)[1]
    for k in range(lab.max() + 1):
        own = [ids[a] for a in np.flatnonzero(lab == k)]
        host = on[own[0]]
        beside = [g for g in faces if g.area > 0.5 and one_plane(host, g)]
        yield host, unary_union([g.shape for g in beside]), [faces[i] for i in own]


def polygons(shape):
    return [p for p in getattr(shape, "geoms", [shape]) if p.geom_type == "Polygon" and p.area > 0.1]


def gables_of_two(halves):
    """Two houses side by side often share one gabled dormer: half of it stands on each. (house, host, roof, faces) of such pairs."""
    used = set()
    for i, (name, host, roof, f) in enumerate(halves):
        for j in range(i):
            _, other, beside, g = halves[j]
            if i in used or j in used or f.shape.distance(g.shape) > 0.1 or not one_plane(host, other, 0.3):
                continue
            ridge = f.corners[:, 2].max()
            tops = [{tuple(p) for p in np.round(h.corners[h.corners[:, 2] > ridge - 0.1][:, :2], 1)} for h in (f, g)]
            if abs(ridge - g.corners[:, 2].max()) < 0.1 and len(tops[0] & tops[1]) and np.dot([f.a, f.b], [g.a, g.b]) < 0:
                used |= {i, j}
                yield name, host, unary_union([roof, beside]), [f, g]


def dormer(host, roof, faces, lost, halves=None):
    """Dormers of one body, in the terms of parts.py: middle of the front on the host's plane, width, height of the front, form of the top."""
    up = np.array([host.a, host.b]) / host.tan
    along = np.array([up[1], -up[0]])
    shape = unary_union([f.shape for f in faces])
    first = one_dormer(host, roof, faces, shape, up, along)
    if first == "ragged":  # two that hang together by a strip
        found = [q for p in polygons(shape.buffer(-0.35, join_style=2)) if isinstance(q := one_dormer(host, roof, faces, p.buffer(0.35, join_style=2), up, along), dict)]
        if found:
            yield from found
            return
        across = [f for f in faces if f.area > 0.8 and abs(np.dot([f.a, f.b], along)) > 0.2]
        if halves is not None and across:
            halves += [(host, roof, f) for f in across]
            return
    if isinstance(first, str):
        lost[f"city dormer: {first}"] += 1
    else:
        yield first


def one_dormer(host, roof, faces, shape, up, along):
    slope = np.degrees(np.arctan(host.tan))
    q = np.concatenate([np.array(p.exterior.coords) for p in polygons(shape)])
    u0, u1, v0, v1 = np.min(q @ along), np.max(q @ along), np.min(q @ up), np.max(q @ up)
    w, deep, middle = u1 - u0, v1 - v0, (u0 + u1) / 2
    if not 22 < slope < 72:
        return "slope"
    if not (0.8 <= w <= 12 and deep > 0.4):
        return "size"
    if shape.area < 0.52 * w * deep:
        return "ragged"
    # balconies and bays stand before the eaves, not on the roof
    strip = roof.intersection(Polygon([along * a + up * b for a, b in ((u0 - 3, v0 - 30), (u1 + 3, v0 - 30), (u1 + 3, v0 + 30), (u0 - 3, v0 + 30))]))
    beside = [p @ up for g in polygons(strip) for p in np.array(g.exterior.coords)]
    if not beside or min(beside) - v0 > 0.35 * deep:
        return "before the eaves"
    v0 = max(v0, min(beside) - 0.45)  # a front that stands out further is set back to the eaves
    deep = v1 - v0
    round_it = Polygon([along * a + up * b for a, b in ((u0 - 1, v0 - 1), (u1 + 1, v0 - 1), (u1 + 1, v1), (u0 - 1, v1))])
    if roof.intersection(round_it).area < 0.6:
        return "no roof beside it"
    here = [f for f in faces if f.shape.intersection(shape).area > 0.1]
    size = np.array([f.area for f in here])
    side = np.array([np.dot([f.a, f.b], along) for f in here])
    back = np.array([np.dot([f.a, f.b], up) for f in here])
    front = along * middle + up * v0
    base = host.at(front)
    slopes = abs(side) > 0.2
    if size[slopes].sum() > 0.55 * size.sum() and (side > 0.2).any() and (side < -0.2).any():
        z = np.concatenate([f.corners[:, 2] for f, s in zip(here, slopes) if s])
        kind, h, more = "gable", z.min() - base, float(np.clip(z.max() - z.min(), 0.2, 2.5))
    else:
        big = here[int(size.argmax())]
        tan = float(np.clip((back * size).sum() / size.sum(), 0, 0.7 * host.tan))
        kind, h, more = ("shed", big.at(front) - base, tan) if tan > 0.12 else ("flat", float(np.mean([big.at(front), big.at(front + up * deep * 0.6)])) - base, 0)
    if not 0.55 < h < 3.4:
        return "height"
    return dict(kind=kind, at=front, turn=-up, w=float(w), h=float(h), more=more, slope=float(slope), y=float(base))


def box(host, faces, lost):
    """A stair or lift head or another box on a flat roof."""
    shape = unary_union([f.shape for f in faces])
    if shape.geom_type != "Polygon":
        return
    r = np.array(shape.minimum_rotated_rectangle.exterior.coords)[:4]
    a, b = r[1] - r[0], r[2] - r[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    w, d, mid = np.hypot(*a), np.hypot(*b), r.mean(0)
    top = np.average([f.corners[:, 2].mean() for f in faces], weights=[f.area for f in faces]) - host.at(mid)
    why = ("size" if d < 1.3 or w > 12.5 or d > 12.5 or shape.area < 3 or not 1.2 < top < 5.5 else "ragged" if shape.area < 0.8 * w * d else None)
    if why:
        lost[f"city box: {why}"] += 1
        return
    long_ = a / w
    yield dict(kind="head" if top >= 1.9 and shape.area >= 6 else "unit", at=mid, turn=np.array([-long_[1], long_[0]]), w=float(w), h=float(top), d=float(d), more=0, slope=0, y=float(host.at(mid)))


def outline(q):
    """The place a part takes on the map."""
    out, a, w = np.asarray(q["turn"]), np.asarray(q["at"]), q["w"] / 2
    side = np.array([out[1], -out[0]])
    if q["slope"]:
        rise = q["more"] if q["kind"] == "gable" else 0
        front, back = 0, -min((q["h"] + rise) / max(np.tan(np.radians(q["slope"])) - (q["more"] if q["kind"] == "shed" else 0), 0.1), 9)
    else:
        front, back = q["d"] / 2, -q["d"] / 2
    return Polygon([a + side * x * w + out * y for x, y in ((1, front), (-1, front), (-1, back), (1, back))])


def hidden(face, shape, pictures):
    """None = the picture shows something at this place that differs from the roof round it; else why not."""
    e0, n0, e1, n1 = shape.bounds
    g = np.stack(np.meshgrid(np.arange(e0 - 1.6, e1 + 1.61, 0.1), np.arange(n0 - 1.6, n1 + 1.61, 0.1)), -1).reshape(-1, 2)
    near = face.colours(g, pictures)
    known = np.isfinite(near[:, 0])
    inside = known & shapely.contains_xy(shape.buffer(0.3, join_style=2), g[:, 0], g[:, 1])
    ring = known & ~shapely.contains_xy(shape.buffer(0.6, join_style=2), g[:, 0], g[:, 1])
    if inside.sum() < 12 or ring.sum() < 60:
        return "no picture"
    far = abs(near - np.median(near[ring], 0)).max(1)
    other = far > max(28, 2.5 * np.median(far[ring]))
    return "not in the picture" if other[inside].mean() < 0.3 or other[inside].mean() - other[ring].mean() < 0.15 else None


def leafy(face, shape, pictures):
    """Shrubs and lawn on a roof terrace: green in the picture."""
    e0, n0, e1, n1 = shape.bounds
    g = np.stack(np.meshgrid(np.arange(e0, e1, 0.1), np.arange(n0, n1, 0.1)), -1).reshape(-1, 2)
    colour = face.colours(g[shapely.contains_xy(shape, g[:, 0], g[:, 1])], pictures)
    colour = colour[np.isfinite(colour[:, 0])]
    return len(colour) > 20 and ((colour[:, 1] > 1.06 * np.maximum(colour[:, 0], colour[:, 2])) | (colour[:, 1] > np.maximum(colour[:, 0], 1.25 * colour[:, 2]))).mean() > 0.3


def chimneys(points, faces, taken, pictures, lost, cell=0.25):
    """Chimneys: what stands narrow and high over a sloping face in the laser points (`points`: a rectangle -> east, north, height), and shows in the picture."""
    tree, over, raw = STRtree([f.shape for f in faces]), STRtree(taken), []
    for f in faces:
        if not 0.3 < f.tan < 3 or f.area < 6:
            continue
        e0, n0, e1, n1 = f.shape.bounds
        p = points(e0, n0, e1, n1)
        p = p[shapely.contains_xy(f.shape, p[:, 0], p[:, 1])] if len(p) else p
        d = p[:, 2] - f.at(p[:, :2]) if len(p) > 15 else np.zeros(0)
        near = abs(d) < 0.6
        if near.sum() < 8 or (abs(d - np.median(d[near])) < 0.2).mean() < 0.4:
            continue
        d = d - np.median(d[near])
        high = np.zeros((int((n1 - n0) / cell) + 2, int((e1 - e0) / cell) + 2))
        np.maximum.at(high, (((n1 - p[:, 1]) / cell).astype(int), ((p[:, 0] - e0) / cell).astype(int)), d)
        lab, _ = nd.label(high > 0.5, np.ones((3, 3)))
        for i, box in enumerate(nd.find_objects(lab), 1):
            m = lab[box] == i
            if m.sum() < 3 or m.sum() * cell**2 > 3.5 or max(m.shape) * cell > 2.6 or max(m.shape) > 3.2 * min(m.shape):
                continue
            r, c = np.nonzero(m)
            q = np.c_[e0 + (c + box[1].start + 0.5) * cell, n1 - (r + box[0].start + 0.5) * cell]
            at, h = q.mean(0), float(np.percentile(high[box][m], 80))
            z = f.at(at) + h
            spot = Point(at)
            if not 1 < h < 3.6 or len(over.query(spot.buffer(0.35), "intersects")):
                continue
            if any(faces[j].at(at) > z - 0.45 for j in tree.query(spot.buffer(0.6), "intersects") if faces[j] is not f):
                lost["chimney: a higher roof beside it"] += 1
                continue
            if why := hidden(f, Polygon.from_bounds(*q.min(0), *q.max(0)), pictures):
                lost[f"chimney: {why}"] += 1
                continue
            raw.append(dict(cells=q, top=z, face=f, at=at))
    out = []
    for b in sorted(raw, key=lambda b: -len(b["cells"])):  # one on the ridge shows on both sides of it
        o = next((o for o in out if np.hypot(*(o["at"] - b["at"])) < 1.1), None)
        if o:
            o["cells"], o["top"] = np.r_[o["cells"], b["cells"]], max(o["top"], b["top"])
            o["at"] = o["cells"].mean(0)
        else:
            out.append(b)
    for b in out:
        f = b["face"]
        turn = -np.array([f.a, f.b]) / f.tan
        side = np.array([turn[1], -turn[0]])
        w, d = (float(np.clip(np.ptp(b["cells"] @ v) + cell - 0.1, 0.5, 2.2)) for v in (side, turn))
        yield dict(kind="chimney", at=b["at"], turn=turn, w=w, d=d, h=float(b["top"] - f.at(b["at"])), more=0, slope=0, y=float(f.at(b["at"]))), f


def standing(houses, lost):
    """Every part on the roofs of `houses` (name, faces), with the plane it stands on, all faces of that roof and the faces it is made of."""
    halves = []
    for name, faces in houses:
        for host, roof, body in bodies(faces):
            half = []
            try:
                made = list(dormer(host, roof, body, lost, half) if host.tan > 0.4 else box(host, body, lost) if host.tan < 0.12 else ())
            except shapely.errors.GEOSException:  # an outline that crosses itself: a handful in the whole city
                lost["city: broken outline"] += 1
                continue
            for q in made:
                yield dict(q, house=name, source="city"), host, roof, body
            halves += [(name, *h) for h in half]
    for name, host, roof, body in gables_of_two(halves):
        for q in dormer(host, roof, body, lost):
            yield dict(q, house=name, source="city"), host, roof, body


class Model:
    """The tiles of the model that are there, by place."""

    def __init__(self, folder):
        self.tiles, self.missing = [], []
        for leaf in json.loads((folder / "all-leaves.json").read_text()):
            w, s, e, n = np.degrees(leaf["region"][:4])
            x, y = MAP.transform([w, e, w, e], [s, s, n, n])
            path = folder / "files" / Path(*leaf["url"].split("/")[-3:])
            (self.tiles if path.exists() else self.missing).append((min(x), min(y), max(x), max(y), path, leaf["M"]))
        self.known = {}

    def over(self, e0, n0, e1, n1, missing=False):
        return [t for t in (self.missing if missing else self.tiles) if t[0] < e1 and t[2] > e0 and t[1] < n1 and t[3] > n0]

    def parts(self, e0, n0, e1, n1, lost, more=None):
        """Every part in a rectangle, and the names of all houses the model has round it. `more` reads further parts from a tile's houses."""
        found, names = [], set()
        for t in self.over(e0, n0, e1, n1):
            if t[4] not in self.known:
                self.known[t[4]] = self.scan(t, lost, more)
            a, b = self.known[t[4]]
            found += [q for q in a if e0 <= q["at"][0] < e1 and n0 <= q["at"][1] < n1]
            names |= b
        return found, names

    def scan(self, t, lost, more=None):
        """The parts of one tile, and the names of its houses. Its pictures are let go again: they are large."""
        mesh, houses = Mesh(t[4], t[5], pictures=more is not None), []
        order = np.argsort(mesh.house, kind="stable")
        ids, at = np.unique(mesh.house[order], return_index=True)
        for k, own in zip(ids, np.split(order, at[1:])):
            if faces := faces_of(mesh.tri[own], mesh.uv[own], mesh.pic[own]):
                houses.append((mesh.names[k], faces))
        found = [q for q, *_ in standing(houses, lost)]
        if more:
            found += more(houses, found, mesh.pictures)
        return found, {name for name, _ in houses}
