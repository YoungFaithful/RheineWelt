# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["lxml", "mapbox-earcut", "numpy", "pillow", "pyproj", "rasterio", "scipy", "shapely", "shapely>=2"]
# ///
"""House walls that facade_gen.py drew away from their house before its joining rule was cured: walls of nearly the same direction were
joined when they had the same distance from the world's origin, which far out happens by chance. Finds them from the state's building
model with the old rule; draws nothing and changes nothing.

  uv run tools/bake/full_area/stray_walls.py --raw DIR --world DIR --squares E_N,.. --out hits.json [--least 0.5] [--houses DIR]

--houses DIR ({tile}/near.glb, e.g. <copy>/houses): also counts at how many of these places a wall is really drawn. Run it before and after
the houses are built again. The first line is the one that counts: a wall is drawn and no house of the
state's model has one there. The numbers after it also hold places where a real wall lies in the same plane. Kept outside the repository, it needs BAKE_TOOLS=<repo>/tools/bake.
"""
import argparse, json, os, struct, sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

sys.path.insert(0, os.environ.get("BAKE_TOOLS") or str(Path(__file__).resolve().parents[1]))  # folder with facade_gen.py and bake.py
import facade_gen as fg

CAR = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service"}


DT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def upright(p):
    """Upright triangles of a .glb."""
    b = p.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, out = json.loads(b[20:20 + n]), [np.zeros((0, 3, 3))]

    def view(i, w):
        q = doc["accessors"][i]
        v = doc["bufferViews"][q["bufferView"]]
        t = np.dtype(DT[q["componentType"]])
        return np.ndarray((q["count"], w), t, b, 28 + n + v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or t.itemsize * w, t.itemsize))
    for nd in doc["nodes"]:
        for q in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else ():
            P = view(q["attributes"]["POSITION"], 3).astype(float) * nd.get("scale", 1) + nd.get("translation", 0)
            out.append(P[view(q["indices"], 1).ravel().astype(int)].reshape(-1, 3, 3))
    T = np.concatenate(out)
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    l = np.linalg.norm(n, axis=1)
    ok = (l > 1e-6) & (np.abs(n[:, 1]) < 0.1 * l)
    return T[ok], n[ok] / l[ok, None]


def drawn(houses, hits):
    """How many of the hits have an upright triangle in their plane that covers part of their line."""
    by = {}
    for h in hits:
        by.setdefault(h["tile"], []).append(h)
    for t, hs in by.items():
        f = houses / t / "near.glb"
        T, N = upright(f) if f.exists() else (np.zeros((0, 3, 3)), np.zeros((0, 3)))
        for h in hs:
            a, b = np.array(h["line"][:2]), np.array(h["line"][2:])
            u = (b - a) / np.hypot(*(b - a))
            P = T[:, :, [0, 2]] - a
            flat = (np.abs(P @ [-u[1], u[0]]) < 0.06).all(1) & (np.abs(N[:, [0, 2]] @ u) < 0.05)
            s = P[flat] @ u
            h["drawn"] = bool(((s.max(1) > 0.1 * h["wide"]) & (s.min(1) < 0.9 * h["wide"]) & (np.ptp(s, 1) > 0.02)).any()) if flat.any() else False


def square(raw, world, k, least):
    e, n = map(int, k.split("_"))
    x0, z0 = (e - 351) * 1000, (5669 - n) * 1000 - 1000
    roads = []
    for i in range(-1, 3):
        for j in range(-1, 3):
            f = world / "tiles" / f"{x0 // 500 + i}_{z0 // 500 + j}" / "data.json"
            for r in json.loads(f.read_text())["roads"] if f.exists() else ():
                if r["class"].removesuffix("_link") in CAR and len(r["line"]) >= 4 and not r.get("tunnel"):
                    roads.append((LineString(np.reshape(r["line"], (-1, 2))).buffer((r.get("width") or 5) / 2 - 0.3), r))
    tree = STRtree([g for g, _ in roads])
    out, real = [], []
    for bid, fn, roofs, walls, foot in fg.read_buildings(fg.find(raw, f"LoD2_32_{k}_1_NW.gml")):
        walls = [(r, m, None) for r, m in walls]
        if not walls:
            continue
        real += [LineString(r[:, [0, 2]]) for rings, m, *_ in walls if abs(m[1]) < 0.2 for r in rings]
        base = min(r[:, 1].min() for rings, *_ in walls for r in rings)
        walls = fg.Generator.straighten_curves(walls)
        area = unary_union([Polygon(f).buffer(0) for f in foot if len(f) >= 3])
        c = np.vstack([r for rings, *_ in walls for r in rings])[:, [0, 2]].mean(0)
        groups = []
        for rings, m, _ in walls:
            if abs(m[1]) > 0.05:
                continue
            m = np.array([m[0], 0, m[2]]) / np.hypot(m[0], m[2])
            d = float(np.mean(rings[0] @ m))
            g = next((g for g in groups if g[0] @ m > 0.9995 and abs(g[1] - d) < 0.05), None)
            if g is None:
                groups.append((m, d))
                continue
            off = g[1] - float(np.mean(rings[0] @ g[0]))
            if abs(off) < least:
                continue
            q = rings[0] + g[0] * off
            t = np.array([g[0][2], g[0][0]]) * [1, -1]
            u = q[:, [0, 2]] @ t
            a, b = q[u.argmin()][[0, 2]], q[u.argmax()][[0, 2]]
            if np.hypot(*(b - a)) < 0.05:
                continue
            line = LineString([a, b])
            low = float(q[:, 1].min() - base)
            on = [roads[i][1] for i in tree.query(line, "intersects") if roads[i][0].intersection(line).length > 0.2] if low < 4 else []
            best = min(on, key=lambda r: r["class"] == "service", default=None)
            out.append({"id": bid, "tile": f"{int(c[0] // 500)}_{int(c[1] // 500)}", "off": round(abs(off), 2), "clear": round(float(area.distance(line)), 2), "wide": round(line.length, 1), "low": round(low, 1),
                        "high": round(float(np.ptp(q[:, 1])), 1), "at": [round(float(v), 1) for v in (a + b) / 2], "line": [round(float(v), 3) for v in (*a, *b)], "road": best and [best["class"], best.get("name"), best["id"]]})
    tree = STRtree(real)  # does a real wall of any house stand in this plane, over part of this line?
    for h in out:
        l = LineString(np.reshape(h["line"], (2, 2)))
        z = l.buffer(0.12, cap_style="flat")
        u = np.subtract(h["line"][2:], h["line"][:2]) / l.length
        h["real"] = any(np.ptp(shapely.get_coordinates(real[i].intersection(z)) @ u) > min(0.3, 0.1 * h["wide"]) for i in tree.query(z, "intersects"))
    return k, out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--squares", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--least", type=float, default=0.5)
    ap.add_argument("--houses", type=Path)
    ap.add_argument("--jobs", type=int, default=2)
    a = ap.parse_args()
    ks = a.squares.split(",")
    with ProcessPoolExecutor(a.jobs) as p:
        R = dict(p.map(square, *zip(*[(a.raw, a.world, k, a.least) for k in ks])))
    H = [h for v in R.values() for h in v]
    if a.houses:
        H = [h for h in H if (a.houses / h["tile"]).exists()]
        drawn(a.houses, H)
        S = [h for h in H if h["drawn"] and not h["real"]]
        print("STRAY, drawn where no house has a wall:", len(S), "| over 0.3 m clear of their house:", sum(h["clear"] > 0.3 for h in S), "| on a carriageway:", sum(bool(h["road"]) for h in S))
        for h in S[:8]:
            print("  ", h["tile"], h["at"], "off", h["off"], "wide", h["wide"], "high", h["high"], "clear", h["clear"])
        D = [h for h in H if h["drawn"]]
        print("really drawn there:", len(D), "of", len(H), "| clear of their house:", sum(h["clear"] > 0.5 for h in D), "of", sum(h["clear"] > 0.5 for h in H), "| on a carriageway:", sum(bool(h["road"]) for h in D))
    a.out.write_text(json.dumps(R))
    street = [h for h in H if h["road"] and h["road"][0] != "service"]
    print(len(ks), "state squares,", len(H), "stray walls in", sum(bool(v) for v in R.values()), "state squares and", len({h["tile"] for h in H}), "tiles; clear of their house:", sum(h["clear"] > 0.5 for h in H))
    print("on a carriageway:", sum(bool(h["road"]) for h in H), Counter(h["road"][0] for h in H if h["road"]))
    for h in sorted(street, key=lambda h: h["road"][0])[:60]:
        print("  ", h["tile"], h["road"], h["at"], "off", h["off"], "wide", h["wide"], "high", h["high"])
