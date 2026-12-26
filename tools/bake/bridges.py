# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "mapbox-earcut", "pillow", "laspy[lazrs]", "matplotlib"]
# ///
"""Bridges, flyover, ramps and underpasses of tiles 0_-2, 1_-2, 0_-1, 1_-1 from open data.

    uv run tools/bake/bridges.py                 # writes $GAME_DATA/bridges/, exits 1 if a check fails
    uv run tools/bake/bridges.py --plots DIR     # also height-profile plots
    uv run tools/bake/bridges.py --world DIR --out DIR

The ground must be one that no bridge has lowered yet: --world takes a world baked with the landmarks except annette, without --bridges
(the finished world, which is the default, has the bridges' ground already: a second run on it gives wrong heights).

The files and what the bake does with them: docs/contracts/world.md, "Bridges, flyover, underpasses and passages"
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box

sys.path.insert(0, str(Path(__file__).parent))
import bridges_lib as bl  # noqa: E402
from bridges_lib import DECK, GROUND, Axis, Store, fit_edges, fit_surface, railing, rc, ribbon, soft  # noqa: E402
from game_paths import GAME_DATA  # noqa: E402

OUT = GAME_DATA / "bridges"
CREDIT = "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW 3D-Messdaten 2022, DGM1 2022, DOP10 2025, LoD2 (dl-de/zero-2-0)"
BOXES = [(595, 850, -1000, -690), (438, 475, -862, -812), (318, 356, -714, -686), (222, 260, -614, -584), (184, 222, -236, -194), (48, 86, -176, -128), (314, 337, -898, -868), (212, 233, -900, -874)]
SETTLE, JOIN_R = 0.10, 6.0  # roads follow the ground where it was lowered by more than this, but not near the ends of a structure
LIFT, CROWN, LEVEL = 0.012, 0.030, 0.018  # as in roads_geom.py
REPLACES = {"DENWAT01D0003IkT": "flyover (both decks, also its part north of the tiles)", "DENWAT01D0001IoX": "ramp from Hildener Straße", "DENWAT01D00040nP": "ramp to the loop road",
            "DENWAT01D0007Il5": "railway over Hildener Straße", "DENWAT01D0007M5c": "old siding over Hildener Straße", "DENWAT01D0007JTH": "railway over the Itter", "DENWAT01D0007Mz9": "old siding over the Itter",
            "DENWAT01D000A8bF": "footbridge over the Itter", "DENWAT01D0001ZY9": "bridge at the orangery", "DENWAT01D000AA9c": "bridge at the kitchen garden", "DENWAT01D000A9Xu": "park bridge", "DENWAT01D000A9ke": "park bridge at the weir"}

# parapets, railings and pit walls (code 51009_1700) that the state file draws as solid walls down to the ground
REPLACES |= {k: "parapet of the flyover drawn as a wall to the ground" for k in ("DENW20AL0001bUwX", "DENW20AL0001aMoO", "DENW20AL0001aMoQ", "DENW20AL0001bUwK")}
REPLACES |= {k: "parapet of a ramp drawn as a wall to the ground" for k in ("DENW20AL0000Zven", "DENW20AL0000Zvgu", "DENW20AL0000OWaO", "DENW20AL0000OWaN")}
REPLACES |= {k: "parapet of a railway bridge drawn as a wall to the ground" for k in (
    "DENW20AL0000LZxs", "DENW20AL0000LZxt", "DENW20AL0000LZxr", "DENW20AL0000LZxq", "DENW20AL0000LZxu", "DENW20AL0000LZxv", "DENW20AL0000CYcl", "DENW20AL0000CYcn", "DENW20AL0000LZx3", "DENW20AL0000LZx4",
    "DENW20AL0000LZx5", "DENW20AL0000LZx6", "DENW20AL0000LZx7", "DENW20AL0000LZx8")}
REPLACES |= {k: "wall around the underpass pit drawn from the wrong ground height" for k in (
    "DENW20AL00014wQX", "DENW20AL00014wQY", "DENW20AL00014wQZ", "DENW20AL00014wR0", "DENW20AL00014wR1", "DENW20AL00014wR2", "DENW20AL00014wR3")}
REPLACES |= {k: "parapet of a park bridge drawn as a wall to the ground" for k in ("DENW20AL0000NF22", "DENW20AL0000NSKT", "DENW20AL0000NF2K", "DENW20AL00019O0p")}


def clip_height(t, lo, hi):
    """The part of a triangle between two heights, as a list of corner points."""
    poly = list(t)
    for lim, sg in ((lo, 1), (hi, -1)):
        new = []
        for p, q in zip(poly, poly[1:] + poly[:1]):
            dp, dq = (p[1] - lim) * sg, (q[1] - lim) * sg
            if dp >= 0:
                new.append(p)
            if dp * dq < 0:
                new.append(p + (q - p) * dp / (dp - dq))
        poly = new
    return poly


def rc_runs(mask):
    """[(first, last + 1)] of every run of True."""
    e = np.flatnonzero(np.diff(np.r_[False, mask, False]))
    return list(zip(e[::2], e[1::2]))


class Build:
    def __init__(self):
        w = rc.load_world()
        self.roads = {r["id"]: r for r in w["roads"]}
        self.rails = {r["id"]: r for r in w["rails"]}
        self.world = w
        self.G = bl.Ground()
        self.pts = bl.load_points(BOXES, bl.RAW / "bridges_points.npz")
        plan = json.loads((bl.ROADS / "plan.json").read_text())
        self.C = shapely.union_all([Polygon(p[0], p[1:]).buffer(0) for p in plan["C"]])
        self.paths = shapely.union_all([Polygon(p[0], p[1:]).buffer(0) for l in plan["level"].values() for p in l])
        self.lanes = self.C.union(shapely.union_all([r["geom"].buffer(1.6) for r in self.rails.values() if r["class"] in ("tram", "light_rail") and not r.get("bridge")]))
        self.up, self.cont = [], set()
        self.S = {}          # structure id -> Store
        self.info, self.joins, self.problems, self.warn = [], [], [], []
        self.press, self.low, self.carve, self.used, self.profiles = [], [], [], set(), {}

    def store(self, sid):
        return self.S.setdefault(sid, Store())

    def chain(self, ids, rev=False, src=None):
        c = []
        for i in ids:
            self.used.add(i)
            for p in (src or self.roads)[i]["geom"].coords:
                if not c or np.hypot(p[0] - c[-1][0], p[1] - c[-1][1]) > 0.05:
                    c.append(p)
        return np.array(c[::-1] if rev else c)

    # ---------------------------------------------------------------- joints with the roads bake
    def road_end(self, p, n, reach=9.0, out=(0.0, 0.0), most=99.0):
        """Cross section of the roads bake at a place: offsets and heights, or None if no street or path lies there."""
        p = np.asarray(p) + np.asarray(out) * 0.3  # just outside the open end, where the road has its full width
        for g in (self.C, self.paths):
            h = LineString([p - n * reach, p + n * reach]).intersection(g)
            for part in shapely.get_parts(h):
                if part.geom_type == "LineString" and part.distance(Point(p)) < 0.4 and part.length > 0.4:
                    t = sorted(float((np.asarray(c) - p) @ n) for c in part.coords)
                    e0, e1 = t[0], t[-1]
                    t = np.linspace(max(e0, -most) + 0.01, min(e1, most) - 0.01, max(3, int((min(e1, most) - max(e0, -most)) / 0.5) + 1))
                    q = p - np.asarray(out) * 0.3 + n * t[:, None]
                    up = LEVEL if g is self.paths else LIFT + CROWN * np.clip((np.minimum(t - e0, e1 - t) - 0.3) / 2.6, 0, 1)
                    y = self.G.at(*q.T) + up
                    real = self.mesh_height(q + np.asarray(out) * 0.06)  # the baked triangles themselves, where there are any
                    ok = np.isfinite(real) & (np.abs(real - y) < 0.08)
                    return t, (np.interp(t, t[ok], (real - y)[ok]) if ok.any() else 0) + y
        return None

    def mesh_height(self, q):
        """Heights of the real triangles of roads.glb at points, nan where there are none."""
        if not hasattr(self, "rt"):
            t = [np.asarray(v, float)[i] for tile in rc.TILES for k, v, i in bl.read_glb(bl.ROADS / tile / "roads.glb") if k.startswith(("road_", "gutter", "path_", "drive_", "pave_")) and not k.endswith("_edge")]
            self.rt = np.concatenate(t)
            self.rtree = shapely.STRtree(shapely.polygons(self.rt[:, :, [0, 2]]))
        a, b = self.rtree.query(shapely.points(q), predicate="within")
        out = np.full(len(q), np.nan)
        t = self.rt[b]
        nn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        y = t[:, 0, 1] - (nn[:, 0] * (q[a, 0] - t[:, 0, 0]) + nn[:, 2] * (q[a, 1] - t[:, 0, 2])) / np.where(np.abs(nn[:, 1]) < 1e-9, 1e-9, nn[:, 1])
        np.fmax.at(out, a, y)
        return out

    def extend(self, c, src=None, limit=45.0, classes=(DECK, GROUND), tol=0.035):
        """The map ends a bridge where the terrain model still has its hole. Follow the next way until ground and laser agree.
        c = way as a list of points; both ends are treated. Returns the longer line and the metres added at each end."""
        src = src or self.roads
        P = self.pts[np.isin(self.pts[:, 3], classes)]
        res, added = [np.asarray(v, float) for v in c], []
        for end in (0, -1):
            line = res if end else res[::-1]
            tip, back = line[-1], line[-2]
            d = (tip - back) / np.hypot(*(tip - back))
            best = None
            for r in src.values():
                if r.get("bridge") or r.get("tunnel"):
                    continue
                q = np.asarray(r["geom"].coords)
                k = int(np.argmin(np.hypot(*(q - tip).T)))
                if np.hypot(*(q[k] - tip)) > 0.4:
                    continue
                for way in (q[k:], q[:k + 1][::-1]):
                    if len(way) > 1:
                        e = (way[1] - way[0]) / max(np.hypot(*(way[1] - way[0])), 1e-9)
                        if e @ d > 0.6 and (best is None or e @ d > best[0]):
                            best = (e @ d, way, r["id"])
            n_add = 0.0
            if best is not None:
                l = LineString(best[1])
                ss = np.arange(0, min(l.length, limit) + 0.01, 1.0)
                q, _ = rc.points_normals(l, ss)
                gap = np.array([np.median(P[k, 2]) - float(self.G.at(*v)) if (k := np.hypot(P[:, 0] - v[0], P[:, 1] - v[1]) < 0.7).sum() > 3 else np.nan for v in q])
                bad = np.flatnonzero(np.abs(np.nan_to_num(gap)) > tol)
                bad = bad[bad < 30]
                if len(bad):
                    self.cont.add(best[2])
                    n_add = float(min(ss[bad[-1]] + 2.0, ss[-1]))
                    q, _ = rc.points_normals(l, np.unique(np.r_[np.arange(1.5, n_add, 1.5), n_add]))
                    line = line + list(q)
            res = line if end else line[::-1]
            added.append(round(n_add, 1))
        return np.array(res), added

    def blend(self, ax, y, fall, ends, reach=14.0, level=LEVEL, most=99.0):
        """Returns ys(t, i): deck height per station, led into the roads bake at the ends named in `ends` ('a', 'b')."""
        got = {}
        for e in ends:
            i = 0 if e == "a" else -1
            r = self.road_end(ax.p[i], ax.n[i], out=np.array([ax.n[i][1], -ax.n[i][0]]) * (-1 if e == "a" else 1), most=most)
            if r is None:  # no mesh there: the terrain is the partner
                t = np.linspace(-1, 1, 3)
                q = ax.p[i] + ax.n[i] * t[:, None]
                f = np.array([ax.n[i][1], -ax.n[i][0]]) * (-1 if e == "a" else 1)
                real = np.nanmax([self.mesh_height(q + f * v) - self.G.at(*(q + f * v).T) for v in (0.06, 0.3)] + [np.full(3, -1.0)], 0)  # a pavement or a drive
                ok = real > 0
                r = (t, self.G.at(*q.T) + (float(real[ok].mean()) if ok.any() else level))
            got[e] = r

        def ys(t, i=None):
            t = np.asarray(t, float)
            base = y[:, None] + fall[:, None] * t
            for e, (rt, ry) in got.items():
                k = 0 if e == "a" else -1
                d = ax.s if e == "a" else ax.L - ax.s
                w = np.clip(1 - d / min(reach, ax.L * 0.48), 0, 1)
                w = w * w * (3 - 2 * w)
                sl = np.polyfit(rt, ry, 1)
                te = np.clip(t, rt[0], rt[-1])
                road = np.interp(te, rt, ry) + sl[0] * (t - te)
                base = base + (road - (y[k] + fall[k] * t)) * w[:, None]
            return base

        return ys, got

    def note_join(self, sid, ways, ax, e, got, y, fall, al, ar, ys, added=0.0):
        i, sg = (0, -1) if e == "a" else (-1, 1)
        rt, ry = got[e]
        laser = float(np.median(ry - (y[i] + fall[i] * rt)))
        d = np.array([ax.n[i][1], -ax.n[i][0]]) * sg
        lo, hi = max(rt[0], al[i]), min(rt[-1], ar[i])
        t = np.linspace(lo + 0.1, hi - 0.1, 9)
        q = ax.p[i] + ax.n[i] * t[:, None]
        mine = ys(np.broadcast_to(t, (len(ax.s), 9)))[i]
        real = self.mesh_height(q + d * 0.05)
        step = np.abs(mine - real)
        L, R = ax.p[i] + ax.n[i] * lo, ax.p[i] + ax.n[i] * hi
        P3 = lambda v, t_: [round(float(v[0]), 2), round(float(np.interp(t_, rt, ry)), 3), round(float(v[1]), 2)]
        ok = np.isfinite(step)
        self.joins.append({"structure": sid, "ways": ways, "end": e, "at": [round(float(v), 2) for v in ax.p[i]], "towardsRoad": [round(float(v), 4) for v in d], "left": P3(L, lo), "right": P3(R, hi),
                           "roadEdge": [round(float(rt[0]), 2), round(float(rt[-1]), 2)], "beyondMapEnd_m": added, "laserAboveRoad_cm": round(-laser * 100, 1),
                           "stepBuilt_cm": round(float(step[ok].max()) * 100, 2) if ok.any() else None, "comparedPoints": int(ok.sum()), "partner": "roads.glb" if ok.any() else "terrain (no street mesh there)"})

    # ---------------------------------------------------------------- common parts
    def surface(self, st, kind, ax, ys, lo, hi, sl=slice(None), lift=0.0, dirt=(0.7, 0.7), solid=False, coldrop=None, n=9):
        """Carriageway or path between offsets lo and hi (per station)."""
        f = np.linspace(0, 1, n)
        T = lo[:, None] + (hi - lo)[:, None] * f
        Y = ys(T) + lift
        w = (hi - lo)[:, None]
        d = np.minimum(f * w, (1 - f) * w)
        m = np.stack([np.clip(1 - d / 1.0, 0, 1) * np.where(f < 0.5, dirt[0], dirt[1]), np.ones_like(d)], -1)
        st.sweep(kind, ax.p[sl], ax.n[sl], ax.s[sl], np.stack([T, Y], -1)[sl], m[sl])
        if solid:
            drop = np.zeros(len(ax.s)) if coldrop is None else coldrop
            st.sweep(kind, ax.p[sl], ax.n[sl], ax.s[sl], np.stack([T[:, ::4], (Y - drop[:, None])[:, ::4]], -1)[sl], only=True)
        k = np.linspace(0, 1, 7)
        T2 = lo[:, None] + (hi - lo)[:, None] * k
        q = ax.p[:, None] + ax.n[:, None] * T2[..., None]
        self.press.append((q[sl].reshape(-1, 2), ys(T2)[sl].ravel() + lift))

    def line(self, st, ax, ys, t, s0, s1, width=0.12, dash=None, alpha=0.8, lift=0.006, phase=0.0):
        """Painted line at offset t (number or per station); dash = (line, gap)."""
        parts = [(s0, s1)]
        if dash:
            a = np.arange(s0 + phase, s1, sum(dash))
            parts = [(v, min(v + dash[0], s1)) for v in a if min(v + dash[0], s1) - v > 0.5]
        tt = np.broadcast_to(t, len(ax.s))
        for a, b in parts:
            s = np.linspace(a, b, max(2, int((b - a) / 2) + 1))
            p, n = ax.at(s)
            o = np.interp(s, ax.s, tt)
            T = np.stack([o - width / 2, o + width / 2], 1)
            Y = np.stack([np.interp(s, ax.s, ys(np.broadcast_to(v, (len(ax.s), 1)) if np.ndim(v) == 0 else v[:, None])[:, 0]) for v in (tt - width / 2, tt + width / 2)], 1) + lift
            st.sweep("mark_line", p, n, s, np.stack([T, Y], -1), mask=np.zeros((len(s), 2, 2)) + [0, alpha])

    def raise_ground(self, ax, ys, lo, hi, s1, s0=None):
        """Behind the ends of a deck the real ground reaches the road; the terrain model still slopes into the hole there."""
        for a, b in [(s1 + 0.8, ax.L)] + ([(0.0, s0 - 0.8)] if s0 is not None and s0 > 2 else []):
            k = np.flatnonzero((ax.s >= a) & (ax.s <= b))
            if len(k) < 2:
                continue
            g = ribbon(ax, lo, hi, k[0], k[-1] + 1)
            t = np.linspace(-6, 6, 13)
            Y = ys(np.broadcast_to(t, (len(ax.s), 13)))
            self.up.append((g, ax, Y, t))

    def across(self, st, kind, ax, ys, s, lo, hi, width=0.3, lift=0.008):
        """Strip across the deck (expansion joint)."""
        ss = np.array([s - width / 2, s + width / 2])
        p, n = ax.at(ss)
        f = np.linspace(np.interp(s, ax.s, np.broadcast_to(lo, len(ax.s))), np.interp(s, ax.s, np.broadcast_to(hi, len(ax.s))), 6)
        Y = ys(np.broadcast_to(f, (len(ax.s), 6)))
        y = np.stack([[np.interp(v, ax.s, Y[:, k]) for k in range(6)] for v in ss]) + lift
        st.sweep(kind, p, n, ss, np.stack([np.broadcast_to(f, y.shape), y], -1))

    def put_pier(self, ax, s, half, reach=9.0, gap=0.5):
        """Moves a pier along the axis until it stands clear of every carriageway, track and of the brook. Returns (s, moved) or None."""
        if not hasattr(self, "keep"):
            tr = [r["geom"].buffer(1.7) for r in self.rails.values() if not r.get("bridge")]
            wa = [rc.poly(a["rings"]) for a in self.world["areas"] if a["kind"] == "water"]
            lanes = [r["geom"].buffer(1.0) for r in self.roads.values() if rc.base(r) in ("footway", "path", "cycleway") and not r.get("bridge")]
            cars = [r["geom"].buffer(r["width"] / 2) for r in self.roads.values() if rc.is_car(r) and not r.get("bridge")]
            under = LineString([(638.0, -957.0), (624.0, -985.0)]).buffer(5.0).union(Point(630.0, -972.0).buffer(8.0))  # station underpass with its stairs
            self.keep = shapely.union_all([under, self.C, *cars, *tr, *wa])
            self.soft_keep = shapely.union_all(lanes)
        best = None
        for d in np.arange(0, reach + 0.1, 0.5):
            for v in (s + d, s - d):
                if not 1 < v < ax.L - 1:
                    continue
                p, n = ax.at(v)
                g = LineString([p - n * half[0], p + n * half[0]]).buffer(half[1] + gap, cap_style="square")
                if g.intersects(self.keep):
                    continue
                if not g.intersects(self.soft_keep):
                    return v, abs(v - s)
                best = best or (v, abs(v - s))
        return best

    def abutment(self, st, ax, s, lo, hi, top, forward, thick=0.8, wing=3.0, kind="concrete"):
        """Wall across the end of a deck down into the ground, with wings along the embankment. top = height under the deck."""
        p, n = ax.at(s)
        f = np.array([n[1], -n[0]]) * (1 if forward else -1)  # into the embankment
        a, b = p + n * lo, p + n * hi
        g = lambda q: float(self.G.at(*q))
        foot = min(g(a), g(b), g((a + b) / 2)) - 1.0
        o = [a, b, b + f * thick, a + f * thick]
        st.prism(kind, o, o, foot, top, mask=(0.6, 0.0))
        for e, sgn in ((a, 1), (b, -1)):
            w = [e, e + n * sgn * 0.35, e + n * sgn * 0.35 + f * wing, e + f * wing]
            st.prism(kind, w, w, foot, top, mask=(0.6, 0.0))

    # ================================================================ the flyover: two decks with noise walls
    def flyover(self, sid, name, ids, rev, spec):
        st = self.store(sid)
        c, add = self.extend(self.chain(ids, rev))
        ax = Axis(c, 2.0, smooth=5)
        P = self.pts
        reach = spec["reach"]
        m = np.isin(P[:, 3], [DECK])
        s, t = ax.st(P[m, :2])
        sel = np.isfinite(s) & (t > reach[0]) & (t < reach[1])
        own = P[m][sel]
        e, _ = fit_edges(ax, own, [DECK], 12)
        wl, wr = e[:, 0], e[:, 1]
        end = float(np.percentile(s[sel], 99.5))  # where the deck class stops
        f = fit_surface(ax, np.concatenate([own, P[P[:, 3] == GROUND]]), [DECK, GROUND], np.maximum(wl + 1.6, -5), np.minimum(wr - 1.4, 5))
        ys, got = self.blend(ax, f["y"], f["fall"], "b", reach=8)
        self.raise_ground(ax, ys, wl, wr, end)
        n1 = int(np.searchsorted(ax.s, end))
        on = slice(0, n1 + 1)
        # noise wall: height of the laser returns above the deck, outside its edge
        H = []
        s_, t_ = ax.st(P[:, :2])
        up = P[:, 2] - np.interp(np.nan_to_num(s_), ax.s, f["y"]) - np.interp(np.nan_to_num(s_), ax.s, f["fall"]) * t_
        for edge, sg in ((wl, -1), (wr, 1)):
            o = (t_ - np.interp(np.nan_to_num(s_), ax.s, edge)) * sg
            k = np.isfinite(s_) & (o > -0.2) & (o < 1.3) & (up > 1.6) & (up < 4.5) & np.isin(P[:, 3], [1, 20])
            h = np.array([np.percentile(up[k & (np.abs(s_ - v) < 4)], 80) if (k & (np.abs(s_ - v) < 4)).sum() > 8 else np.nan for v in ax.s])
            H.append(np.clip(soft(h, 3), 2.0, 4.0))
        Hl, Hr = H
        depth = 1.75
        A = lambda T: ys(np.stack([np.broadcast_to(v, len(ax.s)) for v in T], 1))
        yl, yr = A([wl])[:, 0], A([wr])[:, 0]

        def prof(pairs):  # [(offset, height above the deck plane at the wall foot, 'l' or 'r')]
            return np.stack([np.stack([np.broadcast_to(t, len(ax.s)), (yl if side == "l" else yr) + dy], -1) for t, dy, side in pairs], 1)

        go = lambda kind, pairs, **k: st.sweep(kind, ax.p[on], ax.n[on], ax.s[on], prof(pairs)[on], solid=k.pop("solid", True), **k)
        th = np.linspace(0, np.pi / 2, 7)
        for side, w, h, g in (("l", wl, Hl, -1), ("r", wr, Hr, 1)):
            order = (lambda x: x) if side == "l" else (lambda x: x[::-1])
            out = lambda d: w + g * d
            go("noise_wall", order([(out(1.05), 0.75, side), (out(0.72), h, side)]), mask=np.zeros((len(ax.s), 2, 2))[on] + [[0.9, 1], [0.1, 1]])
            go("concrete_light", order([(out(0.72), h, side), (out(0.02), h, side)]))
            go("noise_wall", order([(out(0.02), h, side), (w, 0.0, side)]), mask=np.zeros((len(ax.s), 2, 2))[on] + [[0.1, 1], [0.8, 1]])
            go("concrete_light", order([(out(1.2), -0.45, side), (out(1.2), 0.70, side), (out(1.15), 0.75, side), (out(1.05), 0.75, side)]),
               mask=np.zeros((len(ax.s), 4, 2))[on] + (np.array([[0.9, 1], [0.2, 1], [0.1, 1], [0.3, 1]]) if side == "l" else np.array([[0.3, 1], [0.1, 1], [0.2, 1], [0.9, 1]])))
            curve = [(out(1.15 - 1.7 * (1 - np.cos(a))), -0.45 - (depth - 0.45) * np.sin(a), side) for a in th]
            go("fascia_blue", order(curve[::-1]), smooth=True, mask=np.zeros((len(ax.s), 7, 2))[on] + (np.stack([np.linspace(0.8, 0.1, 7), np.ones(7)], 1) if side == "l" else np.stack([np.linspace(0.1, 0.8, 7), np.ones(7)], 1)))
            go("concrete", order([(out(1.15), -0.45, side), (out(1.2), -0.45, side)]) if side == "r" else [(out(1.15), -0.45, side), (out(1.2), -0.45, side)], solid=False)
            # upstand along the wall foot
            k = [(w, 0.15, side), (w - g * 0.45, 0.15, side), (w - g * 0.5, 0.0, side)]
            go("kerb", k if side == "l" else k[::-1], solid=False)
        go("soffit", [(wr - 0.55, -depth, "r"), ((wl + wr) / 2, -depth + 0.5 * (yr - yl) * 0, "r"), (wl + 0.55, -depth, "l")] if False else [(wr - 0.55, -depth, "r"), (wl + 0.55, -depth, "l")])
        # ribs of the underside (photos)
        for v in np.arange(1.0, end - 0.5, 1.8):
            p, n = ax.at(v)
            a, b = (float(np.interp(v, ax.s, q)) for q in (wl + 0.5, wr - 0.5))
            ya, yb = (float(np.interp(v, ax.s, q)) - depth for q in (yl, yr))
            d = np.array([n[1], -n[0]])
            for off, nn in ((-0.06, -d), (0.06, d)):
                q = [p + n * a + d * off, p + n * b + d * off]
                st.face("soffit", [[q[0][0], ya, q[0][1]], [q[1][0], yb, q[1][1]], [q[1][0], yb - 0.12, q[1][1]], [q[0][0], ya - 0.12, q[0][1]]], normal=[nn[0], 0, nn[1]], mask=0.3)
            c = [p + n * a - d * 0.06, p + n * b - d * 0.06, p + n * b + d * 0.06, p + n * a + d * 0.06]
            st.face("soffit", [[c[0][0], ya - 0.12, c[0][1]], [c[1][0], yb - 0.12, c[1][1]], [c[2][0], yb - 0.12, c[2][1]], [c[3][0], ya - 0.12, c[3][1]]], normal=[0, -1, 0])
        # end faces
        for i, fw in ((0, False), (n1, True)):
            ring = [(wl[i] - 1.05, yl[i] + 0.75), (wl[i] - 0.72, yl[i] + Hl[i]), (wl[i] - 0.02, yl[i] + Hl[i]), (wl[i], yl[i])]
            ring += [(wr[i], yr[i]), (wr[i] + 0.02, yr[i] + Hr[i]), (wr[i] + 0.72, yr[i] + Hr[i]), (wr[i] + 1.05, yr[i] + 0.75), (wr[i] + 1.2, yr[i] + 0.7), (wr[i] + 1.2, yr[i] - 0.45)]
            ring += [(wr[i] + 1.15 - 1.7 * (1 - np.cos(a)), yr[i] - 0.45 - (depth - 0.45) * np.sin(a)) for a in th]
            ring += [(wl[i] - 1.15 + 1.7 * (1 - np.cos(a)), yl[i] - 0.45 - (depth - 0.45) * np.sin(a)) for a in th[::-1]] + [(wl[i] - 1.2, yl[i] - 0.45), (wl[i] - 1.2, yl[i] + 0.7)]
            st.cap("concrete", ax.p[i], ax.n[i], ring, fw, solid=True)
        # road surface: concrete strips along the walls (aerial photo), asphalt between; behind the deck it runs into the road's own edges
        rt, _ = got["b"]
        w = np.clip((ax.s - end) / max(ax.L - end, 1), 0, 1)
        al0, ar0 = wl + 0.5 + spec["strip"][0], wr - 0.5 - spec["strip"][1]
        al, ar = al0 * (1 - w) + rt[0] * w, ar0 * (1 - w) + rt[-1] * w
        self.surface(st, "road_asphalt", ax, ys, al, ar, solid=False, n=11)
        for a, b in ((wl + 0.5, al), (ar, wr - 0.5)):
            if np.max((b - a)[on]) > 0.05:
                T = np.stack([a, b], 1)
                st.sweep("gutter_concrete", ax.p[on], ax.n[on], ax.s[on], np.stack([T, ys(T)], -1)[on], mask=np.zeros((n1 + 1, 2, 2)) + [0.5, 1])
        co = np.stack([np.where(ax.s <= end, wl, al), np.where(ax.s <= end, wr, ar)], 1)
        fade = 0.02 * np.clip(1 - (ax.L - ax.s) / 10, 0, 1)
        T = np.stack([co[:, 0], co.mean(1), co[:, 1]], 1)
        st.sweep("road", ax.p, ax.n, ax.s, np.stack([T, ys(T) - fade[:, None]], -1), only=True)
        self.skirt(st, ax, ys, al, ar, slice(max(n1 - 1, 0), None))
        # markings read from the 2025 aerial photo
        for ln in spec["lines"]:
            tt = np.broadcast_to(ln["t"], len(ax.s)).astype(float)
            self.line(st, ax, ys, tt, 0.0 if not ln.get("dash") else ln["first"], ax.L, dash=ln.get("dash"), width=ln.get("w", 0.12))
        for v in spec["drains"]:
            p, n = ax.at(v)
            y = float(np.interp(v, ax.s, ys(np.full((len(ax.s), 1), spec["drain_t"]))[:, 0])) + 0.007
            c = p + n * spec["drain_t"]
            d = np.array([n[1], -n[0]])
            st.face("drain", [[*(c + n * i * .25 + d * j * .25)][:1] + [y] + [*(c + n * i * .25 + d * j * .25)][1:] for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], normal=[0, 1, 0])
        # Y piers under the middle of the deck
        piers = []
        for v in np.arange(8, end - 6, 28.0):
            r = self.put_pier(ax, v, (1.3, 0.8), reach=13.0)
            if r is None:
                self.warn.append(f"{sid}: no free place for the pier near {v:.0f} m")
                continue
            v, moved = r
            mid = float(np.interp(v, ax.s, (wl + wr) / 2))
            p, n = ax.at(v)
            c = p + n * mid
            y = float(np.interp(v, ax.s, (yl + yr) / 2)) - depth
            self.y_pier(st, c, n, float(self.G.at(*c)), y, float(np.interp(v, ax.s, f["fall"])))
            piers.append({"s": round(v, 1), "at": [round(float(c[0]), 1), round(float(c[1]), 1)], "movedFromRow": round(moved, 1)})
        self.abutment(st, ax, end - 0.6, float(np.interp(end, ax.s, wl)) - 1.1, float(np.interp(end, ax.s, wr)) + 1.1, float(np.interp(end, ax.s, np.minimum(yl, yr))) - 0.5, True, wing=5)
        for v in [end] + [q["s"] for q in piers[1::3]]:
            self.across(st, "joint", ax, ys, v, wl + 0.5, wr - 0.5, 0.35)
        self.note_join(sid, ids, ax, "b", got, f["y"], f["fall"], al, ar, ys, add[1])
        self.describe(sid, name, "road flyover", ids, ax, f, ys, wl, wr, 0, end, depth, piers=piers, extra={
            "noiseWallHeight": {"value": [round(float(np.median(Hl[on])), 2), round(float(np.median(Hr[on])), 2)], "confidence": "measured", "source": "laser returns on the wall top"},
            "continues": "north of z = -1000 (another 210 m, outside the baked tiles); clean cut at the edge"},
            conf={"pierPositions": ["guessed", "rows of 28 m; first pier and spacing (25 to 32 m) estimated from two photos, then moved clear of carriageways"], "pierShape": ["from photos", "Y shape, about 3.6 m across the arms"],
                  "depth": ["estimated +-0.3 m", "proportion of fascia, band and noise wall in a photo; the laser cannot see the underside"], "lanes": ["measured", "aerial photo 2025, lines read along the deck"]})
        return ax, wl, wr, ys

    def y_pier(self, st, c, n, ground, top, fall):
        """Y-shaped pier: stem, two arms, two bearings each arm (shape and size from the photos)."""
        d = np.array([n[1], -n[0]])
        pad = 0.22
        stem = max(top - pad - 2.1, ground + 0.4)
        O = lambda w, t: [c - n * w - d * t, c + n * w - d * t, c + n * w + d * t, c - n * w + d * t]
        st.prism("concrete_light", O(0.95, 0.65), O(0.85, 0.6), ground - 1.0, stem, mask=(0.7, 0.1))
        for g in (-1, 1):
            yt = top - pad + fall * g * 1.35
            a = [c + n * v - d * 0.6 for v in sorted((0.0, g * 0.85))] + [c + n * v + d * 0.6 for v in sorted((0.0, g * 0.85), reverse=True)]
            b = [c + n * v - d * 0.6 for v in sorted((g * 0.75, g * 1.95))] + [c + n * v + d * 0.6 for v in sorted((g * 0.75, g * 1.95), reverse=True)]
            st.prism("concrete_light", a, b, stem, yt, mask=(0.3, 0.9))
            st.box("bearing", c + n * g * 1.35, n, (0.8, 0.8), yt, yt + pad + 0.02, solid=False)

    def skirt(self, st, ax, ys, lo, hi, sl, kind="bank_grass", width=0.7, down=0.45):
        """Soft shoulder beside a road on the ground, from its edge down into the terrain."""
        for a, g in ((lo, -1), (hi, 1)):
            T = np.stack([a, a + g * width], 1)
            Y = ys(np.stack([a, a], 1)) + np.array([0, -down])
            prof = np.stack([T, Y], -1)
            st.sweep(kind, ax.p[sl], ax.n[sl], ax.s[sl], (prof if g > 0 else prof[:, ::-1])[sl])

    # ================================================================ ramps: plain concrete slab with guard rails
    def ramp(self, sid, name, ids, rev, spec):
        st = self.store(sid)
        c, add = self.extend(self.chain(ids, rev))
        if spec.get("fill"):  # merges sideways into another road: stop where the line enters that road
            l, add = LineString(self.chain(ids, rev)), [0.0, 0.0]
            for v in np.arange(100, l.length, 1.0):
                if self.C.buffer(-0.6).contains(l.interpolate(v)):
                    c = [q for q in l.coords if l.project(Point(q)) < v - 0.5] + [l.interpolate(v).coords[0]]
                    break
        ax = Axis(c, 1.5, smooth=4)
        P = self.pts
        m = P[:, 3] == DECK
        s, t = ax.st(P[m, :2])
        sel = np.isfinite(s) & (t > spec["reach"][0]) & (t < spec["reach"][1])
        own = P[m][sel]
        s0, s1 = (float(v) for v in np.percentile(s[sel], [0.4, 99.6]))
        s0, s1 = max(s0, 0), min(s1, ax.L)
        e, _ = fit_edges(ax, own, [DECK], 9)
        k = np.clip(ax.s, s0 + 6, s1 - 9)  # at the skew ends of the deck the edges are not measurable: carried on parallel
        el, er = np.interp(k, ax.s, e[:, 0]), np.interp(k, ax.s, e[:, 1])
        f = fit_surface(ax, np.concatenate([own, P[P[:, 3] == GROUND]]), [DECK, GROUND], -2.6, 2.6)
        if spec.get("fill"):  # on the ground the terrain itself, so that the seam to the other road closes
            w = np.clip((ax.s - s1 - 4) / 12, 0, 1)
            a, b_ = (self.G.at(*(ax.p + ax.n * v).T) for v in (-3.0, 3.0))
            f["y"], f["fall"] = f["y"] * (1 - w) + ((a + b_) / 2 + 0.035) * w, f["fall"] * (1 - w) + (b_ - a) / 6 * w
        ys, got = self.blend(ax, f["y"], f["fall"], "a" if spec.get("fill") else "ab", reach=8)
        self.raise_ground(ax, ys, np.full(len(ax.s), spec["ground"][0] - 0.6), np.full(len(ax.s), spec["ground"][1] + 0.6), s1, s0)
        i0, i1 = int(np.searchsorted(ax.s, s0)), int(np.searchsorted(ax.s, s1))
        i1 = min(i1, len(ax.s) - 1)
        on = slice(i0, i1 + 1)
        # carriageway edges
        gl, gr = el + 1.05, er - 1.05           # guard rails, 1.05 m inside the deck edge (laser)
        rel, rer = np.full(len(ax.s), spec["ground"][0]), np.full(len(ax.s), spec["ground"][1])
        inside = np.clip(np.minimum(ax.s - s0, s1 - ax.s) / 8 + 1, 0, 1)
        al, ar = gl * inside + rel * (1 - inside), gr * inside + rer * (1 - inside)
        if spec.get("fill"):  # beside another road: reach over to its carriageway
            for i in range(i1 + 1, len(ax.s)):
                hit = LineString([ax.p[i], ax.p[i] - ax.n[i] * 7]).intersection(self.C)
                if not hit.is_empty:
                    d = Point(ax.p[i]).distance(hit)
                    if d < 5.6:
                        al[i] = -d
            for i in range(i1 + 1, len(ax.s)):  # and stops where the other road already covers it
                hit = LineString([ax.p[i], ax.p[i] + ax.n[i] * 6]).difference(self.C)
                ar[i] = min(ar[i], max((Point(ax.p[i]).hausdorff_distance(Point(c)) for g in shapely.get_parts(hit) for c in g.coords), default=0.0)) if not hit.is_empty else al[i] + 0.05
        for e_, i in (("a", 0), ("b", -1)):
            if e_ not in got:
                continue
            rt, _ = got[e_]
            d = ax.s if e_ == "a" else ax.L - ax.s
            w = np.clip(1 - d / 9, 0, 1)
            if len(rt) > 2:
                al, ar = al * (1 - w) + rt[0] * w, ar * (1 - w) + rt[-1] * w
        ar = np.maximum(ar, al + 0.05)
        self.surface(st, "road_asphalt", ax, ys, al, ar, solid=False, n=9)
        for a, b in ((el + 0.01, al), (ar, er - 0.01)):  # near the ends the lane is narrower than the slab
            T = np.stack([a, np.maximum(b, a)], 1)
            st.sweep("concrete", ax.p[on], ax.n[on], ax.s[on], np.stack([T, ys(T) - 0.004], -1)[on], mask=np.zeros((i1 - i0 + 1, 2, 2)) + [0.4, 1])
        fade = 0.02 * np.clip(np.maximum(1 - (ax.L - ax.s) / 8, 1 - ax.s / 8), 0, 1)
        onm = (ax.s >= s0) & (ax.s <= s1)
        lo, hi = np.where(onm, el, al), np.where(onm, er, ar)
        T = np.stack([lo, (lo + hi) / 2, hi], 1)
        st.sweep("road", ax.p, ax.n, ax.s, np.stack([T, ys(T) - fade[:, None]], -1), only=True)
        # slab: raised side strips, edge beams, underside with haunches
        D, E = spec["depth"], 0.55
        Y = lambda T_, dy: ys(np.stack([np.broadcast_to(v, len(ax.s)) for v in T_], 1)) + np.asarray(dy, float)
        put = lambda kind, T_, dy, **k: st.sweep(kind, ax.p[on], ax.n[on], ax.s[on], np.stack([np.stack([np.broadcast_to(v, len(ax.s)) for v in T_], 1), Y(T_, dy)], -1)[on], **k)
        put("concrete", [el, el, gl - 0.05, gl], [0.0, 0.18, 0.18, 0.0], mask=np.zeros((i1 - i0 + 1, 4, 2)) + [0.3, 1])
        put("concrete", [gr, gr + 0.05, er, er], [0.0, 0.18, 0.18, 0.0], mask=np.zeros((i1 - i0 + 1, 4, 2)) + [0.3, 1])
        mk = np.array([[0.9, 1], [0.1, 1]])
        put("concrete", [el, el], [-E, 0.0], solid=True, mask=np.zeros((i1 - i0 + 1, 2, 2)) + mk)
        put("concrete", [er, er], [0.0, -E], solid=True, mask=np.zeros((i1 - i0 + 1, 2, 2)) + mk[::-1])
        put("concrete", [er, er - 1.5, er - 2.2, el + 2.2, el + 1.5, el], [-E, -E - 0.1, -D, -D, -E - 0.1, -E], solid=True, mask=np.zeros((i1 - i0 + 1, 6, 2)) + [0.4, 1])
        for i, fw in ((i0, False), (i1, True)):
            c = lambda t_, dy: (t_, float(ys(np.full((len(ax.s), 1), t_))[i, 0]) + dy)
            st.cap("concrete", ax.p[i], ax.n[i], [c(el[i], 0), c(er[i], 0), c(er[i], -E), c(er[i] - 1.5, -E - .1), c(er[i] - 2.2, -D), c(el[i] + 2.2, -D), c(el[i] + 1.5, -E - .1), c(el[i], -E)], fw)
            v = ax.s[i] + (0.5 if not fw else -0.5)
            self.abutment(st, ax, v, el[i] + 0.1, er[i] - 0.1, float(ys(np.stack([el, er], 1))[i].min()) - E, fw, wing=spec.get("wing", 4))
            self.across(st, "joint", ax, ys, min(max(ax.s[i], 0.3), ax.L - 0.3), al, ar)
        # railings on the edges, guard rails beside the lane
        for t_, hgt in ((el + 0.12, 1.0), (er - 0.12, 1.0)):
            k = np.arange(i0, i1 + 1)
            q = ax.p[k] + ax.n[k] * t_[k][:, None]
            y = ys(t_[:, None])[k, 0] + 0.18
            railing(st, np.stack([q[:, 0], y, q[:, 1]], 1), hgt, 2.0, [0.35, 0.68])
        for t_, g in ((gl, 1), (gr, -1)):
            self.guard(st, ax, ys, t_, i0, i1, g)
        self.skirt(st, ax, ys, al, ar, slice(i1, None))
        if i0 > 0:
            self.skirt(st, ax, ys, al, ar, slice(0, i0 + 1))
        # retaining wall beside the ramp where the ground falls away steeply
        for a, b, side in spec.get("walls", []):
            k = np.flatnonzero((ax.s >= a) & (ax.s <= b))
            t_ = (ar if side > 0 else al) + side * 0.45
            q = ax.p[k] + ax.n[k] * t_[k][:, None]
            ytop = ys(t_[:, None])[k, 0] + 0.15
            low = soft(np.min([self.G.at(*(q + ax.n[k] * side * v).T) for v in (2.6, 4.0, 5.5)], 0), 1) - 0.8
            self.wall(st, q, ax.n[k] * side, low, ytop, "concrete", back=0.45)
            railing(st, np.stack([q[:, 0], ytop, q[:, 1]], 1), 1.0, 2.0, [0.35, 0.68])
            self.low.append((LineString(q + ax.n[k] * side * 1.25).buffer(4.15, cap_style="flat"), low + 0.8, q))
        for ln in spec.get("lines", []):
            self.line(st, ax, ys, np.interp(ax.s, *zip(*ln["t"])), ln["from"], ln["to"], dash=ln.get("dash"))
        piers = []
        if spec.get("span"):
            for v in np.arange(s0 + spec["span"] * 0.9, s1 - spec["span"] * 0.4, spec["span"]):
                r = self.put_pier(ax, v, (1.6, 0.4), reach=spec["span"] * 0.45)
                if r is None:
                    self.warn.append(f"{sid}: no free place for the pier near {v:.0f} m")
                    continue
                v, moved = r
                p, n = ax.at(v)
                c = p + n * float(np.interp(v, ax.s, (el + er) / 2))
                y = float(np.interp(v, ax.s, ys(((el + er) / 2)[:, None])[:, 0])) - D
                g = float(self.G.at(*c))
                if y - g < 1.0:
                    continue
                st.box("concrete", c, n, (3.4, 0.7), g - 1, y - 0.12, mask=(0.6, 0.2))
                for q in (-1.1, 1.1):
                    st.box("bearing", c + n * q, n, (0.5, 0.5), y - 0.14, y + 0.02, solid=False)
                piers.append({"s": round(v, 1), "at": [round(float(c[0]), 1), round(float(c[1]), 1)], "movedFromRow": round(moved, 1)})
        for e_ in got:
            self.note_join(sid, ids, ax, e_, got, f["y"], f["fall"], al, ar, ys, add["ab".index(e_)])
        self.describe(sid, name, "road ramp", ids, ax, f, ys, el, er, s0, s1, D, piers=piers, conf={
            "pierPositions": ["guessed", f"rows of {spec.get('span')} m moved clear of carriageways; one photo shows wall-like piers"], "depth": ["estimated +-0.3 m", "photo; edge beam 0.55 m"],
            "guardRails": ["measured", "laser returns 1.05 m inside the edges, 0.4 m high"], "lanes": ["from the aerial photo", ""]})
        return ax, el, er, ys

    def guard(self, st, ax, ys, t, i0, i1, g):
        """Steel guard rail: W-shaped band on posts, top 0.75 m above the lane."""
        k = np.arange(i0, i1 + 1)
        T = np.stack([t + g * v for v in (0.02, 0.06, 0.02, 0.06, 0.02)], 1)
        Y = ys(np.stack([t] * 5, 1)) + np.array([0.44, 0.50, 0.595, 0.69, 0.75])
        pr = np.stack([T, Y], -1)[k]
        s = slice(i0, i1 + 1)
        for q in (pr, pr[:, ::-1]):
            st.sweep("galvanised", ax.p[s], ax.n[s], ax.s[s], q)
        wall = np.stack([np.stack([t, t], 1), ys(np.stack([t, t], 1)) + [0, 0.75]], -1)[k]
        for q in (wall, wall[:, ::-1]):
            st.sweep("galvanised", ax.p[s], ax.n[s], ax.s[s], q, only=True)
        for v in np.arange(ax.s[i0] + 0.5, ax.s[i1], 4.0):
            p, n = ax.at(v)
            c = p + n * float(np.interp(v, ax.s, t))
            y = float(np.interp(v, ax.s, ys(t[:, None])[:, 0]))
            st.box("galvanised", c, n, (0.06, 0.1), y - 0.05, y + 0.72, solid=False)

    def wall(self, st, q, out, y0, y1, kind, back=0.4, cope="concrete_light"):
        """Retaining wall: visible face along q, looking to `out`; coping on top reaching `back` behind it."""
        q, out = np.asarray(q, float), np.asarray(out, float)
        y0, y1 = np.broadcast_to(y0, len(q)).astype(float), np.broadcast_to(y1, len(q)).astype(float)
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
        for i in range(len(q) - 1):
            j = i + 1
            nn = out[i] + out[j]
            f = lambda k, d, y: [q[k][0] + out[k][0] * d, y, q[k][1] + out[k][1] * d]
            st.face(kind, [f(i, 0, y0[i]), f(j, 0, y0[j]), f(j, 0, y1[j]), f(i, 0, y1[i])], uv=[[y0[i], s[i]], [y0[j], s[j]], [y1[j], s[j]], [y1[i], s[i]]], normal=[nn[0], 0, nn[1]], solid=True, mask=0.4)
            st.face(cope, [f(i, 0.05, y1[i] - 0.14), f(j, 0.05, y1[j] - 0.14), f(j, 0.05, y1[j]), f(i, 0.05, y1[i])], normal=[nn[0], 0, nn[1]])
            st.face(cope, [f(i, 0.05, y1[i]), f(j, 0.05, y1[j]), f(j, -back, y1[j]), f(i, -back, y1[i])], normal=[0, 1, 0], solid=True)
            st.face(kind, [f(i, -back, y0[i]), f(j, -back, y0[j]), f(j, -back, y1[j]), f(i, -back, y1[i])], normal=[-nn[0], 0, -nn[1]], solid=True)

    # ================================================================ railway
    def rail_deck(self, sid, name, ids, track, span, z0, z1, supports, spur=False, depth=1.0):
        """Steel deck over Hildener Straße. span = offsets of the deck from the axis; the ends run parallel to the road (skew)."""
        st = self.store(sid)
        ax = Axis(self.chain([track], src=self.rails) if track in self.rails else self.siding(), 1.5)
        p0, p1 = ax.p[0], ax.p[-1]
        if p1[1] < p0[1]:  # always from north to south, however the map line is drawn
            p0, p1 = p1, p0
        d = (p1 - p0) / np.hypot(*(p1 - p0))
        n = np.array([-d[1], d[0]])
        k = -n[1] / d[1]
        base = lambda z: p0 + d * (z - p0[1]) / d[1]
        a, b = base(z0), base(z1)
        L = float(np.hypot(*(b - a)))
        A = Axis([a, b], 1.5)
        P = self.pts[self.pts[:, 3] == DECK]
        q = P[:, :2] - a
        t = q @ n
        s = q @ d - k * t
        m = (s > 0.3) & (s < L - 0.3) & (t > span[0]) & (t < span[1])
        t, s, y = t[m], s[m], P[m, 2]
        lo, hi = np.percentile(t, [0.5, 99.5])
        # cross section: median height per 0.5 m, joined to flat pieces where it steps by more than 0.4 m (platform)
        bins = np.arange(lo, hi, 0.5)
        med = np.array([np.median(y[np.abs(t - v - 0.25) < 0.3]) for v in bins])
        cut = [lo] + [float(bins[i + 1]) for i in np.flatnonzero(np.abs(np.diff(med)) > 0.4)] + [hi]
        slope = float(np.polyfit(s, y - np.interp(t, bins + 0.25, med), 1)[0])
        pieces = [(u, v, float(np.median(y[(t > u + 0.4) & (t < v - 0.4)])) - slope * L / 2) for u, v in zip(cut[:-1], cut[1:]) if v - u > 1.0]
        yb = lambda i, sv: pieces[i][2] + slope * sv
        nx, sx = A.n, A.s
        K = lambda T: A.p + d * k * T  # skewed line at offset T
        plate = depth * 0.6
        G = lambda T, sv: K(np.broadcast_to(T, len(A.s)))
        def sheet(kind, T0, Y0, T1, Y1, **o):
            """Quad strip between two skewed lines."""
            pa, pb = A.p + n * T0 + d * k * T0, A.p + n * T1 + d * k * T1
            for i in range(len(A.s) - 1):
                nn = np.cross([pb[i][0] - pa[i][0], Y1[i] - Y0[i], pb[i][1] - pa[i][1]], [d[0], slope, d[1]])
                st.face(kind, [[pa[i][0], Y0[i], pa[i][1]], [pb[i][0], Y1[i], pb[i][1]], [pb[i + 1][0], Y1[i + 1], pb[i + 1][1]], [pa[i + 1][0], Y0[i + 1], pa[i + 1][1]]], normal=nn,
                        uv=[[T0, sx[i]], [T0 + np.hypot(T1 - T0, Y1[i] - Y0[i]), sx[i]], [T0 + np.hypot(T1 - T0, Y1[i] - Y0[i]), sx[i + 1]], [T0, sx[i + 1]]], **o)
        low = min(p[2] for p in pieces) + slope * sx
        steel = "steel_red"
        for i, (u, v, _) in enumerate(pieces):
            Y = yb(i, sx)
            plat = Y[0] - low[0] > 0.5
            e0, e1 = (0.35 if i == 0 else 0.0), (0.35 if i == len(pieces) - 1 else 0.0)
            sheet("path_asphalt" if plat else "gravel_dark" if spur else "ballast", u + e0, Y, v - e1, Y, solid=True)
            if i:  # step between two pieces
                w = yb(i - 1, sx)
                sheet("concrete", u, np.minimum(w, Y) if w[0] < Y[0] else w, u, Y, solid=True)
            if i == 0:
                sheet(steel, u, low - depth, u, Y + 0.4, solid=True), sheet(steel, u, Y + 0.4, u + 0.35, Y + 0.4, solid=True), sheet(steel, u + 0.35, Y + 0.4, u + 0.35, Y, solid=True)
            if i == len(pieces) - 1:
                sheet(steel, v - 0.35, Y, v - 0.35, Y + 0.4, solid=True), sheet(steel, v - 0.35, Y + 0.4, v, Y + 0.4, solid=True), sheet(steel, v, Y + 0.4, v, low - depth, solid=True)
        # underside: plate and longitudinal girders; collision sees one flat underside
        sheet("steel_dark", hi - 0.05, low - plate, lo + 0.05, low - plate)
        cnt = max(2, int(round((hi - lo) / 1.7)) + 1)
        for v in np.linspace(lo + 0.12, hi - 0.12, cnt):
            sheet("steel_dark", v - 0.1, low - depth, v - 0.1, low - plate), sheet("steel_dark", v + 0.1, low - plate, v + 0.1, low - depth), sheet("steel_dark", v + 0.15, low - depth, v - 0.15, low - depth)
        pa, pb = lo, hi
        for i in (0,):
            c = [a + n * v + d * (k * v + w) for v, w in ((pa, 0), (pb, 0), (pb, L), (pa, L))]
            st.face(steel, [[c[0][0], low[0] - depth, c[0][1]], [c[1][0], low[0] - depth, c[1][1]], [c[2][0], low[-1] - depth, c[2][1]], [c[3][0], low[-1] - depth, c[3][1]]], normal=[0, -1, 0], only=True)
        for sv in np.arange(2.5, L - 1, 3.0):  # cross girders
            i = lambda T: a + n * T + d * (sv + k * T)
            y_ = float(np.interp(sv, sx, low))
            for off, sg in ((-0.08, -1), (0.08, 1)):
                e0_, e1_ = i(lo + .1) + d * off, i(hi - .1) + d * off
                st.face("steel_dark", [[e0_[0], y_ - plate, e0_[1]], [e1_[0], y_ - plate, e1_[1]], [e1_[0], y_ - depth + .1, e1_[1]], [e0_[0], y_ - depth + .1, e0_[1]]], normal=[d[0] * sg, 0, d[1] * sg])
        # railing with uprights on both outer edges
        for v, i in ((lo + 0.15, 0), (hi - 0.15, -1)):
            q_ = A.p + n * v + d * k * v
            railing(st, np.stack([q_[:, 0], yb(i % len(pieces), sx) + 0.4, q_[:, 1]], 1), 0.95, 1.8, [0.12, 0.5], kind=steel, infill=0.0 if spur else 0.3)
        # rows of steel columns on the walls beside the carriageway, abutments at the ends
        cols = []
        for z in supports:
            on_line = lambda v: foot_of(z, base, n, d, k, v)
            for v in np.linspace(lo + 0.5, hi - 0.5, max(2, int(round((hi - lo) / 2.4)) + 1)):
                c = on_line(v)
                away = -d if z is supports[0] else d
                while Point(*c).buffer(0.45).intersects(self.lanes) and np.hypot(*(c - on_line(v))) < 6:
                    c = c + away * 0.25
                sv = float((c - a) @ d - k * v)
                y_ = float(np.interp(sv, sx, low)) - depth
                g = float(self.G.at(*c))
                st.box(steel, c, n, (0.32, 0.32), g - 0.8, y_ + 0.02)
                cols.append([round(float(c[0]), 1), round(float(c[1]), 1)])
            e0_, e1_ = (on_line(v) for v in (lo, hi))
            y_ = float(np.interp((e0_ - a) @ d - k * lo, sx, low)) - depth
            w = (e1_ - e0_) / np.hypot(*(e1_ - e0_))
            st.box(steel, (e0_ + e1_) / 2, w, (float(np.hypot(*(e1_ - e0_))), 0.36), y_ - 0.02, y_ + 0.4)
        for z, sg in ((z0, -1), (z1, 1)):
            e0_, e1_ = (base(z) + n * v + d * k * v for v in (lo - 0.3, hi + 0.3))
            w = np.array([0.0, float(sg)])
            y_ = float(low[0 if sg < 0 else -1])
            foot = min(float(self.G.at(*(e - w * 1.5))) for e in (e0_, e1_, (e0_ + e1_) / 2)) - 1.0
            # bearing shelf below the deck, ballast wall behind it
            o = [e0_ - w * 0.9, e1_ - w * 0.9, e1_ + w * 0.1, e0_ + w * 0.1]
            st.prism("concrete", o, o, foot, y_ - depth, mask=(0.8, 0.2))
            o = [e0_, e1_, e1_ + w * 0.6, e0_ + w * 0.6]
            st.prism("concrete", o, o, foot, y_ - 0.03, mask=(0.5, 0.2))
        poly = Polygon([a + n * v + d * (k * v + w) for v, w in ((lo, 0), (hi, 0), (hi, L), (lo, L))])
        g_ = np.stack(np.meshgrid(np.linspace(lo + 0.3, hi - 0.3, 12), np.linspace(0, L, 24)), -1).reshape(-1, 2)
        xy = a + n * g_[:, :1] + d * (g_[:, 1:] + k * g_[:, :1])
        self.press.append((xy, np.interp(g_[:, 1], sx, low) - 0.1))
        res = y - np.array([next((c + slope * sv for u, v, c in pieces if u <= tv <= v), np.nan) for tv, sv in zip(t, s)])
        self.info.append({"id": sid, "name": name, "kind": "railway bridge" if not spur else "railway bridge (disused)", "mapIds": ids, "length": round(L, 1), "width": round(float(hi - lo), 2),
                          "deckHeight": {"profile": [[0.0, round(pieces[0][2], 2)], [round(L, 1), round(pieces[0][2] + slope * L, 2)]], "levels": [[round(u, 1), round(v, 1), round(c, 2)] for u, v, c in pieces], "scatter_cm": round(float(np.nanstd(res)) * 100, 1),
                                         "confidence": "measured", "source": f"{len(y)} laser points of class bridge, 2022"},
                          "thickness": {"value": depth, "confidence": "guessed +-0.3 m" if depth < 1 else "partly measured", "source": "chosen for a single track and at least 4.2 m over the lanes" if depth < 1 else "laser returns on a ledge at 44.3 m between two decks; photo"},
                          "columns": {"value": cols, "confidence": "from photos", "source": "two rows on the walls beside the carriageway as in the photo; spacing guessed"},
                          "outline": [[round(float(x), 1), round(float(z), 1)] for x, z in poly.exterior.coords[:-1]], "clearances": []})
        self.profiles[sid] = (s, y, t, None)
        return poly

    def siding(self):
        return np.array([[796.2, -880.0], [805.1, -864.4], [807.4, -860.5], [833.0, -816.3]])

    def track(self, st, way):
        """Ballast, sleepers and rails between the ends the roads bake left open; height from the laser points."""
        c, add = self.extend(self.chain([way], src=self.rails), src=self.rails)
        ax = Axis(c, 2.0)
        f = fit_surface(ax, self.pts, [DECK, GROUND], -1.3, 1.3)
        w = np.maximum(np.clip(1 - ax.s / 4, 0, 1), np.clip(1 - (ax.L - ax.s) / 4, 0, 1))
        y = f["y"] * (1 - w) + (self.G.at(*ax.p.T) + 0.03) * w
        T = np.stack([np.full(len(ax.s), v) for v in (-1.75, -1.45, 1.45, 1.75)], 1)
        Y = y[:, None] + np.array([-0.35, 0, 0, -0.35])
        st.sweep("ballast", ax.p, ax.n, ax.s, np.stack([T, Y], -1), solid=True)
        for c in (-0.7525, 0.7525):
            T = np.stack([np.full(len(ax.s), c + v) for v in (-0.036, -0.034, 0.034, 0.036)], 1)
            st.sweep("rail", ax.p, ax.n, ax.s, np.stack([T, y[:, None] + np.array([0, 0.17, 0.17, 0])], -1))
        for v in np.arange(0.3, ax.L, 0.6):
            p, n = ax.at(v)
            d = np.array([n[1], -n[0]])
            yy = float(np.interp(v, ax.s, y)) + 0.025
            st.face("sleeper", [[*(p + n * i * 1.3 + d * j * 0.13)][:1] + [yy] + [*(p + n * i * 1.3 + d * j * 0.13)][1:] for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], normal=[0, 1, 0])
        self.press.append((ax.p, y))
        for e, i in (("a", 0), ("b", -1)):
            self.joins.append({"structure": "track", "ways": [way], "end": e, "at": [round(float(v), 2) for v in ax.p[i]], "beyondMapEnd_m": add[0 if e == "a" else 1], "laserAboveRoad_cm": round(float(f["y"][i] - self.G.at(*ax.p[i]) - 0.03) * 100, 1), "stepBuilt_cm": 0.0, "partner": "ballast 3 cm above the terrain (by construction)"})

    def brook_deck(self, sid, name, ids, box_, depth=0.8, rail=True, surface="ballast"):
        """Flat railway deck over the Itter: outline and height from the bridge points."""
        st = self.store(sid)
        x0, x1, z0, z1 = box_
        P = self.pts[(self.pts[:, 3] == DECK)]
        P = P[(P[:, 0] > x0) & (P[:, 0] < x1) & (P[:, 1] > z0) & (P[:, 1] < z1)]
        g = MultiPoint(P[:, :2]).convex_hull.minimum_rotated_rectangle if surface != "ballast" else MultiPoint(P[:, :2]).convex_hull.simplify(0.8)
        A = np.c_[np.ones(len(P)), P[:, 0] - x0, P[:, 1] - z0]
        c = np.linalg.lstsq(A, P[:, 2], rcond=None)[0]
        yf = lambda x, z: c[0] + c[1] * (np.asarray(x) - x0) + c[2] * (np.asarray(z) - z0)
        st.polygon("gravel_dark" if surface != "ballast" else "ballast", g, yf, solid=True)
        st.polygon("concrete", g, lambda x, z: yf(x, z) - depth, up=False, solid=True, cell=6.0)
        r = np.asarray(g.exterior.coords)[::(-1 if g.exterior.is_ccw else 1)]
        mid = np.asarray(g.centroid.coords[0])
        for a, b in zip(r[:-1], r[1:]):
            l = np.hypot(*(b - a))
            if l < 0.3:
                continue
            nn = np.array([-(b - a)[1], (b - a)[0]]) / l
            nn = nn if nn @ ((a + b) / 2 - mid) > 0 else -nn
            ya, yb = float(yf(*a)), float(yf(*b))
            st.face("concrete", [[a[0], ya - depth, a[1]], [b[0], yb - depth, b[1]], [b[0], yb + 0.25, b[1]], [a[0], ya + 0.25, a[1]]], normal=[nn[0], 0, nn[1]], solid=True, mask=0.5)
            across_brook = abs((b - a)[1]) / l > 0.55  # edges that cross the water carry the railing
            if across_brook:
                i = nn * 0.3
                st.face("concrete_light", [[a[0], ya + .25, a[1]], [b[0], yb + .25, b[1]], [b[0] - i[0], yb + .25, b[1] - i[1]], [a[0] - i[0], ya + .25, a[1] - i[1]]], normal=[0, 1, 0])
                st.face("concrete", [[a[0] - i[0], ya, a[1] - i[1]], [b[0] - i[0], yb, b[1] - i[1]], [b[0] - i[0], yb + .25, b[1] - i[1]], [a[0] - i[0], ya + .25, a[1] - i[1]]], normal=[-nn[0], 0, -nn[1]])
                q = np.linspace(a, b, 5) - nn * 0.15
                railing(st, np.c_[q[:, 0], yf(*q.T) + 0.25, q[:, 1]], 1.0, 2.0, [0.5])
            else:  # abutment
                gmin = float(np.min(self.G.at(*np.linspace(a, b, 7).T))) - 1.2
                o = [a, b, b - nn * 0.6, a - nn * 0.6]
                st.prism("concrete", o, o, gmin, min(ya, yb) - depth + 0.02, mask=(0.8, 0.2))
        q = np.stack(np.meshgrid(np.arange(x0, x1, 0.7), np.arange(z0, z1, 0.7)), -1).reshape(-1, 2)
        q = q[shapely.contains_xy(g, q[:, 0], q[:, 1])]
        self.press.append((q, yf(*q.T)))
        self.info.append({"id": sid, "name": name, "kind": "railway bridge over the brook", "mapIds": ids, "length": round(float(z1 - z0), 1), "width": round(float(g.area / max(np.ptp(r[:, 1]), 1)), 1),
                          "deckHeight": {"mean": round(float(P[:, 2].mean()), 2), "scatter_cm": round(float(np.std(P[:, 2] - A @ c)) * 100, 1), "confidence": "measured", "source": f"{len(P)} laser points"},
                          "thickness": {"value": depth, "confidence": "guessed", "source": "no view of the underside"}, "outline": [[round(float(x), 1), round(float(z), 1)] for x, z in r[:-1]], "clearances": []})
        return g

    # ================================================================ small bridges
    def small(self, sid, name, ids, src_line, edges, parapet, depth, surface, kind="footbridge", classes=(DECK,), wings=None, road=None, step=1.0, rail_h=1.0, deck=None):
        """Short bridge along a map line: deck height and edges from laser points, slab, parapets, abutments."""
        st = self.store(sid)
        c, add = self.extend(src_line) if ids[0] != "w36594410" else (src_line, [0, 0])
        ax = Axis(c, step)
        if deck:
            deck = (deck[0] + add[0], deck[1] + add[0])
        measured = True
        if edges is None:
            s, t = ax.st(self.pts[self.pts[:, 3] == DECK, :2])
            ok = np.isfinite(s) & (np.abs(t) < 12)
            if ok.sum() < 60:
                measured = False
                lo = hi = None
            else:
                lo, hi = (float(v) for v in np.percentile(t[ok], [1.5, 98.5]))
        else:
            lo, hi = edges
        f = fit_surface(ax, self.pts, list(classes) + [GROUND], lo, hi, window=2.0, sigma=1.5) if measured else None
        if f is None or not np.isfinite(f["y"]).all() or f["n"].max() < 12:
            measured = False
            ya, yb = (float(self.G.at(*ax.p[i])) + LEVEL for i in (0, -1))
            f = dict(y=np.linspace(ya, yb, len(ax.s)), fall=np.zeros(len(ax.s)), sd=np.zeros(len(ax.s)), n=np.zeros(len(ax.s)))
        ys, got = self.blend(ax, f["y"], f["fall"], "ab", reach=3.5, most=99.0 if road else 2.2)
        # structure = where the deck class is, else the middle of the way
        s, t = ax.st(self.pts[self.pts[:, 3] == DECK, :2])
        s = s[np.isfinite(s) & (t > lo) & (t < hi)]
        s0, s1 = (max(0.0, float(np.percentile(s, 0.5))), min(ax.L, float(np.percentile(s, 99.5)))) if len(s) > 40 else (0.12 * ax.L, 0.88 * ax.L)
        if deck:
            s0, s1 = deck
        i0, i1 = int(np.floor(np.interp(s0, ax.s, np.arange(len(ax.s))))), int(np.ceil(np.interp(s1, ax.s, np.arange(len(ax.s)))))
        on = slice(i0, i1 + 1)
        self.raise_ground(ax, ys, np.full(len(ax.s), lo - 0.3), np.full(len(ax.s), hi + 0.3), s1, s0)
        N = len(ax.s)
        full = lambda v: np.full(N, float(v))
        if road:  # carriageway with kerbs and pavements, same widths as the road on both sides
            (ra, _), (rb, _) = got["a"], got["b"]
            w = ax.s / ax.L
            al, ar = ra[0] * (1 - w) + rb[0] * w, ra[-1] * (1 - w) + rb[-1] * w
            al, ar = np.maximum(al, lo + 1.3), np.minimum(ar, hi - 1.3)
            self.surface(st, "road_asphalt", ax, ys, al + 0.3, ar - 0.3)
            H = 0.10
            for e, g in ((al, -1), (ar, 1)):
                T = np.stack([e - g * 0.3, e], 1)
                pr = np.stack([T, ys(T)], -1)
                st.sweep("gutter_concrete", ax.p, ax.n, ax.s, pr if g > 0 else pr[:, ::-1], mask=np.zeros((N, 2, 2)) + [0.8, 1])
                T = np.stack([e, e + g * 0.02, e + g * 0.15], 1)
                pr = np.stack([T, ys(T) + np.array([0, H, H + 0.005])], -1)
                st.sweep("kerb", ax.p, ax.n, ax.s, pr if g > 0 else pr[:, ::-1], solid=True)
                edge = full(lo if g < 0 else hi)
                T = np.stack([e + g * 0.15, edge], 1)
                pr = np.stack([T, ys(T) + H + 0.005], -1)
                st.sweep("pave_slabs", ax.p, ax.n, ax.s, pr if g > 0 else pr[:, ::-1], solid=True)
            T = np.stack([al, ar], 1)
            st.sweep("road", ax.p, ax.n, ax.s, np.stack([T, ys(T) - 0.015], -1), only=True)
            q = ax.p[:, None] + ax.n[:, None] * np.linspace(lo, hi, 15)[None, :, None]
            self.press.append((q.reshape(-1, 2), ys(np.broadcast_to(np.linspace(lo, hi, 15), (N, 15))).ravel() - 0.01))
            top_l, top_r = H, H
        else:
            w = np.zeros(N)
            al, ar = full(lo), full(hi)
            for e_ in "ab":  # before and behind the bridge the path keeps the width of the path it joins
                rt, _ = got[e_]
                if len(rt) > 2:
                    d = np.clip((s0 - ax.s) / max(s0, 0.5), 0, 1) if e_ == "a" else np.clip((ax.s - s1) / max(ax.L - s1, 0.5), 0, 1)
                    al, ar = al * (1 - d) + rt[0] * d, ar * (1 - d) + rt[-1] * d
            self.surface(st, surface, ax, ys, al, ar, solid=True, dirt=(0.4, 0.4), coldrop=0.01 * np.ones(N), n=5)
            top_l = top_r = 0.0
        y = lambda t_, dy: ys(np.broadcast_to(np.asarray(t_, float), (N, len(t_)))) + np.asarray(dy, float)
        put = lambda kind_, t_, dy, **k: st.sweep(kind_, ax.p[on], ax.n[on], ax.s[on], np.stack([np.broadcast_to(np.asarray(t_, float), (N, len(t_))), y(t_, dy)], -1)[on], **k)
        body = "brick" if parapet == "brick" else "steel_dark" if parapet == "steel" else "wood" if surface == "path_wood" else "concrete"
        W = 0.42 if parapet == "brick" else 0.18
        put(body, [lo - W, lo - W], [-depth, top_l], solid=True, mask=np.zeros((i1 - i0 + 1, 2, 2)) + [[0.8, 1], [0.1, 1]])
        put(body, [hi + W, hi + W], [top_r, -depth], solid=True, mask=np.zeros((i1 - i0 + 1, 2, 2)) + [[0.1, 1], [0.8, 1]])
        if parapet == "brick" and depth > 1.0:  # shallow arch
            pass
        put(body if parapet != "brick" else "brick", [hi + W, lo - W], [-depth, -depth], solid=True)
        if W:
            put(body, [lo - W, lo], [top_l, top_l], solid=True), put(body, [hi, hi + W], [top_r, top_r], solid=True)
        for i, fw in ((i0, False), (i1, True)):
            Yi = lambda t_: float(ys(np.full((N, 1), float(t_)))[i, 0])
            st.cap(body, ax.p[i], ax.n[i], [(lo - W, Yi(lo)), (hi + W, Yi(hi)), (hi + W, Yi(hi) - depth), (lo - W, Yi(lo) - depth)], fw)
            self.abutment(st, ax, ax.s[i] + (0.3 if not fw else -0.3), lo - W, hi + W, min(Yi(lo), Yi(hi)) - depth + 0.02, fw, thick=0.5, wing=1.2, kind="brick" if parapet == "brick" else "concrete")
        lines = []
        for t_, g in ((lo, -1), (hi, 1)):
            k = np.arange(i0, i1 + 1)
            q = ax.p[k] + ax.n[k] * (t_ + g * W / 2)
            yy = ys(np.full((N, 1), t_))[k, 0] + (top_l if g < 0 else top_r)
            if wings:
                for e_, idx in ((-1, 0), (1, -1)):
                    d = np.array([ax.n[k[idx]][1], -ax.n[k[idx]][0]]) * e_ + ax.n[k[idx]] * g * 0.6
                    e = q[idx] + d / np.hypot(*d) * wings
                    ye = max(float(self.G.at(*e)), yy[idx] - 0.6)
                    q, yy = (np.r_[[e], q], np.r_[ye, yy]) if idx == 0 else (np.r_[q, [e]], np.r_[yy, ye])
            lines.append((q, yy, g))
        for q, yy, g in lines:
            if parapet == "brick":
                out = np.array([bl.miter(q)[i] * g for i in range(len(q))])
                self.wall(st, q + out * 0.21, out, yy - 0.05, yy + 0.92, "brick", back=0.42, cope="concrete_light")
            else:
                railing(st, np.c_[q[:, 0], yy, q[:, 1]], rail_h, 1.8, [0.1, rail_h * 0.55], kind={"white": "rail_white", "steel": "galvanised"}.get(parapet, "steel_rail"), infill=0.14 if parapet in ("white", "bars") else 0.0)
        for e_ in "ab":
            self.note_join(sid, ids, ax, e_, got, f["y"], f["fall"], al, ar, ys, add["ab".index(e_)])
        self.describe(sid, name, kind, ids, ax, f, ys, full(lo), full(hi), s0, s1, depth, measured=measured, conf={"depth": ["guessed", "no view of the underside"], "parapet": ["from the aerial photo" if parapet in ("white", "brick") else "guessed", ""]})
        return ax

    # ================================================================ walls along steps of the ground
    def clear_of_lanes(self, lines, gap=0.3):
        """The steps come from a 2 m grid and touch the carriageway in places: such points move back until the wall stands beside the kerb."""
        car = shapely.union_all([r["geom"].buffer(r["width"] / 2 + gap) for r in self.roads.values() if rc.is_car(r) and not r.get("bridge") and r["geom"].intersects(box(600, -900, 1000, -820))])
        out = []
        for c in lines:
            ax = Axis(c, 1.0, smooth=2.0)
            t = np.zeros(len(ax.s))
            for i in range(len(t)):
                while t[i] < 4 and car.contains(Point(ax.p[i] + ax.n[i] * t[i])):
                    t[i] += 0.1
            if t.max() >= 4:
                self.warn.append(f"wall near {ax.p[int(t.argmax())].round(1).tolist()} cannot be moved out of the lane")
                t[t >= 4] = 0
            t = np.array([t[max(0, i - 2):i + 3].max() for i in range(len(t))])
            out.append(ax.p + ax.n * t[:, None])
        return out

    def step_wall(self, sid, lines, kind, name, rail=True, lid=2.3, over=0.12, skip=None):
        """Retaining walls along lines (upper ground to the right). The 2 m grid makes a slope there: the wall stands at its foot, a lid covers the slope behind."""
        st = self.store(sid)
        total = 0
        for c in lines:
            ax = Axis(c, 2.0, smooth=2.0)
            lo = np.minimum(self.G.at(*(ax.p - ax.n * 0.6).T), self.G.at(*(ax.p - ax.n * 1.5).T))
            hi = np.maximum.reduce([self.G.at(*(ax.p + ax.n * v).T) for v in (2.2, 2.8, 3.4)])
            lo, hi = soft(lo, 1), soft(hi, 1)
            good = hi - lo > 0.7
            for i in range(len(ax.s) - 1):
                if skip is not None and (skip.contains(Point(ax.p[i])) or skip.contains(Point(ax.p[i + 1]))):
                    good[i] = False
            k0 = None
            for i in range(len(ax.s) + 1):
                ok = i < len(ax.s) and good[i]
                if ok and k0 is None:
                    k0 = i
                if not ok and k0 is not None:
                    if i - k0 >= 2:
                        k = np.arange(k0, i)
                        q, top = ax.p[k], hi[k] + over
                        self.wall(st, q, -ax.n[k], lo[k] - 0.8, top, kind, back=0.35)
                        T = np.stack([np.full(len(k), 0.35), np.full(len(k), lid)], 1)
                        Y = np.stack([top - 0.02, self.G.at(*(ax.p[k] + ax.n[k] * lid).T) + 0.004], 1)
                        st.sweep("path_paving", ax.p[k], ax.n[k], ax.s[k], np.stack([T, Y], -1), solid=True)
                        # the strip of slope in front of the wall goes down to its foot
                        self.low.append((LineString(q).buffer(2.05, cap_style="flat").intersection(ribbon(ax, -2.05, 0.9)), None, (q, lo[k])))
                        if rail:
                            r = q + ax.n[k] * 0.18
                            railing(st, np.c_[r[:, 0], top, r[:, 1]], 1.0, 2.0, [0.12, 0.55], infill=0.16)
                        total += float(ax.s[k[-1]] - ax.s[k0])
                    k0 = None
        self.info.append({"id": sid, "name": name, "kind": "retaining wall", "mapIds": [], "length": round(total), "width": 0.35, "height": {"confidence": "measured", "source": "terrain model on both sides"},
                          "line": {"confidence": "measured +-1 m", "source": "step in the 1 m terrain, on the 2 m grid of the game"}, "material": {"confidence": "from photos"}, "clearances": []})

    # ================================================================ station underpass
    def underpass(self):
        """Pedestrian underpass from the forecourt pit to the bus station, below the loop road, with its stairs and the round ramp."""
        sid = "station-underpass"
        st = self.store(sid)
        for w in self.world["roads"]:
            if w["id"] in ("w1105138449",):
                self.used.add(w["id"])
        T0 = self.G.at
        axis = np.array([[636.9, -959.9], [630.3, -972.4]])  # map: footway on level -1
        d = (axis[1] - axis[0]) / np.hypot(*(axis[1] - axis[0]))  # from the bus station up to the forecourt
        n = np.array([-d[1], d[0]])
        half = 3.4  # portal width between the state's pit walls: 6.9 m
        O = axis[0]
        W = lambda t, s: O + n * t + d * s
        # floor: bus station side measured, forecourt side from the laser points in the gap between the decks
        P = self.pts[self.pts[:, 3] == GROUND]
        near = lambda q, r: P[np.hypot(P[:, 0] - q[0], P[:, 1] - q[1]) < r, 2]
        f0 = near(W(0, -5), 2.5)
        fl0 = float(np.median(f0)) if len(f0) > 5 else float(T0(*W(0, -5)))
        g = P[(P[:, 0] > 622) & (P[:, 0] < 636) & (P[:, 1] > -982) & (P[:, 1] < -968)]
        fl1 = float(np.percentile(g[:, 2], 12)) if len(g) > 20 else 40.5
        # covered part: from the wall of the bus station to the pit. The state's pit outline begins at 9.5 m, inside the carriageway of the loop road:
        # the cover reaches as far as the built carriageway and 0.5 m more, then comes the railing (its line is 0.3 m before the pit, half its thickness 0.05 m)
        S0 = 1.0
        road = [g for g in shapely.get_parts(self.C.intersection(Polygon([W(-6.5, S0), W(6.5, S0), W(6.5, 14), W(-6.5, 14)])))
                if g.intersects(LineString([W(-half, 8.0), W(half, 8.0)]))]
        S1 = round(max(float((np.asarray(c) - O) @ d) for g in road for c in g.exterior.coords) + 0.85, 2)
        pit_end = 21.0
        floor = lambda s: np.interp(s, [-3, S0, S1], [fl0, fl0 + 0.05, fl1])
        y_floor = lambda x, z: floor((np.asarray(x) - O[0]) * d[0] + (np.asarray(z) - O[1]) * d[1]) + 0.01
        corridor = Polygon([W(-half, -2.5), W(half, -2.5), W(half, S1), W(-half, S1)])
        pit_mid = np.array([627.3, -976.5])
        pit = Point(*pit_mid).buffer(7.4, 24).union(Polygon([W(-half, S1 - 0.2), W(half, S1 - 0.2), W(half, 14), W(-half, 14)]))
        pit = pit.difference(Polygon([W(-20, S1), W(20, S1), W(20, -20), W(-20, -20)]))
        far = [pit_mid + 21 * np.array([np.cos(a), np.sin(a)]) for a in np.radians(np.arange(120, 330, 10))]  # forecourt level outside the funnel of the terrain model
        ground = float(np.median([T0(*q) for q in far]))
        # stairs: three flights as mapped (10 + 7, 17 and 16 steps), each cut out of the pit's edge
        flights = [("west", np.array([626.4, -971.2]), np.array([618.9, -968.2]), 3.0, 17), ("east", np.array([632.9, -973.5]), np.array([639.6, -976.5]), 3.0, 17), ("north", np.array([626.2, -981.0]), np.array([622.3, -988.4]), 4.0, 16)]
        boxes = []
        for nm, a, b, wd, cnt in flights:
            u = (b - a) / np.hypot(*(b - a))
            L = float(np.hypot(*(b - a)))
            r = np.array([-u[1], u[0]])
            boxes.append((nm, a, u, r, L, wd, cnt, Polygon([a - r * wd / 2, a + r * wd / 2, b + r * wd / 2, b - r * wd / 2])))
        stairs = shapely.union_all([v[-1] for v in boxes])
        plaza = Point(*pit_mid).buffer(5.6, 20).union(Polygon([W(-half, S1 - 0.1), W(half, S1 - 0.1), W(half, 17), W(-half, 17)])).difference(Polygon([W(-20, S1), W(20, S1), W(20, -20), W(-20, -20)]))
        plaza = plaza.difference(stairs.buffer(0.0))
        plaza = max(bl.polys(plaza), key=lambda v: v.area)
        hole = shapely.union_all([plaza, stairs]).buffer(0.05)
        hole = max(bl.polys(hole), key=lambda v: v.area)
        # floors
        st.polygon("path_paving", corridor.union(plaza), y_floor, solid=True, cell=4.0)
        for nm, a, u, r, L, wd, cnt, pl in boxes:
            ya, yb = float(y_floor(*a)), ground
            rise, run = (yb - ya) / cnt, L / cnt
            for k in range(cnt):
                e0, e1 = a + u * run * k, a + u * run * (k + 1)
                y0, y1 = ya + rise * k, ya + rise * (k + 1)
                V = lambda e, sg, y: [*(e + r * sg * wd / 2)][:1] + [y] + [*(e + r * sg * wd / 2)][1:]
                st.face("concrete", [V(e0, -1, y0), V(e0, 1, y0), V(e0, 1, y1), V(e0, -1, y1)], normal=[-u[0], 0, -u[1]], mask=0.5)
                st.face("pave_slabs", [V(e0, -1, y1), V(e0, 1, y1), V(e1, 1, y1), V(e1, -1, y1)], normal=[0, 1, 0])
            b = a + u * L
            V = lambda e, sg, y: [*(e + r * sg * wd / 2)][:1] + [y] + [*(e + r * sg * wd / 2)][1:]
            st.face("concrete", [V(a, -1, ya), V(a, 1, ya), V(b, 1, yb), V(b, -1, yb)], normal=[0, 1, 0], only=True)
            st.face("concrete", [V(b, -1, yb), V(b, 1, yb), V(b + u * 0.15, 1, yb), V(b + u * 0.15, -1, yb)], normal=[0, 1, 0], solid=True)  # closes the joint to the forecourt
            for sg in (-1, 1):  # side walls of the flight, with a hand rail
                q = np.array([a + r * sg * wd / 2, b + r * sg * wd / 2])
                qq = np.linspace(q[0], q[1], 9)
                yy = np.linspace(ya, yb, 9)
                self.fill_wall(st, qq, -r * sg, yy - 0.3, np.full(9, ground), "brick")
                railing(st, np.c_[qq[:, 0] - r[0] * sg * 0.12, yy, qq[:, 1] - r[1] * sg * 0.12], 0.95, 3.0, [], kind="steel_rail")
        # brick walls around the plaza where no stair opens
        ring = np.asarray(LineString(np.asarray(plaza.exterior.coords)).segmentize(0.8).coords)
        cen = np.asarray(plaza.centroid.coords[0])
        open_ = stairs.buffer(0.25)
        for a, b in zip(ring[:-1], ring[1:]):
            m = (a + b) / 2
            if open_.contains(Point(*m)) or corridor.buffer(0.15).contains(Point(*m)):
                continue
            e = b - a
            nn = np.array([-e[1], e[0]]) / max(np.hypot(*e), 1e-9)
            nn = nn if plaza.contains(Point(*(m + nn * 0.05))) else -nn
            self.fill_wall(st, np.array([a, b]), nn, np.array([float(y_floor(*a)), float(y_floor(*b))]) - 0.3, np.full(2, ground), "brick")
        # corridor: brick walls, concrete ceiling, portals
        top = ground
        soffit = min(fl0, fl1) + 2.75
        roof = lambda s: np.minimum(T0(*W(0, s)), top) if False else top
        soffit = min(max(fl0, fl1) + 2.6, top - 0.35)
        for sg in (-1, 1):
            q = np.array([W(half * sg, s) for s in np.linspace(-2.5, S1, 7)])
            ss = np.linspace(-2.5, S1, 7)
            up_ = np.where(ss < S0, T0(*(q + n * sg * 0.8).T), soffit + 0.02)
            k = ss >= S0 - 1e-6
            k[np.argmax(k) - 1] = True
            self.fill_wall(st, np.array([W(half * sg, s) for s in np.linspace(S0, S1, 5)]), -n * sg, floor(np.linspace(S0, S1, 5)) - 0.3, np.full(5, soffit + 0.02), "brick")
        roofp = Polygon([W(-half, S0), W(half, S0), W(half, S1), W(-half, S1)])
        st.polygon("concrete", roofp, lambda x, z: np.full(np.shape(x), soffit), up=False, solid=True, cell=3.0)
        for s, sg, ytop in ((S1, 1, ground), (S0, -1, float(T0(*W(0, 4.5))))):  # portal beams
            a, b = W(-half, s), W(half, s)
            st.face("concrete_light", [[a[0], soffit, a[1]], [b[0], soffit, b[1]], [b[0], ytop + 0.02, b[1]], [a[0], ytop + 0.02, a[1]]], normal=[d[0] * sg, 0, d[1] * sg], solid=True, mask=0.6)
        # lid: the ground over the walls and the corridor keeps its old height although the grid below is lowered
        lowered = shapely.union_all([corridor.intersection(Polygon([W(-9, S0 - 3.5), W(9, S0 - 3.5), W(9, 30), W(-9, 30)])), hole])
        j, i, x, z = self.G.grid(lowered.buffer(2.9))
        near_ = np.array([floor(np.clip((np.array([a, b]) - O) @ d, -3, S1)) for a, b in zip(x, z)]) if len(x) else np.zeros(0)
        for a, b, y in zip(x, z, near_):
            pt = Point(a, b)
            v = min([ (ground - float(y_floor(*fa))) * np.clip((np.array([a, b]) - fa) @ u / L, 0, 1) + float(y_floor(*fa)) for _, fa, u, r, L, wd, _, pl in boxes if pl.buffer(3.0).contains(pt)] or [y])
            self.G.now.h[int(round((b + 1000) / 2)), int(round(a / 2))] = min(self.G.now.h[int(round((b + 1000) / 2)), int(round(a / 2))], (y if plaza.buffer(3.0).contains(pt) or corridor.buffer(3.0).contains(pt) else v) - 0.12)
        # the lid reaches as far as triangles were pulled down, and mends the funnel the terrain model makes of the pit
        jj, ii = np.nonzero(np.abs(self.G.now.h - self.G.old) > 0.01)
        cells = shapely.union_all([box(q * 2 - 2, p * 2 - 1002, q * 2 + 2, p * 2 - 998) for p, q in zip(jj, ii)])
        gx = np.arange(596, 660, 1.0)
        gz = np.arange(-999.5, -950, 1.0)
        X, Z = np.meshgrid(gx, gz)
        sunk = (T0(X.ravel(), Z.ravel()) < ground + 0.01)
        funnel = shapely.union_all([box(a - 0.8, c - 0.8, a + 0.8, c + 0.8) for a, c in zip(X.ravel()[sunk], Z.ravel()[sunk])]).intersection(Point(*pit_mid).buffer(24)).buffer(0.6)
        basin = Polygon([W(-40, S0), W(40, S0), W(40, -40), W(-40, -40)])
        lid = cells.intersection(Point(*pit_mid).buffer(20)).union(funnel).difference(hole).difference(basin).intersection(box(0, -1000, 1000, 0))
        lid = max(bl.polys(lid), key=lambda v: v.area)
        rim = lid.exterior.difference(hole.buffer(2.5)).difference(basin.buffer(1.5))  # outer edge: runs down to the real ground within 5 m

        def y_lid(x, z):
            w = np.clip(shapely.distance(rim, shapely.points(np.asarray(x, float), np.asarray(z, float))) / 5.0, 0, 1)
            t = T0(x, z)
            return t + (np.maximum(t, ground) - t) * w + 0.02
        road_ = lid.intersection(self.C)
        st.polygon("path_paving", lid.difference(self.C), y_lid, solid=True, cell=2.0)
        st.polygon("road_asphalt", road_, lambda x, z: y_lid(x, z) + 0.01, solid=True, cell=2.0)
        self.hide_roads = [corridor.buffer(0.3).union(hole.buffer(0.3))]
        # wing walls beside the mouth to the bus station hold the ground above
        for sg in (-1, 1):
            j, i, x, z = self.G.grid(Polygon([W(sg * half, S0 - 4), W(sg * (half + 7), S0 - 4), W(sg * (half + 7), S0 + 0.5), W(sg * half, S0 + 0.5)]).buffer(0.6))
            self.G.now.h[j, i] = np.minimum(self.G.now.h[j, i], fl0)  # level ground in front of the wing
            r = np.array([W(sg * (half + 6.6), v) for v in np.arange(S0, S0 - 5.1, -0.5)])  # return wall towards the wall of the bus station
            yr = T0(*(r + n * sg * 1.2).T)
            if (yr > fl0 + 0.4).any():
                self.wall(st, r, np.repeat([-n * sg], len(r), 0), np.full(len(r), fl0 - 0.8), np.maximum(yr, fl0) + 0.08, "brick", back=0.35)
                st.polygon("path_paving", Polygon([r[0], r[-1], r[-1] + n * sg * 2.6, r[0] + n * sg * 2.6]), lambda x, z: T0(x, z) + 0.05, solid=True)
            q = np.array([W(sg * v, S0) for v in np.arange(half, half + 7.1, 0.5)])
            yt = np.maximum(T0(*(q + d * 0.3).T), ground) + 0.05
            low = self.G.now.at(*(q - d * 0.3).T)
            self.wall(st, q, np.repeat([-d], len(q), 0), low - 0.6, np.maximum(yt, low), "brick", back=0.35)
            railing(st, np.c_[q[:, 0] + d[0] * 0.18, yt, q[:, 1] + d[1] * 0.18], 1.0, 2.0, [0.12, 0.55], infill=0.16)
        # railing around the pit, open at the stair heads and on the corridor side it stands on the portal beam
        rr = np.asarray(LineString(np.asarray(hole.buffer(0.15).exterior.coords)).segmentize(1.0).coords)
        heads = shapely.union_all([LineString([a + u * L - r * wd / 2, a + u * L + r * wd / 2]).buffer(0.5) for _, a, u, r, L, wd, _, _ in boxes])
        run = []
        for q in rr:
            if heads.contains(Point(*q)):
                if len(run) > 1:
                    railing(st, np.array([[v[0], ground + 0.02, v[1]] for v in run]), 1.0, 1.9, [0.12, 0.55], infill=0.14)
                run = []
            else:
                run.append(q)
        if len(run) > 1:
            railing(st, np.array([[v[0], ground + 0.02, v[1]] for v in run]), 1.0, 1.9, [0.12, 0.55], infill=0.14)
        a, b = W(-half, S0 + 0.2), W(half, S0 + 0.2)
        ytop = float(T0(*W(0, 4.5)))
        self.portal = Polygon([W(-half, -4), W(half, -4), W(half, 2.5), W(-half, 2.5)])
        self.pit_area = Point(*pit_mid).buffer(16)
        self.info.append({"id": sid, "name": "Fußgängerunterführung Bahnhofsvorplatz - Busbahnhof", "kind": "pedestrian underpass", "mapIds": ["w1105138449", "w1225597923", "w1225597925", "w1225597926", "w1225597927", "w1225597928", "w1225597929"],
                          "length": round(S1 - S0, 1), "width": 2 * half, "floor": {"value": [round(fl0, 2), round(fl1, 2)], "confidence": "measured", "source": "laser ground points at both mouths; between them a straight line"},
                          "ceiling": {"value": round(soffit, 2), "confidence": "guessed", "source": "photo: about 2.7 m"}, "stairs": {"confidence": "position and step counts mapped; pit walls from the state's outline; pit floor and north stairs from the laser strip between the decks; widths +-0.5 m"},
                          "note": "the terrain model turns the pit into a funnel about 40 m wide; the forecourt and loop road are rebuilt level at %.2f m over it" % ground, "missing": "the round wheelchair ramp and the planted terraces around the pit are not built; the station's own tunnel to the platforms lies north of z = -1000, outside the tiles", "headroom": {"value": round(soffit - max(fl0 + 0.05, fl1) - 0.01, 2), "limit": 2.5}, "clearances": []})
        print("underpass floor", fl0, fl1, "forecourt", ground, "ceiling", soffit)

    def fill_wall(self, st, q, out, y0, y1, kind):
        """Plain wall face (no coping) that may slope at its foot."""
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(q, axis=0).T))])
        for i in range(len(q) - 1):
            j = i + 1
            if y1[i] - y0[i] < 0.02 and y1[j] - y0[j] < 0.02:
                continue
            st.face(kind, [[q[i][0], y0[i], q[i][1]], [q[j][0], y0[j], q[j][1]], [q[j][0], y1[j], q[j][1]], [q[i][0], y1[i], q[i][1]]], uv=[[y0[i], s[i]], [y0[j], s[j]], [y1[j], s[j]], [y1[i], s[i]]], normal=[out[0], 0, out[1]], solid=True, mask=0.3)

    # ================================================================ passages through houses
    def passage(self, sid, way, width, height, name, surface="path_paving", meets=()):
        """Drive or path through a house: lining (floor, walls, ceiling) and the volume to cut out of the house."""
        r = self.roads[way]
        self.used.add(way)
        c = np.asarray(r["geom"].coords)
        g = LineString(c)
        houses = [Polygon(rc.pairs(b["ring"])).buffer(0) for b in self.world["buildings"] if b["fn"].startswith("31001") and Polygon(rc.pairs(b["ring"])).buffer(0).distance(g) < 0.1]
        solid = shapely.union_all(houses) if houses else Polygon()
        inside = g.intersection(solid.buffer(0.05))
        st = self.store(sid)
        ax = Axis(c, 1.0)
        y = self.G.at(*ax.p.T) + LEVEL
        ys = lambda T: np.stack([self.G.at(*(ax.p + ax.n * np.asarray(T)[:, k:k + 1]).T) + LEVEL + 0.004 for k in range(np.shape(T)[1])], 1)
        N = len(ax.s)
        lo, hi = np.full(N, -width / 2), np.full(N, width / 2)
        self.surface(st, surface, ax, ys, lo, hi, n=5)
        ids = sorted({b["id"] for b in self.world["buildings"] if b["fn"].startswith("31001") and Polygon(rc.pairs(b["ring"])).buffer(0).distance(g) < 0.1})
        if not inside.is_empty and inside.length > 0.5:
            ss = [g.project(Point(q)) for part in shapely.get_parts(inside) for q in part.coords]
            a, b = max(0, min(ss)), min(g.length, max(ss))
            k = np.unique(np.concatenate([[a], ax.s[(ax.s > a) & (ax.s < b)], [b]] + ([np.arange(a, b, 0.2)] if meets else [])))
            p, n = ax.at(k)
            yf = np.interp(k, ax.s, y)
            top = float(yf.max()) + height
            H = width / 2
            pr = lambda t0, y0, t1, y1: np.stack([np.stack([np.full(len(k), t0), y0], -1), np.stack([np.full(len(k), t1), y1], -1)], 1)
            tp = np.full(len(k), top)
            other = shapely.union_all([self.roads[w]["geom"].buffer(v / 2, cap_style="square") for w, v in meets]) if meets else Polygon()
            for sg in (-1, 1):  # side walls, open where another passage joins
                m = (p[:-1] + p[1:]) / 2 + (n[:-1] + n[1:]) / 2 * sg * H
                free = ~shapely.contains_xy(other, m[:, 0], m[:, 1])
                for u, v in rc_runs(free):
                    w = slice(u, v + 1)
                    P_ = pr(-H, tp, -H, yf - 0.3) if sg < 0 else pr(H, yf - 0.3, H, tp)
                    st.sweep("render_wall", p[w], n[w], k[w], P_[w], solid=True)
            st.sweep("render_wall", p, n, k, pr(-H, tp, H, tp)[:, ::-1] if False else pr(H, tp, -H, tp), solid=True)
            for i, sg in ((0, -1), (-1, 1)):  # frame around the opening
                f = np.array([n[i][1], -n[i][0]]) * sg
                base = p[i] + f * 0.03
                for t0, t1, y0, y1 in ((-H - 0.18, -H, yf[i] - 0.3, top + 0.18), (H, H + 0.18, yf[i] - 0.3, top + 0.18), (-H, H, top, top + 0.18)):
                    u, v = base + n[i] * t0, base + n[i] * t1
                    st.face("concrete_light", [[u[0], y0, u[1]], [v[0], y0, v[1]], [v[0], y1, v[1]], [u[0], y1, u[1]]], normal=[f[0], 0, f[1]])
            vs = [g.project(Point(q)) for q in c]
            cuts = [a] + [v for v in vs if a + 0.3 < v < b - 0.3] + [b]
            for i, (u, v) in enumerate(zip(cuts[:-1], cuts[1:])):  # one box per straight piece of the way
                (e0, e1), _ = ax.at([u, v])
                f = (e1 - e0) / np.hypot(*(e1 - e0)) * 0.6
                e0, e1 = e0 - f * (1 if i == 0 else 0.3), e1 + f * (1 if i == len(cuts) - 2 else 0.3)
                dd = e1 - e0
                self.carve.append({"structure": sid, "buildings": ids, "centre": [round(float(v), 3) for v in (e0 + e1) / 2], "along": [round(float(v), 5) for v in dd / np.hypot(*dd)],
                                   "half": [round(float(np.hypot(*dd)) / 2, 3), round(H, 3)], "y": [round(float(yf.min()) - 0.6, 2), round(top, 2)]})
        self.info.append({"id": sid, "name": name, "kind": "passage through a house", "mapIds": [way], "length": round(float(inside.length), 1), "width": width, "ceilingAboveFloor": height,
                          "confidence": "position mapped; width by class; height " + ("mapped (max. height 3.4 m)" if way == "w33532307" else "guessed"), "houses": ids, "clearances": []})

    # ================================================================ notes and checks
    def describe(self, sid, name, kind, ids, ax, f, ys, lo, hi, s0, s1, depth, piers=None, extra=None, conf=None, measured=True):
        i = np.unique(np.r_[np.searchsorted(ax.s, np.arange(0, ax.L, 5)), len(ax.s) - 1])
        i = i[i < len(ax.s)]
        y = ys(np.zeros((len(ax.s), 1)))[:, 0]
        on = (ax.s >= s0) & (ax.s <= s1)
        sd = f["sd"][on] if np.ndim(f["sd"]) else f["sd"]
        rec = {"id": sid, "name": name, "kind": kind, "mapIds": ids, "length": round(float(s1 - s0), 1), "lengthWithApproaches": round(float(ax.L), 1), "width": round(float(np.median((hi - lo)[on])), 2),
               "deckHeight": {"profile": [[round(float(ax.s[k]), 1), round(float(y[k]), 2)] for k in i], "crossFall_percent": round(float(np.median(f["fall"][on])) * 100, 1),
                              "scatter_cm": round(float(np.nanmedian(sd)) * 100, 1) if measured else None, "confidence": ("measured" if float(np.nanmedian(sd)) < 0.12 else "estimated (points scatter: railing, plants or water between them)") if measured else "guessed", "source": "airborne laser points (bridge and ground class), 2022, +-15 cm absolute" if measured else "terrain at both ends, straight between"},
               "thickness": {"value": depth}, "line": [[round(float(v), 2) for v in ax.p[k]] for k in i], "structureFromTo": [round(float(s0), 1), round(float(s1), 1)], "clearances": []}
        if piers is not None:
            rec["piers"] = piers
        rec["confidence"] = {k: {"level": v[0], "source": v[1]} for k, v in (conf or {}).items()}
        rec.update(extra or {})
        self.info.append(rec)
        self.profiles[sid] = (ax, y, s0, s1)

    def settle(self):
        """All terrain edits: ground raised behind bridge ends, strips in front of walls, then every road and deck top pressed free."""
        for g, ax, Y, t in self.up:
            j, i, x, z = self.G.grid(g.buffer(0.5))
            s, o = ax.st(np.c_[x, z])
            for a, b, sv, ov in zip(j, i, s, o):
                if np.isfinite(sv):
                    k = int(np.argmin(np.abs(ax.s - sv)))
                    y = float(np.interp(ov, t, Y[k])) - 0.07
                    if y > self.G.now.h[a, b] + 0.06:
                        self.G.now.h[a, b] = y
        for g, y, aux in self.low:
            if g.is_empty:
                continue
            j, i, x, z = self.G.grid(g)
            q, ref = (aux[0], aux[1]) if isinstance(aux, tuple) else (aux, np.asarray(y))
            for a, b, c, e in zip(j, i, x, z):
                k = int(np.argmin(np.hypot(q[:, 0] - c, q[:, 1] - e)))
                self.G.now.h[a, b] = min(self.G.now.h[a, b], float(ref[k]))
        for q, y in self.press:
            m = (q[:, 0] >= 0) & (q[:, 0] <= 1000) & (q[:, 1] >= -1000) & (q[:, 1] <= 0)
            left = self.G.press(q[m, 0], q[m, 1], y[m])
            if left:
                self.warn.append(f"{left} points of a surface stay under the ground")

    def clearances(self):
        """Free height under every structure, measured on the finished collision mesh above the edited ground."""
        under = []
        for r in self.roads.values():
            if r.get("bridge") or r.get("tunnel"):
                continue
            car = rc.is_car(r)
            under.append((r["id"], r.get("name") or r["class"], "road" if car else "path", r["geom"], max(r["width"] / 2 - 0.4, 0.5)))
        for r in self.rails.values():
            if not r.get("bridge"):
                under.append((r["id"], r["class"], "tram" if r["class"] in ("light_rail", "tram") else "rail", r["geom"], 1.3))
        for rec in self.info:
            st = self.S.get(rec["id"])
            if st is None or not st.col or rec["kind"].startswith(("passage", "retaining", "pedestrian")):
                continue
            tri = np.concatenate(st.col)
            flat = shapely.polygons(tri[:, :, [0, 2]])
            ok = shapely.area(flat) > 1e-3
            tri, flat = tri[ok], flat[ok]
            tree = shapely.STRtree(flat)
            hull = shapely.union_all(shapely.box(*np.array([flat_.bounds for flat_ in flat]).T)).buffer(0) if len(flat) < 4000 else shapely.union_all(flat.tolist()).buffer(0.01)
            shapely.prepare(hull)
            for wid, name, cls, g, half in under:
                if wid in self.cont and "ramp" in rec["kind"]:
                    continue
                h = g.intersection(hull)
                if h.is_empty or h.length < 0.5:
                    continue
                q = []
                for part in shapely.get_parts(h):
                    if part.length < 0.5:
                        continue
                    ss = np.arange(0.25, part.length, 0.5)
                    p, n = rc.points_normals(part, ss)
                    q += [p + n * v for v in (-half, 0, half)]
                q = np.concatenate(q)
                q = q[shapely.contains_xy(hull, q[:, 0], q[:, 1])]
                a, b = tree.query(shapely.points(q), predicate="within")
                if not len(a):
                    continue
                t = tri[b]
                e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
                nn = np.cross(e1, e2)
                y = t[:, 0, 1] - (nn[:, 0] * (q[a, 0] - t[:, 0, 0]) + nn[:, 2] * (q[a, 1] - t[:, 0, 2])) / np.where(np.abs(nn[:, 1]) < 1e-9, 1e-9, nn[:, 1])
                gnd = self.G.now.at(q[a, 0], q[a, 1])
                down = nn[:, 1] < 0
                over = down & (y - gnd > 0.8)
                if not over.any():
                    continue
                free = np.full(len(q), np.inf)
                np.minimum.at(free, a[over], (y - gnd)[over])
                lowq = q[int(np.argmin(free))]
                free = free[np.isfinite(free)]
                if len(free) < 3 or (cls == "rail" and rec["kind"].startswith("railway")):
                    continue
                need = {"road": 4.2, "path": 2.5, "tram": 4.2, "rail": 4.9}[cls]
                lowest = round(float(np.min(free)), 2)
                rec["clearances"].append({"below": wid, "name": name, "class": cls, "lowest": lowest, "at": [round(float(v), 1) for v in lowq], "median": round(float(np.median(free)), 2), "ok": bool(lowest >= need), "limit": need})

    def drive_check(self):
        """Drives along every road and path structure on the collision mesh and the edited ground, 4 m past both ends: steps, holes, things in the way."""
        tri = np.concatenate([t for st in self.S.values() for t in st.col])
        nn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        flat = np.abs(nn[:, 1]) > 1e-6
        tri, nn = tri[flat], nn[flat]
        tree = shapely.STRtree(shapely.polygons(tri[:, :, [0, 2]]))
        lines = {k: (v[0].p, v[1]) for k, v in self.profiles.items() if isinstance(v[0], Axis)}
        lines["station-underpass"] = (np.array([[639.0, -956.0], [630.3, -972.4], [627.0, -979.5], [621.8, -989.4]]), None)
        out = {}
        for sid, (p, top) in lines.items():
            a, b = p[0] - p[1], p[-1] - p[-2]
            ext = 0 if sid.startswith("flyover") else 4
            l = LineString(([p[0] + a / np.hypot(*a) * ext] if ext else []) + list(p) + [p[-1] + b / np.hypot(*b) * 4])
            ss = np.arange(0.1, l.length, 0.25)
            q, n = rc.points_normals(l, ss)
            worst, low, at, tight = 0.0, 99.0, None, None
            for off in ((0.0,) if sid in ("station-underpass",) or "bridge" in sid or "crossing" in sid else (-1.2, 0.0, 1.2)):
                x = q + n * off
                i, j = tree.query(shapely.points(x), predicate="within")
                y = tri[j, 0, 1] - (nn[j, 0] * (x[i, 0] - tri[j, 0, 0]) + nn[j, 2] * (x[i, 1] - tri[j, 0, 2])) / nn[j, 1]
                g = self.G.now.at(np.clip(x[:, 0], 0, 1000), np.clip(x[:, 1], -1000, 0))
                hits = defaultdict(list)
                for a_, b_ in zip(i, y):
                    hits[a_].append(float(b_))
                h = float(g[0]) if ext else float(top[0])
                for k in range(len(ss)):
                    c = [v for v in hits[k] + [float(g[k])] if v < h + 0.5]
                    new = max(c) if c else -9
                    if k and abs(new - h) > worst:
                        worst, at = abs(new - h), [round(float(v), 1) for v in x[k]] + [round(new, 2)]
                    above = [v - new for v in hits[k] if v > new + 0.5]
                    if above and min(above) < low:
                        low, tight = min(above), [round(float(v), 1) for v in x[k]] + [round(new, 2)]
                    h = new
            out[sid] = {"largestStep_cm": round(worst * 100, 1), "stepAt": at, "headroom_m": None if low > 90 else round(low, 2), "headroomAt": tight}
        return out

    # ================================================================ which way runs on which level, and is the lower one open?
    def sweep_way(self, tri, tree, houses, geom, half, tall):
        """Moves a body (middle line +-half, from 0.35 m to `tall` above its feet) along a way on whatever carries it: what it hits, and its largest jump per 25 cm."""
        best = None
        for g in (geom, shapely.reverse(geom)):
            ss = np.arange(0, g.length, 0.25)
            q, n = rc.points_normals(g, ss)
            q_ = np.clip(q, [0, -1000], [1000, 0])
            land = self.G.now.at(*q_.T)
            i, j = tree["flat"].query(shapely.points(q), predicate="within")
            t, nn = tri["flat"][j], tri["n"][j]
            y = t[:, 0, 1] - (nn[:, 0] * (q[i, 0] - t[:, 0, 0]) + nn[:, 2] * (q[i, 1] - t[:, 0, 2])) / nn[:, 1]
            on = defaultdict(list)
            for a, b in zip(i, y):
                on[a].append(float(b))
            feet, jump = np.zeros(len(ss)), 0.0
            starts = sorted({round(v, 2) for v in on[0] if v < land[0] + 0.7} | {round(v, 2) for k_, a_, v in zip(i, j, y) if k_ == 0 and tri["fof"][a_] == "station-underpass"} | {round(float(land[0]), 2)}) if on[0] else [float(land[0])]
            runs = []
            for h0 in starts:  # the start may be on a slab above lowered ground: every level that can be stood on is tried, the smoothest run counts
                h, worst = h0, 0.0
                for k in range(len(ss)):
                    new = max([v for v in on[k] if v < h + 0.35] + [float(land[k])])
                    worst, h = max(worst, abs(new - h)), new
                runs.append((worst, -h0))
            h = -min(runs)[1]
            for k in range(len(ss)):
                new = max([v for v in on[k] if v < h + 0.35] + [float(land[k])])
                jump, h = max(jump, abs(new - h)), new
                feet[k] = h
            hits = {}
            body = g.buffer(half, cap_style="flat")
            for k in tree["all"].query(body, predicate="intersects"):
                t = tri["all"][k]
                part = shapely.intersection(tree["all"].geometries[k], body)
                f = float(np.interp(g.project(part.centroid), ss, feet))
                v = np.cross(t[1] - t[0], t[2] - t[0])
                if abs(v[1]) > 0.7 * np.linalg.norm(v):  # a slope one can walk on is judged where it is touched, not by its highest corner
                    o = part.centroid
                    y = t[0, 1] - (v[0] * (o.x - t[0, 0]) + v[2] * (o.y - t[0, 2])) / v[1]
                    if y < f + 0.35:
                        continue
                c = clip_height(t, f + 0.35, f + tall)
                if len(c) > 1 and MultiPoint([(p[0], p[2]) for p in c]).convex_hull.intersects(body):
                    m = np.mean(c, 0)
                    hits.setdefault(tri["of"][k], [round(float(m[0]), 1), round(float(m[2]), 1), tri["of"][k], f"{min(p[1] for p in c) - f:.2f} m above the way"])
            for k in tree["houses"].query(body, predicate="intersects"):
                hits[houses[k][1]] = [round(float(v), 1) for v in houses[k][0].centroid.coords[0]] + ["building " + houses[k][1]]
            r = (len(hits), jump, list(hits.values()), feet, q, n)
            if best is None or r[:2] < best[:2]:
                best = r
        return best[2], round(best[1] * 100, 1), best[3], best[4], best[5]

    def settled_roads(self, tile):
        """collision.bin of the roads bake (pavements and kerbs) on the edited ground: without the underpass, and lowered where the ground was lowered."""
        raw = (bl.ROADS / tile / "collision.bin").read_bytes()
        nv, nt = np.frombuffer(raw, "<u4", 2)
        v = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3).astype(float)
        t = v[np.frombuffer(raw, "<u4", nt * 3, 8 + 12 * int(nv)).reshape(-1, 3)]
        if not len(t):
            return t
        flat = shapely.multipoints(t[:, :, [0, 2]])
        hide = shapely.union_all(self.hide_roads)
        t = t[~shapely.intersects(shapely.convex_hull(flat), hide)]
        x, z = np.clip(t[:, :, 0].ravel(), 0, 1000), np.clip(t[:, :, 2].ravel(), -1000, 0)
        drop = self.G.at(x, z) - self.G.now.at(x, z)
        drop[drop < SETTLE] = 0
        for j in self.joins:
            drop[np.hypot(x - j["at"][0], z - j["at"][1]) < JOIN_R] = 0
        t[:, :, 1] -= drop.reshape(-1, 3)
        return t

    def crossings(self):
        paved = np.concatenate([self.settled_roads(t) for t in rc.TILES])
        tri = {"all": np.concatenate([t for st in self.S.values() for t in st.col] + [paved]), "of": [sid for sid, st in self.S.items() for t in st.col for _ in range(len(t))] + ["pavement of the roads bake"] * len(paved)}
        nn = np.cross(tri["all"][:, 1] - tri["all"][:, 0], tri["all"][:, 2] - tri["all"][:, 0])
        flat = np.abs(nn[:, 1]) > 1e-6
        tri["flat"], tri["n"] = tri["all"][flat], nn[flat]
        tri["fof"] = [tri["of"][k] for k in np.flatnonzero(flat)]
        cut = {i for c in self.carve for i in c["buildings"]}
        houses = [(f, x["id"]) for x in self.world["buildings"] if x["id"] not in REPLACES and x["id"] not in cut and not x["fn"].startswith("51009_161") for f in [Polygon(rc.pairs(x["ring"])).buffer(0)] if f.area > 0.05]
        tree = {"all": shapely.STRtree([MultiPoint(t[:, [0, 2]]).convex_hull for t in tri["all"]]), "flat": shapely.STRtree(shapely.polygons(tri["flat"][:, :, [0, 2]])), "houses": shapely.STRtree([h[0] for h in houses])}
        ways = {**self.rails, **self.roads}
        rows = []
        TALL = {"road": 2.0, "path": 1.9, "tram": 3.6, "rail": 4.0}

        def open_lane(geom, half, tall=2.0):
            hit, jump, _, _, _ = self.sweep_way(tri, tree, houses, geom, half, tall)
            return hit, jump

        def width(geom, hull, tall):
            """Narrowest free width across the lower way under the deck: to the next wall, column or bank (0.6 m) on both sides, at most 15 m each."""
            best = None
            for part in shapely.get_parts(geom.intersection(hull)):
                if part.length < 0.5:
                    continue
                _, _, feet, q, n = self.sweep_way(tri, tree, houses, part, 0.3, tall)
                for a, m, f in list(zip(q, n, feet))[::4]:
                    free = []
                    for sg in (-1, 1):
                        ray = LineString([a, a + m * sg * 15])
                        d = 15.0
                        for k in tree["all"].query(ray, predicate="intersects"):
                            c = clip_height(tri["all"][k], f + 0.35, f + tall)
                            if len(c) > 1:
                                x = MultiPoint([(p[0], p[2]) for p in c]).convex_hull.buffer(0.01).intersection(ray)  # a thickness: slivers confuse the exact intersection
                                d = min(d, x.distance(Point(a))) if not x.is_empty else d
                        d = min([d] + [houses[k][0].intersection(ray).distance(Point(a)) for k in tree["houses"].query(ray, predicate="intersects")])
                        r = np.arange(0.25, 15, 0.25)
                        w = np.clip(a + m * sg * r[:, None], [0, -1000], [1000, 0])
                        land = self.G.now.at(*w.T) - f
                        i, j = tree["flat"].query(shapely.points(w), predicate="within")
                        held = np.zeros(len(w), bool)
                        held[i[np.abs(tri["flat"][j][:, :, 1].mean(1) - f) < 0.6]] = True
                        bank = np.flatnonzero((land > 0.6) | ((land < -0.6) & ~held))
                        free.append(min(d, float(r[bank[0]]) if len(bank) else 15.0))
                    if best is None or sum(free) < best:
                        best = sum(free)
            return best

        for rec in self.info:
            kind = rec["kind"]
            if "outline" in rec:
                hull = Polygon(rec["outline"])
            elif "structureFromTo" in rec:
                a, b = rec["structureFromTo"]
                hull = shapely.ops.substring(LineString(rec["line"]), a, b).buffer(rec["width"] / 2, cap_style="flat")
            elif kind.startswith(("passage", "pedestrian")):
                w = self.roads.get(rec["mapIds"][0]) or {"id": rec["mapIds"][0], "class": "footway", "name": "Fußgängerunterführung", "geom": LineString([(638.5, -957.0), (630.3, -972.4), (628.2, -977.0)])}
                car = rc.is_car(w)
                hit, jump = open_lane(w["geom"], 1.0 if car else 0.45)
                p = kind.startswith("passage")
                rows.append({"structure": rec["id"], "name": rec["name"], "above": {"ways": [] if p else ["w26066786"], "what": "house" if p else "loop road and forecourt", "level": 1 if p else 0},
                             "below": {"way": w["id"], "name": w.get("name") or w["class"], "class": "road" if car else "path", "level": 0 if p else -1},
                             "clearHeight": rec["ceilingAboveFloor"] if p else rec["headroom"]["value"], "clearWidth": rec["width"], "heightSource": rec.get("confidence") if p else "floor measured, ceiling guessed", "widthSource": "by class of the way" if p else "state's wall outline",
                             "openBelow": not hit, "blockedAt": hit, "groundJump_cm": None if not p else jump})
                continue
            else:
                continue
            up = [i for i in rec["mapIds"]]
            low = [c for c in rec["clearances"]]
            for c in low:
                w = ways[c["below"]]
                if w["id"] == "w1225597930":  # the round wheelchair ramp down into the pit: mapped, but not built
                    c["notBuilt"] = True
                    rows.append({"structure": rec["id"], "name": rec["name"], "above": {"ways": up, "what": kind, "level": 1}, "below": {"way": w["id"], "name": "Rollstuhlrampe der Unterführung", "class": "path", "level": 0},
                                 "clearHeight": c["lowest"], "clearWidth": None, "heightSource": "-", "widthSource": None, "openBelow": None, "blockedAt": [], "groundJump_cm": None, "note": "round ramp mapped but not built: use the stairs"})
                    continue
                near = w["geom"].intersection(hull.buffer(20))
                car = c["class"] == "road"
                hits, jump = [], 0.0
                for part in shapely.get_parts(near):
                    if part.length > 0.5:
                        x, j = open_lane(part, {"road": 1.0, "path": 0.45, "tram": 1.3, "rail": 1.5}[c["class"]], TALL[c["class"]])
                        hits, jump = hits + [v for v in x if v not in hits], max(jump, j)
                cw = width(w["geom"], hull, TALL[c["class"]])
                c["clearWidth"] = None if cw is None or cw < 0.9 else round(cw, 1)  # below 0.9 m: only the slanted end of a way touches a corner
                rows.append({"structure": rec["id"], "name": rec["name"], "above": {"ways": up, "what": kind, "level": 1}, "below": {"way": c["below"], "name": c["name"], "class": c["class"], "level": 0},
                             "clearHeight": c["lowest"], "clearWidth": c["clearWidth"], "heightSource": "deck top and ground measured by laser, beam depth estimated (+-0.3 m)", "widthSource": "between the built walls and columns (15 m seen to each side at most)",
                             "openBelow": not hits, "blockedAt": hits, "groundJump_cm": jump})
            if not low:  # over water or a dip
                q = np.stack(np.meshgrid(np.arange(hull.bounds[0], hull.bounds[2], 0.5), np.arange(hull.bounds[1], hull.bounds[3], 0.5)), -1).reshape(-1, 2)
                q = q[shapely.contains_xy(hull, q[:, 0], q[:, 1])]
                y = float(np.percentile(self.G.now.at(*q.T), 5))
                deck = rec["deckHeight"].get("mean") or float(np.median([v[1] for v in rec["deckHeight"]["profile"]]))
                name = next((v["name"] for v in self.world["water"] if v["geom"].distance(hull) < 3), None) if isinstance(self.world["water"], list) else None
                rows.append({"structure": rec["id"], "name": rec["name"], "above": {"ways": up, "what": kind, "level": 1}, "below": {"way": None, "name": name or "water", "class": "water", "level": 0},
                             "clearHeight": round(deck - rec["thickness"]["value"] - y, 2) if deck - rec["thickness"]["value"] - y > 0.5 else None, "clearWidth": None, "heightSource": "deck top and water or ground measured, slab depth guessed", "widthSource": None, "openBelow": True, "blockedAt": [], "groundJump_cm": None})
        # the owner's test: the whole of Hildener Strasse in the area, lane by lane
        test = []
        for r in self.roads.values():
            if r.get("name") == "Hildener Straße" and rc.is_car(r) and not r.get("bridge"):
                hit, jump = open_lane(r["geom"], 1.0)
                test.append({"way": r["id"], "length": round(r["geom"].length), "open": not hit, "blockedAt": hit, "groundJump_cm": jump})
        return rows, test

    def pier_check(self):
        n = 0
        for rec in self.info:
            for p in rec.get("piers", []) + [{"at": c, "r": 0.2} for c in rec.get("columns", {}).get("value", [])]:
                if Point(*p["at"]).buffer(p.get("r", 0.9)).intersects(self.lanes):
                    self.problems.append(f"{rec['id']}: pier at {p['at']} stands in a carriageway")
                n += 1
        return n


def build(b):
    D12 = (4.0, 8.0)
    b.flyover("flyover-southwest", "Hochstraße Münchener Straße, Fahrbahn Südwest", ["w8614299"], False, dict(
        reach=(-6.6, 8.6), strip=(0.9, 0.0), lines=[dict(t=0.1, dash=D12, first=10.0), dict(t=3.95), dict(t=-3.65)],
        drains=[8, 18, 28, 38, 53, 73, 93, 118, 140, 165, 193], drain_t=-3.9))
    b.flyover("flyover-northeast", "Hochstraße Münchener Straße, Fahrbahn Nordost", ["w253991258"], True, dict(
        reach=(-8.6, 6.4), strip=(1.2, 0.0), lines=[dict(t=0.15, dash=D12, first=10.0), dict(t=-3.7), dict(t=3.9)],
        drains=[5, 15, 25, 43, 65, 90, 115, 140, 165, 190], drain_t=-6.1))
    b.ramp("ramp-loop", "Rampe Bahnhofsschleife - Münchener Straße", ["w27035110"], True, dict(
        reach=(-4.8, 6.8), ground=(-3.0, 4.0), depth=1.15, span=17.0, walls=[(4, 43, 1)], wing=3,
        lines=[dict(t=[(0, 1.2), (30, 1.7), (50, 2.05), (119, 2.05)], **{"from": 2, "to": 118}), dict(t=[(0, -2.6), (119, -2.6)], **{"from": 2, "to": 118})]))
    b.ramp("ramp-hildener", "Rampe Hildener Straße - Münchener Straße", ["w27035178", "w27035171", "w259813465", "w259813464"], False, dict(
        reach=(-5.8, 6.4), ground=(-3.5, 4.3), depth=0.85, span=15.0, fill=True, lines=[dict(t=[(0, 3.4), (95, 3.4), (250, 3.6)], **{"from": 2, "to": 235})]))

    # railway over Hildener Straße: three separate decks
    cut_n, cut_s, basin = terrain_steps(b)
    cut_n, cut_s = b.clear_of_lanes(cut_n), b.clear_of_lanes(cut_s)
    off = lambda parts, dz: sorted([[float(q[0]), float(q[1]) + dz] for p in parts for q in p])
    walls = (off(cut_n, -0.75), off(cut_s, 0.75))  # columns stand on the walls, just behind their face
    b.rail_deck("rail-hildener-west", "Eisenbahnbrücke Hildener Straße (S-Bahn, Bahnsteig, Fernbahn)", ["w33530394", "w33530396", "w33530398"], "w33530394", (-22.5, 3.2), -879.0, -848.0, walls)
    b.rail_deck("rail-hildener-middle", "Eisenbahnbrücke Hildener Straße (Ferngleis Ost)", ["w8614303"], "w8614303", (-3.6, 3.6), -878.5, -844.5, walls, depth=0.85)
    b.rail_deck("rail-hildener-siding", "Alte Anschlussbahn über die Hildener Straße", ["w1499450703"], "siding", (-3.4, 3.4), -878.0, -843.8, walls, spur=True, depth=0.7)
    b.brook_deck("rail-itter-west", "Eisenbahnbrücke Itter (drei Gleise)", ["w33530394", "w33530396", "w33530398"], (774, 808.9, -832, -820.5))
    b.brook_deck("rail-itter-middle", "Eisenbahnbrücke Itter (Ferngleis Ost)", ["w8614303"], (808.4, 819, -832, -820.5))
    b.brook_deck("rail-itter-siding", "Alte Anschlussbahn über die Itter", ["w785910670", "w1499450703"], (821.5, 837, -836, -816), surface="gravel")
    for w in ("w33530394", "w33530396", "w33530398", "w8614303"):
        b.track(b.store("rail-tracks"), w)

    # small bridges
    g = lambda *ids: b.chain(list(ids))
    b.small("humperdinck", "Humperdinckstraße über die Itter", ["w111425887"], g("w111425887"), None, "bars", 0.7, "road_asphalt", "road bridge", road=True)
    b.small("itter-footbridge", "Fußgängerbrücke Itter am Schwimmbad", ["w821745542"], g("w821745542"), None, "bars", 0.45, "path_concrete")
    b.small("orangery-bridge", "Brücke an der Orangerie (Urdenbacher Allee)", ["w23980222"], g("w23980222"), (-1.95, 1.75), "brick", 0.9, "road_sett", "park bridge")
    b.small("garden-bridge", "Brücke am Küchengarten", ["w23979989"], g("w23979989"), (-2.2, 1.95), "brick", 0.9, "road_sett", "park bridge", deck=(1.0, 13.0))
    b.small("park-bridge-east", "Parkbrücke mit weißem Geländer", ["w23979984"], g("w23979984"), (-1.65, 1.65), "white", 0.45, "path_sett", wings=3.0, deck=(3.5, 16.5))
    b.small("park-bridge-weir", "Parkbrücke am Wehr", ["w23979722"], g("w23979722"), None, "white", 0.4, "path_concrete")
    b.small("weir-crossing", "Übergang am Wehr", ["w36594410"], g("w36594410"), (-2.2, 2.2), "steel", 0.25, "path_metal", classes=(20,), deck=(0.2, 4.1))
    b.small("wood-footbridge", "Holzsteg am Schlossgraben", ["w23994538"], g("w23994538"), (-0.9, 0.9), "steel", 0.3, "path_wood")
    b.small("palace-footbridge", "Steg am Schlossweiher", ["w241260102"], g("w241260102"), (-1.0, 1.0), "steel", 0.3, "path_gravel")

    b.underpass()

    # walls along the lowered carriageway of Hildener Straße and around the bus station: lines where the terrain steps
    b.step_wall("hildener-walls", cut_n + cut_s, "concrete", "Stützwände der abgesenkten Hildener Straße", skip=None)
    b.step_wall("bus-station-wall", basin, "brick", "Stützmauer um den Busbahnhof", skip=b.portal)

    b.passage("passage-am-gruenhof", "w33532307", 5.0, 3.6, "Durchfahrt Am Grünhof", "road_asphalt")
    b.passage("passage-am-gruenhof-foot", "w33532310", 2.6, 2.8, "Durchgang Am Grünhof", meets=[("w93228570", 2.2)])
    b.passage("passage-am-gruenhof-side", "w93228570", 2.2, 2.8, "Seitlicher Durchgang Am Grünhof", meets=[("w33532310", 2.6)])
    b.passage("passage-paulsmuehle", "w762736548", 3.0, 3.0, "Durchgang nahe Max-Schmeling-Straße")
    b.passage("passage-orangery", "w819059758", 3.2, 3.4, "Tordurchfahrt an der Orangerie", "road_sett")
    b.passage("passage-driveway", "w820298240", 3.4, 3.0, "Einfahrt Paulsmühle", "road_asphalt")
    b.passage("passage-school", "w1192110582", 3.0, 3.0, "Durchgang im Schulgebäude")


def foot_of(line, base, n, d, k, v):
    """Point at offset v of a skewed deck where it crosses a wall line [[x, z], ...]."""
    z = float(np.mean([q[1] for q in line]))
    for _ in range(6):
        c = base(z) + n * v + d * k * v
        z = float(np.interp(c[0], [q[0] for q in line], [q[1] for q in line]))
    return base(z) + n * v + d * k * v


def terrain_steps(b):
    """Lines along the steep steps beside Hildener Straße (carriageway 39.5 m, footways 41.8 m) and around the bus station."""
    T = b.G.at

    def trace(x0, x1, z_in, dirz, level):
        out = []
        for x in np.arange(x0, x1, 2.0):
            zz = z_in(x) + dirz * np.arange(0, 14, 0.25)
            y = T(np.full(len(zz), x), zz)
            hit = np.flatnonzero(y > level(x))
            if not len(hit):
                continue
            k = hit[0]
            while k > 0 and y[k] - y[k - 1] > 0.05:  # back to the foot of the slope
                k -= 1
            out.append((x, zz[k]))
        return out

    mid = lambda x: np.interp(x, [715, 760, 800, 840, 900, 1000], [-864, -864, -862, -860, -858, -856])
    lev = lambda x: float(T(x, mid(x))) + 1.0
    n = trace(736, 880, mid, -1, lev)
    s = trace(722, 880, mid, 1, lev)
    keep = lambda line: [np.array(p) for p in split(line) if len(p) > 5]

    def split(line, jump=1.8):
        full = [line[0]]
        for q in line[1:]:  # close short gaps where a path or a parked car hid the step
            g = q[0] - full[-1][0]
            if 2.1 < g <= 14 and abs(q[1] - full[-1][1]) < 3:
                full += [(x, float(np.interp(x, [full[-1][0], q[0]], [full[-1][1], q[1]]))) for x in np.arange(full[-1][0] + 2, q[0] - 0.1, 2.0)]
            full.append(q)
        line = full
        cur, res = [line[0]], []
        for q in line[1:]:
            if abs(q[1] - cur[-1][1]) > jump or q[0] - cur[-1][0] > 4.1:
                res.append(cur)
                cur = []
            cur.append(q)
        return res + [cur]

    # upper ground must lie to the RIGHT (south for a line running east is right)
    north = [p[::-1] for p in keep(n)] if n else []
    south = keep(s) if s else []
    # bus station: walk around its middle
    c = np.array([655.0, -925.0])
    ring = []
    for a in np.radians(np.arange(-215, 72, 2.0)):  # from the south-west corner over the north to the east side
        e = np.array([np.cos(a), np.sin(a)])
        r = np.arange(12, 62, 0.25)
        q = c + e * r[:, None]
        y = T(*q.T)
        hit = np.flatnonzero((y > 41.4) & (np.gradient(y, 0.25) > 0.35))
        if not len(hit):
            continue
        k = hit[0]
        while k > 0 and y[k] - y[k - 1] > 0.05:
            k -= 1
        ring.append(q[k])
    parts, cur = [], [ring[0]]
    for q in ring[1:]:
        if np.hypot(*(q - cur[-1])) > 5:
            parts.append(cur)
            cur = []
        cur.append(q)
    parts.append(cur)
    # angle grows clockwise seen from above (z south), so the middle lies to the right: turn round
    return north, south, [np.array(p)[::-1] for p in parts if len(p) > 4]


def write(b, out):
    report = {}
    allt = Store()
    for sid, st in b.S.items():
        for k, v in st.bag.d.items():
            allt.bag.d[k].extend(v)
        allt.col += st.col
    tris = np.concatenate(allt.col)
    cx, cz = tris[:, :, 0].mean(1), tris[:, :, 2].mean(1)
    tile = np.array([f"{int(np.clip(x, 0, 999.9) // 500)}_{int(np.clip(z, -1000, -0.1) // 500)}" for x, z in zip(cx, cz)])
    where = {}
    for rec in b.info:
        st = b.S.get(rec["id"])
        where[rec["id"]] = sorted({t for t, _ in st.bag.d}) if st else []
        rec["triangles"] = int(sum(len(a) for l in st.bag.d.values() for a in l)) if st else 0
        rec["collisionTriangles"] = int(sum(len(a) for a in st.col)) if st else 0
    for t in rc.TILES:
        d = out / t
        d.mkdir(parents=True, exist_ok=True)
        allt.bag.write(d / "bridges.glb", t, {"credit": CREDIT, "uv0": "metres: x across, y along", "uv1": "x dirt or rain streaks 0..1, y opacity"})
        nc = bl.write_collision(d / "collision.bin", [tris[tile == t]])
        bl.write_collision(d / "roads_collision.bin", [b.settled_roads(t)])
        x0, z0 = (int(v) * 500 for v in t.split("_"))
        inb = lambda p: x0 <= p[0] < x0 + 500 and z0 <= p[1] < z0 + 500
        ed = b.G.edits(t)
        rep = {k: v for k, v in REPLACES.items()}
        have = {q["id"] for q in json.loads((rc.WORLD / t / "data.json").read_text())["buildings"]}
        (d / "terrain_edit.json").write_text(json.dumps({"version": 1, "tile": t, "about": "points: [x, z, new height, old height] of the 2 m grid, same form as in a landmark's manifest; border points are listed in every tile that has them",
                                                         "points": ed, "hideTriangles": [],
                                                         "hideRoadTriangles": {"about": "polygons [[x, z], ...]: leave out every triangle of roads.glb and markings.glb that touches one of them; the structure brings its own surface there", "polygons": [[[round(float(x), 2), round(float(z), 2)] for x, z in g.simplify(0.05).exterior.coords] for g in b.hide_roads if g.intersects(box(x0, z0, x0 + 500, z0 + 500))]}, "replaces": [{"id": k, "why": v} for k, v in rep.items() if k in have], "hideMeshes": [],
                                                         "settleRoads": {"about": "every vertex of roads.glb and markings.glb goes down by (old - new ground) where that is more than minDrop, except within radius of a point in keep; roads_collision.bin has this already", "minDrop": SETTLE, "radius": JOIN_R, "keep": [j["at"] for j in b.joins if x0 - 10 < j["at"][0] < x0 + 510 and z0 - 10 < j["at"][1] < z0 + 510]}}, ensure_ascii=False, indent=0))
        (d / "roads_join.json").write_text(json.dumps({"version": 1, "tile": t, "joins": [j for j in b.joins if inb(j["at"])]}, ensure_ascii=False, indent=1))
        (d / "carve.json").write_text(json.dumps({"version": 1, "about": "upright boxes to cut out of houses (picture and collision): centre [x, z], unit vector along, half lengths [along, across], y [from, to]",
                                                  "boxes": [c for c in b.carve if inb(c["centre"])]}, indent=1))
        recs = [r for r in b.info if t in where[r["id"]]]
        (d / "bridges.json").write_text(json.dumps({"version": 1, "tile": t, "credit": CREDIT, "structures": recs}, ensure_ascii=False, indent=1))
        n = allt.bag.tris(t)
        report[t] = {"triangles": sum(n.values()), "collisionTriangles": nc, "terrainPoints": len(ed), "byKind": n, "bytes": {f.name: f.stat().st_size for f in sorted(d.iterdir())}}
    return report


def plots(b, folder):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    folder.mkdir(parents=True, exist_ok=True)
    for sid in ("flyover-southwest", "flyover-northeast", "ramp-hildener"):
        ax, y, s0, s1 = b.profiles[sid]
        s, t = ax.st(b.pts[:, :2])
        m = np.isfinite(s) & (np.abs(t) < 1.5)
        fig, a = plt.subplots(figsize=(13, 4.6), dpi=110)
        for c, col, lab in ((2, "#8a6a45", "laser: ground"), (26, "#c9b79a", "ground filled in by the state"), (17, "#2f6fb5", "laser: bridge deck")):
            k = m & (b.pts[:, 3] == c)
            a.plot(s[k], b.pts[k, 2], ".", ms=2.2, color=col, label=lab)
        rec = next(r for r in b.info if r["id"] == sid)
        a.plot(ax.s, y, color="#d1495b", lw=1.6, label="built deck, centre line")
        k = (ax.s >= s0) & (ax.s <= s1)
        a.plot(ax.s[k], y[k] - rec["thickness"]["value"], color="#d1495b", lw=1, ls="--", label="built underside (depth estimated)")
        a.plot(ax.s, b.G.now.at(*np.clip(ax.p, [0, -1000], [1000, 0]).T), color="#444", lw=0.9, label="game terrain with edits")
        for q in rec.get("piers", []):
            a.axvline(q["s"], color="#999", lw=0.6, ls=":")
        a.set(xlabel="metres along the road", ylabel="metres above sea level", title=f"{rec['name']}: laser points within 1.5 m of the centre line (dotted: guessed piers)")
        a.grid(alpha=0.25)
        a.legend(fontsize=8, ncol=6, loc="lower left")
        a.spines[["top", "right"]].set_visible(False)
        fig.tight_layout()
        fig.savefig(folder / f"profile-{sid}.png")
        plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--plots", type=Path)
    ap.add_argument("--world", type=Path, help="baked world without bridges, whose ground and buildings are read")
    a = ap.parse_args()
    if a.world:
        rc.WORLD = a.world / "tiles"
    b = Build()
    build(b)
    b.settle()
    b.clearances()
    n = b.pier_check()
    drive = b.drive_check()
    rows, test = b.crossings()
    for c in rows:
        if c["openBelow"] is False:
            b.problems.append(f"{c['structure']}: {c['below']['name']} {c['below']['way']} is blocked below at {c['blockedAt']}")
    for c in test:
        if not c["open"]:
            b.problems.append(f"Hildener Strasse {c['way']} is blocked at {c['blockedAt']}")
    levels = [{"structure": r["id"], "ways": r["mapIds"], "level": 1, "line": [[*q[:1], y[1], *q[1:]] for q, y in zip(r["line"], r["deckHeight"]["profile"])], "onDeck": r["structureFromTo"]} for r in b.info if "structureFromTo" in r]
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "crossings.json").write_text(json.dumps({"version": 1, "credit": CREDIT, "about": "level: 1 on the structure, 0 on the ground, -1 below it. upperLines: middle line of the road on each structure [x, y, z], onDeck = metres along it where it is off the ground",
                                                      "crossings": rows, "hildenerStrasse": test, "upperLines": levels}, ensure_ascii=False, indent=1))
    for k, v in drive.items():
        if v["largestStep_cm"] > {"weir-crossing": 25}.get(k, 14):  # per 25 cm of way; stairs are one smooth slope (13 cm); the weir track ends one step above the bank
            b.problems.append(f"{k}: jump of {v['largestStep_cm']} cm on the collision mesh")
    for j in b.joins:
        if (j["stepBuilt_cm"] or 0) > 3:
            b.problems.append(f"{j['structure']} {j['end']}: step of {j['stepBuilt_cm']} cm to the road")
    report = {"tiles": write(b, a.out), "joins": b.joins, "driveTest": drive, "piers": n, "warnings": b.warn, "problems": b.problems,
              "lowClearances": [{"structure": r["id"], **c} for r in b.info for c in r["clearances"] if not c["ok"]],
              "leftOutRoads": [q["id"] for q in json.loads((bl.ROADS / "report.json").read_text())["leftOut"] if q["id"] not in b.used]}
    (a.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    # so that `facade_gen.py --landmarks <out>` and bake.py leave the state's solid bodies out like those of a landmark
    (a.out / "manifest.json").write_text(json.dumps({"name": "bridges", "anchor": [0, 0, 0], "replaces": sorted(REPLACES), "credit": CREDIT}, ensure_ascii=False, indent=1))
    if a.plots:
        plots(b, a.plots)
    for t, r in report["tiles"].items():
        print(t, {k: v for k, v in r.items() if k != "byKind"})
    for j in b.joins:
        print("join", j["structure"], j["end"], j["at"], "+m", j["beyondMapEnd_m"], "laser", j["laserAboveRoad_cm"], "built", j["stepBuilt_cm"], j.get("comparedPoints"), j.get("roadEdge"))
    for r in b.info:
        print(r["id"], "| L", r.get("length"), "W", r.get("width"), "| tris", r["triangles"], "|", "; ".join(f"{c['name']}({c['class']}) {c['lowest']}{'' if c['ok'] else ' LOW ' + c['below'] + str(c['at'])}" for c in r["clearances"]))
    for k, v in drive.items():
        print("drive", k, v)
    for c in rows:
        print("cross", c["structure"], "|", c["below"]["name"], c["below"]["way"], c["below"]["class"], "| h", c["clearHeight"], "w", c["clearWidth"], "open" if c["openBelow"] else f"BLOCKED {c['blockedAt']}", c["groundJump_cm"])
    for c in test:
        print("hildener", c)
    print("warnings", b.warn)
    print("not covered", report["leftOutRoads"])
    if b.problems:
        print("CHECKS FAILED:\n  " + "\n  ".join(b.problems))
        sys.exit(1)


if __name__ == "__main__":
    main()
