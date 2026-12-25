# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2"]
# ///
"""Motorway weeds: what grows where nobody mows. Under the rails and round their posts, where the paving ends, at the feet of
signs, walls, piers and abutments, in the middle and on the slope behind the rail; the same as a ragged band seen from far away,
and the dirt and moss along the edge of the paving.

    uv run tools/bake/motorway/weeds/weeds.py <stretch folder>

After roadside and structures, before merge.py. Reads alignment.json, the finished terrain, roadside-lines.json, roadside/<square>.json
(posts), structures.json; writes weeds/<square>.bin (format: docs/dev/motorway-weeds.md, src/world/motorway/weeds.ts) and layers/weeds.json.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
import shapely

import common as co
from common import T

#: plants in one square at most
MOST = 12000
KINDS = ["tuft", "rosette", "stalks", "clump", "bramble", "sapling", "leaves"]
TUFT, ROSETTE, STALKS, CLUMP, BRAMBLE, SAPLING, LEAVES = range(7)
#: share of the kinds per place, and how large they grow there
MIX = {
    "edge": ([0.46, 0.30, 0.03, 0.09, 0, 0, 0.12], 0.6, 1.1),
    "rail": ([0.28, 0.06, 0.17, 0.45, 0.02, 0, 0.02], 0.8, 1.3),
    "post": ([0.18, 0.05, 0.24, 0.50, 0.03, 0, 0.0], 0.95, 1.4),
    "middle": ([0.14, 0.05, 0.19, 0.46, 0.12, 0.02, 0.02], 0.8, 1.4),
    "slope": ([0.09, 0.02, 0.26, 0.43, 0.16, 0.03, 0.01], 0.9, 1.6),
    "foot": ([0.24, 0.12, 0.20, 0.38, 0.04, 0, 0.02], 0.8, 1.35),
    "wall": ([0.14, 0.06, 0.24, 0.38, 0.15, 0.02, 0.01], 0.9, 1.6),
}


class Weeds:
    def __init__(self, folder):
        self.folder, self.w = folder, co.Ways(folder)
        self.rows, self.strips, self.bands = [], [], []
        self.lines = co.read_lines(folder)
        # nothing grows in a tunnel: also not at its rails, posts and signs, which know no line
        self.tubes = [(shapely.LineString(np.array(t["points"])[:, [0, 2]]).buffer(max(t["left"], t["right"]) + 1.5, cap_style="flat"), np.array(t["points"])) for t in self.lines.get("tunnels", [])]
        self.profile = self.w.a.get("profile", {"gravelTo": 1.5, "slopeFrom": 3.4})

    def bare(self, q, y):
        """Which points lie in a tunnel and not on the hill over it."""
        m = np.zeros(len(q), bool)
        for area, p in self.tubes:
            i = np.flatnonzero(shapely.contains_xy(area, q[:, 0], q[:, 1]))
            if len(i):
                road = p[np.hypot(q[i, 0, None] - p[:, 0], q[i, 1, None] - p[:, 2]).argmin(1), 1]
                m[i] |= ~(y[i] > road + 4)
        return m

    def sow(self, place, q, y, key, own=None):
        """Plants at points (n, 2); `y` nan = on the terrain. Nothing in anybody's paving, in a tunnel or on a bridge."""
        if not len(q):
            return
        g = self.w.ground(q)
        y = np.where(np.isnan(y), g, y)
        ok = ~np.isnan(g) & ~np.isnan(y) & (np.abs(y - g) < 1.2) & ~self.bare(q, y)
        ok[ok] &= self.w.room(q[ok], y[ok], () if own is None else (own,)) > 0.02
        q, y = q[ok], y[ok]
        r = co.rng("sow", key, place, len(ok))
        share, small, large = MIX[place]
        n = len(q)
        kind = np.searchsorted(np.cumsum(share), r.random(n) * sum(share) * 0.999999)
        size = small + (large - small) * r.random(n) ** 1.4
        # canes and branches do not reach over the road: small ones near it
        wide = np.isin(kind, (BRAMBLE, SAPLING))
        room = self.w.room(q, y)
        kind = np.where(wide & (room < 0.55), CLUMP, kind)
        size = np.where(wide & (room >= 0.55), np.minimum(size, np.where(kind == SAPLING, 0.45 + 0.3 * r.random(n) + room * 0.25, room / 1.5)), size)
        self.rows.append(np.column_stack([q[:, 0], y, q[:, 1], kind, size, r.random(n), self.hue(q, r, place), r.random(n)]))

    @staticmethod
    def hue(q, r=None, place=""):
        """0 grey-green winter grass, 0.5 straw, 1 dead brown stalks: patches of a few metres, a stray here and there."""
        v = 0.6 * co.spots(q, 5.5, "hue") + 0.4 * co.spots(q, 1.9, "hue too")
        v = np.clip((v - 0.5) * 2.1 + 0.5, 0, 1)
        if r is not None:
            v = v + r.normal(0, 0.13, len(q)) - (0.3 if place == "edge" else 0)
        return np.clip(v, 0, 1)

    def band(self, q, y, high, ok):
        """The same growth as a ragged band that is seen from far away: points (n, 2), height."""
        hue = self.hue(q)
        g = self.w.ground(q)
        y = np.where(np.isnan(y), g, y)
        ok = ok & ~np.isnan(g) & ~np.isnan(y) & (np.abs(y - g) < 1.2) & ~self.bare(q, y)
        ok[ok] &= self.w.room(q[ok], y[ok]) > 0.02
        # up a bank a band would show as a ruled line: the plants alone grow there
        step = np.hypot(*np.diff(q, axis=0).T) + 1e-9
        steep = np.abs(np.diff(np.nan_to_num(y))) / step > 0.3
        ok[1:] &= ~steep
        ok[:-1] &= ~steep
        for a, b in runs(ok):
            if b - a > 1:
                self.bands.append(np.column_stack([q[:, 0], y, q[:, 1], high, hue])[a:b])

    def scatter(self, length, per_metre, wild, r):
        """Places along a line: more where `wild(s)` is high, in clumps."""
        s = r.random(r.poisson(length * per_metre)) * length
        return s[r.random(len(s)) < wild(s)]

    def edges(self):
        for l in self.w.paved:
            if not l.fast:
                continue
            for sign, side in ((-1, "left"), (1, "right")):
                key = (co.way_of(l), side)
                r = co.rng("edge", key)
                # where the mower has been lately (long stretches), and clumps
                mown = lambda s: co.noise(s, 90, "mown", key)  # noqa: B023,E731
                wild = lambda s: (0.45 + 0.55 * mown(s)) * co.clumps(s, "edge", key)  # noqa: B023,E731
                s = self.scatter(l.L, 4.5, wild, r)
                s = s[~l.span("tunnel", s, 4) & ~l.span("bridge", s, 1)]
                off = r.normal(0.08, 0.13, len(s)).clip(-0.2, 0.45)
                w = l.v(side, s)
                self.sow("edge", l.at(s, sign * (w + off)), self.verge(l, s, off), ("edge", key), l.id)
                # behind the rail: from the shoulder down the slope
                s = self.scatter(l.L, 5.5, lambda s: (0.35 + 0.65 * mown(s)) * np.maximum(co.clumps(s, "slope", key), 0.06), r)  # noqa: B023
                s = s[~l.span("tunnel", s, 4) & ~l.span("bridge", s, 2)]
                off = 1.1 + 6.5 * r.random(len(s)) ** 1.3
                q = l.at(s, sign * (l.v(side, s) + off))
                y = np.where(off < self.profile["gravelTo"], self.verge(l, s, off), np.nan)
                self.sow("slope", q, y, ("slope", key))
                self.strip(l, sign, side, key)
                self.middle(l, key, r) if side == "left" and "median" in l.d else None
                s = np.linspace(0, l.L, max(3, int(l.L / 4) + 1))
                open_ = ~l.span("tunnel", s, 4) & ~l.span("bridge", s, 2)
                w, long = l.v(side, s), mown(s)
                self.band(l.at(s, sign * (w + 0.06)), self.verge(l, s, 0 * s), (0.08 + 0.16 * long) * co.clumps(s, "edge", key), open_)
                for off, high in ((2.7, 0.75), (4.6, 0.95)) if side == "right" or "median" not in l.d else ():
                    off = off + 0.8 * co.noise(s, 17, "wander", key, off)
                    self.band(l.at(s, sign * (w + off)), np.full(len(s), np.nan), high * (0.35 + 0.65 * long), open_)

    def middle(self, l, key, r):
        """Between the carriageways nobody mows: knee-high all along. Each carriageway fills its half."""
        m = np.array([np.nan if v is None else v for v in l.d["median"]], float)
        wild = lambda s: co.clumps(s, "middle", key, bare=0.33)  # noqa: E731
        s = self.scatter(l.L, 5.5, wild, r)
        gap = np.interp(s, l.s, m)
        ok = ~np.isnan(gap) & ~l.span("tunnel", s, 4) & ~l.span("bridge", s, 1)
        s, gap = s[ok], gap[ok]
        off = 0.05 + r.random(len(s)) * np.minimum(gap / 2, 5)
        self.sow("middle", l.at(s, -(l.v("left", s) + off)), self.verge(l, s, np.minimum(off, 1.5)), ("middle", key))
        s = np.linspace(0, l.L, max(3, int(l.L / 4) + 1))
        gap = np.interp(s, l.s, m)
        off = np.minimum(gap / 2 - 0.03, 1.3)
        self.band(l.at(s, -(l.v("left", s) + np.nan_to_num(off))), self.verge(l, s, np.nan_to_num(off)), 0.4 + 0.35 * co.noise(s, 19, "middle high", key), ~np.isnan(gap) & (gap > 0.25) & ~l.span("tunnel", s, 4) & ~l.span("bridge", s, 1))

    def verge(self, l, s, off):
        """Height beside the paving, on the gravel strip."""
        return l.v("y", s) - 0.055 * np.maximum(off, 0)

    def strip(self, l, sign, side, key):
        """Dirt and grit where the paving ends: stations [x, y, z, across x, across z, metres in, metres out, strength]."""
        s = np.linspace(0, l.L, max(3, int(l.L / 4) + 1))
        w = l.v(side, s)
        q = l.at(s, sign * w)
        y = self.w.surface(l, q, l.v("y", s))
        ok = (self.w.room(l.at(s, sign * (w + 0.1)), y, (l.id,)) > 0.05) & ~np.isnan(self.w.ground(q))
        d = l.dir(s)
        n = np.stack([-d[:, 1], d[:, 0]], 1) * sign
        inn = 0.45 + 0.5 * co.noise(s, 14, "in", key)
        out = 0.9 + 0.35 * co.noise(s, 11, "out", key)
        if side == "left" and "median" in l.d:
            m = np.interp(s, l.s, np.array([np.nan if v is None else v for v in l.d["median"]], float))
            out = np.fmin(out, m / 2)
        hard = 0.35 + 0.65 * co.noise(s, 23, "hard", key)
        ok = ok & ~self.bare(q, y)
        for a, b in runs(ok):
            if b - a > 1:
                self.strips.append(np.column_stack([q[:, 0], y, q[:, 1], n, inn, np.maximum(out, 0.02), hard])[a:b])

    def rails(self):
        for e in self.lines["rails"]:
            p = np.array(e["points"])
            s_ = co.along(p)
            key = tuple(np.round(p[0]))
            r = co.rng("rail", key)
            steel = e["kind"] == "steel"
            wild = lambda s: (0.55 + 0.45 * co.noise(s, 90, "mown", key)) * np.maximum(co.clumps(s, "rail", key), 0.04)  # noqa: B023,E731
            t = np.linspace(0, s_[-1], max(2, int(s_[-1] / 4) + 1))
            foot = np.stack([np.interp(t, s_, p[:, k]) for k in range(3)], 1)
            if steel:
                self.band(foot[:, [0, 2]], foot[:, 1] - 0.03, (0.36 + 0.3 * co.noise(t, 90, "mown", key)) * (0.3 + 0.7 * co.clumps(t, "rail", key)), np.ones(len(t), bool))
            s = self.scatter(s_[-1], 9.0 if steel else 1.6, wild, r)
            at = np.stack([np.interp(s, s_, p[:, k]) for k in range(3)], 1)
            d = np.stack([np.interp(s + 0.5, s_, p[:, k]) - np.interp(s - 0.5, s_, p[:, k]) for k in (0, 2)], 1)
            d /= np.hypot(*d.T)[:, None] + 1e-9
            off = r.normal(0, 0.14, len(s)) if steel else np.where(r.random(len(s)) < 0.5, -1, 1) * (0.3 + 0.08 * r.random(len(s)))
            q = at[:, [0, 2]] + np.stack([-d[:, 1], d[:, 0]], 1) * off[:, None]
            self.sow("rail", q, at[:, 1] - 0.03, ("rail", key))
        if not self.lines["rails"]:  # no rails yet: where they will stand
            for l in self.w.paved:
                for side, sign in (("railLeft", -1), ("railRight", 1)) if l.fast and "railLeft" in l.d else ():
                    key = (co.way_of(l), side)
                    r = co.rng("rail", key)
                    s = self.scatter(l.L, 2.4, lambda s: np.clip(co.noise(s, 2.6, "clump", key) * 1.9 - 0.4, 0.05, 1), r)  # noqa: B023
                    s = s[~l.span("tunnel", s, 4) & ~l.span("bridge", s, 1)]
                    off = np.interp(s, l.s, np.array(l.d[side], float))
                    self.sow("rail", l.at(s, sign * (off + r.normal(0, 0.14, len(s)))), self.verge(l, s, off - l.v(side[4:].lower(), s)), ("rail", key))
        for t in self.w.squares:  # every post of a rail has its own small jungle
            f = self.folder / "roadside" / f"{t}.json"
            if f.exists():
                d = json.loads(f.read_text())
                p = np.array(d["rail"], float).reshape(-1, 4)
                m = np.array(d["delin"], float).reshape(-1, 6)
                self.round("post", m[:, :3], np.full(len(m), 0.08), 6, ("delineator", t), near=0.35)
                self.round("post", p[:, :3], np.full(len(p), 0.07), 3.0, ("post", t), near=0.24)

    def round(self, place, p, radius, each, key, near=0.3):
        """About `each` plants round the foot of every point (n, 3)."""
        if not len(p):
            return
        r = co.rng("round", key)
        k = np.repeat(np.arange(len(p)), np.where(r.random(len(p)) < 0.8, r.poisson(each, len(p)), 0))
        a, d = r.random(len(k)) * 2 * np.pi, radius[k] + 0.03 + near * r.random(len(k)) ** 1.5
        self.sow(place, p[k][:, [0, 2]] + np.stack([np.cos(a), np.sin(a)], 1) * d[:, None], p[k, 1] - 0.03, key)

    def feet(self):
        f = np.array([v[:5] for v in self.lines["feet"]], float).reshape(-1, 5)
        self.round("foot", f[:, :3], f[:, 3], 11, "feet", 0.5)
        for e in self.lines["walls"]:
            p = np.array(e["points"])
            s_, key = co.along(p), tuple(np.round(p[0]))
            r = co.rng("wall", key)
            t = np.linspace(0, s_[-1], max(2, int(s_[-1] / 4) + 1))
            at0 = np.stack([np.interp(t, s_, p[:, k]) for k in (0, 2)], 1)
            d0 = np.gradient(at0, axis=0)
            n0 = np.stack([-d0[:, 1], d0[:, 0]], 1) / (np.hypot(*d0.T)[:, None] + 1e-9)
            for sg in (-1, 1):
                s = self.scatter(s_[-1], 9.0, lambda s: np.maximum(co.clumps(s, "wall", key, sg, bare=0.3), 0.08), r)  # noqa: B023
                at = np.stack([np.interp(s, s_, p[:, k]) for k in (0, 2)], 1)
                d = np.stack([np.interp(s + 0.5, s_, p[:, k]) - np.interp(s - 0.5, s_, p[:, k]) for k in (0, 2)], 1)
                d /= np.hypot(*d.T)[:, None] + 1e-9
                self.band(at0 + n0 * (sg * 0.22), np.full(len(t), np.nan), (0.6 + 0.5 * co.noise(t, 13, "wall high", key, sg)) * (0.35 + 0.65 * co.clumps(t, "wall", key, sg)), np.ones(len(t), bool))
                self.sow("wall", at + np.stack([-d[:, 1], d[:, 0]], 1) * (sg * (0.14 + 0.75 * r.random(len(s)) ** 2))[:, None], np.full(len(s), np.nan), ("wall", key, sg))
        faces, piers = co.faces(self.folder, self.w)
        for c, u, v, n in faces:
            L, key = float(np.linalg.norm(u)), tuple(np.round(c))
            r = co.rng("face", key)
            s = self.scatter(L, 11, lambda s: np.maximum(co.clumps(s, "face", key, bare=0.28), 0.12), r)  # noqa: B023
            q = c + u * (s / L)[:, None] + n * (0.06 + 0.9 * r.random(len(s)) ** 2)[:, None]
            t = np.linspace(0, 1, max(2, int(L / 2)))[:, None]
            b = (c + u * t + n * 0.3)[:, [0, 2]]
            top = self.w.ground(b)
            self.band(b, np.full(len(t), np.nan), 0.4 + 0.4 * co.noise(t[:, 0] * L, 5, "face high", key), (top > c[1] - 0.5) & (top < c[1] + v[1] - 0.3))
            g = self.w.ground(q[:, [0, 2]])
            on = (g > c[1] - 0.5) & (g < c[1] + v[1] - 0.3)
            self.sow("wall", q[on][:, [0, 2]], g[on], ("face", key))
        p = np.array([[x, 0, z] for x, z, r, top in piers], float).reshape(-1, 3)
        p[:, 1] = self.w.ground(p[:, [0, 2]]) if len(p) else 0
        self.round("foot", p[~np.isnan(p[:, 1])], np.array([v[2] for v in piers])[~np.isnan(p[:, 1])] if len(p) else p, 16, "piers", 0.5)
        self.counts = {"faces": len(faces), "piers": len(piers)}

    # ------------------------------------------------------------------
    def run(self):
        self.edges()
        self.rails()
        self.feet()
        a = np.concatenate(self.rows) if self.rows else np.zeros((0, 8))
        cell = np.floor(a[:, [0, 2]] / T).astype(int)
        out = self.folder / "weeds"
        out.mkdir(exist_ok=True)
        for f in out.glob("*"):
            f.unlink()
        tiles, size = [], 0
        for t in self.w.squares:
            i, j = map(int, t.split("_"))
            b = a[(cell == [i, j]).all(1)]
            b = b[np.argsort(b[:, 7])]
            dropped = max(0, len(b) - MOST)
            b = b[:MOST]
            st, bd = cut(self.strips, i, j), cut(self.bands, i, j)
            if not len(b) and not st and not bd:
                continue
            data = pack(i, j, b, st, bd)
            (out / f"{t}.bin").write_bytes(data)
            tiles.append(t)
            size += len(data)
            print(f"  {t}: {len(b)} plants ({', '.join(f'{n} {k}' for k, n in zip(KINDS, np.bincount(b[:, 3].astype(int), minlength=7)))}), {dropped} over the budget, {sum(map(len, st))} + {sum(map(len, bd))} stations of dirt and bands, {len(data)} bytes")
        (self.folder / "layers").mkdir(exist_ok=True)
        (self.folder / "layers" / "weeds.json").write_text(json.dumps({"weeds": {"path": "weeds", "tiles": tiles, "bytes": size}}))
        main = sum(l.L for l in self.w.paved if l.fast) / 1000
        print(f"{self.w.stretch}: {len(tiles)} squares, {size / 1e3:.0f} kB, {main:.1f} km of carriageway and slip road, {self.counts}")


def runs(m):
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(m).astype(int), [0]])))
    return list(zip(e[::2], e[1::2]))


def cut(lines, i, j):
    out = []
    for s in lines:
        m = (np.floor(s[:, [0, 2]] / T).astype(int) == [i, j]).all(1)
        m[1:] |= m[:-1].copy()  # one station over the border, so nothing gapes there
        out += [s[u:v] for u, v in runs(m) if v - u > 1]
    return out


def pack(i, j, b, strips, bands):
    """Head: "WEED", version, plants, stations of dirt, stations of bands (u32 each), lowest height (f32). A plant: x, z (500 m / 65535), y (mm over the lowest) u16;
    kind, size (/ 100), turn, colour u8. A station: x + 5 m, z + 5 m (510 m / 65535), y u16; across x, z (/ 127) i8; metres in (/ 200), out (/ 200), strength, 1 = last of its strip u8.
    A station of a band: x + 5 m, z + 5 m, y u16; height (/ 200), hue, 1 = last, 0 u8."""
    s = np.concatenate(strips) if strips else np.zeros((0, 8))
    d = np.concatenate(bands) if bands else np.zeros((0, 5))
    last, end = ends(strips), ends(bands)
    y0 = float(min([v[:, 1].min() for v in (b, s, d) if len(v)])) - 0.05
    q = lambda v, o, f: np.clip(np.round((v - o) * f), 0, 65535)  # noqa: E731
    P = np.zeros(len(b), [("p", "<u2", 3), ("k", "u1", 4)])
    P["p"] = np.stack([q(b[:, 0], i * T, 65535 / T), q(b[:, 2], j * T, 65535 / T), q(b[:, 1], y0, 1000)], 1)
    P["k"] = np.stack([b[:, 3], np.clip(b[:, 4] * 100, 1, 255), b[:, 5] * 255, b[:, 6] * 255], 1)
    S = np.zeros(len(s), [("p", "<u2", 3), ("n", "i1", 2), ("k", "u1", 4)])
    S["p"] = np.stack([q(s[:, 0], i * T - 5, 65535 / (T + 10)), q(s[:, 2], j * T - 5, 65535 / (T + 10)), q(s[:, 1], y0, 1000)], 1)
    S["n"] = np.round(s[:, 3:5] * 127)
    S["k"] = np.stack([np.clip(s[:, 5] * 200, 0, 255), np.clip(s[:, 6] * 200, 0, 255), s[:, 7] * 255, last], 1)
    D = np.zeros(len(d), [("p", "<u2", 3), ("k", "u1", 4)])
    D["p"] = np.stack([q(d[:, 0], i * T - 5, 65535 / (T + 10)), q(d[:, 2], j * T - 5, 65535 / (T + 10)), q(d[:, 1], y0, 1000)], 1)
    D["k"] = np.stack([np.clip(d[:, 3] * 200, 0, 255), np.clip(d[:, 4], 0, 1) * 255, end, end * 0], 1)
    return b"WEED" + struct.pack("<IIIIf", 2, len(b), len(s), len(d), y0) + P.tobytes() + S.tobytes() + D.tobytes()


def ends(lines):
    out = np.zeros(sum(map(len, lines)), int)
    if lines:
        out[np.cumsum([len(v) for v in lines]) - 1] = 1
    return out


if __name__ == "__main__":
    Weeds(Path(sys.argv[1])).run()
