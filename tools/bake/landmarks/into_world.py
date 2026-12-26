# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "rasterio", "pillow", "pyproj"]
# ///
"""Puts landmark models into a finished, published world without baking it again. Writes only the files that change into a new
folder with the layout of the world, so that it can be laid over a copy; the world itself is only read.

  uv run into_world.py --world W --out ADDITION --raw RAW --houses HOUSES-KM --landmarks A B ...

Per landmark, as `bake.py --landmarks` does it: the buildings of the state's model under `replaces` leave buildings.glb,
buildings_col.bin and the far view; their outlines stay in data.json with "source": "landmark"; `terrain.points` go into height.bin;
the landmark's collision joins the tile of its anchor. House fronts come from runs of
`facade_gen.py --state-tile E_N --out HOUSES-KM/E_N --landmarks <decks> A B ...`, made before for the squares of replaced buildings.
FILES.txt lists every file with its size and checksum, and the checksum of the file of the world it replaces."""
import argparse
import copy
import hashlib
import json
import shutil
import struct
import sys
from pathlib import Path

import numpy as np
from shapely import contains_xy
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import bake  # noqa: E402  (read-only: the state building model parser)

XZ = [0, 2]


class Gone:
    """The replaced buildings: knows whether a triangle belongs to one of them."""

    def __init__(self, raw, ids):
        self.b = {}
        left = set(ids)
        for f in sorted(raw.glob("LoD2_32_*.gml")):
            if not left:
                break
            text = f.read_bytes()
            if not any(i.encode() in text for i in left):
                continue
            for bid, _fn, roofs, walls, rings in bake.read_buildings(f):
                if bid in left:
                    pts = np.vstack([np.asarray(r) for rr, *_ in roofs + walls for r in rr])
                    foot = unary_union([Polygon(np.asarray(r)[:, XZ]).buffer(0) for rr, *_ in roofs for r in rr[:1]])
                    self.b[bid] = {"keys": self.key(pts), "foot": foot, "wide": foot.buffer(.15), "y": (pts[:, 1].min() - 1.6, pts[:, 1].max() + .3), "km": f.name[8:16]}
                    left.discard(bid)
        if left:
            raise SystemExit(f"not found in the state's building files: {sorted(left)}")

    @staticmethod
    def key(p):
        q = np.round(np.asarray(p, float)[:, XZ] * 50).astype(np.int64)  # 2 cm
        return set(map(int, (q[:, 0] << 24) + q[:, 1]))

    def of(self, T):
        """Mask of the triangles (n, 3, 3) whose corners are all corners of one replaced building."""
        out = np.zeros(len(T), bool)
        mid = T.mean(1)
        for b in self.b.values():
            x0, z0, x1, z1 = b["wide"].bounds
            near = np.flatnonzero((mid[:, 0] > x0) & (mid[:, 0] < x1) & (mid[:, 2] > z0) & (mid[:, 2] < z1) & (T[..., 1].min(1) > b["y"][0]) & (T[..., 1].max(1) < b["y"][1]))
            near = near[contains_xy(b["wide"], mid[near][:, 0], mid[near][:, 2])]
            q = np.round(T[near][:, :, XZ] * 50).astype(np.int64)
            hit = np.zeros(q.shape[:2], bool)
            for dx in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    hit |= np.isin(((q[..., 0] + dx) << 24) + q[..., 1] + dz, np.fromiter(b["keys"], np.int64))
            out[near[hit.all(1)]] = True
        return out


def plain_glb(b, gone):
    """buildings.glb: the index lists get shorter, the corners stay."""
    n = struct.unpack("<I", b[12:16])[0]
    d, body = json.loads(b[20:20 + n]), bytearray(b[28 + n:])
    taken = 0
    for m in d["meshes"]:
        p = m["primitives"][0]
        A, I = d["accessors"][p["attributes"]["POSITION"]], d["accessors"][p["indices"]]
        va, vi = d["bufferViews"][A["bufferView"]], d["bufferViews"][I["bufferView"]]
        P = np.frombuffer(bytes(body), "<f4", A["count"] * 3, va["byteOffset"]).reshape(-1, 3)
        t = {5125: "<u4", 5123: "<u2"}[I["componentType"]]
        i = np.frombuffer(bytes(body), t, I["count"], vi["byteOffset"]).reshape(-1, 3)
        k = ~gone.of(P[i].astype(float))
        taken += int((~k).sum())
        j = i[k].reshape(-1)
        body[vi["byteOffset"]:vi["byteOffset"] + j.nbytes] = j.tobytes()
        I["count"] = len(j)
        vi["byteLength"] = j.nbytes
        for g in ("min", "max"):
            I.pop(g, None)
    js = json.dumps(d, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    return struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(body)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(body), b"BIN\0") + bytes(body), taken


def read_col(b):
    v, t = struct.unpack("<II", b[:8])
    return np.frombuffer(b, "<f4", v * 3, 8).reshape(-1, 3), np.frombuffer(b, "<u4", t * 3, 8 + v * 12).reshape(-1, 3)


def pack_col(P, i):
    return struct.pack("<II", len(P), len(i)) + P.astype("<f4").tobytes() + i.astype("<u4").tobytes()


def far_view(b, x0, z0, gone):
    """The tile of the far view without the blocks of the replaced buildings (format: tools/bake/full_area/overview_format.md)."""
    o = list(struct.unpack("<5I", b[4:24]))
    s = b[o[2]:o[3]]
    B, R, C, T = struct.unpack("<4I", s[:16])
    rec = np.frombuffer(s, "u1", 16 * B, 16).reshape(B, 16)
    nc, nr, nt = rec[:, 0].astype(int), rec[:, 1].astype(int), rec[:, 2].astype(int) + 256 * rec[:, 3].astype(int)
    a = 16 + 16 * B
    P = np.frombuffer(s, "<i2", 2 * C, a).reshape(-1, 2)
    rings = np.frombuffer(s, "u1", R, a + 4 * C)
    tri = np.frombuffer(s, "u1", 3 * T, a + 4 * C + R).reshape(-1, 3)
    c, r, t = (np.concatenate([[0], np.cumsum(q)]) for q in (nc, nr, nt))
    keep = np.ones(B, bool)
    for k in range(B):
        q = P[c[k]:c[k] + rings[r[k]]] * .02 + [x0, z0]
        g = Polygon(q).buffer(0)
        for v in gone.b.values():
            if v["wide"].bounds[0] < g.centroid.x < v["wide"].bounds[2] and g.intersection(v["foot"]).area > .6 * max(g.area, .8 * v["foot"].area if len(gone.b) == 1 else g.area):
                keep[k] = False
    if keep.all():
        return None, 0
    pick = lambda start, src: np.concatenate([src[start[k]:start[k + 1]] for k in np.flatnonzero(keep)]) if keep.any() else src[:0]  # noqa: E731
    p2, r2, t2 = pick(c, P), pick(r, rings), pick(t, tri)
    new = struct.pack("<4I", int(keep.sum()), len(r2), len(p2), len(t2)) + rec[keep].tobytes() + p2.tobytes() + r2.tobytes() + t2.tobytes()
    new += b"\0" * (-len(new) % 4)
    d = len(new) - (o[3] - o[2])
    return b[:4] + struct.pack("<5I", o[0], o[1], o[2], o[3] + d, o[4] + d) + b[24:o[2]] + new + b[o[3]:], int((~keep).sum())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--houses", type=Path)
    ap.add_argument("--landmarks", type=Path, nargs="+", required=True)
    ap.add_argument("--again", type=Path, nargs="*", default=[], help="landmarks that stand in this world already: only their files are renewed")
    a = ap.parse_args()
    if a.out.exists():
        raise SystemExit(f"{a.out} exists already: choose a new name")
    man = json.loads((a.world / "manifest.json").read_text())
    tiles = {t["id"]: t for t in man["tiles"]}
    marks = [json.loads((d / "manifest.json").read_text()) | {"dir": d} for d in a.landmarks]
    ids = {i for m in marks for i in m["replaces"]}
    gone = Gone(a.raw, ids)
    tall = copy.copy(gone)
    high = {i for m in marks if m.get("skyline") for i in m["replaces"]}
    tall.b = {i: b for i, b in gone.b.items() if i in high}

    def put(rel, data):
        f = a.out / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)

    def get(rel):
        f = a.out / rel
        return (f if f.exists() else a.world / rel).read_bytes()
    touched = set()
    for b in gone.b.values():
        x0, z0, x1, z1 = b["foot"].bounds
        touched |= {f"{i}_{j}" for i in range(int(x0 // 500), int(x1 // 500) + 1) for j in range(int(z0 // 500), int(z1 // 500) + 1)}
    home = {m["name"]: f"{int(m['anchor'][0] // 500)}_{int(m['anchor'][2] // 500)}" for m in marks}
    for tid in sorted((touched | set(home.values())) & set(tiles)):
        t, rel, n = tiles[tid], f"tiles/{tid}/", [0, 0, 0]
        if "buildings.glb" in t["files"]:
            new, n[0] = plain_glb(get(rel + "buildings.glb"), gone)
            if n[0]:
                put(rel + "buildings.glb", new)
                t["files"]["buildings.glb"] = len(new)
            P, i = read_col(get(rel + "buildings_col.bin"))
        else:
            P, i = np.zeros((0, 3), "f4"), np.zeros((0, 3), "u4")
        k = ~gone.of(P[i].astype(float))
        n[1] = int((~k).sum())
        i = i[k]
        mine = [m for m in marks if home[m["name"]] == tid]
        for m in mine:
            for f in sorted(m["dir"].glob("*collision.bin")):
                q, j = read_col(f.read_bytes())
                i = np.vstack([i, j + len(P)])
                P = np.vstack([P, (q + np.array(m["anchor"])).astype("f4")])
        if n[1] or mine:
            put(rel + "buildings_col.bin", pack_col(P, i))
            t["files"]["buildings_col.bin"] = 8 + len(P) * 12 + len(i) * 12
            t["tris"] = len(i)
        data = json.loads(get(rel + "data.json"))
        for b in data["buildings"]:
            if b["id"] in ids:
                b.update(wall=[round(v, 3) for v in bake.STONE], wallFrom="landmark", source="landmark")
                n[2] += 1
        if n[2]:
            put(rel + "data.json", (s := json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()))
            t["files"]["data.json"] = len(s)
        print(tid, f"{n[0]} triangles out of the plain houses, {n[1]} out of the collision, {n[2]} outlines marked, landmarks: {[m['name'] for m in mine]}")
        # a landmark that is only drawn with its square keeps its block in the far view
        ov = a.world / f"overview/{tid}.bin"
        if ov.exists():
            new, k = far_view(get(f"overview/{tid}.bin"), t["x0"], t["z0"], tall)
            if new:
                put(f"overview/{tid}.bin", new)
                o = json.loads(get("overview/manifest.json"))
                e = next(e for e in o["tiles"] if e["id"] == tid)
                o["bytes"] += len(new) - e["bytes"]["bin"]
                e["bytes"]["bin"] = len(new)
                e["blocks"] -= k
                put("overview/manifest.json", json.dumps(o, separators=(",", ":"), ensure_ascii=False).encode())
                print(f"  far view: {k} blocks out")
    for m in marks:  # samples on a border belong to both tiles
        for x, z, new, _old in m["terrain"]["points"]:
            for i in {int(x // 500), int((x - 2) // 500)}:
                for j in {int(z // 500), int((z - 2) // 500)}:
                    p, q, rel = round(x / 2 - i * 250), round(z / 2 - j * 250), f"tiles/{i}_{j}/height.bin"
                    if f"{i}_{j}" in tiles and 0 <= p <= 250 and 0 <= q <= 250:
                        h = np.frombuffer(get(rel), "<f4").copy()
                        h[q * 251 + p] = new
                        put(rel, h.tobytes())
    for m in marks:  # generic stand-ins of the map and rule-made railings that the model replaces
        c = m.get("clears") or {}
        for tid in sorted(tiles) if c else []:
            t, x0, z0 = tiles[tid], tiles[tid]["x0"], tiles[tid]["z0"]
            if abs(x0 + 250 - m["anchor"][0]) > 600 or abs(z0 + 250 - m["anchor"][2]) > 600:
                continue
            data = json.loads(get(f"tiles/{tid}/data.json"))
            left = [p for p in data["points"] if p["id"] not in c["points"]]
            if n := len(data["points"]) - len(left):
                data["points"] = left
                put(f"tiles/{tid}/data.json", (s := json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()))
                t["files"]["data.json"], t["counts"]["points"] = len(s), len(left)
                print(f"  {m['name']}: {n} map points out of {tid}")
            rel = f"barriers/{tid}.json"
            if "barriers" in c and (a.world / rel).exists():
                old, zone = get(rel), Polygon(c["barriers"])
                data = json.loads(old)
                left = [r for r in data["runs"] if r["from"] != "rule" or not zone.contains(LineString(list(zip(r["line"][::2], r["line"][1::2]))))]
                if n := len(data["runs"]) - len(left):
                    data["runs"] = left
                    put(rel, (s := json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()))
                    man["barriers"]["bytes"] += len(s) - len(old)
                    print(f"  {m['name']}: {n} rule-made railings out of {tid}")
    if a.houses:
        for tid in sorted({f"{int(b['foot'].centroid.x // 500)}_{int(b['foot'].centroid.y // 500)}" for b in gone.b.values()} | (touched & set(man["houses"]["tiles"]))):
            src = [d / tid for d in sorted(a.houses.iterdir()) if (d / tid / "index.json").exists()]
            if not src:
                print(f"  {tid}: NO new house fronts found")
                continue
            old, now = (json.loads((f / "index.json").read_text()) for f in (a.world / "houses" / tid, src[0]))
            print(f"  {tid} houses: {old['nearTris']} -> {now['nearTris']} triangles, {old['instances']} -> {now['instances']} parts")
            for f in sorted(src[0].iterdir()):
                put(f"houses/{tid}/{f.name}", f.read_bytes())
        base = {f.relative_to(a.world) for f in (a.world / "houses").glob("*/*")} | {f.relative_to(a.out) for f in (a.out / "houses").glob("*/*")}
        man["houses"]["bytes"] = sum((f if (f := a.out / r).exists() else a.world / r).stat().st_size for r in base)  # counted, not added up
    man.setdefault("landmarks", [])
    marks += [json.loads((d / "manifest.json").read_text()) | {"dir": d} for d in a.again]
    names = {m["name"] for m in marks}
    man["landmarks"] = [e for e in man["landmarks"] if e["name"] not in names]
    for m in marks:
        dst = a.out / "landmarks" / m["name"]
        dst.mkdir(parents=True)
        for f in sorted(m["dir"].iterdir()):
            if f.suffix in (".glb", ".json", ".txt"):
                shutil.copyfile(f, dst / f.name)
        near, far = sorted(dst.glob("*near.glb")), sorted(dst.glob("*far.glb"))
        man["landmarks"].append({"name": m["name"], "path": f"landmarks/{m['name']}", "anchor": m["anchor"], "farDistance": m["farDistance"], "near": [f.name for f in near], "far": [f.name for f in far],
                                 "bytes": {"near": sum(f.stat().st_size for f in near), "far": sum(f.stat().st_size for f in far)}})
    (a.out / "manifest.json").write_text(json.dumps(man, separators=(",", ":"), ensure_ascii=False))
    (a.out / "landmarks.json").write_text(json.dumps(man["landmarks"], indent=1))
    md = lambda f: hashlib.md5(f.read_bytes()).hexdigest() if f.exists() else "new"  # noqa: E731
    L = [f for f in sorted(a.out.rglob("*")) if f.is_file()]
    (a.out / "FILES.txt").write_text("file\tbytes\tmd5\tmd5 of the file it replaces\n" + "".join(f"{(r := f.relative_to(a.out))}\t{f.stat().st_size}\t{md(f)}\t{md(a.world / r)}\n" for f in L))
    print(len(L), "files", round(sum(f.stat().st_size for f in L) / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
