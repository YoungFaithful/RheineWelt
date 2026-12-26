# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Cuts the lane free where something solid stands in it: a tube's side wall across another tube that joins it, a bridge pylon the state's
model draws as one block over the carriageway, the edge of a deck beside a ramp that runs into it.

Follows the roadway of every street with a fault (drive_check.py, ride_check.py) and takes upright pieces between 0.12 m over it and the
next deck above away, over the width of the lane; flat pieces of another deck only where they lie 0.3 to 1.2 m over the lane. Changes
buildings_col.bin and bridges.glb of a finished copy and adds the boxes to `carve` in bridges/{tile}/edit.json, with which the game cuts
houses. Real low bridges stay. Run the checks again afterwards.

  uv run tools/bake/full_area/clear.py --world DIR --drive drive.json --ride ride.json [--ways w1,..] [--skip w1,..] [--dry]
"""
import argparse, json, struct, sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString

import common as c
import drive_check as dc
import osm_all
import own_folder

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--drive", type=Path, required=True)
ap.add_argument("--ride", type=Path, required=True)
ap.add_argument("--ways", type=lambda t: set(t.split(",")))
ap.add_argument("--skip", type=lambda t: set(t.split(",")), default=set())
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living")
want = {f["way"] for k, v in json.loads(a.drive.read_text()).items() if k in ("over", "under", "through") for f in v if not f["ok"] and f["class"].startswith(CAR)}
want |= {f["way"] for f in json.loads(a.ride.read_text()) if f["kind"] == "wall" and f["class"].startswith(CAR)}
want = (a.ways or want) - a.skip
w = dc.Solid(a.world)
f = a.world / "bridges/crossings.json"
tubes = {t["way"]: t for t in json.loads(f.read_text()).get("tubes", [])} if f.exists() else {}
boxes = []


def split(tri):
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    return np.abs(n[:, 1]) < 0.35 * np.linalg.norm(n, axis=1).clip(1e-9)


for r, l in osm_all.load()["roads"]:
    if r["id"] not in want or l.length < 1:
        continue
    s = np.arange(0, l.length, 0.25)
    e = np.array(l.coords)[:, :2]
    q = np.array([l.interpolate(v).coords[0][:2] for v in s])
    q = np.concatenate([q[:1] + np.arange(-3, 0, 0.25)[:, None] * (e[1] - e[0]) / max(np.hypot(*(e[1] - e[0])), 1e-6), q, q[-1:] + np.arange(0.25, 3, 0.25)[:, None] * (e[-1] - e[-2]) / max(np.hypot(*(e[-1] - e[-2])), 1e-6)])
    g = w.ground(q)
    ok = np.isfinite(g)
    q, g = q[ok], g[ok]
    if len(q) < 10:
        continue
    half = float(np.clip((r.get("width") or 5) / 2 - 0.3, 1.5, 4))
    tri = w.near(LineString(q), half + 0.5)
    have = dc.surfaces(tri, q)
    deck = r.get("bridge") or r.get("tunnel")
    rise = 0.15 if deck else 0.4  # a rail or another deck's edge is no road
    i0, tries = dc.begin(w, r, tubes, q, g, have)
    starts = [(i0, v) for v in tries]
    best = None
    for i0, y0 in starts:
        y = np.zeros(len(q))
        y[i0] = y0
        for way in (range(i0 + 1, len(q)), range(i0 - 1, -1, -1)):
            h = y0
            for i in way:
                h = y[i] = max([g[i]] + [v for v in have[i] if v < h + rise])
        jumps = int((np.abs(np.diff(y)) > 0.15).sum())
        hit = [i for i in range(0, len(q) - 8, 4) if dc.box_hits(tri, np.array([q[i][0], y[i], q[i][1]]), np.array([q[i + 8][0], y[i + 8], q[i + 8][1]]), 1.25, 0.3, 2.3 if r.get("bridge") else 2.0).any()]
        if best is None or (jumps, -y0) < best[0]:
            best = (jumps, -y0), y, hit
    _, y, hit = best
    for i in hit:
        p0, p1 = q[i], q[i + 8]
        L = float(np.hypot(*(p1 - p0)))
        if L < 0.5:
            continue
        lo, hi = float(min(y[i:i + 9])), float(max(y[i:i + 9]))
        if hi - lo > 0.9:  # it falls off something here: nothing to cut by
            continue
        over = [v for u in have[i:i + 9] for v in u if v > hi + (3.5 if r.get("bridge") else 1.2)]
        top = min([hi + 4.4, *[v - 0.15 for v in over]])
        d = (p1 - p0) / L
        one = {"centre": [round(float(v), 3) for v in (p0 + p1) / 2], "along": [round(float(v), 5) for v in d]}
        boxes.append(one | {"half": [round(L / 2 + 0.4, 3), round(half, 3)], "y": [round(lo + 0.15, 2), round(top, 2)], "what": "upright", "way": r["id"]})
        if deck or r["class"].startswith(("motorway", "trunk")):  # on a deck and in a tube nothing else belongs over the lane, whatever its slope
            boxes.append(one | {"half": [round(L / 2 + 0.05, 3), round(half if r.get("bridge") else min(half, 2.0), 3)], "y": [round(hi + 0.12, 2), round(min(top, hi + (4.4 if r.get("bridge") else 2.4)), 2)], "what": "flat", "way": r["id"]})
            continue
        if any(hi + 0.28 < v < lo + 1.2 for u in have[i:i + 9] for v in u):
            boxes.append(one | {"half": [round(L / 2 + 0.05, 3), 1.3], "y": [round(hi + 0.12, 2), round(lo + 1.25, 2)], "what": "flat", "way": r["id"]})
by = defaultdict(int)
for b in boxes:
    by[b["way"], b["what"]] += 1
for k, v in sorted(by.items()):
    print("  ", *k, v, "boxes")


def clip(P, planes):
    """One triangle as barycentric corners against the box: (pieces outside, touched?)."""
    rest, out = [np.eye(3)[i] for i in range(3)], []
    for n, d in planes:
        o, k = [], []
        for i in range(len(rest)):
            p, r_ = rest[i], rest[(i + 1) % len(rest)]
            dp, dq = n @ (p @ P) - d, n @ (r_ @ P) - d
            (k if dp <= 0 else o).append(p)
            if (dp <= 0) != (dq <= 0):
                m = p + (r_ - p) * (dp / (dp - dq))
                k.append(m)
                o.append(m)
        out += [np.array([o[0], o[i], o[i + 1]]) for i in range(1, len(o) - 1)]
        rest = k
        if len(rest) < 3:
            return None  # the box does not reach it: leave the triangle whole
    return out


def cut(P, T, near):
    """Triangles T over points P: {triangle: list of 3 x 3 barycentric pieces that stay}."""
    done = {}
    A = P[T]
    lo, hi = A.min(1), A.max(1)
    wall = split(A)
    for b in near:
        cx, cz = b["centre"]
        u = np.array([b["along"][0], 0, b["along"][1]])
        v = np.array([-u[2], 0, u[0]])
        k0 = np.array([cx, 0, cz])
        planes = [(u, u @ k0 + b["half"][0]), (-u, -(u @ k0) + b["half"][0]), (v, v @ k0 + b["half"][1]), (-v, -(v @ k0) + b["half"][1]), (np.array([0, 1.0, 0]), b["y"][1]), (np.array([0, -1.0, 0]), -b["y"][0])]
        R = float(np.hypot(*b["half"]))
        ok = (hi[:, 0] > cx - R) & (lo[:, 0] < cx + R) & (hi[:, 2] > cz - R) & (lo[:, 2] < cz + R) & (hi[:, 1] > b["y"][0]) & (lo[:, 1] < b["y"][1]) & (wall if b["what"] == "upright" else ~wall)
        for t in np.flatnonzero(ok):
            keep, new = done.get(t, [np.eye(3)]), []
            hit_ = False
            for piece in keep:
                res = clip(piece @ A[t], planes)
                if res is None:
                    new.append(piece)
                else:
                    hit_ = True
                    new += [m @ piece for m in res]
            if hit_:
                done[t] = [m for m in new if np.linalg.norm(np.cross(*(np.diff(m @ A[t], axis=0)))) > 1e-5]
    return done


def rebuild(path, near):
    """bridges.glb with the boxes cut out; every attribute is carried over to the new corners."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, off = json.loads(b[20:20 + n]), 28 + n
    W = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}

    def read(i):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t, k = np.dtype({5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[q["componentType"]]), W[q["type"]]
        return np.ndarray((q["count"], k), t, b, off + v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or t.itemsize * k, t.itemsize)).copy()
    data, count = {}, 0
    for nd in doc["nodes"]:
        for p in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            P = read(p["attributes"]["POSITION"])
            T = read(p["indices"]).reshape(-1, 3).astype(int)
            done = cut(P.astype(float) * nd.get("scale", 1) + nd.get("translation", 0), T, near)
            if not done:
                continue
            count += len(done)
            keep, more, base = np.ones(len(T), bool), [], len(P)
            keep[list(done)] = False
            idx = []
            for t, ms in done.items():
                for m in ms:
                    more.append((t, m))
                    idx.append([base, base + 1, base + 2])
                    base += 3
            for i in p["attributes"].values():
                v = read(i)
                add = [m @ v[T[t]].astype(float) for t, m in more]
                add = np.concatenate(add) if add else np.zeros((0, v.shape[1]))
                data[i] = np.concatenate([v, (add if v.dtype.kind == "f" else np.rint(add)).astype(v.dtype)])
            t2 = np.concatenate([T[keep], np.array(idx, int).reshape(-1, 3)])
            data[p["indices"]] = t2.reshape(-1, 1).astype("<u4" if base > 65535 else "<u2")
    if not count:
        return 0
    out, views = bytearray(), []
    for i, q in enumerate(doc["accessors"]):
        v = data.get(i)
        v = read(i) if v is None else v
        old = doc["bufferViews"][q["bufferView"]]
        step = old.get("byteStride") or v.dtype.itemsize * v.shape[1]
        raw = np.zeros((len(v), step), "u1")
        raw[:, :v.dtype.itemsize * v.shape[1]] = np.frombuffer(v.tobytes(), "u1").reshape(len(v), -1)
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": raw.size} | {k: old[k] for k in ("target", "byteStride") if k in old})
        out += raw.tobytes() + b"\0" * (-raw.size % 4)
        q["bufferView"], q["count"] = i, len(v)
        q.pop("byteOffset", None)
        if i in data:
            q["componentType"] = {"<f4": 5126, "<u4": 5125, "<u2": 5123, "<i2": 5122, "|u1": 5121, "|i1": 5120}[v.dtype.str]
            if "min" in q:
                q["min"], q["max"] = v.min(0).tolist(), v.max(0).tolist()
    doc["bufferViews"], doc["buffers"] = views, [{"byteLength": len(out)}]
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(js) + len(out), len(js), 0x4E4F534A) + js + struct.pack("<II", len(out), 0x004E4942) + bytes(out))
    return count


if a.dry:
    sys.exit()
tiles = defaultdict(list)
for b in boxes:
    R = float(np.hypot(*b["half"]))
    for t in {f"{int((b['centre'][0] + i) // 500)}_{int((b['centre'][1] + j) // 500)}" for i in (-R, R) for j in (-R, R)} & w.tiles:
        tiles[t].append(b)
near_all = {t: [b for i in (-1, 0, 1) for j in (-1, 0, 1) for b in tiles.get(f"{int(t.split('_')[0]) + i}_{int(t.split('_')[1]) + j}", [])] for t in w.tiles}  # a house or deck of the next tile can reach over
own_folder.no_links(a.world, [p for t, bs in near_all.items() if bs for f in (f"tiles/{t}/buildings_col.bin", f"bridges/{t}/bridges.glb", f"bridges/{t}/edit.json") if (p := a.world / f).exists()])
for t, bs in sorted(near_all.items()):
    if not bs:
        continue
    f = a.world / "tiles" / t / "buildings_col.bin"
    solid = 0
    if f.exists() and f.stat().st_size > 8:
        nv, nt = (int(v) for v in np.fromfile(f, "<u4", 2))
        P = np.fromfile(f, "<f4", nv * 3, offset=8).reshape(-1, 3)
        T = np.fromfile(f, "<u4", nt * 3, offset=8 + 12 * nv).reshape(-1, 3).astype(int)
        done = cut(P.astype(float), T, bs)
        if done:
            solid = len(done)
            keep = np.ones(nt, bool)
            keep[list(done)] = False
            new = [m @ P[T[k]] for k, ms in done.items() for m in ms]
            V = np.concatenate([P, *new]).astype("<f4")
            I = np.concatenate([T[keep], np.arange(nv, len(V)).reshape(-1, 3)]).astype("<u4")
            f.write_bytes(struct.pack("<II", len(V), len(I)) + V.tobytes() + I.tobytes())
    g = a.world / "bridges" / t / "bridges.glb"
    seen = rebuild(g, bs) if g.exists() else 0
    e = a.world / "bridges" / t / "edit.json"
    if e.exists() and t in tiles:  # houses are cut by the game while drawing
        doc = json.loads(e.read_text())
        have_ = {json.dumps(x) for x in doc["carve"]}
        add = [x for b in tiles[t] if b["what"] == "upright" and json.dumps(x := {k: b[k] for k in ("centre", "along", "half", "y")}) not in have_]
        doc["carve"] += add
        e.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    if solid or seen:
        print(f"  {t}: cut {solid} solid and {seen} drawn triangles")
