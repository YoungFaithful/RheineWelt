# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "pillow"]
# ///
"""River bridges with free spans: an addition for a world clone, made from the world's own files (no bake inputs needed).

decks.py gives every deck a row of slim piers each 24 m and the ground bake paints the bridge's road onto the ground
below it. Over the Rhine that leaves a row of columns standing in the river and a strip of asphalt lying on the water,
which also stops boats and swimmers. For the squares given, this tool

  1. turns the ground under a deck back into water (tiles/<t>/surface.png): pixels of a road or rail class that lie under
     a deck high above the river, at the river's own level, between water on both sides;
  2. takes the slim piers that stand in that water out of bridges/<t>/bridges.glb (drawn) and tiles/<t>/buildings_col.bin
     (solid). Abutments, walls, pylons and everything on the banks stay.

  uv run tools/bake/full_area/river_spans.py --world <world> --out <addition> --tiles -14_-18,-15_-16

Writes the changed files, manifest.json (sizes renewed) and FILES.txt (file, bytes, md5, md5 of the file it replaces)
into <addition>; report.json says what was done per square. Never writes into the world.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

WATER, ROADISH = 8, (0, 1, 2, 10)  # surface classes: water; unknown, asphalt, paved, ballast
DECK = ("road_", "path_", "pave_", "ballast", "sleeper", "soffit", "drive_")
HIGH = 6.0  # a deck this far above the river counts as a river bridge
SHALLOW = 0.8  # ground this close to the river's level is river bed, not bank


def md5(b):
    return hashlib.md5(b).hexdigest()


class Glb:
    """A .glb read and written by hand: only the corner lists of chosen meshes are shortened."""

    def __init__(self, raw):
        n = struct.unpack_from("<I", raw, 12)[0]
        self.json = json.loads(raw[20 : 20 + n])
        self.bin = bytearray(raw[20 + n + 8 :])

    def view(self, i):
        a = self.json["accessors"][i]
        v = self.json["bufferViews"][a["bufferView"]]
        dt = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "<u1"}[a["componentType"]]
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        size = np.dtype(dt).itemsize * n
        off = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        if v.get("byteStride", size) != size:
            raise SystemExit("interleaved buffers are not handled")
        return a, dt, n, off

    def read(self, i):
        a, dt, n, off = self.view(i)
        return np.frombuffer(self.bin, dt, a["count"] * n, off).reshape(a["count"], n)

    def parts(self):
        for node in self.json["nodes"]:
            if "mesh" not in node:
                continue
            for p in self.json["meshes"][node["mesh"]]["primitives"]:
                if "indices" in p:
                    yield node.get("name", ""), (node.get("extras") or {}).get("kind", ""), p

    def keep(self, p, mask):
        """Keeps the triangles of a primitive where mask is true."""
        a, dt, _, off = self.view(p["indices"])
        tri = self.read(p["indices"]).reshape(-1, 3)[mask]
        raw = tri.astype(dt).tobytes()
        self.bin[off : off + len(raw)] = raw
        a["count"] = int(tri.size)

    def bytes(self):
        j = json.dumps(self.json, separators=(",", ":")).encode()
        j += b" " * (-len(j) % 4)
        b = bytes(self.bin) + b"\0" * (-len(self.bin) % 4)
        return struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(b)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(b), 0x004E4942) + b


def components(pos, tri):
    """Label of the connected piece each triangle belongs to; corners at the same place (1 mm) count as one."""
    _, inv = np.unique(np.round(pos, 3), axis=0, return_inverse=True)
    t = inv.reshape(-1)[tri]
    parent = np.arange(inv.max() + 1)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in t:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra
        parent[find(rc)] = ra
    return np.array([find(a) for a in t[:, 0]])


def slim_piers(pos, tri):
    """Pieces shaped like the piers of decks.py: an upright box up to 1.3 m by 1 m, at least 2.5 m tall. Yields (triangle mask, centre x, centre z)."""
    if not len(tri):
        return
    label = components(pos, tri)
    for l in np.unique(label):
        m = label == l
        if not 8 <= m.sum() <= 12:
            continue
        q = np.unique(np.round(pos[tri[m]].reshape(-1, 3), 3), axis=0)
        if len(q) != 8 or np.ptp(q[:, 1]) < 2.5 or len(np.unique(np.round(q[:, 1], 2))) > 8:
            continue
        # the footprint's own sides, whatever way the box is turned
        low = q[np.argsort(q[:, 1])[:4]][:, [0, 2]]
        d = np.sort(np.hypot(*(low[:, None] - low[None]).transpose(2, 0, 1))[np.triu_indices(4, 1)])
        if d[1] > 1.05 or d[3] > 1.35 or d[5] > 1.75:  # two short sides, two long ones, two diagonals
            continue
        yield m, float(q[:, 0].mean()), float(q[:, 2].mean())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--tiles", required=True, help="squares, comma separated")
    a = ap.parse_args()
    man = json.loads((a.world / "manifest.json").read_text())
    size, n = man["tileSize"], man["samples"]
    by = {t["id"]: t for t in man["tiles"]}
    changed, report = {}, {}

    def surface(tid):
        f = a.world / "tiles" / tid / "surface.png"
        return np.array(Image.open(f)) if f.exists() else None

    for tid in a.tiles.split(","):
        ix, iz = (int(v) for v in tid.split("_"))
        x0, z0 = ix * size, iz * size
        rep = report[tid] = {}
        own = surface(tid)
        px = own.shape[0]
        cell = size / px
        # the square with its eight neighbours, so that the river does not end at the square's edge
        mosaic = np.full((3 * px, 3 * px), 255, np.uint8)
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                s = surface(f"{ix + di}_{iz + dj}")
                if s is not None and s.shape == own.shape:
                    mosaic[(dj + 1) * px : (dj + 2) * px, (di + 1) * px : (di + 2) * px] = s
        water = mosaic == WATER
        if not water[px : 2 * px, px : 2 * px].any():
            rep["skipped"] = "no water in this square"
            continue
        height = np.frombuffer((a.world / "tiles" / tid / "height.bin").read_bytes(), "<f4").reshape(n, n)
        up = ndimage.zoom(height, px / n, order=1, grid_mode=True, mode="nearest")
        level = float(np.median(up[own == WATER]))
        between = ndimage.binary_closing(water, ndimage.generate_binary_structure(2, 1), iterations=int(45 / cell))[px : 2 * px, px : 2 * px]

        def cells(x, z):
            return np.clip(((np.asarray(z) - z0) / cell).astype(int), 0, px - 1), np.clip(((np.asarray(x) - x0) / cell).astype(int), 0, px - 1)

        glb = Glb((a.world / "bridges" / tid / "bridges.glb").read_bytes())
        deck = np.zeros((px, px), bool)
        for name, kind, p in glb.parts():
            if not kind.startswith(DECK):
                continue
            pos = glb.read(p["attributes"]["POSITION"])
            tri = glb.read(p["indices"]).reshape(-1, 3)
            t = pos[tri]
            t = t[t[:, :, 1].mean(1) > level + HIGH]
            # every triangle's corners, middle and edge middles: decks are sampled every metre, so that covers them
            pts = np.concatenate([t.reshape(-1, 3), t.mean(1), (t + np.roll(t, 1, 1)).reshape(-1, 3) / 2])
            pts = pts[(pts[:, 0] >= x0) & (pts[:, 0] < x0 + size) & (pts[:, 2] >= z0) & (pts[:, 2] < z0 + size)]
            deck[cells(pts[:, 0], pts[:, 2])] = True
        deck = ndimage.binary_closing(np.pad(deck, 8), iterations=4)[8:-8, 8:-8]
        deck = ndimage.binary_dilation(deck, iterations=int(3 / cell))
        strip = deck & between & np.isin(own, ROADISH) & (up <= level + SHALLOW)
        rep.update(riverLevel=round(level, 2), pixelsUnderHighDecks=int(deck.sum()), groundTurnedToWater=int(strip.sum()), squareMetres=round(float(strip.sum()) * cell * cell))
        new = own.copy()
        new[strip] = WATER
        wet = new == WATER
        if strip.any():
            import io
            buf = io.BytesIO()
            Image.fromarray(new).save(buf, "PNG", optimize=True)
            changed[f"tiles/{tid}/surface.png"] = buf.getvalue()

        # ---- piers
        gone = []
        touched = False
        for name, kind, p in glb.parts():
            if not kind.startswith("concrete"):
                continue
            pos = glb.read(p["attributes"]["POSITION"])
            tri = glb.read(p["indices"]).reshape(-1, 3)
            keep = np.ones(len(tri), bool)
            for m, cx, cz in slim_piers(pos, tri):
                if x0 <= cx < x0 + size and z0 <= cz < z0 + size and wet[cells(cx, cz)]:
                    keep &= ~m
                    gone.append([round(cx, 1), round(cz, 1)])
            if not keep.all():
                glb.keep(p, keep)
                touched = True
        if touched:
            changed[f"bridges/{tid}/bridges.glb"] = glb.bytes()
        rep["piersOutOfThePicture"] = gone
        raw = (a.world / "tiles" / tid / "buildings_col.bin").read_bytes()
        nv, nt = struct.unpack_from("<II", raw)
        pos = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
        tri = np.frombuffer(raw, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3)
        keep = np.ones(nt, bool)
        solid = []
        for m, cx, cz in slim_piers(pos, tri):
            if x0 <= cx < x0 + size and z0 <= cz < z0 + size and wet[cells(cx, cz)]:
                keep &= ~m
                solid.append([round(cx, 1), round(cz, 1)])
        if not keep.all():
            t = tri[keep]
            changed[f"tiles/{tid}/buildings_col.bin"] = struct.pack("<II", nv, len(t)) + pos.tobytes() + t.astype("<u4").tobytes()
        rep["piersOutOfThePhysics"] = solid

    # ---- the addition
    for f, b in changed.items():
        tid, name = f.split("/")[1], f.split("/")[2]
        if f.startswith("tiles/"):
            by[tid]["files"][name] = len(b)
    if any(f.startswith("bridges/") for f in changed):
        d = man["bridges"]
        d["bytes"] += sum(len(b) - (a.world / f).stat().st_size for f, b in changed.items() if f.startswith("bridges/"))
    if changed:
        changed["manifest.json"] = json.dumps(man, separators=(",", ":")).encode()
    a.out.mkdir(parents=True, exist_ok=True)
    lines = ["file\tbytes\tmd5\tmd5 of the file it replaces"]
    for f, b in sorted(changed.items()):
        (a.out / f).parent.mkdir(parents=True, exist_ok=True)
        (a.out / f).write_bytes(b)
        lines.append(f"{f}\t{len(b)}\t{md5(b)}\t{md5((a.world / f).read_bytes())}")
    (a.out / "FILES.txt").write_text("\n".join(lines) + "\n")
    (a.out / "report.json").write_text(json.dumps(report, indent=1))
    for tid, r in report.items():
        print(tid, json.dumps({k: (v if not isinstance(v, list) else len(v)) for k, v in r.items()}))


if __name__ == "__main__":
    main()
