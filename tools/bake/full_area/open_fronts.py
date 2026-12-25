# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "mapbox-earcut"]
# ///
"""Opens the drawn house fronts where a street runs through or under a house: the walls of houses/{tile}/near.glb and far.glb reach down to the
ground, so without this the driver sees a wall across the road that nothing solid stands behind (bridges bring the solid opening).

Upright walls lose what lies inside the carriageway and lower than --high over the ground, low roofs in there go; windows and doors there sink out of sight.
Writes only the changed files, to --out; the world stays as it is. Name the ways: a passage that is still solid must keep its wall.

  uv run tools/bake/full_area/open_fronts.py --world DIR --ways w1,w2 --out DIR [--high 4.5]
"""
import argparse, json, struct
from pathlib import Path

import mapbox_earcut
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box

DT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--ways", required=True)
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--high", type=float, default=4.5)
a = ap.parse_args()
ways, roads = set(a.ways.split(",")), {}
for f in sorted((a.world / "tiles").glob("*/data.json")):
    for r in json.loads(f.read_text())["roads"]:
        if r["id"] in ways:
            roads.setdefault((r["id"], tuple(r["line"])), r)
lanes = []
for r in roads.values():
    c = np.reshape(r["line"], (-1, 2))
    x, z = c.min(0)
    t = f"{int(x // 500)}_{int(z // 500)}"
    h = np.fromfile(a.world / "tiles" / t / "height.bin", "<f4").reshape(251, 251)
    i, j = ((c - [int(x // 500) * 500, int(z // 500) * 500]) / 2).round().astype(int).clip(0, 250).T
    lanes.append((LineString(c).buffer(r["width"] / 2 + 0.3, cap_style="square"), float(np.median(h[j, i])) + a.high))
    print(r["id"], r.get("name"), "open up to", round(lanes[-1][1], 2))


def turned(p, q):
    return p[..., 0] * q[..., 1] - p[..., 1] * q[..., 0]


def cut(tri):
    """(corner weights, triangles) of what is left of one upright triangle, or None if nothing changes."""
    e = tri - tri[0]
    n = np.cross(e[1], e[2])
    size = np.linalg.norm(n)
    if size < 1e-9:
        return None
    if abs(n[1]) > 0.2 * size:  # a low roof that hangs in the opening as a whole goes
        flat = shapely.MultiPoint(tri[:, [0, 2]])
        inside = any(lane.buffer(0.8).covers(flat) and tri[:, 1].max() < top for lane, top in lanes)
        return (np.zeros((0, 3)), np.zeros((0, 3), int)) if inside else None
    u = np.array([-n[2], 0, n[0]]) / np.hypot(n[0], n[2])
    flat = np.column_stack([tri @ u, tri[:, 1]])
    p = left = Polygon(flat)
    k = np.argsort(flat[:, 0])[[0, 2]]
    line = LineString(tri[k][:, [0, 2]])
    if not p.is_valid or line.length < 0.01:
        return None
    for lane, top in lanes:
        inside = line.intersection(lane)
        if flat[:, 1].min() < top and inside.length > 0.02:
            s = shapely.get_coordinates(inside) @ u[[0, 2]]
            left = left.difference(box(s.min(), -1e4, s.max(), top))
    if left.area > p.area - 1e-4:
        return None
    pts, idx, at = [], [], 0
    for q in shapely.get_parts(left):
        if q.geom_type != "Polygon" or q.area < 1e-4:
            continue
        rings = [np.array(r.coords)[:-1] for r in (q.exterior, *q.interiors)]
        v = np.vstack(rings)
        idx.append(mapbox_earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3).astype(int) + at)
        pts.append(v)
        at += len(v)
    if not pts:
        return np.zeros((0, 3)), np.zeros((0, 3), int)
    v, idx = np.vstack(pts), np.vstack(idx)
    w = np.linalg.solve(np.vstack([flat.T, np.ones(3)]), np.vstack([v.T, np.ones(len(v))])).T
    want = np.sign(turned(flat[1] - flat[0], flat[2] - flat[0]))
    turn = np.sign(turned(v[idx[:, 1]] - v[idx[:, 0]], v[idx[:, 2]] - v[idx[:, 0]]))
    idx[turn != want] = idx[turn != want][:, ::-1]
    return w, idx


def work(path, out):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, data, less, hits = json.loads(b[20:20 + n]), bytearray(b[28 + n:]), {}, 0

    def view(i):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t, w = np.dtype(DT[q["componentType"]]), WIDE[q["type"]]
        step = v.get("byteStride") or t.itemsize * w
        return np.ndarray((q["count"], step // t.itemsize), t, bytes(data), v.get("byteOffset", 0) + q.get("byteOffset", 0), (step, t.itemsize)).copy()

    def put(i, rows):
        while len(data) % 4:
            data.append(0)
        q = doc["accessors"][i]
        doc["bufferViews"][q["bufferView"]] |= {"byteOffset": len(data), "byteLength": rows.nbytes}
        q.pop("byteOffset", None)
        q["count"] = len(rows)
        data.extend(rows.tobytes())
    for nd in doc["nodes"]:
        for q in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            P = view(q["attributes"]["POSITION"])[:, :3] * np.array(nd.get("scale", (1, 1, 1))) + nd.get("translation", (0, 0, 0))
            T = view(q["indices"]).ravel().astype(int).reshape(-1, 3)
            lo, hi = P[T].min(1), P[T].max(1)
            near = np.zeros(len(T), bool)
            for lane, top in lanes:
                x0, z0, x1, z1 = lane.bounds
                near |= (hi[:, 0] > x0) & (lo[:, 0] < x1) & (hi[:, 2] > z0) & (lo[:, 2] < z1) & (lo[:, 1] < top)
            gone, more, new, at = [], [], [], len(P)
            for k in np.flatnonzero(near):
                r = cut(P[T[k]])
                if r is None:
                    continue
                gone.append(k)
                more.append((T[k], r[0]))
                new.append(r[1] + at)
                at += len(r[0])
            if not gone:
                continue
            hits += len(gone)
            for i in q["attributes"].values():
                was = view(i)
                info = np.iinfo(was.dtype) if was.dtype.kind in "iu" else None
                add = np.vstack([w @ was[t].astype(float) for t, w in more])
                put(i, np.vstack([was, (np.round(add).clip(info.min, info.max) if info else add).astype(was.dtype)]))
            I = np.vstack([np.delete(T, gone, 0), *new])
            acc = doc["accessors"][q["indices"]]
            if at > 65535:
                acc["componentType"] = 5125
            put(q["indices"], I.reshape(-1, 1).astype(DT[acc["componentType"]]))
            chunk = nd["name"].split("_")[0]
            less[chunk] = less.get(chunk, 0) + len(I) - len(T)
    if hits:
        while len(data) % 4:
            data.append(0)
        doc["buffers"][0]["byteLength"] = len(data)
        j = json.dumps(doc, separators=(",", ":"), ensure_ascii=False).encode()
        j += b" " * (-len(j) % 4)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(j) + len(data), len(j), 0x4E4F534A) + j + struct.pack("<II", len(data), 0x004E4942) + bytes(data))
    return hits, less


for d in sorted((a.world / "houses").iterdir()):
    if d.name == "kit" or not (d / "index.json").exists():
        continue
    x, z = (int(v) * 500 for v in d.name.split("_"))
    if not any(l.intersects(box(x - 60, z - 60, x + 560, z + 560)) for l, _ in lanes):
        continue
    doc, done = json.loads((d / "index.json").read_text()), []
    for name, key in (("near.glb", "nearTris"), ("far.glb", "farTris")):
        hits, less = work(d / name, a.out / d.name / name)
        for chunk, m in less.items():
            doc["chunks"][chunk][key] += m
            doc[key] += m
        if hits:
            done.append(f"{name}: {hits} triangles cut")
            doc["files"][name] = (a.out / d.name / name).stat().st_size
    rec = np.frombuffer((d / "instances.bin").read_bytes(), "u1").reshape(-1, doc["recordBytes"]).copy()
    p = rec[:, :12].copy().view("<f4")
    low = np.zeros(len(p), bool)
    for lane, top in lanes:
        low |= shapely.contains_xy(lane, p[:, 0], p[:, 2]) & (p[:, 1] < top)
    if done or low.any():
        p[low, 1] -= 60
        rec[:, :12] = p.view("u1")
        (a.out / d.name).mkdir(parents=True, exist_ok=True)
        if low.any():
            (a.out / d.name / "instances.bin").write_bytes(rec.tobytes())
        (a.out / d.name / "index.json").write_text(json.dumps(doc, separators=(",", ":"), ensure_ascii=False))
        print(d.name, "; ".join(done), f"; {int(low.sum())} windows, doors and the like out of the way")
