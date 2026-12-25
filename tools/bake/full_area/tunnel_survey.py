# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Measures every road tunnel of a finished world from its files: what a car, a bus and an eye meet inside. Writes nothing into the world.

Per tube (bridges/crossings.json, `tubes`): headroom over the whole carriageway, width free of solids, steps, bumps and slope of the
floor in three wheel tracks, solids in the lane, things of the street (--things: work folder of tools/races/solids.mjs), and how much of
the covered part is closed all round in what is drawn. Per joint: the same ride over every road that goes on from there.

  uv run tools/bake/full_area/tunnel_survey.py --world DIR --json OUT [--things DIR] [--only w1,w2] [--name TEXT]
"""
import argparse, json, struct, sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, Point

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import drive_check as dc

BUS = 4.5
CARS = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service")
DT = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4", 5120: "i1", 5122: "<i2"}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
FULL = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}


def glb(path):
    """[(node name, triangles)] in world metres."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, base, out = json.loads(b[20:20 + n]), 28 + n, []

    def view(i):
        q = doc["accessors"][i]; v = doc["bufferViews"][q["bufferView"]]; t = np.dtype(DT[q["componentType"]]); w = NC[q["type"]]
        a = np.ndarray((q["count"], w), t, b, base + v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or t.itemsize * w, t.itemsize))
        return a / FULL[q["componentType"]] if q.get("normalized") else a
    for nd in doc["nodes"]:
        if "mesh" not in nd:
            continue
        S, T = np.array(nd.get("scale", [1, 1, 1]), float), np.array(nd.get("translation", [0, 0, 0]), float)
        for p in doc["meshes"][nd["mesh"]]["primitives"]:
            P = view(p["attributes"]["POSITION"]) * S + T
            out.append((nd.get("name", ""), P[view(p["indices"])[:, 0].astype(int).reshape(-1, 3)]))
    return out


class Drawn:
    """What is drawn of bridges and streets."""
    def __init__(self, world):
        self.w, self.kept = world, {}

    def tile(self, t):
        if t not in self.kept:
            if len(self.kept) > 8:
                self.kept.pop(next(iter(self.kept)))
            parts = [(f"{d}:{n}", T) for d, f in (("bridges", f"bridges/{t}/bridges.glb"), ("roads", f"roads/{t}/roads.glb")) if (self.w / f).exists() for n, T in glb(self.w / f)]
            tri = np.concatenate([T for _, T in parts]) if parts else np.zeros((0, 3, 3))
            name = np.repeat(np.arange(len(parts)), [len(T) for _, T in parts])
            ok = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) > 1e-7
            tri, name = tri[ok], name[ok]
            self.kept[t] = tri, name, [n for n, _ in parts], STRtree(shapely.box(tri[:, :, 0].min(1), tri[:, :, 2].min(1), tri[:, :, 0].max(1), tri[:, :, 2].max(1)))
        return self.kept[t]

    def near(self, line, r):
        T, N = [np.zeros((0, 3, 3))], []
        q = np.array(line.segmentize(20).coords)[:, :2]
        for t in {f"{int(a)}_{int(b)}" for dx in (-r, 0, r) for dz in (-r, 0, r) for a, b in (q + [dx, dz]) // 500}:
            tri, name, names, tree = self.tile(t)
            if len(tri):
                k = tree.query(line.buffer(r), "intersects")
                T.append(tri[k]); N += [names[i] for i in name[k]]
        return np.concatenate(T), np.array(N, dtype=object)


def section(T, p, u):
    """The cut of triangles with the upright plane through p across u: (triangle numbers, [[v, y], [v, y]])."""
    n = np.array([-u[1], u[0]])
    d = T[:, :, [0, 2]] - p
    s, v = d @ u, d @ n
    k = np.flatnonzero((s.min(1) < 0) & (s.max(1) >= 0))
    if not len(k):
        return k, np.zeros((0, 2, 2))
    s, v, y = s[k], v[k], T[k, :, 1]
    pos = s >= 0
    lone = np.where(pos.sum(1) == 1, pos.argmax(1), (~pos).argmax(1))
    r, out = np.arange(len(k)), []
    for o in (1, 2):
        j = (lone + o) % 3
        f = s[r, lone] / (s[r, lone] - s[r, j])
        out.append(np.stack([v[r, lone] + (v[r, j] - v[r, lone]) * f, y[r, lone] + (y[r, j] - y[r, lone]) * f], 1))
    return k, np.stack(out, 1)


def clip(S, axis, lo, hi):
    """Pieces of the segments between two values of one axis, and which segments."""
    a, b = S[:, 0, axis], S[:, 1, axis]
    d = np.where(np.abs(b - a) < 1e-9, 1e-9, b - a)
    f0, f1 = (lo - a) / d, (hi - a) / d
    t0, t1 = np.clip(np.minimum(f0, f1), 0, 1), np.clip(np.maximum(f0, f1), 0, 1)
    ok = (np.maximum(a, b) > lo) & (np.minimum(a, b) < hi)
    A = S[:, :1] + (S[:, 1:] - S[:, :1]) * np.stack([t0, t1], 1)[..., None]
    return A[ok], np.flatnonzero(ok)


def walk(line, step):
    at = lambda v: line.interpolate(min(max(v, 0), line.length)).coords[0][:2]
    s = np.arange(0, line.length + 1e-6, step)
    q, a, b = (np.array([at(v + d) for v in s]) for d in (0, -1, 1))
    return s, q, (b - a) / np.maximum(np.hypot(*(b - a).T), 1e-9)[:, None]


class Near:
    """Triangles by 8 m cells of the plan: only those round a place."""
    def __init__(self, T):
        self.T, self.tree = T, STRtree(shapely.box(T[:, :, 0].min(1), T[:, :, 2].min(1), T[:, :, 0].max(1), T[:, :, 2].max(1))) if len(T) else None
        self.key = self.k = None

    def at(self, p, r):
        key = int(p[0] // 4), int(p[1] // 4)
        if key != self.key:
            self.key = key
            x, z = key[0] * 4 + 2, key[1] * 4 + 2
            self.k = np.sort(self.tree.query(shapely.box(x - r - 4, z - r - 4, x + r + 4, z + r + 4))) if self.tree else np.zeros(0, int)
            self.part = self.T[self.k]
        return self.part


def ride(w, T, line, y0, tracks=(-1.2, 0.0, 1.2)):
    """Wheels along a line from height y0: worst step (against the slope round it), bump over 2 m, steepest 10 m, first solid in the body's way."""
    s, q, u = walk(line, 0.25)
    n = np.stack([-u[:, 1], u[:, 0]], 1)
    Y, step, bump = [], (0, None), (0, None)
    for off in tracks:
        p = q + n * off
        g, top = w.ground(p), dc.surfaces(T, p)
        y, h = np.empty(len(p)), y0
        for i in range(len(p)):
            c = [v for v in (g[i], *top[i]) if v < h + (0.45 if i else 0.6)]
            h = y[i] = max(c) if c else h
        Y.append(y)
        d = np.diff(y)
        e = np.abs(d - np.clip([np.median(d[max(0, i - 3):i + 4]) for i in range(len(d))], -.05, .05))
        if len(e) and e.max() > step[0]:
            i = int(e.argmax()); step = float(e[i]), p[i].round(1).tolist()
        if len(y) > 8:
            b = np.abs(y[4:-4] - (y[:-8] + y[8:]) / 2); i = int(b.argmax())
            if b[i] > bump[0]:
                bump = float(b[i]), p[i + 4].round(1).tolist()
    m = Y[len(tracks) // 2]
    far = max(1, min(40, len(m) - 1))
    grade = np.abs(m[far:] - m[:-far]) / (far * .25)
    i = int(grade.argmax())
    N = Near(T)
    hits = [q[i].round(1).tolist() for i in range(0, len(m) - 4, 4)
            if dc.box_hits(N.at(q[i], 2), np.array([q[i][0], m[i], q[i][1]]), np.array([q[i + 4][0], m[i + 4], q[i + 4][1]]), 1.0, 0.35, 1.9).any()]
    return dict(step=[round(step[0] * 100, 1), step[1]], bump=[round(bump[0] * 100, 1), bump[1]], grade=[round(float(grade[i]) * 100, 1), q[i + far // 2].round(1).tolist()], hits=len(hits), hitAt=hits[0] if hits else None), s, q, u, m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True); ap.add_argument("--json", type=Path, required=True)
    ap.add_argument("--things", type=Path); ap.add_argument("--only"); ap.add_argument("--name")
    a = ap.parse_args()
    w, drawn = dc.Solid(a.world), Drawn(a.world)
    tubes = json.loads((a.world / "bridges/crossings.json").read_text())["tubes"]
    ways, ends = defaultdict(list), defaultdict(list)
    for f in sorted((a.world / "tiles").glob("*/data.json")):
        for r in json.loads(f.read_text())["roads"]:
            if r["class"].replace("_link", "") in CARS:
                ways[r["id"]].append(r)
                c = np.reshape(r["line"], (-1, 2))
                ends[tuple(c[0])].append((r, c)); ends[tuple(c[-1])].append((r, c[::-1]))
    end_at = STRtree([Point(k) for k in ends]); end_of = list(ends.values())
    want, by, out = set(a.only.split(",")) if a.only else None, {t["way"] for t in tubes}, []
    for t in tubes:
        rs = ways.get(t["way"])
        if not rs or want and t["way"] not in want or a.name and a.name not in (t.get("name") or ""):
            continue
        P = np.array(t["line"], float)
        line = LineString(P[:, [0, 2]])
        if line.length < 1:
            continue
        along = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, [0, 2]], axis=0).T))]
        r = rs[0]
        half = float(np.clip(r.get("width") or 6, 3.8, 18)) / 2
        T = w.near(line, half + 4)
        D, names = drawn.near(line, half + 4)
        rep, s, q, u, m = ride(w, T, line, P[0, 1])
        head, width, holes, poke, things = [], [], [], defaultdict(list), []
        ref = np.interp(s, along, P[:, 1])
        NT, ND = Near(T), Near(D)
        for i in range(0, len(s), 2):
            _, S = section(NT.at(q[i], half + 3), q[i], u[i])
            y = m[i]
            C, _ = clip(S, 0, -half + 0.05, half - 0.05)
            C, _ = clip(C, 1, y + 0.6, y + 40)
            if len(C):
                j = int(C[:, :, 1].min(1).argmin())
                head.append((float(C[j, :, 1].min() - y), float(C[j, C[j, :, 1].argmin(), 0])))
            else:
                head.append((99.0, 0.0))
            B, _ = clip(S, 1, y + 0.35, y + 1.9)
            lo, hi = B[:, :, 0].min(1), B[:, :, 0].max(1)
            blocked = ((lo < 0) & (hi >= 0)).any()
            width.append((0.0, 0.0) if blocked else (float((-hi[hi < 0]).min(initial=12)), float(lo[lo >= 0].min(initial=12))))
            if i % 8 == 0 and head[-1][0] < 9:  # under a cover: is it closed all round in the picture?
                kd, SD = section(ND.at(q[i], half + 3), q[i], u[i])
                kd = ND.k[kd]
                eye, gaps = np.array([0, y + 1.6]), []
                for deg in range(-20, 201, 5):
                    d = np.array([np.cos(np.radians(deg)), np.sin(np.radians(deg))])
                    A, E = SD[:, 0] - eye, SD[:, 1] - SD[:, 0]
                    den = d[0] * E[:, 1] - d[1] * E[:, 0]
                    den = np.where(np.abs(den) < 1e-12, 1e-12, den)
                    far, on = (A[:, 0] * E[:, 1] - A[:, 1] * E[:, 0]) / den, (A[:, 0] * d[1] - A[:, 1] * d[0]) / den
                    if not (far[(far > 0) & (on >= -0.01) & (on <= 1.01)].min(initial=99) < 30):
                        gaps.append(deg)
                if gaps:
                    holes.append((q[i].round(1).tolist(), gaps[0], gaps[-1], len(gaps)))
                C, k1 = clip(SD, 0, -half + 0.3, half - 0.3)
                _, k2 = clip(C, 1, y + 0.3, y + min(head[-1][0], 4.3) - 0.25)
                for n_ in {names[kd[k1[x]]] for x in k2}:
                    if "lamp" not in n_:
                        poke[n_].append(q[i].round(1).tolist())
        H, W, Q = np.array(head), np.array(width), q[::2]
        cov = H[:, 0] < 9
        i, j = int(H[:, 0].argmin()), int(W.sum(1).argmin())
        for tile in {f"{int(x // 500)}_{int(z // 500)}" for x, z in q} if a.things else ():
            f = a.things / "solids" / f"{tile}.json"
            for o in json.loads(f.read_text())["list"] if f.exists() else ():
                at = Point(o[0], o[1])
                if line.distance(at) < half + max(o[4], o[5]) and 0 < line.project(at) < line.length:
                    k = int(np.hypot(*(q - o[:2]).T).argmin())
                    if o[3] > m[k] + 0.35 and o[2] < m[k] + min(H[min(k // 2, len(H) - 1), 0], 5) - 0.1:
                        things.append([o[7], o[0], o[1], round(o[2] - m[k], 1), round(o[3] - m[k], 1), round(line.distance(at), 1)])
        seams = []
        for k in (0, -1):
            c0 = P[k, [0, 2]]
            L1 = LineString(line.coords if k == 0 else line.coords[::-1])  # from the joint into the tube
            n1 = min(20, L1.length)
            for e in end_at.query(Point(c0), "dwithin", 0.15):
                for r2, c in end_of[e]:
                    L2 = LineString(c)
                    if r2["id"] == t["way"] or L2.length < 0.5:
                        continue
                    a1, a2 = (np.array(L.interpolate(min(5, L.length)).coords[0]) - c0 for L in (L1, L2))
                    if a1 @ a2 / max(np.hypot(*a1) * np.hypot(*a2), 1e-6) > -0.4:
                        continue
                    X = LineString([L1.interpolate(v).coords[0][:2] for v in np.linspace(n1, 0, 8)] + [L2.interpolate(v).coords[0][:2] for v in np.linspace(0, min(25, L2.length), 8)][1:])
                    g, *_ = ride(w, w.near(X, 4), X, float(np.interp(n1 if k == 0 else line.length - n1, along, P[:, 1])))
                    seams.append({"to": r2["id"], "tube": r2["id"] in by, "at": c0.round(1).tolist(), **g})
        off = np.abs(m - ref)
        o = {"way": t["way"], "name": t.get("name"), "class": r["class"], "layer": r.get("layer"), "width": round(2 * half, 1), "lanes": r.get("lanes"), "oneway": r.get("oneway"), "metres": round(line.length),
             "covered": round(float(cov.mean()) * line.length), "headroom": [round(float(H[i, 0]), 2), Q[i].round(1).tolist(), round(float(H[i, 1]), 1)], "lowMetres": round(float((H[:, 0] < BUS).mean()) * line.length), "under4": round(float((H[:, 0] < 4).mean()) * line.length),
             "free": [round(float(W[j].sum()), 1), Q[j].round(1).tolist()], "floorOff": [round(float(off.max()), 2), q[int(off.argmax())].round(1).tolist()], **rep,
             "holes": len(holes), "holeAt": holes[:3], "holeShare": round(len(holes) / max(1, int(cov[::4].sum())), 2), "poke": {k_: [len(v), v[0]] for k_, v in poke.items()}, "things": things, "seams": seams,
             "tiles": sorted({f"{int(x // 500)}_{int(z // 500)}" for x, z in q})}
        out.append(o)
        print(o["way"], o["name"], "L", o["layer"], o["metres"], "m w", o["width"], "head", o["headroom"], "<4.5", o["lowMetres"], "<4", o["under4"], "free", o["free"], "step", o["step"], "bump", o["bump"], "grade", o["grade"], "hits", o["hits"], o["hitAt"], "off", o["floorOff"], "holes", o["holes"], o["holeShare"], o["holeAt"][:1], "poke", o["poke"], "things", len(things), things[:3], flush=True)
        for g in seams:
            if g["step"][0] > 5 or g["hits"] or g["bump"][0] > 8:
                print("    seam", g, flush=True)
    a.json.write_text(json.dumps(out, ensure_ascii=False, indent=0))


if __name__ == "__main__":
    main()
