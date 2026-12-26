# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "shapely>=2"]
# ///
"""Takes a deck that is none out of finished bridge files: at a large railway station the measured surface over the tracks is the
roof of the hall, so decks.py laid the tracks up there, on slabs and piers. The tracks on the ground are still in the street files,
only hidden below the false deck. Left out: its triangles in the picture and in the solids, and the outlines that hide the streets.
Reads a finished world and writes the changed files to a new folder, in the layout of a world, with a list of checksums.

  uv run tools/bake/full_area/station_deck.py --world <finished world> --out <new folder>
"""
import argparse
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Polygon
from shapely.ops import unary_union

sys.path.append(str(Path(__file__).resolve().parents[2]))
from own_folder import fresh

# Düsseldorf Hauptbahnhof: x, z round the tracks beside its platforms, and the lowest height that belongs to the deck
AREA = Polygon([(-5170, -7640), (-5080, -7410), (-5030, -7410), (-4900, -7540), (-4900, -7700), (-5060, -7800)])
GROUND = 40.6
TILES = ("-11_-16", "-11_-15", "-10_-16")
TYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read(doc, data, i):
    a = doc["accessors"][i]
    v = doc["bufferViews"][a["bufferView"]]
    t, k = np.dtype(TYPES[a["componentType"]]), WIDTH[a["type"]]
    return np.ndarray((a["count"], k), t, data, v.get("byteOffset", 0) + a.get("byteOffset", 0), (v.get("byteStride", 0) or t.itemsize * k, t.itemsize)).copy()


def false_ones(tri, deck):
    """Triangles of the deck: all corners in its outline, and not below the ground the tracks lie on."""
    inside = shapely.contains_xy(deck, tri[:, :, 0].ravel(), tri[:, :, 2].ravel()).reshape(-1, 3).all(1)
    return inside & (tri[:, :, 1].min(1) > GROUND)


def picture(src, dst, deck):
    raw = src.read_bytes()
    n = struct.unpack("<I", raw[12:16])[0]
    doc, data = json.loads(raw[20:20 + n]), raw[28 + n:]
    out, views, accessors, gone = bytearray(), [], [], 0

    def keep(array, old, target):
        a = {k: v for k, v in doc["accessors"][old].items() if k not in ("bufferView", "byteOffset", "count", "min", "max")}
        k, size = array.shape[1], array.dtype.itemsize
        # every point begins at a full four bytes, as the format wants it
        stride = -(-k * size // 4) * 4 if target == 34962 else k * size
        body = np.zeros((len(array), stride), "u1")
        body[:, :k * size] = np.ascontiguousarray(array).view("u1").reshape(len(array), k * size)
        while len(out) % 4:
            out.append(0)
        views.append({"buffer": 0, "byteOffset": len(out), "byteLength": body.size, "target": target, **({"byteStride": stride} if target == 34962 else {})})
        out.extend(body.tobytes())
        if "min" in doc["accessors"][old]:
            a |= {"min": array.min(0).tolist(), "max": array.max(0).tolist()}
        accessors.append(a | {"bufferView": len(views) - 1, "count": len(array)})
        return len(accessors) - 1

    nodes, meshes = [], []
    for node in doc["nodes"]:
        if "mesh" not in node:
            sys.exit(f"{src}: a node without a mesh, this tool does not know such files")
        scale, move = np.array(node.get("scale", [1, 1, 1])), np.array(node.get("translation", [0, 0, 0]))
        parts = []
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            at = {k: read(doc, data, i) for k, i in p["attributes"].items()}
            index = read(doc, data, p["indices"]).ravel().astype("u4").reshape(-1, 3)
            place = at["POSITION"].astype(float)
            if doc["accessors"][p["attributes"]["POSITION"]].get("normalized"):
                place /= np.iinfo(at["POSITION"].dtype).max
            bad = false_ones((place * scale + move)[index], deck)
            gone += int(bad.sum())
            index = index[~bad]
            if not len(index):
                continue
            used, fresh_index = np.unique(index, return_inverse=True)
            old = p["indices"]
            fresh_index = fresh_index.reshape(-1, 1).astype(TYPES[doc["accessors"][old]["componentType"]])
            parts.append(p | {"attributes": {k: keep(v[used], p["attributes"][k], 34962) for k, v in at.items()}, "indices": keep(fresh_index, old, 34963)})
        if parts:
            meshes.append(doc["meshes"][node["mesh"]] | {"primitives": parts})
            nodes.append(node | {"mesh": len(meshes) - 1})
    while len(out) % 4:
        out.append(0)
    doc |= {"nodes": nodes, "meshes": meshes, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(out)}]}
    doc["scenes"] = [doc.get("scenes", [{}])[0] | {"nodes": list(range(len(nodes)))}]
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    dst.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(head) + len(out)) + struct.pack("<II", len(head), 0x4E4F534A) + head + struct.pack("<II", len(out), 0x004E4942) + bytes(out))
    return gone


def solids(src, dst, deck):
    raw = src.read_bytes()
    n, k = struct.unpack("<II", raw[:8])
    v, i = np.frombuffer(raw, "<f4", n * 3, 8).reshape(-1, 3), np.frombuffer(raw, "<u4", k * 3, 8 + n * 12).reshape(-1, 3)
    bad = false_ones(v[i].astype(float), deck)
    used, index = np.unique(i[~bad], return_inverse=True)
    dst.write_bytes(struct.pack("<II", len(used), int((~bad).sum())) + v[used].astype("<f4").tobytes() + index.astype("<u4").tobytes() + raw[8 + n * 12 + k * 12:])
    return int(bad.sum())


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--world", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    o = p.parse_args()
    fresh(o.out, [o.world], "station_deck")
    edits = {t: json.loads((o.world / "bridges" / t / "edit.json").read_text()) for t in TILES}
    here = lambda ring: Polygon(ring).buffer(0).representative_point().within(AREA)
    # the slab, its railings and piers stand a little out of the outline that hides the street
    deck = unary_union([Polygon(h).buffer(0) for e in edits.values() for h in e["hideRoads"] if here(h)]).buffer(1.2)
    shapely.prepare(deck)
    sums = {}
    for t, e in edits.items():
        (o.out / "bridges" / t).mkdir(parents=True)
        (o.out / "tiles" / t).mkdir(parents=True)
        shown = [h for h in e["hideRoads"] if not here(h)]
        a = picture(o.world / "bridges" / t / "bridges.glb", o.out / "bridges" / t / "bridges.glb", deck)
        b = solids(o.world / "tiles" / t / "buildings_col.bin", o.out / "tiles" / t / "buildings_col.bin", deck)
        (o.out / "bridges" / t / "edit.json").write_text(json.dumps(e | {"hideRoads": shown}, separators=(",", ":")))
        print(f"{t}: {a} triangles of the picture, {b} solid ones, {len(e['hideRoads']) - len(shown)} outlines left out")
        for f in (f"bridges/{t}/bridges.glb", f"bridges/{t}/edit.json", f"tiles/{t}/buildings_col.bin"):
            sha = lambda q: hashlib.sha256(q.read_bytes()).hexdigest()
            sums[f] = {"replaces": sha(o.world / f), "sha256": sha(o.out / f), "bytes": (o.out / f).stat().st_size}
    (o.out / "files.json").write_text(json.dumps(sums, indent=1))


if __name__ == "__main__":
    main()
