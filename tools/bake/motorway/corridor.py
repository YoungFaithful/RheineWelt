# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "rasterio", "mapbox-earcut", "pillow"]
# ///
"""Motorway corridors: squares of the world (docs/contracts/world.md) made from the open map and the terrain model alone.

    uv run tools/bake/motorway/corridor.py --strip <strip.pkl> --world <joined world> --dgm <folder> [--dgm ...] --out <part> --box x0,z0,x1,z1 [--box ...]
    ... --tiles -16_-2,-17_-2

Many stretches at once: first one run that finds the lines and heights of all of them together, then one run each:
    ... --stretches <{name: [squares]}.json> --net <net.pkl> --solve
    ... --stretches <…>.json --net <net.pkl> --stretch 1a --out <part>

Every square within 110 m of a motorway inside the boxes that the joined world does not have is made:
carriageways as clean ribbons (chains.py), drawn and solid, on the ground and on bridges alike; the terrain is
cut and filled to them. Where a road comes out of a square that is there already it meets that square's ground.
The result is a world part of its own (same formats, no houses, no `roads/`), for tools/mix_world.py --around.
"""
import argparse
import json
import pickle
import re
import struct
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import rasterio
import shapely
import shapely.ops
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

import alignment
import chains as ch
import mesh as me
import merge

sys.path.append(str(Path(__file__).resolve().parents[2]))
import own_folder

CREDITS = ["Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0", "© OpenStreetMap contributors, ODbL 1.0"]
OSM = CREDITS[1]
T = 500
SINK = 0.10  # the ground lies this much under a carriageway
VERGE = 1.5
SLOPE = 0.62
#: the cross section outside the paving, metres: guard rail, end of the rounded shoulder
RAIL, CREST = 0.5, 3.4
NEAR = 110
smooth = lambda v: (lambda x: x * x * (3 - 2 * x))(np.clip(v, 0, 1))


class Ground:
    """The state's 1 m terrain, and in squares that are there already their own heights."""

    def __init__(self, folders, world, have):
        self.files = {tuple(map(int, f.name.split("_")[2:4])): f for d in folders for f in Path(d).glob("dgm1_32_*.tif")}
        self.grid, self.world, self.have, self.own = {}, world, have, {}

    def km(self, k):
        if k not in self.grid:
            if k not in self.files:
                self.grid[k] = None
            else:
                with rasterio.open(self.files[k]) as r:
                    z = r.read(1).astype(np.float32)
                    if r.nodata is not None:
                        z[z == r.nodata] = np.nan
                self.grid[k] = z
        return self.grid[k]

    def pixel(self, col, row):
        """col = floor(E), row = floor(N); outside the data the nearest known height"""
        out = np.full(col.shape, np.nan, np.float32)
        ke, kn = col // 1000, row // 1000
        for k in {(int(a), int(b)) for a, b in zip(ke.ravel(), kn.ravel())}:
            z = self.km(k)
            if z is not None:
                m = (ke == k[0]) & (kn == k[1])
                out[m] = z[999 - (row[m] - k[1] * 1000), col[m] - k[0] * 1000]
        return out

    def state(self, q):
        e, n = q[..., 0] + 351000 - 0.5, 5669000 - q[..., 1] - 0.5
        c, r = np.floor(e).astype(int), np.floor(n).astype(int)
        fx, fy = e - c, n - r
        a, b, d, f = self.pixel(c, r), self.pixel(c + 1, r), self.pixel(c, r + 1), self.pixel(c + 1, r + 1)
        near = np.nanmax(np.stack([a, b, d, f]), 0) if np.isnan(a + b + d + f).any() else 0
        a, b, d, f = (np.where(np.isnan(v), near, v) for v in (a, b, d, f))
        return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + f * fx) * fy

    def tile(self, t):
        if t not in self.own:
            self.own[t] = np.fromfile(self.world / "tiles" / t / "height.bin", "<f4").reshape(251, 251)
        return self.own[t]

    def __call__(self, q):
        q = np.asarray(q, float)
        out = self.state(q)
        ix, iz = np.floor(q[..., 0] / T).astype(int), np.floor(q[..., 1] / T).astype(int)
        for k in {(int(a), int(b)) for a, b in zip(ix.ravel(), iz.ravel())}:
            t = f"{k[0]}_{k[1]}"
            if t in self.have:
                m = (ix == k[0]) & (iz == k[1])
                out[m] = bil(self.tile(t), (q[m] - [k[0] * T, k[1] * T]) / 2)
        return out

    def border(self, q):
        """Height at points on the border of a square that is there already."""
        out = np.full(len(q), np.nan)
        for i, (x, z) in enumerate(q):
            for dx in (-0.01, 0.01):
                for dz in (-0.01, 0.01):
                    t = f"{int((x + dx) // T)}_{int((z + dz) // T)}"
                    if np.isnan(out[i]) and t in self.have:
                        out[i] = bil(self.tile(t), np.array([[(x - (x + dx) // T * T) / 2, (z - (z + dz) // T * T) / 2]]))[0]
        return out


def bil(h, q):
    """Height in the 2 m grid at grid places (i, j), on the two triangles of each cell."""
    i, j = (np.clip(np.floor(q[:, a]).astype(int), 0, 249) for a in (0, 1))
    a, b = q[:, 0] - i, q[:, 1] - j
    p, r, d, s = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
    return np.where(a + b <= 1, p + (r - p) * a + (d - p) * b, s + (d - s) * (1 - a) + (r - s) * (1 - b))


class Corridor:
    def __init__(self, a):
        self.a = a
        self.world = a.world
        self.man = json.loads((a.world / "manifest.json").read_text())
        self.have = {t["id"] for t in self.man["tiles"]}
        strip = pickle.load(open(a.strip, "rb"))
        self.ways, self.areas, self.nodes = strip["ways"], strip["areas"], strip["nodes"]
        fast = [w for w in self.ways if ch.kind_of(w[1]) in ("main", "link") and len(w[2]) > 1]
        zone = shapely.union_all([shapely.box(*b) for b in a.box]) if a.box else None
        fl = [shapely.LineString(w[2]) for w in fast]
        self.fast_tree = shapely.STRtree(fl)
        if a.stretches:
            self.tiles = [t for v in json.loads(a.stretches.read_text()).values() for t in v if t not in self.have]
        elif a.tiles:
            self.tiles = [t for t in a.tiles.split(",") if t not in self.have]
        else:
            U = shapely.union_all([g.intersection(zone).buffer(NEAR) for g in fl if g.intersects(zone)])
            shapely.prepare(U)
            x0, z0, x1, z1 = U.bounds
            self.tiles = [f"{i}_{j}" for j in range(int(z0 // T), int(z1 // T) + 1) for i in range(int(x0 // T), int(x1 // T) + 1)
                          if f"{i}_{j}" not in self.have and U.intersects(shapely.box(i * T, j * T, i * T + T, j * T + T))]
        for t in (a.more or "").split(","):
            if t and t not in self.have and t not in self.tiles:
                self.tiles.append(t)
        box = lambda t: shapely.box(*(lambda i, j: (i * T, j * T, i * T + T, j * T + T))(*map(int, t.split("_"))))
        self.region = shapely.union_all([box(t) for t in self.tiles])
        around = {f"{i + dx}_{j + dz}" for t in self.tiles for i, j in [map(int, t.split("_"))] for dx in (-1, 0, 1) for dz in (-1, 0, 1)} & self.have
        self.old = shapely.union_all([box(t) for t in around]) if around else shapely.Polygon()
        self.seam = self.region.boundary.intersection(self.old.boundary) if around else shapely.LineString()
        shapely.prepare(self.region)
        self.ground = Ground(a.dgm, a.world, self.have)
        self.log = lambda *x: print(*x, flush=True)
        self.every = set(self.tiles)
        self.log(len(self.tiles), "squares:", " ".join(self.tiles[:40]))

    def save_net(self):
        self.roads()
        pickle.dump({"chains": self.chains, "place": self.place, "ties": self.ties, "over": self.over}, open(self.a.net, "wb"), 5)

    def load_net(self):
        d = pickle.load(open(self.a.net, "rb"))
        self.chains, self.place, self.ties, self.over = d["chains"], d["place"], d["ties"], d["over"]
        self.relations()
        self.tiles = [t for t in json.loads(self.a.stretches.read_text())[self.a.stretch] if t not in self.have]
        self.region = shapely.union_all([shapely.box(i * T, j * T, i * T + T, j * T + T) for i, j in (map(int, t.split("_")) for t in self.tiles)])
        shapely.prepare(self.region)
        near = self.region.buffer(60)
        shapely.prepare(near)
        live = {c.i for c in self.chains if near.intersects(c.line())}
        todo = list(live)
        while todo:  # what they run into has to be known too
            for a, *_ in self.tied.get(todo.pop(), ()):
                if a not in live:
                    live.add(a)
                    todo.append(a)
        self.live = [c for c in self.chains if c.i in live]
        self.log(len(self.tiles), "squares,", len(self.live), "chains")

    # ------------------------------------------------------------------ roads
    def roads(self):
        inside = self.region.union(self.old.intersection(self.region.buffer(20)))
        shapely.prepare(inside)
        fast = shapely.union_all([g for g in self.fast_tree.geometries[self.fast_tree.query(inside, "intersects")]])
        shapely.prepare(fast)
        take = []
        for w in self.ways:
            k = ch.kind_of(w[1])
            if k is None or len(w[2]) < 2 or w[1].get("highway") in ("construction", "proposed") or w[1].get("indoor"):
                continue
            g = shapely.LineString(w[2])
            if not g.intersects(inside):
                continue
            if k in ("main", "link"):
                take.append(w)
            elif k == "rail" and g.intersects(fast):
                take.append(w)
            elif w[1].get("bridge") not in (None, "no"):
                if g.intersects(fast):
                    take.append(w)
                elif k == "road" and w[1]["highway"] != "service":
                    take.append(w)
            elif k == "road" and w[1]["highway"] not in ("service",) and w[1].get("tunnel") in (None, "no"):
                big = ch.STREETS.index(w[1]["highway"]) <= 7
                if big or g.distance(fast) < 90:
                    take.append(w)
        self.chains, self.place = ch.build(take, inside)
        C = self.chains
        for c in C:
            c.seams = []
        self.log(len(take), "ways,", len(C), "chains:", {k: (sum(c.kind == k for c in C), f"{sum(c.L for c in C if c.kind == k) / 1000:.1f} km") for k in ("main", "link", "road", "path", "rail")})
        # chains cross the seam where the old square's own road does
        if not self.seam.is_empty:
            for c in C:
                raw, now = shapely.LineString(c.raw), c.line()
                for p in shapely.get_parts(raw.intersection(self.seam)):
                    if p.geom_type != "Point":
                        continue
                    q = np.array(p.coords[0])
                    s = np.interp(raw.project(p), c.raw_s, c.raw_s)
                    d = q - np.array([np.interp(now.project(p), c.s, c.p[:, a]) for a in (0, 1)])
                    if not c.flag("bridge", s):
                        axis = 0 if abs(q[0] / T - round(q[0] / T)) < abs(q[1] / T - round(q[1] / T)) else 1
                        c.seams.append((float(s), axis, round(q[axis] / T) * float(T)))
                    c.p = c.p + smooth(1 - np.abs(c.s - s) / 45)[:, None] * d
                    c.frame()
        ch.medians(C)
        self.ties, self.over = ch.relate(C)
        fixed = []
        self.seam_y = {}
        self.push = ch.solve(C, self.ties, self.over, self.near_ground, self.seams(), self.log, self.corners())
        self.relations()
        self.live = C
        return C

    def relations(self):
        C = self.chains
        self.rims = {}
        self.tied = defaultdict(list)
        for b, run, a, s in self.ties:
            self.tied[b].append((a, C[b].s[run[0]] - 90, C[b].s[run[-1]] + 90))
        self.tree = shapely.STRtree([c.line().buffer(max(c.wl.max(), c.wr.max()) + 2) for c in C])

    def near_ground(self, q):
        return self.ground(q)

    def seams(self):
        """Heights at which chains meet the old squares: the ground there, and its slope."""
        out = []
        if self.seam.is_empty:
            return out
        for c in self.chains:
            for end, cut in ((0, c.cut[0]), (-1, c.cut[1])):
                if not cut or not self.old.buffer(1).contains(shapely.Point(c.p[end])):
                    continue
                k = 0 if end == 0 else len(c.s) - 1
                step = 1 if end == 0 else -1
                q = np.stack([c.p[k + step * i] + c.n[k + step * i] * o for i in (0, 3) for o in (-3, 0, 3)])
                g = self.ground(q).reshape(2, 3).mean(1)
                out.append((c, end, g[0] + 0.02, (g[1] - g[0]) / (3 * c.ds)))
        self.log(" ", len(out), "road ends on squares that are there already")
        return out

    def corners(self):
        """Stations of roads that only brush an old square: the paving reaches into it, or the line cuts its corner. Its ground is the height there."""
        out = []
        if self.seam.is_empty:
            return out
        shapely.prepare(self.old)
        for c in self.chains:
            if c.kind == "path":
                continue
            ends = [e for e, cut in ((0.0, c.cut[0]), (c.L, c.cut[1])) if cut]
            q = np.stack([c.p + c.n * o[:, None] for o in (-c.wl, 0 * c.wl, c.wr)])
            m = shapely.contains_xy(self.old, q.reshape(-1, 2)).reshape(3, -1)
            led = {int(k) for b, run, _, _ in self.ties if b == c.i for k in run}  # follows another road there: that one holds the height
            for i in np.flatnonzero(m.any(0)):
                if i in led or c.bridge[i] or c.tunnel[i] or any(abs(c.s[i] - e) < 40 for e in ends):
                    continue
                out.append((c, int(i), float(self.ground(q[m[:, i], i]).mean()) + 0.02))
        self.log(" ", len(out), "stations of roads that brush a square that is there already")
        return out

    def rim(self, c):
        """Places on the border of old squares under the paving of a chain and of those it shares ground with, and how much the
        old ground is higher there than the surface. The same for all roads that lie side by side there: no step between them."""
        if c.i not in self.rims:
            line = self.seam.intersection(c.line().buffer(45)) if not self.seam.is_empty else self.seam
            parts = [g for g in shapely.get_parts(line) if g.geom_type == "LineString" and g.length > 0]
            q = np.concatenate([np.array([g.interpolate(v).coords[0] for v in np.arange(0, g.length + 0.5, 0.5).clip(0, g.length)]) for g in parts]) if parts else np.zeros((0, 2))
            d = np.full(len(q), np.nan)
            family = sorted({c.i} | {a for a, *_ in self.tied.get(c.i, ())} | {b for b, v in self.tied.items() if any(a == c.i for a, *_ in v)})
            for k in family if len(q) else ():  # the first road that lies there gives the surface
                o = self.chains[k]
                s, _, off = o.local(q)
                m = np.isnan(d) & (o.inside(q) > 0) & (off < 0.01) & ~o.flag("bridge", s) & ~o.flag("tunnel", s)
                if o.kind != "path" and m.any():
                    e = self.ground.border(q[m]) + 0.02 - self.y(o, q[m], rim=False)
                    d[m] = np.where(np.abs(e) < 1.5, e, np.nan)  # more than that: it passes over or under
            m = ~np.isnan(d)
            self.rims[c.i] = q[m], d[m], cKDTree(q[m]) if m.any() else None
        return self.rims[c.i]

    def y(self, c, q, rim=True):
        """Height of a chain's surface at points: level across, running into earlier chains and into the old squares."""
        q = np.asarray(q, float)
        s, lat, off = c.local(q)
        y = c.val("h", s)
        for a, s0, s1 in self.tied.get(c.i, ()):
            m = (s >= s0) & (s <= s1)
            if m.any():
                o = self.chains[a]
                w, yo = smooth(1 + o.inside(q[m]) / 4), self.y(o, q[m], rim=False)
                # only where they do share ground and a few metres on: further along the other one climbs away beside it, or passes over
                past = np.maximum(np.maximum(s0 + 90 - s[m], s[m] - s1 + 90), 0)
                w = w * smooth(1 - past / 25) * smooth(2 - np.abs(yo - y[m]) / 0.5)
                y[m] = y[m] * (1 - w) + yo * w
        if not rim:
            return y
        P, d, tree = self.rim(c)
        if len(P):  # beside an old square: up or down to its ground, all along its border and round its corners alike
            far, k = tree.query(q, k=min(24, len(P)), distance_upper_bound=60)
            far, k = far.reshape(len(q), -1), k.reshape(len(q), -1)
            w = np.where(np.isfinite(far), 1 / (far ** 2 + 0.25 * far[:, :1] ** 2 + 1e-3) ** 2, 0)  # the further away, the wider the mean
            y = y + smooth(1 - far[:, 0] / 30) * (w * np.append(d, 0)[k]).sum(1) / np.maximum(w.sum(1), 1e-12)
        return y

    def others(self, c, q, y, margin=0.0, same=2.0, before=None):
        """True where points lie on the paved width of another chain at about the same height."""
        hit = np.zeros(len(q), bool)
        pts = shapely.points(q)
        for i in np.unique(self.tree.query(pts, "intersects")[1]):
            o = self.chains[i]
            if o is c or (o.kind == "path" and not o.bridge.any()) or (before is not None and o.i > before):
                continue
            s, lat, off = o.local(q)
            hit |= (o.inside(q, margin) > 0) & (np.abs(o.val("h", s) - y) < same)
        return hit

    def road_below(self, c, q, y):
        """True where another road or railway passes underneath (a tunnel, or a road whose bridge above is short), and one station further on."""
        hit = np.zeros(len(q), bool)
        for i in np.unique(self.tree.query(shapely.points(q), "intersects")[1]):
            o = self.chains[i]
            if o is not c:
                hit |= (o.inside(q, -2.5) > 0) & (o.val("h", o.local(q)[0]) < y - 3)
        return ndi.binary_dilation(hit)

    # ------------------------------------------------------------------ terrain
    @staticmethod
    def bank(out):
        """The ground beside the road against the road's edge: (lowest it may fall, highest it may rise) at metres outside the paving."""
        o = np.maximum(out, 0)
        strip = 0.055 * np.minimum(o, VERGE)
        v = np.clip(o - VERGE, 0, None)
        turn = CREST - VERGE  # the shoulder is round: from the strip's fall to the slope's
        down = strip + np.where(v < turn, 0.055 * v + (SLOPE - 0.055) * v * v / (2 * turn), 0.055 * turn + (SLOPE - 0.055) * turn / 2 + SLOPE * (v - turn))
        # beside ground that is higher: a shallow ditch 2 to 5 m out, then up the slope
        ditch = 0.42 * np.sin(np.clip(v / 3.6, 0, 1) * np.pi) ** 2
        w = np.clip(v - 2.4, 0, None)
        up = -strip - ditch + np.where(w < 2, SLOPE * w * w / 4, SLOPE * (w - 1))
        return down, up

    def terrain(self, t, tunnels=True):
        i, j = map(int, t.split("_"))
        gx, gz = np.meshgrid(i * T + np.arange(251) * 2.0, j * T + np.arange(251) * 2.0)
        q = np.stack([gx.ravel(), gz.ravel()], 1)
        h0 = self.ground.state(q).astype(float)
        lo, hi, top = np.full(len(q), -1e9), np.full(len(q), 1e9), np.full(len(q), 1e9)
        cell = shapely.box(i * T - 40, j * T - 40, i * T + 540, j * T + 540)
        for k in self.tree.query(cell, "intersects"):
            c = self.chains[k]
            d, _ = c.tree.query(q, distance_upper_bound=60)
            m = np.flatnonzero(np.isfinite(d))
            if not len(m):
                continue
            s, lat, off = c.local(q[m])
            out = -c.inside(q[m])
            y = c.val("h", s)
            br, tu = c.flag("bridge", s), c.flag("tunnel", s)
            on = ~br & ~tu & (off < 3)
            if c.kind == "path" or c.kind == "rail":
                on &= False
            near = on & (out < 3)
            if near.any():
                y[near] = self.y(c, q[m][near])
            down, up = self.bank(out)
            sink = 0.02 + (SINK - 0.02) * smooth(np.minimum(s, c.L - s) / 12)  # where a ribbon ends the ground comes up to it
            mm = m[on]
            under = on & (out < 2.9)  # a grid cell that reaches under the paving stays below it, also where the old ground comes in
            top[m[under]] = np.minimum(top[m[under]], y[under] - 0.03)
            hi[mm] = np.minimum(hi[mm], y[on] - sink[on] + up[on])
            lo[mm] = np.maximum(lo[mm], y[on] - sink[on] - 0.02 - down[on])
            tube = tu & (off < 3) & (out < 12) & tunnels  # a tunnel is a cut with steep sides, and `lids` closes the hill over it
            hi[m[tube]] = np.minimum(hi[m[tube]], y[tube] - SINK + 9 * np.maximum(0, out[tube] - 3.2))  # flat to 1.2 m outside the paving on any place of the 2 m grid
            u = br & (out < 2.5)  # nothing pokes through a deck
            hi[m[u]] = np.minimum(hi[m[u]], y[u] - ch.THICK[c.kind] - 0.4)
        # rounded where a slope meets the natural ground, and a little hollow at the foot of a bank
        def soft(a, b, k):  # the greater of the two, with a round corner k metres high
            m = np.clip((a - b) / k * 0.5 + 0.5, 0, 1)
            return b + (a - b) * m + k * m * (1 - m) * 0.5

        lo = np.maximum(lo, -1e4)
        hi = np.minimum(hi, 1e4)
        away = np.clip((hi - lo) / 1.5, 0.02, 1)  # none of it close to the road, where both limits meet
        foot = np.where((lo > -1e3) & (h0 < hi), 0.25 * np.exp(-((h0 - lo - 0.15) / 0.35) ** 2), 0)
        h = soft(h0 - foot * away, lo, 0.9 * away)
        h = -soft(-h, -hi, 0.7 * away)
        h = np.minimum(np.maximum(h, lo), hi).reshape(251, 251)
        if tunnels:
            self.moved[t] = h - h0.reshape(251, 251)
        # the border with squares that are there already is theirs
        for (dx, dz), mine, theirs in (((1, 0), np.s_[:, -1], np.s_[:, 0]), ((-1, 0), np.s_[:, 0], np.s_[:, -1]), ((0, 1), np.s_[-1], np.s_[0]), ((0, -1), np.s_[0], np.s_[-1])):
            n = f"{i + dx}_{j + dz}"
            if n in self.have:
                e = self.ground.tile(n)[theirs]
                w = smooth(1 - np.arange(251) / 6)
                w = w if (dx < 0 or dz < 0) else w[::-1]
                delta = e - h[mine]
                h = h + (w[None, :] * delta[:, None] if dx else w[:, None] * delta[None, :])
                h[mine] = e
        g = top.reshape(251, 251)
        a, b = (1 if f"{i - 1}_{j}" in self.have else 0), (-1 if f"{i + 1}_{j}" in self.have else None)
        d, e = (1 if f"{i}_{j - 1}" in self.have else 0), (-1 if f"{i}_{j + 1}" in self.have else None)
        h[d:e, a:b] = np.minimum(h[d:e, a:b], g[d:e, a:b])
        for dx in (-1, 1):
            for dz in (-1, 1):
                n = f"{i + dx}_{j + dz}"
                if n in self.have:
                    h[-1 if dz > 0 else 0, -1 if dx > 0 else 0] = self.ground.tile(n)[0 if dz > 0 else -1, 0 if dx > 0 else -1]
        return h.astype("<f4")

    # ------------------------------------------------------------------ carriageways
    def ribbons(self, soup):
        region = self.region
        core = region.buffer(-12)
        shapely.prepare(core)
        self.shape = {}
        for c in self.live:
            fine = np.zeros(len(c.s), bool)  # where the surface is not flat across: beside old squares and where roads run together
            rim = self.rim(c)
            if len(rim[0]) and c.kind != "path":
                fine |= rim[2].query(c.p)[0] < 45
            if c.kind != "path":
                for _, s0, s1 in self.tied.get(c.i, ()):
                    fine |= (c.s > s0 + 80) & (c.s < s1 - 80)
            K = np.union1d(me.thin(c), np.flatnonzero(fine))
            c.K = K
            L, R = c.p[K] - c.n[K] * c.wl[K][:, None], c.p[K] + c.n[K] * c.wr[K][:, None]
            yl, yr = self.y(c, L), self.y(c, R)
            ties = [(self.chains[a], s0, s1) for a, s0, s1 in self.tied.get(c.i, ())]
            quad = shapely.polygons(np.stack([L[:-1], R[:-1], R[1:], L[1:]], 1))
            bad = ~shapely.is_valid(quad)  # on the inside of a very tight bend
            quad[bad] = shapely.buffer(quad[bad], 0)
            self.shape[c.i] = quad
            kind = {"path": "path_asphalt", "rail": "ballast"}.get(c.kind, "road_motorway" if c.kind in ("main", "link") else "road_asphalt")
            build = np.ones(len(K) - 1, bool)
            if c.kind in ("path", "rail"):  # only their bridges
                build = c.bridge[K[:-1]] | c.bridge[K[1:]]
            s = c.s[K]
            plain = shapely.contains(core, quad)
            build &= shapely.intersects(region, quad)
            cutters = {}
            for o, s0, s1 in ties:
                m = np.flatnonzero((s[1:] >= s0) & (s[:-1] <= s1))
                for k in m:
                    j = np.flatnonzero(shapely.intersects(self.shape[o.i], quad[k]))
                    j = j[np.abs(o.h[o.K[j]] - c.h[K[k]]) < 2]  # where they part, one may already pass over the other
                    near = list(self.shape[o.i][j])
                    if near:
                        cutters.setdefault(k, []).extend(near)
                        plain[k] = False
            A = lambda p, y: np.stack([p[:, 0], y, p[:, 1]], 1)
            PL, PR = A(L, yl), A(R, yr)
            w = c.wl[K] + c.wr[K]
            fast = c.kind in ("main", "link")
            U = lambda k, side: np.stack([(side * w[k] + c.la[K][k] - c.wl[K][k]) * 3.75 / c.lw[K][k] if fast else side * w[k], s[k]], 1)

            def put(i):
                tri = np.concatenate([np.stack([PL[i], PR[i], PL[i + 1]], 1), np.stack([PL[i + 1], PR[i], PR[i + 1]], 1)])
                uv = np.concatenate([np.stack([U(i, 0), U(i, 1), U(i + 1, 0)], 1), np.stack([U(i + 1, 0), U(i, 1), U(i + 1, 1)], 1)])
                mask = np.zeros((len(tri), 3, 2))
                mask[..., 1] = np.tile(c.lanes[K][i], 2)[:, None] / 255 if fast else 1
                soup.add(kind, tri, uv, mask, up=True)

            fk = fine[K[:-1]] & fine[K[1:]]
            i = np.flatnonzero(plain & build & ~fk)
            put(i)
            for k in np.flatnonzero((~plain | fk) & build):
                cut = shapely.union_all(cutters[k]).buffer(-0.02) if k in cutters else None
                m = int(np.ceil(w[k] / 1.6)) if fk[k] else 1
                f = np.linspace(0, 1, m + 1)[:, None]
                A0, B0 = L[k] + (R[k] - L[k]) * f, L[k + 1] + (R[k + 1] - L[k + 1]) * f
                tr = []
                # close to an old square also in short pieces along the road: its ground bends every 2 m
                short = len(rim[0]) and rim[2].query(c.p[K[k:k + 2]].mean(0))[0] < 12 + w[k]
                v = np.linspace(0, 1, (int(np.ceil((s[k + 1] - s[k]) / 1.6)) if short else 1) + 1)[:, None, None]
                G = A0 + (B0 - A0) * v
                for g in shapely.polygons(np.stack([G[:-1, :-1], G[:-1, 1:], G[1:, 1:], G[1:, :-1]], 2).reshape(-1, 4, 2)):
                    g = g if g.is_valid else shapely.make_valid(g)
                    if cut is not None:
                        g = g.difference(cut)
                    if not plain[k]:
                        g = g.intersection(region)
                    v = me.cap(g)
                    if len(v):
                        tr.append(v.reshape(-1, 3, 2))
                if len(tr):
                    f = np.concatenate(tr).reshape(-1, 2)
                    ss, lat, _ = c.local(f)
                    u = (lat + c.val("la", ss)) * 3.75 / c.lw[K][k] if fast else lat + c.val("wl", ss)
                    mask = np.broadcast_to([0, c.lanes[K][k] / 255 if fast else 1], (len(f) // 3, 3, 2))
                    soup.add(kind, np.stack([f[:, 0], self.y(c, f), f[:, 1]], 1).reshape(-1, 3, 3), np.stack([u, ss], 1).reshape(-1, 3, 2), mask, up=True)

    def side(self, c, off, up=0.0, k=None):
        """The line at `off` metres right of a chain, `up` above its surface."""
        k = slice(None) if k is None else k
        q = c.p[k] + c.n[k] * np.broadcast_to(off, c.s.shape)[k][:, None]
        return np.stack([q[:, 0], self.y(c, q) + up, q[:, 1]], 1)

    def lids(self, soup):
        """The hill over a tunnel: the natural ground as grass, closed from portal to portal."""
        closed = {}
        for c in self.live:
            if c.kind not in ("main", "link", "road"):
                continue
            e = np.flatnonzero(np.diff(np.concatenate([[0], c.tunnel.astype(int), [0]])))
            for i0, i1 in zip(e[::2], e[1::2]):
                k = np.arange(i0, i1)
                if len(k) < 3:
                    continue
                L, R = c.wl[k].max() + 9, c.wr[k].max() + 9
                lat = np.linspace(-L, R, int(np.ceil((L + R) / 3)) + 1)
                q = c.p[k][:, None] + c.n[k][:, None] * lat[None, :, None]
                natural = self.ground.state(q)
                for t in self.tiles:  # the ground as it would be without the tunnel: lower where another road runs over it
                    a, b = map(int, t.split("_"))
                    m = (q[..., 0] >= a * T) & (q[..., 0] <= a * T + T) & (q[..., 1] >= b * T) & (q[..., 1] <= b * T + T)
                    if m.any():
                        if t not in closed:
                            closed[t] = self.terrain(t, tunnels=False)
                        natural[m] = bil(closed[t], (q[m] - [a * T, b * T]) / 2)
                tube = (lat > -L + 5) & (lat < R - 5)
                h = np.where(tube, np.maximum(natural, c.h[k][:, None] + 5.6), natural) + 0.04
                for o in self.live:  # but never through a road above it
                    if o is not c and o.kind in ("main", "link", "road") and shapely.distance(o.line(), c.line()) < 30:
                        s, _, off = o.local(q.reshape(-1, 2))
                        yo = o.val("h", s)
                        m = (off < 0.01) & (o.inside(q.reshape(-1, 2)) > -3.2) & ~o.flag("tunnel", s) & ~o.flag("bridge", s)
                        h = np.where(m.reshape(h.shape), np.minimum(h, yo.reshape(h.shape) - 0.08), h)
                P = np.stack([q[..., 0], h, q[..., 1]], 2)
                a, b, d, f = P[:-1, :-1], P[:-1, 1:], P[1:, :-1], P[1:, 1:]
                keep = np.ones(a.shape[:2], bool)
                mid = (a + f)[..., [0, 2]].reshape(-1, 2) / 2
                for o in self.live:  # the other tube's lid is there already
                    if o.i < c.i and o.tunnel.any() and shapely.distance(o.line(), c.line()) < 40:
                        s, l2, off = o.local(mid)
                        keep &= ~(o.flag("tunnel", s) & (off < 0.01) & (l2 > -o.val("wl", s) - 7) & (l2 < o.val("wr", s) + 7)).reshape(keep.shape)
                # nor a slope across a carriageway in front of its own portal (tubes side by side begin some metres apart)
                u = np.linspace(0, 1, 4)
                at = np.concatenate([(a * (1 - v) + b * v) * (1 - w) + (d * (1 - v) + f * v) * w for v in u for w in u]).reshape(-1, 3)
                for o in self.live:
                    if o.kind in ("main", "link", "road") and shapely.distance(o.line(), c.line()) < 40:
                        s, _, off = o.local(at[:, [0, 2]])
                        up = at[:, 1] - o.val("h", s)
                        bad = (off < 0.01) & (o.inside(at[:, [0, 2]]) > -0.6) & (up > -0.02) & (up < 4.6) & ~o.flag("bridge", s)
                        keep &= ~bad.reshape(16, *keep.shape).any(0)
                tri = np.concatenate([np.stack([a, b, d], 2)[keep], np.stack([d, b, f], 2)[keep]])
                soup.add("bank_grass", tri, tri[..., [0, 2]], up=True)

    # ------------------------------------------------------------------ lines on the road
    def lines(self, soup):
        for c in self.live:
            if c.kind in ("path", "rail"):
                continue
            hl, hr = c.la, c.lb
            fast = c.kind in ("main", "link")
            one = fast or c.ways[0][1].get("oneway") == "yes"
            if fast or c.cls in ("trunk", "primary", "secondary"):
                for sign, h in ((-1, hl), (1, hr)):
                    w = 0.3 if c.kind == "main" else 0.25 if c.kind == "link" else 0.15
                    mid = sign * h
                    pts = c.p + c.n * mid[:, None]
                    y = self.y(c, pts)
                    if fast:
                        over = self.in_lanes(c, pts, y)
                        self.stripe(soup, c, mid, w, ~over)
                        if c.kind == "main":  # broad short dashes where lanes run in or out
                            self.dashes(soup, c, mid, 0.3, 6, 6, over)
                    else:
                        self.stripe(soup, c, mid, w, ~self.others(c, pts, y, 0.35))
            # lane lines, counted from the left edge
            n = c.lanes
            block = {}
            for e in c.meets if c.kind == "main" else ():
                if "side" not in e:
                    continue
                k = e["trunkLanes"][0] - 1 if e["side"] == "right" else e["trunkLanes"][1]
                at = next((c.raw_s[j] for j, v in enumerate(c.nodes) if v == e["node"]), None)
                i = int(round(at / c.ds)) + (-3 if e["what"] == "leaves" else 3)
                if 0 < i < len(n) and 0 < k < n[i]:
                    step, j = (-1 if e["what"] == "leaves" else 1), i
                    while 0 < j < len(n) - 1 and n[j] == n[i] and abs(j - i) * c.ds < 300:
                        j += step
                    block.setdefault(k, np.zeros(len(n), bool))[min(i, j):max(i, j) + 1] = True
            for k in range(1, int(n.max())):
                if one or n.max() > 2:
                    mid = -hl + k * c.lw
                    b = block.get(k, np.zeros(len(n), bool))
                    self.dashes(soup, c, mid, 0.15, *((6, 12) if fast else (3, 6)), (n > k) & ~b)
                    if b.any():
                        self.dashes(soup, c, mid, 0.3, 6, 6, (n > k) & b)
                elif c.cls not in ("residential", "living_street", "unclassified") or n.max() > 2:
                    self.dashes(soup, c, np.zeros(len(c.s)), 0.12, 3, 6, n > k)
            if c.kind == "link":
                self.gore(soup, c)

    def in_lanes(self, c, q, y, margin=0.4):
        """True where points lie in the lanes (not on the hard shoulder) of another carriageway at the same height."""
        hit = np.zeros(len(q), bool)
        for i in np.unique(self.tree.query(shapely.points(q), "intersects")[1]):
            o = self.chains[i]
            if o is c or o.kind not in ("main", "link"):
                continue
            s, lat, off = o.local(q)
            hit |= (off < 0.01) & (lat > margin - o.val("la", s)) & (lat < o.val("lb", s) - margin) & (np.abs(o.val("h", s) - y) < 1.5)
        return hit

    def gore(self, soup, c):
        """Hatched area between a slip road and the carriageway it leaves or joins: slanted bars of 1 m every 5 m."""
        for a, s0, s1 in self.tied.get(c.i, ()):
            o = self.chains[a]
            if o.kind not in ("main", "link"):
                continue
            m = (c.s >= s0 - 60) & (c.s <= s1 + 60)
            st = np.arange(c.s[m][0], c.s[m][-1], 1.0)
            mid = np.stack([np.interp(st, c.s, c.p[:, x]) for x in (0, 1)], 1)
            n = np.stack([np.interp(st, c.s, c.n[:, x]) for x in (0, 1)], 1)
            ss, lat, off = o.local(mid)
            right = lat > 0  # the slip road lies right of the carriageway: its left edge faces it
            sg = np.where(right, 1, -1)[:, None]
            mine = mid + n * np.where(right, -c.val("la", st), c.val("lb", st))[:, None]
            _, l2, _ = o.local(mine)
            gap = np.where(right, l2 - o.val("lb", ss), -o.val("la", ss) - l2)
            room = np.where(right, o.val("wr", ss) - o.val("lb", ss), o.val("wl", ss) - o.val("la", ss)) + np.where(right, c.val("wl", st) - c.val("la", st), c.val("wr", st) - c.val("lb", st))
            ground = ~(c.flag("bridge", st) | o.flag("bridge", ss) | c.flag("tunnel", st) | o.flag("tunnel", ss)) & (np.abs(c.val("h", st) - o.val("h", ss)) < 0.5)
            ok = (gap > 0.7) & (gap < np.where(ground, room + 4.5, room - 0.1)) & (off < 0.01) & (np.abs(lat) < 40)
            other = mine - n * sg * gap[:, None]
            # paving over the wedge of grass between the two
            e = mid + n * np.where(right, -c.val("wl", st), c.val("wr", st))[:, None]
            f = e - n * sg * np.maximum(gap - room, 0)[:, None]
            wedge = ok & ground & (gap > room - 0.1)
            if wedge.any():
                e, f = e + n * sg * 0.1, f - n * sg * 0.1
                E, F = (np.stack([v[:, 0], y + 0.004, v[:, 1]], 1) for v, y in ((e, self.y(c, e)), (f, self.y(o, f))))
                k = np.arange(0, len(st), 3)
                # not where a third road runs through between the two
                q = (e[:, None] + (f - e)[:, None] * np.linspace(0, 1, 5)[None, :, None]).reshape(-1, 2)
                y = np.repeat(E[:, 1], 5)
                for i in np.unique(self.tree.query(shapely.points(q), "intersects")[1]):
                    x = self.chains[i]
                    if x is not c and x is not o and x.kind not in ("path", "rail"):
                        wedge &= ~((x.inside(q) > -0.1) & (np.abs(x.val("h", x.local(q)[0]) - y) < 3)).reshape(-1, 5).any(1)
                good = np.array([wedge[i:i + 4].all() for i in k])
                for q in range(len(k) - 1):
                    if good[q]:
                        i, j = k[q], k[q + 1]
                        soup.add("road_asphalt", np.array([(E[i], F[i], E[j]), (E[j], F[i], F[j])]), up=True)
            slant = 1 if c.nodes[0] in o.nodes else -1  # against the traffic that comes near
            bars = []
            for k in range(2, len(st) - 6, 5):
                j = k + int(round(min(max(gap[k], 0), 6.0))) * slant
                if not (1 <= j < len(st) - 1) or not ok[[k - 1, k, k + 1]].all() or not ok[[j - 1, j, j + 1]].all():
                    continue
                way = other[j] - mine[k]
                in_ = way / max(np.hypot(*way), 0.1) * 0.35
                bars.append((mine[k] + in_, mine[k + 1] + in_, other[j] - in_, other[j + 1] - in_))
            if not bars:
                continue
            q = np.array(bars).reshape(-1, 2)
            y = np.maximum(self.y(c, q), self.y(o, q)) + 0.016
            P = np.stack([q[:, 0], y, q[:, 1]], 1).reshape(-1, 4, 3)
            tri = np.concatenate([P[:, [0, 1, 2]], P[:, [2, 1, 3]]])
            soup.add("mark_area", tri, tri[..., [0, 2]], np.broadcast_to([0, 0.95], (len(tri), 3, 2)), solid=False, up=True)

    def stripe(self, soup, c, mid, w, ok):
        K = c.K
        a, b = self.side(c, mid - w / 2, 0.012, K), self.side(c, mid + w / 2, 0.012, K)
        # a piece counts when all stations between its ends are free
        run = np.array([ok[i:j + 1].all() for i, j in zip(K[:-1], K[1:])])
        for k in np.flatnonzero(run):
            soup.quads("mark_line", a[k:k + 2], b[k:k + 2], s=c.s[K][k:k + 2], solid=False, up=True, mask=np.broadcast_to([0, 0.95], (2, 3, 2)))

    def dashes(self, soup, c, mid, w, dash, gap, ok):
        s0 = np.arange(1.0, c.L - dash, dash + gap)
        if not len(s0):
            return
        st = np.stack([s0, s0 + dash], 1)
        i0, i1 = (np.clip(np.rint(st / c.ds).astype(int), 0, len(c.s) - 1)).T
        keep = ok[i0] & ok[i1]
        st = st[keep]
        if not len(st):
            return
        f = st.ravel()
        p = np.stack([np.interp(f, c.s, c.p[:, a]) for a in (0, 1)], 1)
        n = np.stack([np.interp(f, c.s, c.n[:, a]) for a in (0, 1)], 1)
        m = np.interp(f, c.s, np.broadcast_to(mid, c.s.shape))
        q = np.stack([p + n * (m - w / 2)[:, None], p + n * (m + w / 2)[:, None]], 1)
        y = self.y(c, q.reshape(-1, 2)).reshape(-1, 2) + 0.012
        clear = np.ones(len(st), bool)
        if c.kind != "main":
            clear = ~self.others(c, q.mean(1), y.mean(1), 0.2, before=c.i).reshape(-1, 2).any(1)
        P = np.stack([q[..., 0], y, q[..., 1]], 2).reshape(-1, 2, 2, 3)[clear]  # dash, end, side
        tri = np.concatenate([np.stack([P[:, 0, 0], P[:, 0, 1], P[:, 1, 0]], 1), np.stack([P[:, 1, 0], P[:, 0, 1], P[:, 1, 1]], 1)])
        uv = np.concatenate([np.broadcast_to([[0, 0], [1, 0], [0, dash]], (len(P), 3, 2)), np.broadcast_to([[0, dash], [1, 0], [1, dash]], (len(P), 3, 2))])
        soup.add("mark_line", tri, uv, np.broadcast_to([0, 0.95], (len(tri), 3, 2)), solid=False, up=True)

    # ------------------------------------------------------------------ edges: verges, rails, decks
    def edges(self, soup, heights):
        def field(q):
            out = np.full(len(q), np.nan)
            for t, h in heights.items():
                i, j = map(int, t.split("_"))
                m = (q[:, 0] >= i * T) & (q[:, 0] <= i * T + T) & (q[:, 1] >= j * T) & (q[:, 1] <= j * T + T)
                if m.any():
                    out[m] = bil(h, (q[m] - [i * T, j * T]) / 2)
            return out

        self.field = field
        self.rails = []
        for c in self.live:
            K = c.K
            on = c.bridge
            nearb = ndi.maximum_filter1d(on.astype(float), int(60 / c.ds) * 2 + 1) > 0
            for sign, w in ((-1, c.wl), (1, c.wr)):
                q = c.p + c.n * (sign * w)[:, None]
                y = self.y(c, q)
                free = ~self.others(c, q + c.n * (sign * 0.6), y, 0)
                g = field(q)
                low = np.where(np.isnan(g), y - 0.3, np.minimum(y - 0.25, g - 0.3))
                low = np.where(self.road_below(c, q, y), np.maximum(low, y - 0.9), low)  # the ground there is the floor of the trench: no wall across it
                if c.kind not in ("path", "rail"):  # a skirt down into the ground
                    ok = free & ~on & ~c.tunnel
                    a, b = np.stack([q[:, 0], y, q[:, 1]], 1), np.stack([q[:, 0], low, q[:, 1]], 1)
                    deep = y - low > 1.0
                    for m, kind in ((ok & ~deep, "road_asphalt"), (ok & ndi.binary_dilation(deep), "concrete")):
                        if sign > 0:
                            soup.quads(kind, a[K], b[K], m[K], s=c.s[K], solid=kind == "concrete")
                        else:
                            soup.quads(kind, b[K], a[K], m[K], s=c.s[K], solid=kind == "concrete")
                if c.kind in ("main", "link"):  # the gravel strip
                    e = q + c.n * (sign * VERGE)
                    strip = free & ~on & ~c.tunnel & ~self.others(c, e, y, -0.1) & ~((sign < 0) & (c.median < 2 * VERGE + 0.4))
                    eb = np.stack([e[:, 0], np.maximum(y - 0.12, np.nan_to_num(field(e), nan=-99) + 0.015), e[:, 1]], 1)
                    ea = np.stack([q[:, 0], y - 0.015, q[:, 1]], 1)
                    soup.quads("road_gravel", *((ea[K], eb[K]) if sign > 0 else (eb[K], ea[K])), strip[K], u=(0, VERGE), s=c.s[K], up=True)
                    drop = field(c.p + c.n * (sign * (w + 9))[:, None])
                    steep = np.nan_to_num(y - drop, nan=0) > 1.3
                    outer = (c.bend * sign < -1 / 900)
                    need = (nearb | steep | outer | (c.kind == "main") & (sign < 0)) & ~c.tunnel
                    # no rail shorter than 40 m, no gap shorter than 80 m
                    need = ndi.binary_opening(ndi.binary_closing(np.pad(need, 20, mode="edge"), np.ones(17)), np.ones(9))[20:-20] | nearb
                    r = sign * (w + self.rail_at(c, sign))
                    p = c.p + c.n * r[:, None]
                    ok = need & ~self.others(c, p, y, -0.9)
                    if "roadside" not in self.a.without:
                        self.rail(soup, c, r, ok, sign)
            if on.any() and "structures" not in self.a.without:
                self.decks(soup, c, field)

    @staticmethod
    def rail_at(c, sign):
        """Metres from the paving to the guard rail; in the middle of a narrow median."""
        return np.minimum(RAIL, np.nan_to_num(np.maximum(c.median, 0.1) / 2, nan=9)) if sign < 0 else np.full(len(c.s), RAIL)

    def rail(self, soup, c, off, ok, sign, step=4.0):
        """W-beam guard rail with posts; the solid is one smooth thin wall. `sign`: the side of the road it stands on."""
        e = np.flatnonzero(np.diff(np.concatenate([[0], ok.astype(int), [0]])))
        for i0, i1 in zip(e[::2], e[1::2]):
            if i1 - i0 < 3:
                continue
            k = c.K[(c.K > i0) & (c.K < i1 - 1)]
            k = np.concatenate([[i0], k, [i1 - 1]])
            foot = self.side(c, off, 0, k)
            face = -sign  # towards the road
            n = np.stack([c.n[k][:, 0], np.zeros(len(k)), c.n[k][:, 1]], 1) * face
            up = np.array([0, 1.0, 0])
            prof = [(0.75, 0.0), (0.68, 0.08), (0.60, 0.01), (0.52, 0.08), (0.44, 0.0)]
            s = c.s[k]
            self.rails.append((c.i, sign, float(c.s[i0]), float(c.s[i1 - 1])))
            L = [foot + up * h + n * d for h, d in prof]
            for a, b in zip(L[:-1], L[1:]):
                soup.quads("galvanised", *((a, b) if face < 0 else (b, a)), s=s, both=True, solid=False)
            # solid: front, top, back
            f0, f1, b1, b0 = foot + n * 0.08 - up * 0.4, foot + n * 0.08 + up * 0.95, foot - n * 0.10 + up * 0.95, foot - n * 0.10 - up * 0.4
            for a, b in ((f1, f0), (b1, f1), (b0, b1)):
                soup.quads("", *((a, b) if face < 0 else (b, a)), s=s, draw=False)
            ps = np.arange(c.s[i0] + 0.5, c.s[i1 - 1], step)
            at = np.stack([np.interp(ps, c.s, (c.p + c.n * np.broadcast_to(off, c.s.shape)[:, None])[:, a]) for a in (0, 1)], 1)
            y = self.y(c, at)
            for p, yy, ss in zip(at, y, ps):
                d = c.d[min(len(c.s) - 1, int(round(ss / c.ds)))]
                nn = np.array([-d[1], d[0]]) * face
                self.post(soup, p - nn * 0.05, d, yy)

    @staticmethod
    def post(soup, p, d, y, h=0.70, a=0.05, b=0.04):
        n = np.array([-d[1], d[0]])
        c = [p + d * a * u + n * b * v for u, v in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
        f = []
        for k in range(4):
            A, B = c[k], c[(k + 1) % 4]
            f += [((A[0], y - .4, A[1]), (B[0], y - .4, B[1]), (A[0], y + h, A[1])), ((A[0], y + h, A[1]), (B[0], y - .4, B[1]), (B[0], y + h, B[1]))]
        soup.add("galvanised", np.array(f), solid=False)

    def decks(self, soup, c, field):
        """Slab, edge beams, parapets, piers and abutments of a chain's bridges."""
        e = np.flatnonzero(np.diff(np.concatenate([[0], c.bridge.astype(int), [0]])))
        thick = ch.THICK[c.kind]
        beam = {"main": 0.9, "link": 0.8, "road": 1.2, "path": 0.25, "rail": 0.8}[c.kind]
        for i0, i1 in zip(e[::2], e[1::2]):
            i0, i1 = max(0, i0 - 1), min(len(c.s) - 1, i1)
            k = np.unique(np.concatenate([[i0], c.K[(c.K > i0) & (c.K < i1)], [i1]]))
            s = c.s[k]
            under = []
            for sign, w in ((-1, c.wl), (1, c.wr)):
                q = c.p + c.n * (sign * (w + beam / 2))[:, None]
                ok = ~self.others(c, q, self.y(c, q), 0)[k]
                a, b = self.side(c, sign * w, 0, k), self.side(c, sign * (w + beam), 0, k)
                up = np.array([0, 1.0, 0])
                h = 0.12 if c.kind in ("main", "link", "road") else 0.02
                lr = lambda x, y: (x, y) if sign > 0 else (y, x)
                soup.quads("concrete_light", *lr(a, a + up * h), ok, s=s)
                soup.quads("concrete_light", *lr(a + up * h, b + up * h), ok, s=s)
                soup.quads("concrete_light", *lr(b + up * h, b - up * 0.55), ok, s=s)
                inner = b - up * thick - np.stack([c.n[k][:, 0], 0 * s, c.n[k][:, 1]], 1) * sign * min(0.9, beam + 0.4)
                soup.quads("concrete", *lr(b - up * 0.55, inner), ok, s=s)
                under.append((np.where(ok[:, None], inner, a - up * thick)))
                self.parapet(soup, c, b + up * h, k, ok, sign)
            soup.quads("soffit", under[1], under[0], s=s)
            # abutments: walls across both ends, down into the ground
            for m, turn in ((i0, 1), (i1, -1)):
                l, r = (np.array([c.p[m] + c.n[m] * v]) for v in (-c.wl[m] - beam, c.wr[m] + beam))
                yy = self.y(c, np.concatenate([l, r]))
                g = np.nan_to_num(field(np.concatenate([l + c.d[m] * turn * 3, r + c.d[m] * turn * 3])), nan=yy.min() - 8)
                bot = min(g.min(), yy.min() - 2) - 1
                A, B = np.array([l[0][0], yy[0] - 0.05, l[0][1]]), np.array([r[0][0], yy[1] - 0.05, r[0][1]])
                a0, b0 = A.copy(), B.copy()
                a0[1] = b0[1] = bot
                f = np.array([(a0, b0, A), (A, b0, B)])
                soup.add("concrete", f)
                soup.add("concrete", f[:, ::-1], solid=False)
                # wing walls along the approach
                for v, w in ((l[0], -1), (r[0], 1)):
                    back = v - c.d[m] * turn * 7
                    yb = self.y(c, np.array([v, back]))
                    P = [np.array([v[0], bot, v[1]]), np.array([back[0], bot, back[1]]), np.array([v[0], yb[0] + 0.1, v[1]]), np.array([back[0], yb[1] + 0.1, back[1]])]
                    if not self.others(c, np.array([v, back]), yb, 0).any():
                        f = np.array([(P[0], P[1], P[2]), (P[2], P[1], P[3])])
                        soup.add("concrete", f)
                        soup.add("concrete", f[:, ::-1], solid=False)
            self.piers(soup, c, c.s[i0], c.s[i1], field, thick)

    def parapet(self, soup, c, top, k, ok, sign):
        """Steel railing on the edge beam: posts every 2.5 m, three bars; solid wall 1.1 m high."""
        up = np.array([0, 1.0, 0])
        n = np.stack([c.n[k][:, 0], np.zeros(len(k)), c.n[k][:, 1]], 1) * sign
        base = top - n * 0.15
        s = c.s[k]
        lr = lambda x, y: (x, y) if sign > 0 else (y, x)
        for h in (0.35, 0.68, 1.02):
            soup.quads("steel_rail", *lr(base + up * (h + 0.05), base + up * h), ok, s=s, both=True, solid=False)
        soup.quads("", *lr(base + up * 1.1 - n * 0.05, base - n * 0.05 - up * 0.2), ok, s=s, draw=False)
        for m in range(len(k) - 1):
            if not (ok[m] and ok[m + 1]):
                continue
            cnt = max(1, int(round((s[m + 1] - s[m]) / 2.5)))
            for u in np.arange(cnt) / cnt:
                p = base[m] * (1 - u) + base[m + 1] * u
                self.post_at(soup, p, c.d[k[m]])

    @staticmethod
    def post_at(soup, p, d, h=1.02):
        n = np.array([-d[1], d[0]])
        c = [p[[0, 2]] + d * .03 * u + n * .03 * v for u, v in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
        f = []
        for k in range(4):
            A, B = c[k], c[(k + 1) % 4]
            f += [((A[0], p[1], A[1]), (B[0], p[1], B[1]), (A[0], p[1] + h, A[1])), ((A[0], p[1] + h, A[1]), (B[0], p[1], B[1]), (B[0], p[1] + h, B[1]))]
        soup.add("steel_rail", np.array(f), solid=False)

    def piers(self, soup, c, s0, s1, field, thick):
        """Pairs of columns, none on a road or track below."""
        L = s1 - s0
        want = 30 if c.kind in ("main", "link") else 24
        n = max(1, int(np.ceil(L / want)))
        below = []
        for i in self.tree.query(c.line(), "intersects"):
            o = self.chains[i]
            if o is not c and o.kind != "path":
                below.append((o, 1.4))
        for g in self.rail_lines[self.rail_tree.query(c.line().buffer(15), "intersects")] if len(self.rail_lines) else []:
            below.append((g, 3.2))

        def free(q, y):
            for o, m in below:
                if isinstance(o, ch.Chain):
                    s, _, _ = o.local(q)
                    if ((o.inside(q) > -m) & (o.val("h", s) < y - 1.5)).any():
                        return False
                elif (shapely.distance(o, shapely.points(q)) < m).any():
                    return False
            return True

        for v in np.arange(1, n) / n:
            for shift in (0, 3, -3, 6, -6, 9, -9, 12, -12):
                s = s0 + v * L + shift
                if not s0 + 6 < s < s1 - 6:
                    continue
                m = int(round(s / c.ds))
                wide = c.wl[m] + c.wr[m]
                cols = [0.0] if wide < 7 else [-c.wl[m] + 1.6, c.wr[m] - 1.6] if wide < 15 else [-c.wl[m] + 1.8, (c.wr[m] - c.wl[m]) / 2, c.wr[m] - 1.8]
                q = np.array([c.p[m] + c.n[m] * v for v in cols])
                y = self.y(c, q)
                if not free(q, y.min()):
                    continue
                g = np.nan_to_num(field(q), nan=y.min() - 8)
                tall = y.min() - g.min()
                if tall < 2.5:
                    break
                r = 0.45 if c.kind in ("path",) else 0.6 if tall < 12 else 0.95
                for p, yy, gg in zip(q, y, g):
                    soup.drum("concrete", p, r, gg - 1, yy - thick + 0.05)
                if len(cols) > 1:
                    soup.box("concrete", c.p[m] + c.n[m] * (cols[0] + cols[-1]) / 2, c.n[m], ((cols[-1] - cols[0]) / 2 + 0.9, 0.7), y.min() - thick - 0.75, y.min() - thick + 0.05)
                break

    # ------------------------------------------------------------------ pictures
    PAINT = {  # landuse … : ground class, colour sRGB
        "farmland": (7, (139, 126, 98)), "meadow": (5, (112, 122, 78)), "grass": (4, (103, 118, 72)), "forest": (6, (72, 62, 47)), "wood": (6, (72, 62, 47)), "scrub": (5, (92, 86, 62)), "heath": (5, (110, 108, 74)),
        "grassland": (5, (112, 122, 78)), "orchard": (5, (108, 116, 74)), "residential": (4, (124, 122, 104)), "industrial": (2, (140, 137, 131)), "commercial": (2, (140, 137, 131)), "retail": (2, (140, 137, 131)),
        "allotments": (4, (104, 108, 76)), "cemetery": (4, (98, 108, 74)), "quarry": (3, (160, 148, 122)), "landfill": (7, (130, 120, 98)), "construction": (7, (140, 126, 102)), "farmyard": (2, (138, 130, 116)),
        "park": (4, (102, 118, 72)), "pitch": (9, (92, 122, 74)), "golf_course": (4, (104, 124, 70)), "garden": (4, (104, 114, 76)), "water": (8, (62, 72, 66)), "wetland": (5, (92, 100, 66)), "sand": (7, (178, 162, 128)),
        "basin": (8, (62, 72, 66)), "reservoir": (8, (62, 72, 66)), "railway": (3, (126, 118, 108)), "parking": (1, (112, 111, 110)), "recreation_ground": (4, (102, 118, 72)), "village_green": (4, (102, 118, 72)),
        "plant_nursery": (7, (120, 118, 84)), "greenhouse_horticulture": (2, (150, 150, 148)), "brownfield": (7, (128, 120, 98)), "greenfield": (5, (112, 118, 78)), "religious": (4, (104, 114, 76)), "bare_rock": (3, (150, 146, 138)),
    }

    def use_of(self, t):
        for k in ("natural", "landuse", "leisure", "amenity", "waterway"):
            v = {"riverbank": "water"}.get(t.get(k), t.get(k))
            if t.get("water") and k == "natural":
                v = "water"
            if v in self.PAINT:
                return v
        return None

    def prepare_areas(self):
        self.uses = [(self.use_of(t), g, i, t) for i, t, g in self.areas]
        self.uses = sorted([u for u in self.uses if u[0]], key=lambda u: -u[1].area)
        self.use_tree = shapely.STRtree([u[1] for u in self.uses])
        self.small = [(w, shapely.LineString(w[2])) for w in self.ways if len(w[2]) > 1 and ("highway" in w[1] or "railway" in w[1] or "waterway" in w[1]) and w[1].get("tunnel") in (None, "no")]
        self.small_tree = shapely.STRtree([g for _, g in self.small])
        self.rail_lines = np.array([g for w, g in self.small if ch.kind_of(w[1]) == "rail"] or [], object)
        self.rail_tree = shapely.STRtree(self.rail_lines)

    def picture(self, t, heights):
        n = 1024
        i, j = map(int, t.split("_"))
        x0, z0, k = i * T, j * T, n / T
        cell = shapely.box(x0, z0, x0 + T, z0 + T)
        rng = np.random.default_rng(abs(hash((i, j))) % 2**32)
        img, cls = Image.new("RGB", (n, n), (118, 122, 84)), Image.new("L", (n, n), 5)
        di, dc = ImageDraw.Draw(img), ImageDraw.Draw(cls)
        f = lambda c: [((x - x0) * k, (z - z0) * k) for x, z in np.asarray(c)[:, :2]]

        def fill(g, value, colour):
            for p in shapely.get_parts(g):
                if p.geom_type == "Polygon" and not p.is_empty and p.area > 0.5:
                    dc.polygon(f(p.exterior.coords), fill=value)
                    di.polygon(f(p.exterior.coords), fill=tuple(colour))

        for q in sorted(self.use_tree.query(cell, "intersects")):
            use, g, oid, _ = self.uses[q]
            v, colour = self.PAINT[use]
            shift = (oid * 7919 % 17 - 8) if use == "farmland" else (oid * 7919 % 9 - 4)
            colour = [min(255, max(0, c + shift + (oid % 5 - 2 if m == 1 else 0))) for m, c in enumerate(colour)]
            if use == "farmland" and oid % 5 < 2:  # winter crops
                v, colour = 5, (116 + shift, 126 + shift, 78 + shift)
            if use in ("forest", "wood"):  # leaf litter inside, dead grass at the edge
                fill(g.buffer(3).intersection(cell), 5, (88, 80, 56))
                g = g.buffer(-2)
            fill(g.intersection(cell), v, colour)
        for q in self.small_tree.query(cell, "intersects"):
            w, g = self.small[q]
            tg = w[1]
            if "waterway" in tg:
                wd = {"river": 12, "canal": 10, "stream": 2.5}.get(tg["waterway"], 1.4)
                fill(g.buffer(ch.num(tg.get("width"), wd) / 2).intersection(cell), 8, (66, 74, 66))
            elif ch.kind_of(tg) == "rail" and tg.get("bridge") in (None, "no"):
                fill(g.buffer(2.6).intersection(cell), 10, (112, 100, 90))
            elif tg.get("bridge") in (None, "no") and ch.kind_of(tg) in ("road", "path"):
                _, _, l, r = ch.section(tg)
                rough = tg.get("surface") in ("ground", "dirt", "grass", "gravel", "unpaved", "compacted", "fine_gravel", "earth") or (tg["highway"] in ("track", "path", "bridleway") and tg.get("surface") not in ("asphalt", "paved", "concrete"))
                fill(g.buffer((l + r) / 2).intersection(cell), 3 if rough else 1, (142, 130, 106) if rough else (110, 110, 111))
        here = [c for c in self.tree.query(cell, "intersects") if self.chains[c].kind in ("main", "link", "road")]
        part = lambda keep: [shapely.union_all([q for q, s in zip(self.shape[c], self.chains[c].K) if keep(self.chains[c], s)]) for c in here]
        road = part(lambda c, s: not c.tunnel[s])
        ground = part(lambda c, s: not c.bridge[s] and not c.tunnel[s])
        tubes = [p for g in part(lambda c, s: c.tunnel[s]) for p in shapely.get_parts(g.buffer(1.6, cap_style="flat", join_style="mitre").intersection(cell)) if p.geom_type == "Polygon" and not p.is_empty]
        for g in ground:
            fill(g.buffer(2.0).intersection(cell), 4, (108, 114, 76))
        for g in ground:
            fill(g.buffer(0.2).intersection(cell), 1, (104, 104, 106))
        a = np.asarray(img).astype(np.float32)
        # banks and ditches: rough grass in two tones, more of the pale one where the ground was moved
        zoom = lambda v: ndi.zoom(v, n / v.shape[0], order=1)[:n, :n]
        patch = zoom(rng.standard_normal((40, 40))) * 0.6 + zoom(rng.standard_normal((170, 170))) * 0.6
        moved = np.clip(np.abs(zoom(self.moved[t])) / 0.35, 0, 1) * np.isin(np.asarray(cls), (3, 4, 5, 6, 7))
        rough = np.where((patch > 0.25)[..., None], (134, 126, 84), np.where((patch < -0.55)[..., None], (78, 86, 50), (102, 108, 64)))
        a += (rough - a) * (0.85 * moved)[..., None]
        cls = Image.fromarray(np.where(moved > 0.5, 5, np.asarray(cls)).astype(np.uint8))
        noise = sum(ndi.zoom(rng.standard_normal((m, m)), n / m, order=1)[:n, :n] * w for m, w in ((16, 3.0), (64, 3.0), (256, 3.0)))
        # in a tunnel the ground is paved from wall to wall (0.9 m beside the paving): the game grows its own grass on meadow
        dt = ImageDraw.Draw(cls)
        for p in tubes:
            dt.polygon(f(p.exterior.coords), fill=1)
        self.surface = np.asarray(cls)
        soft = np.where(np.isin(self.surface, (1, 8)), 0.35, 1.0)
        a = np.clip(a + (noise * soft)[..., None], 0, 255)
        far = a.copy()  # with the hill over a tunnel as it looks from above
        fd = Image.fromarray(far.astype(np.uint8))
        d2 = ImageDraw.Draw(fd)
        for g in road:  # seen from far the decks are part of the picture
            for p in shapely.get_parts(g.intersection(cell)):
                if p.geom_type == "Polygon" and not p.is_empty:
                    d2.polygon(f(p.exterior.coords), fill=(104, 104, 106))
        near = Image.fromarray(a.astype(np.uint8))
        dn = ImageDraw.Draw(near)
        for p in tubes:
            dn.polygon(f(p.exterior.coords), fill=(104, 104, 106))
        return near, cls, fd

    # ------------------------------------------------------------------ plants
    def plants(self, t, h):
        i, j = map(int, t.split("_"))
        x0, z0 = i * T, j * T
        cell = shapely.box(x0, z0, x0 + T, z0 + T)
        rng = np.random.default_rng(1000 * (i + 500) + j + 500)
        fast = [c for c in self.chains if c.kind in ("main", "link")]
        g = 3.9
        gx, gz = np.meshgrid(np.arange(x0 + g / 2, x0 + T, g), np.arange(z0 + g / 2, z0 + T, g))
        q = np.stack([gx.ravel(), gz.ravel()], 1) + rng.uniform(-1.5, 1.5, (gx.size, 2))
        q = q[(q[:, 0] > x0 + 0.5) & (q[:, 0] < x0 + T - 0.5) & (q[:, 1] > z0 + 0.5) & (q[:, 1] < z0 + T - 0.5)]
        wood = [u for u in (self.uses[k] for k in self.use_tree.query(cell, "intersects")) if u[0] in ("forest", "wood", "scrub", "orchard", "allotments", "residential", "wetland")]
        pts = shapely.points(q)
        keep = np.zeros(len(q))
        for use, geo, _, _ in wood:
            keep = np.maximum(keep, shapely.contains(geo, pts) * {"forest": 1.0, "wood": 1.0, "scrub": 0.2, "orchard": 0.12, "allotments": 0.05, "residential": 0.04, "wetland": 0.06}[use])
        near = np.full(len(q), 1e9)
        for k in self.tree.query(cell.buffer(150), "intersects"):
            c = self.chains[k]
            if c.kind in ("main", "link", "road"):
                near = np.where(True, np.minimum(near, -c.inside(q)), near)
        # verge trees along the road where the map says nothing: most German motorways run between them
        clump = np.sin(q[:, 0] / 37 + np.sin(q[:, 1] / 23) * 1.7) + np.sin(q[:, 1] / 29 + np.sin(q[:, 0] / 41) * 1.3) + rng.normal(0, 0.25, len(q))
        bank = (near > 6) & (near < 22) & (clump > 0.35)
        keep = np.maximum(keep * np.where((near < 20) & (clump < -0.2), 0.25, 1), bank * 0.3)
        keep[(near < 5) | (near > 120)] = 0
        for k in self.small_tree.query(cell, "intersects"):
            w, ln = self.small[k]
            keep[shapely.distance(ln, pts) < (6 if "railway" in w[1] else 3.2)] = 0
        for u in (self.uses[k] for k in self.use_tree.query(cell, "intersects")):
            if u[0] in ("water", "basin", "reservoir", "parking"):
                keep[shapely.contains(u[1], pts)] = 0
        for a, b in self.wires:
            keep[shapely.distance(shapely.LineString([a, b]), pts) < 14] = 0
        m = rng.random(len(q)) < keep * np.clip(1.6 - near / 100, 0.35, 1)
        q, near = q[m], near[m]
        if len(q) > 2600:
            o = np.argsort(near)[:2600]
            q, near = q[o], near[o]
        y = bil(h, (q - [x0, z0]) / 2) if len(q) else np.zeros(0)
        rec = bytearray(struct.pack("<I", len(q)))
        rows = []
        for (x, z), yy, d in zip(q, y, near):
            tall = float(rng.uniform(3, 6.5)) if d < 11 else float(np.clip(rng.gamma(9, 1.35), 5, 23))
            r = min(tall * float(rng.uniform(0.2, 0.3)), max(1.2, d - 3))
            room = int(min(63, max(0, d / 0.2))) if d < 12.6 else 0
            con = rng.random() < (0.24 if np.sin(x / 130) + np.sin(z / 110) > 0.7 else 0.07)
            if con:  # above 14 m the game takes a pine for some, whose round green crown looks like a tree in leaf
                tall = min(tall, 13.8)
            rec += struct.pack("<HHfHHBBBB", round((x - x0) * 100), round((z - z0) * 100), yy, round(tall * 100), round(r * 100), int(con), 0, room << 2, int(rng.integers(256)))
            rows.append((x, z, tall, r, 200 if con else 90))
        # bushes in groups on the slopes, 4 m and more from the paving
        g = 1.6
        gx, gz = np.meshgrid(np.arange(x0 + g, x0 + T - g, g), np.arange(z0 + g, z0 + T - g, g))
        b = np.stack([gx.ravel(), gz.ravel()], 1)
        c2 = np.sin(b[:, 0] / 17 + np.sin(b[:, 1] / 13) * 1.9) + np.sin(b[:, 1] / 19 + np.sin(b[:, 0] / 11) * 1.4)
        b, c2 = (lambda m: (b[m], c2[m]))((c2 > 1.05) & (rng.random(len(b)) < 0.55))
        d = np.full(len(b), 1e9)
        for k in self.tree.query(cell.buffer(20), "intersects"):
            c = self.chains[k]
            if c.kind in ("main", "link", "road"):
                m = np.flatnonzero(np.isfinite(c.tree.query(b, distance_upper_bound=45)[0]))
                if len(m):
                    d[m] = np.minimum(d[m], -c.inside(b[m]))
        b, c2 = (lambda m: (b[m], c2[m]))((d > 4) & (d < 17))
        # undergrowth: closes the edge of a wood, thinner inside it
        more = []
        for u in wood:
            if u[0] in ("forest", "wood"):
                e = u[1].boundary.intersection(cell)
                if e.length > 3:
                    v = shapely.get_coordinates(shapely.line_interpolate_point(e, np.arange(1, e.length, 1.9))) if e.geom_type == "LineString" else np.concatenate([shapely.get_coordinates(shapely.line_interpolate_point(l, np.arange(1, l.length, 1.9))) for l in shapely.get_parts(e) if l.geom_type == "LineString" and l.length > 3] or [np.zeros((0, 2))])
                    more.append(v + rng.normal(0, 0.9, v.shape))
                v = np.stack([rng.uniform(x0, x0 + T, 1500), rng.uniform(z0, z0 + T, 1500)], 1)
                more.append(v[shapely.contains(u[1], shapely.points(v))])
        if more:
            more = np.concatenate(more)
            more = more[((more - [x0, z0]) > 0.6).all(1) & ((more - [x0, z0]) < T - 0.6).all(1)]
            d = np.full(len(more), 1e9)
            for k in self.tree.query(cell.buffer(20), "intersects"):
                if self.chains[k].kind in ("main", "link", "road"):
                    m = np.flatnonzero(np.isfinite(self.chains[k].tree.query(more, distance_upper_bound=140)[0]))
                    if len(m):
                        d[m] = np.minimum(d[m], -self.chains[k].inside(more[m]))
            more = more[(d > 5) & (d < 90)]
            more = more[rng.permutation(len(more))[:900]]
            b, c2 = np.concatenate([b[:700], more]), np.concatenate([c2[:700], rng.uniform(1.05, 1.9, len(more))])
        for k in self.small_tree.query(cell, "intersects"):
            m = shapely.distance(self.small[k][1], shapely.points(b)) > 2.6
            b, c2 = b[m], c2[m]
        for u in (self.uses[k] for k in self.use_tree.query(cell, "intersects")):
            if u[0] in ("water", "basin", "reservoir"):
                m = ~shapely.contains(u[1], shapely.points(b))
                b, c2 = b[m], c2[m]
        b, c2 = b[:1600], c2[:1600]
        low = bytearray(struct.pack("<I", len(b)))
        for (x, z), v in zip(b, c2):
            low += struct.pack("<HHHBB", round((x - x0) * 100), round((z - z0) * 100), round(100 * min(3, 0.8 + (v - 1.05) * 2 + rng.uniform(0, 0.8))), 0, int(rng.integers(128, 256)))  # the dark evergreen one; below 128 is a bush in full leaf
        self.low = bytes(low)
        return bytes(rec), rows

    # ------------------------------------------------------------------ map data
    def data(self):
        out = {t: {"buildings": [], "roads": [], "water": [], "barriers": [], "trees": 0, "rails": [], "areas": [], "points": [], "pois": [], "entrances": [], "names": [], "credit": OSM} for t in self.tiles}
        used = defaultdict(int)
        for c in self.chains:
            for n in c.nodes:
                if n is not None:
                    used[n] += 1
        for c in self.live:
            if c.kind in ("path", "rail"):
                continue
            for wid, t, k0, k1 in c.ways:
                s0, s1 = c.raw_s[k0], c.raw_s[k1]
                must = [c.raw_s[k] for k in range(k0, k1 + 1) if k in (k0, k1) or used.get(c.nodes[k], 0) > 1]
                ss = np.unique(np.round(np.concatenate([must, c.s[c.K][(c.s[c.K] > s0) & (c.s[c.K] < s1)]]), 3))
                far = [v for v in ss if any(abs(v - m) < 0.002 for m in must) or min(abs(v - m) for m in must) > 3]
                pts = np.stack([np.interp(far, c.s, c.p[:, a]) for a in (0, 1)], 1)
                for m in range(k0, k1 + 1):  # places that several chains share are the same to the decimetre
                    if c.nodes[m] is not None and used[c.nodes[m]] > 1:
                        pts[int(np.argmin(np.abs(np.array(far) - c.raw_s[m])))] = self.place[c.nodes[m]]
                if t.get("_flipped"):
                    pts = pts[::-1]
                n, lw, wl, wr = ch.section(t)
                r = {"id": f"w{wid}", "class": t["highway"], **({"name": t["name"]} if t.get("name") else {}), **({"ref": t["ref"]} if t.get("ref") else {}), "surface": "asphalt", "surfaceTagged": True,
                     "width": round(n * lw + 0.55, 1), "widthFrom": "lanes", "lanes": int(n)}
                if t.get("oneway") in ("yes", "1", "true") or t["highway"].startswith("motorway") or t.get("junction") == "roundabout":
                    r["oneway"] = True
                v = ch.num(t.get("maxspeed"))
                if v:
                    r["maxspeed"] = int(v)
                if t.get("bridge") not in (None, "no"):
                    r["bridge"] = True
                if t.get("tunnel") not in (None, "no"):
                    r["tunnel"] = True
                lay = int(ch.num(t.get("layer"), 0))
                if lay:
                    r["layer"] = lay
                line = shapely.LineString(pts)
                for tile in self.tiles:
                    i, j = map(int, tile.split("_"))
                    cell = shapely.box(i * T, j * T, i * T + T, j * T + T)
                    if not line.intersects(cell):
                        continue
                    g = line.intersection(cell)
                    for part in shapely.get_parts(g):
                        if part.geom_type != "LineString" or part.length < 0.15:
                            continue
                        l = np.round(np.asarray(part.coords), 1)
                        out[tile]["roads"].append(r | ({"cut": True} if part.length < line.length - 0.01 else {}) | {"line": [v if v % 1 else int(v) for v in l.ravel().tolist()]})
        for q in range(len(self.uses)):
            use, g, oid, t = self.uses[q]
            if use not in ("water", "basin", "reservoir") or g.area < 60:
                continue
            for tile in self.tiles:
                i, j = map(int, tile.split("_"))
                cell = shapely.box(i * T, j * T, i * T + T, j * T + T)
                if g.intersects(cell):
                    for n, p in enumerate(shapely.get_parts(g.intersection(cell).simplify(0.4))):
                        if p.geom_type == "Polygon" and p.area > 40:
                            out[tile]["water"].append({"id": f"w{oid // 2}", "kind": "water", **({"name": t["name"]} if t.get("name") else {}), "cut": True, "area": round(p.area, 1),
                                                       "rings": [[round(float(v), 1) for v in np.asarray(r.coords)[:-1].ravel()] for r in (p.exterior, *p.interiors)]})
        return out

    # ------------------------------------------------------------------ all of it
    def bake(self):
        a, out = self.a, self.a.out
        own_folder.fresh(out, a.inputs, "corridor")
        for d in ("tiles", "houses", "roads", "bridges", "overview"):
            (out / d).mkdir(parents=True)
        (out / "houses" / "kit").symlink_to((self.world / "houses" / "kit").resolve())
        t0 = time.time()
        self.wires, self.moved = [], {}
        self.prepare_areas()
        self.load_net() if a.net else self.roads()
        self.log(f"roads {time.time() - t0:.0f} s")
        soup = me.Soup(self.tiles)
        self.ribbons(soup)
        ring = {f"{i + dx}_{j + dz}" for i, j in (map(int, t.split("_")) for t in self.tiles) for dx in (-1, 0, 1) for dz in (-1, 0, 1)} & self.every
        heights = {t: self.terrain(t) for t in [*self.tiles, *sorted(ring - set(self.tiles))]}
        self.log(f"terrain {time.time() - t0:.0f} s")
        self.lines(soup)
        self.lids(soup)
        self.edges(soup, heights)
        self.log(f"meshes {time.time() - t0:.0f} s")
        data = self.data()
        entries, far, bridges = [], [], []
        for t in self.tiles:
            i, j = map(int, t.split("_"))
            d = out / "tiles" / t
            d.mkdir()
            h = heights[t]
            h.tofile(d / "height.bin")
            img, cls, fd = self.picture(t, h)
            img.save(d / "ground.webp", quality=62, method=6)
            small = fd.resize((512, 512), Image.BOX)
            small.save(d / "ground_far.webp", quality=60, method=6)
            cls.save(d / "surface.png", optimize=True)
            trees, rows = self.plants(t, h)
            (d / "trees.bin").write_bytes(trees)
            (d / "shrubs.bin").write_bytes(self.low)
            (d / "furniture.json").write_text(json.dumps({"invented": True, "points": []}))
            data[t]["trees"] = len(rows)
            (d / "data.json").write_text(json.dumps(data[t], ensure_ascii=False, separators=(",", ":")))
            soup.save(out / "parts" / t / "carriageway.npz", t)
            nt = sum(len(v) for v in soup.col.get(t, []))
            tris = {k: v for k, v in soup.triangles(t).items() if k}
            b = out / "bridges" / t
            b.mkdir()
            (b / "edit.json").write_text(json.dumps({"carve": [], "hideRoads": [], "settle": {"minDrop": 1e9, "radius": 0, "keep": [], "drops": []}}, separators=(",", ":")))
            bridges.append({"id": t, "model": bool(tris)})
            dd = data[t]
            entries.append({"id": t, "ix": i, "iz": j, "x0": i * T, "z0": j * T, "minY": round(float(h.min()), 2), "maxY": round(float(h.max()), 2), "buildings": 0, "tris": nt,
                            "files": {f.name: f.stat().st_size for f in sorted(d.iterdir())}, "treeSpecies": [],
                            "counts": {k: len(dd[k]) for k in ("roads", "water", "barriers", "rails", "areas", "points", "pois", "entrances", "names")} | {"trees": len(rows), "shrubs": struct.unpack("<I", self.low[:4])[0], "furniture": 0, "raised": 0}})
            far.append(overview(out / "overview", t, h, small, rows, data[t]["water"]))
            size = sum(f.stat().st_size for f in d.iterdir()) + sum(f.stat().st_size for f in b.iterdir())
            self.log(f"{t}: {sum(tris.values())} triangles, {nt} solid, {len(rows)} trees, {size / 1e3:.0f} kB")
        water = [{"id": w["id"], "tile": t, "kind": "water", "y": round(float(np.median(bil(heights[t], (np.array(w["rings"][0]).reshape(-1, 2) - [int(v) * T for v in t.split("_")]) / 2))) - 0.1, 2), "rings": w["rings"]} for t in self.tiles for w in data[t]["water"]]
        (out / "overview" / "water.json").write_text(json.dumps({"credit": OSM, "water": water}, ensure_ascii=False, separators=(",", ":")))
        (out / "overview" / "manifest.json").write_text(json.dumps({"version": 1, "tileSize": T, "gridSamples": 51, "gridStep": 10, "edgeSamples": 251, "edgeStep": 2, "bytes": sum(sum(f["bytes"].values()) for f in far), "credits": CREDITS, "tiles": far}))
        (out / "bridges" / "crossings.json").write_text(json.dumps({"crossings": [], "tubes": []}))
        m = {k: self.man[k] for k in ("version", "origin", "tileSize", "step", "samples", "surfaceClasses")}
        xs, zs = [e["x0"] for e in entries], [e["z0"] for e in entries]
        size = lambda p: sum(f.stat().st_size for f in p.rglob("*") if f.is_file())
        m |= {"bounds": {"x0": min(xs), "x1": max(xs) + T, "z0": min(zs), "z1": max(zs) + T}, "tiles": entries, "credits": CREDITS, "houses": {"path": "houses", "tiles": [], "bytes": 0}, "roads": {"path": "roads", "tiles": [], "bytes": 0},
              "bridges": {"path": "bridges", "tiles": bridges, "bytes": size(out / "bridges"), "credit": "; ".join(CREDITS)}}
        (out / "manifest.json").write_text(json.dumps(m, ensure_ascii=False))
        merge.merge(out)
        alignment.write(out / "alignment.json", self, a.name or out.name)
        pickle.dump({"chains": [{k: getattr(c, k) for k in ("i", "kind", "cls", "s", "p", "n", "d", "h", "g", "wl", "wr", "la", "lb", "median", "lanes", "lw", "bridge", "tunnel", "layer", "nodes", "raw_s")} | {"ways": [(w[0], w[2], w[3]) for w in c.ways], "ref": c.ways[0][1].get("ref")} for c in self.live],
                     "ties": self.ties, "over": self.over, "tiles": self.tiles, "rails": self.rails}, open(out / "chains.pkl", "wb"))
        self.log(f"done in {time.time() - t0:.0f} s, {(size(out / 'tiles') + size(out / 'bridges') + size(out / 'overview')) / 1e6:.1f} MB")


def overview(folder, t, h, pic, trees, water):
    i, j = map(int, t.split("_"))
    x0, z0 = i * T, j * T
    h = h.astype(float).copy()
    if water:
        gx, gz = np.meshgrid(x0 + np.arange(251) * 2.0, z0 + np.arange(251) * 2.0)
        for w in water:
            p = shapely.Polygon(np.array(w["rings"][0]).reshape(-1, 2)).buffer(-2)
            if not p.is_empty:
                h -= shapely.contains_xy(p, gx, gz)
    cm = lambda v: np.rint(v * 100).astype("<u2").tobytes()
    tr = bytearray(struct.pack("<I", len(trees)))
    for x, z, tall, r, green in trees:
        tr += struct.pack("<HHBBBB", round((x - x0) * 100), round((z - z0) * 100), min(255, round(tall * 4)), round(r * 10), green, int(x * 7 + z * 13) % 256)
    body = [cm(h[::5, ::5]), cm(np.stack([h[0], h[-1], h[:, 0], h[:, -1]])), struct.pack("<IIII", 0, 0, 0, 0), bytes(tr)]
    off, head = 24, []
    for k, s in enumerate(body):
        body[k] = s + b"\0" * (-len(s) % 4)
        head.append(off)
        off += len(body[k])
    b = struct.pack("<4sIIIII", b"OVW1", *head, off) + b"".join(body)
    (folder / f"{t}.bin").write_bytes(b)
    pic.save(folder / f"{t}.webp", quality=60, method=6)
    return {"id": t, "x0": x0, "z0": z0, "minY": round(float(h.min()), 2), "maxY": round(float(h.max()), 2), "blocks": 0, "trees": len(trees), "bytes": {"bin": len(b), "webp": (folder / f"{t}.webp").stat().st_size}, "districts": []}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--strip", type=Path, required=True)
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--dgm", type=Path, action="append", required=True)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--box", type=lambda v: tuple(map(float, v.split(","))), action="append")
    ap.add_argument("--tiles")
    ap.add_argument("--name")
    ap.add_argument("--without", default="", help="layers that others make: roadside (guard rails), structures (all of a bridge but its carriageway)")
    ap.add_argument("--stretches", type=Path)
    ap.add_argument("--stretch")
    ap.add_argument("--net", type=Path)
    ap.add_argument("--align", type=Path)
    ap.add_argument("--solve", action="store_true")
    ap.add_argument("--more", help="squares to add, to close holes")
    a = ap.parse_args()
    if not a.align and not a.solve:
        if a.out is None:
            ap.error("--out is needed to bake")
        a.inputs = [p for p in (a.world, a.strip, *a.dgm, a.stretches, a.net) if p]
        own_folder.check(a.out, a.inputs, "corridor")  # before the long reading
    if a.align:  # only the lines, for the builders of the other layers
        k = Corridor(a)
        for a.stretch in json.loads(a.stretches.read_text()):
            k.load_net()
            (a.align / a.stretch).mkdir(parents=True, exist_ok=True)
            alignment.write(a.align / a.stretch / "alignment.json", k, a.stretch)
    else:
        Corridor(a).save_net() if a.solve else Corridor(a).bake()
