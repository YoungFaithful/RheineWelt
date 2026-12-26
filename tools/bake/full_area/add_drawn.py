"""Adds triangles (n, 3, 3) to a tile's bridges.glb, as road asphalt or another of its kinds."""
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.path.append(str(Path(__file__).resolve().parents[2]))
import own_folder


def add_drawn(path, T, kind="road_asphalt"):
    own_folder.no_links(path.parents[2], [path])  # <world>/bridges/{tile}/bridges.glb
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, buf = json.loads(b[20:20 + n]), bytearray(b[28 + n:])
    buf = buf[:doc["buffers"][0]["byteLength"]]
    P = T.reshape(-1, 3).astype("<f4")
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    N = np.repeat(N / np.linalg.norm(N, axis=1)[:, None], 3, 0)
    N4 = np.zeros((len(P), 4), "i1")
    N4[:, :3] = np.rint(N * 127)
    M = np.zeros((len(P), 4), "u1")
    M[:, 1] = 255
    acc = []
    for raw, comp, shape, step, extra in ((P.tobytes(), 5126, "VEC3", 12, {"min": P.min(0).tolist(), "max": P.max(0).tolist()}), (N4.tobytes(), 5120, "VEC3", 4, {"normalized": True}),
                                         (P[:, [0, 2]].tobytes(), 5126, "VEC2", 8, {}), (M.tobytes(), 5121, "VEC2", 4, {"normalized": True}), (np.arange(len(P)).astype("<u4").tobytes(), 5125, "SCALAR", 0, {})):
        buf += b"\0" * (-len(buf) % 4)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(buf), "byteLength": len(raw), "target": 34962 if step else 34963} | ({"byteStride": step} if step else {}))
        buf += raw
        doc["accessors"].append({"bufferView": len(doc["bufferViews"]) - 1, "componentType": comp, "count": len(P), "type": shape} | extra)
        acc.append(len(doc["accessors"]) - 1)
    mat = next((i for i, x in enumerate(doc["materials"]) if x["name"] == kind), None)
    if mat is None:
        doc["materials"].append({"name": kind, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.95}})
        mat = len(doc["materials"]) - 1
    doc["meshes"].append({"name": f"{kind}_ramps", "primitives": [{"attributes": dict(zip(("POSITION", "NORMAL", "TEXCOORD_0", "TEXCOORD_1"), acc)), "indices": acc[4], "material": mat}]})
    doc["nodes"].append({"name": f"{kind}_ramps", "mesh": len(doc["meshes"]) - 1, "extras": {"kind": kind}})
    doc["scenes"][0]["nodes"].append(len(doc["nodes"]) - 1)
    buf += b"\0" * (-len(buf) % 4)
    doc["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<4sIIII", b"glTF", 2, 28 + len(js) + len(buf), len(js), 0x4E4F534A) + js + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf))
