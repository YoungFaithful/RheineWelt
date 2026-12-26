"""Motorway corridors, step 2a: the roads as smooth lines with widths and heights.

Ways of the map are joined to chains (one carriageway of a motorway, one slip road, one street), resampled
every STEP metres and smoothed in plan. `solve` gives every station a height: close to the terrain, free on
bridges and in tunnels, equal where two chains run into each other, far enough apart where they cross, and
smooth in between (one least-squares system for all chains of the region).

The order of `chains` is the order of precedence: motorways, slip roads, streets by class. Where two of them
share ground the earlier one is drawn and gives the height.
"""
from collections import defaultdict

import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as spl
import shapely
from scipy.ndimage import gaussian_filter1d, maximum_filter1d
from scipy.spatial import cKDTree

STEP = 5.0
STREETS = ["trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street", "service", "track", "path"]
LANE = {"trunk": 3.5, "primary": 3.4, "secondary": 3.3, "tertiary": 3.2}
#: metres of room under a deck, and thickness of the deck, by kind
ROOM = 4.65
THICK = {"main": 1.15, "link": 1.05, "road": 0.95, "path": 0.9, "rail": 1.2}


def num(v, default=None):
    try:
        return float(str(v).split(";")[0].split()[0].replace(",", "."))
    except (ValueError, IndexError):
        return default


def kind_of(t):
    h = t.get("highway", "")
    if h == "motorway":
        return "main"
    if h == "motorway_link":
        return "link"
    if h in STREETS[:12]:
        return "road"
    if h in ("track", "path", "footway", "cycleway", "bridleway", "steps", "pedestrian"):
        return "path"
    return "rail" if t.get("railway") in ("rail", "light_rail", "tram", "narrow_gauge") else None


def left_edge(t, n, w):
    """Metres from the way's line to the left edge of its leftmost lane: `placement` says it, else the line is the middle."""
    v = t.get("placement", "").split(":")
    k = num(v[1]) if len(v) == 2 else None
    if k is None or t.get("_flipped"):
        return n * w / 2
    return {"left_of": k - 1, "middle_of": k - 0.5, "right_of": k}.get(v[0], n / 2) * w


def section(t):
    """lanes, lane width, paved metres left and right of the way's line"""
    return section_at(t)[:4]


def section_at(t):
    """`section` and the metres from the line to the left edge of the lanes"""
    k, h = kind_of(t), t.get("highway", "")
    n = num(t.get("lanes"))
    if k == "main":
        n = int(n or 2)
        w = 3.75 if n <= 3 else 3.5
        a = left_edge(t, n, w)
        return n, w, a + 0.9, n * w - a + (2.6 if t.get("shoulder") != "no" else 0.9), a
    if k == "link":
        n = int(n or 1)
        w = 3.75 if n == 1 else 3.5
        a = left_edge(t, n, w)
        return n, w, a + 0.7, n * w - a + 1.5, a
    if k == "road":
        n = int(n or (1 if t.get("oneway") == "yes" and h.endswith("_link") else 2))
        w = LANE.get(h.removesuffix("_link"), 2.9) if h != "service" else 2.4
        m = 0.35 if h not in ("trunk", "primary") else 0.6
        return n, w, n * w / 2 + m, n * w / 2 + m, n * w / 2
    if k == "rail":
        return 1, 2.9, 2.2, 2.2, 1.45
    return 1, 2.6, 1.5, 1.5, 1.3


class Chain:
    def __init__(self, kind, ways, nodes, pts):
        """ways: [(id, tags, first point, last point)] in driving direction, pts (n, 2) and nodes the joined line"""
        self.kind, self.ways, self.cls = kind, ways, ways[0][1].get("highway") or "rail"
        raw_s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
        self.L = raw_s[-1]
        n = max(2, int(round(self.L / STEP)) + 1)
        self.s = np.linspace(0, self.L, n)
        self.ds = self.s[1]
        self.raw, self.raw_s, self.nodes = pts, raw_s, nodes
        p = np.stack([np.interp(self.s, raw_s, pts[:, a]) for a in (0, 1)], 1)
        sig = (10 if kind in ("main", "link") else 5) / self.ds
        if n > 4:
            pad = int(4 * sig) + 1
            q = np.concatenate([2 * p[0] - p[1:pad + 1][::-1], p, 2 * p[-1] - p[-pad - 1:-1][::-1]]) if n > pad + 1 else None
            if q is not None:  # smoothed twice against itself: round bends keep their radius; the ends stay
                g = gaussian_filter1d(q, sig, axis=0)
                p = (2 * g - gaussian_filter1d(g, sig, axis=0))[pad:-pad]
        self.p = p
        # way by station, and what it says
        ends = np.array([raw_s[b] for *_, b in ways])
        self.way = np.minimum(np.searchsorted(ends, self.s, side="right"), len(ways) - 1)
        sec = np.array([section_at(w[1]) for w in ways], float)
        self.lanes, self.lw = sec[self.way, 0].astype(int), sec[self.way, 1]
        wide = 25 / self.ds
        self.wl, self.wr, self.la = (gaussian_filter1d(sec[self.way, c], wide, mode="nearest") for c in (2, 3, 4))
        self.lb = gaussian_filter1d(self.lanes * self.lw, wide, mode="nearest") - self.la  # to the right edge of the lanes
        # where a lane is added the paving is wide enough before the lane counts, not half of it
        early = gaussian_filter1d(maximum_filter1d(self.lanes * self.lw, 2 * int(np.ceil(16 / self.ds)) + 1), 8 / self.ds, mode="nearest")
        self.wr = np.maximum(self.wr, early - self.la + 0.2)
        self.median = np.full(n, np.nan)  # metres between the paving of this and the opposite carriageway
        self.meets = []
        bridge = np.array([w[1].get("bridge") not in (None, "no") for w in ways])
        tunnel = np.array([w[1].get("tunnel") not in (None, "no", "building_passage") for w in ways])
        layer = np.array([int(num(w[1].get("layer"), 0)) for w in ways])
        self.bridge, self.tunnel = bridge[self.way], tunnel[self.way]
        self.layer = np.where(layer[self.way] != 0, layer[self.way], self.bridge.astype(int) - self.tunnel.astype(int))
        self.joint = [False, False]  # ends on the border of a square that is there already
        self.h = self.g = None
        self.frame()

    def frame(self):
        d = np.gradient(self.p, axis=0)
        self.d = d / np.maximum(np.hypot(*d.T), 1e-9)[:, None]
        self.n = np.stack([-self.d[:, 1], self.d[:, 0]], 1)  # to the right
        self.tree = cKDTree(self.p)
        turn = np.unwrap(np.arctan2(self.d[:, 1], self.d[:, 0]))
        self.bend = gaussian_filter1d(np.gradient(turn, self.s), 3) if len(turn) > 3 else np.zeros(len(turn))  # + = to the right

    def at_node(self, k):
        """Smoothed place of raw point k."""
        return np.array([np.interp(self.raw_s[k], self.s, self.p[:, a]) for a in (0, 1)])

    def pull_ends(self, first=None, last=None, reach=40.0):
        for target, i, w in ((first, 0, np.clip(1 - self.s / min(reach, self.L), 0, 1)), (last, -1, np.clip(1 - (self.L - self.s) / min(reach, self.L), 0, 1))):
            if target is not None:
                w = w * w * (3 - 2 * w)
                self.p = self.p + w[:, None] * (np.asarray(target) - self.p[i])
        self.frame()

    def local(self, q, near=None):
        """For points q: distance along, distance to the right, metres off the end (0 = beside the chain)."""
        q = np.asarray(q, float)
        _, i = self.tree.query(q)
        r = q - self.p[i]
        t = (r * self.d[i]).sum(1)
        i2 = np.clip(i + np.sign(t).astype(int), 0, len(self.s) - 1)
        e = self.p[i2] - self.p[i]
        l2 = (e * e).sum(1)
        f = np.where(l2 > 0, np.clip((r * e).sum(1) / np.where(l2 > 0, l2, 1), 0, 1), 0)
        base = self.p[i] + f[:, None] * e
        nn = self.n[i] * (1 - f)[:, None] + self.n[i2] * f[:, None]
        lat = ((q - base) * nn).sum(1)
        s = self.s[i] + f * (self.s[i2] - self.s[i])
        off = np.where((i2 == i) & ((i == 0) | (i == len(self.s) - 1)), np.abs(t), 0)
        return s, lat, off

    def val(self, name, s):
        return np.interp(s, self.s, getattr(self, name))

    def flag(self, name, s):
        return getattr(self, name)[np.clip(np.rint(np.asarray(s) / self.ds).astype(int), 0, len(self.s) - 1)]

    def inside(self, q, margin=0.0):
        """How far points lie inside the paved width (positive), minus `margin`."""
        s, lat, off = self.local(q)
        beside = np.minimum(self.val("wl", s) + lat, self.val("wr", s) - lat)
        return np.where(off > 0.01, np.minimum(-off, beside), beside) - margin  # past the end a point can lie far to the side as well

    def line(self):
        return shapely.LineString(self.p)


def join(ways):
    """Ways [(id, tags, pts, nodes)] of one kind to chains; one-way ones only head to tail."""
    ways = {w[0]: w for w in ways if len(w[2]) > 1}
    ends = defaultdict(list)
    for w in ways.values():
        ends[w[3][0]].append((w[0], 0))
        ends[w[3][-1]].append((w[0], 1))
    one = lambda t: t.get("oneway") in ("yes", "1", "true") or t.get("highway", "").startswith("motorway") or t.get("junction") == "roundabout"
    used, out = set(), []

    def grow(pts, nodes, seq, forward):
        while True:
            node, tip, inner = (nodes[-1], pts[-1], pts[-2]) if forward else (nodes[0], pts[0], pts[1])
            d = (tip - inner) / max(np.hypot(*(tip - inner)), 1e-6)
            t0 = seq[-1 if forward else 0][1]
            best = None
            for wid, end in ends[node]:
                if wid in used:
                    continue
                _, t, p, _ = ways[wid]
                if one(t) != one(t0) or (one(t) and end != (0 if forward else 1)):
                    continue
                if t.get("highway") != t0.get("highway") or t.get("railway") != t0.get("railway"):
                    continue
                q = p if end == 0 else p[::-1]
                e = (q[1] - q[0]) / max(np.hypot(*(q[1] - q[0])), 1e-6)
                c = float(d @ e)
                if c > 0.7:
                    c += 0.5 * (t.get("ref") == t0.get("ref"))
                    if best is None or c > best[0]:
                        best = (c, wid, end)
            if best is None:
                return pts, nodes, seq
            _, wid, end = best
            used.add(wid)
            _, t, p, nd = ways[wid]
            if end == 1:
                p, nd = p[::-1], nd[::-1]
            if forward:
                pts, nodes, seq = np.concatenate([pts, p[1:]]), nodes + nd[1:], seq + [(wid, t, len(p) - 1, end)]
            else:
                pts, nodes, seq = np.concatenate([p[::-1][:-1], pts]), nd[::-1][:-1] + nodes, [(wid, t, len(p) - 1, 1 - end)] + seq

    for w in sorted(ways.values(), key=lambda w: w[0]):
        if w[0] in used:
            continue
        used.add(w[0])
        a = grow(w[2], list(w[3]), [(w[0], w[1], len(w[2]) - 1, 0)], True)
        a = grow(*a, False)
        pts, nodes, seq = a
        k, tab = 0, []
        for wid, t, n, flipped in seq:
            tab.append((wid, t | ({"_flipped": True} if flipped else {}), k, k + n))
            k += n
        out.append((pts, nodes, tab))
    return out


def pieces(pts, nodes, tab, region):
    """The parts of a joined line inside a region; cut points lie on the straight line of the map."""
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
    spans = []  # by hand, segment by segment: a slip road may cross itself
    for i in range(len(pts) - 1):
        seg = shapely.LineString(pts[i:i + 2])
        for g in shapely.get_parts(seg.intersection(region)):
            if g.geom_type == "LineString" and g.length > 1e-6:
                a, b = sorted(s[i] + seg.project(shapely.Point(c)) for c in (g.coords[0], g.coords[-1]))
                if spans and a - spans[-1][1] < 0.02:
                    spans[-1][1] = b
                else:
                    spans.append([a, b])
    for a, b in spans:
        if b - a < 4:
            continue
        ks = np.flatnonzero((s > a + 0.05) & (s < b - 0.05))
        at = lambda v: np.array([np.interp(v, s, pts[:, c]) for c in (0, 1)])
        near = lambda v: int(np.argmin(np.abs(s - v)))
        n0, n1 = ((near(v) if abs(s[near(v)] - v) <= 0.05 else None) for v in (a, b))
        P = np.concatenate([[pts[n0] if n0 is not None else at(a)], pts[ks], [pts[n1] if n1 is not None else at(b)]])
        N = [nodes[n0] if n0 is not None else None] + [nodes[k] for k in ks] + [nodes[n1] if n1 is not None else None]
        S = np.concatenate([[a], s[ks], [b]])
        W = []
        for wid, t, i, j in tab:
            lo, hi = max(a, s[i]), min(b, s[j])
            if hi - lo > 0.05:
                W.append((wid, t, int(np.argmin(np.abs(S - lo))), int(np.argmin(np.abs(S - hi)))))
        if W:
            yield P, N, W, (n0 is None, n1 is None)


def halves(c):
    """A chain that crosses itself (a slip road turning over its own beginning, a closed ring) as two that do not."""
    n = len(c.s)
    hit = None
    seg = shapely.linestrings(np.stack([c.p[:-1], c.p[1:]], 1))
    for i, j in zip(*shapely.STRtree(seg).query(seg, "intersects")):
        if j > i + 8 and (hit is None or j - i < hit[1] - hit[0]):
            hit = (i, j)
    if hit is None and c.kind in ("main", "link"):  # comes back beside itself: a loop that passes under its own beginning
        near = np.array(sorted(cKDTree(c.p).query_pairs(float(c.wl.max() + c.wr.max()))))
        if len(near):
            near = near[near[:, 1] - near[:, 0] > 90 / c.ds]
        if len(near):
            hit = tuple(near[np.argmin(near[:, 1] - near[:, 0])])
    if hit is None:
        return [c]
    k = (hit[0] + hit[1]) // 2
    out = []
    for lo, hi in ((0, k), (k, n - 1)):
        h = object.__new__(Chain)
        h.__dict__.update(c.__dict__)
        for name in ("p", "way", "lanes", "lw", "wl", "wr", "la", "lb", "median", "bridge", "tunnel", "layer"):
            setattr(h, name, getattr(c, name)[lo:hi + 1].copy())
        h.s = c.s[lo:hi + 1] - c.s[lo]
        h.L = h.s[-1]
        a, b = c.s[lo], c.s[hi]
        ks = np.flatnonzero((c.raw_s > a + 0.05) & (c.raw_s < b - 0.05))
        S = np.concatenate([[a], c.raw_s[ks], [b]])
        first, last = lo == 0, hi == n - 1
        h.raw = np.stack([np.interp(S, c.raw_s, c.raw[:, x]) for x in (0, 1)], 1)
        h.nodes = [c.nodes[0] if first else f"half{id(c)}"] + [c.nodes[q] for q in ks] + [c.nodes[-1] if last else f"half{id(c)}"]
        h.raw_s = S - a
        h.ways = []
        for wid, t, i, j in c.ways:
            x, y = max(a, c.raw_s[i]), min(b, c.raw_s[j])
            if y - x > 0.05:
                h.ways.append((wid, t, int(np.argmin(np.abs(S - x))), int(np.argmin(np.abs(S - y)))))
        h.cut = (c.cut[0] and first, c.cut[1] and last)
        h.way = np.clip(h.way - h.way.min(), 0, len(h.ways) - 1)
        h.frame()
        out.append(h)
    out[0].after = out[1]
    return [q for h in out for q in halves(h)] if n > 40 else out


def build(ways, region, mains_only_near=None):
    """Chains in order of precedence. `region` = polygon in which roads are made."""
    groups = defaultdict(list)
    for w in ways:
        k = kind_of(w[1])
        if k and w[1].get("area") != "yes":
            groups[k].append(w)
    chains = []
    for k in ("main", "link", "road", "path", "rail"):
        made = []
        for pts, nodes, tab in join(groups[k]):
            for P, N, W, cut in pieces(pts, nodes, tab, region):
                c = Chain(k, W, N, P)
                c.cut = cut
                c.after = None
                made += halves(c)
        rank = lambda c: (STREETS.index(c.cls) if c.cls in STREETS else 0, -c.L)
        chains += sorted(made, key=rank)
    for i, c in enumerate(chains):
        c.i = i
    # a chain that begins or ends on another one meets that one's smoothed line
    place = {}
    for c in chains:
        if isinstance(c.nodes[0], str) or isinstance(c.nodes[-1], str):
            c.raw[0], c.raw[-1] = c.p[0], c.p[-1]
        c.pull_ends(place.get(c.nodes[0]) if c.nodes[0] is not None and c.nodes[0] in place else c.raw[0], place.get(c.nodes[-1]) if c.nodes[-1] is not None and c.nodes[-1] in place else c.raw[-1])
        for k, n in enumerate(c.nodes):
            if n is not None and n not in place:
                place[n] = c.at_node(k)
    join_lanes(chains)
    return chains, place


def join_lanes(chains):
    """Where carriageways split, run together, or a slip road runs into one: whose lanes become which.

    The map lets all lines end in one point; on the road the lanes lie side by side. The lanes of every branch are
    moved to their place in the trunk, over the last 120 m. `c.meets` = what happens at the nodes, for the traffic."""
    at = defaultdict(list)
    fast = [c for c in chains if c.kind in ("main", "link")]
    for c in fast:
        c.meets = []
        for k, n in enumerate(c.nodes):
            if n is not None and not isinstance(n, str):
                at[n].append((c, k))
    index = lambda c, k: min(len(c.s) - 1, int(round(c.raw_s[k] / c.ds)))

    def side(c, first, trunk, m):
        """How far right of the trunk's line a branch lies 70 m away from the node."""
        q = c.p[min(len(c.s) - 1, int(70 / c.ds))] if first else c.p[max(0, len(c.s) - 1 - int(70 / c.ds))]
        return float((q - trunk.p[m]) @ trunk.n[m])

    def shift(c, first, edge):
        """Left edge of the lanes to `edge` metres left of the line at one end."""
        u = c.s if first else c.L - c.s
        w = np.clip(1 - u / min(120, c.L * 0.8), 0, 1)
        move(c, (edge - c.la[0 if first else -1]) * w * w * (3 - 2 * w))

    for n, here in at.items():
        ends, begins = [c for c, k in here if k == len(c.nodes) - 1], [c for c, k in here if k == 0]
        through = [(c, k) for c, k in here if 0 < k < len(c.nodes) - 1]
        for one, many, first, what in ((begins, ends, False, "runTogether"), (ends, begins, True, "split")):
            if len(one) == 1 and len(many) > 1 and not through:
                t = one[0]
                m = 0 if not first else len(t.s) - 1
                many = sorted(many, key=lambda c: side(c, first, t, m))
                before = 0
                N = int(t.lanes[m])
                for q, c in enumerate(many):
                    k = int(c.lanes[0 if first else -1])
                    f = min(before, max(0, N - k)) if q < len(many) - 1 else max(0, N - k)
                    shift(c, first, t.la[m] - f * t.lw[m])
                    t.meets.append({"node": n, "what": what, "trunk": t.i, "branch": c.i, "branchLanes": [1, k], "trunkLanes": [f + 1, min(N, f + k)]})
                    before += k
        if through:
            t, k = min(through, key=lambda v: v[0].i)
            m = index(t, k)
            for many, first, what in ((ends, False, "joins"), (begins, True, "leaves")):
                for c in many:
                    j = int(c.lanes[0 if first else -1])
                    # the count of the trunk where both are side by side: just after a join, just before an exit
                    v = min(len(t.s) - 1, max(0, m + (-3 if first else 3)))
                    N = int(t.lanes[v])
                    right = side(c, first, t, m) > 0
                    f = max(0, N - j) if right else 0
                    shift(c, first, t.la[v] - f * t.lw[v])
                    t.meets.append({"node": n, "what": what, "side": "right" if right else "left", "trunk": t.i, "branch": c.i, "branchLanes": [1, j], "trunkLanes": [f + 1, min(N, f + j)]})


def move(c, left):
    """Lanes and paving to the left by so many metres."""
    c.la, c.wl, c.lb, c.wr = c.la + left, c.wl + left, c.lb - left, c.wr - left


def medians(chains, least=2.4):
    """Opposite carriageways side by side: at least `least` metres between their lanes, and what lies between is shared."""
    mains = [c for c in chains if c.kind == "main"]
    lines = shapely.STRtree([c.line() for c in mains])

    def facing(c):
        """(metres between the left edges of the lanes, stations' partner) for every opposite carriageway"""
        for k in lines.query(c.line().buffer(25)):
            o = mains[k]
            if o is c:
                continue
            s, lat, off = o.local(c.p)
            _, i = o.tree.query(c.p)
            m = (off < 0.01) & ((c.d * o.d[i]).sum(1) < -0.8) & (lat < 0) & (np.abs(o.flag("layer", s) - c.layer) < 1)
            yield o, s, np.where(m, -lat, np.nan)

    push = {}
    for c in mains:
        need = np.zeros(len(c.s))
        for o, s, d in facing(c):
            need = np.fmax(need, (least - (d - c.la - o.val("la", s))) / 2)
        push[c.i] = gaussian_filter1d(maximum_filter1d(np.maximum(need, 0), int(120 / c.ds) | 1), 30 / c.ds, mode="nearest")
    for c in mains:
        move(c, -push[c.i])
    for c in mains:
        for o, s, d in facing(c):
            gap = d - c.la - o.val("la", s)
            c.wl = np.where(np.isnan(gap), c.wl, np.minimum(c.wl, c.la + np.clip(gap / 2 - 0.35, 0.3, 0.9)))
    for c in mains:
        for o, s, d in facing(c):
            c.median = np.fmin(c.median, d - c.wl - o.val("wl", s))


def level(c, s):
    """The layer of a chain at s; near the end of a bridge or tunnel that of the bridge: the map ends decks some metres early."""
    v = np.stack([c.flag("layer", np.clip(np.asarray(s, float) + d, 0, c.L)) for d in (0, -7, 7, -14, 14)])
    return np.take_along_axis(v, np.abs(v).argmax(0)[None], 0)[0]


def relate(chains):
    """Which stations of a chain share ground with an earlier chain (`ties`) and where chains pass over each other (`over`)."""
    lines = [c.line() for c in chains]
    index = shapely.STRtree(lines)
    ties, over = [], []  # (b, stations, a) ; (upper, station, lower, s on lower)
    for b in chains:
        for ai in sorted(index.query(lines[b.i].buffer(24))):
            a = chains[ai]
            if a.i >= b.i:
                continue
            s, lat, off = a.local(b.p)
            reach = np.where(lat > 0, a.val("wr", s) + b.wl, a.val("wl", s) + b.wr) + 1.0
            close = (np.abs(lat) < reach) & (off < 0.01)
            if not close.any():
                continue
            e = np.flatnonzero(np.diff(np.concatenate([[0], close.astype(int), [0]])))
            shared = {n for n in a.nodes if n is not None} & {n for n in b.nodes if n is not None and not isinstance(n, str)}
            sb = [b.raw_s[k] for k, n in enumerate(b.nodes) if n in shared]
            for i0, i1 in zip(e[::2], e[1::2]):
                run = np.arange(i0, i1)
                meets = any(b.s[i0] - 15 <= v <= b.s[i1 - 1] + 15 for v in sb)
                crosses = np.any(np.diff(np.sign(lat[run])) != 0)
                la, lb = a.flag("layer", s[run]), b.layer[run]
                if meets or (not crosses and np.median(np.abs((a.d[np.rint(s[run] / a.ds).astype(int)] * b.d[run]).sum(1))) > 0.9 and np.median(la) == np.median(lb) and {a.kind, b.kind} <= {"main", "link"} and np.min(np.abs(lat[run])) < 14):
                    if a.kind in ("path", "rail") or b.kind in ("path", "rail"):
                        continue
                    # a slip road that leaves a road and soon passes under it: same height at the one, room at the other
                    along = np.abs((a.d[np.rint(s[run] / a.ds).astype(int)] * b.d[run]).sum(1)) > 0.97
                    wa, wb = level(a, s[run]), level(b, b.s[run])
                    under = (wa != wb) & ~along
                    at = b.s[run]
                    # only where one truly goes across, middle over middle, away from the point they share; streets may meet on a bridge
                    turn = np.flatnonzero(np.diff(np.sign(lat[run])) != 0)
                    turn = [k for k in turn if (under[k] or under[k + 1]) and (not sb or min(abs(at[k] - v) for v in sb) > (25 if "road" in (a.kind, b.kind) else 8))]
                    under &= (np.abs(at[:, None] - at[turn][None]).min(1) < 40) if len(turn) else False
                    if under.any():
                        far = np.abs(at[:, None] - at[under][None]).min(1) > 30
                        for r in run[under]:
                            va, vb = int(wa[r - run[0]]), int(wb[r - run[0]])
                            over.append((b.i, r, a.i, s[r]) if vb > va else (a.i, int(round(s[r] / a.ds)), b.i, b.s[r]))
                        run = run[far & (np.abs(at[:, None] - np.array(sb or [at[0]])[None]).min(1) < 120)]
                        if not len(run):
                            continue
                    ties.append((b.i, run, a.i, s[run]))
                elif not crosses:  # overlaps without crossing: a slip road under the edge of a bridge, or beside the road on one level
                    up = a.flag("bridge", s[run]) | a.flag("tunnel", s[run]) | b.bridge[run] | b.tunnel[run]
                    tight = np.abs(lat[run]) < reach[run] - 1.2
                    along = np.abs((a.d[np.rint(s[run] / a.ds).astype(int)] * b.d[run]).sum(1)) > 0.95
                    # neighbours in parallel whose bridges begin some metres apart are no crossing
                    for r in run[up & tight & (la != lb) & (~along | (np.abs(lat[run]) < 0.45 * reach[run]))]:
                        va, vb = int(a.flag("layer", s[r])), int(b.layer[r])
                        over.append((b.i, r, a.i, s[r]) if vb > va else (a.i, int(round(s[r] / a.ds)), b.i, b.s[r]))
                    if {a.kind, b.kind} <= {"main", "link"} and not (up & (la != lb)).any() and tight.any():
                        ties.append((b.i, run[tight], a.i, s[run[tight]]))
                else:
                    x = run[np.argmin(np.abs(lat[run]))]
                    da, db = (int(level(c, [v])[0]) for c, v in ((a, s[x]), (b, b.s[x])))
                    if da == db and not shared:  # one number for both: then the one on a bridge is above, the one in a tunnel below
                        stand = lambda c, v: int(c.flag("bridge", [v])[0]) - int(c.flag("tunnel", [v])[0])
                        da, db = stand(a, s[x]), stand(b, b.s[x])
                    if da == db:
                        if {a.kind, b.kind} <= {"main", "link"} and not (a.flag("bridge", s[run]) | a.flag("tunnel", s[run]) | b.bridge[run] | b.tunnel[run]).any():
                            ties.append((b.i, run, a.i, s[run]))
                        continue
                    # over the whole paving and one station further: a deck that is down on the ground there sags over the hard shoulder
                    # (only streets and footpaths over the motorway: where fast roads cross, others join right beside the bridge)
                    up, low = (b, a) if db > da else (a, b)
                    more = up.kind in ("road", "path") and low.kind in ("main", "link")
                    if db > da:
                        for r in range(max(0, i0 - more), min(len(b.s), i1 + more)):
                            over.append((b.i, r, a.i, s[r]))
                    elif not more:
                        for r in run:
                            over.append((a.i, int(round(s[r] / a.ds)), b.i, b.s[r]))
                    else:
                        k = np.flatnonzero(np.abs(a.s - s[x]) < 60)
                        sl, ll, ol = b.local(a.p[k])
                        wide = np.where(ll > 0, b.val("wr", sl), b.val("wl", sl)) + np.maximum(a.wl[k], a.wr[k]) + 1 + a.ds
                        for r, v in zip(k[(np.abs(ll) < wide) & (ol < a.ds)], sl[(np.abs(ll) < wide) & (ol < a.ds)]):
                            over.append((a.i, int(r), b.i, float(v)))
    return neighbours(chains, ties, over)


def neighbours(chains, ties, over):
    """Where a bridge ends at the very point where roads split or join, the road beside it is level with it or below it: the roads
    that go on from that point say which."""
    at = {}
    for c in chains:
        for v, x in zip(c.nodes, c.raw_s):
            if v is not None and not isinstance(v, str) and c.kind != "path":
                at.setdefault(v, []).append((c.i, float(x)))
    crossed = {}
    for u, i, l, x in over:
        crossed.setdefault((u, l), []).append((chains[u].s[i], float(x)))
        crossed.setdefault((l, u), []).append((float(x), chains[u].s[i]))

    def ends(b):
        for v, e in ((chains[b].nodes[0], 0.0), (chains[b].nodes[-1], chains[b].L)):
            for c, x in at.get(v, ()):
                if c != b:
                    yield e, c, x

    known = {}

    def level_with(b, a):
        """Stations of chain b round which it is level with a, by way of the road it joins there."""
        if (b, a) not in known:
            A, out = chains[a], []
            for e, c, x in ends(b):
                C = chains[c]
                if c == a:
                    continue
                q = C.p[int(np.clip(round(x / C.ds), 0, len(C.s) - 1))]
                if C.kind == A.kind == "main":
                    s, lat, off = A.local(q[None])
                    d = C.d[int(np.clip(round(x / C.ds), 0, len(C.s) - 1))]
                    if off[0] < 0.01 and abs(lat[0]) < 45 and abs(d @ A.d[int(np.clip(round(s[0] / A.ds), 0, len(A.s) - 1))]) > 0.95:
                        out.append(e)
                elif any(abs(y - x) < 40 for v, y in zip(C.nodes, C.raw_s) if v is not None and any(k == a for k, _ in at.get(v, ()))):
                    out.append(e)
            known[b, a] = out
        return known[b, a]

    keep = []
    for u, i, l, x in over:
        if not (any(abs(chains[u].s[i] - e) < 40 for e in level_with(u, l)) or any(abs(x - e) < 40 for e in level_with(l, u))):
            keep.append((u, i, l, x))
    out = []
    for b, run, a, s in ties:
        ok = np.ones(len(run), bool)
        for one, other, st in ((b, a, chains[b].s[run]), (a, b, np.asarray(s))):
            both = {v for v in chains[other].nodes if v is not None and not isinstance(v, str)}
            joint = [y for v, y in zip(chains[one].nodes, chains[one].raw_s) if v in both]
            for e, c, x in ends(one):
                if c != other and not any(abs(y - e) < 150 for y in joint) and any(abs(y - x) < 60 for y, _ in crossed.get((c, other), ())) and not any(abs(y - x) < 40 for y in level_with(c, other)):
                    ok &= np.abs(st - e) > 80
        if ok.any():
            out.append((b, run[ok], a, np.asarray(s)[ok]))
    return out, keep


def solve(chains, ties, over, ground, fixed, log=print, beside=()):
    """Heights. ground(points) = terrain; fixed = [(chain, end 0/-1, height, slope into the chain)]; beside = [(chain, station, height)]"""
    first = np.cumsum([0] + [len(c.s) for c in chains])
    N = first[-1]
    rows, cols, vals, rhs = [], [], [], []
    m = 0

    def add(terms, r, w):
        nonlocal m
        for j, v in terms:
            rows.append(m)
            cols.append(j)
            vals.append(v * w)
        rhs.append(r * w)
        m += 1

    for c in chains:
        q = np.stack([c.p + c.n * o[:, None] for o in (-c.wl * 0.7, 0 * c.wl, c.wr * 0.7)])
        g = np.median(ground(q.reshape(-1, 2)).reshape(3, -1), 0)
        c.g = g
        # beside a bridge's ends the terrain already falls away under it
        free = np.convolve(c.bridge | c.tunnel, np.ones(5), "same") > 0
        wave = {"main": 260, "link": 130}.get(c.kind, 60)
        bendw = (wave / 6.283) ** 2 / c.ds ** 2
        o = first[c.i]
        for i in range(len(c.s)):
            add([(o + i, 1)], g[i], 1e-2 if free[i] else 1.0)
            if 0 < i < len(c.s) - 1:
                add([(o + i - 1, 1), (o + i, -2), (o + i + 1, 1)], 0, bendw)
        if c.kind == "path":  # a footbridge begins and ends on the ground, unless the map ends it over the road
            for i in (0, len(c.s) - 1):
                near = abs(c.s - c.s[i]) < 15
                if any(u == c.i and near[k] for u, k, *_ in over):  # no room to come down before the end: the bridge ends up there
                    continue
                if not any(k.kind != "path" and shapely.distance(k.line(), shapely.Point(c.p[i])) < 25 and k.inside(c.p[i:i + 1] if i == 0 else c.p[-1:])[0] > -2.5 for k in chains):
                    add([(o + i, 1)], g[i], 30)
        if c.after is not None:  # the other half of one line
            a, b = first[c.i] + len(c.s) - 1, first[c.after.i]
            add([(a, 1), (b, -1)], 0, 1000)
            add([(a - 1, 1), (a, -2), (b + 1, 1)], 0, 3 * bendw)
    knots = []
    held = {}  # near these ends the old world's ground gives the height; tying two such ends would make a lever of their small difference
    for c, end, *_ in fixed:
        held.setdefault(c.i, []).append(0.0 if end == 0 else c.L)
    for b, run, a, s in ties:
        ca = chains[a]
        for r, v in zip(run, s):
            if any(abs(chains[b].s[r] - q) < 16 for q in held.get(b, ())) and any(abs(v - q) < 16 for q in held.get(a, ())):
                continue
            k = min(int(v / ca.ds), len(ca.s) - 2)
            knots.append((first[b] + r, first[a] + k, v / ca.ds - k))
    kb, ka, kf = (np.array(v) for v in zip(*knots)) if knots else (np.zeros(0, int), np.zeros(0, int), np.zeros(0))
    hold = np.full(len(kb), 40.0)
    for c, end, h, slope in fixed:
        o = first[c.i] + (0 if end == 0 else len(c.s) - 1)
        step = 1 if end == 0 else -1
        add([(o, 1)], h, 1000)
        for k in range(1, min(4, len(c.s))):
            add([(o + step * k, 1)], h + slope * k * c.ds, 60 / k)
    for c, i, h in beside:
        add([(first[c.i] + i, 1)], h, 1500)  # the ground there never changes: nearly as strong as the smoothness of a motorway
    base = (list(rows), list(cols), list(vals), list(rhs), m)
    push, extra = {}, {}  # all weights stay below 1e4: with more the solver runs out of digits
    owner = np.concatenate([np.full(len(c.s), c.i) for c in chains])
    limit = np.concatenate([np.full(len(c.s), {"main": 1 / 6000, "link": 1 / 1800}.get(c.kind, 9)) for c in chains])
    step = np.concatenate([np.full(len(c.s), c.ds) for c in chains])
    for turn in range(18):
        rows, cols, vals, rhs, m = list(base[0]), list(base[1]), list(base[2]), list(base[3]), base[4]
        for (u, i, l, k, f), (need, w) in push.items():
            add([(first[u] + i, 1), (first[l] + k, f - 1), (first[l] + k + 1, -f)], need, w)
        for i, k, f, w in zip(kb, ka, kf, hold):
            add([(i, 1), (k, f - 1), (k + 1, -f)], 0, w)
        for j, w in extra.items():
            add([(j - 1, 1), (j, -2), (j + 1, 1)], 0, w)
        A = sp.csr_matrix((vals, (rows, cols)), (m, N))
        h = spl.spsolve((A.T @ A).tocsc(), A.T @ np.array(rhs))
        bad = 0
        worst = 9
        for u, i, l, s in over:
            cl = chains[l]
            k = min(int(s / cl.ds), len(cl.s) - 2)
            f = s / cl.ds - k
            room = h[first[u] + i] - h[first[l] + k] * (1 - f) - h[first[l] + k + 1] * f
            need = (5.3 if cl.kind == "rail" else 3.0 if cl.kind == "path" else ROOM) + THICK[chains[u].kind]
            worst = min(worst, room - need)
            if room < need - 0.02:
                bad += 1
                old = push.get((u, i, l, k, f), (need, 1))
                push[u, i, l, k, f] = (need + 0.03, min(old[1] * 3, 3000))
        log(f"  heights, round {turn + 1}: {bad} of {len(over)} crossing stations too low, worst {worst:+.2f} m")
        gape = np.abs(h[kb] - h[ka] * (1 - kf) - h[ka + 1] * kf)
        wide = gape > 0.02
        hold[wide] = np.minimum(hold[wide] * 3, 1500)
        log(f"    {wide.sum()} of {len(gape)} places where two roads lie side by side and differ by more than 2 cm, worst {gape.max(initial=0):.2f} m")
        curve = np.zeros(N)
        curve[1:-1] = (h[2:] - 2 * h[1:-1] + h[:-2]) / step[1:-1] ** 2
        inner = np.zeros(N, bool)
        inner[1:-1] = (owner[2:] == owner[1:-1]) & (owner[:-2] == owner[1:-1])
        sharp = np.flatnonzero(inner & (np.abs(curve) > limit))
        for j in sharp if turn < 11 else ():  # the last rounds belong to headroom and junctions
            c = chains[owner[j]]
            b = ({"main": 260, "link": 130}[c.kind] / 6.283) ** 2 / c.ds ** 2
            extra[int(j)] = min(extra.get(int(j), b) * 2.5, 40 * b)
        log(f"    {len(sharp)} stations with a sharper crest or dip than wanted")
        if turn in (5, 17):  # what does not come together, by name
            name = lambda j: (chains[owner[j]].kind, chains[owner[j]].i, chains[owner[j]].ways[chains[owner[j]].way[j - first[owner[j]]]][0], *np.round(chains[owner[j]].p[j - first[owner[j]]]).astype(int).tolist())
            seen = {}
            for j in np.argsort(-gape)[:400]:
                if gape[j] > 0.05:
                    seen.setdefault((owner[kb[j]], owner[ka[j]]), ("side by side", round(float(gape[j]), 2), name(kb[j]), name(ka[j])))
            for u, i, l, v in over:
                k = min(int(v / chains[l].ds), len(chains[l].s) - 2)
                need = (5.3 if chains[l].kind == "rail" else 3.0 if chains[l].kind == "path" else ROOM) + THICK[chains[u].kind]
                room = h[first[u] + i] - h[first[l] + k]
                if room < need - 0.1:
                    w = seen.get((u, "over", l))
                    if w is None or need - room > w[1]:
                        seen[u, "over", l] = ("too low", round(float(need - room), 2), name(first[u] + i), name(first[l] + k))
            for v in sorted(seen.values(), key=lambda v: -v[1])[:40]:
                log("      ", *v)
        if not bad and not wide.any() and (not len(sharp) or turn > 11):
            break
    for c in chains:
        c.h = h[first[c.i]:first[c.i + 1] if c.i + 1 < len(first) else N]
    return push
