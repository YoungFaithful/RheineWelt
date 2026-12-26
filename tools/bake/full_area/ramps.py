# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Short asphalt ramps over steps in the carriageway, where a deck, a tunnel floor and the ground do not meet at one height.

Follows every street with a step (ride_check.py), its neighbours included, and lays a wedge from the upper side down to the lower one,
as wide as the lane, with flat shoulders. Steps over 1.4 m are named and left (close_faults.py). Adds to bridges.glb and
buildings_col.bin of a finished copy. Never run it twice on the same copy: start from a fresh one. Run the checks again afterwards.

  uv run tools/bake/full_area/ramps.py --world DIR --drive drive.json --ride ride.json [--step 0.25] [--ways w1,..] [--skip w1,..] [--not-tiles FILE.json] [--dry]
"""
import argparse, json, struct, sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from shapely import STRtree
from shapely.geometry import LineString, Point

from add_drawn import add_drawn
import drive_check as dc
import osm_all
import own_folder

GRADE, MOST = 0.10, 1.4
ap = argparse.ArgumentParser()
for k in ("world", "drive", "ride"):
    ap.add_argument(f"--{k}", type=Path, required=True)
ap.add_argument("--step", type=float, default=0.25)
ap.add_argument("--ways", type=lambda t: set(t.split(",")))
ap.add_argument("--skip", type=lambda t: set(t.split(",")), default=set())
ap.add_argument("--not-tiles", type=Path)
ap.add_argument("--hand", type=Path, help="ramps_hand.json: long ramps and plates with heights set by hand, instead of the wedges")
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living")
want = {f["way"] for f in json.loads(a.ride.read_text()) if f["kind"] == "step" and abs(f["worst"]) > a.step and f["class"].startswith(CAR)}
want |= {f["way"] for k, v in json.loads(a.drive.read_text()).items() if k in ("over", "under", "through") for f in v if not f["ok"] and f["class"].startswith(CAR)}
want = (a.ways or want) - a.skip
w = dc.Solid(a.world)
f = a.world / "bridges/crossings.json"
tubes = {t["way"]: t for t in json.loads(f.read_text()).get("tubes", [])} if f.exists() else {}
roads = {r["id"]: (r, np.array(l.coords)[:, :2]) for r, l in osm_all.load()["roads"] if l.length > 0.5 and r["class"].startswith(CAR + ("service",))}
ends = [(k, e) for k, (_, p) in roads.items() for e in (0, -1)]
tree = STRtree([Point(roads[k][1][e]) for k, e in ends])


def onward(k, p, last, left):
    """The line goes on over its end into the straightest neighbour, `left` metres."""
    while left > 0:
        d = p[-1] - p[-2]
        d /= max(np.hypot(*d), 1e-6)
        best = None
        for i in tree.query(Point(p[-1]).buffer(0.6), "intersects"):
            n, e = ends[i]
            if n == last or n == k:
                continue
            q = roads[n][1] if e == 0 else roads[n][1][::-1]
            t = (q[1] - q[0]) @ d / max(np.hypot(*(q[1] - q[0])), 1e-6)
            if t > 0.75 and (best is None or t > best[0]):
                best = t, n, q
        if best is None:
            return p
        l = LineString(best[2])
        q = np.array(shapely.ops.substring(l, 0, min(left, l.length)).coords)
        p, last, left = np.concatenate([p, q[1:]]), best[1], left - l.length
    return p


def ride(q, r, inside):
    """Height of a wheel along the points: the calmest of the possible roads (as ride_check.py)."""
    g = w.ground(q)
    if np.isnan(g).any():
        return None
    top = dc.surfaces(w.near(LineString(q), 3), q)
    a_, b_ = inside
    i0, tries = dc.begin(w, r, tubes, q[a_:b_], g[a_:b_], top[a_:b_])
    i0 += a_
    best = None
    for h0 in tries:
        u = np.zeros(len(q))
        u[i0] = h0
        for way in (range(i0 + 1, len(q)), range(i0 - 1, -1, -1)):
            h = h0
            for i in way:
                h = u[i] = max([g[i], *[v for v in top[i] if v < h + 0.4]])
        if best is None or (np.abs(np.diff(u)) > 0.12).sum() < (np.abs(np.diff(best[0])) > 0.12).sum():
            best = u, top, g
    return best


def wedge(y, span, k, r, q):
    """What to lay on the road, metres: from the upper side of each step down it runs out at GRADE."""
    best = np.zeros(len(y))
    for way in (1, -1):
        u, f, z = y[::way], 0.0, np.zeros(len(y))
        for i in range(1, len(u)):
            d = u[i - 1] - u[i]
            at = i if way == 1 else len(u) - 1 - i
            f = max(f - GRADE * 0.5, 0)
            if d > 0.12 and span[0] <= at <= span[1]:
                f += d - 0.05
            elif d < -0.12:
                f = max(f + d, 0)
            if f > MOST:
                told.append((k, r.get("name"), f"step of {f:.2f} m at {np.round(q[at], 1).tolist()}"))
                while i > 0 and z[i - 1] > 0:
                    i -= 1
                    z[i] = 0
                f = -1e9  # nothing further on this side: a hole or a wall, not a step
            z[i if f > -1e8 else 0] = max(f, 0) if f > -1e8 else 0
            if f < -1e8:
                break
        best = np.maximum(best, z[::way])
    return best


tris, told = defaultdict(list), []


def lay(t):
    n = np.cross(t[1] - t[0], t[2] - t[0])
    if np.linalg.norm(n) < 1e-5:
        return
    x, z = t[:, [0, 2]].mean(0)
    name = f"{int(x // 500)}_{int(z // 500)}"
    if name in w.tiles:
        tris[name].append(t)


def by_hand(h):
    """A straight grade between two heights along the named streets, [metre, height] in order; sides: skirts down to the ground."""
    line = roads[h["ways"][0]][1]
    for k in h["ways"][1:]:
        q = roads[k][1]
        g = [(np.hypot(*(A[-1] - B[0])), A, B) for A in (line, line[::-1]) for B in (q, q[::-1])]
        d, A, B = min(g, key=lambda v: v[0])
        assert d < 1, (h["ways"], d)
        line = np.concatenate([A, B[1:]])
    if np.hypot(*(line[0] - h["start"])) > np.hypot(*(line[-1] - h["start"])):
        line = line[::-1]
    l = LineString(line)
    s = np.arange(h["at"][0][0], h["at"][-1][0] + 0.01, 1.0)
    y = np.interp(s, *np.array(h["at"], float).T)
    q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
    d = np.gradient(q, axis=0)
    n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None]
    half = h.get("half") or float(np.clip((roads[h["ways"][0]][0].get("width") or 6) / 2, 2.6, 7))
    v = np.linspace(-half, half, 5)
    pt = q[:, None] + n[:, None] * v[:, None]
    g = np.stack([w.ground(pt[:, j]) for j in range(5)], 1)
    top = [dc.surfaces(w.near(LineString(pt[:, j]), 1), pt[:, j]) for j in range(5)]
    Y = np.repeat(y[:, None], 5, 1) + 0.012
    for sg, a0, a1 in h.get("slope", []):  # [side, from metre, to metre]: there the outer strip leans down to what lies beside, for a road that branches off
        j = 4 if sg > 0 else 0
        k = np.clip(np.minimum(s - a0, a1 - s) / 8, 0, 1)
        low = np.array([max([g[i, j], *[u for u in top[j][i] if u < Y[i, j] + 0.05]]) for i in range(len(s))]) + 0.012
        Y[:, j] = np.minimum(Y[:, j], Y[:, j] * (1 - k) + low * k)
    G = lambda i, j: [pt[i, j, 0], Y[i, j], pt[i, j, 1]]
    for i in range(len(s) - 1):
        for j in range(4):
            lay(np.array([G(i, j), G(i, j + 1), G(i + 1, j)])[::-1]) if np.cross(np.subtract(G(i, j + 1), G(i, j)), np.subtract(G(i + 1, j), G(i, j)))[1] < 0 else lay(np.array([G(i, j), G(i, j + 1), G(i + 1, j)]))
            t = np.array([G(i, j + 1), G(i + 1, j + 1), G(i + 1, j)])
            lay(t if np.cross(t[1] - t[0], t[2] - t[0])[1] > 0 else t[::-1])
        for j in (0, 4) if h.get("sides", True) else ():
            f0, f1 = (min(max([g[x, j], *[u for u in top[j][x] if u < Y[x, j] + 0.05]]), Y[x, j]) - 0.3 for x in (i, i + 1))  # down to the ground or the lid below
            if max(Y[i, j] - f0, Y[i + 1, j] - f1) < 0.36:
                continue
            A, B = G(i, j), G(i + 1, j)
            C, D = [A[0], f0, A[2]], [B[0], f1, B[2]]
            for t in ((A, B, C), (B, D, C)):
                t = np.array(t)
                out = np.cross(t[1] - t[0], t[2] - t[0])[[0, 2]] @ (n[i] * v[j])
                lay(t if out > 0 else t[::-1])
    path = LineString(q).buffer(half - 0.3)
    cut = [(k, r_["class"], r_.get("name")) for k, (r_, p_) in roads.items() if k not in h["ways"] and LineString(p_).intersection(path).length > 2]
    lift = Y[:, 2] - np.array([max([g[i, 2], *[u for u in top[2][i] if u < Y[i, 2] + 0.3]]) for i in range(len(s))])
    ends_ = [[round(float(u), 2) for u in (g[i, 2], *sorted(top[2][i]))] for i in (0, -1)]
    print("  hand", h["ways"], h["why"], f"{s[0]:.0f}-{s[-1]:.0f} m of {l.length:.0f}, wide {2 * half:.1f}, steepest {np.abs(np.diff(y)).max():.3f}, over what is there {lift.min():.2f} to {lift.max():.2f}, ends {y[0]:.2f} on {ends_[0]}, {y[-1]:.2f} on {ends_[1]}; in it: {cut}")


if a.hand:
    for h in json.loads(a.hand.read_text())["ramps"]:
        by_hand(h)
    want = set()
bar = set(json.loads(a.not_tiles.read_text())) if a.not_tiles else set()
for k in sorted(want & set(roads)):
    r, p = roads[k]
    own = LineString(p).length
    f = onward(k, p, k, 20)
    b = onward(k, p[::-1], k, 20)
    line = np.concatenate([b[::-1][:len(b) - len(p)], f])
    l = LineString(line)
    s0 = LineString(b).length - own
    s = np.arange(0, l.length, 0.5)
    q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
    if len(q) < 6:
        continue
    d = np.gradient(q, axis=0)
    d = np.stack([np.convolve(np.pad(d[:, i], 2, "edge"), np.ones(5) / 5, "valid") for i in (0, 1)], 1)
    n = np.stack([-d[:, 1], d[:, 0]], 1) / np.hypot(*d.T)[:, None].clip(1e-6)
    inside = int(s0 / 0.5), max(int(s0 / 0.5) + 1, min(len(q), int((s0 + own) / 0.5) + 1))
    half = float(np.clip((r.get("width") or 5) / 2, 1.8, 4.5))
    R = [ride(q + n * v, r, inside) for v in (-1.2, 0, 1.2)]
    if any(x is None for x in R):
        told.append((k, r.get("name"), "at the edge of the world"))
        continue
    ys = np.stack([x[0] for x in R])
    for y in ys[[0, 2]]:  # beside the lane there may be a trench or a wall top: there the middle counts
        y[:] = np.where(np.abs(y - ys[1]) > 0.5, ys[1], y)
    off = np.stack([wedge(y, (inside[0] - 4, inside[1] + 4), k, r, q) for y in ys])
    off = np.maximum(off, off[1] * 0.999) * (off.max(0) > 0)
    use = off.max(0) > 0.015
    use[1:] |= off.max(0)[:-1] > 0.015  # one point more at both ends: the wedge runs out to nothing
    use[:-1] |= off.max(0)[1:] > 0.015
    if not use.any():
        continue
    Y = ys + off
    cols = np.array([-half, -1.2, 0, 1.2, half])
    H = np.full((len(q), 7), np.nan)
    XZ = np.zeros((len(q), 7, 2))
    for c_, v in enumerate(cols):
        pt = q + n * v
        g = w.ground(pt)
        top = dc.surfaces(w.near(LineString(pt), 1), pt)
        mine = Y[(0, 0, 1, 2, 2)[c_]]
        for i in np.flatnonzero(use):
            under = max([g[i] if np.isfinite(g[i]) else -1e9, *[u for u in top[i] if u < mine[i] + 0.25]])
            H[i, c_ + 1] = max(mine[i], under if under < mine[i] + 0.25 else -1e9) + 0.012
            XZ[i, c_ + 1] = pt[i]
            if c_ in (0, 4):  # shoulder, 1 to 4
                gap = float(np.clip(H[i, c_ + 1] - under, 0, 0.75))
                o = 0 if c_ == 0 else 6
                XZ[i, o] = q[i] + n[i] * (v + np.sign(v) * (0.1 + 4 * gap))
                H[i, o] = H[i, c_ + 1] - gap - 0.05
    m = 0
    for i in np.flatnonzero(use[:-1] & use[1:]):
        if s[i + 1] - s[i] > 0.6:
            continue
        for c_ in range(6):
            A, B, C, D = (np.array([XZ[x][0], H[x[0], x[1]], XZ[x][1]]) for x in ((i, c_), (i, c_ + 1), (i + 1, c_), (i + 1, c_ + 1)))
            for t in ((A, B, C), (B, D, C)):
                t = np.array(t)
                nn = np.cross(t[1] - t[0], t[2] - t[0])
                if np.linalg.norm(nn) < 1e-5 or np.abs(nn[1]) < 0.3 * np.linalg.norm(nn):
                    continue
                t = t if nn[1] > 0 else t[::-1]
                x, z = t[:, [0, 2]].mean(0)
                name = f"{int(x // 500)}_{int(z // 500)}"
                if name in w.tiles and name not in bar:
                    tris[name].append(t)
                    m += 1
    if m:
        print("  ", k, r["class"], r.get("name") or r.get("ref"), "ramps over", round(float(use.sum() * 0.5), 1), "m, highest", round(float(off.max()), 2), "m at", np.round(q[int(np.argmax(off.max(0)))], 1).tolist())
for t in sorted(set(told), key=str):
    print("   LEFT", *t)


# where one tube goes over into the next with another width or a bend, a wedge of floor is missing: a plate just under both floors
lines = {k: np.array(t["line"]) for k, t in tubes.items() if len(t["line"]) > 1}
tips = [(k, e) for k in lines for e in (0, -1)]
ttree = STRtree([Point(lines[k][e][[0, 2]]) for k, e in tips]) if tips else None
wide = lambda k: float(np.clip((roads[k][0].get("width") or 6) if k in roads else 6, 3.8, 18)) / 2 + 0.5
plates = 0
for n_, (k, e) in enumerate([] if a.hand else tips):
    P0 = lines[k][e]
    for m_ in ttree.query(Point(P0[[0, 2]]).buffer(0.6), "intersects"):
        o, e2 = tips[m_]
        if m_ <= n_ or o == k or abs(lines[o][e2][1] - P0[1]) > 0.3:
            continue
        a_, b_ = (lines[x][::-1] if y == 0 else lines[x] for x, y in ((k, e), (o, e2)))  # both run to the joint
        da, db = (v[-1][[0, 2]] - v[-2][[0, 2]] for v in (a_, b_))
        if da @ db / max(np.hypot(*da) * np.hypot(*db), 1e-6) > -0.6:
            continue  # a branch, not the same road going on
        h_ = max(wide(k), wide(o)) - 0.1
        rows = []
        for v, sg in ((a_, 1), (b_, -1)):
            l_ = np.r_[0, np.hypot(*np.diff(v[::-1][:, [0, 2]], axis=0).T).cumsum()]
            far = min(4.0, l_[-1])
            c_ = np.array([np.interp(far, l_, v[::-1][:, i]) for i in range(3)])
            d_ = (P0 - c_)[[0, 2]] * sg
            d_ /= max(np.hypot(*d_), 1e-6)
            rows.append((c_, d_))
        mid_ = rows[0][1] + rows[1][1]
        rows = [rows[0], (P0, mid_ / np.hypot(*mid_)), rows[1]]
        edge = [[np.array([c_[0] - d_[1] * h_ * q_, c_[1] - 0.02, c_[2] + d_[0] * h_ * q_]) for q_ in (-1, 1)] for c_, d_ in rows]
        for (A, B), (C, D) in zip(edge, edge[1:]):
            for t in ((A, B, C), (B, D, C)):
                t = np.array(t)
                t = t if np.cross(t[1] - t[0], t[2] - t[0])[1] > 0 else t[::-1]
                x, z = t[:, [0, 2]].mean(0)
                name = f"{int(x // 500)}_{int(z // 500)}"
                if name in w.tiles and name not in bar:
                    tris[name].append(t)
        plates += 1
print(plates, "joints between tubes closed with a plate")


if a.dry:
    sys.exit()
own_folder.no_links(a.world, [a.world / f for t in tris if (a.world / "bridges" / t / "bridges.glb").exists() for f in (f"bridges/{t}/bridges.glb", f"tiles/{t}/buildings_col.bin")])
for t, T in sorted(tris.items()):
    T = np.array(T)
    g = a.world / "bridges" / t / "bridges.glb"
    if not g.exists():
        print("   NOT BUILT, tile has no structures:", t, np.round(T[0, 0], 1).tolist())
        continue
    add_drawn(g, T)
    f = a.world / "tiles" / t / "buildings_col.bin"
    nv, nt = (int(v) for v in np.fromfile(f, "<u4", 2)) if f.exists() and f.stat().st_size > 8 else (0, 0)
    P = np.fromfile(f, "<f4", nv * 3, offset=8) if nv else np.zeros(0, "<f4")
    I = np.fromfile(f, "<u4", nt * 3, offset=8 + 12 * nv) if nt else np.zeros(0, "<u4")
    f.write_bytes(struct.pack("<II", nv + len(T) * 3, nt + len(T)) + P.tobytes() + T.astype("<f4").tobytes() + I.tobytes() + np.arange(nv, nv + len(T) * 3).astype("<u4").tobytes())
print(sum(map(len, tris.values())), "triangles in", len(tris), "tiles")
