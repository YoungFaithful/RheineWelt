# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy", "scipy", "shapely>=2", "laspy[lazrs]", "rasterio", "lxml"]
# ///
"""Dormers, stair and lift heads and large plant on roofs: one small file per square for the switch `roofParts`.

    uv run tools/roofs/parts.py --raw <folder> --world <baked world> --out regions/<id>/content/roof-parts --tiles=-13_-14,0_-1

The state's building model has plain roofs. Its laser points (2022/23, about twelve to the square metre) show what stands out of them.
<folder> holds for each square kilometre, as downloaded from https://www.opengeodata.nrw.de/produkte/geobasis/ :
  3dm_32_<km>_1_nw.laz (hm/3dm_l_las), LoD2_32_<km>_1_NW.gml (3dg/lod2_gml), dgm1_32_<km>_1_nw_2022.tif (hm/dgm1_tiff),
  dop10rgbi_32_<km>_1_nw_2025.jp2 (lusat/akt/dop/dop_jp2_f10; only to tell leaves from roofs)
Rules and hit rates: docs/dev/roof-parts.md. What is doubtful is left out: a missing dormer is not noticed, a wrong one is.
The baked world is only read: a part takes the slope, height and colour of the roof that is drawn there.
"""
import argparse
import collections
import json
import struct
import zlib
from pathlib import Path

import laspy
import numpy as np
import rasterio
from lxml import etree
from rasterio.features import rasterize
from rasterio.windows import from_bounds
from scipy import ndimage as nd
from shapely.geometry import MultiPoint, Point, Polygon
from shapely.ops import unary_union

E0, N0, TILE = 351000, 5669000, 500
CELL = 0.25
BLDG, GML = "{http://www.opengis.net/citygml/building/1.0}", "{http://www.opengis.net/gml}"
GABLE, SHED, FLAT, UNIT, HEAD = range(5)
NAMES = ["gable", "shed", "flat", "unit", "head"]
RECORD = struct.Struct("<BBHHHhBBBBBBBBBB")  # docs/dev/roof-parts.md; src/world/roof-parts.ts reads it
MARGIN = 75  # metres a house may reach out of its square
OLD_TOWN = "Altstadt"
GARAGES = {"31001_2463", "51009_1610", "31001_2461", "31001_2462"}


LOTS = np.random.default_rng(3)


def level_plane(p):
    """The level most points lie on, looked for by lot: a, b, c of z = a e + b n + c; None = no clear one."""
    few = p[LOTS.choice(len(p), min(len(p), 2500), replace=False), :3]
    best, plane = 0.18, None
    for _ in range(150):
        t = few[LOTS.choice(len(few), 3, replace=False)]
        A = np.c_[t[:, :2] - t[0, :2], np.ones(3)]
        if abs(np.linalg.det(A)) < 4:
            continue
        a, b, c = np.linalg.solve(A, t[:, 2])
        if np.hypot(a, b) > 0.09:
            continue
        c -= a * t[0, 0] + b * t[0, 1]
        share = (abs(few[:, 2] - few[:, :2] @ [a, b] - c) < 0.2).mean()
        if share > best:
            best, plane = share, np.array([a, b, c])
    return plane


def level_face(face, plane):
    """The face with this plane instead of its own."""
    ring, _, shape = face
    n = np.array([-plane[0], -plane[1], 1])
    return np.c_[ring[:, :2], ring[:, :2] @ plane[:2] + plane[2]], n / np.linalg.norm(n), shape


class Square:
    """A square kilometre of measurements."""

    def __init__(self, raw, km):
        las = laspy.read(raw / f"3dm_32_{km}_1_nw.laz")
        x, y = np.asarray(las.x), np.asarray(las.y)
        self.e, self.n = (int(v) * 1000 for v in km.split("_"))
        cell = ((x - self.e) // 5).astype(int).clip(0, 199) * 200 + ((y - self.n) // 5).astype(int).clip(0, 199)
        order = np.argsort(cell, kind="stable")
        self.points = np.column_stack([x, y, np.asarray(las.z), np.asarray(las.number_of_returns) > 1])[order]
        self.starts = np.searchsorted(cell[order], np.arange(200 * 200 + 1))
        with rasterio.open(raw / f"dop10rgbi_32_{km}_1_nw_2025.jp2") as f:
            red, infra = f.read([1, 4], out_shape=(2, 2000, 2000)).astype(float)
        self.green = nd.uniform_filter((infra - red) / (infra + red + 1), 3)
        with rasterio.open(raw / f"dgm1_32_{km}_1_nw_2022.tif") as f:
            self.ground = f.read(1, window=from_bounds(self.e, self.n, self.e + 1000, self.n + 1000, f.transform), out_shape=(1000, 1000))
        self.houses = list(self.read(raw / f"LoD2_32_{km}_1_NW.gml"))

    def read(self, path):
        for _, b in etree.iterparse(str(path), tag=[BLDG + "Building"]):
            faces = []
            for s in b.iter(BLDG + "RoofSurface"):
                for p in s.iter(GML + "Polygon"):
                    rings = [np.array([float(v) for t in q.iter(GML + "posList") for v in t.text.split()]).reshape(-1, 3) for q in p.iter(GML + "LinearRing")]
                    a = rings[0]
                    n = sum(np.cross(a[i] - a[0], a[i + 1] - a[0]) for i in range(1, len(a) - 1))
                    if not np.linalg.norm(n):
                        continue
                    n = n / np.linalg.norm(n) * (np.sign(n[2]) or 1)
                    shape = Polygon(a[:, :2], [r[:, :2] for r in rings[1:]]).buffer(0)
                    if n[2] > 0.17 and shape.area > 6:
                        faces.append((a, n, shape))
            fn = b.find(BLDG + "function")
            if faces and (fn is None or fn.text not in GARAGES):
                yield b.get(GML + "id"), faces, unary_union([f[2].buffer(0.02) for f in faces])
            b.clear()

    def near(self, e0, n0, e1, n1):
        i0, i1 = (int((v - self.e) // 5) for v in (e0, e1))
        j0, j1 = (int((v - self.n) // 5) for v in (n0, n1))
        rows = [self.points[self.starts[i * 200 + max(j0, 0)]:self.starts[i * 200 + min(j1, 199) + 1]] for i in range(max(i0, 0), min(i1, 199) + 1)]
        p = np.concatenate(rows) if rows else np.zeros((0, 4))
        return p[(p[:, 0] > e0) & (p[:, 0] < e1) & (p[:, 1] > n0) & (p[:, 1] < n1)]


def box_of(q):
    """The smallest rectangle round points: middle, long way, length, width."""
    b = np.array(MultiPoint(q).convex_hull.buffer(CELL / 2, join_style=2).minimum_rotated_rectangle.exterior.coords)[:4]
    a, c = b[1] - b[0], b[2] - b[1]
    if np.hypot(*a) < np.hypot(*c):
        a, c = c, a
    return b.mean(0), a / np.hypot(*a), np.hypot(*a), np.hypot(*c)


def on_face(sq, face, foot, lost):
    """What stands out of one roof face, in map metres. A flat one may have several levels, and plant on each."""
    seen = []
    for q in read_face(sq, face, foot, lost):
        if all(np.hypot(*(q["at"] - o["at"])) > (q["w"] + o["w"]) / 2 for o in seen):
            seen.append(q)
            yield q


def read_face(sq, face, foot, lost):
    ring, n, shape = face
    slope = np.degrees(np.arccos(n[2]))
    e0, n0, e1, n1 = shape.bounds
    e0, n1 = e0 - 1, n1 + 1
    H, W = int((n1 - n0 + 1) / CELL) + 1, int((e1 - e0 + 1) / CELL) + 1
    mask = rasterize([shape], (H, W), transform=rasterio.transform.from_origin(e0, n1, CELL, CELL)).astype(bool)
    p = sq.near(e0, n1 - H * CELL, e0 + W * CELL, n1)
    c, r = ((p[:, 0] - e0) / CELL).astype(int), ((n1 - p[:, 1]) / CELL).astype(int)
    keep = mask[r, c]
    p, c, r = p[keep], c[keep], r[keep]
    if len(p) < 20:
        return
    d = p[:, 2] - (ring[0][2] - ((p[:, 0] - ring[0][0]) * n[0] + (p[:, 1] - ring[0][1]) * n[1]) / n[2])
    hist = np.convolve(np.histogram(d[abs(d) < 1.6], bins=64, range=(-1.6, 1.6))[0], np.ones(5), "same")
    off = -1.6 + 0.05 * np.argmax(hist) + 0.025
    d -= off
    fits = (abs(d) < 0.25).mean()
    if slope > 15:
        if abs(off) > 0.45 or fits < 0.27:  # another roof than in the model, or leaves over it
            lost["tree over a pitched roof" if p[:, 3].mean() > 0.4 else "another pitched roof"] += shape.area
            return
        yield from standing(sq, face, foot, (e0, n1, H, W), mask, p, c, r, d, slope, lost)
        return
    # no plant on sheds, garages and what covers a yard
    row, col = (np.clip([sq.n + 1000 - shape.centroid.y, shape.centroid.x - sq.e], 0, 999)).astype(int)
    if shape.area < 25 or ring[:, 2].max() - sq.ground[row, col] < 5.5:
        return
    # the model often has one leaning plane where there are flat roofs of several heights
    left = np.ones(len(p), bool)
    for _ in range(4):
        level = level_plane(p[left]) if left.sum() > 60 else None
        if level is None:
            break
        d = p[:, 2] - p[:, :2] @ level[:2] - level[2]
        yield from standing(sq, level_face(face, level), foot, (e0, n1, H, W), mask, p, c, r, d, 0, lost)
        left &= abs(d) > 0.3


def standing(sq, face, foot, grid, mask, p, c, r, d, slope, lost):
    _, n, shape = face
    e0, n1, H, W = grid
    pitched = slope > 0
    high, count, leaves = np.full((H, W), -99.0), np.zeros((H, W)), np.zeros((H, W))
    np.maximum.at(high, (r, c), d)
    np.add.at(count, (r, c), 1)
    np.add.at(leaves, (r, c), p[:, 3])
    gap, ij = nd.distance_transform_edt(high < -50, return_indices=True)
    high = np.where((gap <= 3) & mask, high[tuple(ij)], 0)
    rows, cols = np.mgrid[0:H, 0:W]
    gi = ((sq.n + 1000 - (n1 - (rows + 0.5) * CELL)) / 0.5).astype(int).clip(0, 1999)
    gj = ((e0 + (cols + 0.5) * CELL - sq.e) / 0.5).astype(int).clip(0, 1999)
    out = nd.binary_opening((high > 0.32) & mask & (sq.green[gi, gj] < 0.18), np.ones((2, 2)))
    if pitched:
        up = -n[:2] / np.linalg.norm(n[:2])
    else:  # the rim of a flat roof is taken off, so that plant beside it stands alone
        broad = nd.binary_opening(out, np.ones((4, 4)))
        rim = mask & ~nd.binary_erosion(mask, iterations=5)
        out &= ~rim | broad
        slim = out & ~nd.binary_opening(out, np.ones((3, 3)))
        lab, k = nd.label(slim)
        out &= ~np.isin(lab, 1 + np.flatnonzero(np.asarray(nd.sum(slim, lab, range(1, k + 1))) > 10))
    if pitched:
        along = np.array([up[1], -up[0]])
        # party walls stand out as long narrow strips up the slope
        lab, k = nd.label(nd.binary_closing(out, np.ones((5, 5))) & mask)
        for i, box in enumerate(nd.find_objects(lab), 1):
            sel = (lab == i) & out
            if sel.sum() < 6:
                continue
            a, b = np.nonzero(sel)
            q = np.c_[e0 + (b + 0.5) * CELL, n1 - (a + 0.5) * CELL]
            wide, long_ = np.ptp(q @ along) + CELL, np.ptp(q @ up) + CELL
            if long_ > 2.6 and sel.sum() * CELL**2 / long_ < 1 and wide < 1.6:
                out[sel & (high < np.median(high[sel]) + 0.55)] = False
    # (where in the grid, which cells of that, from which height on)
    todo = list(pieces(out, (0, 0), 0.32))
    while todo:
        (r0, c0), sel, floor = todo.pop()
        area = sel.sum() * CELL**2
        if area < 0.8:
            continue
        here = np.s_[r0:r0 + sel.shape[0], c0:c0 + sel.shape[1]]
        a, b = np.nonzero(sel)
        q = np.c_[e0 + (b + c0 + 0.5) * CELL, n1 - (a + r0 + 0.5) * CELL]
        top = np.percentile(high[here][sel], 90)
        leafy = leaves[here][sel].sum() / max(count[here][sel].sum(), 1)
        if pitched:
            mine = np.zeros((H, W), bool)
            mine[here] = sel
            yield from dormer(face, foot, p, d, q, area, top, leafy, slope, up, along, mine[r, c], lost)
            continue
        # it must stand free: lower roof of the same house on nearly all sides, not the step to a higher one or the crest of a leaning one
        pad = np.pad(sel, 4)
        ring = nd.binary_dilation(pad, iterations=4) & ~nd.binary_dilation(pad, iterations=1)
        a, b = np.nonzero(ring)
        a, b = a + r0 - 4, b + c0 - 4
        ok = (a >= 0) & (b >= 0) & (a < H) & (b < W)
        a, b = a[ok], b[ok]
        free = (mask[a, b] & (high[a, b] < top - max(0.5, 0.45 * top))).sum() / ring.sum()
        found, why = plant(sq, face, foot, q, area, top, high[here][sel], leafy)
        if found and free < 0.8:
            found, why = None, "not free"
        if found:
            yield found
        elif why in ("ragged", "uneven", "size", "not free") and floor < 3 and top < 12:  # what stands close together is taken apart by height
            todo += pieces(nd.binary_opening(sel & (high[here] > floor + 0.5), np.ones((2, 2))), (r0, c0), floor + 0.5)
        elif why:
            lost[f"plant: {why}"] += 1


def pieces(cells, at, floor):
    lab, _ = nd.label(cells)
    for i, box in enumerate(nd.find_objects(lab), 1):
        yield (at[0] + box[0].start, at[1] + box[1].start), lab[box] == i, floor


def dormer(face, foot, p, d, q, area, top, leafy, slope, up, along, inside, lost):
    u0, u1, v0, v1 = np.min(q @ along) - CELL / 2, np.max(q @ along) + CELL / 2, np.min(q @ up) - CELL / 2, np.max(q @ up) + CELL / 2
    w, deep, tan = u1 - u0, v1 - v0, np.tan(np.radians(slope))
    # its top runs back into the slope: the front is no higher than the depth times the pitch. What is higher is a chimney
    if not (w >= 1 and deep >= 0.95 and area >= 1 and top < 1.4 * deep * tan + 0.1):
        return
    # its back may touch the ridge, its front the eaves; what lies between them must be on this face
    v2 = v0 + 0.8 * deep
    corners = Polygon([along * a + up * b for a, b in ((u0 + 0.15, v0 + 0.25), (u1 - 0.15, v0 + 0.25), (u1 - 0.15, v2), (u0 + 0.15, v2))])
    why = ("wide" if w > 8 else "slope" if not 24 < slope < 72 else "ragged" if area / (w * deep) < 0.55 else "leaves" if leafy > 0.45
           else "over a hip" if corners.intersection(face[2]).area < 0.93 * corners.area or not foot.contains(corners) else None)
    if why:
        lost[f"dormer: {why}"] += 1
        return
    mine = inside & (d > 0.3)
    at, z = p[mine][:, :2], p[mine][:, 2]
    base = ring_height(face, along * (u0 + u1) / 2 + up * v0)
    v, s = at @ up - v0, abs(at @ along - (u0 + u1) / 2)
    m = (v > 0.35) & (s < w / 2 - 0.1)
    if m.sum() < 8:
        return
    A = np.c_[np.ones(m.sum()), v[m], s[m]]
    x = np.linalg.lstsq(A, z[m] - base, rcond=None)[0]
    for _ in range(3):  # leave out what does not lie on the top: a cheek, a wire
        res = abs(A @ x - (z[m] - base))
        ok = res <= max(0.12, np.percentile(res, 80))
        x = np.linalg.lstsq(A[ok], (z[m] - base)[ok], rcond=None)[0]
    pitch = float(np.clip(x[1], 0, tan * 0.7))
    kind = GABLE if x[2] < -0.28 and w < 4.5 else SHED if pitch > 0.12 else FLAT
    front = float(np.percentile(z[m] - base - (pitch * v[m] if kind == SHED else 0), 70 if kind != GABLE else 95))
    rise = 0
    if kind == GABLE:
        rise = float(np.clip(-x[2] * w / 2, 0.2, 0.5 * w))
        front -= rise
    if not 0.55 < front < 3.4:
        lost["dormer: height"] += 1
        return
    yield dict(kind=kind, at=along * (u0 + u1) / 2 + up * v0, turn=-up, w=w, h=front, more=rise if kind == GABLE else pitch if kind == SHED else 0, slope=slope)


def plant(sq, face, foot, q, area, top, high, leafy):
    """(part, None), or (None, why not)."""
    mid, long_, l, s = box_of(q)
    if area / s < 0.8 or area / l < 0.8:
        return None, None
    head = area >= 6 and top >= 1.9
    corners = Polygon([mid + long_ * a * l / 2 + np.array([-long_[1], long_[0]]) * b * s / 2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    above = face[0][0][2] - sq.ground[min(999, int(sq.n + 1000 - mid[1])), min(999, int(mid[0] - sq.e))]
    why = ("low" if not head and top < 0.6 else "ragged" if area / (l * s) < 0.62 else "leaves" if leafy > 0.35 else "uneven" if high.std() > (0.6 if head else 0.4)
           else "size" if top > 4.6 or l > (13 if head else 9) or area > 75 or area < 1.5 else "not on a high roof" if above < 5.5
           else "edge" if not foot.buffer(-0.3 if head else -0.5).contains(corners.buffer(-0.15)) else None)
    if why:
        return None, why
    return dict(kind=HEAD if head else UNIT, at=mid, turn=np.array([-long_[1], long_[0]]), w=l, h=float(top), d=s, more=0, slope=0), None


def even(parts, face):
    """Dormers of one roof that are nearly alike were built alike: the same width, height, kind and line. The points know them to 25 cm only."""
    rows = []
    for q in sorted((q for q in parts if q["kind"] < UNIT), key=lambda q: q["w"]):
        up = -q["turn"]
        for row in rows:
            o = row[0]
            if abs((q["at"] - o["at"]) @ up) < 0.6 and q["w"] - o["w"] < 0.55 and abs(q["h"] - o["h"]) < 0.45:
                row.append(q)
                break
        else:
            rows.append([q])
    for row in rows:
        line, w, h = (float(np.median(v)) for v in ([q["at"] @ -q["turn"] for q in row], [q["w"] for q in row], [q["h"] for q in row]))
        kind = collections.Counter(q["kind"] for q in row).most_common(1)[0][0]
        more = float(np.median([q["more"] for q in row if q["kind"] == kind]))
        for q in row:
            up = -q["turn"]
            q.update(at=q["at"] + up * (line - q["at"] @ up), w=w, h=h, kind=kind, more=more)
    return parts


def ring_height(face, at):
    ring, n, _ = face
    return ring[0][2] - ((at[0] - ring[0][0]) * n[0] + (at[1] - ring[0][1]) * n[1]) / n[2]


class Drawn:
    """The roofs of a tile as the game draws them, from the baked houses."""
    ROOFS = ["tiles", "slate", "bitumen", "gravel", "concrete"]

    def __init__(self, path):
        b = path.read_bytes()
        k = struct.unpack("<I", b[12:16])[0]
        j, data = json.loads(b[20:20 + k]), b[28 + k:]

        def read(i):
            a = j["accessors"][i]
            v = j["bufferViews"][a["bufferView"]]
            t = np.dtype({5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]])
            m, at = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]], v.get("byteOffset", 0) + a.get("byteOffset", 0)
            step = v.get("byteStride", m * t.itemsize)
            raw = np.frombuffer(data, "u1", (a["count"] - 1) * step + m * t.itemsize, at)
            rows = np.lib.stride_tricks.as_strided(raw, (a["count"], m * t.itemsize), (step, 1))
            return np.frombuffer(rows.tobytes(), t).reshape(a["count"], m)
        tri, col, chunk, mat = [], [], [], []
        for node in j["nodes"]:
            c, m = node.get("name", "_").split("_")[:2]
            if "mesh" not in node or m not in (*self.ROOFS, "trim"):
                continue
            g = j["meshes"][node["mesh"]]["primitives"][0]
            v = read(g["attributes"]["POSITION"]) * np.array(node.get("scale", [1, 1, 1])) + np.array(node.get("translation", [0, 0, 0]))
            i = read(g["indices"]).reshape(-1, 3)
            flat = abs(read(g["attributes"]["NORMAL"])[i[:, 0], 1]) > 30
            i = i[flat]
            tri.append(v[i])
            col.append(read(g["attributes"]["COLOR_0"])[i[:, 0], :3])
            chunk += [int(c[0]) * 16 + int(c[1])] * len(i)
            mat += [self.ROOFS.index(m) if m in self.ROOFS else 9] * len(i)
        self.tri, self.col, self.chunk, self.mat = np.concatenate(tri), np.concatenate(col), np.array(chunk), np.array(mat)
        self.lo, self.hi = self.tri[:, :, [0, 2]].min(1), self.tri[:, :, [0, 2]].max(1)

    def at(self, x, z):
        """Faces over a point: (height, number), from the top."""
        k = np.flatnonzero((self.lo[:, 0] <= x) & (self.hi[:, 0] >= x) & (self.lo[:, 1] <= z) & (self.hi[:, 1] >= z))
        t = self.tri[k]
        a, b, c = t[:, 0], t[:, 1], t[:, 2]
        den = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
        with np.errstate(divide="ignore", invalid="ignore"):
            u = ((b[:, 2] - c[:, 2]) * (x - c[:, 0]) + (c[:, 0] - b[:, 0]) * (z - c[:, 2])) / den
            v = ((c[:, 2] - a[:, 2]) * (x - c[:, 0]) + (a[:, 0] - c[:, 0]) * (z - c[:, 2])) / den
            ok = (u >= -1e-3) & (v >= -1e-3) & (u + v <= 1.001)
            y = u * a[:, 1] + v * b[:, 1] + (1 - u - v) * c[:, 1]
        return sorted(((y[i], k[i]) for i in np.flatnonzero(ok)), reverse=True)


def settle_plant(q, y, drawn, lost):
    """Plant stands upright on the roof that is drawn, also where that leans and the real one does not."""
    x, z = q["at"][0] - E0, N0 - q["at"][1]
    out = np.array([q["turn"][0], -q["turn"][1]])
    side = np.array([out[1], -out[0]])
    tops = []
    for a in (-0.42, 0, 0.42):
        for b in (-0.42, 0, 0.42):
            faces = drawn.at(*(np.array([x, z]) + side * a * q["w"] + out * b * q["d"]))
            if not faces or drawn.mat[faces[0][1]] == 9 or abs(faces[0][0] - y) > 2.5:
                lost["no such roof drawn"] += 1
                return None
            tops.append(faces[0])
    low, high = min(tops)[0], max(tops)[0]
    if high - low > 1:
        lost["no such roof drawn"] += 1
        return None
    first = tops[4][1]
    return dict(q, x=x, y=low, z=z, h=q["h"] + (high - low) / 2, yaw=float(np.arctan2(out[0], out[1])), deep=q["d"], colour=drawn.col[first], chunk=int(drawn.chunk[first]), mat=int(drawn.mat[first]))


def settle(q, y, drawn, lost):
    """Puts a part onto the roof that is drawn; None = there is none like the measured one, or something baked stands there."""
    if q["kind"] >= UNIT:
        return settle_plant(q, y, drawn, lost)
    x, z = q["at"][0] - E0, N0 - q["at"][1]
    out = np.array([q["turn"][0], -q["turn"][1]])
    side = np.array([out[1], -out[0]])
    tan = np.tan(np.radians(q["slope"]))
    deep = min((q["h"] + (q["more"] if q["kind"] == GABLE else 0)) / max(tan - (q["more"] if q["kind"] == SHED else 0), 0.1), 9)
    first = 0
    spots = [(a, b) for a in (-0.42, 0, 0.42) for b in (0.05, 0.5, 0.85)]
    for a, b in spots:
        px, pz = np.array([x, z]) + side * a * q["w"] - out * b * deep
        # the side of a gabled dormer ends sooner than its ridge
        if q["kind"] == GABLE and a and b > 0.5:
            continue
        want = y + b * deep * tan
        faces = drawn.at(px, pz)
        same = [i for h, i in faces if abs(h - want) < 0.3 and drawn.mat[i] < 9]
        if not same:
            lost["no such roof drawn"] += 1
            return None
        if faces[0][0] > want + 0.35:
            lost["something baked there"] += 1
            return None
        first = first or same[0]
    here = [h for h, i in drawn.at(*(np.array([x, z]) - out * 0.05)) if i == first or abs(h - y) < 0.35]
    return dict(q, x=x, y=min(here, key=lambda h: abs(h - y)) if here else y, z=z, yaw=float(np.arctan2(out[0], out[1])), deep=deep, colour=drawn.col[first], chunk=int(drawn.chunk[first]), mat=int(drawn.mat[first]))


def pack(q, x0, z0):
    more = min(255, round(q["more"] * 100))
    return RECORD.pack(q["kind"], q["chunk"], round((q["x"] - x0 + MARGIN) * 100), round((q["z"] - z0 + MARGIN) * 100), round((q["y"] + 100) * 100), round(q["yaw"] * 10000),
                       min(255, round(q["w"] * 20)), min(255, round(q["h"] * 50)), min(255, round(q["deep"] * 20)), round(q["slope"] * 2), more, *map(int, q["colour"]), q["mat"], q["own"])


def main():
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    a.add_argument("--raw", type=Path, required=True)
    a.add_argument("--world", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--tiles", required=True)
    a.add_argument("--list", type=Path, help="also writes every part in map metres, for checks")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    districts = json.loads((o.out.parent / "districts.json").read_text())["districts"]
    old = unary_union([Polygon(np.cumsum(np.array(r, float).reshape(-1, 2), 0)).buffer(0) for d in districts if d["name"] == OLD_TOWN for r in d["rings"]])
    tiles, listed, lost = [tuple(map(int, t.split("_"))) for t in o.tiles.split(",")], [], collections.Counter()
    by_km = collections.defaultdict(list)
    for ix, iz in tiles:
        by_km[f"{(E0 + ix * TILE) // 1000}_{(N0 - (iz + 1) * TILE) // 1000}"].append((ix, iz))
    for km, own in by_km.items():
        sq = Square(o.raw, km)
        for ix, iz in own:
            x0, z0, found = ix * TILE, iz * TILE, []
            drawn = Drawn(o.world / "houses" / f"{ix}_{iz}" / "near.glb")
            for name, faces, foot in sq.houses:
                c = foot.centroid
                cx, cz = c.x - E0, N0 - c.y
                if not (x0 <= cx < x0 + TILE and z0 <= cz < z0 + TILE) or old.contains(Point(cx, cz)):
                    continue
                for face in faces:
                    for q in even(list(on_face(sq, face, foot, lost)), face):
                        if p := settle(q, ring_height(face, q["at"]), drawn, lost):
                            found.append(dict(p, own=zlib.crc32(name.encode()) % 256))
            found.sort(key=lambda q: (q["chunk"], q["kind"]))
            (o.out / f"{ix}_{iz}.bin").write_bytes(struct.pack("<4sHH", b"ROOF", 1, len(found)) + b"".join(pack(q, x0, z0) for q in found))
            print(f"{ix}_{iz}", len(found), {NAMES[k]: v for k, v in sorted(collections.Counter(q["kind"] for q in found).items())}, flush=True)
            listed += [{"kind": NAMES[q["kind"]], "e": round(q["x"] + E0, 2), "n": round(N0 - q["z"], 2), "tile": f"{ix}_{iz}",
                        **{k: round(float(q[k]), 2) for k in ("w", "h", "deep", "more", "slope", "yaw", "y")}, "mat": q["mat"]} for q in found]
    print("left out:", {k: round(v) for k, v in lost.most_common()})
    if o.list:
        o.list.write_text(json.dumps(listed, indent=0))


if __name__ == "__main__":
    main()
