# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Lays a thin plate over the steps between decks in the lane: from the high side it falls at --slope to the low side, along and across.

The plate only raises, and it ends by itself where it meets the road. Works on a finished copy, writes the tile's bridges.glb (drawn) and
buildings_col.bin (solid). Also takes loose scraps of paving away (HANGING) and lets a ramp under a bridge keep its own floor
(ON_OWN_FLOOR). Not to be run twice on the same copy.

  uv run tools/bake/full_area/smooth.py --world DIR [--set koe] [--slope 0.025] [--dry]
"""
import argparse, json, struct, sys
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import drive_check as dc
from add_drawn import add_drawn
import own_folder

SPOTS = [  # name, way, tile, x, z, metres of road each way that are looked at, fall of the plate if not --slope
    ("Rheinkniebruecke, ramp to town", "w151250775", "-15_-17", -7371, -8064, 24),
    ("Theodor-Heuss-Bruecke", "w58724161", "-14_-22", -6985.2, -11000, 12),
    ("Theodor-Heuss-Bruecke, way off", "w6193515", "-14_-23", -6891.7, -11065.5, 9),
    ("Theodor-Heuss-Bruecke, way off, other lane", "w38354328", "-14_-23", -6893.9, -11073.5, 8),
    ("Rheinkniebruecke, middle", "w369743466", "-15_-17", -7398, -8123, 9),
    ("Rheinkniebruecke, west", "w245377800", "-14_-16", -6957.8, -7500, 9),
    ("Rheinkniebruecke, where the ramp leaves", "w369743466", "-15_-17", -7412, -8142, 16, 0.08),
    ("Theodor-Heuss-Bruecke, crossing lane", "w1382532821", "-14_-23", -6999.2, -11001.3, 7),
    ("Hofgartenrampe, joint", "w150475683", "-13_-18", -6380.2, -8931, 4),
    ("Hofgartenrampe", "w150475683", "-13_-18", -6361, -8927, 5),
    ("Voelklinger Strasse", "w260307371", "-15_-15", -7375, -7111, 11),
    ("Voelklinger Strasse, joint", "w260307371", "-15_-15", -7376.5, -7105.1, 3),
]
LANE = {"w260307371": 2.3}  # half width of the lane where another road's floor lies in the mapped width
STAY = 4  # one vertex of the plate every 4 lines of the fine grid = 1 m
ON_OWN_FLOOR = [("-16_-17", "w143653725")]  # a ramp under a higher bridge: the game puts whatever is marked `bridge` on the topmost floor and then sees a wall across
HANGING = [("-15_-15", (-7331.5, -7225, -7314, -7199), 38.5)]  # tile, box x0 z0 x1 z1, above: scraps of paving that lean down from a higher level over nothing
KOE = [("Koenigsallee, east side", "w1092566014", "-13_-17", -6067.2, -8008, 10),
       ("Girardetbruecke, west end", "w137268123", "-13_-17", -6117.3, -8121.7, 4)]
# run after tunnel_room.py; the last number is the height of the lane that is meant, where several lie above each other
TUNNELS = [("Stadttor, way up from Voelklinger Strasse", "w421060200", "-15_-15", -7324, -7200.3, 9, 0.025, 36.4),
           ("Stadttor, way up, below", "w1507489660", "-15_-15", -7328.5, -7195, 5, 0.025, 36.2),
           ("Stadttor, crossing", "w1505824199", "-15_-15", -7332.8, -7207.8, 6, 0.025, 36.5),
           ("Stadttor, way down", "w145757728", "-15_-15", -7320.5, -7222, 9, 0.025, 36.3),
           ("Ernst-Gnoss-Strasse", "w523892632", "-15_-15", -7321, -7213.4, 5, 0.025, 36.4),
           ("Stadttor, link", "w43284410", "-15_-15", -7321.8, -7207.8, 4, 0.025, 36.6),
           ("Ernst-Gnoss-Strasse, east", "w210593910", "-15_-15", -7317, -7202.3, 5, 0.025, 36.6),
           ("Ernst-Gnoss-Strasse, east, other lane", "w421059474", "-15_-15", -7311, -7209.8, 7, 0.025, 36.6)]
KOE_SOUTH = [("Koenigsallee, south of Graf-Adolf-Platz", "w247985198", "-13_-15", -6122, -7351, 7),
             ("Koenigsallee, south of Graf-Adolf-Platz, further on", "w247985198", "-13_-15", -6110.5, -7421.8, 6)]
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--set", choices=("bridges", "koe", "koe-south", "tunnels"), default="bridges", help="which list of places")
ap.add_argument("--slope", type=float, default=0.025)
ap.add_argument("--dry", action="store_true")
ap.add_argument("--only", type=int, help="one place of the list: places that overlap are laid one after the other")
a = ap.parse_args()
if a.set == "koe":
    SPOTS, HANGING, ON_OWN_FLOOR = KOE, [], []
if a.set == "tunnels":
    SPOTS, HANGING, ON_OWN_FLOOR = TUNNELS, [], []
if a.set == "koe-south":
    SPOTS, HANGING, ON_OWN_FLOOR = KOE_SOUTH, [], []
if a.only is not None:
    SPOTS = SPOTS[a.only : a.only + 1]
w = dc.Solid(a.world)
out = {}
F = 0.25  # metres of the fine grid
for name, way, tile, x, z, reach, *fall in SPOTS:
    slope = fall[0] if fall else a.slope
    ways, half = [], 3.0
    for t in {f"{int(tile.split('_')[0]) + i}_{int(tile.split('_')[1]) + j}" for i in (-1, 0, 1) for j in (-1, 0, 1)}:
        f = a.world / "tiles" / t / "data.json"
        for r in json.loads(f.read_text())["roads"] if f.exists() else ():
            if r["id"] == way:
                ways.append(LineString(np.reshape(r["line"], (-1, 2))))
                half = LANE.get(way) or (r.get("width") or 6) / 2
    P = shapely.Point(x, z)
    l = min(ways, key=lambda v: v.distance(P))
    s0 = l.project(P)
    A, B = (np.array(l.interpolate(np.clip(s0 + d, 0, l.length)).coords[0]) for d in (-3, 3))
    u = (B - A) / np.hypot(*(B - A))
    o, n = np.array(l.interpolate(s0).coords[0]), np.array([-u[1], u[0]])
    S = np.arange(-reach - 8, reach + 8 + 1e-6, F)
    V = np.arange(-half - 6, half + 6 + 1e-6, F)
    q = (o + S[:, None, None] * u + V[None, :, None] * n).reshape(-1, 2)
    g = w.ground(q)
    top = dc.surfaces(w.near(LineString([o + S[0] * u, o + S[-1] * u]), half + 7), q)
    # the lane's own floor, followed from the spot both ways
    m0, k0, N = len(S) // 2, len(V) // 2, len(V)
    c = [[g[i * N + k0], *top[i * N + k0]] for i in range(len(S))]
    bridge = max(c[m0]) if len(top[m0 * N + k0]) else g[m0 * N + k0]
    under = [v for v in c[m0] if v < g[m0 * N + k0] + 1.0]
    h0 = max(under) if tile in ("-13_-18", "-15_-15") else bridge
    if len(fall) > 1 and fall[1] is not None:
        h0 = min([g[m0 * N + k0], *top[m0 * N + k0]], key=lambda v: abs(v - fall[1]))
    L = np.zeros(len(S))
    for rng in (range(m0, len(S)), range(m0, -1, -1)):
        h = h0
        for i in rng:
            v = [e for e in c[i] if h - 0.6 < e < h + 0.3]
            h = L[i] = max(v) if v else h
    Y = np.full(len(q), np.nan)
    for i in range(len(q)):
        v = [e for e in (g[i], *top[i]) if -0.8 < e - L[i // N] < 0.24]
        if v:
            Y[i] = max(v)
    Y = Y.reshape(len(S), N)
    lane = (np.abs(V)[None] <= half - 0.2) & (np.abs(S)[:, None] <= reach) & ~np.isnan(Y)
    ok = ~np.isnan(Y)  # the road as it would lie without the step: smoothed over 2 m
    base = ndimage.gaussian_filter(np.where(ok, Y, 0), 2 / F) / ndimage.gaussian_filter(ok.astype(float), 2 / F).clip(1e-6)
    E = Y - base
    hi = np.zeros(E.shape, bool)
    for ax in (0, 1):
        d = np.diff(E, axis=ax)
        up = [slice(None), slice(None)]; dn = [slice(None), slice(None)]
        up[ax], dn[ax] = slice(1, None), slice(None, -1)
        both = lane[tuple(up)] & lane[tuple(dn)]
        hi[tuple(up)] |= both & (d > 0.04)
        hi[tuple(dn)] |= both & (d < -0.04)
    i, j = np.nonzero(hi)
    if not len(i):
        print(name, "no step found"); continue
    env = np.full(E.shape, -9.0)
    for a0, b0 in zip(i, j):
        env = np.maximum(env, E[a0, b0] - slope * np.hypot(S[:, None] - S[a0], V[None] - V[b0]))
    row = np.where((np.abs(V)[None] <= half + 0.5) & ok, Y, -99.0).max(1)  # never higher than the lane's highest side there
    env = np.minimum(env, ndimage.maximum_filter(row, 5)[:, None] - base)
    new = np.fmax(env, ndimage.maximum_filter(np.where(np.isnan(E), -9, E), 3))
    new = np.where(np.isnan(E), np.nan, new)
    e, y, raw = E[::STAY, ::STAY], new[::STAY, ::STAY], env[::STAY, ::STAY]
    pt = q.reshape(len(S), N, 2)[::STAY, ::STAY]
    H = y + base[::STAY, ::STAY] + 0.012
    inside = (np.abs(V)[None] <= half + (0.8 if way in LANE else 0)) & (np.abs(S)[:, None] <= reach + (4 if a.set == "tunnels" else 8)) & ok
    inside = inside[::STAY, ::STAY]
    T = []
    for r in range(e.shape[0] - 1):
        for k in range(e.shape[1] - 1):
            for c3 in (((r, k), (r, k + 1), (r + 1, k)), ((r, k + 1), (r + 1, k + 1), (r + 1, k))):
                ys = np.array([y[p] for p in c3]); lift = max(raw[p] - e[p] for p in c3) if not np.isnan(ys).any() else 0
                if lift > 0.004 and (all(inside[p] for p in c3) or (np.ptp(ys) < 0.08 and a.set != "tunnels")):
                    t3 = np.array([[pt[p][0], H[p], pt[p][1]] for p in c3])
                    T.append(t3 if np.cross(t3[1] - t3[0], t3[2] - t3[0])[1] > 0 else t3[::-1])
    T = np.array(T)
    print(f"{name}: step cells {len(i)}, highest {np.nanmax(np.where(hi, E, np.nan)) - np.nanmin(np.where(lane, E, np.nan)):.2f} m over the lowest, plate {len(T)} triangles, x {T[:, :, 0].min():.1f}..{T[:, :, 0].max():.1f} z {T[:, :, 2].min():.1f}..{T[:, :, 2].max():.1f} y {T[:, :, 1].min():.2f}..{T[:, :, 1].max():.2f}, lane floor {h0:.2f}")
    for t3 in T:
        cx, cz = t3[:, [0, 2]].mean(0)
        out.setdefault(f"{int(cx // 500)}_{int(cz // 500)}", []).append(t3)
def view(doc, buf, k):
    q = doc["accessors"][k]
    v = doc["bufferViews"][q["bufferView"]]
    d, n = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4", 5120: "i1", 5122: "<i2"}[q["componentType"]]), {"SCALAR": 1, "VEC3": 3}[q["type"]]
    return np.ndarray((q["count"], n), d, buf, v.get("byteOffset", 0) + q.get("byteOffset", 0), (v.get("byteStride") or d.itemsize * n, d.itemsize))


if not a.dry:  # before the first change: a stop halfway would leave a copy that is neither old nor new
    own_folder.no_links(a.world, [a.world / f for t in [h[0] for h in HANGING] for f in (f"bridges/{t}/bridges.glb", f"roads/{t}/roads.glb", f"tiles/{t}/buildings_col.bin", f"roads/{t}/collision.bin")]
                        + [a.world / "tiles" / t / "data.json" for t, _ in ON_OWN_FLOOR] + [a.world / f for t in out for f in (f"tiles/{t}/buildings_col.bin", f"bridges/{t}/bridges.glb")])
for t, (x0, z0, x1, z1), above in HANGING:
    gone = []
    for f in (a.world / "bridges" / t / "bridges.glb", a.world / "roads" / t / "roads.glb"):
        b = f.read_bytes()
        n = struct.unpack_from("<I", b, 12)[0]
        doc, buf, cnt = json.loads(b[20:20 + n]), bytearray(b[28 + n:]), 0
        for nd in doc["nodes"]:
            if "mesh" not in nd or not any(k in nd["name"] for k in ("pave", "paving", "grass", "bank")):
                continue
            for p in doc["meshes"][nd["mesh"]]["primitives"]:
                iv = view(doc, buf, p["indices"])
                I = iv[:, 0].reshape(-1, 3).astype(int)
                T = (view(doc, buf, p["attributes"]["POSITION"]) * np.array(nd.get("scale", [1, 1, 1]), float) + np.array(nd.get("translation", [0, 0, 0]), float))[I]
                m, c = T.mean(1), np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
                k = np.flatnonzero((m[:, 0] > x0) & (m[:, 0] < x1) & (m[:, 2] > z0) & (m[:, 2] < z1) & (T[:, :, 1].max(1) > above) & (np.abs(c[:, 1]) < 0.9 * np.linalg.norm(c, axis=1)))
                k = np.array([i for i in k if (T[i, :, 1] - w.ground(T[i][:, [0, 2]])).max() > 1.5], int)
                gone += [T[i] for i in k]
                cnt += len(k)
                I[k] = I[k][:, :1]
                iv[:, 0] = I.ravel()
        if cnt and not a.dry:
            f.write_bytes(b[:28 + n] + bytes(buf))
        print("scraps taken away", f.parent.parent.name, t, cnt)
    G = np.array([v.mean(0) for v in gone])
    for f in (a.world / "tiles" / t / "buildings_col.bin", a.world / "roads" / t / "collision.bin"):
        b = f.read_bytes()
        nv, nt = struct.unpack_from("<II", b)
        I = np.frombuffer(b, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3)
        T = np.frombuffer(b, "<f4", nv * 3, 8).reshape(-1, 3)[I].astype(float)
        m, c = T.mean(1), np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
        ny = np.abs(c[:, 1]) / np.linalg.norm(c, axis=1).clip(1e-9)
        k = np.array([bool(np.linalg.norm(G - v, axis=1).min() < 0.25) for v in m]) & (ny > 0.03) & (ny < 0.9)
        print("   solid", f.parent.parent.name, int(k.sum()))
        if k.any() and not a.dry:
            f.write_bytes(struct.pack("<II", nv, int((~k).sum())) + b[8:8 + 12 * nv] + I[~k].astype("<u4").tobytes())
for t, way in ON_OWN_FLOOR:
    f = a.world / "tiles" / t / "data.json"
    doc = json.loads(f.read_text())
    k = [r for r in doc["roads"] if r["id"] == way and r.pop("bridge", None)]
    print("on its own floor now", way, len(k))
    if k and not a.dry:
        f.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
if not a.dry:
    for t, T in sorted(out.items()):
        T = np.array(T)
        f = a.world / "tiles" / t / "buildings_col.bin"
        b = f.read_bytes()
        nv, nt = struct.unpack_from("<II", b)
        P = np.concatenate([np.frombuffer(b, "<f4", nv * 3, 8).reshape(-1, 3), T.reshape(-1, 3).astype("<f4")])
        I = np.concatenate([np.frombuffer(b, "<u4", nt * 3, 8 + 12 * nv).reshape(-1, 3), np.arange(len(T) * 3, dtype="<u4").reshape(-1, 3) + nv])
        f.write_bytes(struct.pack("<II", len(P), len(I)) + P.astype("<f4").tobytes() + I.astype("<u4").tobytes())
        add_drawn(a.world / "bridges" / t / "bridges.glb", T)
        print("written", t, len(T))
