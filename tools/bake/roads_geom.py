# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "pillow==12.0.0", "shapely==2.1.2", "mapbox-earcut==2.0.0"]
# ///
"""Real street geometry for the first square kilometre -> $GAME_DATA/roads/{tile}/

    uv run tools/bake/roads_measure.py     (first: widths from the photo, 35 s)
    uv run tools/bake/roads_geom.py        (then this; exits 1 if a check fails)

Everything is built as ONE plan of the whole square kilometre and only cut into tiles at
the end, so nothing can differ at a tile border. What the files are for: docs/contracts/world.md, "Real streets"
"""
import argparse
import json
import re
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from scipy.spatial import cKDTree
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import unary_union

import roads_common as rc
from lane_lines import WIDTH as LINE_W, lane_lines, town
from roads_mesh import Bag, drape, miter, polys, strip

# ---------------------------------------------------------------- rules (metres)
KERB = 0.12            # height of the kerb top above the gutter
KERB_FLUSH = 0.03      # dropped kerb; also everywhere in living streets
KERB_W = 0.15
GUTTER = 0.30
EDGE = 1.0             # strip along the kerb that carries the dirt mask
LIFT = 0.012           # gutter above the terrain grid
CROWN = 0.030          # extra height of the road centre
RAMP = 1.0             # slope from full to dropped kerb, along the kerb
FALL = 0.025           # the terrain rises behind the kerb by itself; the pavement stays level
BACK = 0.045           # least height of a pavement above the terrain, at its back edge
LEVEL = 0.018          # paths, drives, car parks
BAY = 2.1              # parking bay beside the lane
KERBED = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street"}
SURF = {"asphalt": "asphalt", "concrete": "concrete", "paving_stones": "paving", "sett": "sett", "metal": "asphalt", "wood": "paving"}
LANE_W = {"trunk": 3.6}

OVERRIDES = json.loads((Path(__file__).parent / "roads_overrides.json").read_text())
DOMAIN = box(rc.X0, rc.Z0, rc.X1, rc.Z1)
# with neighbours known, shapes are cleaned on a wider area and cut last: a filter that sees only the rest of a cut
# piece would drop it on one side of the border and keep it on the other
WIDE = DOMAIN
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:5.1f}s]", *a, flush=True)


def union(gs):
    gs = [g for g in gs if g is not None and not g.is_empty]
    return unary_union(gs) if gs else Polygon()


def only_polys(g):
    p = polys(g)
    return shapely.MultiPolygon(p) if p else Polygon()


def surf(r):
    return SURF.get(r.get("surface"), "gravel" if r.get("surface") in ("gravel", "compacted", "grass_paver") else "earth")


# ---------------------------------------------------------------- roads as ribbons
class Way:
    """A car road with its measured edges: el, er = distance of the left/right edge from the map line."""

    def __init__(self, r, m, group):
        self.r, self.cls, self.name = r, rc.base(r), r.get("name", "")
        self.line = r["geom"]
        self.L = self.line.length
        vs = [self.line.project(Point(c)) for c in self.line.coords]
        self.s = np.unique(np.round(np.concatenate([np.linspace(0, self.L, max(2, int(self.L / 3) + 1)), vs]), 3))
        self.s = self.s[np.concatenate([[True], np.diff(self.s) > 0.05])]
        self.p, n = rc.points_normals(self.line, self.s)
        self.n = miter(self.p)
        w = r["width"]
        good = [c for c in m["chunks"] if "l" in c] if m else []
        if good:
            cs = [c["s"] for c in good]
            self.el, self.er = np.interp(self.s, cs, [c["l"] for c in good]), np.interp(self.s, cs, [c["r"] for c in good])
        else:
            w = group or w
            self.el = self.er = np.full(len(self.s), w / 2)
        o = OVERRIDES.get(r["id"], {})
        if "l" in o:
            self.el, self.er = np.full(len(self.s), float(o["l"])), np.full(len(self.s), float(o["r"]))
        self.good = good
        self.oneway, self.lanes = bool(r.get("oneway")), r.get("lanes")
        self.side = {}

    @property
    def width(self):
        return float(np.median(self.el + self.er))

    def at(self, s):
        s = np.asarray(s, float)
        f = lambda a: np.interp(s, self.s, a)
        n = np.stack([f(self.n[:, 0]), f(self.n[:, 1])], 1)
        return np.stack([f(self.p[:, 0]), f(self.p[:, 1])], 1), n, f(self.el), f(self.er)

    def ribbon(self, a, b, grow=0.0):
        """Polygon between offsets a and b (arrays or numbers, right positive)."""
        a, b = np.broadcast_to(a, len(self.s)), np.broadcast_to(b, len(self.s))
        p, n = self.p.copy(), self.n
        # ways that leave the square kilometre are drawn past its edge and cut later
        if grow:
            for i, j in ((0, 1), (-1, -2)):
                gap = min(p[i, 0], 1000 - p[i, 0], p[i, 1] + 1000, -p[i, 1])
                if abs(gap) < 0.005 if rc.KM else gap < 0.3:  # a known neighbour continues the line itself
                    d = p[i] - p[j]
                    p[i] = p[i] + d / max(np.hypot(*d), 1e-6) * grow
        A, B = p + n * a[:, None], p + n * b[:, None]
        q = np.stack([A[:-1], B[:-1], B[1:], A[1:], A[:-1]], 1)
        g = shapely.make_valid(shapely.polygons(q))
        return unary_union([only_polys(x) for x in g]).buffer(0.01)

    def line_at(self, t, s0, s1, step=2.0):
        """Polyline at offset t (number or function of el, er) between s0 and s1."""
        s = np.unique(np.concatenate([np.linspace(s0, s1, max(2, int((s1 - s0) / step) + 1)), self.s[(self.s > s0) & (self.s < s1)]]))
        p, n, el, er = self.at(s)
        t = t(el, er) if callable(t) else np.broadcast_to(t, len(s))
        return p + n * np.asarray(t)[:, None]


def build_ways(w, meas):
    groups = defaultdict(list)
    for r in w["roads"]:
        m = meas.get(rc.way_key(r))
        if m and m["width"] and r["class"] != "service":
            groups[r.get("name"), r["class"], bool(r.get("oneway")), r.get("lanes")].append(m["width"])
    ways = []
    for r in w["roads"]:
        if not rc.is_car(r) or r.get("bridge") or r.get("tunnel"):
            continue
        g = groups.get((r.get("name"), r["class"], bool(r.get("oneway")), r.get("lanes")))
        ways.append(Way(r, meas.get(rc.way_key(r)), float(np.median(g)) if g else None))
    # where one street continues as the next way, let the edges meet
    at = defaultdict(list)
    for v in ways:
        at[rc.key(v.p[0])].append((v, 0))
        at[rc.key(v.p[-1])].append((v, -1))
    for lst in at.values():
        if len(lst) != 2:
            pair = [(a, b) for i, a in enumerate(lst) for b in lst[i + 1:] if a[0] is not b[0] and a[0].name and a[0].name == b[0].name]
            if len(pair) != 1:
                continue
            lst = list(pair[0])
        (a, i), (b, j) = lst
        if a is b or (a.cls == "service") != (b.cls == "service"):
            continue
        flip = i == j  # both start or both end here: left of one is right of the other
        for x, y in (("el", "er" if flip else "el"), ("er", "el" if flip else "er")):
            ea, eb = getattr(a, x), getattr(b, y)
            m = (ea[i] + eb[j]) / 2
            for v, e, k in ((a, ea, i), (b, eb, j)):
                d = v.s if k == 0 else v.L - v.s
                f = np.clip(1 - d / min(14, max(v.L * 0.5, 1)), 0, 1)
                e += (m - e[k]) * f
    return ways


# ---------------------------------------------------------------- borders of the square kilometre
def share_measures(meas, roads, out):
    """Adds what the squares around have measured on the same map lines, found by its place. So both sides of a
    border work with the same widths, also for streets that lie wholly on the other side."""
    e, n = map(int, rc.KM.split("_"))
    other = defaultdict(list)
    for de in (-1, 0, 1):
        for dn in (-1, 0, 1):
            f = out / f"measure_{e + de}_{n + dn}.json"
            if (de or dn) and f.exists():
                for k, m in json.loads(f.read_text())["ways"].items():
                    if m["width"]:
                        other[k.rsplit("/", 1)[0]].append(m)
    for r in roads:
        k = rc.way_key(r)
        m = meas.get(k)
        good = [c for c in m["chunks"] if "l" in c] if m else []
        more = [q for q in other.get(r["id"], []) for c in q["chunks"][:1]]
        extra = []
        for q in more:
            for c in q["chunks"]:
                p = Point(rc.moved(c["at"]))
                if "l" in c and r["geom"].distance(p) < 1:
                    extra.append(c | {"s": r["geom"].project(p)})
        if extra:
            w = [c["l"] + c["r"] for c in good + extra]  # every chunk counts alike, so both sides get one width
            meas[k] = {**(m or {"map": r["width"]}), "width": float(np.median(w)), "chunks": sorted(good + extra, key=lambda c: c["s"])}


FAR = [[1e9, 1e9]]  # a square of fields has no junctions or kerbs to look for


def record(ways, out, km):
    """Edges and pavements where a street crosses the border -> crossings_{km}.json, for the neighbour built later."""
    edge, rows = DOMAIN.exterior, []
    for v in ways:
        for g in shapely.get_parts(v.line.intersection(edge)):
            c = g.centroid
            if g.is_empty or not np.isfinite(c.x):
                continue
            _, _, el, er = v.at([v.line.project(c)])
            rows.append({"id": v.r["id"], "at": rc.moved([c.x, c.y], 1), "l": float(el[0]), "r": float(er[0]), "side": {str(k): i for k, i in v.side.items()}})
    (out / f"crossings_{km}.json").write_text(json.dumps(rows))


def agree(ways, out):
    """Where a neighbour is built already, its street edges at the border win; blended out over 25 m."""
    e, n = map(int, rc.KM.split("_"))
    known = defaultdict(list)
    for de, dn in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        f = out / f"crossings_{e + de}_{n + dn}.json"
        if f.exists():
            for q in json.loads(f.read_text()):
                known[q["id"]].append(q)
    done = 0
    for v in ways:
        for q in known.get(v.r["id"], []):
            p = Point(rc.moved(q["at"]))
            if v.line.distance(p) > 0.5 or DOMAIN.exterior.distance(p) > 0.5:
                continue
            s = v.line.project(p)
            _, _, el, er = v.at([s])
            f = np.clip(1 - np.abs(v.s - s) / 25, 0, 1)
            v.el, v.er = v.el + (q["l"] - el[0]) * f, v.er + (q["r"] - er[0]) * f
            v.side = {int(k): i for k, i in q["side"].items()}
            done += 1
    return done


# ---------------------------------------------------------------- pavements beside the roads
def side_rules(ways, w, houses):
    """For each way and side: verge (tree strip) width v and pavement width p, or None."""
    foot = [r for r in w["roads"] if rc.base(r) in ("footway", "path", "cycleway") and r.get("footway") != "crossing" and not r.get("tunnel") and not r.get("bridge")]
    ftree = shapely.STRtree([r["geom"] for r in foot])
    htree = shapely.STRtree(houses)
    for v in ways:
        if v.cls not in KERBED and v.cls != "trunk":
            continue
        tag = v.r.get("sidewalk") or {}
        any_ = tag.get("any")
        for sd, sg in (("left", -1), ("right", 1)):
            t = tag.get(sd) or tag.get("both") or (any_ if any_ in ("no", "separate") else "yes" if any_ in ("both", sd) else "no" if any_ in ("left", "right") else None)
            e = v.el if sg < 0 else v.er
            prof = np.array([(c["gL" if sg < 0 else "gR"] + [1] * 16)[:16] for c in v.good]) if v.good else None
            prof = np.median(prof, 0) if prof is not None else None
            bay = 0.0
            pk = v.r.get("parking") or {}
            park = pk.get(sd) or pk.get("both") or "?"
            if park == "street_side" and v.width < 3.3 * (v.lanes or 2) + 1.5:
                bay = BAY
            info = {"tag": t, "bay": bay, "park": park, "v": 0.0, "p": 0.0, "from": "none"}
            v.side[sg] = info
            if sd in OVERRIDES.get(v.r["id"], {}):
                info |= OVERRIDES[v.r["id"]][sd] | {"from": "photo"}
                continue
            if v.cls in ("motorway", "trunk") or v.r["class"].endswith("_link") and t is None:
                continue
            # a footway drawn beside the road tells where the pavement lies
            ss = np.linspace(min(6, v.L / 3), v.L - min(6, v.L / 3), max(3, int(v.L / 5)))
            p, n, el, er = v.at(ss)
            ee = el if sg < 0 else er
            rays = shapely.linestrings(np.stack([p + n * (sg * (ee + 0.2))[:, None], p + n * (sg * (ee + 8.5))[:, None]], 1))
            hit = []
            for q, ray, e0 in zip(p, rays, ee):
                ds = [shapely.distance(Point(q), ray.intersection(foot[k]["geom"])) - e0 for k in ftree.query(ray, "intersects")]
                if ds:
                    hit.append(min(ds))
            if len(hit) > 0.45 * len(ss) and t != "yes":
                d = float(np.median(hit))
                info |= {"v": d - 1.2 if d > 2.2 else 0.0, "p": 2.4 if d > 2.2 else max(2.0, d + 1.2), "from": "mapped footway"}
                continue
            if t == "no" or (t is None and v.cls not in ("residential", "tertiary", "secondary", "living_street")):
                continue
            near = len(htree.query(shapely.linestrings(np.stack([p + n * (sg * ee)[:, None], p + n * (sg * (ee + 22))[:, None]], 1)), "intersects")[0]) / len(ss)
            if t is None and near < 0.15:
                continue
            info |= {"p": 2.0, "from": "rule"}
            if prof is not None:
                # the tree strip ends where the share of green drops: look for the clearest drop
                best = (0.22, 0)
                for k in range(3, 11):
                    before, after = prof[max(0, k - 6):k].mean(), prof[k:k + 3].mean()
                    if after < 0.3 and prof[1:4].mean() > 0.18 and before - after > best[0]:
                        best = (before - after, k)
                k = best[1]
                b = k
                while b < 15 and prof[b] < 0.42:
                    b += 1
                if k:
                    info["v"] = 0.5 * k
                if k < b:
                    info["p"] = float(np.clip(0.5 * (b - k), 1.8, 2.8))
                info["from"] = "photo"


# ---------------------------------------------------------------- kerb runs
class Run:
    """A piece of kerb: points with the pavement on the right, arc length, height above the gutter."""

    def __init__(self, p, way, behind, flush):
        self.p, self.way, self.behind = p, way, behind
        self.s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
        self.top = KERB_FLUSH if flush else KERB
        self.drops = []  # (from, to, why)
        self.open_ends = (False, False)
        self.line = LineString(p)

    def k(self, s):
        s = np.asarray(s, float)
        h = np.full(s.shape, self.top)
        for a, b, _ in self.drops:
            d = np.maximum(np.maximum(a - s, s - b), 0)
            h = np.minimum(h, KERB_FLUSH + (self.top - KERB_FLUSH) * np.clip(d / RAMP, 0, 1))
        for end, d in zip(self.open_ends, (s, self.s[-1] - s)):
            if end:
                h = np.minimum(h, KERB_FLUSH + (h - KERB_FLUSH) * np.clip(d / 0.8, 0, 1))
        return h

    def stations(self, step=4.0):
        if hasattr(self, "_st"):
            return self._st
        cut = [0, self.s[-1]]
        for a, b, _ in self.drops:
            cut += [a - RAMP, a, b, b + RAMP]
        cut += [0.8, self.s[-1] - 0.8]
        s = np.unique(np.round(np.concatenate([self.s, [c for c in cut if 0 <= c <= self.s[-1]]]), 3))
        out = [s[:1]]
        for a, b in zip(s[:-1], s[1:]):
            n = max(1, int(np.ceil((b - a) / step)))
            out.append(a + (b - a) * np.arange(1, n + 1) / n)
        s = np.concatenate(out)
        s = s[np.concatenate([[True], np.diff(s) > 0.02])]
        at = lambda s: np.stack([np.interp(s, self.s, self.p[:, 0]), np.interp(s, self.s, self.p[:, 1])], 1)
        s = follow_ground(s, at, (-EDGE, 0.0, KERB_W))
        self._st = (s, at(s), miter(at(s)))
        return self._st


GROUND = None


def follow_ground(s, at, offs, tol=0.014, least=0.5):
    """Add stations where the terrain bends more than `tol` between two of them."""
    for _ in range(4):
        p = at(s)
        n = miter(p)
        m = (s[1:] + s[:-1]) / 2
        bad = np.zeros(len(m), bool)
        for o in offs:
            q = p + n * o
            y = GROUND.at(q[:, 0], q[:, 1])
            for f in (0.25, 0.5, 0.75):
                c = q[:-1] + (q[1:] - q[:-1]) * f
                bad |= np.abs(GROUND.at(c[:, 0], c[:, 1]) - (y[:-1] + (y[1:] - y[:-1]) * f)) > tol
        bad &= np.diff(s) > 2 * least
        if not bad.any():
            break
        s = np.sort(np.concatenate([s, m[bad]]))
    return s


def along(p, offs):
    """Stations, points and right normals along a polyline, dense enough for the terrain."""
    q = LineString(p).simplify(0.02)
    c = np.asarray(q.coords)
    vs = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
    vs = vs[np.concatenate([[True], np.diff(vs) > 1e-3])]
    s = np.unique(np.concatenate([np.linspace(a, b, max(2, int((b - a) / 4) + 2)) for a, b in zip(vs[:-1], vs[1:])]))
    at = lambda s: shapely.get_coordinates(shapely.line_interpolate_point(q, s))
    s = follow_ground(s, at, offs)
    p = at(s)
    return s, p, miter(p)


def ring_lines(g):
    for q in polys(g):
        yield np.asarray(q.exterior.coords)
        for h in q.interiors:
            yield np.asarray(h.coords)


def runs_of(ring, state, step=0.5, least=1.2):
    """Cut a closed ring into pieces of equal state. state(points, right normals) -> int array."""
    line = LineString(ring)
    n = max(4, int(line.length / step))
    ss = (np.arange(n) + 0.5) * line.length / n
    p, nn = rc.points_normals(line, ss)
    st = state(p, nn)
    ds = line.length / n
    for _ in range(3):  # drop very short pieces
        ch = np.flatnonzero(st != np.roll(st, 1))
        if len(ch) < 2:
            break
        for a, b in zip(ch, np.append(ch[1:], ch[0] + n)):
            if (b - a) * ds < least:
                st[np.arange(a, b) % n] = st[a - 1]
    ch = np.flatnonzero(st != np.roll(st, 1))
    if len(ch) == 0:
        return [(int(st[0]), ring)]
    vs = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(ring, axis=0).T))])
    out = []
    for a, b in zip(ch, np.append(ch[1:], ch[0] + n)):
        s0, s1 = a * ds, b * ds
        L = line.length
        q = [s0] + sorted(v for v in np.concatenate([vs[:-1], vs[:-1] + L]) if s0 + 0.05 < v < s1 - 0.05) + [s1]
        pts = [line.interpolate(v % L).coords[0] for v in q]
        out.append((int(st[a]), np.array(pts)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=rc.OUT)
    ap.add_argument("--plan-only", action="store_true", help="stop after the plan, write plan.json for the overlay picture")
    ap.add_argument("--note-small", action="store_true", help="single small faults of the checks are printed, not a failure")
    ap.add_argument("--line-patterns", action="store_true", help="lane lines of town roads by the German patterns (lane_lines.py)")
    ap.add_argument("--km", help="another state tile, E_N; needs --out, --layers and --world")
    ap.add_argument("--layers", type=Path)
    ap.add_argument("--world", type=Path, help="tiles folder of a baked world: heights and building outlines")
    a = ap.parse_args()
    global WIDE
    if a.km:
        rc.configure(a.km, a.layers, a.world, a.out)
        WIDE = DOMAIN.buffer(40, join_style="mitre")
    w = rc.load_world()
    global GROUND
    GROUND = T = rc.Terrain()
    meas = json.loads((a.out / (f"measure_{a.km}.json" if a.km else "measure.json")).read_text())["ways"]
    if a.km:
        share_measures(meas, w["roads"], a.out)
    problems = []
    skipped = [{"id": r["id"], "class": r["class"], "name": r.get("name"), "why": "bridge" if r.get("bridge") else "tunnel", "metres": round(r["geom"].length)}
               for r in w["roads"] + w["rails"] if (r.get("bridge") or r.get("tunnel")) and r["class"] != "abandoned"]
    houses = [Polygon(rc.pairs(b["ring"])).buffer(0) for b in w["buildings"]] + [rc.poly(b["rings"]) for b in w["missing"]]
    house_fn = [b["fn"] for b in w["buildings"]] + ["31001_1000"] * len(w["missing"])
    solid = [h for h, f in zip(houses, house_fn) if f.startswith("31001")]  # not bridges, ramps, canopies
    solid_u = union(solid).buffer(0.05, join_style="mitre")
    sclass = np.zeros((2048, 2048), np.uint8)
    for t in rc.TILES:
        i, j = map(int, t.split("_"))
        sclass[(j + 2) * 1024:(j + 3) * 1024, i * 1024:(i + 1) * 1024] = np.array(Image.open(rc.LAYERS / rc.real(t) / "surface.png"))

    def ground(p):
        i = np.clip(np.asarray(p) * [2.048, 2.048] + [0, 2048], 0, 2047).astype(int)
        return sclass[i[..., 1], i[..., 0]]

    # ---------------------------------------------------------------- plan: carriageway
    ways = build_ways(w, meas)
    side_rules([v for v in ways if v.cls != "service"], w, solid)
    if a.km:
        n = agree(ways, a.out)
        log(f"{n} streets take over the edges of a square kilometre built before")
    record(ways, a.out, a.km or "351_5669")
    main_w = [v for v in ways if v.cls != "service"]
    deg_main = rc.degrees([v.r for v in main_w])
    touch = set(deg_main)

    def is_open(v):
        if v.r.get("service") in ("driveway", "parking_aisle", "emergency_access"):
            return False
        ends = {rc.key(v.p[0]), rc.key(v.p[-1])}
        return bool(v.name) or (v.L > 80 and bool(ends & touch) and surf(v.r) == "asphalt")

    open_w = [v for v in ways if v.cls == "service" and is_open(v)]
    drive_w = [v for v in ways if v.cls == "service" and not is_open(v)]
    junc = rc.junctions([v.r for v in main_w + open_w])
    jt = cKDTree(np.array(junc if len(junc) else FAR))
    big = {rc.key(c) for v in main_w if v.cls in ("primary", "secondary", "tertiary", "trunk", "motorway") for c in v.r["geom"].coords}
    M = union([v.ribbon(-v.el, v.er, 12) for v in main_w])
    # parking bays beside the lanes
    bays = []
    cross_pts = [Point(p["x"], p["z"]) for p in w["points"] if p["kind"] == "crossing"]
    for v in main_w:
        for sg, i in v.side.items():
            if not i["bay"] or v.L < 14:
                continue
            ss = np.arange(0, v.L, 1.0)
            p, n, el, er = v.at(ss)
            ok = jt.query(p)[0] > 13
            for c in cross_pts:
                ok &= np.hypot(p[:, 0] - c.x, p[:, 1] - c.y) > 7
            for d in drive_w:
                if d.line.distance(v.line) < 1:
                    ok &= shapely.distance(shapely.points(p), d.line) > 4.5
            for k0, k1 in spans(ok, 9):
                A = v.line_at((lambda el, er: -(el + BAY)) if sg < 0 else (lambda el, er: er + BAY), ss[k0], ss[k1 - 1])
                B = v.line_at((lambda el, er: -el + 0.3) if sg < 0 else (lambda el, er: er - 0.3), ss[k0], ss[k1 - 1])
                bays.append({"way": v, "side": sg, "s0": ss[k0], "s1": ss[k1 - 1], "poly": Polygon(np.concatenate([A, B[::-1]])).buffer(0)})
    M = union([M] + [b["poly"] for b in bays]).buffer(0.05).buffer(-0.05)
    O = union([v.ribbon(-v.el, v.er, 12) for v in open_w])
    C0 = union([M, O])
    near = lambda pts, r: union([Point(p).buffer(r) for p in pts])
    fill = []
    for rad, pts in ((8.0, [p for p in junc if rc.key(p) in big]), (5.0, junc), (2.0, junc)):
        cl = C0.buffer(rad, quad_segs=6).buffer(-rad, quad_segs=6)
        for q in polys(cl.difference(C0).intersection(near(pts, 22))):
            if q.area < 1.3 * rad * rad:
                fill.append(q)
        C0 = union([C0] + fill)
    C = C0.buffer(1.05, quad_segs=5).buffer(-2.1, quad_segs=5).buffer(1.05, quad_segs=5)  # no thin tips, no slits
    C = only_polys(C.difference(solid_u).intersection(WIDE).simplify(0.015))
    C = only_polys(shapely.MultiPolygon([Polygon(q.exterior, [h for h in q.interiors if Polygon(h).area > 1.5]) for q in polys(C) if q.area > 8]))
    log(f"carriageway {C.area:.0f} m2, {len(junc)} junctions, {len(bays)} bay rows")

    if a.plan_only:
        for h, f in zip(houses, house_fn):
            if h in solid and h.intersection(C0).area > 1:
                print("  on the road:", f, [round(x) for x in h.bounds], round(h.intersection(C0).area, 1))
        for v in main_w:
            if v.L > 30:
                print("  side", v.name, v.cls, [round(x) for x in v.p[0]], round(v.L), {("L" if k < 0 else "R"): (i["tag"], i["park"], i["from"], round(i["v"], 1), round(i["p"], 1)) for k, i in v.side.items()})

    # ---------------------------------------------------------------- plan: raised pavements
    pave, verge = [], []
    corner = near(junc, 11)
    for v in main_w:
        for sg, i in v.side.items():
            if i["p"] <= 0:
                continue
            e = (v.el if sg < 0 else v.er) + i["bay"]
            f = lambda x, y: (-y, -x) if sg < 0 else (x, y)
            if i["v"] > 0.3:
                verge.append(v.ribbon(*f(e - 0.5, e + i["v"]), 12))
                pave.append(v.ribbon(*f(e + i["v"], e + i["v"] + i["p"]), 12))
            else:
                pave.append(v.ribbon(*f(e - 0.5, e + i["p"]), 12))
    tram = [r for r in w["rails"] if r["class"] in ("light_rail", "tram") and not r.get("bridge") and not r.get("tunnel")]
    rail = [r for r in w["rails"] if r["class"] == "rail" and not r.get("bridge") and not r.get("tunnel")]
    tram_bed = union([r["geom"].buffer(1.35, cap_style="flat") for r in tram]).intersection(WIDE)
    rail_bed = union([r["geom"].buffer(2.3, cap_style="flat") for r in rail]).buffer(1.2).buffer(-1.2).intersection(WIDE)
    water = union([rc.poly(q["rings"]) for q in w["areas"] if q["kind"] in ("water", "pool", "fountain")] +
                  [r["geom"].buffer(r["width"] / 2, cap_style="flat") for r in w["water"] if not r.get("tunnel")])
    taken = union([C, solid_u, tram_bed, rail_bed, water])
    P = union(pave)
    V = union(verge).difference(P)
    P = union([P, V.intersection(corner)])
    V = V.difference(corner)
    # close the notch where two pavements meet at a corner
    P = P.buffer(1.5, join_style="mitre").buffer(-1.5, join_style="mitre")
    raised = only_polys(shapely.make_valid(union([P, V]).difference(taken).buffer(-0.35).buffer(0.35, join_style="mitre")).intersection(WIDE).difference(C))
    islands = []
    for q in polys(C):
        for h in q.interiors:
            g = Polygon(h)
            if g.area < 160 and not g.buffer(-0.2).is_empty:
                islands.append(g)
    raised = only_polys(union([raised] + islands).difference(taken))
    raised = shapely.MultiPolygon([q for q in polys(raised) if q.area > 2.0 and q.distance(C) < 0.02 or q.area > 12]).simplify(0.01)
    raised = only_polys(raised.difference(taken))
    C_wide, raised_wide, rail_wide = C, raised, rail_bed
    C, raised, rail_bed = (only_polys(q.intersection(DOMAIN)) for q in (C, raised, rail_bed))
    log(f"raised {raised.area:.0f} m2, {len(islands)} islands")

    # ---------------------------------------------------------------- kerb runs
    shapely.prepare(C), shapely.prepare(raised)
    ks = [(v, i) for v in main_w + open_w for i in range(len(v.s))]
    kt = cKDTree(np.array([v.p[i] for v, i in ks] or FAR))
    khalf = np.array([(v.el[i] + v.er[i]) / 2 for v, i in ks])

    def nearest_way(p):
        d, k = kt.query(p, k=6)
        b = np.argmin(np.abs(d - khalf[k]) + 0.3 * d, 1)
        return k[np.arange(len(p)), b]

    # road mouths towards bridges and tunnels stay open
    gone = [Point(c) for r in w["roads"] if r.get("bridge") or r.get("tunnel") for c in (r["geom"].coords[0], r["geom"].coords[-1])]
    caps = []
    for v in ways:
        for i in (0, -1):
            if any(g.distance(Point(v.p[i])) < 0.3 for g in gone):
                caps.append(LineString([v.p[i] - v.n[i] * (v.el[i] + 0.4), v.p[i] + v.n[i] * (v.er[i] + 0.4)]).buffer(0.6))
    capu = union(caps)
    shapely.prepare(capu)
    runs, lips = [], []
    has_raised = raised.buffer(0.12)
    shapely.prepare(has_raised)
    for ring in ring_lines(C):
        mid, nn = rc.points_normals(LineString(ring), [0.3 * min(1, LineString(ring).length)])
        if shapely.contains_xy(C, *(mid + nn * 0.05).T)[0]:
            ring = ring[::-1]

        def state(p, n):
            q = p + n * 0.25
            st = np.where(shapely.contains_xy(has_raised, q[:, 0], q[:, 1]), 2, 0)
            k = nearest_way(p)
            cls = np.array([ks[j][0].cls for j in k])
            st[(st == 0) & np.isin(cls, list(KERBED))] = 1
            st[(st == 1) & np.array([ks[j][0].r.get("surface") not in ("asphalt", "concrete", "sett", "paving_stones") for j in k])] = 0
            edge = (np.minimum(p[:, 0], 1000 - p[:, 0]) < 0.02) | (np.minimum(p[:, 1] + 1000, -p[:, 1]) < 0.02)
            st[edge] = 3
            st[shapely.contains_xy(capu, p[:, 0], p[:, 1])] = 4
            return st

        parts = runs_of(ring, state)
        for i, (st, p) in enumerate(parts):
            keep = np.concatenate([[True], np.hypot(*np.diff(p, axis=0).T) > 0.01])
            p = p[keep]
            if len(p) < 2:
                continue
            if st in (1, 2):
                v = ks[nearest_way(p[len(p) // 2][None])[0]][0]
                r = Run(p, v, "pavement" if st == 2 else "bank", v.cls == "living_street")
                if len(parts) > 1:
                    r.open_ends = (parts[i - 1][0] in (0, 4), parts[(i + 1) % len(parts)][0] in (0, 4))
                runs.append(r)
            elif st == 0:
                lips.append(p)
    runs = [r for r in runs if r.s[-1] > 0.8]
    log(f"{len(runs)} kerb runs, {sum(r.s[-1] for r in runs) / 1000:.2f} km")

    # ---------------------------------------------------------------- dropped kerbs
    drive_poly = {}
    for v in drive_w:
        drive_poly[id(v)] = v.ribbon(-v.el, v.er, 12)
    rtree = shapely.STRtree([r.line for r in runs])

    def drop(line_or_poly, why, half=None, reach=None):
        n = 0
        for k in rtree.query(line_or_poly, "intersects"):
            r = runs[k]
            for g in shapely.get_parts(r.line.intersection(line_or_poly)):
                if g.geom_type == "Point":
                    c = r.line.project(g)
                    r.drops.append((max(0, c - half), min(r.s[-1], c + half), why))
                elif g.length > 0.2:
                    s = [r.line.project(Point(c)) for c in g.coords]
                    if max(s) - min(s) < g.length * 1.5 + 0.5:
                        r.drops.append((min(s), max(s), why))
                n += 1
        return n

    for v in drive_w:
        drop(drive_poly[id(v)].buffer(0.25), "driveway")
    # garages facing the street within reach
    ngar = 0
    for h, f in zip(houses, house_fn):
        if f != "31001_2460" or h.area > 70 or h.area < 10:
            continue
        k = rtree.query_nearest(h, max_distance=9.0)
        if not len(k):
            continue
        r = runs[k[0]]
        if r.behind != "pavement":
            continue
        c = r.line.project(h.centroid)
        q = r.line.interpolate(c)
        ray = LineString([h.centroid, q])
        if any(solid[j].intersection(ray).length > 0.5 and not solid[j].equals(h) for j in shapely.STRtree(solid).query(ray, "intersects")):
            continue
        r.drops.append((max(0, c - 1.5), min(r.s[-1], c + 1.5), "garage"))
        ngar += 1
    # a driveway through the tree strip shows in the photo as paving where the rest is green
    ncut, vcut = 0, []
    for v in main_w:
        for sg, i in v.side.items():
            if i["v"] < 1.3 or i["from"] != "photo":
                continue
            ss = np.arange(3, v.L - 3, 0.5)
            if len(ss) < 10:
                continue
            p, n, el, er = v.at(ss)
            e = (el if sg < 0 else er) + i["bay"]
            c = np.stack([ground(p + n * (sg * (e + d))[:, None]) for d in np.linspace(0.8, max(0.9, i["v"] - 0.4), 3)])
            bare = np.isin(c, [1, 2]).sum(0) >= 2
            for k0, k1 in spans(bare & (jt.query(p)[0] > 10), 5):
                if (k1 - k0) * 0.5 > 9:
                    continue
                A, B = ss[k0] - 0.3, ss[k1 - 1] + 0.3
                quad = np.concatenate([v.line_at((lambda l, r, t=t: -(l + i["bay"] + t) if sg < 0 else r + i["bay"] + t), A, B)[::o] for t, o in ((-0.6, 1), (i["v"] + 0.1, -1))])
                q = Polygon(quad).buffer(0)
                vcut.append(q)
                ncut += drop(q, "driveway")
    V = V.difference(union(vcut))
    V = V.intersection(raised).buffer(-0.6).buffer(0.6, join_style="mitre").intersection(raised)  # no slivers of grass
    V = only_polys(shapely.MultiPolygon([q for q in polys(V) if q.area > 8]))
    for r in tram:
        drop(r["geom"], "tram", half=1.8)
    # crossings: mapped ones, footways that meet the road, junction corners
    foot_all = [r for r in w["roads"] if rc.base(r) in ("footway", "path", "cycleway", "track", "pedestrian") and not r.get("bridge") and not r.get("tunnel")]
    for r in foot_all:
        drop(r["geom"], "crossing", half=1.4)
    crossings = find_crossings(w, main_w + open_w, foot_all, C)
    for c in crossings:
        drop(LineString(c["axis"]).buffer(c["depth"] / 2 - 0.4, cap_style="flat"), "crossing")
    jcorner = 0
    for r in runs:
        if r.behind != "pavement" or r.s[-1] < 3:
            continue
        # strongest bend within reach of a junction = the corner
        ss = np.arange(0, r.s[-1], 0.5)
        if len(ss) < 8:
            continue
        p = np.stack([np.interp(ss, r.s, r.p[:, 0]), np.interp(ss, r.s, r.p[:, 1])], 1)
        d = np.unwrap(np.arctan2(*np.gradient(p, axis=0).T[::-1]))
        turn = np.abs(np.concatenate([d[6:], np.repeat(d[-1:], 6)]) - np.concatenate([np.repeat(d[:1], 6), d[:-6]]))[: len(ss)]
        turn[jt.query(p)[0] > 16] = 0
        while turn.max() > 0.7:
            k = int(np.argmax(turn))
            c = ss[k]
            if not any(a0 - 2 < c < b0 + 2 for a0, b0, _ in r.drops):
                r.drops.append((max(0, c - 0.9), min(r.s[-1], c + 0.9), "corner"))
                jcorner += 1
            turn[max(0, k - 16):k + 16] = 0
    for r in runs:
        r.drops = merge_drops(r.drops)
    log("dropped kerbs:", dict(Counter(why for r in runs for *_, why in r.drops)))

    # ---------------------------------------------------------------- plan: everything level
    bed = only_polys(tram_bed.difference(union([C_wide, raised_wide, rail_wide, solid_u])))
    used = union([C_wide, raised_wide, solid_u.buffer(-0.02), rail_wide, water, bed])
    drives = defaultdict(list)
    for v in drive_w:
        drives[surf(v.r)].append(drive_poly[id(v)])
    level = {}
    lots = defaultdict(list)
    for q in w["areas"]:
        if q["kind"] == "parking" and q.get("type") in (None, "surface") and q.get("layer", 0) == 0:
            lots[surf(q) if q.get("surface") else "asphalt"].append(rc.poly(q["rings"]).intersection(WIDE))
    for s in ("asphalt", "concrete", "sett", "paving", "gravel", "earth"):
        g = union(drives.get(s, []) + lots.get(s, [])).intersection(WIDE).difference(used)
        g = only_polys(g.buffer(-0.2).buffer(0.2))
        if g.area > 1 and s != "earth":
            level["drive_" + s] = g
            used = union([used, g])
    squares = union([rc.poly(q["rings"]) for q in w["areas"] if q["kind"] in ("square", "road_area", "platform")])
    fade = {}
    pw = {"track": 2.8, "path": 1.8, "footway": 2.0, "cycleway": 2.0}
    order = ["paving", "asphalt", "concrete", "sett", "gravel", "earth"]
    pp = defaultdict(list)
    for r in w["roads"]:
        b = rc.base(r)
        if b in ("footway", "path", "cycleway", "track", "pedestrian", "steps") and not r.get("bridge") and not r.get("tunnel") and r.get("surface") not in ("grass", "metal", "wood"):
            pp[surf(r)].append(r["geom"].buffer(r["width"] / 2 if r["class"] not in pw else max(r["width"], pw[r["class"]]) / 2, cap_style="round", quad_segs=4))
    for s in order:
        core = union(pp.get(s, [])).intersection(WIDE).difference(squares)
        core = only_polys(core.buffer(0.6, quad_segs=3).buffer(-0.6, quad_segs=3).difference(used).buffer(-0.15).buffer(0.15).simplify(0.06))
        if core.area < 1:
            continue
        level["path_" + s] = core
        fade["path_" + s] = core
        used = union([used, core])
    bed = only_polys(bed.intersection(DOMAIN))
    level = {k: only_polys(q.intersection(DOMAIN)) for k, q in level.items()}
    fade = {k: level[k] for k in fade}
    log("level surfaces:", {k: round(v.area) for k, v in level.items()})

    # ---------------------------------------------------------------- heights
    ps, pk, pd = [], [], []
    for r in runs:
        s = np.arange(0, r.s[-1] + 0.2, 0.2)
        ps.append(np.stack([np.interp(s, r.s, r.p[:, 0]), np.interp(s, r.s, r.p[:, 1])], 1))
        pk.append(r.k(np.minimum(s, r.s[-1])))
    if rc.KM:  # kerbs just beyond the border count too, else pavements meet the neighbour's with a lip
        beyond = C_wide.boundary.intersection(DOMAIN.buffer(12, join_style="mitre").difference(DOMAIN)).intersection(raised_wide.buffer(0.05))
        for l in shapely.get_parts(shapely.line_merge(beyond)) if beyond.length > 0.2 else []:
            if l.geom_type == "LineString":
                q = shapely.get_coordinates(shapely.line_interpolate_point(l, np.arange(0, l.length, 0.2)))
                ps.append(q)
                pk.append(np.full(len(q), KERB))
    if not ps:
        ps, pk = [np.array(FAR)], [np.full(1, KERB)]
    ktree = cKDTree(np.concatenate(ps))
    kk = np.concatenate(pk)

    def lift_road(x, z):
        d = ktree.query(np.stack([x, z], 1))[0]
        return LIFT + CROWN * np.clip((d - GUTTER) / 2.6, 0, 1)

    def lift_raised(x, z):
        d, i = ktree.query(np.stack([x, z], 1))
        k = kk[i]
        full = np.maximum(BACK, KERB - FALL * d)
        full = np.where(k <= KERB_FLUSH + 1e-6, np.maximum(BACK - 0.01, full), full)
        return LIFT + k + (full - k) * np.clip((d - KERB_W) / 1.0, 0, 1)

    # which way the slabs run: along the nearest street, in steps of 4 degrees
    bs, bb = [], []
    for v in main_w + open_w + drive_w:
        s = np.arange(0, v.L, 1.0)
        p0, p1 = v.at(np.clip(s - 8, 0, v.L))[0], v.at(np.clip(s + 8, 0, v.L))[0]
        bs.append(v.at(s)[0])
        bb.append(np.arctan2(p1[:, 1] - p0[:, 1], p1[:, 0] - p0[:, 0]))
    if not bs:
        bs, bb = [np.array(FAR)], [np.zeros((1, *np.shape(bb)[1:])) if len(bb) else np.zeros(1)]
    btree, bb = cKDTree(np.concatenate(bs)), np.concatenate(bb)

    def uv_world(t):
        return t.copy()

    def uv_street(t):
        a_ = np.round(bb[btree.query(t.mean(1))[1]] / np.radians(4)) * np.radians(4)
        c, s = np.cos(a_)[:, None], np.sin(a_)[:, None]
        return np.stack([-t[..., 0] * s + t[..., 1] * c, t[..., 0] * c + t[..., 1] * s], 2)

    bag, marks = Bag(), Bag()

    def surface(kind, geom, lift, uv=uv_world, mask=None, into=None):
        t = drape(geom)
        if not len(t):
            return
        x, z = t[..., 0].ravel(), t[..., 1].ravel()
        y = T.at(x, z) + lift(x, z)
        pos = np.stack([x, y, z], 1).reshape(-1, 3, 3)
        nrm = T.normal(x, z).reshape(-1, 3, 3)
        m = np.zeros((len(t), 3, 2)) + [0, 1] if mask is None else mask(x, z).reshape(-1, 3, 2)
        (into or bag).add(kind, pos, nrm, uv(t), m)

    plan = {"C": C, "raised": raised, "V": V, "level": level, "runs": runs, "ways": ways, "bays": bays, "crossings": crossings, "bed": bed, "rail_bed": rail_bed}
    if a.plan_only:
        overlay(plan, a.out / "plan.json")
        return

    # ---------------------------------------------------------------- meshes: road
    inner = union([r.line.buffer(EDGE - 0.02, cap_style="flat", join_style="mitre") for r in runs])
    Cin = only_polys(C.difference(inner))
    other = defaultdict(list)
    for v in main_w + open_w:
        s = surf(v.r)
        if s != "asphalt":
            other["road_" + s].append(v.ribbon(-v.el, v.er, 12))
    done = union([v.ribbon(-v.el, v.er, 12) for v in main_w if surf(v.r) == "asphalt"])
    quiet = union([v.ribbon(-v.el - 3, v.er + 3, 12) for v in main_w if v.cls in ("residential", "living_street", "unclassified")] + [v.ribbon(-v.el, v.er, 12) for v in open_w])
    busy = union([v.ribbon(-v.el - 3, v.er + 3, 12) for v in main_w if v.cls not in ("residential", "living_street", "unclassified")])
    rest = Cin
    for k, g in other.items():
        q = only_polys(union(g).difference(done).intersection(rest))
        surface(k, q, lift_road)
        rest = only_polys(rest.difference(q))
    qa = only_polys(rest.intersection(quiet.difference(busy)))
    surface("road_asphalt_quiet", qa, lift_road)
    surface("road_asphalt", only_polys(rest.difference(qa)), lift_road)
    log("carriageway meshed")

    # ---------------------------------------------------------------- meshes: kerb, gutter
    col, tops = [], []
    sett_streets = {"living_street"}
    for r in runs:
        s, p, n = r.stations()
        k = r.k(s)
        far = LIFT + CROWN * np.clip((EDGE - GUTTER) / 2.6, 0, 1)
        o = np.ones(len(s))
        sf = surf(r.way.r)
        ek = "road_" + sf if sf != "asphalt" else ("road_asphalt_quiet" if r.way.cls in ("residential", "living_street", "service", "unclassified") else "road_asphalt")
        q = strip(p, n, s, [-EDGE, -GUTTER], np.stack([o * far, o * LIFT], 1), T, mask=np.array([[0.0, 1], [0.8, 1]]))
        q = (q[0], q[1], q[0][..., [0, 2]], q[3])  # same world texture coordinates as the road beside it
        bag.add(ek, *q)
        gk = "gutter_sett" if r.way.cls in ("residential", "living_street") else "gutter_concrete"
        bag.add(gk, *strip(p, n, s, [-GUTTER, 0.0], np.stack([o * LIFT, o * (LIFT - 0.006)], 1), T, mask=np.array([[0.7, 1], [1.0, 1]])))
        ch = np.minimum(0.025, k * 0.5)
        offs = np.stack([o * 0, o * 0.006, o * 0.006 + ch, o * KERB_W], 1)
        bag.add("kerb", *strip(p, n, s, offs, np.stack([o * -0.05, LIFT + k - ch, LIFT + k, LIFT + k + 0.002], 1), T, mask=np.array([[1.0, 1], [0.45, 1], [0.1, 1], [0.15, 1]])))
        col.append(strip(p, n, s, np.stack([o * -0.06, 0.02 + 0.3 * k, o * KERB_W], 1), np.stack([o * 0, LIFT + k, LIFT + k], 1), T)[0])
        if r.behind == "bank":
            g = ground(p + n * 0.8)
            kind = "bank_paved" if np.isin(g, [1, 2, 11]).mean() > 0.6 else "bank_grass"
            bw = np.minimum(0.9, 0.35 + 5 * k)
            lf = np.stack([LIFT + k - 0.004, LIFT + 0.6 * k, o * -0.03], 1)
            q = strip(p, n, s, np.stack([o * (KERB_W - 0.01), KERB_W + 0.5 * bw, KERB_W + bw], 1), lf, T, mask=np.array([[0.3, 1], [0.1, 1], [0, 1]]))
            bag.add(kind, q[0], q[1], q[0][..., [0, 2]], q[3])
            col.append(q[0])
    log("kerbs meshed")

    # ---------------------------------------------------------------- meshes: pavement
    zone_in, zone_out = [], []
    for r in runs:
        if r.behind != "pavement":
            continue
        for d0, d1, _ in r.drops:
            for lst, g in ((zone_in, 0.0), (zone_out, RAMP)):
                l = shapely.ops.substring(r.line, max(0, d0 - g), min(r.s[-1], d1 + g))
                if l.length > 0.1:
                    lst.append(l.buffer(KERB_W + 1.0, cap_style="flat", join_style="mitre", single_sided=False))
    zi, zo = union(zone_in), union(zone_out)
    zo = zo.difference(zi)
    top = only_polys(raised.difference(union([r.line.buffer(KERB_W - 0.02, cap_style="flat", join_style="mitre") for r in runs])))
    green_isl = union([g for g in islands if np.isin(ground(np.array(g.representative_point().coords)), [4, 5, 6, 7]).all() and g.area > 25])
    grass = only_polys(union([V, green_isl]).intersection(top).buffer(-0.1).buffer(0.1))
    slab = only_polys(top.difference(grass))
    inter = union([v.ribbon(-v.el - 9, v.er + 9, 12) for v in main_w if v.cls in ("primary", "secondary", "tertiary")])
    # small islands get one material, not two halves
    small = [q for q in polys(raised) if q.area < 500]
    inter_ = union([inter.difference(union(small))] + [q for q in small if q.intersection(inter).area > 0.4 * q.area])
    dirt = lambda x, z: np.stack([0.35 * np.exp(-ktree.query(np.stack([x, z], 1))[0] / 0.5), np.ones(len(x))], 1)
    for part in (None, zi, zo):
        f = (lambda g: g.difference(union([zi, zo]))) if part is None else (lambda g: g.intersection(part))
        surface("verge_grass", only_polys(f(grass)), lift_raised, mask=dirt)
        big_ = only_polys(slab.intersection(inter_))
        surface("pave_slabs", only_polys(f(big_)), lift_raised, uv_street, dirt)
        surface("pave_blocks", only_polys(f(only_polys(slab.difference(big_)))), lift_raised, uv_street, dirt)
    for (t, name), l in bag.d.items():
        if name.rsplit("_", 1)[0] in ("verge_grass", "pave_slabs", "pave_blocks"):
            col.extend(q[:, :, :3] for q in l)
    # back edge of the pavement: a short slope down to the garden
    hs = solid_u.buffer(0.15)
    shapely.prepare(hs)
    Cb = C.buffer(0.1)
    shapely.prepare(Cb)
    backs = []
    dr = union([g for k, g in level.items()])
    shapely.prepare(dr)
    for ring in ring_lines(raised):
        l = LineString(ring)
        if l.length < 1:
            continue
        mid, nn = rc.points_normals(l, [l.length * 0.37])
        if shapely.contains_xy(raised, *(mid + nn * 0.02).T)[0]:
            ring = ring[::-1]

        def state(p, n):
            q = p + n * 0.05
            st = np.ones(len(p), int)
            g = ground(p + n * 0.6)
            st[np.isin(g, [1, 2, 3, 11]) | shapely.contains_xy(dr, *(p + n * 0.3).T)] = 2
            for o in (0.05, 0.45):
                st[shapely.contains_xy(Cb, *(p + n * o).T)] = 0
            st[shapely.contains_xy(hs, q[:, 0], q[:, 1])] = 0
            st[(np.minimum(p[:, 0], 1000 - p[:, 0]) < 0.02) | (np.minimum(p[:, 1] + 1000, -p[:, 1]) < 0.02)] = 0
            return st

        for st, p in runs_of(ring, state, least=1.0):
            p = p[np.concatenate([[True], np.hypot(*np.diff(p, axis=0).T) > 0.02])]
            if st == 0 or len(p) < 2:
                continue
            s, p, n = along(p, (0.0, 0.45))
            h = lift_raised(p[:, 0], p[:, 1])
            o = np.ones(len(p))
            m = strip(p, n, s, [-0.01, 0.45], np.stack([h - 0.001, o * -0.03], 1), T, mask=np.array([[0.2, 1], [0.0, 1]]))
            keep = ~shapely.contains_xy(Cb, m[0][..., 0], m[0][..., 2]).any(1)  # none over the gutter
            m = [q[keep] for q in m]
            if not keep.any():
                continue
            bag.add("bank_grass" if st == 1 else "bank_paved", m[0], m[1], m[0][..., [0, 2]], m[3])
            col.append(m[0])
            backs.append(p)
    log("pavements meshed")

    # ---------------------------------------------------------------- meshes: level surfaces, tram, railway
    flat = lambda x, z: np.full(len(x), LEVEL)
    for k, g in level.items():
        if k in fade:
            continue
        surface(k, g, flat, uv_street if "paving" in k or "sett" in k else uv_world)
    everything = union([C, raised] + list(level.values()) + [bed, rail_bed])
    fade_out = 0.4
    for k, g in fade.items():
        surface(k, g, flat, uv_street if "paving" in k or "sett" in k else uv_world)
        soft = k in ("path_gravel", "path_earth")
        if not soft:
            continue
        # soft edge: a strip along the outline that fades out, only where open ground lies beside it
        blocked = union([everything, solid_u, water]).buffer(-0.01)
        shapely.prepare(blocked)
        free = lambda p, n: (~shapely.contains_xy(blocked, *(p + n * 0.2).T) & shapely.contains_xy(DOMAIN, *(p + n * 0.05).T)).astype(int)
        for ring in ring_lines(g):
            l = LineString(ring)
            mid, nn = rc.points_normals(l, [l.length * 0.37])
            if shapely.contains_xy(g, *(mid + nn * 0.02).T)[0]:
                ring = ring[::-1]
            for st, p in runs_of(ring, free, least=1.0):
                if st == 0 or LineString(p).length < 0.5:
                    continue
                s, p, n = along(p, (0.0, fade_out))
                m = strip(p, n, s, [-0.02, fade_out], np.broadcast_to([LEVEL, LEVEL - 0.005], (len(p), 2)), T, mask=np.array([[0.0, 1], [0.0, 0]]))
                bag.add(k + "_edge", m[0], m[1], m[0][..., [0, 2]], m[3])
    surface("tram_bed", bed, flat, uv_street)
    surface("ballast", only_polys(rail_bed.difference(C)), lambda x, z: np.full(len(x), 0.03))
    raillen = Counter()
    for lst, kind in ((tram, "tram"), (rail, "rail")):
        for r in lst:
            l = r["geom"].intersection(DOMAIN)
            for g in shapely.get_parts(l):
                if g.geom_type != "LineString" or g.length < 1:
                    continue
                raillen[kind] += g.length
                p = np.asarray(rounded(g).simplify(0.02).segmentize(1.5 if kind == "tram" else 5.0).coords)
                n, s = miter(p), np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
                for c in (-0.7525, 0.7525):
                    if kind == "tram":  # grooved rail, flush with whatever lies there: head, groove, guard
                        q = p + n * c
                        on = shapely.contains_xy(C, *q.T)
                        base_ = np.where(on, lift_road(*q.T), np.where(shapely.contains_xy(raised, *q.T), lift_raised(*q.T), LEVEL))
                        m = strip(p, n, s, [c - 0.055, c - 0.05, c + 0.05, c + 0.055], np.stack([base_ - 0.03, base_ + 0.008, base_ + 0.008, base_ - 0.03], 1), T)
                    else:
                        o = np.full(len(p), 0.03)
                        m = strip(p, n, s, [c - 0.036, c - 0.034, c + 0.034, c + 0.036], np.stack([o, o + 0.17, o + 0.17, o], 1), T)
                    bag.add("tram_rail" if kind == "tram" else "rail", *m)
                if kind == "rail":
                    ss = np.arange(0.3, s[-1], 0.6)
                    c, nn = rc.points_normals(LineString(p), ss)
                    d = np.stack([nn[:, 1], -nn[:, 0]], 1)
                    y = T.at(c[:, 0], c[:, 1])
                    q = [c + nn * x + d * z_ for x, z_ in ((-1.3, -.13), (1.3, -.13), (1.3, .13), (-1.3, .13))]
                    q = [np.stack([v[:, 0], y + 0.055, v[:, 1]], 1) for v in q]
                    pos = np.concatenate([np.stack([q[0], q[1], q[2]], 1), np.stack([q[0], q[2], q[3]], 1)])
                    fl = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])[:, 1] < 0
                    pos[fl] = pos[fl][:, ::-1]
                    bag.add("sleeper", pos, np.zeros_like(pos) + [0, 1, 0], pos[..., [0, 2]], np.zeros((len(pos), 3, 2)) + [0, 1])
    log("level surfaces and rails meshed")

    # ---------------------------------------------------------------- markings, parking, files
    ctx = {k: v for k, v in locals().items() if k in ("C", "crossings", "main_w", "open_w", "bays", "jt", "junc", "T", "lots", "drive_w", "w", "runs", "level", "tram", "solid_u", "raised")}
    items = markings(ctx, a.line_patterns)
    for it in items:
        o, ang = np.array(it["at"]), np.radians(it["dir"])
        fwd, rgt = np.array([np.sin(ang), -np.cos(ang)]), np.array([np.cos(ang), np.sin(ang)])
        sx, sy = it["size"]

        def uv(t, sym=it["texture"] not in ("line", "area")):
            q = t - o
            across, along = q @ rgt, q @ fwd
            return np.stack([across / sx + 0.5, along / sy + 0.5], 2) if sym else np.stack([across, along], 2)

        surface("mark_" + it["texture"], it["poly"], (lambda x, z: lift_road(x, z) + 0.004) if it["on"] == "road" else (lambda x, z: np.full(len(x), LEVEL + 0.004)), uv, into=marks,
                mask=lambda x, z, it=it: np.zeros((len(x), 2)) + [0, it["alpha"]])
    parking = parking_lanes(ctx)
    log(f"{len(items)} markings, {sum(q['length'] for q in parking):.0f} m of parking lane")

    write_all(a.out, bag, marks, col, runs, backs, items, parking, crossings, skipped, C, raised, V, level, bed, rail_bed, everything, ground, T, junc, raillen, solid_u, problems, ways, lift_road)
    if a.note_small and problems:  # many squares in one run: single spots are written down, not a reason to stop
        def small(p):
            m = re.search(r"terrain ([\d.]+) m above the road inside a triangle", p)
            n = [float(v) for v in re.findall(r": ([\d.e-]+)[,}]", p)] if p.startswith("surfaces overlap") else []
            house = re.match(r"([\d.]+) m2 of street inside building", p)
            lone = re.search(r": (\d+) of \d+ points have no partner", p)
            return bool(m and float(m[1]) < 0.8) or bool(n and max(n) < 6) or bool(house and float(house[1]) < 3) or bool(lone and int(lone[1]) <= 3)
        for p in [p for p in problems if small(p)]:
            print("NOTED", p)
        problems = [p for p in problems if not small(p)]
    if problems:
        print("\nCHECKS FAILED:\n  " + "\n  ".join(problems))
        sys.exit(1)


# ---------------------------------------------------------------- helpers
def rounded(line, times=3):
    """Cut corners (Chaikin) so rails bend smoothly; the ends stay."""
    p = np.asarray(line.coords)
    for _ in range(times):
        if len(p) < 3:
            break
        a, b = p[:-1], p[1:]
        p = np.concatenate([p[:1], np.stack([a * .75 + b * .25, a * .25 + b * .75], 1).reshape(-1, 2)[1:-1], p[-1:]])
    return LineString(p)


def spans(ok, least):
    ok = np.concatenate([[False], ok, [False]])
    d = np.flatnonzero(ok[1:] != ok[:-1])
    return [(i, j) for i, j in zip(d[::2], d[1::2]) if j - i >= least]


def merge_drops(d):
    out = []
    for q in sorted(d):
        if out and q[0] < out[-1][1] + 2 * RAMP + 0.3:
            out[-1] = (out[-1][0], max(out[-1][1], q[1]), out[-1][2])
        else:
            out.append(q)
    return out


def find_crossings(w, ways, foot, C):
    """Each mapped crossing: the line people walk (across the road) and its depth along the road."""
    out = []
    for p in w["points"]:
        if p["kind"] != "crossing":
            continue
        c = Point(p["x"], p["z"])
        v = min(ways, key=lambda v: v.line.distance(c))
        if v.line.distance(c) > 2.5:
            continue
        s = v.line.project(c)
        q, n, el, er = v.at([s])
        d = n[0] / np.hypot(*n[0])
        # walk along the mapped footway if there is one, else straight across
        for r in foot:
            if r["geom"].distance(c) < 0.4:
                t = r["geom"].project(c)
                a, b = (np.array(r["geom"].interpolate(x).coords[0]) for x in (max(0, t - 3), min(r["geom"].length, t + 3)))
                e = (b - a) / max(np.hypot(*(b - a)), 1e-6)
                if abs(e @ d) > 0.8:
                    d = e * np.sign(e @ d)
                break
        line = LineString([q[0] - d * (el[0] + 1.2), q[0] + d * (er[0] + 1.2)])
        out.append({"id": p["id"], "kind": p.get("crossing", "unmarked"), "markings": p.get("markings"), "way": v, "s": s, "axis": [list(x) for x in line.coords], "at": q[0], "d": d,
                    "depth": 4.0, "signals": p.get("crossing") == "traffic_signals"})
    return out


def compass(d):
    """Degrees clockwise from north of a direction (x, z)."""
    return float(np.degrees(np.arctan2(d[0], -d[1])) % 360)


def markings(c, patterns=False):
    """patterns: lane lines of town roads by the German patterns (lane_lines.py) instead of 3 m on, 6 m off everywhere"""
    C, jt = c["C"], c["jt"]
    out = []
    shapely.prepare(C)
    rng = lambda p: 0.65 + 0.3 * ((np.sin(p[0] * 12.9898 + p[1] * 78.233) * 43758.5453) % 1)

    def add(kind, tex, pl, at, d, size=(1, 1), on="road", inside=True, seed=None, **more):
        if inside:
            pl = pl.intersection(C if on == "road" else pl)
        pl = only_polys(pl)
        if pl.area < 0.03:
            return
        out.append({"kind": kind, "texture": tex, "at": [round(float(at[0]), 2), round(float(at[1]), 2)], "dir": round(compass(d), 1), "size": size, "on": on, "alpha": round(float(rng(at if seed is None else seed)), 2), "poly": pl} | more)

    def dash(kind, v, t, s0, s1, w, dsh, gap):
        s = s0
        while s < s1 - 0.4:
            e = min(s + dsh, s1) if dsh else min(s + 8, s1)
            p = v.line_at(t, s, e)
            add(kind, "line", LineString(p).buffer(w / 2, cap_style="flat"), p[0], p[-1] - p[0], (w, round(e - s, 2)))
            s = s + dsh + gap if dsh else e

    def bar(kind, p, d, half_w, depth, **k):
        """A bar of `depth` along direction d and 2*half_w across it."""
        n = np.array([-d[1], d[0]])
        q = np.array([p - n * half_w - d * depth / 2, p + n * half_w - d * depth / 2, p + n * half_w + d * depth / 2, p - n * half_w + d * depth / 2])
        add(kind, "area", Polygon(q), p, d, (round(2 * half_w, 2), depth), **k)

    def symbol(kind, tex, p, d, wx, ly, **k):
        d = d / np.hypot(*d)
        n = np.array([-d[1], d[0]])
        q = np.array([p - n * wx / 2 - d * ly / 2, p + n * wx / 2 - d * ly / 2, p + n * wx / 2 + d * ly / 2, p - n * wx / 2 + d * ly / 2])
        if not C.contains(Polygon(q).buffer(-0.1)):
            return
        add(kind, tex, Polygon(q), p, d, (wx, ly), **k)

    # free pieces of each way: away from junctions and crossings
    for v in c["main_w"]:
        width = v.width
        ss = np.arange(0, v.L, 0.5)
        if len(ss) < 12:
            continue
        p = v.at(ss)[0]
        busy = v.cls in ("primary", "secondary", "tertiary", "trunk", "motorway")
        # hard shoulder of a motorway: what is left of the measured width beside lanes of 3.75 m
        hard = float(np.clip(width - (v.lanes or 2) * 3.75 - 0.5, 0, 3)) if v.r["class"] == "motorway" else 0.0
        ok = jt.query(p)[0] > (width / 2 + 5)
        for x in c["crossings"]:
            ok &= np.hypot(*(p - x["at"]).T) > 4.5
        zone30 = (v.r.get("maxspeed") or 50) <= 30 or v.cls == "living_street"
        lanes = v.lanes or (2 if width >= 5.5 and not v.oneway else 1)
        for k0, k1 in spans(ok, 10):
            s0, s1 = ss[k0], ss[k1 - 1]
            if busy and not zone30 and not (patterns and town(v)):
                for i in range(1, lanes):
                    f = i / lanes
                    t = lambda el, er, f=f: -el + (el + er - hard) * f
                    if not v.oneway and lanes == 4 and i == 2:
                        for o in (-0.12, 0.12):
                            dash("centre_line", v, lambda el, er, o=o: -el + (el + er) / 2 + o, s0, s1, 0.12, 0, 0)
                    else:
                        dash("centre_line" if not v.oneway and 2 * i == lanes else "lane_line", v, t, s0, s1, 0.12, *((6, 12) if v.cls == "motorway" else (4, 8) if v.cls == "trunk" else (3, 6)))
            if v.cls in ("motorway", "trunk") or v.r["class"].endswith("_link"):
                for t in (lambda el, er: -el + 0.45, lambda el, er: er - max(hard, 0.45)):
                    dash("edge_line", v, t, s0, s1, 0.15, 0, 0)

    # crossings
    sig_s = defaultdict(list)
    for x in c["crossings"]:
        v, d, at = x["way"], x["d"], x["at"]
        fwd = np.array([d[1], -d[0]])  # direction of the road (d points right)
        el, er = (float(q[0]) for q in v.at([x["s"]])[2:])
        if x["signals"]:
            sig_s[id(v)].append(x)
        zebra = x["kind"] == "zebra" or x["markings"] == "zebra"
        if zebra:
            t = -el + 0.5
            while t < er - 0.3:
                bar("zebra", at + d * t, fwd, 0.25, 4.0, crossing=x["id"])
                t += 1.0
        elif x["signals"] or x["markings"] == "dashes" or x["kind"] == "marked":
            for o in (-2.0, 2.0):
                t = -el + 0.25
                while t < er - 0.2:
                    bar("crossing_line", at + fwd * o + d * t, fwd, 0.25, 0.12, crossing=x["id"])
                    t += 0.7
        if x["signals"]:
            # stop line before the crossing for the traffic coming towards it
            for sg, (a, b) in ((1, (-el, er) if v.oneway else (0.06, er)), (-1, (0, 0) if v.oneway else (-el, -0.06))):
                if b - a < 1.5:
                    continue
                # only for traffic that has the junction still ahead of it
                ahead, behind = (jt.query(at + fwd * sg * o)[0] for o in (8, -8))
                if min(ahead, behind) < 22 and ahead > behind:
                    continue
                p = at + d * (a + b) / 2 - fwd * sg * 3.25
                bar("stop_line", p, fwd * sg, (b - a) / 2 - 0.15, 0.5, crossing=x["id"])
                # arrows on the approach where there are lanes to choose from
                n = (v.lanes or 1) if v.oneway else (v.lanes or 2) // 2
                room = x["s"] if sg > 0 else v.L - x["s"]
                if v.cls in ("primary", "secondary", "tertiary") and n >= 2:
                    for dist in (15, 30):
                        if room < dist + 4:
                            continue
                        s = x["s"] - sg * dist
                        q, m, l2, r2 = v.at([s])
                        lo, hi = (-l2[0], r2[0]) if v.oneway else ((0, r2[0]) if sg > 0 else (-l2[0], 0))
                        for i in range(n):
                            f = (i + 0.5) / n
                            tx = (["arrow_left"] + ["arrow_straight"] * (n - 2) + ["arrow_straightright"])[i if sg > 0 or v.oneway else n - 1 - i]
                            symbol("arrow", tx, q[0] + m[0] * (lo + (hi - lo) * f), v.at([s + sg])[0][0] - q[0], 1.0, 5.0)

    if patterns:
        stops = []
        for m in out:
            if m["kind"] == "stop_line":
                a = np.radians(m["dir"])
                stops.append((np.array(m["at"]), np.array([np.sin(a), -np.cos(a)]), m["size"][0] / 2))
        lane_lines(c["main_w"], c["open_w"], c["crossings"], stops,
                   lambda kind, pl, at, d, length, seed: add(kind, "line", pl, at, d, (LINE_W, length), seed=seed))

    # side streets that have to wait: a dashed line across their mouth
    rank = {"motorway": 5, "trunk": 4, "primary": 3, "secondary": 3, "tertiary": 2, "unclassified": 1, "residential": 1, "living_street": 0, "service": 0}
    at_node = defaultdict(list)
    for v in c["main_w"] + c["open_w"]:
        for q in v.r["geom"].coords:
            at_node[rc.key(q)].append(v)
    signals = [x["at"] for x in c["crossings"] if x["signals"]]
    seen30 = []
    for v in c["main_w"] + c["open_w"]:
        for i, sg in ((0, 1), (-1, -1)):
            node = rc.key(v.p[i])
            rk = max((rank[o.cls] for o in at_node[node] if o is not v), default=0)
            if rk < 2 or rank[v.cls] >= 2 or v.L < 12:
                continue
            # first point of this way outside the bigger road
            bigger = [o for o in at_node[node] if rank[o.cls] >= 2]
            half = max(max(o.width / 2 for o in bigger), 2.5)
            s_in = half + 0.6
            s = s_in if sg > 0 else v.L - s_in
            if not 0 < s < v.L:
                continue
            q, n, el, er = v.at([s])
            out_dir = (v.at([s + sg * 0.5])[0][0] - q[0]) / 0.5
            has_sig = any(np.hypot(*(x - q[0])) < 16 for x in signals)
            leaving = not v.oneway or sg < 0  # traffic may leave this way into the big road
            if leaving and not has_sig:
                lo, hi = (-el[0], er[0]) if v.oneway else ((-el[0], -0.1) if sg > 0 else (0.1, er[0]))
                t = lo + 0.2
                while t < hi - 0.4:
                    bar("give_way", q[0] + n[0] * (t + 0.25), out_dir, 0.25, 0.5)
                    t += 0.75
            entering = not v.oneway or sg > 0
            if entering and v.cls == "residential" and (v.r.get("maxspeed") or 50) <= 30:
                s2 = s + sg * 9
                if 2 < s2 < v.L - 2:
                    q2, n2, el2, er2 = v.at([s2])
                    mid = (er2[0] - el2[0]) / 2 if v.oneway else (er2[0] * 0.5 if sg > 0 else -el2[0] * 0.5)
                    pt = q2[0] + n2[0] * mid
                    if all(np.hypot(*(pt - o)) > 25 for o in seen30):
                        seen30.append(pt)
                        symbol("zone_30", "thirty", pt, out_dir, 1.6, 3.2)

    # bays beside the road
    for b in c["bays"]:
        v, sg = b["way"], b["side"]
        e = (lambda t: (lambda el, er: -(el + t))) if sg < 0 else (lambda t: (lambda el, er: er + t))
        dash("bay_line", v, e(0.0), b["s0"] + 0.4, b["s1"] - 0.4, 0.12, 0, 0)
        n = max(1, int((b["s1"] - b["s0"] - 1) / 5.7))
        for k in range(n + 1):
            s = b["s0"] + 0.5 + k * (b["s1"] - b["s0"] - 1) / n
            A, B = v.line_at(e(0.0), s, s + 0.1)[0], v.line_at(e(BAY - 0.35), s, s + 0.1)[0]
            add("bay_line", "line", LineString([A, B]).buffer(0.06, cap_style="flat"), A, B - A, (0.12, 1.75))

    # car parks: bays on both sides of each aisle
    lots = union([g for l in c["lots"].values() for g in l])
    aisles = [v for v in c["drive_w"] if v.r.get("service") == "parking_aisle"]
    au = union([v.ribbon(-2.6, 2.6) for v in c["drive_w"]])
    paved = union([g for k, g in c["level"].items() if k in ("drive_asphalt", "drive_paving", "drive_concrete", "drive_sett")])
    for v in aisles:
        for sg in (-1, 1):
            ss = np.arange(1.0, v.L - 1, 2.5)
            p, n, *_ = v.at(ss)
            for q, m in zip(p, n):
                l = LineString([q + m * sg * 2.7, q + m * sg * 7.5])
                g = l.buffer(0.06, cap_style="flat").intersection(paved).difference(au)
                if paved.contains(l.buffer(-0) if l.length == 0 else LineString([q + m * sg * 3, q + m * sg * 6.5])) and g.area > 0.35:
                    add("bay_line", "line", g, q + m * sg * 2.7, m * sg, (0.12, 4.8), on="level")

    # cycle paths
    for r in c["w"]["roads"]:
        if rc.base(r) == "cycleway" and not r.get("bridge") and not r.get("tunnel"):
            g = r["geom"]
            for s in np.arange(8, g.length - 3, 50):
                a, b = np.array(g.interpolate(s).coords[0]), np.array(g.interpolate(s + 1).coords[0])
                d = b - a
                n = np.array([-d[1], d[0]])
                pl = Polygon([a - n * .5 - d * .8, a + n * .5 - d * .8, a + n * .5 + d * .8, a - n * .5 + d * .8])
                if c["level"].get("path_paving", Polygon()).contains(pl):
                    add("bicycle", "bicycle", pl, a, d, (1.0, 1.6), on="level")
    return out


def parking_lanes(c):
    """Where cars stand: lane = on the carriageway beside the kerb, bay = in a marked bay."""
    out = []
    drv = shapely.STRtree([v.line for v in c["drive_w"]])
    drops = [r.line.interpolate((a + b) / 2) for r in c["runs"] for a, b, why in r.drops if why in ("driveway", "garage")]
    dt = cKDTree(np.array([[q.x, q.y] for q in drops])) if drops else None
    zeb = [x["at"] for x in c["crossings"]]
    tram = union([r["geom"].buffer(2) for r in c["tram"]])

    def emit(v, sg, s0, s1, t, kind, src):
        p = v.line_at(t, s0, s1, 6.0)
        if sg < 0 and not v.oneway:
            p = p[::-1]  # cars face the way the traffic on their side runs
        out.append({"kind": kind, "road": v.r["id"], "name": v.name, "from": src, "side": "left" if sg < 0 else "right", "length": round(float(np.hypot(*np.diff(p, axis=0).T).sum()), 1),
                    "width": 2.0, "dir": round(compass(p[1] - p[0]), 1), "line": [round(float(x), 2) for x in p.ravel()]})

    for b in c["bays"]:
        v, sg = b["way"], b["side"]
        emit(v, sg, b["s0"] + 0.6, b["s1"] - 0.6, (lambda el, er: -(el + BAY / 2 - 0.05)) if sg < 0 else (lambda el, er: er + BAY / 2 - 0.05), "bay", "tag")
    for v in c["main_w"]:
        if v.cls not in ("residential", "living_street") or v.L < 12:
            continue
        tags = {sg: i["park"] for sg, i in v.side.items()}
        rule = {}
        if all(t == "?" for t in tags.values()):
            # untagged: both sides if two cars can still pass one lane, else the side with the wider pavement
            if v.width >= 7.3 and not v.oneway:
                rule = {-1: "rule", 1: "rule"}
            elif v.width >= 5.2:
                rule = {1: "rule"}
        for sg, t in tags.items():
            src = "tag" if t in ("lane", "half_on_kerb", "on_kerb") else rule.get(sg)
            if not src:
                continue
            ss = np.arange(0, v.L, 1.0)
            p, n, el, er = v.at(ss)
            e = p + n * (sg * (el if sg < 0 else er))[:, None]
            ok = jt_far(c["jt"], p, v.width / 2 + 6.5)
            for z in zeb:
                ok &= np.hypot(*(p - z).T) > 7
            if dt is not None:
                ok &= dt.query(e)[0] > 2.9
            ok &= ~shapely.intersects(tram, shapely.points(e))
            inset = {"half_on_kerb": 0.1, "on_kerb": -1.1}.get(t, 1.1)
            for k0, k1 in spans(ok, 6):
                emit(v, sg, ss[k0], ss[k1 - 1], (lambda el, er: -(el - inset)) if sg < 0 else (lambda el, er: er - inset), t if t in ("half_on_kerb", "on_kerb") else "lane", src)
    return out


def jt_far(jt, p, d):
    return jt.query(p)[0] > d


def overlay(plan, path):
    g = lambda q: [[np.round(np.asarray(r.coords), 2).tolist() for r in (p.exterior, *p.interiors)] for p in polys(q)]
    path.write_text(json.dumps({"C": g(plan["C"]), "raised": g(plan["raised"]), "V": g(plan["V"].intersection(plan["raised"])), "level": {k: g(v) for k, v in plan["level"].items()},
                                "bed": g(plan["bed"]), "rail_bed": g(plan["rail_bed"]),
                                "runs": [{"p": np.round(r.p, 2).tolist(), "behind": r.behind, "drops": [[np.round(shapely.ops.substring(r.line, a, b).coords, 2).tolist(), y] for a, b, y in r.drops if b > a]} for r in plan["runs"]]}))
    log("wrote", path)


from roads_files import write_all  # noqa: E402

if __name__ == "__main__":
    main()
