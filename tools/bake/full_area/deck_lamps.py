# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2"]
# ///
"""Lamp masts along the carriageways of high bridges: an addition for a world clone, made from the world's own files.

The street kit sets no lamps on bridges, so the decks of the Rhine bridges are bare. For the ways given, this tool
sets a mast every --every metres at the outer edge of the deck on the right of each carriageway (ways are one-way
there; a two-way way gets both sides): a slim steel mast with an arm over the road and a lamp head.

  uv run tools/bake/full_area/deck_lamps.py --world <world> --out <addition> \
      --tiles=-14_-18,-15_-18,-15_-16,-15_-17 --ways w142750745,w369744127,w4532363,w49010919

Drawn: two new parts in bridges/<t>/bridges.glb, kind steel_rail (mast, arm) and kind tunnel_lamp (head; that kind
glows by itself). A mast stands 20 cm inside the outer edge of the deck's own surface and edge beam, never on a lane
or track, and only where the deck is at least 6 m above the ground. Drawn only, unless --solid is given: then each
mast with no lane within --clear metres also goes as a box into tiles/<t>/buildings_col.bin. Nothing lights the road
at night by this: it is geometry only.

Writes the changed files, manifest.json (sizes renewed) and FILES.txt (file, bytes, md5, md5 of the file it replaces)
into <addition>; report.json lists every mast. Never writes into the world.
"""
import argparse
import hashlib
import json
import struct
from pathlib import Path

import numpy as np

SURFACE = ("road_", "path_", "pave_", "drive_", "verge_", "ballast", "sleeper", "concrete")  # concrete: the edge beam the railing stands on
LANE = ("road_", "drive_", "ballast", "sleeper")
CELL = 0.25
MAST, TALL, ARM = 0.08, 9.0, 2.2  # half width, height, arm length (m)


def md5(b):
    return hashlib.md5(b).hexdigest()


class Glb:
    def __init__(self, raw):
        n = struct.unpack_from("<I", raw, 12)[0]
        self.json = json.loads(raw[20 : 20 + n])
        self.bin = bytearray(raw[20 + n + 8 :])

    def read(self, i):
        a = self.json["accessors"][i]
        v = self.json["bufferViews"][a["bufferView"]]
        dt = {5126: "<f4", 5125: "<u4", 5123: "<u2"}[a["componentType"]]
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
        return np.frombuffer(self.bin, dt, a["count"] * n, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(a["count"], n).copy()  # a copy: the buffer grows later

    def parts(self):
        for node in self.json["nodes"]:
            if "mesh" in node:
                for p in self.json["meshes"][node["mesh"]]["primitives"]:
                    yield (node.get("extras") or {}).get("kind", ""), p

    def _view(self, data, target, stride=None):
        self.bin += b"\0" * (-len(self.bin) % 4)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data), "target": target}
        if stride:
            v["byteStride"] = stride
        self.bin += data
        self.json["bufferViews"].append(v)
        return len(self.json["bufferViews"]) - 1

    def _accessor(self, **a):
        self.json["accessors"].append(a)
        return len(self.json["accessors"]) - 1

    def add(self, name, kind, pos, nor, tri):
        """A new part: corners (n,3), their normals (n,3), triangles (m,3)."""
        pos = np.asarray(pos, "<f4")
        n = len(pos)
        nq = np.zeros((n, 4), "i1")
        nq[:, :3] = np.round(np.asarray(nor) * 127)
        uv1 = np.zeros((n, 4), "u1")
        uv1[:, 1] = 255  # no dirt, full opacity, as on the railings
        big = n > 65535
        idx = np.asarray(tri, "<u4" if big else "<u2").reshape(-1)
        att = {
            "POSITION": self._accessor(bufferView=self._view(pos.tobytes(), 34962, 12), componentType=5126, count=n, type="VEC3", min=pos.min(0).tolist(), max=pos.max(0).tolist()),
            "NORMAL": self._accessor(bufferView=self._view(nq.tobytes(), 34962, 4), componentType=5120, count=n, type="VEC3", normalized=True),
            "TEXCOORD_0": self._accessor(bufferView=self._view(np.zeros((n, 2), "<f4").tobytes(), 34962, 8), componentType=5126, count=n, type="VEC2"),
            "TEXCOORD_1": self._accessor(bufferView=self._view(uv1.tobytes(), 34962, 4), componentType=5121, count=n, type="VEC2", normalized=True),
        }
        prim = {"attributes": att, "indices": self._accessor(bufferView=self._view(idx.tobytes(), 34963), componentType=5125 if big else 5123, count=int(idx.size), type="SCALAR")}
        names = [m.get("name") for m in self.json["materials"]]
        if kind not in names:
            self.json["materials"].append({"name": kind, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.6}})
            names.append(kind)
        prim["material"] = names.index(kind)
        self.json["meshes"].append({"name": name, "primitives": [prim]})
        self.json["nodes"].append({"name": name, "mesh": len(self.json["meshes"]) - 1, "extras": {"kind": kind}})
        self.json["scenes"][self.json.get("scene", 0)]["nodes"].append(len(self.json["nodes"]) - 1)

    def bytes(self):
        self.bin += b"\0" * (-len(self.bin) % 4)
        self.json["buffers"][0]["byteLength"] = len(self.bin)
        j = json.dumps(self.json, separators=(",", ":")).encode()
        j += b" " * (-len(j) % 4)
        return struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(self.bin)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)


def box(c, ax, ay, az, h):
    """A box round centre c with half sizes h along the unit axes ax, ay, az: 24 corners, their normals, 12 triangles."""
    c, A, h = np.asarray(c, float), [np.asarray(ax, float), np.asarray(ay, float), np.asarray(az, float)], list(h)
    pos, nor, tri = [], [], []
    for i in range(3):
        j, k = (i + 1) % 3, (i + 2) % 3
        for s in (1, -1):
            b = len(pos)
            for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                pos.append(c + A[i] * h[i] * s + A[j] * h[j] * u * s + A[k] * h[k] * v)
                nor.append(A[i] * s)
            tri += [[b, b + 1, b + 2], [b, b + 2, b + 3]]
    return np.array(pos), np.array(nor), np.array(tri)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--tiles", required=True)
    ap.add_argument("--ways", required=True)
    ap.add_argument("--every", type=float, default=36.0)
    ap.add_argument("--clear", type=float, default=0.75)
    ap.add_argument("--rasters", type=Path, help="write the rasterised decks to this .npz, for a drawing")
    ap.add_argument("--solid", action="store_true", help="also set each mast as a box into buildings_col.bin, where no lane lies within --clear of it")
    a = ap.parse_args()
    man = json.loads((a.world / "manifest.json").read_text())
    size, n = man["tileSize"], man["samples"]
    by = {t["id"]: t for t in man["tiles"]}
    tiles = a.tiles.split(",")
    ids = [tuple(int(v) for v in t.split("_")) for t in tiles]
    X0, Z0 = min(i[0] for i in ids) * size, min(i[1] for i in ids) * size
    W, H = int((max(i[0] for i in ids) + 1) * size - X0), int((max(i[1] for i in ids) + 1) * size - Z0)
    nx, nz = int(W / CELL), int(H / CELL)
    top = np.full((nz, nx), np.nan, np.float32)
    lane = np.zeros((nz, nx), bool)
    ground, glbs, data = {}, {}, {}

    for tid in tiles:
        glbs[tid] = g = Glb((a.world / "bridges" / tid / "bridges.glb").read_bytes())
        data[tid] = json.loads((a.world / "tiles" / tid / "data.json").read_text())
        ground[tid] = np.frombuffer((a.world / "tiles" / tid / "height.bin").read_bytes(), "<f4").reshape(n, n)
        for kind, p in g.parts():
            if not kind.startswith(SURFACE):
                continue
            is_lane = kind.startswith(LANE)
            pos = g.read(p["attributes"]["POSITION"])
            for t in pos[g.read(p["indices"]).reshape(-1, 3)]:
                (ax, ay, az), (bx, by_, bz), (cx, cy, cz) = t
                det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
                if abs(det) < 1e-9:
                    continue
                i0, i1 = max(0, int(np.ceil((min(ax, bx, cx) - X0) / CELL - 0.5))), min(nx - 1, int(np.floor((max(ax, bx, cx) - X0) / CELL - 0.5)))
                j0, j1 = max(0, int(np.ceil((min(az, bz, cz) - Z0) / CELL - 0.5))), min(nz - 1, int(np.floor((max(az, bz, cz) - Z0) / CELL - 0.5)))
                if i1 < i0 or j1 < j0:
                    continue
                Xs, Zs = np.meshgrid(X0 + (np.arange(i0, i1 + 1) + 0.5) * CELL, Z0 + (np.arange(j0, j1 + 1) + 0.5) * CELL)
                u = ((bz - cz) * (Xs - cx) + (cx - bx) * (Zs - cz)) / det
                w = ((cz - az) * (Xs - cx) + (ax - cx) * (Zs - cz)) / det
                m = (u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6)
                y = u * ay + w * by_ + (1 - u - w) * cy
                s, l = top[j0 : j1 + 1, i0 : i1 + 1], lane[j0 : j1 + 1, i0 : i1 + 1]
                up = m & ~(s >= y)
                s[up] = y[up]
                l[up] = is_lane

    def at(x, z):
        i, j = int((x - X0) / CELL), int((z - Z0) / CELL)
        return (float(top[j, i]), bool(lane[j, i])) if 0 <= i < nx and 0 <= j < nz else (float("nan"), False)

    def terrain(x, z):
        tid = f"{int(np.floor(x / size))}_{int(np.floor(z / size))}"
        if tid not in ground:
            return None
        i, j = int(round((x - int(np.floor(x / size)) * size) / size * (n - 1))), int(round((z - int(np.floor(z / size)) * size) / size * (n - 1)))
        return float(ground[tid][j, i])

    def lane_near(x, z, r):
        k = int(np.ceil(r / CELL))
        i, j = int((x - X0) / CELL), int((z - Z0) / CELL)
        return bool(lane[max(0, j - k) : j + k + 1, max(0, i - k) : i + k + 1].any())

    if a.rasters:  # for a look from above: the decks' heights and lanes as rasterised here
        np.savez_compressed(a.rasters, top=top, lane=lane, x0=X0, z0=Z0, cell=CELL)

    # ---- the ways, their pieces from all squares chained into one line each
    masts, left_out = [], []
    for way in a.ways.split(","):
        pieces, two_way = [], False
        for tid in tiles:
            for r in data[tid]["roads"]:
                if r["id"] == way:
                    pieces.append(np.array(r["line"], float).reshape(-1, 2))
                    two_way = two_way or not r.get("oneway")
        if not pieces:
            left_out.append({"way": way, "why": "not in these squares"})
            continue
        chain = pieces.pop(0)
        while pieces:
            for k, p in enumerate(pieces):
                if np.hypot(*(p[0] - chain[-1])) < 0.5:
                    chain = np.vstack([chain, p[1:]])
                elif np.hypot(*(p[-1] - chain[0])) < 0.5:
                    chain = np.vstack([p[:-1], chain])
                else:
                    continue
                pieces.pop(k)
                break
            else:
                left_out.append({"way": way, "why": f"{len(pieces)} piece(s) do not join the others"})
                break
        seg = np.diff(chain, axis=0)
        ln = np.hypot(seg[:, 0], seg[:, 1])
        cum = np.concatenate([[0], np.cumsum(ln)])
        for side in (1, -1) if two_way else (1,):
            s = a.every / 2 if side == 1 else a.every
            while s < cum[-1]:
                k = min(len(ln) - 1, int(np.searchsorted(cum, s, "right") - 1))
                u = seg[k] / ln[k]
                c = chain[k] + u * (s - cum[k])
                out = np.array([-u[1], u[0]]) * side  # right of travel: x east, z south, so right of (ux, uz) is (-uz, ux)
                s += a.every
                y0, _ = at(*c)
                if not np.isfinite(y0):
                    left_out.append({"way": way, "at": c.round(1).tolist(), "why": "no deck drawn under the way"})
                    continue
                # outwards over the deck's own surface; a kerb or a joint up to 1.5 m wide between lane and path is stepped over
                d, last, edge = 0.0, 0.0, None
                while d < 25:
                    d += CELL
                    y, _ = at(*(c + out * d))
                    if np.isfinite(y) and abs(y - y0) <= 1.2:
                        last = d
                    elif d - last > 1.5:
                        edge = last
                        break
                if edge is None:
                    left_out.append({"way": way, "at": c.round(1).tolist(), "why": "no edge within 25 m"})
                    continue
                p = c + out * (edge - 0.2)
                y, on_lane = at(*p)
                g = terrain(*p)
                why = (
                    "on a lane or track" if on_lane
                    else "deck under 6 m above the ground" if g is None or y - g < 6
                    else "another mast within 12 m" if any(np.hypot(m["x"] - p[0], m["z"] - p[1]) < 12 for m in masts)
                    else None
                )
                if why:
                    left_out.append({"way": way, "at": p.round(1).tolist(), "why": why})
                    continue
                masts.append({"way": way, "x": round(float(p[0]), 2), "y": round(y, 2), "z": round(float(p[1]), 2), "fromTheWaysMiddle": round(edge - 0.3, 1), "aboveGround": round(y - g, 1), "laneWithinClear": lane_near(p[0], p[1], a.clear), "in": [float(-out[0]), float(-out[1])], "along": [float(u[0]), float(u[1])]})

    # ---- geometry per square
    changed = {}
    for tid, (ix, iz) in zip(tiles, ids):
        mine = [m for m in masts if ix * size <= m["x"] < (ix + 1) * size and iz * size <= m["z"] < (iz + 1) * size]
        if not mine:
            continue
        steel, head, solid = [], [], []
        for m in mine:
            c = np.array([m["x"], m["y"], m["z"]])
            inn, al, upv = np.array([m["in"][0], 0, m["in"][1]]), np.array([m["along"][0], 0, m["along"][1]]), np.array([0.0, 1, 0])
            steel.append(box(c + upv * TALL / 2, inn, upv, al, (MAST, TALL / 2, MAST)))
            steel.append(box(c + upv * (TALL - 0.06) + inn * ARM / 2, inn, upv, al, (ARM / 2, 0.05, 0.05)))
            head.append(box(c + upv * (TALL - 0.08) + inn * (ARM + 0.3), inn, upv, al, (0.34, 0.06, 0.13)))
            if a.solid and not m["laneWithinClear"]:
                solid.append(box(c + upv * TALL / 2, inn, upv, al, (MAST, TALL / 2, MAST)))

        def join(parts):
            pos, nor, tri, b = [], [], [], 0
            for p_, n_, t_ in parts:
                pos.append(p_), nor.append(n_), tri.append(t_ + b)
                b += len(p_)
            return np.vstack(pos), np.vstack(nor), np.vstack(tri)

        g = glbs[tid]
        g.add("steel_rail_lamps", "steel_rail", *join(steel))
        g.add("tunnel_lamp_lamps", "tunnel_lamp", *join(head))
        changed[f"bridges/{tid}/bridges.glb"] = g.bytes()
        if not solid:
            continue
        raw = (a.world / "tiles" / tid / "buildings_col.bin").read_bytes()
        nv, nt = struct.unpack_from("<II", raw)
        pos = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
        tri = np.frombuffer(raw, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3)
        sp, _, st = join(solid)
        pos2, tri2 = np.vstack([pos, sp.astype("<f4")]), np.vstack([tri, (st + nv).astype("<u4")])
        changed[f"tiles/{tid}/buildings_col.bin"] = struct.pack("<II", len(pos2), len(tri2)) + pos2.astype("<f4").tobytes() + tri2.astype("<u4").tobytes()
        by[tid]["files"]["buildings_col.bin"] = len(changed[f"tiles/{tid}/buildings_col.bin"])

    if changed:
        man["bridges"]["bytes"] += sum(len(b) - (a.world / f).stat().st_size for f, b in changed.items() if f.startswith("bridges/"))
        changed["manifest.json"] = json.dumps(man, separators=(",", ":")).encode()
    a.out.mkdir(parents=True, exist_ok=True)
    lines = ["file\tbytes\tmd5\tmd5 of the file it replaces"]
    for f, b in sorted(changed.items()):
        (a.out / f).parent.mkdir(parents=True, exist_ok=True)
        (a.out / f).write_bytes(b)
        lines.append(f"{f}\t{len(b)}\t{md5(b)}\t{md5((a.world / f).read_bytes())}")
    (a.out / "FILES.txt").write_text("\n".join(lines) + "\n")
    (a.out / "report.json").write_text(json.dumps({"masts": masts, "leftOut": left_out}, indent=1))
    per = {}
    for m in masts:
        per[m["way"]] = per.get(m["way"], 0) + 1
    print("masts", len(masts), per, "| left out", len(left_out), sorted({o["why"] for o in left_out}))


if __name__ == "__main__":
    main()
