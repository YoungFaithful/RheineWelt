"""Centre and lane lines of town roads by the German patterns, as smooth paths over whole streets.

Lengths: RMS-1 (1993) as quoted in the marking guide of DVR and DSGS, 2014, annex A2. Own rules, without a source: how far
before a junction the denser line and the solid line begin, and how far a side street's mouth reaches.

A street in the map is many short ways. Here the ways of one street are joined first, so that a line keeps its distance from
the road, its rhythm and its direction from one real junction to the next. Then every path is cut into stretches, and each
stretch gets whole strokes only, spread evenly: no stubs and no double strokes where two patterns meet.
"""
from collections import defaultdict

import numpy as np
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon

import roads_common as rc

WIDTH = 0.12
DOUBLE = 0.12          # each line of a double line lies this far from the middle
FREE, WARN, SIDE = (3.0, 6.0), (3.0, 1.5), (3.0, 3.0)
SOLID_LEN = 20.0       # solid line before a stop line
WARN_LEN = 22.5        # dense strokes before that, or before the open middle of a junction
STEP = 1.0             # metres between the points of a path
BUSY = ("primary", "secondary", "tertiary")


def smooth(a, sigma):
    """Gauss filter that keeps the ends and does not cut corners (what it took away is filtered and given back)."""
    a = np.asarray(a, float)
    n = min(int(3 * sigma), len(a) - 1)
    if n < 1:
        return a
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()

    def once(b):
        c = np.concatenate([2 * b[0] - b[n:0:-1], b, 2 * b[-1] - b[-2:-n - 2:-1]])
        return np.stack([np.convolve(c[:, i], k, "valid") for i in range(b.shape[1])], 1)

    flat = a.ndim == 1
    b = a[:, None] if flat else a
    g = once(b)
    g += once(b - g)
    g[0], g[-1] = b[0], b[-1]
    return g[:, 0] if flat else g


def along(p):
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])


def even(p, step=STEP):
    s = along(p)
    t = np.linspace(0, s[-1], max(2, int(round(s[-1] / step)) + 1))
    return np.stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], 1)


def lay(length, stroke, gap):
    """Starts of whole strokes on a stretch. The long rhythm keeps its gaps and leaves the rest at both ends; the dense ones,
    whose stretches are cut to fit, are spread evenly with half a gap at both ends."""
    if gap > stroke:
        n = int((length + gap - 3.0) // (stroke + gap))
        rest = (length + gap - n * (stroke + gap)) / 2
        if n > 0:
            return [rest + i * (stroke + gap) for i in range(n)]
    n = int(round(length / (stroke + gap)))
    if n < 1:
        return [(length - stroke) / 2] if length >= stroke + 0.5 else []
    each = length / n
    return [each * i + (each - stroke) / 2 for i in range(n)]


def stretches(length, stops, opens, sides, both):
    """[(kind, from, to)] along a path. stops: [(s, +1/-1)] stop lines and the way their traffic drives; opens: [(a, b, junction)]
    where nothing is painted; sides: [(a, b)] mouths of side streets; both: traffic drives both ways along the line."""
    n = int(np.ceil(length * 4)) + 1
    s = np.linspace(0, length, n)
    kind = np.full(n, "free ", object)
    for a, b in sides:
        more = (sum(SIDE) * np.ceil((b - a) / sum(SIDE)) - (b - a)) / 2  # whole strokes fit into it
        a, b = a - more, b + more
        kind[(s > a) & (s < b)] = "side"
    for a, b, junction in opens:
        if junction:
            kind[(s > a - WARN_LEN) & (s <= a)] = "warn"
            if both:
                kind[(s >= b) & (s < b + WARN_LEN)] = "warn"
    for at, way in stops:
        d = (at - s) * way
        kind[(d > 0) & (d < SOLID_LEN + WARN_LEN)] = "warn"
    for at, way in stops:
        d = (at - s) * way
        kind[(d > 0) & (d < SOLID_LEN)] = "solid"
    for a, b, _ in opens:
        kind[(s > a) & (s < b)] = "open"
    out = []
    i = 0
    for j in range(1, n + 1):
        if j == n or kind[j] != kind[i]:
            out.append([kind[i].strip(), float(s[i]), float(s[min(j, n - 1)])])
            i = j
    # a rest too short for its own rhythm goes to its neighbour
    k = 0
    while k < len(out):
        q = out[k]
        if q[0] in ("free", "warn", "side") and q[2] - q[1] < (5.5 if q[0] == "side" else 7):
            near = [i for i in (k - 1, k + 1) if 0 <= i < len(out) and out[i][0] in ("free", "warn", "side")]
            if near:
                i = max(near, key=lambda i: out[i][2] - out[i][1])
                out[i][1], out[i][2] = min(out[i][1], q[1]), max(out[i][2], q[2])
                del out[k]
                k = 0
                continue
        k += 1
    return out


class Chain:
    """Ways of one street, joined end to end, all turned the same way."""

    def __init__(self, parts):
        p, el, er, ln, self.nodes = [], [], [], [], []
        s0 = 0.0
        for v, back in parts:
            n = max(2, int(round(v.L / STEP)) + 1)
            q, _, l, r = v.at(np.linspace(0, v.L, n))
            if back:
                q, l, r = q[::-1], r[::-1], l[::-1]
            cut = 1 if p else 0
            p.append(q[cut:]), el.append(l[cut:]), er.append(r[cut:])
            ln.append(np.full(n - cut, v.lanes or (2 if v.width >= 5.5 and not v.oneway else 1)))
        self.p, self.lanes = np.concatenate(p), np.concatenate(ln)
        el, er = np.concatenate(el), np.concatenate(er)
        self.oneway = parts[0][0].oneway
        self.ends = [parts[0][0].p[-1 if parts[0][1] else 0], parts[-1][0].p[0 if parts[-1][1] else -1]]
        # the edges from the photo wander; a kerb does not
        mid, wide = smooth((er - el) / 2, 10), smooth(el + er, 10)
        n = np.gradient(smooth(self.p, 5), axis=0)
        n /= np.maximum(np.hypot(*n.T), 1e-6)[:, None]
        n = np.stack([-n[:, 1], n[:, 0]], 1)
        self.mid, self.half, self.n = self.p + n * mid[:, None], wide / 2, n

    def line(self, f, a, b):
        """Path at the share f (array over the chain, 0 left edge, 1 right edge) between the points a and b."""
        q = self.mid + self.n * (self.half * (2 * f - 1))[:, None]
        q = q[a:b + 1]
        return smooth(even(q), 5) if len(q) > 3 else q


def join(ways):
    """Chains of ways: through every node where exactly two busy arms meet and the traffic can go on."""
    at = defaultdict(list)
    for v in ways:
        at[rc.key(v.p[0])].append((v, 0))
        at[rc.key(v.p[-1])].append((v, 1))
    link = {}
    for arms in at.values():
        if len(arms) != 2 or arms[0][0] is arms[1][0]:
            continue
        (a, i), (b, j) = arms
        if a.oneway != b.oneway or (a.oneway and i == j):
            continue
        da, db = (v.p[1] - v.p[0] if e == 0 else v.p[-2] - v.p[-1] for v, e in arms)
        if da @ db / (np.hypot(*da) * np.hypot(*db)) > -0.5:
            continue
        link[id(a), i], link[id(b), j] = (b, j), (a, i)
    out, done = [], set()
    for v in ways:
        if id(v) in done:
            continue
        # back to the first way, then forward
        cur, end, seen = v, 0, {id(v)}
        while (id(cur), end) in link:
            nx, e = link[id(cur), end]
            if id(nx) in seen:
                break
            seen.add(id(nx))
            cur, end = nx, 1 - e
        parts, back = [], end == 1
        while True:
            parts.append((cur, back))
            done.add(id(cur))
            key = (id(cur), 0 if back else 1)
            if key not in link or id(link[key][0]) in done:
                break
            cur, e = link[key]
            back = e == 1
        out.append(Chain(parts))
    return out, at


def blend(f, reach=16):
    """A line that changes its place in the road moves over evenly instead of jumping."""
    f = f.astype(float).copy()
    g = f.copy()
    for i in np.flatnonzero(np.diff(f)):
        a, b = max(0, i - reach // 2), min(len(f) - 1, i + 1 + reach // 2)
        t = np.linspace(0, 1, b - a + 1)
        g[a:b + 1] = f[a] + (f[b] - f[a]) * t * t * (3 - 2 * t)
    return g


def town(v):
    return v.cls in BUSY and (v.r.get("maxspeed") or 50) > 30


def lane_lines(main_w, open_w, crossings, stops, add):
    """Paints through add(kind, polygon, start, direction, length, place its wear hangs on). stops: [(centre, direction of travel, half width)]"""
    ways = [v for v in main_w if town(v) and v.L > 0.5]
    chains, at = join(ways)
    paths = []       # [points, kind, both, double]
    heads = []       # ends of lane lines at a node: (node, point index at that end, path, coming in?)

    def split(node):
        """A two-way road that becomes two one-way ones is no junction: nobody crosses there."""
        arms = at[node]
        return len(arms) == 3 and sum(v.oneway for v, _ in arms) == 2 and len({e for v, e in arms if v.oneway}) == 2

    for c in chains:
        n = len(c.p)
        cuts = [0, *(np.flatnonzero(np.diff(c.lanes)) + 1), n]
        if c.oneway:
            for a, b in zip(cuts[:-1], cuts[1:]):
                k = int(c.lanes[a])
                for i in range(1, k):
                    q = c.line(np.full(n, i / k), a, b - 1)
                    paths.append([q, "lane_line", False, False])
                    if a == 0:
                        heads.append((rc.key(c.ends[0]), len(paths) - 1, False, i, k))
                    if b == n:
                        heads.append((rc.key(c.ends[1]), len(paths) - 1, True, i, k))
            continue
        # which way has the more lanes on a road with an odd number: the one that drives towards the nearer stop line
        f, lanes = np.full(n, 0.5), []
        for a, b in zip(cuts[:-1], cuts[1:]):
            k = int(c.lanes[a])
            right = k // 2
            if k % 2 and k > 1:
                d = c.p[b - 1] - c.p[a]
                far = lambda q, sg: min([np.hypot(*(o - q)) for o, w, _ in stops if (w @ d) * sg > 0], default=1e3)
                right = k // 2 + (1 if far(c.p[b - 1], 1) <= far(c.p[a], -1) else 0)
            if k > 1:
                f[a:b] = (k - right) / k
            lanes.append((a, b, k, right))
        f = blend(f)
        a = 0
        many = c.lanes >= 4
        for b in [*(np.flatnonzero(np.diff(many) | (np.diff(c.lanes > 1))) + 1), n]:
            if c.lanes[a] > 1:
                paths.append([c.line(f, a, min(b, n - 1)), "centre_line", True, bool(many[a])])
            a = b
        for a, b, k, right in lanes:
            for i in range(1, right):
                paths.append([c.line(f + (1 - f) * i / right, a, b - 1), "lane_line", False, False])
                if b == n:
                    heads.append((rc.key(c.ends[1]), len(paths) - 1, True, i, right))
                if a == 0:
                    heads.append((rc.key(c.ends[0]), len(paths) - 1, False, i, right))
            left = k - right
            for i in range(1, left):  # they drive the other way: the path is turned round
                paths.append([c.line(f * (1 - i / left), a, b - 1)[::-1], "lane_line", False, False])
                if a == 0:
                    heads.append((rc.key(c.ends[0]), len(paths) - 1, True, i, left))
                if b == n:
                    heads.append((rc.key(c.ends[1]), len(paths) - 1, False, i, left))

    # where a road divides, each lane line goes on in the one-way road, over a soft bend
    gone = {}
    find = lambda i: find(gone[i]) if i in gone else i
    for node, i, coming, nr, k in heads:
        if not coming or not split(node):
            continue
        for node2, j, coming2, nr2, k2 in heads:
            if node2 != node or coming2 or (nr2, k2) != (nr, k) or find(i) == find(j):
                continue
            A, C = paths[find(i)][0], paths[find(j)][0]
            if len(A) < 16 or len(C) < 12:
                continue
            A, C = A[:-7], C[8:] if len(C) > 24 else C[5:]
            da, dc = A[-1] - A[-3], C[2] - C[0]
            if da @ dc / (np.hypot(*da) * np.hypot(*dc)) < 0.4:
                continue
            L = np.hypot(*(C[0] - A[-1]))
            t = np.linspace(0, 1, 12)[1:-1, None]
            m0, m1 = da / np.hypot(*da) * L, dc / np.hypot(*dc) * L
            H = (2 * t**3 - 3 * t**2 + 1) * A[-1] + (t**3 - 2 * t**2 + t) * m0 + (3 * t**2 - 2 * t**3) * C[0] + (t**3 - t**2) * m1
            paths[find(i)][0] = smooth(even(np.concatenate([A, H, C])), 4)
            gone[find(j)] = find(i)

    # junctions: open in the middle where main roads meet, dashed through at side streets
    arms = defaultdict(list)
    for v in main_w + open_w:
        for q in v.r["geom"].coords:
            if q in (v.r["geom"].coords[0], v.r["geom"].coords[-1]):
                arms[rc.key(q)].append((v, np.array(q)))
            else:
                arms[rc.key(q)].extend([(v, np.array(q))] * 2)
    main, side = [], []
    for node, lst in arms.items():
        busy = [v for v, _ in lst if v in ways]
        rest = [v for v, _ in lst if v not in ways]
        q = lst[0][1]
        if len(busy) > 2 and not split(node):
            main.append((q, max(v.width for v in busy) / 2 + 4))
        elif busy and rest and len(lst) > 2:
            lights = any(x["signals"] and np.hypot(*(x["at"] - q)) < 22 for x in crossings)
            wide = max(v.width for v in rest) / 2
            (main if lights and len(rest) > 1 else side).append((q, wide + (3 if lights and len(rest) > 1 else 2.5)))
    strips = [LineString(x["axis"]) for x in crossings]
    painted = []
    for i, (q, kind, both, double) in enumerate(paths):
        if i in gone or len(q) < 4:
            continue
        s, line = along(q), LineString(q)

        def meets(p, r):
            d = line.project(Point(p))
            off = line.distance(Point(p))
            return (d - np.sqrt(r * r - off * off), d + np.sqrt(r * r - off * off)) if off < r else None

        opens = [(*m, True) for p, r in main if (m := meets(p, r))]
        sides = [m for p, r in side if (m := meets(p, max(r, 3.0))) and line.distance(Point(p)) < 7]
        halts = []
        for x, ax in zip(crossings, strips):
            if line.distance(ax) < 0.4:  # the walked strip may lie askew to the road
                strip = line.intersection(ax.buffer(2.5, cap_style="flat"))
                d = [line.project(Point(p)) for g in getattr(strip, "geoms", [strip]) for p in g.coords]
                if d:
                    opens.append((min(d) - 0.3, max(d) + 0.3, False))
        for p, w, half in stops:
            r = np.array([-w[1], w[0]])
            bar = LineString([p - r * (half + 0.6), p + r * (half + 0.6)])
            if line.distance(bar) > (1.5 if both else 0.4):
                continue
            d = line.project(line.intersection(bar).centroid if line.intersects(bar) else bar.centroid)
            k = int(np.clip(np.searchsorted(s, d), 1, len(q) - 1))
            way = 1 if (q[k] - q[k - 1]) @ w > 0 else -1
            if way > 0 or both:
                halts.append((d - way * 0.25, way))
                opens.append((d - 0.25, d + 3.4, False) if way > 0 else (d - 3.4, d + 0.25, False))
        plan = stretches(s[-1], halts, opens, sides, both)
        for k, (what, a, b) in enumerate(plan):
            if what == "open" or b - a < 1.0:
                continue
            # a lonely stroke between two open places says nothing
            alone = all(not 0 <= j < len(plan) or plan[j][0] == "open" for j in (k - 1, k + 1))
            if alone and b - a < 10 and what != "solid":
                continue
            if double and what != "side":
                bits, offs = [(a, b)], (-DOUBLE, DOUBLE)
            elif what == "solid":
                bits, offs = [(a, b)], (0.0,)
            else:
                stroke, gap = {"free": FREE, "warn": WARN, "side": SIDE}[what]
                bits, offs = [(a + t, a + t + stroke) for t in lay(b - a, stroke, gap)], (0.0,)
            for o in offs:
                painted += [(kind, i, q, s, u, v, o) for u, v in bits]

    # two lines never lie on one another (roads that run into each other at a flat angle): the longer one stays
    ribbons = []
    for kind, i, q, s, u, v, o in painted:
        t = np.linspace(u, v, max(2, int((v - u) / 1.0) + 1))
        m = np.stack([np.interp(t, s, q[:, 0]), np.interp(t, s, q[:, 1])], 1)
        d = np.gradient(m, axis=0)
        d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]
        n = np.stack([-d[:, 1], d[:, 0]], 1)
        ribbons.append((kind, i, m + n * o, n))
    lines = [LineString(m) for _, _, m, _ in ribbons]
    tree, out = STRtree(lines), set()
    for a in sorted(range(len(lines)), key=lambda a: -lines[a].length):
        if a in out:
            continue
        for b in tree.query(lines[a], predicate="dwithin", distance=0.6):
            if ribbons[b][1] != ribbons[a][1] and b not in out and b != a:
                out.add(int(b))
    for a, (kind, i, m, n) in enumerate(ribbons):
        if a in out:
            continue
        for k in range(0, len(m) - 1, 8):  # long lines in pieces with shared ends, so no seam shows
            c, w = m[k:k + 9], n[k:k + 9] * WIDTH / 2
            seed = m[0] if len(m) < 6 else paths[i][0][0]
            add(kind, Polygon(np.concatenate([c - w, (c + w)[::-1]])), c[0], c[-1] - c[0], round(float(along(c)[-1]), 2), seed)
