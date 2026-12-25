"""Decks that end inside a lane: the side of the deck (paving, edge line, kerb, railing, underside, solid) is drawn out to the road's edge.

    uv run --python 3.12 --with numpy tools/bake/full_area/deck_width.py --world <world, only read> --out <new folder>

Vertices only move sideways; nothing is added or taken away. Writes the changed files in world paths and FILES.txt
(path, bytes, md5, md5 of the file it replaces).
"""
import argparse, hashlib, json, struct
from pathlib import Path

import numpy as np

# ways in driving direction, tiles, side (-1 left), metres, from this offset (standing still) to that one (full way), not beyond, along the ways: full until, back to nothing at
DECKS = [("A 46: 3 lanes on a deck drawn for 2", ("w154653057", "w372549311"), ("-14_-6", "-14_-7"), -1, 1.75, (2.6, 3.4), 6.6, (342, 385))]

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
a = ap.parse_args()
a.out.mkdir(parents=True)
files = {}


def read(rel):
    if rel not in files:
        files[rel] = bytearray((a.world / rel).read_bytes())
    return files[rel]


for name, ways, tiles, side, metres, (still, full), reach, (end, none) in DECKS:
    line = []
    for way in ways:
        for t in tiles:
            for r in json.loads((a.world / "tiles" / t / "data.json").read_text())["roads"]:
                if r["id"] == way:
                    line += np.reshape(r["line"], (-1, 2)).tolist()
    line = np.array(line)
    line = line[np.r_[True, np.hypot(*np.diff(line, axis=0).T) > 0.01]]
    turn = np.diff(line, axis=0)
    assert ((turn[1:] * turn[:-1]).sum(1) > 0).all(), "the ways do not follow each other"

    def shift(p):
        """How far each point (x, z) moves, as (dx, dz)."""
        best, move, along = np.full(len(p), 1e9), np.zeros((len(p), 2)), 0.0
        for i, (u, v) in enumerate(zip(line, line[1:])):
            l = np.hypot(*(v - u))
            e = (v - u) / l
            n = np.array([-e[1], e[0]]) * side
            s = (p - u) @ e
            d = np.hypot(*(p - u - np.clip(s, 0 if i else -15, l)[:, None] * e).T)
            o = (p - u) @ n
            w = np.clip((o - still) / (full - still), 0, 1) * (o < reach) * np.clip((none - along - s) / (none - end), 0, 1)
            w = w * (s > -15)
            m = d < best
            best[m], move[m] = d[m], (metres * w[:, None] * n)[m]
            along += l
        return move

    moved = {}
    for t in tiles:
        rel = f"tiles/{t}/buildings_col.bin"
        b = read(rel)
        views = [(rel, np.ndarray((struct.unpack_from("<I", b)[0], 3), "<f4", b, 8))]
        rel = f"bridges/{t}/bridges.glb"
        b = read(rel)
        n = struct.unpack_from("<I", b, 12)[0]
        doc = json.loads(bytes(b[20 : 20 + n]))
        for nd in doc["nodes"]:
            if "mesh" not in nd:
                continue
            assert not any(k in nd for k in ("translation", "scale", "rotation", "matrix")), nd
            for q in doc["meshes"][nd["mesh"]]["primitives"]:
                c = doc["accessors"][q["attributes"]["POSITION"]]
                v = doc["bufferViews"][c["bufferView"]]
                views.append((rel, np.ndarray((c["count"], 3), "<f4", b, 28 + n + v.get("byteOffset", 0) + c.get("byteOffset", 0), (v.get("byteStride", 12), 4))))
        for rel, P in views:
            d = shift(P[:, [0, 2]].astype(float))
            P[:, 0] += d[:, 0]
            P[:, 2] += d[:, 1]
            moved[rel] = moved.get(rel, 0) + int((np.abs(d).max(1) > 0.001).sum())
    print(name, moved)

rows = []
for rel, b in sorted(files.items()):
    old = (a.world / rel).read_bytes()
    if bytes(b) == old:
        continue
    f = a.out / rel
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(b)
    rows.append("\t".join((rel, str(len(b)), hashlib.md5(b).hexdigest(), hashlib.md5(old).hexdigest())))
(a.out / "FILES.txt").write_text("\n".join(rows) + "\n")
print("\n".join(rows))
