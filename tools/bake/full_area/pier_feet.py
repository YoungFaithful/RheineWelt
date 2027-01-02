#!/usr/bin/env python3
"""Piers of bridges whose foot hangs over the ground.

decks.py ends a pier half a metre under the ground at its middle. On a slope, or where the ground went down in a later step, a corner of the
foot, or all of it, stands free in the air. Each such pier is listed with the height its foot has to reach (src/world/pier-feet.ts draws it
there). A pier: an upright piece of concrete, 1.2 to 2.3 m across and 2 m tall at least, with a level foot of four corners. Pieces that are
no plain box only count when they are less than a metre off the ground: others may hang there on purpose.

python3 pier_feet.py WORLD --out regions/de-0211-duesseldorf/content/pier-feet.json     (numpy)
"""
import argparse
import json
import math
import struct
from pathlib import Path

import numpy as np

TILE = 500
FREE, DEEP = 0.1, 0.3
TYPES = {5121: "<u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def concrete(path):
    """Triangles [n, 3, 3] of the concrete of a bridges.glb."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, start = json.loads(b[20:20 + n]), 28 + n

    def array(i, width):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        kind = np.dtype(TYPES[a["componentType"]])
        at = start + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.ndarray((a["count"], width), kind, b, at, (v.get("byteStride") or kind.itemsize * width, kind.itemsize))
    for node in doc["nodes"]:
        if "mesh" in node and node.get("extras", {}).get("kind") == "concrete":
            assert "translation" not in node and "scale" not in node
            for p in doc["meshes"][node["mesh"]]["primitives"]:
                yield array(p["attributes"]["POSITION"], 3).astype(float)[array(p["indices"], 1).reshape(-1, 3).astype(int)]


def pieces(tri):
    """The connected pieces of some triangles."""
    u, inv = np.unique(tri.reshape(-1, 3).round(2), axis=0, return_inverse=True)
    inv, p = inv.reshape(-1, 3), np.arange(len(u))
    while True:
        m, was = p[inv].min(1), p.copy()
        for c in range(3):
            np.minimum.at(p, inv[:, c], m)
        p = p[p]
        if (p == was).all():
            break
    of = p[inv[:, 0]]
    order = np.argsort(of, kind="stable")
    for k in np.split(order, np.flatnonzero(np.diff(of[order])) + 1):
        yield np.unique(tri[k].reshape(-1, 3).round(2), axis=0), len(k)


class Ground:
    def __init__(self, world):
        self.world, self.tiles = world, {}

    def at(self, x, z):
        t = (math.floor(x / TILE), math.floor(z / TILE))
        if t not in self.tiles:
            f = self.world / f"tiles/{t[0]}_{t[1]}/height.bin"
            h = np.fromfile(f, "<f4") if f.exists() else None
            self.tiles[t] = h if h is None else h.reshape(round(len(h) ** 0.5), -1)
        h = self.tiles[t]
        if h is None:
            return math.nan
        n = len(h) - 1
        u, w = (x / TILE - t[0]) * n, (z / TILE - t[1]) * n
        i, j = min(int(u), n - 1), min(int(w), n - 1)
        a, b = u - i, w - j
        return float(h[j, i] * (1 - a) * (1 - b) + h[j, i + 1] * a * (1 - b) + h[j + 1, i] * (1 - a) * b + h[j + 1, i + 1] * a * b)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("world", type=Path)
    a.add_argument("--out", type=Path, required=True)
    a = a.parse_args()
    ground, found, free = Ground(a.world), {}, []
    for f in sorted((a.world / "bridges").glob("*_*/bridges.glb")):
        for tri in concrete(f):
            for v, n in pieces(tri):
                lo, hi = v.min(0), v.max(0)
                foot = v[v[:, 1] < lo[1] + 0.05]
                if hi[1] - lo[1] < 2 or not 1.2 < math.hypot(hi[0] - lo[0], hi[2] - lo[2]) < 2.3 or len(foot) < 4:
                    continue
                g = [ground.at(x, z) for x, _, z in foot]
                off = lo[1] - min(g)
                if off > FREE and (off < 1 or (len(v), n) == (8, 12)):
                    free.append(off)
                    found.setdefault(f.parent.name, []).append([round(float(x), 2) for x in (*((lo + hi) / 2)[[0, 2]], lo[1], min(g) - DEEP)])
    text = ",\n".join(f'    "{t}": {json.dumps(rows)}' for t, rows in found.items())
    about = "Made by tools/bake/full_area/pier_feet.py. By tile: x and z of a pier, height of its foot as baked, height it has to reach."
    a.out.write_text(f'{{\n  "about": "{about}",\n  "tiles": {{\n{text}\n  }}\n}}\n')
    print(len(free), "piers in", len(found), "tiles; free by", sorted((round(float(x), 2) for x in free), reverse=True))


if __name__ == "__main__":
    main()
