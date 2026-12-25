"""Road tunnels as tubes one can drive through, used by decks.py. Not a script.

The game's ground is one height per place, so a tunnel is built the other way round: the ground is sunk to the floor of the
lowest tube, the tubes stand in the ditch (floor, walls, ceiling, all solid), and the ground that was there comes back as a solid
cover, triangle by triangle at its old height. Streets, houses and trees above therefore stay exactly where they are.

Floor: at each mouth the measured ground (the terrain model shows the open ramp), from there down at no more than GRADE until
COVER metres lie over it; where tubes cross on different levels the deeper one goes below the upper one. All heights inside a
tunnel are thus made up from the street above: no open data has them.
"""
import json
from collections import defaultdict

import mapbox_earcut as earcut
import numpy as np
import shapely
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.sparse.linalg import spsolve
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, box

import bridges_lib as bl
import common
import roads_common as rc

GRADE = 0.06
CLEAR = 4.3  # free height
SLAB = 0.9  # between a ceiling and the street or tube above
PITCH = 3.7  # from floor to floor where one tube crosses another
JOIN = 12  # two tubes that overlap in plan are one floor as long as the overlap starts this near to where they fork, along the road
LOW = 2.6  # least free height, where a mouth lies shallow
STUB = 12  # metres of the open ramp before a mouth that are laid anew
FAR = 40  # metres of it that are looked at
COVER_KIND = {1: "drive_asphalt", 2: "pave_slabs", 3: "path_gravel", 4: "verge_grass", 5: "verge_grass", 6: "verge_grass", 7: "verge_grass", 9: "verge_grass", 10: "ballast"}


# ramps that the map puts over a tunnel and, ten metres on, level with it: built level, they meet it at grade
LEVEL = {k: -3 for k in ("w377556866", "w377556867", "w377556868", "w377556872", "w377556874", "w389659469", "w389659470")}  # Rheinufertunnel, Mannesmannufer


def runs(m):
    d = np.flatnonzero(np.diff(np.r_[0, np.asarray(m, int), 0]))
    return list(zip(d[::2], d[1::2]))


def is_even(parts):
    """(level, way, metres) of a group: a long motorway or trunk tunnel on one level gets an even floor."""
    return len({v[0] for v in parts}) == 1 and sum(v[2] for v in parts) > 600 and all(v[1]["class"].startswith(("motorway", "trunk")) for v in parts)


def pick(ways, family):
    """Tunnel ways to build as tubes, by index: connected groups with a street in them, or long enough to drive in."""
    idx = [k for k, (r, l) in enumerate(ways) if r.get("tunnel") and not r.get("passage") and family(r) == "car" and l.length > 0.5]
    ends = defaultdict(list)
    for n, k in enumerate(idx):
        for q in (0, -1):
            ends[key(ways[k][1].coords[q])].append(n)
    e = [(a, b) for v in ends.values() for a in v for b in v if a < b]
    tree = STRtree([ways[k][1] for k in idx])  # a slip road may end in the middle of the main road's map line
    level = lambda k: LEVEL.get(ways[k][0]["id"], min(-1, ways[k][0].get("layer") or -1))
    inner = [(n, int(m)) for n, k in enumerate(idx) for q in (0, -1) for m in tree.query(Point(ways[k][1].coords[q]), "dwithin", 0.3) if m != n and level(idx[m]) == level(k)]
    split_ = lambda e: connected_components(coo_matrix((np.ones(len(e)), np.array(e, int).reshape(-1, 2).T), (len(idx), len(idx))))[1] if idx else np.zeros(0, int)
    lab, joined = split_(e), split_(e + inner)
    for g in set(joined):  # only in plain motorway tunnels; where levels lie over each other the map's own joints count
        m = joined == g
        if is_even([(level(idx[n]), ways[idx[n]][0], ways[idx[n]][1].length) for n in np.flatnonzero(m)]):
            lab[m] = lab[m].min()
    out = []
    for g in set(lab):
        ks = [idx[n] for n in np.flatnonzero(lab == g)]
        street = [k for k in ks if rc.base(ways[k][0]) != "service"]
        if street and sum(ways[k][1].length for k in ks) >= 18:
            out.append(ks)
    return out


def key(p):
    return round(p[0], 2), round(p[1], 2)


LIDS = {}  # lids.json: {way: {half}}


class Tube:
    def __init__(self, r, line, n0, wide=None):
        self.r, self.ax = r, bl.Axis(np.array(line.coords)[:, :2], 1.0)
        self.road = float(np.clip(r.get("width") or 6, 3.8, 18)) / 2 + 0.5  # half width of the carriageway
        self.half = max(self.road, wide or 0)  # to the walls; more where a street with its pavements goes under a railway
        self.layer = LEVEL.get(r["id"], min(-1, r.get("layer") or -1))
        self.i = np.arange(len(self.ax.s)) + n0
        self.rib = bl.ribbon(self.ax, -self.half * np.ones(len(self.ax.s)), self.half * np.ones(len(self.ax.s))).buffer(0)
        self.stub = False


def build(b, family):
    """b: decks.Build. Returns the ids of the ways taken; fills b.tubes (report) and b.covered (grid points under a cover)."""
    b.tubes, b.covered = [], {}
    f = common.OWN_RAW.parent / "lids.json"
    LIDS.update(json.loads(f.read_text()) if f.exists() else {})
    taken = set()
    outside = defaultdict(list)
    for r, l in b.ways:
        if not r.get("tunnel") and family(r) == "car" and l.length > 0.5:
            c = np.array(l.coords)[:, :2]
            outside[key(c[0])].append((r, c))
            outside[key(c[-1])].append((r, c[::-1]))
    all_tubes = []
    for ks in pick(b.ways, family):
        g = group(b, ks, outside)
        if g:
            taken |= {b.ways[k][0]["id"] for k in ks}
            all_tubes.append(g)
    settle_levels(b, all_tubes)
    flat = [t for g in all_tubes for t in g["tubes"]]
    if flat:
        draw(b, flat)
    b.tube_list = flat
    return taken


def group(b, ks, outside):
    G, tubes, n = b.G, [], 0
    joints = defaultdict(list)  # end point -> sample numbers
    mouths = {}  # sample number -> height

    def add(r, line):
        nonlocal n
        t = Tube(r, line, n, LIDS.get(r["id"], {}).get("half"))
        n += len(t.i)
        tubes.append(t)
        joints[key(line.coords[0])].append(t.i[0])
        joints[key(line.coords[-1])].append(t.i[-1])
        return t

    for k in ks:
        add(*b.ways[k])
    for p in list(joints):
        if not outside.get(p):
            continue
        # the terrain model blurs the bank into the ramp near a mouth: the ramp further out is measured clean, its line is carried on
        into = next(t for t in tubes if key(t.ax.p[0]) == p or key(t.ax.p[-1]) == p)
        d = into.ax.p[0] - into.ax.p[1] if key(into.ax.p[0]) == p else into.ax.p[-1] - into.ax.p[-2]
        c = onward(p, d / np.hypot(*d), outside)
        L = LineString(c).length
        s = np.arange(0, min(FAR, L) + 0.01, 1.0)
        q = np.array([LineString(c).interpolate(v).coords[0] for v in s])
        y = G.at(q[:, 0], q[:, 1], G.old)
        if not np.isfinite(y).all():
            return None
        if L < STUB + 4:
            mouths.update({n_: float(y.min()) for n_ in joints[p]})
            continue
        k = s >= STUB - 2
        slope = float(np.clip(np.polyfit(s[k], y[k], 1)[0], -0.07, 0.07))
        r = outside[p][0][0]
        stub = add(into.r | {"id": r["id"], "width": into.r.get("width") or r.get("width") or 6}, LineString(q[:STUB + 1]))
        stub.stub = True
        line = y[STUB] - slope * (stub.ax.L - stub.ax.s)
        rise = np.maximum(np.minimum(y[np.clip(np.round(stub.ax.s).astype(int), 0, len(y) - 1)], line + 0.4), line - 0.4)
        f = np.clip(stub.ax.s / STUB, 0, 1)  # from the carried-on line at the mouth to the measured ground at the outer end
        for n_, v in zip(stub.i, line * (1 - f) + rise * f):
            mouths[n_] = float(v)
        for n_ in joints[p]:
            mouths[n_] = mouths[stub.i[0]]
    body = [t for t in tubes if not t.stub]
    even = is_even([(t.layer, t.r, t.ax.L) for t in body])
    for t in body if even else ():  # ends in the middle of another tube
        for k, q in ((t.i[0], t.ax.p[0]), (t.i[-1], t.ax.p[-1])):
            for u in tubes:
                if u is t or u.stub or u.layer != t.layer or k in mouths:
                    continue
                d = np.hypot(*(u.ax.p - q).T)
                if d.min() < 0.8 and 0 < d.argmin() < len(d) - 1:
                    joints[key(q) + ("in",)] = [k, u.i[d.argmin()]]
    if len(mouths) < 1:
        b.warn.append(f"tunnel {tubes[0].r['id']} {tubes[0].r.get('name')}: no mouth inside the area, not built")
        return None
    P = np.concatenate([t.ax.p for t in tubes])
    old = np.concatenate([np.nanmin(np.stack([G.at(*(t.ax.p + t.ax.n * v).T, G.old) for v in np.linspace(-t.half, t.half, 5)]), 0) for t in tubes])
    if not np.isfinite(old).all():
        b.warn.append(f"tunnel {tubes[0].r['id']} {tubes[0].r.get('name')}: leaves the area, not built")
        return None
    e = [(i, i + 1, float(np.hypot(*(P[i + 1] - P[i])))) for t in tubes for i in t.i[:-1]]
    e += [(v[0], w, 1e-3) for v in joints.values() for w in v[1:]]
    i, j, w = (np.array(v) for v in zip(*e))
    W = coo_matrix((np.r_[w, w], (np.r_[i, j], np.r_[j, i])), (n, n)).tocsr()
    m = np.array(list(mouths))
    for t in tubes:
        t.open_ends = set() if t.stub else {k for k in (t.i[0], t.i[-1]) if k in mouths}
    return {"even": even, "tubes": tubes, "old": old, "W": W, "mouths": m, "my": np.array([mouths[k] for k in m]), "far": dijkstra(W, indices=m), "n": n, "need": np.concatenate([np.full(len(t.i), 4.0 if t.r["id"] in LEVEL else CLEAR + SLAB) for t in tubes])}


def floor_of(g):
    """Deep enough under the street, tied to the mouths, nowhere steeper than the grade allows."""
    if g["even"]:
        return even_floor(g)
    for grade in (GRADE, 0.08, 0.12, 0.16):  # short tunnels under a railway bank need no cover, but two mouths of different height a slope
        lo = (g["my"][:, None] - grade * g["far"]).max(0)
        hi = (g["my"][:, None] + grade * g["far"]).min(0)
        if (lo <= hi + 0.01).all():
            break
    y = np.minimum(np.maximum(g["old"] - g["need"], lo), hi)
    # lower envelope with the grade as its steepest slope: one run from a helper node beside the network
    n, W = g["n"], g["W"].tocoo()
    base = y.min()
    k = np.arange(n)
    A = coo_matrix((np.r_[W.data * grade + 1e-9, y - base + 1e-6], (np.r_[W.row, np.full(n, n)], np.r_[W.col, k])), (n + 1, n + 1)).tocsr()
    y = dijkstra(A, indices=n)[:n] + base
    # soft changes of slope, over joints too; the mouths stay
    C = coo_matrix((1 / (W.data + 0.2), (W.row, W.col)), (n, n)).tocsr()
    deg = np.asarray(C.sum(1)).ravel()
    for _ in range(15):
        y = 0.4 * y + 0.6 * (C @ y) / deg
        y[g["mouths"]] = g["my"]
    for t in g["tubes"]:
        t.y = y[t.i]
    g["y"], g["grade"] = y, grade


def even_floor(g):
    """The same for a long tunnel on one level, for driving fast: an even run from mouth to mouth, dips rounded."""
    for grade in (GRADE, 0.08, 0.12, 0.16):  # short tunnels under a railway bank need no cover, but two mouths of different height a slope
        lo = (g["my"][:, None] - grade * g["far"]).max(0)
        hi = (g["my"][:, None] + grade * g["far"]).min(0)
        if (lo <= hi + 0.01).all():
            break
    top = np.maximum(g["old"] - g["need"], lo)  # no higher than this
    # an even run from mouth to mouth: a floor that follows the street above would climb 3 m behind every portal
    n, W = g["n"], g["W"].tocoo()
    L = coo_matrix((1 / (W.data + 0.01), (W.row, W.col)), (n, n)).tocsr()
    one = coo_matrix((n, n)).tocsr()  # tubes side by side are one floor: held together firmly
    if g.get("tie"):
        p, q = (np.array([v[k] for v in g["tie"]]) for k in (0, 1))
        one = coo_matrix((np.full(2 * len(p), 3.0), (np.r_[p, q], np.r_[q, p])), (n, n)).tocsr()
        L = L + one
    free = np.setdiff1d(np.arange(n), g["mouths"])
    even = np.empty(n)
    even[g["mouths"]] = g["my"]
    if len(free):
        A = diags(np.asarray(L.sum(1)).ravel()[free]) - L[free][:, free]
        even[free] = spsolve(A.tocsc(), L[free][:, g["mouths"]] @ g["my"])
    y = np.minimum(np.minimum(top, even), hi)
    # lower envelope with the grade as its steepest slope: one run from a helper node beside the network
    base = y.min()
    k = np.arange(n)
    A = coo_matrix((np.r_[W.data * grade + 1e-9, y - base + 1e-6], (np.r_[W.row, np.full(n, n)], np.r_[W.col, k])), (n + 1, n + 1)).tocsr()
    y = dijkstra(A, indices=n)[:n] + base
    # soft changes of slope, over joints too; the mouths stay
    C = coo_matrix((1 / (W.data + 0.2), (W.row, W.col)), (n, n)).tocsr() + one
    deg = np.asarray(C.sum(1)).ravel()
    for k in (120, 40, 10):
        for _ in range(k):
            y = 0.4 * y + 0.6 * (C @ y) / deg
            y[g["mouths"]] = g["my"]
        # the rounding lifts the bottom of a dip under its bridge: the whole dip goes down by that much, running out over 25 m
        high = np.flatnonzero(y > top + 0.05)
        if len(high):
            f = np.clip(1 - dijkstra(g["W"], indices=high, limit=25) / 25, 0, 1)
            y = y - ((y - top)[high][:, None] * f * f * (3 - 2 * f)).max(0) * np.clip(g["far"].min(0) / 15, 0, 1)
        y[g["mouths"]] = g["my"]
    for t in g["tubes"]:
        t.y = y[t.i]
    g["y"], g["grade"] = y, grade


def onward(p, d, outside):
    """The road outside a mouth, over several map ways where it is cut, FAR metres long: always the one that goes straightest on."""
    c = [np.array(p, float)]
    done = 0.0
    seen = set()
    while done < FAR:
        best = None
        for r, q in outside.get(key(c[-1]), []):
            v = np.array(LineString(q).interpolate(min(6, LineString(q).length)).coords[0]) - q[0]
            v = v / max(np.hypot(*v), 1e-6)
            if r["id"] not in seen and v @ d > 0.5 and (best is None or v @ d > best[0]):
                best = (v @ d, r["id"], q)
        if best is None:
            break
        seen.add(best[1])
        c += list(best[2][1:])
        done += LineString(best[2]).length
        d = c[-1] - c[-2]
        d = d / np.hypot(*d)
    return np.array(c) if len(c) > 1 else np.array([c[0], c[0] + d * 0.5])


def settle_levels(b, groups):
    """Tubes that lie over one another in plan: near a joint, or on one level of the map, they are one floor; else the lower one goes under."""
    flat = [(g, t) for g in groups for t in g["tubes"]]
    tree = STRtree([t.rib for _, t in flat])
    pairs = []
    for g in groups:
        g["tie"] = []
        for t in g["tubes"]:
            t.net = dijkstra(g["W"], indices=t.i, limit=JOIN)
    for a, (g, t) in enumerate(flat):
        for k in tree.query(t.rib, "intersects"):
            h, u = flat[k]
            if k == a:
                continue
            d = np.hypot(*(t.ax.p[:, None] - u.ax.p[None]).transpose(2, 0, 1))
            j = d.argmin(1)
            near = d[np.arange(len(j)), j]
            over = near < t.half + u.half + 0.4
            one = np.zeros(len(j), bool)
            if g is h:
                fork = np.isfinite(t.net[np.arange(len(j)), u.i[j]])
                for p, q in runs(over):
                    one[p:q] = fork[p:q].any()
            if g is h and t.layer == u.layer:
                one = over
            g["tie"] += [(int(p), int(q), 0.05 + 0.2 * float(w)) for p, q, w in zip(t.i[one], u.i[j[one]], near[one])] if g is h else []
            if u.layer > t.layer and (over & ~one).any():
                pairs.append((g, t, h, u, j, over & ~one))
    for g in groups:
        if g["tie"]:
            p, q, w = (np.array(v) for v in zip(*g["tie"]))
            W = g["W"].tocoo()
            r, c, v = np.r_[W.row, p, q], np.r_[W.col, q, p], np.r_[W.data, w, w]
            o = np.lexsort((v, c, r))
            r, c, v = r[o], c[o], v[o]
            first = np.r_[True, (np.diff(r) != 0) | (np.diff(c) != 0)]
            g["W"] = coo_matrix((v[first], (r[first], c[first])), (g["n"], g["n"])).tocsr()
            g["far"] = dijkstra(g["W"], indices=g["mouths"])
        floor_of(g)
    rank = {id(t): 0 for _, t in flat}  # how many tubes lie over this one at most
    for _, t, _, u, _, _ in sorted(pairs, key=lambda q: -q[1].layer):
        rank[id(t)] = max(rank[id(t)], rank[id(u)] + 1)
    for _ in range(25):
        moved = set()
        for g, t, h, u, j, m in pairs:
            need = np.where(m, np.minimum(g["need"][t.i] + np.maximum(t.y - (u.y[j] - PITCH), 0), CLEAR + SLAB + rank[id(t)] * (PITCH + 0.8)), 0)
            if (m & (t.y > u.y[j] - PITCH + 0.05)).any() and (need > g["need"][t.i] + 0.03).any():
                g["need"][t.i] = np.maximum(g["need"][t.i], need)
                moved.add(id(g))
        if not moved:
            break
        for g in groups:
            if id(g) in moved:
                floor_of(g)
    for g, t, h, u, j, m in pairs:
        gap = (u.y[j] - t.y)[m]
        if gap.min() < 2.9:
            k = np.flatnonzero(m)[gap.argmin()]
            b.warn.append(f"tunnel {t.r['id']} {t.r.get('name')} under {u.r['id']} {u.r.get('name')}: only {gap.min():.1f} m between the floors at {np.round(t.ax.p[k]).tolist()}, grade {g['grade']}")


def draw(b, tubes):
    G, S = b.G, b.S
    before = G.now.copy()
    tree = STRtree([t.rib for t in tubes])
    for t in tubes:
        ax, half = t.ax, t.half
        o = np.ones(len(ax.s))
        t.top = np.nanmin(np.stack([G.at(*(ax.p + ax.n * v).T, before) for v in np.linspace(-half, half, int(2 * half) + 2)]), 0)
        t.top = np.minimum(t.top, np.minimum(np.r_[t.top[1:], t.top[-1]], np.r_[t.top[0], t.top[:-1]]))  # a bank is steep along the road too
        t.roof = np.minimum(t.y + CLEAR, t.top - 0.3)
        for k in tree.query(t.rib, "intersects"):  # and below the floor of a tube above
            u = tubes[k]
            d = np.hypot(*(ax.p[:, None] - u.ax.p[None]).transpose(2, 0, 1))
            j = d.argmin(1)
            up = (d[np.arange(len(j)), j] < half + u.half + 0.4) & (u.y[j] - t.y > 2.4)
            t.roof = np.where(up, np.minimum(t.roof, u.y[j] - 0.3), t.roof)
        t.closed = (t.roof - t.y >= LOW) & (not t.stub)
        for a, c in runs(~t.closed):  # a short gap between two covered parts is a dip of the measured ground, not a hole
            if a > 0 and c < len(o) and c - a < 25:
                t.closed[a:c] = True
        for k, e in ((0, t.i[0]), (-1, t.i[-1])):
            t.closed[k] &= e not in t.open_ends
        t.roof = np.maximum(t.roof, t.y + LOW)
        # sink the ground
        x0, z0, x1, z1 = t.rib.bounds
        gx, gz = (v.ravel() for v in np.meshgrid(np.arange(np.floor(x0 / 2) * 2 - 2, x1 + 4, 2), np.arange(np.floor(z0 / 2) * 2 - 2, z1 + 4, 2)))
        m = shapely.distance(t.rib, shapely.points(gx, gz)) < 2.1
        for q, o_, last in ((0, t.i[0], ax.p[0] - ax.p[1]), (-1, t.i[-1], ax.p[-1] - ax.p[-2])):  # the road beyond the outer end keeps its ground
            if o_ in t.open_ends or (t.stub and q == -1):
                m &= (np.stack([gx, gz], 1) - ax.p[q]) @ (last / np.hypot(*last)) < 0.3
        gx, gz = gx[m], gz[m]
        k = shapely.STRtree(shapely.points(ax.p)).nearest(shapely.points(gx, gz))
        j, i = np.round((gz - G.o[1]) / 2).astype(int), np.round((gx - G.o[0]) / 2).astype(int)
        ok = (j >= 0) & (i >= 0) & (j < G.now.shape[0]) & (i < G.now.shape[1])
        np.minimum.at(G.now, (j[ok], i[ok]), (t.y[k][ok] - 0.08).astype(np.float32))
    ids = {t.r["id"] for t in tubes if not t.stub}
    near = shapely.union_all([t.rib for t in tubes if t.stub] or [Polygon()]).buffer(3)
    streets = shapely.multipolygons([g for r, l in b.ways if r["id"] not in ids and not r.get("tunnel") and not r.get("bridge") and rc.base(r) in rc.CAR and l.intersects(near)
                                     for g in shapely.get_parts(l.buffer((r.get("width") or 5) / 2 - 0.3, cap_style="flat")) if g.geom_type == "Polygon"])
    shapely.prepare(streets)
    for n, t in enumerate(tubes):
        ax, half, o = t.ax, t.half, np.ones(len(t.ax.s))
        P = (ax.p, ax.n, ax.s)
        col = lambda v, h: np.stack([v * o, np.broadcast_to(h, len(o))], 1)
        S.sweep("road_asphalt", *P, np.stack([col(-t.road, t.y), col(t.road, t.y)], 1), solid=True)
        if half > t.road + 0.3:
            S.sweep("pave_slabs", *P, np.stack([col(-half, t.y + 0.1), col(-t.road, t.y + 0.1), col(-t.road, t.y - 0.02)], 1), solid=True)
            S.sweep("pave_slabs", *P, np.stack([col(t.road, t.y - 0.02), col(t.road, t.y + 0.1), col(half, t.y + 0.1)], 1), solid=True)
        others = [tubes[k] for k in tree.query(t.rib.buffer(0.3), "intersects") if k != n]
        for sg in (-1, 1):
            w = ax.p + ax.n * (sg * half)
            free = np.ones(len(o), bool)
            for u in others:  # no wall where another tube at this height lies beside or runs in
                d = np.hypot(*(w[:, None] - u.ax.p[None]).transpose(2, 0, 1))
                j = d.argmin(1)
                free &= ~(shapely.contains_xy(u.rib.buffer(0.35), w[:, 0], w[:, 1]) & (np.abs(u.y[j] - t.y) < 2.4))
            if len(streets.geoms):  # no breast wall across a street that joins right before the mouth
                free &= t.closed | ~shapely.contains_xy(streets, *(ax.p + ax.n * (sg * (half + 0.25))).T)
            old = G.at(w[:, 0], w[:, 1], before)
            open_top = np.maximum(old + np.where(old - t.y > 0.8, 0.8, 0.05), t.y + 0.05)  # breast wall round an open mouth
            top = np.where(t.closed, t.roof, open_top)
            for q in (t.closed, ~t.closed):
                for a, c in runs(free & q):
                    a, c = a - 1 if a and free[a - 1] else a, c + 1 if c < len(o) and free[c] else c
                    if c - a < 2:
                        continue
                    s = slice(a, c)
                    rows = [np.stack([np.full(c - a, sg * half), h[s]], 1) for h in ((top, t.y - 0.3) if sg < 0 else (t.y - 0.3, top))]
                    S.sweep("concrete_light", ax.p[s], ax.n[s], ax.s[s], np.stack(rows, 1), mask=[0.4, 1], solid=True)
        for a, c in runs(t.closed):
            if c - a < 2:
                continue
            s, m = slice(a, c), np.ones(c - a)
            S.sweep("soffit", ax.p[s], ax.n[s], ax.s[s], np.stack([np.stack([half * m, t.roof[s]], 1), np.stack([-half * m, t.roof[s]], 1)], 1), mask=[0.3, 1], solid=True)
            for i, back in ((a, True), (c - 1, False)):
                inside = any(shapely.contains_xy(u.rib, *(ax.p[i] + (ax.p[i] - ax.p[min(max(i + (1 if back else -1), 0), len(o) - 1)]) * 1.5)) and np.abs(u.y - t.y[i]).min() < 2 and u.closed.any() for u in others)
                if inside:  # joint in the tunnel, not a mouth
                    continue
                l, r = ax.p[i] - ax.n[i] * (half + 0.3), ax.p[i] + ax.n[i] * (half + 0.3)
                u, v = float(t.roof[i]), float(max(t.top[i] + 0.9, t.roof[i] + 0.6))
                S.face("concrete", [[l[0], u, l[1]], [r[0], u, r[1]], [r[0], v, r[1]], [l[0], v, l[1]]], solid=True, normal=np.array([ax.n[i][1], 0, -ax.n[i][0]]) * (-1 if back else 1), mask=0.4)
            for v in np.arange(ax.s[a] + 4, ax.s[c - 1] - 1, 12.0):  # lamps
                i = int(np.searchsorted(ax.s, v))
                S.box("tunnel_lamp", ax.p[i], ax.n[i], (0.35, 1.8), t.roof[i] - 0.14, t.roof[i] - 0.02, solid=False, mask=(0, 0))
        lines(S, t)
        b.tubes.append({"way": t.r["id"], "name": t.r.get("name") or t.r.get("ref"), "class": t.r["class"], "layer": t.layer, "metres": round(ax.L), "closed": round(float(t.closed.mean() * ax.L)), "stub": t.stub,
                        "steepest": round(float(np.abs(np.gradient(t.y, ax.s)).max()) if len(o) > 2 else 0, 3), "low": round(float((t.roof - t.y)[t.closed].min()), 2) if t.closed.any() else None,
                        "line": [[round(float(v), 2) for v in (ax.p[i][0], t.y[i], ax.p[i][1])] for i in sorted({*range(0, len(o), 4), len(o) - 1})]})
    cover(b, tubes, before)


def lines(S, t):
    """Lane lines and edge lines on the floor."""
    lanes = int(t.r.get("lanes") or (1 if t.r.get("oneway") else 2))
    w = 2 * t.road - 1.0
    ax = t.ax
    if len(ax.s) < 3 or t.stub:
        return

    def put(off, wide, a, c):
        m = np.arange(np.searchsorted(ax.s, a), min(np.searchsorted(ax.s, c) + 1, len(ax.s)))
        if len(m) > 1:
            o = np.ones(len(m))
            S.sweep("mark_line", ax.p[m], ax.n[m], ax.s[m] - ax.s[m[0]], np.stack([np.stack([(off - wide / 2) * o, t.y[m] + 0.012], 1), np.stack([(off + wide / 2) * o, t.y[m] + 0.012], 1)], 1))
    for i in range(1, lanes):
        for a in np.arange(1, ax.L - 1, 9.0):
            put(-w / 2 + w * i / lanes, 0.12, a, min(a + 3, ax.L))
    for off in (-w / 2, w / 2):
        put(off, 0.12, 0, ax.L)


def cover(b, tubes, before):
    """The old ground over the sunk grid cells, except over open mouths."""
    G, S = b.G, b.S
    sunk = before - G.now > 0.02
    if not sunk.any():
        return
    ditch = []
    for t in tubes:
        for a, c in runs(~t.closed):
            a, c = max(a - 1, 0), min(c + 1, len(t.ax.s))
            if c - a > 1:
                q = np.stack([t.ax.p[a:c] - t.ax.n[a:c] * t.half, t.ax.p[a:c] + t.ax.n[a:c] * t.half], 1)
                if t.i[0] in t.open_ends and a == 0:  # no ramp piece before this mouth: cut the bank a little further out
                    q = np.concatenate([q[:1] + (q[:1] - q[1:2]) * 3, q])
                if t.i[-1] in t.open_ends and c == len(t.ax.s):
                    q = np.concatenate([q, q[-1:] + (q[-1:] - q[-2:-1]) * 3])
                ditch += list(shapely.make_valid(shapely.polygons(np.stack([q[:-1, 0], q[:-1, 1], q[1:, 1], q[1:, 0]], 1))))
    ditch = shapely.union_all(ditch).buffer(0.6, join_style="mitre").buffer(-0.5, join_style="mitre") if ditch else Polygon()  # no slivers left where two pieces meet
    shapely.prepare(ditch)
    J, I = np.nonzero(sunk[:-1, :-1] | sunk[1:, :-1] | sunk[:-1, 1:] | sunk[1:, 1:])
    classes = {}
    out = defaultdict(list)
    for j, i in zip(J, I):
        c = np.array([[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]])
        y = before[c[:, 1], c[:, 0]]
        s = sunk[c[:, 1], c[:, 0]]
        if not np.isfinite(y).all():
            continue
        q = c * 2.0 + G.o
        for tri in ((0, 2, 1), (1, 2, 3)):
            if not s[list(tri)].any():
                continue
            f, h = q[list(tri)], y[list(tri)]
            shape = Polygon(f)
            pieces = [f]
            if shapely.intersects(ditch, shape):
                pieces = []
                for g in shapely.get_parts(shape.difference(ditch)):
                    if g.geom_type == "Polygon" and g.area > 0.01:
                        rings = [np.array(k.coords)[:-1] for k in (g.exterior, *g.interiors)]
                        v = np.concatenate(rings)
                        pieces += list(v[earcut.triangulate_float64(v, np.cumsum([len(k) for k in rings]).astype(np.uint32)).reshape(-1, 3)])
            A = np.c_[f, np.ones(3)]
            k = np.linalg.solve(A, h.astype(float))
            for v in pieces:
                pos = np.stack([v[:, 0], np.c_[v, np.ones(3)] @ k, v[:, 1]], 1)
                m = v.mean(0)
                out[COVER_KIND.get(ground_class(b, classes, *m), "drive_asphalt")].append(pos)
    for kind, l in out.items():
        pos = np.stack(l)
        fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0])
        fn[fn[:, 1] < 0] *= -1
        fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-9)
        S._put(kind, pos, np.repeat(fn[:, None], 3, 1), pos[..., [0, 2]].copy(), np.zeros((len(pos), 3, 2)) + [0, 1], True)
    pts = np.argwhere(sunk)
    xy = pts[:, ::-1] * 2.0 + G.o
    keep = ~shapely.contains_xy(ditch, xy[:, 0], xy[:, 1]) if not ditch.is_empty else np.ones(len(pts), bool)
    b.covered = {(int(x), int(z)): round(float(before[j, i]), 3) for (j, i), (x, z) in zip(pts[keep], xy[keep])}


def ground_class(b, cache, x, z):
    from PIL import Image
    t = f"{int(x // 500)}_{int(z // 500)}"
    if t not in cache:
        f = b.a.world / "tiles" / t / "surface.png"
        cache[t] = np.array(Image.open(f)) if f.exists() else None
    if cache[t] is None:
        return 1
    n = cache[t].shape[0]
    return int(cache[t][min(int((z % 500) / 500 * n), n - 1), min(int((x % 500) / 500 * n), n - 1)])
