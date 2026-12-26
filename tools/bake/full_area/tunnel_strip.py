# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2"]
# ///
"""Takes away the strip of wall that was left standing in the lower Rheinufertunnel, 2.1 m to the right of its middle.

The cross wall of the slip road's tube is cut open where the lower tube runs through, but its last 9 cm still reached down to
the floor, drawn and solid: a car that keeps right stopped there. Its foot goes up to the lower edge of the wall beside it.

    uv run tools/bake/full_area/tunnel_strip.py --world <world> --out <new folder for the addition>

The world is only read. Writes the changed files in the world's paths and FILES.txt (file, bytes, md5, md5 of the file it replaces).
No size, road or height changes: manifest.json and far/ stay as they are.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

# square, foot of the strip now (x, y, z), its top, the height the foot goes to
STRIPS = [("-14_-17", [(-6701.841, 22.340, -8212.750), (-6701.808, 22.342, -8212.833)], 36.0, 27.14)]


def lift(v, ix, foot, top, to):
    """Raises the feet of the strip's triangles in place; answers with how many vertices moved."""
    tri = v[ix]
    at = np.stack([np.abs(tri - np.array(f)).max(2) < 0.006 for f in foot]).any(0)
    mine = at.any(1) & (tri[:, :, 1].max(1) > top)
    move = np.unique(ix[mine][at[mine]])
    shared = np.isin(ix[~mine], move).any()
    assert not shared, "another triangle uses the same vertex"
    v[move, 1] = to
    return int(mine.sum()), len(move)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--world", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a = a.parse_args()
    a.out.mkdir(parents=True, exist_ok=False)
    lines = []

    def put(rel, data):
        old = (a.world / rel).read_bytes()
        assert len(old) == len(data) and old != data, rel
        (a.out / rel).parent.mkdir(parents=True, exist_ok=True)
        (a.out / rel).write_bytes(data)
        lines.append(f"{rel}\t{len(data)}\t{hashlib.md5(data).hexdigest()}\t{hashlib.md5(old).hexdigest()}\n")

    for name, foot, top, to in STRIPS:
        rel = f"tiles/{name}/buildings_col.bin"
        raw = bytearray((a.world / rel).read_bytes())
        nv, nt = struct.unpack_from("<2I", raw, 0)
        v = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
        done = lift(v, np.frombuffer(raw, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3), foot, top, to)
        assert done[0] == 2, f"{rel}: {done[0]} triangles, not the strip's 2; is it cured already?"
        put(rel, bytes(raw))

        rel, seen = f"bridges/{name}/bridges.glb", 0
        raw = bytearray((a.world / rel).read_bytes())
        n = struct.unpack_from("<I", raw, 12)[0]
        doc = json.loads(raw[20 : 20 + n])

        def values(i, kind):
            c = doc["accessors"][i]
            w = doc["bufferViews"][c["bufferView"]]
            t = {5123: "<u2", 5125: "<u4", 5126: "<f4"}[c["componentType"]]
            assert w.get("byteStride", 12) == 12 or kind == 1
            return np.frombuffer(raw, t, c["count"] * kind, 28 + n + w.get("byteOffset", 0) + c.get("byteOffset", 0))

        for node in doc["nodes"]:
            if node["name"].startswith("concrete_"):
                for p in doc["meshes"][node["mesh"]]["primitives"]:
                    seen += lift(values(p["attributes"]["POSITION"], 3).reshape(-1, 3), values(p["indices"], 1).reshape(-1, 3), foot, top, to)[0]
        assert seen == 2, f"{rel}: {seen} triangles, not the strip's 2"
        put(rel, bytes(raw))
    (a.out / "FILES.txt").write_text("".join(sorted(lines)))
    print("".join(sorted(lines)), end="")


main()
