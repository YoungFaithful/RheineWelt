# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy"]
# ///
"""Small repairs in a finished world, written as changed files into an addition folder; the world is only read.

  uv run tidy.py WORLD ADDITION

- trees that stand on bare paving in the aerial photo leave trees.bin
- on the lid of the tunnel at Jan-Wellem-Platz every triangle has the material of its middle point: single specks of gravel and
  slabs that are surrounded by grass become grass
ADDITION has a manifest.json (merged before by on_newer_world.py); the sizes and counts in it are brought up to date, FILES.txt too."""
import hashlib
import json
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

W, D = map(Path, sys.argv[1:3])
TREE = np.dtype([("x", "<u2"), ("z", "<u2"), ("y", "<f4"), ("h", "<u2"), ("r", "<u2"), ("kind", "u1"), ("species", "u1"), ("flags", "u1"), ("seed", "u1")])
GONE = {"-14_-17": [(-6587.2, -8292.8), (-6587.8, -8299.2)]}  # Marktplatz
LID = "-12_-18"


def src(rel):
    return (D / rel if (D / rel).exists() else W / rel).read_bytes()


def put(rel, data):
    (D / rel).parent.mkdir(parents=True, exist_ok=True)
    (D / rel).write_bytes(data)


man = json.loads((D / "manifest.json").read_text())
tiles = {t["id"]: t for t in man["tiles"]}
for tid, spots in GONE.items():
    b = src(f"tiles/{tid}/trees.bin")
    a = np.frombuffer(b, TREE, -1, 4)
    P = np.column_stack([a["x"] / 100 + tiles[tid]["x0"], a["z"] / 100 + tiles[tid]["z0"]])
    k = np.ones(len(a), bool)
    for s in spots:
        d = np.hypot(*(P - s).T)
        assert d.min() < .2, s
        k[d.argmin()] = False
    new = struct.pack("<I", int(k.sum())) + a[k].tobytes()
    put(f"tiles/{tid}/trees.bin", new)
    data = json.loads(src(f"tiles/{tid}/data.json"))
    assert data["trees"] == len(a)
    data["trees"] = int(k.sum())
    put(f"tiles/{tid}/data.json", (s := json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()))
    tiles[tid]["files"] |= {"trees.bin": len(new), "data.json": len(s)}
    tiles[tid]["counts"]["trees"] = int(k.sum())
    print(tid, "trees", len(a), "->", int(k.sum()))

rel = f"bridges/{LID}/bridges.glb"
b = src(rel)
n = struct.unpack("<I", b[12:16])[0]
g, body = json.loads(b[20:20 + n]), bytearray(b[28 + n:])
KIND = {5126: "<f4", 5120: "<i1", 5121: "<u1", 5122: "<i2", 5123: "<u2", 5125: "<u4"}
WIDE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read(i):
    a = g["accessors"][i]
    v = g["bufferViews"][a["bufferView"]]
    t, w = np.dtype(KIND[a["componentType"]]), WIDE[a["type"]]
    return np.ndarray((a["count"], w), t, bytes(body), v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", t.itemsize * w), t.itemsize)).copy()


def write(i, arr):
    """New data of an accessor at the end of the buffer."""
    a = g["accessors"][i]
    old = g["bufferViews"][a["bufferView"]]
    stride = old.get("byteStride", arr.dtype.itemsize * arr.shape[1])
    raw = np.zeros((len(arr), stride), "u1")
    raw[:, :arr.dtype.itemsize * arr.shape[1]] = np.frombuffer(arr.tobytes(), "u1").reshape(len(arr), -1)
    body.extend(b"\0" * (-len(body) % 4))
    g["bufferViews"].append({k: v for k, v in old.items() if k in ("buffer", "target", "byteStride")} | {"byteOffset": len(body), "byteLength": raw.size})
    body.extend(raw.tobytes())
    a |= {"bufferView": len(g["bufferViews"]) - 1, "count": len(arr)}
    a.pop("byteOffset", None)


parts = {}
for nd in g["nodes"]:
    if "mesh" in nd and nd["name"].rsplit("_", 1)[0] in ("path_gravel", "pave_slabs", "verge_grass", "drive_asphalt", "path_asphalt", "path_paving", "road_asphalt"):
        assert not {"scale", "rotation", "translation", "matrix"} & set(nd)
        p = g["meshes"][nd["mesh"]]["primitives"][0]
        parts[nd["name"]] = (p, read(p["attributes"]["POSITION"]).astype(float), read(p["indices"]).reshape(-1, 3))
flat, edge = [], defaultdict(list)
for name, (_p, P, I) in parts.items():
    for i, q in enumerate(P[I]):
        c = np.cross(q[1] - q[0], q[2] - q[0])
        area = np.linalg.norm(c) / 2
        if area > .01 and c[1] > 1.7 * area:
            for u in range(3):
                edge[frozenset(tuple(np.round(q[v] * 50).astype(int)) for v in (u, (u + 1) % 3))].append(len(flat))
            flat.append((name.rsplit("_", 1)[0], name, i, area))
near = defaultdict(set)
for e in edge.values():
    for x in e:
        near[x] |= set(e) - {x}
move, seen = defaultdict(list), set()
for k, (kind, *_r) in enumerate(flat):
    if k in seen or kind not in ("path_gravel", "pave_slabs"):
        continue
    comp = [k]
    seen.add(k)
    for x in comp:
        for y in near[x]:
            if y not in seen and flat[y][0] == kind:
                seen.add(y)
                comp.append(y)
    around = [flat[y][0] for x in comp for y in near[x] if flat[y][0] != kind]
    if len(around) >= 2 and set(around) == {"verge_grass"} and sum(flat[x][3] for x in comp) < (20 if kind == "path_gravel" else 4.5):
        for x in comp:
            move[flat[x][1]].append(flat[x][2])
for name, tri in move.items():
    p, _P, I = parts[name]
    q, _Q, J = parts["verge_grass_" + name.rsplit("_", 1)[1]]
    assert set(p["attributes"]) == set(q["attributes"])
    use, inv = np.unique(I[tri], return_inverse=True)
    n0 = g["accessors"][q["attributes"]["POSITION"]]["count"]
    # texture coordinates run with the place: the same rule as the grass already there
    qp, qt = read(q["attributes"]["POSITION"]).astype(float), read(q["attributes"]["TEXCOORD_0"])
    rows = np.column_stack([qp[:, [0, 2]], np.ones(len(qp))])
    fit, *_r = np.linalg.lstsq(rows, qt.astype(float), rcond=None)
    off = np.abs(rows @ fit - qt).max()
    pp = read(p["attributes"]["POSITION"]).astype(float)[use]
    print(name, len(tri), "triangles to grass; texture rule off by", round(float(off), 3), qt.dtype)
    for key, i in q["attributes"].items():
        new = read(p["attributes"][key])[use]
        if key == "TEXCOORD_0" and off < .05:
            new = (np.column_stack([pp[:, [0, 2]], np.ones(len(pp))]) @ fit).astype(new.dtype)
        all_ = np.vstack([read(i), new.astype(read(i).dtype)])
        write(i, all_)
        if key == "POSITION":
            g["accessors"][i] |= {"min": all_.min(0).tolist(), "max": all_.max(0).tolist()}
    J = np.vstack([J, inv.reshape(-1, 3) + n0])
    t = read(q["indices"]).dtype
    assert J.max() < np.iinfo(t).max
    write(q["indices"], J.reshape(-1, 1).astype(t))
    parts["verge_grass_" + name.rsplit("_", 1)[1]] = (q, _Q, J)
    left = np.delete(I, tri, 0)
    write(p["indices"], left.reshape(-1, 1).astype(read(p["indices"]).dtype))
    for a in (p["indices"], q["indices"]):
        for m in ("min", "max"):
            g["accessors"][a].pop(m, None)
body.extend(b"\0" * (-len(body) % 4))
g["buffers"][0]["byteLength"] = len(body)
js = json.dumps(g, separators=(",", ":")).encode()
js += b" " * (-len(js) % 4)
out = struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(body)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(body), b"BIN\0") + bytes(body)
put(rel, out)
print(rel, len(b), "->", len(out))
if "bytes" in man["bridges"]:
    base = {f.relative_to(W) for f in (W / "bridges").rglob("*") if f.is_file()}
    assert sum((W / f).stat().st_size for f in base) == man["bridges"]["bytes"], "bridges.bytes does not state the size of its files"
    man["bridges"]["bytes"] += len(out) - len(b)
(D / "manifest.json").write_text(json.dumps(man, separators=(",", ":"), ensure_ascii=False))
md = lambda f: hashlib.md5(f.read_bytes()).hexdigest() if f.exists() else "new"  # noqa: E731
L = [f for f in sorted(D.rglob("*")) if f.is_file() and f.name != "FILES.txt"]
(D / "FILES.txt").write_text("file\tbytes\tmd5\tmd5 of the file it replaces\n" + "".join(f"{(r := f.relative_to(D))}\t{f.stat().st_size}\t{md(f)}\t{md(W / r)}\n" for f in L))
print(len(L), "files", round(sum(f.stat().st_size for f in L) / 1e6, 1), "MB")
