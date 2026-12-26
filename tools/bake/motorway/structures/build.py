# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "mapbox-earcut"]
# ///
"""Motorway corridors, structures: everything of a bridge but its driving surface (docs/dev/motorway.md).

    uv run tools/bake/motorway/structures/build.py <stretch folder> <strip.pkl> [<out folder>]

Reads alignment.json and the finished terrain, writes parts/<square>/structures.npz (then run merge.py) and
structures.json: the bridges made, their headroom, where parapets stand, and what is left open.
"""
import json
import pickle
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import shapely

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
import check  # noqa: E402
import chains as ch  # noqa: E402
import mesh as me  # noqa: E402
import long  # noqa: E402
import tunnels  # noqa: E402
from lines import Stretch, paving  # noqa: E402

ROOM, TIGHT, THIN = 4.72, 4.55, 0.5  # wanted under every deck; where that fails the deck gets thinner, down to THIN, to leave TIGHT
UP = np.array([0, 1.0, 0])
#: metres from the paving to the parapet and to the edge of the deck
RAIL = {"main": 0.9, "link": 0.8, "road": 1.2, "path": 0.25, "rail": 0.8}
EDGE = {k: v + 0.15 for k, v in RAIL.items()}
WANT = {"main": 30, "link": 27, "road": 25, "path": 22, "rail": 24}
SIDES = slice(2, 4)  # of chains.section: paved metres left and right
LEAST = {"main": 0.75, "link": 0.7, "road": 0.65, "path": 0.3, "rail": 0.8}


def runs(flag):
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(flag).astype(int), [0]])))
    return list(zip(e[::2].tolist(), (e[1::2] - 1).tolist()))


class Below:
    """What a pier must keep clear of under one bridge."""

    def __init__(self, st, small, c, s0, s1):
        foot = paving(c, s0, s1, 2, 2)
        self.hard, self.soft, self.lines, self.dirs = [], [], [], []
        ids = set()
        for o in st.near(foot, c):
            g = o.line().intersection(foot.buffer(12))
            if g.is_empty:
                continue
            q = np.asarray(shapely.get_coordinates(g))
            s = o.local(q)[0]
            if not (o.val("h", s) < c.val("h", c.local(q)[0]) - 1.5).any():
                continue
            self.lines.append(o)
            ids |= {int(w["id"][1:]) for w in o.ways}
            a, b = s.min() - 3, s.max() + 3
            left, right = {"main": (0.35, 1.0), "link": (0.8, 0.8), "road": (0.6, 0.6), "path": (0.4, 0.4), "rail": (0.9, 0.9)}[o.kind]
            self.hard.append(paving(o, a, b, left, right))
            self.dirs.append(o.d[np.clip(int((a + b) / 2 / o.ds), 0, len(o.s) - 1)])
        for k in small[1].query(foot, "intersects"):
            w, g = small[0][k]
            t = w[1]
            if w[0] in ids or w[0] in {int(x["id"][1:]) for x in c.ways}:
                continue
            if "waterway" in t:
                self.soft.append(g.buffer(ch.num(t.get("width"), {"river": 14, "canal": 12, "stream": 3}.get(t["waterway"], 1.6)) / 2))
                continue
            kind = ch.kind_of(t)
            if kind is None or t.get("bridge") not in (None, "no") or t.get("tunnel") not in (None, "no"):
                continue
            l, r = ch.section(t)[SIDES]
            (self.soft if t.get("highway") in ("footway", "path", "steps", "bridleway", "pedestrian") else self.hard).append(g.buffer((l + r) / 2 + 0.6))
            e = shapely.get_coordinates(g.intersection(foot))
            if len(e) > 1 and kind in ("road", "rail") and np.hypot(*(e[-1] - e[0])) > 1:
                self.dirs.append((e[-1] - e[0]) / np.hypot(*(e[-1] - e[0])))
        self.hard, self.soft = shapely.union_all(self.hard), shapely.union_all(self.soft)


class Builder:
    def __init__(self, folder, strip, out=None):
        self.st, self.out = Stretch(folder), out or folder
        data = pickle.load(open(strip, "rb"))
        ways = [(w, shapely.LineString(w[2])) for w in data["ways"] if len(w[2]) > 1 and ("highway" in w[1] or "railway" in w[1] or "waterway" in w[1])]
        ways = [w for w, k in zip(ways, shapely.intersects(self.st.region, [g for _, g in ways])) if k]
        self.small = (ways, shapely.STRtree([g for _, g in ways]))
        self.soup = me.Soup(self.st.tiles)
        self.made, self.open, self.faces, self.tunnels, self.long = [], [], [], [], []
        self.slide = {t: [] for t in self.st.tiles}

    # ------------------------------------------------------------------ one bridge
    def ends(self, c, a, b, below):
        """The bridge's two ends, moved out until ground carries the road and no lower road runs through the abutment."""
        out = []
        for s, step in ((a, -1.0), (b, 1.0)):
            for k in range(26):
                v = s + step * k
                if not 0 <= v <= c.L:
                    break
                p, n, d = self.at(c, v)
                wall = shapely.LineString([p - n * (c.val("wl", v) + 1), p + n * (c.val("wr", v) + 1)])
                back = np.array([p + d * step * 4 + n * o for o in (-c.val("wl", v) * 0.8, 0, c.val("wr", v) * 0.8)])
                g = self.st.ground(back)
                y = c.val("h", np.clip(v + step * 4, 0, c.L))
                if wall.distance(below.hard) > 0.05 and not (g < y - 0.9).any():
                    break
            else:
                v = s
                self.open.append({"line": c.i, "at": round(float(s), 1), "x": round(float(p[0])), "z": round(float(p[1])), "what": "no ground or no room for the abutment within 25 m"})
            out.append(float(np.clip(v, 0, c.L)))
        return out

    @staticmethod
    def at(c, s):
        f = lambda v: np.array([np.interp(s, c.s, v[:, k]) for k in (0, 1)])  # noqa: E731
        d = f(c.d)
        d = d / np.hypot(*d)
        return f(c.p), np.array([-d[1], d[0]]), d

    def room(self, c, s0, s1, below):
        """Least height difference to every lower paving under the deck, and which line it is."""
        best = (99.0, None)
        for o in below.lines:
            m = np.arange(0, o.L, 1.0)
            p = np.stack([np.interp(m, o.s, o.p[:, k]) for k in (0, 1)], 1)
            near = np.abs(c.local(p)[1]) < 40
            m, p = m[near], p[near]
            if not len(m):
                continue
            n = np.stack([np.interp(m, o.s, o.n[:, k]) for k in (0, 1)], 1)
            for f in np.linspace(-1, 1, 7):
                w = np.where(f < 0, o.val("wl", m), o.val("wr", m)) * f
                q = p + n * w[:, None]
                s, lat, off = c.local(q)  # not `inside`: past the end of a line it says nothing about how far to the side a point is
                on = (off < 0.5) & (lat > -c.val("wl", s) - 0.5) & (lat < c.val("wr", s) + 0.5) & (s >= s0 - 1) & (s <= s1 + 1)
                if on.any():
                    dy = (self.st.y(c, q[on]) - self.st.y(o, q[on]))
                    if dy.min() < best[0]:
                        best = (float(dy.min()), o)
        return best

    def bridge(self, c, a, b):
        st = self.st
        if not st.region.intersects(paving(c, a, b, 1, 1)):
            return
        below = Below(st, self.small, c, max(0, a - 25), min(c.L, b + 25))
        s0, s1 = self.ends(c, a, b, below)
        L = s1 - s0
        if L < 2:
            return
        room, low = self.room(c, s0, s1, below)
        mid = (s0 + s1) / 2
        wid = int(next((w for w in c.ways if w["from"] <= (a + b) / 2 <= w["to"]), c.ways[0])["id"][1:])
        pick = wid % 97
        thick = ch.THICK[c.kind]
        g = st.ground(np.array([self.at(c, v)[0] for v in np.linspace(s0, s1, max(3, int(L / 8)))]))
        if not np.isfinite(g).any():
            g = c.val("g", np.linspace(s0, s1, len(g)))
        tall = float(np.nanmax(c.val("h", np.linspace(s0, s1, len(g))) - g))
        want = WANT[c.kind] if tall < 13 else np.clip(tall * 1.6, 34, 58)
        if tall >= 13:
            thick = want / 20
        great = long.known(c, s0, s1)
        if great:
            thick = great["thick"]
        least = min(LEAST[c.kind], max(THIN, room - TIGHT))
        t = float(np.clip(room - ROOM, least, max(thick, ch.THICK[c.kind])))
        # stations
        k = c.s[(c.s > s0 + 0.5) & (c.s < s1 - 0.5)]
        k = np.concatenate([[s0], k[self.keep(c, k)], [s1]])
        style = "box" if tall >= 13 else "steel" if c.kind in ("road", "link", "path") and pick % 5 == 0 and t > 0.55 else "beam" if t > 0.62 else "slab"
        wall = c.kind == "road" and pick % 3 == 0
        rails = self.deck(c, k, t, style, wall)
        for s, turn in ((s0, 1), (s1, -1)):
            self.abutment(c, s, turn, t)
        if great:
            at, main = long.places(self, c, s0, s1, great)
            n, longest = self.great_piers(c, s0, s1, t, at, main)
            long.pylons(self, c, main, great)
        else:
            n, longest = self.piers(c, s0, s1, t, tall, want, below, pick)
        p = self.at(c, mid)[0]
        self.made.append({"line": c.i, "kind": c.kind, "way": wid, "from": round(s0, 1), "to": round(s1, 1), "x": round(float(p[0]), 1), "z": round(float(p[1]), 1), "thick": round(t, 2), "style": style, "tall": round(tall, 1),
                          "piers": n, "longest": round(longest, 1), "headroom": None if low is None else round(room - t, 2), "under": None if low is None else low.i, "parapets": rails})
        ends = c.val("h", np.array([s0, s1]))
        way = np.linspace(s0, s1, max(3, int(L / 5)))
        bow = c.val("h", way) - np.interp(way, [s0, s1], ends)
        self.made[-1] |= {"length": round(L, 1), "ends": [round(float(v), 2) for v in ends], "bow": round(float(bow[np.argmax(np.abs(bow))]), 2)}
        if low is not None and room - t < 4.7:
            self.open.append({"line": c.i, "at": round(mid, 1), "x": round(float(p[0])), "z": round(float(p[1])), "what": f"headroom {room - t:.2f} m over line {low.i}"})
        if longest > 52:
            self.open.append({"line": c.i, "at": round(mid, 1), "x": round(float(p[0])), "z": round(float(p[1])), "what": f"{longest:.0f} m without a place for a pier"})

    @staticmethod
    def keep(c, k, plan=0.03, high=0.006):
        """Which of some stations the deck needs."""
        if len(k) < 3:
            return np.ones(len(k), bool)
        X = np.column_stack([np.interp(k, c.s, v) / e for v, e in ((c.p[:, 0], plan), (c.p[:, 1], plan), (c.h, high), (c.wl, 0.05), (c.wr, 0.05))])
        on = np.zeros(len(k), bool)
        on[[0, -1]] = True
        stack = [(0, len(k) - 1)]
        while stack:
            a, b = stack.pop()
            if b - a < 2:
                continue
            f = (np.arange(a + 1, b) - a)[:, None] / (b - a)
            e = np.abs(X[a + 1:b] - X[a] * (1 - f) - X[b] * f).max(1)
            if e.max() > 1 or b - a > 5:
                m = a + 1 + int(np.argmax(e)) if e.max() > 1 else (a + b) // 2
                on[m] = True
                stack += [(a, m), (m, b)]
        return on

    def deck(self, c, k, t, style, wall):
        """Edge caps, webs, soffit, parapets. Returns where parapets stand."""
        st, soup = self.st, self.soup
        P = np.stack([np.interp(k, c.s, c.p[:, a]) for a in (0, 1)], 1)
        D = np.stack([np.interp(k, c.s, c.d[:, a]) for a in (0, 1)], 1)
        N = np.stack([-D[:, 1], D[:, 0]], 1)
        E, out = EDGE[c.kind], []
        full = float((c.val("wl", k) + c.val("wr", k)).mean()) + 2 * E
        cant = np.clip(full * (0.24 if style == "box" else 0.13), 0.3, 3.2)
        h = 0.12 if c.kind != "path" else 0.06
        fd = min(0.5 if c.kind != "path" else 0.3, t)
        body = []
        web = {"steel": ("fascia_blue", "steel_red", "galvanised")[int(c.ways[0]["id"][1:]) % 3]}.get(style, "concrete")
        for sign, w in ((-1, c.val("wl", k)), (1, c.val("wr", k))):
            edge = P + N * (sign * w)[:, None]
            ye = st.y(c, edge)
            gap, other = st.gap(c, edge, ye)
            shared = gap < 2 * E + 0.3
            shared[1:-1] |= shared[:-2] | shared[2:]
            none = gap < 0.06
            e = np.where(gap < 2 * E + 0.3, np.clip(gap / 2, 0, E), E)
            lr = (lambda x, y: (x, y)) if sign > 0 else (lambda x, y: (y, x))
            pt = lambda o, dy, y=ye, w=w, sign=sign: np.concatenate([P + N * (sign * (w + o))[:, None], (y + dy)[:, None]], 1)[:, [0, 2, 1]]  # noqa: E731,B023
            hh = np.where(gap < 0.9, 0.02, h)
            own = ~shared
            some = ~none
            kerb, top = pt(np.minimum(0.12, e), hh), pt(e, hh)
            soup.quads("concrete_light", *lr(pt(0 * e, -0.02), kerb), some, s=k, solid=c.kind == "path")
            soup.quads("concrete_light", *lr(kerb, top), some, s=k, solid=c.kind == "path")
            if c.kind != "path":  # solid as a level strip: at 200 km/h a wheel that gets under the rail must not meet a kerb's end
                soup.quads("concrete_light", *lr(pt(0 * e, 0), pt(e, 0)), some, s=k, draw=False)
            soup.quads("concrete_light", *lr(top, pt(e, -fd)), own | ~other & some, s=k, solid=True)
            root = np.where(own, np.maximum(e - cant, -w + 0.4), e)
            deep = -t * 0.62 if t > 0.62 else -t
            soup.quads("concrete", *lr(pt(e, -fd), pt(root, min(deep, -fd))), own, s=k)
            if deep > -t + 0.01:
                soup.quads(web, *lr(pt(root, min(deep, -fd)), pt(root, -t)), own, s=k)
            # where the edge is not its own the soffit simply runs on
            body.append(pt(root, -t))
            self.parapet(pt(np.full(len(k), RAIL[c.kind]), hh), D, k, own, sign, "wall" if wall else "bars", 1.3 if c.kind == "path" else 2.5)
            out += [[int(sign), round(float(k[i]), 1), round(float(k[j]), 1)] for i, j in runs(own) if j > i]
        soup.quads("soffit" if style != "steel" else "concrete", body[1], body[0], s=k)
        return out

    def parapet(self, foot, D, k, ok, sign, form, every):
        """On the edge cap: a steel railing or a concrete wall with a rail on it; solid: one smooth body 1.15 m high."""
        soup = self.soup
        n = np.stack([-D[:, 1], 0 * k, D[:, 0]], 1) * sign
        lr = (lambda x, y: (x, y)) if sign > 0 else (lambda x, y: (y, x))
        for i, j in runs(ok):
            if j > i:
                self.slider(foot[i:j + 1], -n[i:j + 1], -0.3, 1.15)
        if form == "wall":
            i, o = foot - n * 0.12, foot + n * 0.12
            soup.quads("concrete_light", *lr(i, i + UP * 0.8), ok, s=k, solid=False)
            soup.quads("concrete_light", *lr(i + UP * 0.8, o + UP * 0.8), ok, s=k, solid=False)
            soup.quads("concrete_light", *lr(o + UP * 0.8, o), ok, s=k, solid=False)
            bars, foot, tall = (0.2,), foot + UP * 0.8, 0.25
        else:
            bars, tall = (0.3, 0.66, 1.02), 1.05
        for h in bars:
            soup.quads("steel_rail", *lr(foot + UP * (h + 0.06), foot + UP * h), ok, s=k, both=True, solid=False)
        f = []
        for i, j in runs(ok):
            if j == i:
                continue
            m = np.linspace(k[i], k[j], max(2, int(round((k[j] - k[i]) / every)) + 1))
            q = np.stack([np.interp(m, k, foot[:, a]) for a in range(3)], 1)
            d = np.stack([np.interp(m, k, D[:, 0]), 0 * m, np.interp(m, k, D[:, 1])], 1) * 0.04
            f.append(np.concatenate([np.stack([q - d, q + d, q - d + UP * tall], 1), np.stack([q - d + UP * tall, q + d, q + d + UP * tall], 1)]))
        if f:
            f = np.concatenate(f)
            soup.add("steel_rail", f, solid=False)
            soup.add("steel_rail", f[:, ::-1], solid=False)

    def slider(self, foot, to, low, high):
        """The solid of a parapet or a tunnel wall: one smooth body per run and square, made by src/world/motorway/guard.ts. `to`: towards the road."""
        mid = (foot[1:] + foot[:-1]) / 2
        own = ["%d_%d" % (x // 500, z // 500) for x, _, z in mid]
        i = 0
        for j in range(1, len(own) + 1):
            if j == len(own) or own[j] != own[i]:
                if own[i] in self.slide:
                    self.slide[own[i]].append({"low": low, "high": high, "line": [int(i == 0), int(j == len(own))] + [v for p, m in zip(foot[i:j + 1], to[i:j + 1]) for v in (*(round(float(x), 2) for x in p), round(float(m[0]), 3), round(float(m[2]), 3))]})
                i = j

    def abutment(self, c, s, turn, t):
        """Wall across the end down into the ground, wings back along the approach."""
        st, soup = self.st, self.soup
        p, n, d = self.at(c, s)
        E = EDGE[c.kind]
        sides = []
        for sign, w in ((-1, float(c.val("wl", s))), (1, float(c.val("wr", s)))):
            q = p + n * sign * w
            y = st.y(c, q[None])
            g, _ = st.gap(c, q[None], y)
            own = g[0] > 2 * E + 0.3
            sides.append((q + n * sign * (E if own else max(0, g[0] / 2)), float(y[0]), own, sign))
        (l, yl, _, _), (r, yr, _, _) = sides
        across = np.linspace(0, 1, 5)[:, None]
        g = st.ground(np.concatenate([l + (r - l) * across + d * turn * o for o in (1.0, 4.0)]))
        bot = (np.nanmin(g) if np.isfinite(g).any() else min(yl, yr) - 7) - 1
        bot = min(bot, min(yl, yr) - t - 0.5)
        v3 = lambda q, y: np.array([q[0], y, q[1]])  # noqa: E731
        f = np.array([(v3(l, bot), v3(r, bot), v3(l, yl - 0.06)), (v3(l, yl - 0.06), v3(r, bot), v3(r, yr - 0.06))])
        u = np.hypot(*(r - l))
        uv = np.array([[(bot, 0), (bot, u), (yl, 0)], [(yl, 0), (bot, u), (yr, u)]])
        soup.add("concrete", f, uv)
        soup.add("concrete", f[:, ::-1], uv[:, ::-1], solid=False)
        low = max(np.nanmin(g) if np.isfinite(g).any() else min(yl, yr) - 5, bot)
        self.face("abutment", c, v3(l, low), v3(r, low), min(yl, yr) - t - 0.05, np.array([d[0], 0, d[1]]) * turn)
        for q, y, own, sign in sides:
            tall = y - bot - 1
            back = min(3 + tall * 0.7, 9.0, s if turn > 0 else c.L - s)
            if not own or back < 1:
                continue
            pb, nb, _ = self.at(c, s - turn * back)
            b = pb + nb * sign * (c.val("wl" if sign < 0 else "wr", s - turn * back) + E)
            yb = float(st.y(c, b[None])[0])
            low = yb - 1.0  # the wing ends in the bank
            A = np.array([v3(q, bot), v3(b, low), v3(q, y + 0.1), v3(b, yb + 0.1)])
            i = q - n * sign * 0.4, b - nb * sign * 0.4
            B = np.array([v3(i[0], y + 0.1), v3(i[1], yb + 0.1)])
            f = np.array([(A[0], A[1], A[2]), (A[2], A[1], A[3])])
            uv = np.stack([f[:, :, 1], np.abs((f[:, :, [0, 2]] - q) @ d)], 2)
            soup.add("concrete", f, uv)
            soup.add("concrete", f[:, ::-1], uv[:, ::-1], solid=False)
            soup.add("concrete_light", np.array([(A[2], A[3], B[0]), (B[0], A[3], B[1])]), up=True)

    def face(self, kind, c, a, b, top, out):
        """An upright rectangle others may paint on: from a to b at the foot, up to `top`, looking towards `out`."""
        t = "%d_%d" % (a[0] // 500, a[2] // 500)
        if top - a[1] > 0.8 and t in self.soup.tiles:
            r = lambda v: [round(float(x), 2) for x in v]  # noqa: E731
            self.faces.append({"bridge": f"{c.i}@{len(self.made)}", "kind": kind, "at": r(a), "along": r(b - a), "up": [0, round(float(top - a[1]), 2), 0], "out": r(out)})

    # ------------------------------------------------------------------ piers
    def piers(self, c, s0, s1, t, tall, want, below, pick):
        """The best set of places by dynamic programming over every metre; rows run across the deck or along the road below."""
        st, L = self.st, s1 - s0
        S = np.arange(s0, s1 + 0.5, 1.0)
        S[-1] = s1
        E, best = EDGE[c.kind], None
        if L < 9:
            return 0, L
        frames = [self.at(c, v) for v in S]
        P, N, D = (np.array([f[k] for f in frames]) for k in range(3))
        wl, wr = c.val("wl", S), c.val("wr", S)
        width = float((wl + wr).mean()) + 2 * E
        body = width - 2 * np.clip(width * (0.24 if tall >= 13 else 0.13), 0.3, 3.2)
        r = 0.4 if width < 5 else 0.5
        if width < 5:
            form, off = "drum", [0.0]
        elif tall >= 13:
            form, off = "slim", [-body / 2 + 1.4, body / 2 - 1.4] if body > 7 else [0.0]
        elif pick % 4 == 1 or body < 5.5:
            form, off = "disc", np.linspace(-1, 1, max(2, int(body / 1.5))) * (body / 2 - 0.9)
        else:
            m = 2 if body < 10 else 3 if body < 17 else 4
            form, off = "drum", np.linspace(-1, 1, m) * (body / 2 - 0.9)
        rad = {"drum": r, "disc": 0.42, "slim": 1.3}[form]
        hard, soft = below.hard.buffer(rad), below.soft.buffer(rad)
        shapely.prepare(hard)
        shapely.prepare(soft)
        rows = [None] + below.dirs
        centre = (wr - wl) / 2
        for row in rows:
            if row is None:
                u = N
            else:
                u = np.where((N @ row)[:, None] < 0, -row, row)
                if np.abs((u * N).sum(1)).min() < 0.42:
                    continue
            sc = 1 / (u * N).sum(1)
            Q = P[:, None] + N[:, None] * centre[:, None, None] + u[:, None] * (np.asarray(off)[None] * sc[:, None])[..., None]
            q = shapely.points(Q.reshape(-1, 2))
            bad = shapely.intersects(hard, q).reshape(len(S), -1).any(1)
            wet = shapely.intersects(soft, q).reshape(len(S), -1).any(1)
            y = st.y(c, Q.reshape(-1, 2)).reshape(len(S), -1)
            gr = st.ground(Q.reshape(-1, 2)).reshape(len(S), -1)
            gr = np.where(np.isfinite(gr), gr, np.minimum(c.val("g", S)[:, None], y - 5))
            bad |= (y - gr).max(1) < t + 1.2
            extra = 0.12 + 0.5 * wet
            cost = np.full(len(S), np.inf)
            cost[0], came = 0, np.zeros(len(S), int)
            for j in range(1, len(S)):
                last = j == len(S) - 1
                if bad[j] and not last:
                    continue
                i = np.arange(0, j)
                l = S[j] - S[i]
                e = (l - want) / want
                x = cost[i] + np.where(e > 0, 3 * e * e, 0.5 * e * e) + np.where(l < 5, 5, 0) + (0 if last else extra[j])
                came[j] = int(np.argmin(x))
                cost[j] = x[came[j]]
            total = cost[-1] + (0 if row is None else -0.05)
            if best is None or total < best[0]:
                at, j = [], came[-1]
                while j:
                    at.append(int(j))
                    j = came[j]
                best = (total, at[::-1], Q, y, gr, u, sc)
        _, at, Q, y, gr, u, sc = best
        soup = self.soup
        for j in at:
            q, top, bot = Q[j], y[j] - t + 0.05, gr[j] - 0.8
            if form == "disc":
                a = (q[-1] - q[0]) / 2
                soup.box("concrete", (q[0] + q[-1]) / 2, a, (np.hypot(*a) + 0.4, 0.42), bot.min(), top.max())
                e = a / np.hypot(*a)
                for side in (1, -1):
                    m, k = np.array([-e[1], e[0]]) * side, (q[0] + q[-1]) / 2
                    foot = [k + m * 0.42 + e * z * (np.hypot(*a) + 0.4) for z in (side, -side)]
                    self.face("pier", c, *(np.array([p[0], bot.max() + 0.8, p[1]]) for p in foot), top.min(), np.array([m[0], 0, m[1]]))
            elif form == "slim":
                for p, yt, yb in zip(q, top, bot):
                    self.slim(p, u[j], yb, yt, 1.1 if len(q) > 1 else body / 3)
                if len(q) > 1 and top.min() - bot.max() > 30:  # tall pairs are tied together half way
                    a, m = (q[-1] - q[0]) / 2, (top.min() + bot.max()) / 2
                    soup.box("concrete", (q[0] + q[-1]) / 2, a, (np.hypot(*a), 0.5), m - 1, m + 1)
            else:
                for p, yt, yb in zip(q, top, bot):
                    soup.drum("concrete", p, r, yb, yt, 8)
                    if c.kind != "path":
                        soup.drum("bearing", p, r * 0.7, yt - 0.02, yt + 0.02, 6, solid=False)
        cuts = np.concatenate([[s0], S[at], [s1]])
        return len(at), float(np.diff(cuts).max())

    def great_piers(self, c, s0, s1, t, at, main):
        """Wall piers of a river bridge at given places, the two in the river stouter."""
        for s in at:
            p, n, d = self.at(c, s)
            wl, wr = float(c.val("wl", s)), float(c.val("wr", s))
            river = min(abs(s - v) for v in main) < 1
            q, half = p + n * (wr - wl) / 2, (wl + wr) / 2 - (0 if river else 2.2)
            g = self.st.ground(np.stack([q - n * half, q + n * half]))
            foot = float(np.nanmin(g)) if np.isfinite(g).any() else float(c.val("g", s))
            y = float(c.val("h", s)) - t
            self.soup.box("concrete", q, n, (half, 2.2 if river else 1.0), foot - (6 if river else 1), y + 0.05)
            self.soup.box("bearing", q, n, (half * 0.9, 0.5), y - 0.02, y + 0.06, solid=False)
        cuts = np.concatenate([[s0], at, [s1]])
        return len(at), float(np.diff(cuts).max())

    def slim(self, p, u, y0, y1, half):
        """Tapered shaft of a tall viaduct with a head that carries the box girder."""
        v = np.array([-u[1], u[0]])
        ring = lambda y, a, b: np.array([[*(p + u * a * i + v * b * j), y] for i, j in ((1, 1), (1, -1), (-1, -1), (-1, 1))])[:, [0, 2, 1]]  # noqa: E731
        g = (y1 - y0) / 60
        R = [ring(y0, half + g, 0.85 + g), ring(y1 - 2.2, half, 0.8), ring(y1 - 0.4, half + 0.6, 1.0), ring(y1, half + 0.6, 1.0)]
        for a, b in zip(R[:-1], R[1:]):
            for k in range(4):
                m = (k + 1) % 4
                f = np.array([(a[k], a[m], b[k]), (b[k], a[m], b[m])])
                w = np.linalg.norm(a[m] - a[k])
                uv = np.array([[(a[k, 1], 0), (a[m, 1], w), (b[k, 1], 0)], [(b[k, 1], 0), (a[m, 1], w), (b[m, 1], w)]])
                out = f.mean((0, 1)) - (a.mean(0) + b.mean(0)) / 2
                if np.cross(f[0, 1] - f[0, 0], f[0, 2] - f[0, 0]) @ out < 0:
                    f, uv = f[:, ::-1], uv[:, ::-1]
                self.soup.add("concrete", f, uv)

    # ------------------------------------------------------------------
    def clear(self):
        """The last word: nothing of the structures stays in the space above a lane, whatever the reason it got there."""
        lost = Counter()
        for (t, kind), a in self.soup.d.items():
            a, n = check.cut(self.st, np.concatenate(a))
            self.soup.d[t, kind] = [a]
            lost[t] += n
        for t, a in self.soup.col.items():
            if a:
                self.soup.col[t] = [check.cut(self.st, np.concatenate(a))[0]]
        for t, all_ in self.slide.items():
            left = []
            for r in all_:
                l = np.array(r["line"][2:]).reshape(-1, 5)
                n = np.maximum(1, np.ceil(np.linalg.norm(np.diff(l[:, :3], axis=0), axis=1)).astype(int))
                at = np.concatenate([[0], np.concatenate([i + np.arange(1, m + 1) / m for i, m in enumerate(n)])])
                f = np.stack([np.interp(at, np.arange(len(l)), l[:, k]) for k in range(5)], 1)
                P = f[:, None, :3] + np.array([0, 1.0, 0]) * np.linspace(r["low"], r["high"], 14)[None, :, None]
                bad = check.driving(self.st, P.reshape(-1, 3)).reshape(len(f), -1).any(1)
                if not bad.any():
                    left.append(r)
                    continue
                lost[t] += 1
                for i, j in runs(~bad):
                    if j > i:
                        k = [m for m in range(i, j + 1) if m in (i, j) or at[m] % 1 == 0]
                        left.append(r | {"line": [r["line"][0] if i == 0 else 1, r["line"][1] if j == len(f) - 1 else 1] + [round(float(v), 3) for m in k for v in f[m]]})
            self.slide[t] = left
        self.lost = {t: n for t, n in lost.items() if n}

    def bake(self):
        for c in self.st.lines:
            spans = [[s["from"], s["to"]] for s in c.spans if s["kind"] == "bridge"]
            joined = []
            for a, b in sorted(spans):
                if joined and a - joined[-1][1] < 12:
                    joined[-1][1] = b
                else:
                    joined.append([a, b])
            for a, b in joined:
                self.bridge(c, a, b)
            for a, b in tunnels.spans(c) if c.kind in ("main", "link", "road") else ():
                if b - a > 5 and self.st.region.intersects(paving(c, a, b, 1, 1)):
                    tunnels.build(self, c, a, b)
        long.masts(self)
        self.clear()
        out = self.out
        out.mkdir(parents=True, exist_ok=True)
        drawn, solid, size = 0, 0, 0
        worst = Counter()
        for t in self.st.tiles:
            f = out / "parts" / t / "structures.npz"
            self.soup.save(f, t)
            n = {k: v for k, v in self.soup.triangles(t).items() if k}
            m = sum(len(a) for a in self.soup.col.get(t, []))
            worst[t] = sum(n.values())
            drawn, solid = drawn + sum(n.values()), solid + m
            print(f"  {t}: {sum(n.values())} drawn, {m} solid")
        (out / "structures").mkdir(exist_ok=True)
        for f in (out / "structures").glob("*_*.json"):
            f.unlink()
        for t, r in self.slide.items():
            if r:
                (out / "structures" / f"{t}.json").write_text(json.dumps({"v": 1, "slide": r}, separators=(",", ":")))
        (out / "layers").mkdir(exist_ok=True)
        entry = {"path": "structures", "tiles": sorted(t for t, r in self.slide.items() if r), "bytes": sum(f.stat().st_size for f in (out / "structures").iterdir())}
        (out / "layers" / "structures.json").write_text(json.dumps({"structures": entry, "credits": ["© OpenStreetMap contributors, ODbL 1.0"]}, ensure_ascii=False))
        (out / "structures.json").write_text(json.dumps({"bridges": self.made, "beside": sorted(v for v in self.st.beside.values()), "tunnels": self.tunnels, "long": self.long, "faces": self.faces, "open": self.open}, separators=(",", ":")))
        head = [b["headroom"] for b in self.made if b["headroom"] is not None]
        print(f"{self.st.name}: {len(self.made)} bridges {dict(Counter(b['kind'] for b in self.made))}, {sum(b['piers'] for b in self.made)} rows of piers, least headroom {min(head) if head else None} m, {drawn} drawn, {solid} solid; most in one square {worst.most_common(1)}")
        for x in self.long:
            print("  long bridge:", json.dumps(x, ensure_ascii=False))
        print("  cut out of driving space, by square:", self.lost)
        for t in self.tunnels:
            print("  tunnel:", json.dumps({k: v for k, v in t.items() if k != "portals"}, ensure_ascii=False), len(t["portals"]), "portals")
        for o in self.open:
            print("  open:", json.dumps(o))


if __name__ == "__main__":
    Builder(Path(sys.argv[1]), sys.argv[2], *map(Path, sys.argv[3:4])).bake()
