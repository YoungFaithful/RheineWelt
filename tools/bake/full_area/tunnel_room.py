# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""How the floors and ceilings of the built road tunnels (tubes.py) have to move for a free height of NEED everywhere.

The streets above and the ends of the tunnels stay. Every tube's floor may go up or down by `d`; floors that are one (forks, tubes side
by side) move together. Wanted: NEED between a floor and what lies over it (SLAB below the lid's street, or below the floor of the tube
above, which may go up itself), no grade above STEEP unless it is that steep already, and as little change and as few kinks as possible: a
linear programme. What cannot be had stays as `short`.

    uv run tools/bake/full_area/tunnel_room.py --world <world> --out <addition>

Writes only what changes, in the world's paths: the heights of the vertices of floors, walls, ceilings, lamps and lines in
bridges/<t>/bridges.glb and tiles/<t>/buildings_col.bin, the dug out ground (tiles/<t>/height.bin, `drops` in bridges/<t>/edit.json), the
floors' lines in bridges/crossings.json; a manifest.json with the sizes of the world's own, FILES.txt (file, bytes, md5, md5 of the file it
replaces) and plan.json. No triangle is added or taken away. Parts it does not know stay as they are. Run it once on a world.
"""
import argparse
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np
import shapely
from scipy.optimize import linprog
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import LineString

sys.path[:0] = [str(Path(__file__).parent), str(Path(__file__).parents[1])]
import drive_check as dc

NEED, SLAB, STEEP, ONE = 4.56, 0.12, 0.14, 1.3
BEND = 0.025  # change of slope per metre that a bus still takes at 50 km/h
CREST = 0.008  # the same for a car at 120 km/h that must not take off
COST = [0, 4.0, 0.05, 2.0, 600.0, 600.0, 1000.0]  # in the order of plan()'s unknowns
EDGE = 1.5
PLENTY = 0.5  # of NEED: the last half metre is worth less than a gentle crest
# a face over one tube's mouth that stands in the lane of the tube beside it: its edge goes back to that tube's wall
FACE = [((-6855.7, -7881.3), (-6852.9, -7880.05))]


class T:
    """One tube as the world has it: samples every metre."""


def load(world):
    w = dc.Solid(world)
    tubes, n = [], 0
    width = {}
    lines = json.loads((world / "bridges/crossings.json").read_text())["tubes"]
    want = {t["way"] for t in lines}
    for f in {k for t in lines for k in w.names(np.array(t["line"])[:, [0, 2]], 5)}:
        for r in json.loads((world / "tiles" / f / "data.json").read_text())["roads"]:
            if r["id"] in want:
                width[r["id"]] = r.get("width") or 6
    for e in lines:
        P = np.array(e["line"])
        at = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, [0, 2]], axis=0).T))]
        t = T()
        t.e, t.id, t.L = e, e["way"], at[-1]
        t.s = np.linspace(0, t.L, max(2, round(t.L) + 1))
        t.p = np.stack([np.interp(t.s, at, P[:, 0]), np.interp(t.s, at, P[:, 2])], 1)
        t.y = np.interp(t.s, at, P[:, 1])
        d = np.gradient(t.p, axis=0) if len(t.s) > 1 else np.zeros((1, 2))
        d /= np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        t.n = np.stack([-d[:, 1], d[:, 0]], 1)
        t.half = float(np.clip(width.get(t.id, 6), 3.8, 18)) / 2 + 0.5
        t.i = np.arange(len(t.s)) + n
        n += len(t.s)
        solid = w.near(LineString(P[:, [0, 2]]), t.half + 4)
        # where the recorded line is out of date (a road smoothed later), the floor is the lowest surface on the ground
        g = w.ground(t.p)
        own = [[v for v in c if v > g[k] - 0.1] for k, c in enumerate(dc.surfaces(solid, t.p))]
        fit = np.array([min((v for v in c if abs(v - h) < 0.4), key=lambda v: abs(v - h), default=np.nan) for c, h in zip(own, t.y)])
        if np.isnan(fit[3:-3]).mean() > 0.1 if len(fit) > 9 else False:
            low = np.array([min((v for v in c if v < g[k] + 0.6), default=np.nan) for k, c in enumerate(own)])
            print(f"recorded floor of {t.id} ({t.e['name']}) is out of date, up to {np.nanmax(np.abs(low - t.y)):.2f} m off: measured")
            fit = low
        ok = np.isfinite(fit)
        t.y = np.interp(t.s, t.s[ok], fit[ok]) if ok.any() else t.y
        # the floor as it is, its ceiling, and the first thing over the ceiling
        t.roof, t.top = np.full(len(t.s), np.nan), np.full(len(t.s), np.inf)
        for o in (-t.half + 0.7, -t.half / 2, 0.0, t.half / 2, t.half - 0.7):
            for k, c in enumerate(dc.surfaces(solid, t.p + t.n * o)):
                up = sorted(v for v in c if v > t.y[k] + 1.6)
                if up and up[0] < t.y[k] + 5.2:
                    t.roof[k] = np.nanmin([t.roof[k], up[0]])
                    over = [v for v in up if v > up[0] + 0.12]
                    if over:
                        t.top[k] = min(t.top[k], over[0])
        tubes.append(t)
    return tubes, n


def plan(tubes, n):
    y = np.concatenate([t.y for t in tubes])
    p = np.concatenate([t.p for t in tubes])
    owner = np.concatenate([np.full(len(t.i), k) for k, t in enumerate(tubes)])
    top = np.concatenate([t.top for t in tubes])
    roof = np.concatenate([t.roof for t in tubes])
    half = np.array([t.half for t in tubes])[owner]
    nn = np.concatenate([t.n for t in tubes])
    cross = shapely.linestrings(np.stack([p - nn * (half - 0.2)[:, None], p + nn * (half - 0.2)[:, None]], 1))
    tree = cKDTree(p)
    ties, over = set(), []
    for i in range(n):
        near = [j for j in tree.query_ball_point(p[i], 2 * 9.5 + 0.4) if owner[j] != owner[i]]
        best, low = {}, {}  # of every other tube: the nearest sample; the lowest whose floor crosses this ceiling
        for j in near:
            d = np.hypot(*(p[i] - p[j]))
            if y[j] - y[i] >= 2.4 and y[j] > roof[i] - 0.1 and shapely.distance(cross[i], cross[j]) < 0.5 and y[j] < low.get(owner[j], (9e9,))[0]:
                low[owner[j]] = (y[j], j)
            if d < half[i] + half[j] + 0.4 and d < best.get(owner[j], (9e9,))[0]:
                best[owner[j]] = (d, j)
        for d, j in best.values():
            apart = abs(y[i] - y[j])  # floors at different heights that only touch at the edge are not one road
            if apart < 0.35 or (apart < ONE and d < half[i] + half[j] - EDGE) or (apart < 2.4 and d < 1):
                ties.add((min(i, j), max(i, j)))
        over += [(i, j) for _, j in low.values()]
    # ends: held where no other tube goes on
    held = [e for t in tubes for e in (t.i[0], t.i[-1]) if not any(owner[j] != owner[e] and abs(y[j] - y[e]) < ONE for j in tree.query_ball_point(p[e], 1.6))]
    rows, cols, vals, rhs = [], [], [], []
    m = 0

    def le(terms, b):
        nonlocal m
        for c, v in terms:
            rows.append(m); cols.append(c); vals.append(v)
        rhs.append(b)
        m += 1
    # shift d, headroom missing up to PLENTY, |d|, kink of the shift, bend beyond BEND, crest beyond CREST, headroom missing beyond PLENTY
    D, SH, AB, K, BE, CR, S2 = (k * n for k in range(7))
    for i in range(n):
        le([(D + i, 1), (AB + i, -1)], 0)
        le([(D + i, -1), (AB + i, -1)], 0)
        if np.isfinite(top[i]):
            le([(D + i, 1), (SH + i, -1), (S2 + i, -1)], top[i] - SLAB - NEED - y[i])
    lifted = {}
    for i, j in over:
        le([(D + i, 1), (D + j, -1), (SH + i, -1), (S2 + i, -1)], y[j] - SLAB - NEED - y[i])
        lifted.setdefault(i, []).append(j)
    for t in tubes:
        w = np.maximum(np.diff(t.s), 0.05)
        g = np.diff(t.y) / w
        # the recorded floors are rounded to the centimetre: the slope over a few metres counts
        gs = np.convolve(np.pad(g, 3, mode="edge"), np.ones(7) / 7, "valid") if len(g) else g
        for k in range(len(w)):
            a, b, lim = t.i[k], t.i[k + 1], max(abs(gs[k]), STEEP) + 0.002
            le([(D + b, 1 / w[k]), (D + a, -1 / w[k])], lim - gs[k])
            le([(D + b, -1 / w[k]), (D + a, 1 / w[k])], lim + gs[k])
            if k:
                z, q = t.i[k - 1], w[k - 1]
                terms = [(D + b, 1 / w[k]), (D + a, -1 / w[k] - 1 / q), (D + z, 1 / q)]
                le(terms + [(K + a, -1)], 0)
                le([(c, -v) for c, v in terms] + [(K + a, -1)], 0)
                now = g[k] - g[k - 1]
                room = max(0.02, abs(now) + 0.02)
                le(terms, room)
                le([(c, -v) for c, v in terms], room)
                le(terms + [(BE + a, -1)], BEND - now)
                le([(c, -v) for c, v in terms] + [(CR + a, -1)], CREST + now)
                le([(c, -v) for c, v in terms] + [(BE + a, -1)], BEND + now)
    ties = sorted(ties)
    eq = coo_matrix((np.tile([1, -1], len(ties)), (np.repeat(np.arange(len(ties)), 2), np.array(ties).ravel())), (len(ties), 7 * n)) if ties else None
    cost = np.repeat(COST, n)
    lo, hi = np.r_[np.full(n, -4.0), np.zeros(6 * n)], np.r_[np.full(n, 4.0), np.full(n, PLENTY), np.full(5 * n, 60.0)]
    lo[held], hi[held] = 0, 0
    r = linprog(cost, A_ub=coo_matrix((vals, (rows, cols)), (m, 7 * n)).tocsr(), b_ub=rhs, A_eq=eq.tocsr() if eq is not None else None, b_eq=np.zeros(len(ties)) if ties else None, bounds=np.stack([lo, hi], 1), method="highs")
    if r.status:
        raise SystemExit(r.message)
    d = r.x[:n]
    new = y + d
    lim = np.fmax(top - SLAB, np.where(np.isfinite(top), roof, -np.inf))
    for i, js in lifted.items():
        lim[i] = min(lim[i], min(new[j] for j in js) - SLAB)
    for t in tubes:
        t.d, t.lim = d[t.i], lim[t.i]
        t.roof2 = np.where(np.isfinite(t.roof), np.minimum(np.maximum(t.y + t.d + NEED, t.roof), t.lim), np.nan)
    return {"over": over, "ties": ties, "held": held}


class Shift:
    """How far a vertex of a tube goes up: it is found by its place in the cross-section (tubes.draw): floor, wall, ceiling, lamp."""

    def __init__(self, tubes):
        self.tubes, self.tree = tubes, STRtree([LineString(t.p).buffer(t.half + 2.6) for t in tubes])
        for t in tubes:  # the ceiling goes on level beyond its last rib
            ok = np.flatnonzero(np.isfinite(t.roof))
            t.has = len(ok) > 0
            if t.has:
                k = np.arange(len(t.s))
                near = ok[np.abs(k[:, None] - ok[None]).argmin(1)]
                t.r0, t.r1 = np.where(np.abs(near - k) <= 4, t.roof[near], np.nan), (t.roof2 - t.roof)[near]

    def __call__(self, v, kind=None):
        """v (n, 3) -> metres up. `kind`: the material, None where it is not known (the solids)."""
        up, best = np.zeros(len(v)), np.full(len(v), np.inf)
        moves = kind is None or kind.startswith(("road_asphalt", "pave_slabs", "mark_line", "soffit", "tunnel_lamp", "concrete"))
        if not moves or not len(v):
            return up
        pts = shapely.points(v[:, 0], v[:, 2])
        for a, b in self.tree.query(pts, "intersects").T.reshape(-1, 2):
            t = self.tubes[b]
            q = v[a, [0, 2]]
            k = int(np.argmin(((t.p - q) ** 2).sum(1)))
            side = abs(float((q - t.p[k]) @ t.n[k]))
            along = float((q - t.p[k]) @ np.array([t.n[k][1], -t.n[k][0]]))
            if abs(along) > 1.2 or side > t.half + 2.5:
                continue
            beside = max(0.0, side - t.half - 0.45)  # only the plates that smooth a step reach this far (smooth.py)
            m = min(max(k + (1 if along > 0 else -1), 0), len(t.s) - 1)
            f = min(abs(along), 1.0) if m != k else 0.0
            mix = lambda z: z[k] * (1 - f) + z[m] * f
            y, h = mix(t.y), v[a, 1]
            tries = []
            if kind is None or kind.startswith(("road_asphalt", "pave_slabs", "mark_line")):
                tries.append((abs(h - y) if not -0.03 < h - y < 0.11 else 0.0, 0.2, mix(t.d)) if not beside else (abs(h - y) + 0.05 + 0.02 * beside, 0.2, mix(t.d)))
            if beside:
                pass
            elif kind is None or kind == "concrete_light":
                tries.append((abs(h - (y - 0.3)) + abs(side - t.half), 0.3, mix(t.d)))
            if not beside and y - 1.5 < h < y + 0.2 and kind in (None, "concrete"):  # what stood hidden under the floor (feet of piers) stays hidden
                tries.append((0.45, 0.5, min(mix(t.d), 0.0)))
            if not beside and t.has and np.isfinite(mix(t.r0)):
                r = mix(t.r0)
                if kind == "tunnel_lamp":
                    tries.append((max(0, abs(h - (r - 0.08)) - 0.06), 0.25, mix(t.r1)))
                elif kind is None or kind in ("soffit", "concrete_light"):
                    tries.append((abs(h - r) + abs(side - t.half), 0.35, mix(t.r1)))
                elif kind == "concrete":
                    tries.append((abs(h - r) + abs(side - t.half - 0.3), 0.35, mix(t.r1)))
                if kind is None:
                    tries.append((abs(h - r) + abs(side - t.half - 0.3), 0.35, mix(t.r1)))
                # a rib that hangs lower than its ceiling, as at many mouths
                wall = kind == "soffit" or min(abs(side - t.half), abs(side - t.half - 0.3)) < 0.12
                if wall and kind != "tunnel_lamp" and y + 1.9 < h < r + mix(t.r1) and kind in (None, "soffit", "concrete", "concrete_light"):
                    tries.append((0.4, 0.5, r + mix(t.r1) - h))
            for miss, most, by in tries:
                if miss < most and miss < best[a] - 1e-6:
                    best[a], up[a] = miss, by
        return up


def trim(v):
    for (x, z), to in FACE:
        k = np.hypot(v[:, 0] - x, v[:, 2] - z) < 0.09
        v[k, 0], v[k, 2] = to


def write(world, out, tubes):
    out.mkdir(parents=True, exist_ok=False)
    shift = Shift(tubes)
    manifest = json.loads((world / "manifest.json").read_text())
    cover = json.loads((world / "bridges/crossings.json").read_text())
    done = {}

    def put(rel, data):
        old = (world / rel).read_bytes()
        if data != old:
            f = out / rel
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
            done[rel] = (len(data), hashlib.md5(data).hexdigest(), hashlib.md5(old).hexdigest())
            return len(data) - len(old)
        return 0

    names = sorted({f"{int(x // 500)}_{int(z // 500)}" for t in tubes for dx in (-12, 12) for dz in (-12, 12) for x, z in t.p + [dx, dz]})
    grown = 0
    for name in names:
        x0, z0 = (int(v) * 500 for v in name.split("_"))
        entry = next((e for e in manifest["tiles"] if e["id"] == name), None)
        if entry is None:
            continue
        f = world / "bridges" / name / "bridges.glb"
        drawn = {}  # place of a moved part -> how far, so that the solid goes exactly with what is seen
        if f.exists():
            raw = bytearray(f.read_bytes())
            n = struct.unpack_from("<I", raw, 12)[0]
            doc = json.loads(raw[20 : 20 + n])
            for node in doc["nodes"]:
                if "mesh" not in node:
                    continue
                for p in doc["meshes"][node["mesh"]]["primitives"]:
                    a = doc["accessors"][p["attributes"]["POSITION"]]
                    w = doc["bufferViews"][a["bufferView"]]
                    v = np.frombuffer(raw, "<f4", a["count"] * 3, 28 + n + w.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, 3)
                    assert w.get("byteStride", 12) == 12 and a["componentType"] == 5126
                    up = shift(v, node["name"].rsplit("_", 1)[0]).astype("<f4")
                    if node["name"].startswith("concrete_") and not node["name"].startswith("concrete_light"):
                        trim(v)
                    drawn.update(zip(map(tuple, v[up != 0].round(2).tolist()), up[up != 0].tolist()))
                    v[:, 1] += up
                    a["min"], a["max"] = v.min(0).tolist(), v.max(0).tolist()
            text = json.dumps(doc, separators=(",", ":")).encode()
            text += b" " * (-len(text) % 4)
            body = bytes(raw[20 + n :])
            grown += put(f"bridges/{name}/bridges.glb", struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(body)) + struct.pack("<I4s", len(text), b"JSON") + text + body)
        f = world / "tiles" / name / "buildings_col.bin"
        raw = bytearray(f.read_bytes())
        nv = struct.unpack_from("<I", raw, 0)[0]
        v = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
        trim(v)
        up = shift(v)
        v[:, 1] += np.array([drawn.get(tuple(q), u) for q, u in zip(v.round(2).tolist(), up.tolist())], "<f4")
        put(f"tiles/{name}/buildings_col.bin", bytes(raw))
        # the ditch: 8 cm under the lowest floor, before and after
        h = np.fromfile(world / "tiles" / name / "height.bin", "<f4").reshape(251, 251)
        low, new, cap = (np.full(h.shape, np.inf) for _ in range(3))
        for t in tubes:
            bx = LineString(t.p).buffer(t.half + 2.1).bounds
            i0, i1 = max(0, int((bx[0] - x0) // 2)), min(250, int((bx[2] - x0) // 2) + 1)
            j0, j1 = max(0, int((bx[1] - z0) // 2)), min(250, int((bx[3] - z0) // 2) + 1)
            if i0 > i1 or j0 > j1:
                continue
            I, J = (g.ravel() for g in np.meshgrid(np.arange(i0, i1 + 1), np.arange(j0, j1 + 1)))
            q = np.stack([x0 + 2.0 * I, z0 + 2.0 * J], 1)
            dist, k = cKDTree(t.p).query(q)
            m = dist < t.half + 2.2
            np.minimum.at(low, (J[m], I[m]), t.y[k][m] - 0.08)
            np.minimum.at(new, (J[m], I[m]), (t.y + t.d)[k][m] - 0.08)
            m &= h[J, I] < t.y[k] + 0.15  # under this floor before: under it afterwards
            np.minimum.at(cap, (J[m], I[m]), (t.y + t.d)[k][m] - 0.08)
        g = np.where(np.abs(h - low) < 0.15, h + (new - np.where(np.isfinite(low), low, 0)), h)
        g = np.where(np.isfinite(low) & (h - low < 3) & (new < low - 0.02), np.minimum(g, new), g)
        g = np.where((g > cap) & (np.abs(cap - h) > 0.02), np.minimum(g, cap), g).astype("<f4")
        put(f"tiles/{name}/height.bin", g.tobytes())
        moved = np.argwhere(np.abs(g - h) > 0.0005)
        f = world / "bridges" / name / "edit.json"
        if len(moved) and f.exists():
            e = json.loads(f.read_text())
            by = {(x0 + 2 * int(i), z0 + 2 * int(j)): float(h[j, i] - g[j, i]) for j, i in moved}
            e["settle"]["drops"] = [[x, z, round(d + by.get((x, z), 0), 3)] for x, z, d in e["settle"]["drops"]]
            grown += put(f"bridges/{name}/edit.json", json.dumps(e, ensure_ascii=False, separators=(",", ":")).encode())
        entry["minY"] = round(min(entry["minY"], float(g.min())), 2)
    for t in tubes:
        P = np.array(t.e["line"])
        at = np.r_[0, np.cumsum(np.hypot(*np.diff(P[:, [0, 2]], axis=0).T))]
        t.e["line"] = [[p[0], round(float(np.interp(s, t.s, t.y + t.d)), 2), p[2]] for p, s in zip(t.e["line"], at)]
    new = {t.id: t.e["line"] for t in tubes}
    for e in cover["tubes"]:
        e["line"] = new[e["way"]]
    grown += put("bridges/crossings.json", json.dumps(cover, ensure_ascii=False).encode())
    manifest["bridges"]["bytes"] += grown
    put("manifest.json", json.dumps(manifest, indent=1, ensure_ascii=False).encode())
    (out / "FILES.txt").write_text("".join(f"{k}\t{a}\t{b}\t{c}\n" for k, (a, b, c) in sorted(done.items())))
    print(f"{len(done)} files in {len(names)} squares, {sum(v[0] for v in done.values()) / 1e6:.1f} MB")


def seal(world, out):
    """Sizes in the manifest and FILES.txt from the files as they lie in `out` (after the plates of smooth.py)."""
    manifest = json.loads((out / "manifest.json").read_text())
    base = json.loads((world / "manifest.json").read_text())
    files = sorted(str(f.relative_to(out)) for k in ("bridges", "tiles") for f in (out / k).rglob("*") if f.is_file())
    grown = sum((out / f).stat().st_size - (world / f).stat().st_size for f in files if f.startswith("bridges/"))
    manifest["bridges"]["bytes"] = base["bridges"]["bytes"] + grown
    entry = {t["id"]: t for t in manifest["tiles"]}
    for f in files:
        k = f.split("/")
        if k[0] == "tiles":
            entry[k[1]]["files"][k[2]] = (out / f).stat().st_size
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    md5 = lambda f: hashlib.md5(f.read_bytes()).hexdigest()
    (out / "FILES.txt").write_text("".join(f"{f}\t{(out / f).stat().st_size}\t{md5(out / f)}\t{md5(world / f)}\n" for f in sorted([*files, "manifest.json"])))
    print(f"sealed: {len(files) + 1} files")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--world", type=Path, required=True)
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--seal", action="store_true", help="only write the sizes and FILES.txt again")
    a = a.parse_args()
    if a.seal:
        return seal(a.world, a.out)
    tubes, n = load(a.world)
    info = plan(tubes, n)
    print(f"{len(tubes)} tubes, {n} m; {len(info['held'])} ends held, {len(info['ties'])} ties, {len(info['over'])} crossings")
    for t in sorted(tubes, key=lambda t: np.nanmin(np.r_[t.roof2 - t.y - t.d, 99])):
        free, was = t.roof2 - t.y - t.d, t.roof - t.y
        if np.isfinite(free).any():
            k = int(np.nanargmin(free))
            g = np.abs(np.diff(t.y + t.d) / np.maximum(np.diff(t.s), 0.05)).max()
            print(f"{t.id:12} {(t.e.get('name') or '')[:22]:22} {t.L:5.0f} m  was {np.nanmin(was):.2f}  now {free[k]:.2f} at {t.p[k].round().tolist()}  under 4.5 on {int((free < 4.5).sum())} m  floor {t.d.min():+.2f} {t.d.max():+.2f}  steepest {np.abs(np.diff(t.y) / np.maximum(np.diff(t.s), 0.05)).max():.2f} -> {g:.2f}")
    write(a.world, a.out, tubes)
    (a.out / "plan.json").write_text(json.dumps([{"way": t.id, "half": t.half, "s": t.s.round(3).tolist(), "p": t.p.round(3).tolist(), "y": t.y.round(3).tolist(), "d": t.d.round(4).tolist(), "roof": [None if np.isnan(v) else round(float(v), 3) for v in t.roof], "roof2": [None if np.isnan(v) else round(float(v), 3) for v in t.roof2]} for t in tubes]))


if __name__ == "__main__":
    main()
