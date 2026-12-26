# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1", "matplotlib>=3.9", "pillow", "lxml", "pyproj"]
# ///
"""Bridge decks for the whole area, by one rule for all of them: every mapped road, path and railway bridge gets its surface at the
height the state measured (terrain model + normalised surface model), carried on until the ground meets it, with side walls where the
ground was cut away, a slab with abutments and piers where it is open below, railings, markings and collision.
Same files as tools/bake/bridges.py (docs/contracts/world.md, "Bridges, flyover, underpasses and passages"); its four tiles are taken over from --near and only extended.

  uv run tools/bake/full_area/decks.py --out $GAME_DATA/full/bridges [--plots DIR]
then: facade_gen.py --landmarks ... <out>, bake.py --bridges <out>
"""
import argparse
import functools
import json
import re
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import rasterio
import shapely
from scipy.ndimage import gaussian_filter1d, median_filter
from shapely import STRtree
from shapely.ops import substring
from shapely.geometry import LineString, Point, Polygon, box

import common as c
import osm_all
import tubes as road_tubes
import bridges_lib as bl
import roads_common as rc
from game_paths import GAME_DATA

CREDIT = "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW DGM1, nDOM50, LoD2 (dl-de/zero-2-0)"
FIRST = box(0, -1000, 1000, 0)  # built by bridges.py
SQUARES = None  # --squares: only these square kilometres get files; tiles beside them are read, never changed
REACH = 90  # metres searched beyond a bridge for the place where the road meets the ground
BUSY = ("motorway", "trunk", "primary", "secondary", "tertiary")
STREETS = (*BUSY, "residential", "unclassified", "living_street")
PATHS = ("footway", "path", "cycleway", "track", "pedestrian", "bridleway", "steps")
BIAS = 0.25  # metres, where a bridge has too little open road beside it
LIFT = 0.07  # surface over the ground where both meet: just over the surface the street bake laid there


class Bag(bl.Bag):
    """Any tile of the world, not only the four of the first square."""

    def add(self, kind, pos, nrm, uv, mask, chunk=250):
        if not len(pos):
            return
        m = pos.mean(1)
        k = np.floor(m[:, [0, 2]] / chunk).astype(int)
        data = np.concatenate([pos, nrm, uv, mask], 2)
        for q in np.unique(k, axis=0):
            i, j = (int(v) for v in q)
            self.d[f"{i // 2}_{j // 2}", f"{kind}_{i % 2}{j % 2}"].append(data[(k == q).all(1)])


class Store(bl.Store):
    def __init__(self):
        super().__init__()
        self.bag = Bag()


class Ground:
    """Heights of all baked tiles as one grid. `old` = as baked without bridges (what an earlier run set is taken back)."""

    def __init__(self, world, before):
        self.tiles = {d.name for d in (world / "tiles").iterdir() if (d / "height.bin").exists()}
        if SQUARES:
            self.tiles &= {f"{i + a}_{j + b}" for i, j in (map(int, t.split("_")) for t in own_tiles()) for a in (-2, -1, 0, 1, 2) for b in (-2, -1, 0, 1, 2)}
        ij = np.array([[int(v) for v in t.split("_")] for t in self.tiles])
        self.o = ij.min(0) * 500.0
        n = (ij.max(0) - ij.min(0) + 1) * 250 + 1
        self.old = np.full((n[1], n[0]), np.nan, np.float32)
        own = set(own_tiles()) if SQUARES else set()
        if own - set(self.tiles):
            sys.exit(f"no baked ground for {sorted(own - set(self.tiles))}: bake these squares first")
        terrain = None
        if own:  # the untouched ground comes from the state's heights, never from a world that may carry an older run's edits
            import bake
            have = lambda e, n: next(iter(common_raw.glob(f"dgm1_32_{e}_{n}_1_nw_*.tif")), None)
            common_raw = c.RAW_LINKS if c.RAW_LINKS.exists() else c.OWN_RAW
            around = {(int(k[:3]) + a, int(k[4:]) + b) for k in SQUARES for a in (-1, 0, 1) for b in (-1, 0, 1)}
            terrain = bake.Terrain(common_raw, sorted(q for q in around if have(*q)))
        for t in sorted(self.tiles, key=lambda t: t in own):  # own tiles last: they count on the border
            i, j = self.corner(t)
            if t in own:
                x0, z0 = (int(v) * 500 for v in t.split("_"))
                gx, gz = np.meshgrid(x0 + np.arange(251) * 2.0, z0 + np.arange(251) * 2.0)
                h = terrain.sample(gx + bake.E0, bake.N0 - gz)
                f = c.FULL / "layers" / t / "level.json"
                for px, pz, new, _ in json.loads(f.read_text())["points"] if f.exists() else ():
                    h[round((pz - z0) / 2), round((px - x0) / 2)] = new
            else:
                h = np.fromfile(world / "tiles" / t / "height.bin", "<f4").reshape(251, 251).copy()
                f = before / t / "terrain_edit.json"
                if f.exists() and not SQUARES:
                    for x, z, new, old in json.loads(f.read_text())["points"]:
                        a, b = round((z - self.o[1]) / 2) - j, round((x - self.o[0]) / 2) - i
                        if abs(h[a, b] - new) < 0.003:
                            h[a, b] = old
            self.old[j:j + 251, i:i + 251] = h
        self.now = self.old.copy()

    def corner(self, t):
        i, j = (int(v) * 500 for v in t.split("_"))
        return int((i - self.o[0]) / 2), int((j - self.o[1]) / 2)

    def _uv(self, x, z):
        u, v = (np.asarray(x, float) - self.o[0]) / 2, (np.asarray(z, float) - self.o[1]) / 2
        i, j = np.clip(u.astype(int), 0, self.now.shape[1] - 2), np.clip(v.astype(int), 0, self.now.shape[0] - 2)
        return u - i, v - j, i, j

    def at(self, x, z, h=None):
        """Same triangles as the game's terrain."""
        h = self.now if h is None else h
        a, b, i, j = self._uv(x, z)
        p, q, r, s = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
        y = np.where(a + b <= 1, p + (q - p) * a + (r - p) * b, s + (r - s) * (1 - a) + (q - s) * (1 - b))
        return np.where((a >= 0) & (a <= 1) & (b >= 0) & (b <= 1), y, np.nan)  # nothing is known beyond the grid

    def press(self, x, z, y, gap=0.04, rounds=14):
        for _ in range(rounds):
            over = self.at(x, z) - (y - gap)
            m = over > 0.001
            if not m.any():
                return 0
            a, b, i, j = self._uv(x[m], z[m])
            low = a + b <= 1
            dy = np.zeros_like(self.now)
            for p, q in ((np.where(low, j, j + 1), np.where(low, i, i + 1)), (j, i + 1), (j + 1, i)):
                np.maximum.at(dy, (p, q), over[m].astype(np.float32))
            self.now -= dy
        return int(m.sum())

    def edits(self, t):
        i, j = self.corner(t)
        a, b = self.old[j:j + 251, i:i + 251], self.now[j:j + 251, i:i + 251]
        p, q = np.nonzero(np.abs(a - b) > 0.002)
        return [[int((i + v) * 2 + self.o[0]), int((j + u) * 2 + self.o[1]), round(float(b[u, v]), 3), round(float(a[u, v]), 3)] for u, v in zip(p, q)]


@functools.cache
def own_tiles():
    return {f"{(e - 351) * 2 + i}_{(5669 - n) * 2 - 2 + j}" for e, n in (map(int, k.split("_")) for k in SQUARES) for i in (0, 1) for j in (0, 1)}


@functools.lru_cache(5)
def surface_square(e, n):
    """Measured surface height of one state square on its 0.5 m grid: terrain model + height above it."""
    raw = c.RAW_LINKS
    f, g = next(raw.glob(f"ndom50_32{e}_{n}_1_nw_*"), None), next(raw.glob(f"dgm1_32_{e}_{n}_1_nw_*.tif"), None)
    if not f or not g:
        if f"{e}_{n}" in (SQUARES or c.tiles_doc()["stateTiles"]):
            sys.exit(f"{e}_{n}: raw heights missing (ndom50 {bool(f)}, dgm1 {bool(g)})")
        return None
    with rasterio.open(f) as r:
        s = r.read(1).astype(np.float32)
        s[s < -50] = np.nan
    with rasterio.open(g) as r:
        d = r.read(1).astype(np.float32)
    k = np.clip((np.arange(s.shape[0]) * d.shape[0]) // s.shape[0], 0, d.shape[0] - 1)
    return s + d[np.ix_(k, k)]


def surface(x, z):
    x, z = np.asarray(x, float), np.asarray(z, float)
    out = np.full(x.shape, np.nan)
    e, n = 351 + np.floor(x / 1000).astype(int), 5669 + np.floor(-z / 1000).astype(int)
    for k in {(int(a), int(b)) for a, b in zip(e.ravel(), n.ravel())}:
        s = surface_square(*k)
        if s is None:
            continue
        m = (e == k[0]) & (n == k[1])
        q = s.shape[0] / 1000
        col, row = (x[m] - (k[0] - 351) * 1000) * q, (z[m] + (k[1] - 5669 + 1) * 1000) * q
        out[m] = s[np.clip(row.astype(int), 0, s.shape[0] - 1), np.clip(col.astype(int), 0, s.shape[1] - 1)]
    return out


def family(r):
    b = rc.base(r)
    return "car" if b in rc.CAR or b == "road" else "path" if b in PATHS else "rail" if b in ("rail", "tram", "light_rail") else None


def over_tunnels(ways, high, skip=()):
    """Tracks and roads over a way that the map calls a tunnel, where the ground does not carry them: because the state's
    ground shows the opening, or because `bank` cuts it open. That piece becomes a bridge. -> [(way, place in `ways`, from, to)]"""
    tun = [(r, l) for r, l in ways if r.get("tunnel") and r["id"] not in skip and r["class"] not in ("abandoned", "disused", "razed") and not FIRST.contains(l.interpolate(0.5, normalized=True))]
    tree, out = STRtree([l for _, l in tun]), []
    for k, (r, l) in enumerate(ways):
        if r.get("tunnel") or r.get("bridge") or family(r) == "path" or r["class"] in ("abandoned", "disused", "razed") or l.length < 12:
            continue
        for t in tree.query(l, "crosses"):
            r2, l2 = tun[t]
            for p in shapely.get_parts(l.intersection(l2)):
                if p.geom_type != "Point" or FIRST.contains(p):
                    continue
                m = l.project(p)
                s = np.arange(max(m - 26, 0), min(m + 26, l.length) + 1e-6, 0.5)
                q = np.array([l.interpolate(v).coords[0][:2] for v in s])
                g = high(q)
                far = np.abs(s - m) > 14
                if far.sum() < 8 or not np.isfinite(g).all():
                    continue
                ref = np.polyval(np.polyfit(s[far], g[far], 1), s)
                g2 = high(np.array([l2.coords[0][:2], l2.coords[-1][:2]], float))
                floor = float(np.interp(l2.project(p), [0, l2.length], g2)) if np.isfinite(g2).all() else np.inf
                i = int(np.argmin(np.abs(s - m)))
                span = np.abs(s - m) < 0
                for a, b in runs(ref - g > 0.3):  # the opening shows in the ground
                    if (ref - g)[a:b].max() > 0.8 and s[a] < m + 4 and s[b - 1] > m - 4:
                        span[a:b] = True
                if family(r) == "rail" and ref[i] - floor > 1.5:  # `bank` will cut it, or cover it with grass only
                    v = np.array(l2.interpolate(l2.project(p) + 1).coords[0][:2]) - np.array(l2.interpolate(l2.project(p) - 1).coords[0][:2])
                    u = q[min(i + 2, len(q) - 1)] - q[max(i - 2, 0)]
                    sin = abs(u[0] * v[1] - u[1] * v[0]) / max(np.hypot(*u) * np.hypot(*v), 1e-6)
                    span |= np.abs(s - m) < min(((r2.get("width") or 3) / 2 + 1.2) / max(sin, 0.15), 14)
                if span.any():
                    out.append((r["id"], k, max(float(s[span].min()) - 1, 1.0), min(float(s[span].max()) + 1, l.length - 1.0)))
    return out


def split(ways, spans):
    """The ways with those pieces made bridges."""
    by = defaultdict(list)
    for _, k, a, b in spans:
        by[k].append((a, b))
    out = []
    for k, (r, l) in enumerate(ways):
        if k not in by:
            out.append((r, l))
            continue
        got = []
        for a, b in sorted(by[k]):
            if got and a < got[-1][1] + 3:
                got[-1][1] = max(b, got[-1][1])
            else:
                got.append([a, b])
        at = 0.0
        for a, b in got + [[l.length, None]]:
            if a - at > 0.05:
                out.append((r, substring(l, at, a)))
            if b:
                out.append((r | {"bridge": "yes", "layer": 1, "overTunnel": True}, substring(l, a, b)))
                at = b
    return out


RANK = {k: i for i, k in enumerate(("motorway", "trunk", "primary", "secondary", "tertiary"))}


def chains(ways, what="bridge", once=False):
    """Bridge (or tunnel) ways joined where one runs on into the next, each with its way onwards at both ends.
    once: every bridge way in one chain only, larger roads first; a slip road then ends on the bridge it leaves (see `joints`)."""
    ends = defaultdict(list)
    key = lambda p: (round(p[0], 2), round(p[1], 2))
    for k, (r, l) in enumerate(ways):
        ends[key(l.coords[0])].append((k, False))
        ends[key(l.coords[-1])].append((k, True))
    used, out = set(), []

    def onward(p, d, fam, taken):
        best, turn = None, np.cos(np.radians(40))
        for k, rev in ends[key(p)]:
            r, l = ways[k]
            if k in taken or family(r) != fam or r.get("tunnel" if what == "bridge" else "bridge"):
                continue
            q = np.array(l.coords)[:, :2]
            q = q[::-1] if rev else q
            v = LineString(q).interpolate(min(6, l.length)).coords[0] - q[0]
            v = v / max(np.hypot(*v), 1e-6)
            if v @ d > turn:
                best, turn = (k, q), v @ d
        if best and once and best[0] in used and ways[best[0]][0].get(what):
            return None
        return best

    order = range(len(ways))
    if once:
        order = sorted(order, key=lambda k: (RANK.get(ways[k][0]["class"], 9), -ways[k][1].length))
    for k0 in order:
        r0, l0 = ways[k0]
        if not r0.get(what) or k0 in used:
            continue
        fam, taken = family(r0), {k0}
        used.add(k0)
        ids, p = [r0["id"]], np.array(l0.coords)[:, :2]
        span = [0.0, 0.0]  # metres of ground road before and after
        for side in (1, 0):
            p = p if side else p[::-1]
            tail = 0.0
            while tail < REACH:
                d = p[-1] - np.array(LineString(p[::-1]).interpolate(min(6, LineString(p).length)).coords[0])
                hit = onward(p[-1], d / max(np.hypot(*d), 1e-6), fam, taken)
                if not hit:
                    break
                k, q = hit
                taken.add(k)
                if ways[k][0].get(what):
                    used.add(k)
                    ids.append(ways[k][0]["id"])
                    tail = 0.0
                else:
                    tail += LineString(q).length
                p = np.concatenate([p, q[1:]])
            span[side] = tail
            p = p if side else p[::-1]
        L = LineString(p).length
        out.append({"ids": ids, "r": r0, "fam": fam, "p": p, "a": span[0], "b": L - span[1]})
    return out


def joints(ds):
    """Where a bridge ends on another bridge: d["join"] = [chain or None for its start, for its end]. -> the chains, partners first."""
    span = [LineString(d["p"]) if d["b"] - d["a"] >= LineString(d["p"]).length - 0.1 else substring(LineString(d["p"]), d["a"], d["b"]) for d in ds]
    tree = STRtree(span)
    for k, d in enumerate(ds):
        d["join"] = [None, None]
        L = LineString(d["p"]).length
        for side, free, at in ((0, d["a"] < 0.05, d["p"][0]), (1, d["b"] > L - 0.05, d["p"][-1])):
            if not free:
                continue
            q, best = Point(at), None
            for o in tree.query(q, "dwithin", 0.4):
                if o == k or ds[o]["fam"] != d["fam"]:
                    continue
                through = min(span[o].project(q), span[o].length - span[o].project(q)) > 1
                # two that end at one point: the later one takes over the earlier one's height, the earlier one keeps its own
                rank = (2 if through else 1 if o < k else 0, -o)
                best = max(best or rank, rank)
            if best:
                d["join"][side] = ds[-best[1]] if best[0] else {}
    out, left = [], list(ds)
    while left:
        ready = [d for d in left if not any(j is not None and any(j is q for q in left) for j in d["join"])] or left[:1]
        out += ready
        left = [d for d in left if not any(d is q for q in ready)]
    return out


def on_deck(o, q):
    """Height of a planned deck at points beside or on it, and whether they are on it."""
    w = np.hypot(*(o["p"][None] - q[:, None]).transpose(2, 0, 1)).argmin(1)
    t = ((q - o["p"][w]) * o["n"][w]).sum(1)
    y = np.array([np.interp(a, o["T"][i], o["Y"][i]) for a, i in zip(t, w)])
    return y, (t > o["T"][w, 0] - 0.05) & (t < o["T"][w, -1] + 0.05) & (np.hypot(*(o["p"][w] - q).T) < np.abs(t) + 1.2)


def runs(m):
    d = np.flatnonzero(np.diff(np.r_[0, np.asarray(m, int), 0]))
    return list(zip(d[::2], d[1::2]))


class Streets:
    """The carriageways the street bake laid, to take the width over from."""

    def __init__(self, world):
        self.world = world

    @functools.lru_cache(12)
    def tile(self, t):
        f = self.world / "roads" / t / "roads.glb"
        if not f.exists():
            return None, []
        tri = [p[i][:, :, :] for k, p, i in bl.read_glb(f) if k.startswith("road_")]
        tri = np.concatenate(tri) if tri else np.zeros((0, 3, 3))
        g = shapely.polygons(tri[:, :, [0, 2]]) if len(tri) else []
        return STRtree(g), tri

    def height(self, x, z):
        """Height of the street surface at points, nan without one."""
        out = np.full(len(x), np.nan)
        for t in {f"{int(a // 500)}_{int(b // 500)}" for a, b in zip(x, z)}:
            tree, tri = self.tile(t)
            if tree is None or not len(tri):
                continue
            i, j = tree.query(shapely.points(x, z), "intersects")
            p = tri[j]
            n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
            ok = np.abs(n[:, 1]) > 1e-9
            i, p, n = i[ok], p[ok], n[ok]
            np.fmax.at(out, i, p[:, 0, 1] - (n[:, 0] * (x[i] - p[:, 0, 0]) + n[:, 2] * (z[i] - p[:, 0, 2])) / n[:, 1])
        return out


def deck_width(st, d, ax):
    """(left, right) edge of the carriageway along the axis: as the street bake laid it at both ends, else from the map."""
    w = float(d["r"].get("width") or {"car": 6, "path": 2.5, "rail": 3.6}[d["fam"]])
    if d["fam"] == "rail":
        return np.full(len(ax.s), -1.9), np.full(len(ax.s), 1.9)
    if d["fam"] == "path":
        w = float(np.clip(w, 1.6, 4))
        return np.full(len(ax.s), -w / 2), np.full(len(ax.s), w / 2)
    got = []
    for s0, sgn in ((d["a"], -1), (d["b"], 1)):
        s = s0 + sgn * np.arange(2, 15, 2.0)
        s = s[(s > 1) & (s < ax.L - 1)]
        lo, hi = [], []
        ts = np.arange(-14, 14.01, 0.2)
        for v in s:
            p, n = ax.at([v])
            q = p[0] + n[0] * ts[:, None]
            m = np.isfinite(st.height(q[:, 0], q[:, 1]))
            mid = len(ts) // 2
            if not m[mid]:
                continue
            e = np.flatnonzero(~m[:mid])
            f = np.flatnonzero(~m[mid:])
            lo.append(ts[e[-1] + 1] if len(e) else -14)
            hi.append(ts[mid + f[0] - 1] if len(f) else 14)
        ok = len(lo) >= 3 and 0.6 * w - 1 <= np.median(hi) - np.median(lo) <= 1.6 * w + 2
        got.append((float(np.median(lo)), float(np.median(hi))) if ok else None)
    have = [g for g in got if g] or [(-w / 2, w / 2)]
    a, b = got[0] or have[0], got[1] or have[-1]
    f = np.clip((ax.s - d["a"]) / max(d["b"] - d["a"], 1), 0, 1)
    return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f


def fit(s, v, lim=0.35):
    """Smooth height line through the measured ones; cars, crowns and wires are left out as outliers."""
    ok = np.isfinite(v)
    if ok.sum() < 6:
        return bl.fill(v)
    u = (s - s.mean()) / max(np.ptp(s) / 2, 1)
    deg = 1 if np.ptp(s) < 25 else 2 if np.ptp(s) < 60 else 4
    w = ok.astype(float)
    for _ in range(25):
        q = np.polynomial.legendre.legfit(u[ok], v[ok], deg, w=np.sqrt(w[ok]))
        e = np.where(ok, v - np.polynomial.legendre.legval(u, q), 0)
        w = ok / (1 + (e / np.where(e > 0, 0.06, 0.15)) ** 2)  # things stand on a deck, nothing hangs under it
    f = np.polynomial.legendre.legval(u, q)
    good = ok & (np.abs(v - f) < lim)
    return f + gaussian_filter1d(np.where(good, v - f, 0), 3, mode="nearest")


class Build:
    def __init__(self, a):
        self.a = a
        self.G = Ground(a.world, a.out.with_name(a.out.name + "-applied"))  # the edits that are in the world now, not those of the last run
        self.st = Streets(a.world)
        data = osm_all.load()
        self.ways = [(r, l) for r, l in data["roads"] + data["rails"] if family(r) and l.length > 0.5]
        if SQUARES:
            zone = shapely.union_all([box(i * 500, j * 500, i * 500 + 500, j * 500 + 500) for i, j in (map(int, t.split("_")) for t in own_tiles())]).buffer(600)
            shapely.prepare(zone)
            self.ways = [v for v in self.ways if zone.intersects(v[1])]
        tubed = {self.ways[k][0]["id"] for ks in road_tubes.pick(self.ways, family) for k in ks}  # tubes.py puts the ground back over these
        self.added = over_tunnels(self.ways, lambda q: self.G.at(q[:, 0], q[:, 1], self.G.old), tubed)
        self.ways = split(self.ways, self.added)
        self.water = shapely.union_all([l.buffer((r.get("width") or 4) / 2 + 0.5) for r, l in data["waterways"]])
        self.near = {i for u in json.loads((a.near / "crossings.json").read_text())["upperLines"] for i in u["ways"]}
        self.near_lines = [np.array(u["line"], float) for u in json.loads((a.near / "crossings.json").read_text())["upperLines"]]
        self.keys = {k for r, _ in self.ways for k in r}  # maps read before 23 Dec 2026 do not tell passages from tunnels
        self.low = STRtree([l for _, l in self.ways])
        self.info, self.warn, self.S = [], [], Store()

    # ------------------------------------------------------------ geometry of each deck
    def plan(self, d):
        G = self.G
        line = LineString(d["p"])
        ax = bl.Axis(d["p"], 1.0)
        d["name"] = d["r"].get("name") or d["r"].get("ref") or d["r"]["class"]
        d["id"] = "deck-" + d["ids"][0]
        lo, hi = deck_width(self.st, d, ax)
        f = np.array([-0.4, -0.2, 0, 0.2, 0.4])
        t = lo[:, None] + (hi - lo)[:, None] * (f + 0.5)
        X, Z = ax.p[:, :1] + ax.n[:, :1] * t, ax.p[:, 1:] + ax.n[:, 1:] * t
        g = G.at(X, Z)
        inside = np.isfinite(g).all(1)
        for e in (lo - 1, hi + 1):  # the whole width has to lie on baked ground
            inside &= np.isfinite(G.at(ax.p[:, 0] + ax.n[:, 0] * e, ax.p[:, 1] + ax.n[:, 1] * e))
        m = surface(X, Z)
        # the surface model lies a constant bit over the ground model on open road: taken from the road before and behind
        out = (np.abs(ax.s - (d["a"] + d["b"]) / 2) > (d["b"] - d["a"]) / 2 + 12) & (np.abs(ax.s - (d["a"] + d["b"]) / 2) < (d["b"] - d["a"]) / 2 + 90)
        o = (m - g)[out]
        o = o[np.isfinite(o) & (o > -0.2) & (o < 0.6)]
        d["bias"] = float(np.percentile(o, 35)) if len(o) > 40 else BIAS
        m = m - d["bias"]
        k = max(1, d["fam"] == "rail" and 1)
        # lowest typical value over 5 m of road: cars, trains and wires stand above it
        pad = np.pad(m, ((2, 2), (0, 0)), constant_values=np.nan)
        win = np.stack([pad[i:len(m) + i] for i in range(5)], 1)
        with np.errstate(all="ignore"):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                top = np.nanpercentile(win.reshape(len(m), -1), 20 if d["fam"] == "rail" else 35, axis=1)
                rise = np.nanpercentile(win - g[:, None, :], 25, axis=1).max(1)  # over the ground right below, worst part of the width: abutments are skewed
                left, right = np.nanmedian(win[:, :, 0], 1), np.nanmedian(win[:, :, 4], 1)
        first = shapely.contains_xy(FIRST, ax.p[:, 0], ax.p[:, 1])
        in_span = (ax.s >= d["a"] - 0.5) & (ax.s <= d["b"] + 0.5)
        if not (in_span & inside).any():
            return None  # outside the area
        done = first & bool(set(d["ids"]) & self.near)
        if (first & in_span).any() and not done.any():
            done = first
        keep = inside & ~done
        if not (keep & in_span).any():
            return None
        i0, i1 = max(runs(keep), key=lambda q: (in_span[q[0]:q[1]].sum(), q[1] - q[0]))
        # where the road meets the ground on both sides
        drop = rise
        ia, ib = max(i0, int(np.searchsorted(ax.s, d["a"] - 0.5))), min(i1 - 1, int(np.searchsorted(ax.s, d["b"] + 0.5)) - 1)
        ends, how, bad = [], [], False
        for side, (start, step, stop) in enumerate(((ia, -1, i0), (ib, 1, i1 - 1))):
            if d["join"][side] is not None and abs(ax.s[start] - (0 if side == 0 else ax.L)) < 1.5:
                ends.append(start), how.append("join")
                continue
            if (start == stop) and 0 < stop < len(ax.s) - 1:
                ends.append(stop + step if done[stop + step] and inside[stop + step] else stop), how.append("cut")  # one row into the part built by hand
                continue
            idx = np.arange(start, stop + step, step)[:REACH]
            low = np.where(np.isfinite(drop[idx]), drop[idx], 9) < 0.16
            hit = next((q for q in range(len(idx)) if low[q:q + 3].all() and len(low[q:q + 3])), None)
            if hit is None:
                best = int(np.nanargmin(np.where(np.isfinite(drop[idx]), drop[idx], 9)))
                rest = float(drop[idx][best])
                ends.append(int(idx[best]))
                how.append("ground")
                bad |= rest > 0.5
                if rest > 0.3:
                    self.warn.append(f"{d['id']} {d['name']} {d['r']['class']}: no meeting with the ground within {len(idx)} m, {rest:.2f} m left at {np.round(ax.p[idx[best]]).tolist()}")
            else:
                ends.append(int(idx[min(hit + 1, len(idx) - 1)])), how.append("ground")
        e0, e1 = ends
        if SQUARES and how == ["ground", "ground"] and d["b"] - d["a"] < 12 and min(float(np.nan_to_num(rise[e], nan=9)) for e in ends) > 3:
            self.warn.append(f"{d['id']} {d['name']} {d['r']['class']}: hangs in the air at both ends, not built, at {np.round(ax.p[e0]).tolist()}")
            return None
        small, crowns = d["fam"] == "path" or d["r"]["class"] in ("service", "living_street"), False

        def banks(far=10):  # from the top of one bank to the top of the other
            mid = g[:, 2]
            u, v = mid[max(i0, ia - far):ia + 2], mid[ib - 1:min(i1, ib + far + 1)]
            if far > 10:  # the first place that is nearly as high: no longer than needed
                return (ia + 1 - int(np.argmax(u[::-1] > u.max() - 0.1)) if how[0] == "ground" else e0, ib - 1 + int(np.argmax(v > v.max() - 0.1)) if how[1] == "ground" else e1)
            return (max(i0, ia - far) + int(np.argmax(u)) if how[0] == "ground" else e0, ib - 1 + int(np.argmax(v)) if how[1] == "ground" else e1)

        if small and (bad or ia - e0 > 15 or e1 - ib > 15):
            e0, e1 = banks()
        elif SQUARES and d["fam"] == "car" and how == ["ground", "ground"] and d["b"] - d["a"] < 60 and e1 - e0 >= 2:
            # a street of any size below trees: no road climbs like the crowns over it
            t0 = top[e0:e1 + 1]
            y = fit(ax.s[e0:e1 + 1], t0) if np.isfinite(t0).sum() >= 3 else None
            if y is not None and (np.abs(np.gradient(y, ax.s[e0:e1 + 1])).max() > 0.13 or max(y[0] - g[e0].max(), y[-1] - g[e1].max()) > 0.6):
                e0, e1 = banks(25)
                small = crowns = True
        if e1 - e0 < 2:
            e0, e1 = max(i0, e0 - 2), min(i1 - 1, e1 + 2)
        s = ax.s[e0:e1 + 1]
        if np.isfinite(top[e0:e1 + 1]).sum() >= 3:
            y = fit(s, top[e0:e1 + 1])
            k = in_span[e0:e1 + 1]
            sure = np.abs(top[e0:e1 + 1] - y)[k] < 0.35
            if crowns or small and "join" not in how and (sure.mean() < 0.6 or np.abs(np.gradient(y, s))[k].max() > 0.35 or max(y[0] - g[e0].max(), y[-1] - g[e1].max()) > 1):  # crowns of trees were measured
                t0 = top[e0:e1 + 1]
                y = np.interp(s, [s[0], s[-1]], [g[e0].max() + 0.05, g[e1].max() + 0.05])
                mid = k & np.isfinite(t0) & (s > d["a"] + 0.12 * (d["b"] - d["a"])) & (s < d["b"] - 0.12 * (d["b"] - d["a"]))
                if d["b"] - d["a"] > 40 and mid.sum() > 20:
                    v = fit(s[mid], t0[mid])
                    if np.abs(np.gradient(v, s[mid])).max() < 0.12 and (np.abs(v - t0[mid]) < 0.35).mean() > 0.7:
                        y = gaussian_filter1d(np.interp(s, [s[0], *s[mid], s[-1]], [y[0], *v, y[-1]]), 3, mode="nearest")
                right = left = np.full(len(top), np.nan)
                self.warn.append(f"{d['id']} {d['name']} {d['r']['class']}: measured line not usable, laid straight at {np.round(ax.p[e0]).tolist()}")
        else:  # nothing measured here: straight from bank to bank
            y = np.interp(s, [s[0], s[-1]], [g[e0].max() + 0.05, g[e1].max() + 0.05])
            self.warn.append(f"{d['id']} {d['name']} {d['r']['class']}: no measured height, laid straight between its ends at {np.round(ax.p[e0]).tolist()}")
        roll = right[e0:e1 + 1] - left[e0:e1 + 1]
        wd = (hi - lo)[e0:e1 + 1] * 0.8
        roll = np.where(np.abs(roll / wd) < 0.09, roll / wd, np.nan)
        roll = gaussian_filter1d(median_filter(bl.fill(roll), 15, mode="nearest"), 8, mode="nearest") if np.isfinite(roll).any() else np.zeros(len(s))
        d |= {"ax": ax, "k": slice(e0, e1 + 1), "s": s, "p": ax.p[e0:e1 + 1], "n": ax.n[e0:e1 + 1], "lo": lo[e0:e1 + 1], "hi": hi[e0:e1 + 1],
              "y": y, "roll": roll, "how": how, "measured": top[e0:e1 + 1], "in": in_span[e0:e1 + 1], "layer": d["r"].get("layer") or 1}
        self.surface_rows(d)
        return d

    def surface_rows(self, d):
        """Heights of 7 points across; both ends run into the ground."""
        n = len(d["s"])
        f = np.linspace(0, 1, 7)
        t = d["lo"][:, None] + (d["hi"] - d["lo"])[:, None] * f
        mid = (d["lo"] + d["hi"])[:, None] / 2
        X, Z = d["p"][:, :1] + d["n"][:, :1] * t, d["p"][:, 1:] + d["n"][:, 1:] * t
        g = self.G.at(X, Z, self.G.old)
        y = d["y"][:, None] + d["roll"][:, None] * (t - mid)
        dist = [d["s"] - d["s"][0], d["s"][-1] - d["s"]]
        for side in (0, 1):
            row = 0 if side == 0 else n - 1
            if d["how"][side] == "join":
                o = d["join"][side]
                if "Y" not in o:  # not part of this area: the measured height stays
                    continue
                P = np.stack([X, Z], 2)
                yo, on = on_deck(o, P.reshape(-1, 2))
                yo, on = yo.reshape(X.shape), on.reshape(X.shape)
                order = np.arange(n) if side == 0 else np.arange(n)[::-1]
                rows = on[order].any(1)
                m = max(1, int(np.argmin(rows)) if not rows.all() else n)  # this many rows lie on the other bridge
                a, last = order[:m], order[m - 1]
                off = yo[last] - y[last]
                rest = order[m:]
                far = dist[side][rest] - dist[side][last]
                w = np.clip(1 - far / min(25.0, max(far.max(initial=1), 1)), 0, 1)
                y[a] = np.where(on[a], yo[a] - 0.012, yo[a])
                y[rest] += (w * w * (3 - 2 * w))[:, None] * off
                continue
            if d["how"][side] == "cut":
                q = [l[k] for l in self.near_lines for k in (0, -1) if np.hypot(l[k][0] - d["p"][row, 0], l[k][2] - d["p"][row, 1]) < 6]
                if not q:
                    continue
                end = np.full(7, q[0][1])
            else:
                end = g[row] + 0.045
            blend = min(12.0, d["s"][-1] / 2 + 1)
            w = np.clip(1 - dist[side] / blend, 0, 1)
            w = w * w * (3 - 2 * w)
            y = y + w[:, None] * (end - y[row])
        near = np.clip(np.minimum(*[np.where(h != "ground", 99, q) for h, q in zip(d["how"], dist)]), 0, 1)
        d["Y"] = np.maximum(y, g + 0.045 + (LIFT - 0.045) * near[:, None]) if not d["in"].all() else y
        flat = g.max(1) > d["Y"].min(1) - 1.0  # ground close below: the surface has to stay above it
        d["Y"] = np.where(flat[:, None], np.maximum(d["Y"], np.minimum(g + 0.045 + (LIFT - 0.045) * near[:, None], d["Y"] + 0.12)), d["Y"])
        d["T"], d["g"] = t, g

    def edge_y(self, d, right):
        return d["Y"][:, -1 if right else 0]

    # ------------------------------------------------------------ building
    def build(self, d, tree, decks):
        S, G, s, p, n, Y, T = self.S, self.G, d["s"], d["p"], d["n"], d["Y"], d["T"]
        N, cls, fam = len(s), rc.base(d["r"]), d["fam"]
        fast = cls in ("motorway", "trunk") or d["r"]["class"].endswith("_link")
        gmin = d["g"].min(1)
        # what runs below
        rib = d["poly"]
        depth = np.full(N, 1.2 if fast or fam == "rail" else 0.8 if fam == "car" else 0.35)
        cross, block = np.zeros(N, bool), np.zeros(N, bool)
        for k in self.low.query(rib, "intersects"):
            r, l = self.ways[k]
            if r["id"] in d["ids"] or (r.get("layer") or (1 if r.get("bridge") else 0)) >= d["layer"] or r["id"] in self.shut:
                continue
            x = l.intersection(LineString(p))
            for q in (x.geoms if hasattr(x, "geoms") else [x]):
                if q.is_empty or q.geom_type != "Point":
                    continue
                i = int(np.argmin(np.hypot(*(p - [q.x, q.y]).T)))
                u = float(G.at(q.x, q.y))
                room = float(Y[i].min() - u)
                need = {"car": 4.2, "rail": 5.0, "path": 2.3}[family(r)]
                if room < 1.2:
                    continue  # a crossing at grade or a map line drawn through
                half = (r.get("width") or 4) / 2 + 1.2
                j = np.abs(s - s[i]) < half * 1.4
                cross |= j
                block |= np.abs(s - s[i]) < half + 1.2
                depth[np.abs(s - s[i]) < 60] = np.minimum(depth[np.abs(s - s[i]) < 60], max(0.25, room - need))
                d["below"].append({"way": r["id"], "class": r["class"], "name": r.get("name") or r.get("ref"), "clear": round(room - float(depth[i]), 2)})
        depth = gaussian_filter1d(depth, 4, mode="nearest") if len(set(depth)) > 1 else depth
        if not self.water.is_empty:
            block |= shapely.contains_xy(self.water, p[:, 0], p[:, 1])
        gap = Y.min(1) - depth - gmin
        opened = (d["in"] | cross) & (gap > 0.3)
        for a, b in runs(~opened):
            if a > 0 and b < N and s[b - 1] - s[a] < 3:
                opened[a:b] = True
        for a, b in runs(opened):
            if s[b - 1] - s[a] < 2:
                opened[a:b] = False
        raised = (Y.min(1) - gmin > 0.25) | opened  # needs an edge and a wall
        # ---- surface
        z7 = np.stack([T, Y], 2)
        kind = {"car": "road_asphalt", "rail": "ballast"}.get(fam) or {"asphalt": "path_asphalt", "paving_stones": "path_paving", "gravel": "path_gravel", "compacted": "path_gravel", "fine_gravel": "path_gravel", "ground": "path_gravel", "dirt": "path_gravel"}.get(d["r"].get("surface"), "path_asphalt" if cls == "cycleway" else "path_concrete")
        sett = d["r"].get("surface") in ("sett", "cobblestone")
        S.sweep("drive_sett" if sett and fam == "car" else kind, p, n, s, z7, smooth=True, solid=True)
        # ---- edges
        pave = fam == "car" and not fast and cls not in ("service", "living_street")
        near = {}
        for right in (False, True):
            sg = 1 if right else -1
            e, ye = T[:, -1 if right else 0], self.edge_y(d, right)
            fill, free = np.zeros(N), np.ones(N, bool)
            for i in range(N):
                for r in (0.05, 0.5, 1.0, 1.6, 2.4):
                    q = p[i] + n[i] * (e[i] + sg * r)
                    hit = False
                    for k in tree.query(Point(q), "intersects"):
                        o = decks[k]
                        if o is d:
                            continue
                        w = int(np.argmin(np.hypot(*(o["p"] - q).T)))
                        if abs(float(o["Y"][w].mean()) - ye[i]) < 0.7:
                            hit = True
                            yo = float(np.interp((q - o["p"][w]) @ o["n"][w], o["T"][w], o["Y"][w]))
                            break
                    if hit:
                        free[i], fill[i] = False, r if r > 0.05 else 0
                        d["_yo"][right][i] = yo
                        break
            near[right] = free
            for a, b in runs(~free & (fill > 0)):  # strip between two decks
                if b - a > 1:
                    q = np.stack([np.stack([e, ye], 1), np.stack([e + sg * fill, d["_yo"][right]], 1)][:: 1 if right else -1], 1)[a:b]
                    S.sweep(kind if fam != "car" else "road_asphalt", p[a:b], n[a:b], s[a:b], q, solid=True)
            for a, b in runs(raised & free):
                a, b = max(a - (a > 0 and (not SQUARES or free[a - 1])), 0), min(b + (b < N and (not SQUARES or free[min(b, N - 1)])), N)  # not into the mouth of a slip road
                if b - a < 3:
                    continue
                sl = slice(a, b)
                up = np.clip(np.minimum(s[sl] - s[a] if a else 9, s[b - 1] - s[sl] if b < N else 9) / 2 + (0 if a or b < N else 1), 0, 1)
                P, Nn, ss, e0, y0 = p[sl], n[sl], s[sl], e[sl], ye[sl]
                pw = 1.5 if pave and not self.path_beside(d, right, a, b) else 0.0
                kb = 0.12 * up
                cap = 0.55 if fast else 0.35 if fam == "car" else 0.2
                rows = [(0, 0), (0, kb)]
                if pw:
                    S.sweep("kerb", P, Nn, ss, self.prof(e0, y0, sg, [(0, 0), (0, kb), (0.15, kb)]), solid=True)
                    S.sweep("pave_slabs", P, Nn, ss, self.prof(e0, y0, sg, [(0.15, kb), (pw, kb + 0.02)]), solid=True)
                    rows = [(pw, kb + 0.02), (pw, kb + 0.14 * up)]
                w0, h0 = rows[-1]
                bottom = np.where(opened[sl], Y[sl].min(1) - depth[sl], np.minimum(gmin[sl], self.side_ground(p[sl], n[sl], e0 + sg * (w0 + cap))) - 0.6) - y0
                bottom = np.minimum(bottom, -0.05)
                S.sweep("concrete_light", P, Nn, ss, self.prof(e0, y0, sg, rows + [(w0 + cap, h0)]), solid=True)
                # outer face with a break where open and walled parts meet
                for u, v in runs(opened[sl]) + runs(~opened[sl]):
                    v = min(v + 1, b - a) if not opened[sl][u] else v
                    u = max(u - 1, 0) if not opened[sl][u] else u
                    if v - u > 1:
                        bt = bottom[u:v].copy()
                        if not opened[sl][min(u + 1, v - 1)]:
                            bt = np.minimum(bt, np.median(bt)) if v - u < 4 else bt
                            bt[0], bt[-1] = min(bt[0], bt[1]), min(bt[-1], bt[-2])
                        hh = h0[u:v] if np.ndim(h0) else h0
                        S.sweep("concrete", P[u:v], Nn[u:v], ss[u:v], self.prof(e0[u:v], y0[u:v], sg, [(w0 + cap, hh), (w0 + cap, bt)]), mask=[0.3, 1], solid=True)
                d["edge"][right] = np.maximum(d["edge"][right], np.where((np.arange(N) >= a) & (np.arange(N) < b), w0 + cap, 0))
                # railing where it is high above the ground outside
                out = self.side_ground(P, Nn, e0 + sg * (w0 + cap + 1.2))
                high = (y0 - out > 0.6) | opened[sl]
                line = np.stack([P[:, 0] + Nn[:, 0] * (e0 + sg * (w0 + cap / 2)), y0 + h0, P[:, 1] + Nn[:, 1] * (e0 + sg * (w0 + cap / 2))], 1)
                for u, v in runs(high):
                    if v - u < 3:
                        continue
                    if fast:
                        self.guard(P[u:v], Nn[u:v], ss[u:v], e0[u:v] + sg * (w0 + 0.22), line[u:v, 1], sg)
                    else:
                        q = np.array(LineString(line[u:v]).simplify(0.03).coords)
                        bl.railing(S, q, height=1.0 if fam != "rail" else 1.1, post=2.5, bars=[0.35, 0.68])
        # ---- slab, abutments, piers
        outer = [T[:, 0] - d["edge"][False], T[:, -1] + d["edge"][True]]
        under = Y.min(1) - depth
        for a, b in runs(opened):
            if b - a < 2:
                continue
            sl = slice(a, b)
            S.sweep("soffit", p[sl], n[sl], s[sl], np.stack([np.stack([outer[1][sl], under[sl]], 1), np.stack([outer[0][sl], under[sl]], 1)], 1), mask=[0.3, 1])
            for i, sgn in ((a, 1), (b - 1, -1)):
                if (i == 0 and d["how"][0] != "ground") or (i == N - 1 and d["how"][1] != "ground"):
                    continue
                f = np.array([n[i][1], 0, -n[i][0]]) * sgn
                l, r = p[i] + n[i] * outer[0][i], p[i] + n[i] * outer[1][i]
                base = float(np.nanmin(G.at(*np.array([l, r, p[i]]).T))) - 0.6
                if under[i] - base > 0.1:
                    S.face("concrete", [[l[0], base, l[1]], [r[0], base, r[1]], [r[0], under[i], r[1]], [l[0], under[i], l[1]]], solid=True, normal=f, mask=0.4)
            L = s[b - 1] - s[a]
            cnt = int(np.ceil(L / 24)) - 1
            for q in range(cnt):
                want = s[a] + L * (q + 1) / (cnt + 1)
                ok = [i for i in range(a + 4, b - 4) if not block[i] and abs(s[i] - want) < 9 and under[i] - gmin[i] > 1.5]
                if not ok:
                    continue
                i = min(ok, key=lambda i: abs(s[i] - want))
                w = outer[1][i] - outer[0][i]
                for t in ([0.0] if w < 6 else [-0.28 * w, 0.28 * w]):
                    at = p[i] + n[i] * ((outer[0][i] + outer[1][i]) / 2 + t)
                    if self.hits_way(at, d):
                        continue
                    S.box("concrete", at, n[i], (min(1.2, w * 0.5), 0.9), float(G.at(*at)) - 0.5, under[i] + 0.02)
                    d["piers"] += 1
        # ---- on top
        if fam == "rail":
            self.track(d)
        elif fam == "car":
            self.marks(d, fast, cls)
        d["openMetres"] = round(float(sum(s[b - 1] - s[a] for a, b in runs(opened))), 1)
        d["opened"] = opened

    def prof(self, e, y, sg, pts):
        """Profile across the edge (outward steps, height over the edge), turned so that its visible side is outside or on top."""
        N = len(e)
        q = np.stack([np.stack([e + sg * np.broadcast_to(a, N), y + np.broadcast_to(h, N)], 1) for a, h in pts], 1)
        return q if sg > 0 else q[:, ::-1]

    def side_ground(self, p, n, off):
        return self.G.at(p[:, 0] + n[:, 0] * off, p[:, 1] + n[:, 1] * off)

    def hits_way(self, at, d):
        for k in self.low.query(Point(at).buffer(9), "intersects"):
            r, l = self.ways[k]
            if r["id"] not in d["ids"] and not r.get("bridge") and (not r.get("tunnel") or family(r) == "car") and l.distance(Point(at)) < (r.get("width") or 4) / 2 + 1.1:
                return True
        return False

    def path_beside(self, d, right, a, b):
        i = (a + b) // 2
        q = Point(d["p"][i] + d["n"][i] * (d["T"][i, -1 if right else 0] + (1.6 if right else -1.6)))
        return any(family(self.ways[k][0]) == "path" and self.ways[k][0].get("bridge") for k in self.low.query(q.buffer(2.2), "intersects"))

    def guard(self, p, n, s, off, y, sg):
        """Steel guard rail: beam and posts."""
        o = lambda a, h: np.stack([off + a, y + h], 1)
        S = self.S
        S.sweep("galvanised", p, n, s, np.stack([o(-0.04, 0.42), o(-0.04, 0.74), o(0.04, 0.74), o(0.04, 0.42), o(-0.04, 0.42)], 1), solid=True)
        for v in np.arange(s[0] + 1, s[-1], 4.0):
            i = int(np.argmin(np.abs(s - v)))
            S.box("galvanised", p[i] + n[i] * (off[i] + sg * 0.1), n[i], (0.1, 0.06), y[i] - 0.05, y[i] + 0.7, solid=False, mask=(0, 0))

    def ribbon(self, d, t, w, s0, s1, kind, up, solid=False, step=2.0):
        """A strip of width w at offset t(s) of the deck, lying `up` over its surface."""
        ss = np.linspace(s0, s1, max(2, int(np.ceil((s1 - s0) / step)) + 1))
        ax = [np.interp(ss, d["s"], d["p"][:, k]) for k in (0, 1)]
        nn = [np.interp(ss, d["s"], d["n"][:, k]) for k in (0, 1)]
        i = np.clip(np.searchsorted(d["s"], ss) - 1, 0, len(d["s"]) - 2)
        f = (ss - d["s"][i]) / (d["s"][i + 1] - d["s"][i])
        rows = []
        for o in (-w / 2, w / 2):
            to = t(ss) + o
            ya = np.array([np.interp(v, d["T"][k], d["Y"][k]) for k, v in zip(i, to)])
            yb = np.array([np.interp(v, d["T"][k + 1], d["Y"][k + 1]) for k, v in zip(i, to)])
            rows.append(np.stack([to, ya + (yb - ya) * f + up], 1))
        return np.stack(ax, 1), np.stack(nn, 1), ss - s0, np.stack(rows, 1), kind

    def marks(self, d, fast, cls):
        r, s = d["r"], d["s"]
        busy = cls in BUSY and (fast or (r.get("maxspeed") or 50) > 30)
        lo, hi = (lambda v: np.interp(v, s, d["lo"])), (lambda v: np.interp(v, s, d["hi"]))
        width = float(np.median(d["hi"] - d["lo"]))
        lanes = int(r.get("lanes") or (2 if width >= 5.5 and not r.get("oneway") else 1))
        hard = float(np.clip(width - lanes * 3.75 - 0.5, 0, 3)) if r["class"] == "motorway" else 0.0
        put = lambda t, w, a, b: self.S.sweep("mark_line", *(q := self.ribbon(d, t, w, a, b, "mark_line", 0.012))[:3], q[3])
        if busy:
            dash, gap = (6, 12) if cls == "motorway" else (4, 8) if cls == "trunk" else (3, 6)
            for i in range(1, lanes):
                t = lambda v, f=i / lanes: lo(v) + (hi(v) - lo(v) - hard) * f
                for a in np.arange(s[0] + 1, s[-1] - 1, dash + gap):
                    put(t, 0.12, a, min(a + dash, s[-1]))
        if fast:
            for t in (lambda v: lo(v) + 0.45, lambda v: hi(v) - max(hard, 0.45)):
                put(t, 0.15, s[0], s[-1])

    def track(self, d):
        s, S = d["s"], self.S
        gauge = (d["r"].get("gauge") or 1435) / 1000
        gauge = gauge if 0.5 < gauge < 2 else 1.435
        for sg in (-1, 1):
            P, n, ss, rows, _ = self.ribbon(d, lambda v: np.full(len(v), sg * (gauge / 2 + 0.035)), 0.07, s[0], s[-1], "rail", 0.0)
            a, b = rows[:, 0], rows[:, 1]
            h = np.array([0, 0.17])
            S.sweep("rail", P, n, ss, np.stack([a, a + h, b + h, b], 1))
        for v in np.arange(s[0] + 0.3, s[-1], 0.6):
            i = int(np.clip(np.searchsorted(s, v), 0, len(s) - 1))
            y = float(np.interp(v, s, d["Y"][:, 3]))
            at = [float(np.interp(v, s, d["p"][:, k])) for k in (0, 1)]
            S.box("sleeper", at, d["n"][i] / np.hypot(*d["n"][i]), (2.6, 0.26), y - 0.02, y + 0.035, solid=False, mask=(0.3, 0.2))

    # ------------------------------------------------------------ all of it
    def run(self):
        decks = []
        for d in joints(chains(self.ways, once=bool(SQUARES))) if SQUARES else [q | {"join": [None, None]} for q in chains(self.ways)]:
            d["below"], d["piers"] = [], 0
            if self.plan(d):
                n = len(d["s"])
                d["_yo"], d["edge"] = {False: np.zeros(n), True: np.zeros(n)}, {False: np.zeros(n), True: np.zeros(n)}
                q = np.stack([d["p"] + d["n"] * d["lo"][:, None], d["p"] + d["n"] * d["hi"][:, None]], 1)
                d["poly"] = shapely.union_all(shapely.make_valid(shapely.polygons(np.stack([q[:-1, 0], q[:-1, 1], q[1:, 1], q[1:, 0]], 1)))).buffer(0.01)
                decks.append(d)
        print(len(decks), "decks", flush=True)
        if SQUARES:
            self.at_grade(decks)
        # the ground stays under every surface, and under nothing that belongs to a road below
        x, z, y = (np.concatenate(v) for v in zip(*[self.dense(d) for d in decks]))
        for d in decks:
            d["low"] = float((d["Y"].min(1) - d["g"].min(1)).max())
        before = self.G.now.copy()
        left = self.G.press(x, z, y)
        self.pressed = float(np.nanmax(before - self.G.now))
        if left:
            self.warn.append(f"ground still above {left} deck points")
        self.passages()
        self.buried()
        if SQUARES:
            self.buried_roads()
        under = {b["way"] for b in self.banks + self.tubes}
        self.shut = {r["id"] for r, _ in self.ways if r.get("tunnel")} - under
        tree = STRtree([d["poly"] for d in decks])
        for k, d in enumerate(decks):
            self.build(d, tree, decks)
        self.decks = decks
        self.checks()

    def at_grade(self, decks):
        """A path that crosses a lane beside its bridge takes the lane's height: its own, a hand higher, was a kerb across the lane."""
        cars = [d for d in decks if d["fam"] == "car"]
        for d in decks:
            if d["fam"] != "path":
                continue
            P = np.stack([d["p"][:, :1] + d["n"][:, :1] * d["T"], d["p"][:, 1:] + d["n"][:, 1:] * d["T"]], 2)
            for o in cars:
                if not o["poly"].intersects(d["poly"]):
                    continue
                y, on = on_deck(o, P.reshape(-1, 2))
                y, on = y.reshape(d["Y"].shape), on.reshape(d["Y"].shape)
                on &= np.abs(y - d["Y"]) < 0.6
                rows = np.flatnonzero(on.any(1))
                if not len(rows):
                    continue
                off = np.array([np.mean((y[i] + 0.012 - d["Y"][i])[on[i]]) for i in rows])
                far = np.abs(d["s"][:, None] - d["s"][rows])
                k = far.argmin(1)
                Y = d["Y"] + (off[k] * np.clip(1 - far.min(1) / 4, 0, 1))[:, None]
                d["Y"] = np.where(on, y + 0.012, np.maximum(Y, np.minimum(d["g"] + 0.03, d["Y"])))

    # ------------------------------------------------------------ passages through houses, tunnels through banks
    def passages(self):
        """Mapped tunnels: a box cut out of the house and lined, or a cut through the bank with walls and a cover."""
        rings = []
        for t in self.G.tiles:
            for b in json.loads((self.a.world / "tiles" / t / "data.json").read_text())["buildings"]:
                r = np.array(b.get("ring") or b.get("outline") or (b.get("rings") or [None])[0] or b.get("footprint"), float).reshape(-1, 2)
                if len(r) > 2 and not (SQUARES and b["fn"].startswith(("53001", "51009_1610", "51009_1611"))):  # the state's bridges and roofs on posts are no houses
                    rings.append(shapely.make_valid(Polygon(r)))
        houses = STRtree(rings)
        self.carve, self.banks, self.ramps = [], [], []
        tubes = [(r["id"], l.buffer(max(float(r.get("width") or 3), 2.6) / 2 + 0.3, cap_style="flat")) for r, l in self.ways if r.get("tunnel")]
        tube = STRtree([g for _, g in tubes])
        built = road_tubes.build(self, family)
        for t in getattr(self, "tube_list", []):
            for k in range(0, len(t.ax.s) - 1, 8):
                q = slice(k, min(k + 9, len(t.ax.s)))
                a, b = t.ax.p[q][0], t.ax.p[q][-1]
                L = float(np.hypot(*(b - a)))
                if L < 0.2 or not len(houses.query(LineString([a, b]).buffer(t.half), "intersects")):
                    continue
                y1 = float(t.roof[q].max()) + 0.05 if t.closed[q].any() else float(t.y[q].max()) + 4.5
                self.carve.append({"centre": [round(float(v), 3) for v in (a + b) / 2], "along": [round(float(v), 5) for v in (b - a) / L],
                                   "half": [round(L / 2 + 0.3, 3), round(float(t.half), 3)], "y": [round(float(t.y[q].min()) - 0.4, 2), round(y1, 2)]})
        through = []  # streets under gatehouses and corners of houses that the map does not call a passage
        for r, l in self.ways if SQUARES else ():
            if r["class"] not in STREETS or r.get("tunnel") or r.get("bridge"):
                continue
            for k in houses.query(l, "intersects"):
                for g in shapely.get_parts(l.intersection(rings[k])):
                    if g.geom_type == "LineString" and g.length > 1.5:
                        s0, s1 = sorted((l.project(Point(g.coords[0])), l.project(Point(g.coords[-1]))))
                        through.append((r | {"tunnel": True, "passage": True, "width": min(float(r.get("width") or 5), 6)}, substring(l, max(s0 - 1, 0), min(s1 + 1, l.length))))
        for r, l in through:
            self.warn.append(f"{r['id']} {r.get('name') or r['class']}: street through a house, opened for {l.length:.0f} m at {[round(v) for v in l.interpolate(0.5, normalized=True).coords[0]]}")
        for r, l in [*self.ways, *through]:
            if not r.get("tunnel") or r["class"] in ("abandoned", "disused", "razed") or l.length < 1 or r["id"] in built:
                continue
            if family(r) == "rail" and l.length > 150:  # the underground and long railway tunnels: nothing to see from the street
                continue
            mid = l.interpolate(0.5, normalized=True)
            if FIRST.contains(mid):  # bridges.py has them
                continue
            fam = family(r)
            half = float(np.clip(r.get("width") or 3, 2.6 if fam == "path" else 3.4, 9)) / 2 + (0.6 if fam == "rail" else 0.25)
            high = {"car": 3.6, "path": 2.7, "rail": 5.6}[fam]
            hit = [rings[k] for k in houses.query(l, "intersects")]
            deep = "passage" in self.keys and not r.get("passage") and (r.get("layer") or 0) < 0  # below the ground, not through a house
            ax = bl.Axis(np.array(l.coords)[:, :2], 0.5)
            g = self.G.at(ax.p[:, 0], ax.p[:, 1], self.G.old)
            if not np.isfinite(g).all() or np.ptp(g) > 15:  # not measured to its end, or a height step at the rim
                continue
            # the ends lie on the ground outside: the lower of the first two metres
            g0, g1 = float(g[ax.s <= 2].min()), float(g[ax.s >= ax.L - 2].min())
            floor = g0 + (g1 - g0) * ax.s / ax.L
            if SQUARES and fam == "path" and (g - floor).max() > 1.2 and not hit:  # a footpath must not cut a street open
                thin = ax.p[(g - floor > 0.1) & (g - floor <= 2.6)]
                over = [q for q, o in self.ways if family(q) == "car" and not q.get("tunnel") and not q.get("bridge") and len(thin)
                        and o.distance(shapely.multipoints(thin)) < half + 2.8 + (q.get("width") or 5) / 2]
                if over:
                    self.warn.append(f"{r['id']} {r['class']}: tunnel left out, it would cut open {over[0]['id']} {over[0].get('name') or over[0]['class']} at {np.round(ax.p[len(ax.p) // 2]).tolist()}")
                    continue
            if (g - floor).max() > 1.2 and not hit:
                self.bank(r, ax, floor, half, high, fam)
                continue
            if deep and fam != "car":
                continue
            q = np.array(l.simplify(0.15).coords)[:, :2]
            for a, b in zip(q[:-1], q[1:]):
                L = float(np.hypot(*(b - a)))
                if L < 0.2:
                    continue
                y = self.G.at(*np.array([a, b]).T)
                self.carve.append({"centre": [round(float(v), 3) for v in (a + b) / 2], "along": [round(float(v), 5) for v in (b - a) / L],
                                   "half": [round(L / 2 + 1.6, 3), round(half, 3)], "y": [round(float(y.min()) - 0.3, 2), round(float(y.max()) + high, 2)]})
            if fam == "car" and l.length < 20:
                self.ramp(r, l)
            if hit:
                inside = shapely.contains_xy(shapely.union_all(hit).buffer(0.05), ax.p[:, 0], ax.p[:, 1])
                for i, j in runs(inside):
                    if j - i < 2:
                        continue
                    sl, o = slice(i, j), np.ones(j - i)
                    top = floor[sl] + (g[sl] - floor[sl]).max() + high
                    e = half + 0.01
                    for v in (-e, e):
                        w = ax.p[sl] + ax.n[sl] * v
                        other = np.array([any(tubes[k][0] != r["id"] for k in tube.query(Point(q).buffer(0.2), "intersects")) or l.distance(Point(q)) < half - 0.1 for q in w])  # nor across its own bend
                        for a, b in runs(~other):
                            if b - a > 1:
                                P, m = slice(i + a, i + b), np.ones(b - a)
                                lo, hi = np.stack([v * m, g[P] - 0.1], 1), np.stack([v * m, top[a:b]], 1)
                                self.S.sweep("concrete_light", ax.p[P], ax.n[P], ax.s[P], np.stack([hi, lo] if v < 0 else [lo, hi], 1), solid=True)
                    self.S.sweep("concrete_light", ax.p[sl], ax.n[sl], ax.s[sl], np.stack([np.stack([v * o, top], 1) for v in (e, -e)], 1), solid=True)

    def ramp(self, r, l):
        """Garage passage where the ground jumps: a ramp from the upper to the lower side, as steep as a garage's."""
        q = np.array(l.coords)[:, :2]
        a, b = (q[0] - q[1]) / np.hypot(*(q[0] - q[1])), (q[-1] - q[-2]) / np.hypot(*(q[-1] - q[-2]))
        ax = bl.Axis(np.concatenate([[q[0] + a * 10], q, [q[-1] + b * 10]]), 0.5)
        g = np.stack([self.G.at(*(ax.p + ax.n * v).T, self.G.old) for v in (-1.5, 0, 1.5)], 1)
        inner = (ax.s > 8.5) & (ax.s < ax.L - 8.5)
        if not np.isfinite(g).all() or np.abs(np.gradient(g[:, 1], ax.s))[inner].max() < 0.55:
            return
        top = g.max(1) + 0.05
        y = np.max(top[None, :] - 0.38 * np.abs(ax.s[:, None] - ax.s[None, :]), 1)  # never steeper than 0.38, never under the ground
        for i, j in runs(y - g.min(1) > 0.12):
            i, j = max(i - 1, 0), min(j + 1, len(y))
            if j - i < 3:
                continue
            P, o = slice(i, j), np.ones(j - i)
            args = (ax.p[P], ax.n[P], ax.s[P])
            low = g[P].min(1) - 0.4
            col = lambda v, h: np.stack([v * o, h], 1)
            self.S.sweep("drive_asphalt", *args, np.stack([col(-1.5, y[P]), col(1.5, y[P])], 1), solid=True)
            self.S.sweep("concrete", *args, np.stack([col(-1.5, low), col(-1.5, y[P])], 1), solid=True)
            self.S.sweep("concrete", *args, np.stack([col(1.5, y[P]), col(1.5, low)], 1), solid=True)
            self.ramps.append({"way": r["id"], "metres": round(float(ax.s[j - 1] - ax.s[i]), 1), "over": round(float((y - g[:, 1])[P].max()), 2), "at": np.round(q[0]).tolist()})

    def buried(self):
        """Tracks under a bridge that the state's ground fills up to the deck: opened like a tunnel through a bank."""
        over = [l.buffer((r.get("width") or 5) / 2 + 1) for r, l in self.ways if r.get("bridge") and family(r) == "car"]
        tree = STRtree(over)
        for r, l in self.ways:
            if family(r) != "rail" or r.get("tunnel") or r.get("bridge") or l.length < 60:
                continue
            k = tree.query(l, "crosses")
            if not len(k):
                continue
            for part in shapely.get_parts(l.intersection(shapely.union_all([over[i] for i in k]).buffer(12))):
                e = sorted(l.project(Point(q)) for q in shapely.get_coordinates(part))
                s = np.arange(max(e[0] - 90, 0), min(e[-1] + 90, l.length), 0.5)
                q = shapely.get_coordinates(shapely.line_interpolate_point(l, s))
                g = self.G.at(q[:, 0], q[:, 1], self.G.old)
                far = np.isfinite(g) & ((s < e[0] - 40) | (s > e[-1] + 40))
                if far.sum() < 20 or FIRST.contains(part):
                    continue
                ref = float(np.percentile(g[far], 20))
                for a, b in runs(np.nan_to_num(g - ref, nan=0) > 0.5):
                    if (g - ref)[a:b].max() < 3.5 or b - a < 8 or s[b - 1] < e[0] or s[a] > e[-1]:
                        continue
                    a, b = max(a - 8, 0), min(b + 8, len(s))
                    ax = bl.Axis(q[a:b], 0.5)
                    lo = [float(np.nanmin(v)) for v in (g[a:a + 6], g[b - 6:b])]
                    lo = [v if v < ref + 1 else ref for v in lo]
                    self.bank(r, ax, lo[0] + (lo[1] - lo[0]) * ax.s / ax.L, 2.15, 5.3, "rail")

    def buried_roads(self):
        """The same for carriageways: sunk slip roads and streets whose trough the state's ground fills up below a bridge."""
        over = [(r, l.buffer((r.get("width") or 5) / 2 + 1), shapely.multipoints(np.array(l.coords)[[0, -1], :2])) for r, l in self.ways if r.get("bridge") and family(r) in ("car", "rail")]
        tree = STRtree([g for _, g, _ in over])
        plain = [(r, np.array(l.coords)[:, :2]) for r, l in self.ways if family(r) == "car" and r["class"] not in ("service", "track") and not r.get("bridge") and not r.get("tunnel")]
        at = {}
        for r, c in plain:
            for q in (0, -1):
                at.setdefault(tuple(np.round(c[q], 1)), []).append((r, c))

        def on(c, seen, way):  # the road that goes straight on, up to 90 m of it
            out, d = [], c[-1] - c[-2]
            while sum(np.hypot(*(b - a)) for a, b in zip(out[:-1], out[1:])) < 90:
                best = None
                for r, q in at.get(tuple(np.round(c[-1], 1)), []):
                    q = q if np.hypot(*(q[0] - c[-1])) < 0.2 else q[::-1]
                    v = q[1] - q[0]
                    cos = v @ d / max(np.hypot(*v) * np.hypot(*d), 1e-6)
                    if r["id"] not in seen and cos > 0.8 and (best is None or cos > best[0]):
                        best = cos, r, q
                if best is None:
                    break
                seen.add(best[1]["id"])
                out += [c[-1], *best[2][1:]]
                c, d = best[2], best[2][-1] - best[2][-2]
            return out

        done = []
        for r, c in plain:
            l = LineString(c)
            if (r.get("layer") or 0) > 0 or not any(over[k][1].intersection(l).length > 2 and (over[k][0].get("layer") or 1) > (r.get("layer") or 0) for k in tree.query(l, "intersects")):
                continue
            fore, back = on(c, {r["id"]}, r), on(c[::-1], {r["id"]}, r)
            line = LineString([*[tuple(q) for q in back[:0:-1]], *map(tuple, c), *[tuple(q) for q in fore[1:]]])
            s = np.arange(0, line.length, 0.5)
            q = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
            g = self.G.at(q[:, 0], q[:, 1], self.G.old)
            if len(s) < 60 or not np.isfinite(g).all() or FIRST.intersects(line):
                continue
            low = (g[None] + 0.08 * np.abs(s[:, None] - s[None])).min(1)  # as the road could run through the clean parts
            for a, b in runs(g - low > 0.5):
                if (g - low)[a:b].max() < 2.8 or not 4 < (b - a) / 2 < 75 or a < 6 or b > len(s) - 6:
                    continue
                hump = LineString(q[a:b])
                if not any(over[k][1].intersection(hump).length > 1 and over[k][2].distance(line) > 0.5 for k in tree.query(hump, "intersects")) or any(hump.intersection(h.buffer(1.5)).length > hump.length / 2 for h in done):
                    continue
                a, b = max(a - 6, 0), min(b + 6, len(s))
                ax = bl.Axis(q[a:b], 0.5)
                self.bank(r, ax, g[a] + (g[b - 1] - g[a]) * ax.s / ax.L, float(r.get("width") or 6) / 2 + 0.3, 4.6, "car")
                done.append(hump)
                self.warn.append(f"{r['id']} {r.get('name') or r['class']}: trough below a bridge cleared over {hump.length:.0f} m at {np.round(q[(a + b) // 2]).tolist()}")

    def street_flaps(self, t, x0, z0):
        """Footpaths and kerbs above a tunnel were laid on the measured ground and hang into its mouth: the street solids of the
        tile without them (None: nothing to take out) and the outlines of the open mouths, where the drawn streets go too."""
        zone, raw = box(x0, z0, x0 + 500, z0 + 500), c.FULL / "roads" / t / "collision.bin"
        tubes = [u for u in getattr(self, "tube_list", []) if not u.stub and u.rib.intersects(zone)]
        if not SQUARES or not tubes or not raw.exists():
            return None, []
        nv, nt = (int(v) for v in np.fromfile(raw, "<u4", 2))
        tri = np.fromfile(raw, "<f4", nv * 3, offset=8).reshape(-1, 3)[np.fromfile(raw, "<u4", nt * 3, offset=8 + 12 * nv).reshape(-1, 3)].astype(float)
        flat, out, mouths = STRtree(shapely.box(tri[:, :, 0].min(1), tri[:, :, 2].min(1), tri[:, :, 0].max(1), tri[:, :, 2].max(1))), np.zeros(nt, bool), []
        for u in tubes:
            old = np.stack([self.G.at(*(u.ax.p + u.ax.n * v).T, self.G.old) for v in np.linspace(-u.half, u.half, 7)])
            deep = np.nanmax(old, 0) - u.y > 0.3  # the higher side: a cutting often has its bank on one side only
            for i in flat.query(u.rib, "intersects"):
                g = shapely.convex_hull(shapely.multipoints(tri[i][:, [0, 2]]))
                if out[i] or not g.intersects(u.rib.buffer(-0.15)):
                    continue
                k = int(np.argmin(np.hypot(*(u.ax.p - tri[i][:, [0, 2]].mean(0)).T)))
                out[i] = deep[k] and tri[i][:, 1].max() > u.y[k] + 0.25 and (not u.closed[k] or tri[i][:, 1].min() < u.roof[k] - 0.02)
            for i, j in runs(deep & ~u.closed):
                i, j = max(i - 1, 0), min(j + 1, len(deep))
                w, h = u.ax.n[i:j] * (u.half - 0.3), u.ax.p[i:j]
                g = shapely.make_valid(Polygon(np.concatenate([h - w, (h + w)[::-1]]))) if j - i > 1 else Polygon()
                mouths += [np.round(np.array(q.exterior.coords)[:, :2], 2).tolist() for q in shapely.get_parts(g.intersection(zone.buffer(5))) if q.geom_type == "Polygon"]
        return (tri[~out] if out.any() else None), mouths

    def bank(self, r, ax, floor, half, high, fam):
        S, o = self.S, np.ones(len(ax.s))
        # out to where the 2 m terrain grid is untouched again: 2 m to the last lowered point, 2.8 m for its triangles
        f = np.array([-half - 5.4, -half - 2.8, -half - 0.35, -half / 2, 0, half / 2, half + 0.35, half + 2.8, half + 5.4])[None, :]
        X, Z = ax.p[:, :1] + ax.n[:, :1] * f, ax.p[:, 1:] + ax.n[:, 1:] * f
        old = self.G.at(X, Z, self.G.old)
        floor = np.minimum(floor, old[:, 4])  # where the ground dips below the line between both ends, the way follows it
        wall = np.stack([self.G.at(*(ax.p + ax.n * v).T, self.G.old) for v in (-half, half)], 1)
        cut = old[:, 4] - floor > 0.1
        rib = bl.ribbon(ax, -half - 0.3 * o, half + 0.3 * o)
        x0, z0, x1, z1 = rib.bounds
        gx, gz = (v.ravel() for v in np.meshgrid(np.arange(np.floor(x0 / 2) * 2, x1 + 2, 2), np.arange(np.floor(z0 / 2) * 2, z1 + 2, 2)))
        # every grid point whose triangles reach into the tube
        near = shapely.distance(rib, shapely.points(gx, gz)) < 2.0
        gx, gz = gx[near], gz[near]
        k = np.argmin((gx[:, None] - ax.p[:, 0]) ** 2 + (gz[:, None] - ax.p[:, 1]) ** 2, 1)
        j, i = np.round((gz - self.G.o[1]) / 2).astype(int), np.round((gx - self.G.o[0]) / 2).astype(int)
        ok = (j >= 0) & (i >= 0) & (j < self.G.now.shape[0]) & (i < self.G.now.shape[1])  # at the rim of the world
        i, j, k = i[ok], j[ok], k[ok]
        self.G.now[j, i] = np.minimum(self.G.now[j, i], (floor[k] - 0.05).astype(np.float32))
        P = (ax.p, ax.n, ax.s)
        col = lambda v, h: np.stack([v * o, np.broadcast_to(h, len(o))], 1)
        S.sweep({"car": "road_asphalt", "rail": "ballast", "path": "path_asphalt"}[fam], *P, np.stack([col(-half, floor + 0.03), col(half, floor + 0.03)], 1), solid=True)
        S.sweep("concrete", *P, np.stack([col(-half, np.maximum(wall[:, 0], floor) + 0.02), col(-half, floor - 0.3)], 1), solid=True)
        S.sweep("concrete", *P, np.stack([col(half, floor - 0.3), col(half, np.maximum(wall[:, 1], floor) + 0.02)], 1), solid=True)
        for v in (slice(0, 3), slice(6, 9)):  # ground beside an open cut, which the coarse terrain grid lost
            S.sweep("verge_grass", *P, np.stack([np.stack([f[0, q] * o, old[:, q] + 0.02], 1) for q in range(9)[v]], 1), solid=True)
        covered = old[:, 4] - floor > 2.45
        for a, b in runs(covered):
            if b - a < 2:
                continue
            sl = slice(a, b)
            roof = np.minimum(floor[sl] + high, old[sl].min(1) - 0.12)
            roof = np.maximum(roof, floor[sl] + 2.35)
            S.sweep("verge_grass", *(v[sl] for v in P), np.stack([np.stack([np.full(b - a, f[0, q]), np.maximum(old[sl, q] + 0.02, roof + 0.1)], 1) for q in range(9)], 1), solid=True)
            S.sweep("soffit", *(v[sl] for v in P), np.stack([np.stack([np.full(b - a, half), roof], 1), np.stack([np.full(b - a, -half), roof], 1)], 1), mask=[0.3, 1], solid=True)
            for i, sg in ((a, -1), (b - 1, 1)):
                l0, r0 = ax.p[i] - ax.n[i] * (half + 0.3), ax.p[i] + ax.n[i] * (half + 0.3)
                u, t = float(roof[0 if sg < 0 else -1]), float(max(old[i, 3:6].max() + 0.35, roof[0 if sg < 0 else -1] + 0.4))
                S.face("concrete", [[l0[0], u, l0[1]], [r0[0], u, r0[1]], [r0[0], t, r0[1]], [l0[0], t, l0[1]]], solid=True, normal=np.array([ax.n[i][1], 0, -ax.n[i][0]]) * sg, mask=0.4)
        self.banks.append({"way": r["id"], "class": r["class"], "metres": round(ax.L), "cover": round(float((old[:, 4] - floor).max()), 2), "at": np.round(ax.p[len(ax.p) // 2]).tolist()})

    def dense(self, d):
        s = np.arange(d["s"][0], d["s"][-1], 0.5)
        f = np.linspace(-0.03, 1.03, 15)
        i = np.clip(np.searchsorted(d["s"], s, side="right") - 1, 0, len(d["s"]) - 2)
        w = ((s - d["s"][i]) / (d["s"][i + 1] - d["s"][i]))[:, None]
        at = lambda A: A[i] * (1 - w) + A[i + 1] * w
        t = at(d["T"][:, [0]]) * (1 - f) + at(d["T"][:, [6]]) * f
        Y7 = at(d["Y"])
        g = np.clip(f, 0, 1) * 6
        j = np.minimum(g.astype(int), 5)
        Y = Y7[:, j] * (1 - (g - j)) + Y7[:, j + 1] * (g - j)
        p, n = at(d["p"]), at(d["n"])
        return (p[:, :1] + n[:, :1] * t).ravel(), (p[:, 1:] + n[:, 1:] * t).ravel(), Y.ravel()

    def checks(self):
        self.steps, self.poke = [], []
        for d in self.decks:
            if d["fam"] != "car":
                continue
            for side, i in ((0, 0), (1, -1)):  # deck end against the street laid by the street bake, and the ride along the middle
                if d["how"][side] != "ground":
                    continue
                v = d["p"][i]
                f = np.array([d["n"][i][1], -d["n"][i][0]]) * (-1 if side == 0 else 1)
                q = v + f * 0.5
                h = float(self.st.height(np.array([q[0]]), np.array([q[1]]))[0])
                g = float(self.G.at(*q))
                self.steps.append((d["id"], d["name"], d["r"]["class"], round(100 * (float(d["Y"][i, 3]) - (h if np.isfinite(h) else g)), 1), bool(np.isfinite(h)), [round(float(a)) for a in v]))
            x, z, y = self.dense(d)
            if not np.isfinite(d["Y"]).all():
                sys.exit(f"{d['id']}: deck without heights")
            k = slice(None, None, 3)
            h = self.st.height(x[k], z[k])
            b = h - y[k] > 0.02
            if b.any():
                self.poke.append((d["id"], d["name"], int(b.sum()), round(float(np.nanmax(h - y[k])), 2)))
        for d in self.decks:
            m = np.abs(np.diff(d["Y"][:, 3], 2)) if len(d["s"]) > 3 else np.zeros(1)
            d["kink"] = round(float(m.max()), 3)
            d["slope"] = round(float(np.abs(np.gradient(d["Y"][:, 3], d["s"])).max()), 3)

    def slabs(self):
        """Solid bridge blocks of the state's house model that the decks replace."""
        polys = [shapely.union_all([d["poly"].buffer(1.2) for d in self.decks])]
        shapely.prepare(polys[0])
        mids = STRtree([LineString(d["p"]) for d in self.decks])
        near = shapely.union_all([d["poly"].buffer(40) for d in self.decks])
        shapely.prepare(near)
        lanes = STRtree([l.buffer(1.35, cap_style="flat") for r, l in self.ways if not r.get("tunnel") and (family(r) == "car" or l.intersects(near))])
        streets = [l for r, l in self.ways if not r.get("tunnel") and r["class"].split("_")[0] in ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living")]
        on_street = STRtree(streets)
        out, kept = [], []
        for f in sorted(c.RAW_LINKS.glob("LoD2_*")):
            if SQUARES and "_".join(f.name.split("_")[2:4]) not in SQUARES:
                continue
            for b in re.split(r"<bldg:Building ", f.read_text(encoding="utf8"))[1:]:
                m = re.search(r"<bldg:function[^>]*>([^<]+)", b)
                wall = m and m[1] == "51009_1700"  # retaining walls, extruded to a block: under a deck they are its abutments
                shed = m and m[1].startswith("31001_24") and float(re.search(r"<bldg:measuredHeight[^>]*>([^<]+)", b)[1] if "measuredHeight" in b else 9) < 4
                if not m or not (m[1].startswith("53001") or wall or shed):
                    continue
                ps = [np.array(q.split(), float).reshape(-1, 3) for r in re.findall(r"<bldg:RoofSurface.*?</bldg:RoofSurface>", b, re.S) for q in re.findall(r"<gml:posList[^>]*>([^<]+)", r)]
                if not ps:
                    continue
                q = shapely.union_all([shapely.make_valid(Polygon(np.c_[a[:, 0] - 351000, 5669000 - a[:, 1]])) for a in ps])
                gid = re.match(r'gml:id="([^"]+)"', b)[1]
                if shed:  # a garage on a street of the map: the street counts
                    if any(streets[k].intersection(q).length > 1.5 for k in on_street.query(q, "intersects")):
                        out.append(gid)
                    continue
                share = q.intersection(polys[0]).area / max(q.area, 0.01)
                on = any(LineString(self.decks[k]["p"]).intersection(q).length > 2 for k in mids.query(q, "intersects"))
                if on or share > 0.5 or wall and (share > 0.02 or len(lanes.query(q, "intersects"))):  # no wall stands in a carriageway
                    out.append(gid)
                    if share < 0.6 and not wall:
                        kept.append((gid, round(share, 2), round(q.area), [round(q.centroid.x), round(q.centroid.y)]))
        return out, kept


def read_nodes(path):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    g, o = json.loads(b[20:20 + n]), 28 + n

    def acc(i):
        a = g["accessors"][i]
        v = g["bufferViews"][a["bufferView"]]
        t = {5126: "<f4", 5125: "<u4", 5123: "<u2", 5120: "i1", 5121: "u1"}[a["componentType"]]
        k = {"VEC4": 4, "VEC3": 3, "SCALAR": 1, "VEC2": 2}[a["type"]]
        size = np.dtype(t).itemsize
        stride = v.get("byteStride") or size * k
        raw = np.frombuffer(b, "u1", (a["count"] - 1) * stride + size * k, o + v.get("byteOffset", 0) + a.get("byteOffset", 0))
        idx = np.arange(a["count"])[:, None] * stride + np.arange(size * k)
        q = raw[idx].copy().view(t).reshape(a["count"], k).astype(float)
        return q / {5120: 127, 5121: 255}[a["componentType"]] if a.get("normalized") else q

    for node in g["nodes"]:
        for pr in g["meshes"][node["mesh"]]["primitives"]:
            at = pr["attributes"]
            i = acc(pr["indices"]).astype(int).reshape(-1, 3)
            yield node["extras"]["kind"], acc(at["POSITION"])[i], acc(at["NORMAL"])[i][..., :3], acc(at["TEXCOORD_0"])[i], acc(at["TEXCOORD_1"])[i][..., :2]


def write(b, a):
    near = json.loads((a.near / "manifest.json").read_text())
    replaces, partly = b.slabs()
    tris = np.concatenate(b.S.col)
    m = tris.mean(1)
    tile = np.array([f"{int(x // 500)}_{int(z // 500)}" for x, z in m[:, [0, 2]]])
    a.out.mkdir(parents=True, exist_ok=True)
    size = {}
    for t in sorted(b.G.tiles & own_tiles() if SQUARES else b.G.tiles):
        x0, z0 = (int(v) * 500 for v in t.split("_"))
        own = [d for d in b.decks if d["poly"].intersects(box(x0, z0, x0 + 500, z0 + 500))]
        pts, src = b.G.edits(t), a.near / t
        reach = lambda q, k: abs(q["along"][k]) * q["half"][0] + abs(q["along"][1 - k]) * q["half"][1]  # a passage may cross a tile border
        cut = [q for q in b.carve if all(o - reach(q, k) < q["centre"][k] < o + 500 + reach(q, k) for k, o in enumerate((x0, z0)))]
        if not own and not pts and not src.exists() and not cut and not (tile == t).any():
            continue
        out = a.out / t
        out.mkdir(exist_ok=True)
        edit = json.loads((src / "terrain_edit.json").read_text()) if src.exists() else {
            "version": 1, "tile": t, "about": "points: [x, z, new height, old height] of the 2 m grid", "points": [], "hideTriangles": [],
            "hideRoadTriangles": {"about": "none: these decks lie over the streets", "polygons": []}, "replaces": [], "hideMeshes": []}
        have = {(p[0], p[1]): p for p in edit["points"]}
        for p in pts:  # bridges.py keeps its own points
            have.setdefault((p[0], p[1]), p)
        edit["points"] = list(have.values())
        edit["covered"] = [[x, z, y] for (x, z), y in b.covered.items() if x0 <= x <= x0 + 500 and z0 <= z <= z0 + 500]  # old ground, solid again over a tunnel
        hide = [np.round(np.array(g.exterior.coords)[:, :2], 2).tolist() for d in own if d["r"].get("overTunnel") and d["fam"] == "rail"
                for g in shapely.get_parts(d["poly"].buffer(0.6, join_style="mitre").intersection(box(x0 - 5, z0 - 5, x0 + 505, z0 + 505)).simplify(0.05)) if g.geom_type == "Polygon"]
        kept, mouths = b.street_flaps(t, x0, z0)
        (out / "roads_collision.bin").unlink(missing_ok=True)
        if kept is not None:
            bl.write_collision(out / "roads_collision.bin", [kept])
        hide += mouths
        if hide:  # the street bake laid this track on the ground
            edit["hideRoadTriangles"] = {"about": "track that now lies on a deck; streets that hang into the mouth of a tunnel", "polygons": edit["hideRoadTriangles"]["polygons"] + hide}
        (out / "terrain_edit.json").write_text(json.dumps(edit, ensure_ascii=False, indent=0))
        col = [tris[tile == t]]
        if src.exists():
            for kind, *arr in read_nodes(src / "bridges.glb"):
                b.S.bag.add(kind, *arr)
            raw = (src / "collision.bin").read_bytes()
            nv, nt = struct.unpack_from("<II", raw)
            v = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
            col.append(v[np.frombuffer(raw, "<u4", nt * 3, 8 + nv * 12)].reshape(-1, 3, 3).astype(float))
        b.S.bag.write(out / "bridges.glb", t, {"credit": CREDIT, "uv0": "metres: x across, y along", "uv1": "x dirt or rain streaks 0..1, y opacity"})
        bl.write_collision(out / "collision.bin", col)
        boxes = json.loads((src / "carve.json").read_text())["boxes"] if src.exists() else []
        (out / "carve.json").write_text(json.dumps({"version": 1, "boxes": boxes + cut}))
        size[t] = (out / "bridges.glb").stat().st_size + (out / "collision.bin").stat().st_size
    cross = json.loads((a.near / "crossings.json").read_text())
    cross["credit"] = CREDIT
    cross["upperLines"] += [{"structure": d["id"], "ways": d["ids"], "level": int(d["layer"]),
                             "line": [[round(float(v), 2) for v in (d["p"][i][0], d["Y"][i, 3], d["p"][i][1])] for i in sorted({*range(0, len(d["s"]), 3), len(d["s"]) - 1})],
                             "onDeck": [round(float(d["s"][0] * 0), 1), round(float(d["s"][-1] - d["s"][0]), 1)]} for d in b.decks]
    cross["tubes"] = [{k: t[k] for k in ("way", "name", "class", "layer", "line")} for t in b.tubes if not t["stub"]]  # floor of every road tunnel: [x, y, z]
    if SQUARES and (a.out / "crossings.json").exists():  # squares built earlier keep theirs
        have = {t["way"] for t in cross["tubes"]}
        cross["tubes"] += [t for t in json.loads((a.out / "crossings.json").read_text()).get("tubes", []) if t["way"] not in have]
        new = {u["structure"] for u in cross["upperLines"]}
        cross["upperLines"] = [u for u in json.loads((a.out / "crossings.json").read_text())["upperLines"] if u["structure"] not in new] + cross["upperLines"]
        replaces = [*replaces, *json.loads((a.out / "manifest.json").read_text())["replaces"]]
    (a.out / "crossings.json").write_text(json.dumps(cross, ensure_ascii=False))
    (a.out / "manifest.json").write_text(json.dumps({"name": "bridges", "anchor": [0, 0, 0], "replaces": sorted(set(near["replaces"]) | set(replaces)), "credit": CREDIT}, ensure_ascii=False))
    rep = {"warnings": b.warn, "steps": b.steps, "streetAboveDeck": b.poke, "slabsPartlyCovered": partly, "banks": b.banks, "passages": len(b.carve), "overTunnels": [list(q) for q in b.added], "ramps": b.ramps, "tubes": b.tubes, "bytes": size,
           "decks": [{"id": d["id"], "ways": d["ids"], "name": d["name"], "class": d["r"]["class"], "metres": round(float(d["s"][-1] - d["s"][0])), "open": d["openMetres"], "width": round(float(np.median(d["hi"] - d["lo"])), 1),
                      "height": [round(float(d["Y"][:, 3].min()), 2), round(float(d["Y"][:, 3].max()), 2)], "over": round(d["low"], 2), "piers": d["piers"], "kink": d["kink"], "bias": round(d["bias"], 2), "slope": d["slope"], "below": d["below"],
                      "ends": [[round(float(v)) for v in d["p"][i]] for i in (0, -1)], "measuredOff": round(float(np.nanpercentile(np.abs(d["measured"] - d["y"]), 80)), 2) if np.isfinite(d["measured"]).any() else None} for d in b.decks]}
    (a.out / f"report{a.tag}.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1))
    return rep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, default=c.WORLD)
    ap.add_argument("--near", type=Path, default=GAME_DATA / "bridges", help="output of bridges.py for the first square")
    ap.add_argument("--out", type=Path, default=c.FULL / "bridges")
    ap.add_argument("--plots", type=Path)
    ap.add_argument("--squares", help="E_N,E_N: only the tiles of these square kilometres")
    ap.add_argument("--tag", default="", help="ending of report.json, to keep one per ring")
    a = ap.parse_args()
    global SQUARES
    SQUARES = set(a.squares.split(",")) if a.squares else None
    b = Build(a)
    b.run()
    r = write(b, a)
    if a.plots:
        import pickle
        a.plots.mkdir(parents=True, exist_ok=True)
        (a.plots / "decks.pkl").write_bytes(pickle.dumps([{k: d[k] for k in ("id", "name", "r", "s", "p", "n", "Y", "T", "g", "measured", "in", "opened", "poly", "how")} for d in b.decks]))
    v = np.array([abs(q[3]) for q in r["steps"]] or [0.0])
    print(f"{len(r['decks'])} decks, {sum(r['bytes'].values()) / 1e6:.1f} MB in {len(r['bytes'])} tiles, ground lowered by up to {b.pressed:.2f} m")
    print(f"road ends {len(v)}: step to the street median {np.median(v):.1f} cm, over 5 cm {int((v > 5).sum())}, over 15 cm {int((v > 15).sum())}")
    for q in sorted(r["steps"], key=lambda q: -abs(q[3]))[:15]:
        print("  step", q)
    print("street above deck", r["streetAboveDeck"][:20])
    print("slabs partly covered", r["slabsPartlyCovered"][:20])
    kinds = defaultdict(int)
    for (t, name), l in b.S.bag.d.items():
        kinds[name.rsplit("_", 1)[0]] += sum(len(v) for v in l)
    print("triangles", dict(sorted(kinds.items(), key=lambda q: -q[1])))
    print("kinks", sorted(((d["kink"], d["slope"], d["id"], d["name"]) for d in r["decks"]), reverse=True)[:10])
    print("low clearance", [(d["id"], d["name"], q) for d in r["decks"] for q in d["below"] if q["clear"] < (3.6 if q["class"] not in PATHS else 2.1)][:20])
    print("offset of the surface model", np.percentile([d["bias"] for d in r["decks"]], [0, 10, 50, 90, 100]).round(2))
    print("cut through banks", r["banks"], "| boxes cut out of houses", r["passages"])
    print("ramps", r["ramps"])
    for t in r["tubes"]:
        print("tube", {k: v for k, v in t.items() if k != "line"})
    print(len(b.warn), "warnings")
    for w in b.warn[:40]:
        print(" ", w)


if __name__ == "__main__":
    main()
