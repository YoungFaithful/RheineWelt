# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Opens the streets at the stop Elisabethkirche and Rotterdamer Strasse, continues the tram deck near Neuss.

  OPEN: closing bars and `blocked` marks go, the lines are taken out of closed.json by hand
  MARK: a road that ends on a deck and starts under it gets `bridge`, so the road network keeps it on top
  GONE: a wrong building of the state's model goes, drawn, solid and in the data
  PLATE: the step is laid over with a plate that falls at the given slope from each high point of the lane
  DECK: the bank beside a track is carried on under the drawn track bed, over the trench

Works on a finished copy, in place; not to be run twice.

  uv run tools/bake/full_area/open_street.py --world DIR
"""
import argparse, json, struct, sys
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import drive_check as dc
from add_drawn import add_drawn
import own_folder

OPEN = {"-10_-17": ("w115095739", "w145688995"), "-17_-23": ("w203540442",), "-17_-24": ("w203540442",)}
MARK = {"-10_-17": ("w526821310", "w526821314")}
GONE = [("-17_-23", "DENWAT01D000A8rm", "10")]  # tile, building, its square of the houses: an arch that comes down in the middle of the street
# tile, way, from the end that lies on the deck?, metres along from..to, half width, slope
PLATE = [("-10_-17", "w526821310", -9, 14, 3.6, 0.06),
         ("-10_-17", "w145688995", 0, 26, 1.9, 0.06)]
DECK = [("-21_-11", -10284.0, -10195.0, -5441.0, -5433.5)]  # tile, x from..to, z from..to
CURB = [("-21_-11", (-10196.6, 38.2, -5439.7), (-10196.0, 38.9, -5434.5))]  # the end beam of the old short deck, across the track
TRENCH = (-5439.7, -5434.5)
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
a = ap.parse_args()
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(",", ":"))
DT, WIDE = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4", 5120: "i1", 5122: "<i2"}, {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def load(f):
    b = f.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    return b[:28 + n], json.loads(b[20:20 + n]), bytearray(b[28 + n:])


def view(doc, buf, k):
    q = doc["accessors"][k]
    v, d, n = doc["bufferViews"][q["bufferView"]], np.dtype(DT[q["componentType"]]), WIDE[q["type"]]
    return np.ndarray((q["count"], n), d, buf, v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or d.itemsize * n, d.itemsize))


def corners(doc, buf, nd, p):
    v = view(doc, buf, p["attributes"]["POSITION"]).astype(float)
    if doc["accessors"][p["attributes"]["POSITION"]].get("normalized"):
        v /= {5122: 32767, 5120: 127, 5123: 65535, 5121: 255}[doc["accessors"][p["attributes"]["POSITION"]]["componentType"]]
    return v * np.array(nd.get("scale", [1, 1, 1]), float) + np.array(nd.get("translation", [0, 0, 0]), float)


def solid(f):
    b = f.read_bytes()
    nv, nt = struct.unpack_from("<II", b)
    return np.frombuffer(b, "<f4", nv * 3, 8).reshape(-1, 3), np.frombuffer(b, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3)


def write(f, P, I):
    f.write_bytes(struct.pack("<II", len(P), len(I)) + P.astype("<f4").tobytes() + I.astype("<u4").tobytes())


own_folder.no_links(a.world, [a.world / f for t in OPEN for f in (f"tiles/{t}/data.json", f"barriers/{t}.json")] + [a.world / "houses" / g[0] / n for g in GONE for n in ("near.glb", "far.glb")]
                    + [a.world / "tiles" / k[0] / "buildings_col.bin" for k in GONE + PLATE + DECK + CURB] + [a.world / "bridges" / k[0] / "bridges.glb" for k in PLATE + DECK + CURB])
for t, faults in OPEN.items():
    f = a.world / "tiles" / t / "data.json"
    doc = json.loads(f.read_text())
    mine = lambda why: why.startswith("closed:") and any(k in why for k in faults)
    n = 0
    for r in doc["roads"]:
        old = r.get("blocked", [])
        new = [b for b in old if not mine(b.get("why", ""))]
        n += len(old) - len(new)
        if len(new) < len(old):
            r["blocked"] = new
            if not new:
                del r["blocked"]
        if r["id"] in MARK.get(t, ()):
            r["bridge"], r["layer"] = True, 1
    gone = [b for g, b, _ in GONE if g == t]
    had = len(doc["buildings"])
    doc["buildings"] = [b for b in doc["buildings"] if b["id"] not in gone]
    f.write_text(dump(doc))
    g = a.world / "barriers" / f"{t}.json"
    b = json.loads(g.read_text())
    runs = len(b["runs"])
    b["runs"] = [r for r in b["runs"] if not mine(r["why"])]
    g.write_text(dump(b))
    print(t, "marks taken away", n, "bars", runs - len(b["runs"]), "faces of buildings", had - len(doc["buildings"]))

for t, bid, sq in GONE:
    pts = []
    for name in ("near.glb", "far.glb"):
        f = a.world / "houses" / t / name
        head, doc, buf = load(f)
        cnt = 0
        for nd in doc["nodes"]:
            if "mesh" not in nd or sq not in nd["name"].split("_"):
                continue
            for p in doc["meshes"][nd["mesh"]]["primitives"]:
                pts.append(corners(doc, buf, nd, p))
                iv = view(doc, buf, p["indices"])
                cnt += len(iv) // 3
                iv[:, 0] = np.repeat(iv[::3, 0], 3)
        assert cnt, (name, [n["name"] for n in doc["nodes"]])
        f.write_bytes(head + bytes(buf))
        print(t, name, "faces folded away", cnt)
    q = np.concatenate(pts)
    lo, hi = q.min(0) - 0.05, q.max(0) + 0.05
    f = a.world / "tiles" / t / "buildings_col.bin"
    P, I = solid(f)
    from scipy.spatial import cKDTree
    near = cKDTree(q).query(P)[0] < 0.08
    k = near[I].all(1) & (P[I] >= lo).all((1, 2)) & (P[I] <= hi).all((1, 2))
    write(f, P, I[~k])
    T = P[I[k]]
    print(t, "solid gone", int(k.sum()), T.min((0, 1)).round(1), T.max((0, 1)).round(1))

out = {}
w = dc.Solid(a.world)
for t, way, s0, s1, half, slope in PLATE:
    r = next(r for r in json.loads((a.world / "tiles" / t / "data.json").read_text())["roads"] if r["id"] == way)
    l = LineString(np.reshape(r["line"], (-1, 2)))
    S = np.arange(s0, min(s1, l.length) + 1e-6, 0.5)
    V = np.linspace(-half, half, int(round(half * 4)) + 1)
    c = shapely.get_coordinates(shapely.line_interpolate_point(l, np.maximum(S, 0)))
    A, B = (shapely.get_coordinates(shapely.line_interpolate_point(l, np.clip(np.clip(S, 0, l.length) + d, 0, l.length))) for d in (-1.5, 1.5))
    u = (B - A) / np.hypot(*(B - A).T)[:, None]
    c += np.minimum(S, 0)[:, None] * u  # straight on before the first point
    q = (c[:, None] + V[None, :, None] * np.stack([-u[:, 1], u[:, 0]], 1)[:, None]).reshape(-1, 2)
    g, top = w.ground(q), dc.surfaces(w.near(l, half + 3), q)
    # the lane floor along the middle, from whichever end it is highest
    m, N = len(V) // 2, len(V)
    mid = [[g[i * N + m], *top[i * N + m]] for i in range(len(S))]
    L = np.full(len(S), -99.0)
    for rng in (range(len(S)), range(len(S) - 1, -1, -1)):
        h = max(v for v in mid[rng[0]] if v < min(mid[rng[0]]) + 14)
        for i in rng:
            h = max((v for v in mid[i] if h - 2 < v < h + 0.35), default=h)
            L[i] = max(L[i], h)
    Y = np.array([max([v for v in (g[i], *top[i]) if abs(v - L[i // N]) < 0.5], default=np.nan) for i in range(len(q))])
    from_ = ~np.isnan(Y) & (np.abs(np.tile(V, len(S))) <= half - 0.35)
    H = np.max(Y[from_][None] - slope * np.hypot(*(q[:, None] - q[from_][None]).transpose(2, 0, 1)), 1)
    lift = np.where(np.isnan(Y), 1.0, H - np.nan_to_num(Y))
    T = []
    X = lambda k: [q[k][0], H[k] + 0.012 if lift[k] > 0.004 else Y[k] - 0.01, q[k][1]]
    for i in range(len(S) - 1):
        for j in range(N - 1):
            e = i * N + j
            for tri in ((e, e + 1, e + N), (e + 1, e + N + 1, e + N)):
                if max(lift[k] for k in tri) > 0.004:
                    x = np.array([X(k) for k in tri])
                    T.append(x if np.cross(x[1] - x[0], x[2] - x[0])[1] > 0 else x[::-1])
    T = np.array(T)
    print(way, "plate", len(T), "y", T[:, :, 1].min().round(2), T[:, :, 1].max().round(2), "lifted at most", np.nanmax(np.where(np.isnan(Y), np.nan, lift)).round(2), "over gaps", int(np.isnan(Y).sum()))
    out.setdefault((t, "road_asphalt"), []).extend(T)

for t, x0, x1, z0, z1 in DECK:
    head, doc, buf = load(a.world / "roads" / t / "roads.glb")
    bed = np.concatenate([corners(doc, buf, nd, p)[view(doc, buf, p["indices"])[:, 0].astype(int)].reshape(-1, 3, 3)
                          for nd in doc["nodes"] if "mesh" in nd and nd["name"].startswith("tram_bed") for p in doc["meshes"][nd["mesh"]]["primitives"]])
    X, Z = np.arange(x0, x1 + 0.1, 1.0), np.arange(z0, z1 + 0.01, 0.25)
    q = np.stack(np.meshgrid(X, Z, indexing="ij"), -1).reshape(-1, 2)
    bank = w.near(LineString([(x0, (z0 + z1) / 2), (x1, (z0 + z1) / 2)]), 8)
    tb, sb, g = dc.surfaces(bed, q), dc.surfaces(bank, q), w.ground(q)
    T, H = [], np.full((len(X), len(Z)), np.nan)
    N = len(Z)
    own = np.zeros(H.shape, bool)
    for i in range(len(X)):
        want = [[v for v in tb[i * N + j] if v < 41] for j in range(N)]
        level = max(max(v) for v in want if v)
        for j in range(N):
            low = 0.12 if TRENCH[0] < Z[j] < TRENCH[1] else 1.0  # the trench's own floor is no bank
            b = [v for v in sb[i * N + j] if level - low < v < level + 0.5]
            if b and max(b) > g[i * N + j] + 0.02 and not (want[j] and max(b) < max(want[j]) - 0.05):
                H[i, j], own[i, j] = max(b), True
            elif want[j]:
                H[i, j] = max(want[j]) - 0.04
        ok = ~np.isnan(H[i])
        H[i] = np.interp(Z, Z[ok], H[i][ok])
    Y = np.where(own, H - 0.012, H).ravel()
    for i in range(len(X) - 1):
        for j in range(N - 1):
            e = i * N + j
            for tri in ((e, e + 1, e + N), (e + 1, e + N + 1, e + N)):
                if not all(own.ravel()[k] for k in tri):
                    x = np.array([[q[k][0], Y[k], q[k][1]] for k in tri])
                    T.append(x if np.cross(x[1] - x[0], x[2] - x[0])[1] > 0 else x[::-1])
    T = np.array(T)
    print("deck", t, len(T), "x", T[:, :, 0].min(), T[:, :, 0].max(), "z", T[:, :, 2].min(), T[:, :, 2].max(), "y", T[:, :, 1].min().round(2), T[:, :, 1].max().round(2))
    out.setdefault((t, "verge_grass"), []).extend(T)

for t, lo, hi in CURB:
    inside = lambda T: ((T >= lo) & (T <= hi)).all((1, 2)) & (np.ptp(T[:, :, 1], axis=1) > 0.5)
    f = a.world / "bridges" / t / "bridges.glb"
    head, doc, buf = load(f)
    for nd in doc["nodes"]:
        for p in doc["meshes"][nd["mesh"]]["primitives"] if nd.get("name", "").startswith("concrete") else ():
            iv = view(doc, buf, p["indices"])
            I = iv[:, 0].reshape(-1, 3).astype(int)
            k = inside(corners(doc, buf, nd, p)[I])
            print("end beam", nd["name"], int(k.sum()))
            I[k] = I[k][:, :1]
            iv[:, 0] = I.ravel()
    f.write_bytes(head + bytes(buf))
    f = a.world / "tiles" / t / "buildings_col.bin"
    P, I = solid(f)
    k = inside(P[I].astype(float))
    print("end beam, solid", int(k.sum()))
    write(f, P, I[~k])

for (t, kind), T in out.items():
    T = np.array(T)
    f = a.world / "tiles" / t / "buildings_col.bin"
    P, I = solid(f)
    write(f, np.concatenate([P, T.reshape(-1, 3).astype("<f4")]), np.concatenate([I, np.arange(len(T) * 3, dtype="<u4").reshape(-1, 3) + len(P)]))
    add_drawn(a.world / "bridges" / t / "bridges.glb", T, kind)
