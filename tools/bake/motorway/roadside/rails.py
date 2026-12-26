"""Motorway roadside: guard rails, concrete barriers. One run = one line of points, drawn as an extruded profile and solid as ONE smooth strip."""
import numpy as np
import shapely
from scipy import ndimage as ndi

from way import even, smooth

PORTAL = 75.0  # a rail is wanted so far before a tunnel; MORE comes on top, so it is at the paving's edge from 60 m on
STEP = 1.0  # stations of a run, metres
OUT = 0.06  # metres outside the paving at most, so that the solid's front is the asphalt's edge: a car that leans on the rail must keep its wheels on the asphalt
FACE = 0.08  # its front stands this far before the line of its posts
END = 14.0  # the last metres of a run that ends in the open go down into the ground
AWAY = 1.6  # so far a run turns away from the road at such an end: outside the line of a car pressed to the edge
RUN = 1.5 / np.tan(np.radians(2.9))  # metres of road per metre aside: nowhere steeper than 2.9 degrees, or the car is knocked round
MORE = 34.0  # so much longer is a run at a free end, for the turn
W = [(0.75, 0.0), (0.68, 0.08), (0.60, 0.01), (0.52, 0.08), (0.44, 0.0)]  # height, metres before the posts
CONCRETE = [(0.81, -0.24), (0.81, -0.06), (0.33, 0.0), (0.08, 0.11), (-0.1, 0.11)]
LOW, HIGH = -0.45, 1.05  # the solid, from the road: src/world/motorway/guard.ts


class Run:
    def __init__(self, line, sign, p, y, n, concrete, free, s):
        self.line, self.sign, self.p, self.y, self.n, self.concrete, self.free, self.s = line, sign, p, y, n, concrete, list(free), s
        self.sink = np.zeros(len(p))
        self.open = [False, False]  # ends that stop at another road's paving and are joined to nothing
        self.aside = 9.0  # metres its worse end stands off the road
        self.near = None  # the rail behind it, back to back

    def cut(self, end, c):
        """Takes `c` points away at the beginning (0) or the end (1)."""
        for f in ("p", "y", "n", "s", "concrete", "gap", "sink"):
            setattr(self, f, getattr(self, f)[slice(None, -c) if end else slice(c, None)])


def runs_of(m):
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(m).astype(int), [0]])))
    return list(zip(e[::2], e[1::2]))


def median(W_, l, s):
    """Metres between the inner edges of a carriageway and the one that comes the other way, and between their lanes; 99 = none beside it.
    Also the numbers of those lines."""
    gap, free, who = np.full(len(s), 99.0), np.full(len(s), 99.0), set()
    q = l.at(s)
    left = l.v("left", s)
    for o in W_.paved:
        if o is l or o.kind != "main" or l.geom.distance(o.geom) > 40:
            continue
        so, lat, off = o.local(q)
        m = (off < 0.3) & ((o.dir(so) * l.dir(s)).sum(1) < -0.8) & (lat < 0)
        gap[m] = np.minimum(gap[m], -lat[m] - left[m] - o.v("left", so[m]))
        free[m] = np.minimum(free[m], -lat[m] - l.lane(s[m]) - o.lane(so[m]))
        if m.any():
            who.add(o.id)
    return gap, free, who


def build(ways, need, concrete, legs):
    """`need(line, sign, s)` / `concrete(line, sign, s, q)`: more places that want a rail, and a concrete one. `legs` (n, 2): what must stay behind its rail."""
    out = []
    for l in ways.paved:
        if not l.fast:
            continue
        s = np.linspace(0, l.L, max(3, int(round(l.L / STEP)) + 1))
        ds = s[1] - s[0]
        for sign, side in ((-1, "left"), (1, "right")):
            w = even(l.v(side, s), ds)
            gap, lanes, others = median(ways, l, s) if sign < 0 and l.kind == "main" else (np.full(len(s), 99.0), np.full(len(s), 99.0), set())
            # back to back with the rail of the other carriageway where there is little room between them: in the middle between the lanes
            off = np.where(gap < 90, np.minimum(l.v(side, s) + OUT, l.lane(s) + lanes / 2 - 0.01), w + OUT)
            if "rail" + side.title() in l.val:  # the alignment's own rail line
                off = np.minimum(l.v("rail" + side.title(), s), l.v(side, s) + OUT)
            off = ndi.gaussian_filter1d(off, 4 / ds, mode="nearest")
            q = l.at(s, sign * off)
            y = ways.surface(l, q, l.v("y", s))
            want = ndi.binary_dilation(l.span("bridge", s), iterations=int(60 / ds)) | l.span("tunnel", s, PORTAL) | need(l, sign, s)
            for at, *_ in l.under:  # piers beside the road
                want |= np.abs(s - at) < 45
            drop = np.fmin(ways.ground(l.at(s, sign * (w + 6))), ways.ground(l.at(s, sign * (w + 10))))
            want |= np.nan_to_num(l.v("y", s) - drop, nan=0) > 1.4
            want |= np.interp(s, l.s, l.bend) * sign < -1 / 700  # the outside of a bend
            if sign < 0 and l.kind == "main":
                want |= gap < 25
                want |= ndi.binary_closing(np.pad(gap < 25, 200, mode="edge"), np.ones(int(150 / ds) | 1))[200:-200]
            pad = 200
            want = ndi.binary_closing(np.pad(want, pad, mode="edge"), np.ones(int(100 / ds) | 1))
            want = ndi.binary_opening(want, np.ones(int(45 / ds) | 1))
            want = ndi.binary_dilation(want, iterations=int(MORE / ds))
            want = ndi.binary_closing(want, np.ones(int(60 / ds) | 1))[pad:-pad]
            # nothing in anybody's paving: from here the runs open at slip roads and close again
            ok = ways.room(q, y, (l.id, *others)) > 0.28
            ok &= (ways.room(q, y, (l.id,), lanes=True) > 0.13) & (lanes > 0.3)
            keep = want & ok
            stone = concrete(l, sign, s, q)
            for a, b in runs_of(keep):
                if (b - a) * ds < 16:
                    continue
                d = l.dir(s[a:b])
                n = np.stack([-d[:, 1], d[:, 0]], 1) * -sign  # towards the road
                free = [a > 0 and not want[max(0, a - 2)], b < len(s) and not want[min(len(s) - 1, b + 1)]]
                r = Run(l, sign, q[a:b].copy(), y[a:b].copy(), n, stone[a:b], free, s[a:b])
                r.gap = lanes[a:b]
                r.open = [a > 0 and not free[0], b < len(s) and not free[1]]
                out.append(r)
    joins(ways, out)
    for r in out:
        ends(ways, r, legs)
    # a short piece between two roads that finds no room to turn away would only be a blunt end beside the lane
    return [r for r in out if not (len(r.p) < 30 and r.sign > 0 and all(r.free[e] or r.open[e] for e in (0, 1)) and r.aside < 0.6)]


def joins(ways, runs):
    """Two ends that meet (the nose between a road and its slip road, a road that goes on under another number) are joined."""
    tips = [(r, e, r.p[-e]) for r in runs for e in (0, 1)]
    pairs = sorted(((float(np.hypot(*(a[2] - b[2]))), i, j) for i, a in enumerate(tips) for j, b in enumerate(tips) if i < j and a[0] is not b[0] and np.hypot(*(a[2] - b[2])) < 7), key=lambda v: v[0])
    done = set()
    for d, i, j in pairs:
        if i in done or j in done:
            continue
        (a, ea, pa), (b, eb, pb) = tips[i], tips[j]
        ya, yb = a.y[-ea], b.y[-eb]
        if abs(ya - yb) > 0.6:
            continue
        m = np.linspace(pa, pb, 9)[1:-1]
        if d > 0.6 and (ways.room(m, np.full(len(m), (ya + yb) / 2)) < 0.1).any():
            continue
        done |= {i, j}
        a.free[ea] = b.free[eb] = a.open[ea] = b.open[eb] = False
        if ea == eb and d < 0.9 and a is not b:  # a nose that runs to a point: cut back to where it is wide enough to be round
            most = min(len(a.p), len(b.p), 40) - 12
            c = next((c for c in range(1, most) if np.hypot(*(a.p[-1 - c if ea else c] - b.p[-1 - c if eb else c])) >= 0.9), 0)
            if c:
                for r in (a, b):
                    r.cut(ea, c)
                pa, pb, ya, yb = a.p[-ea], b.p[-eb], a.y[-ea], b.y[-eb]
                d = float(np.hypot(*(pa - pb)))
        if ea != eb:  # one road goes on as the next: no way back, no jog
            out = a.p[-ea] - a.p[-6 if ea else 5]
            c = next((c for c in range(0, min(len(a.p) - 12, 40)) if (pb - a.p[-1 - c if ea else c]) @ out > 0), 0)
            if c:
                a.cut(ea, c)
                pa, ya = a.p[-ea], a.y[-ea]
            aside = float((pb - pa) @ a.n[-ea])
            r, e = (a, ea) if aside < 0 else (b, eb)  # the narrower road's rail swings out to the wider one's
            if abs(aside) > 0.3:
                far = np.hypot(*(r.p - r.p[-e]).T)
                new = r.p - r.n * (abs(aside) * smooth(1 - far / max(25.0, abs(aside) * RUN)))[:, None]
                moved = far < max(25.0, abs(aside) * RUN)
                if (ways.room(new[moved], r.y[moved], (r.line.id,)) > 0.1).all():
                    r.p = new
            pa, pb = a.p[-ea], b.p[-eb]
            d = float(np.hypot(*(pa - pb)))
        if d > 0.05:
            # `a` reaches over to `b`, round a nose a little rounded
            k = max(2, int(np.ceil(d / 0.5)) + 1)
            u = np.linspace(0, 1, k)[1:]
            along = a.p[-ea] - a.p[(1 if ea == 0 else -2)]
            along /= max(np.hypot(*along), 1e-6)
            nose = ea == 0 and eb == 0 or ea == 1 and eb == 1
            bow = (np.sin(np.pi * u) * min(0.5, d * 0.35) if nose else 0 * u)[:, None] * along
            q = pa + (pb - pa) * u[:, None] + bow
            t = np.gradient(np.vstack([pa, q]), axis=0)[1:]
            t /= np.hypot(*t.T)[:, None]
            n = np.stack([-t[:, 1], t[:, 0]], 1)
            n *= np.sign((n * along).sum(1).mean() if nose else (n * a.n[-ea]).sum(1).mean()) or 1
            y = ya + (yb - ya) * u
            put = (lambda o, v: np.concatenate([o, v])) if ea else (lambda o, v: np.concatenate([v[::-1], o]))
            a.p, a.y, a.n = put(a.p, q), put(a.y, y), put(a.n, n)
            f = np.zeros(len(u), bool)
            a.concrete, a.gap, a.sink = put(a.concrete, f), put(a.gap, f + 99.0), put(a.sink, f * 0.0)
            a.s = put(a.s, np.full(len(u), a.s[-ea]))


def ends(ways, r, legs):
    """An end that is joined to nothing turns away from the road, gently, and its last metres go down into the ground."""
    for e in (0, 1):
        if not (r.free[e] or r.open[e]):
            continue
        both = all(r.free[k] or r.open[k] for k in (0, 1))
        best = None
        # legs of gantries and noise walls behind the rail as it is: none may come to stand before it or beyond its end
        legs = legs[((legs > r.p.min(0) - 5) & (legs < r.p.max(0) + 5)).all(1)]
        k = np.array([int(np.hypot(*(r.p - g).T).argmin()) for g in legs], int)
        back = np.array([-(g - r.p[i]) @ r.n[i] for g, i in zip(legs, k)])
        near = np.array([np.hypot(*(g - r.p[i])) < 5 for g, i in zip(legs, k)], bool)
        k, back = k[near & (back > 0)] if len(k) else k, back[near & (back > 0)] if len(k) else back
        # between two roads there is room for the turn only further on; the middle between two carriageways stays shut
        cuts = range(0, 57, 8) if r.open[e] and not (r.sign < 0 and r.line.kind == "main") else (0,)
        for c in cuts:
            i = slice(None, len(r.p) - c) if e else slice(c, None)
            p, y, n = r.p[i], r.y[i], r.n[i]
            if len(p) < 30 and c:
                break
            s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
            d = s if e == 0 else s[-1] - s
            for aside in (AWAY, 1.3, 1.0, 0.7, 0.4):
                aside = min(aside, s[-1] / (2 if both else 1) / RUN)
                w = smooth(1 - d / (aside * RUN))
                turned = p - n * (w * aside)[:, None]
                other = float(ways.room(turned[w > 0], y[w > 0], (r.line.id,)).min())
                worth = min(aside, other)  # as far from the other road as from its own
                m = k - (0 if e else c)
                held = ((m >= 0) & (m < len(p))).all() and (back > (w * aside)[np.clip(m, 0, len(p) - 1)] + 0.35 * (w[np.clip(m, 0, len(p) - 1)] > 0)).all() if len(k) else True
                if held and other > 0.3 and (best is None or worth > best[0] + 0.1):
                    best = worth, c, turned, w, d
            if best and best[0] >= 1.0:
                break
        if best:
            worth, c, turned, w, d = best
            r.aside = min(r.aside, worth)
            if c:
                r.cut(e, c)
            r.p = turned
        else:
            s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(r.p, axis=0).T))])
            d = s if e == 0 else s[-1] - s
            w = smooth(1 - d / END)
            r.aside = 9.0 if len(k) else 0.0
        g = ways.ground(r.p)
        r.sink = np.maximum(r.sink, smooth(1 - d / END) * 0.85)
        r.y = np.where(np.isnan(g), r.y, r.y * (1 - w) + np.clip(g + 0.1, r.y - 0.25, r.y) * w)


def thin(p, y, sink, extra, plan=0.02, high=0.02, longest=24):
    X = np.column_stack([p / plan, y / high, sink / 0.04, extra])
    keep, stack = {0, len(p) - 1}, [(0, len(p) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        f = (np.arange(a + 1, b) - a)[:, None] / (b - a)
        e = np.abs(X[a + 1:b] - X[a] * (1 - f) - X[b] * f).max(1)
        k = a + 1 + int(np.argmax(e)) if e.max() > 1 else (a + b) // 2
        if e.max() > 1 or np.hypot(*(p[b] - p[a])) > longest:
            keep.add(k)
            stack += [(a, k), (k, b)]
    return np.array(sorted(keep))


def strip(soup, kind, a, b, face, s, both=False, solid=False, draw=True):
    """Quads between two lines of points (n, 3), turned to look along `face` (n, 3)."""
    i, j = np.arange(len(a) - 1), np.arange(1, len(a))
    P = np.concatenate([np.stack([a[i], b[i], a[j]], 1), np.stack([a[j], b[i], b[j]], 1)])
    h = np.linalg.norm(a - b, axis=1).max()
    U = lambda u, k: np.stack([np.full(len(k), u), s[k]], 1)
    T = np.concatenate([np.stack([U(0, i), U(h, i), U(0, j)], 1), np.stack([U(0, j), U(h, i), U(h, j)], 1)])
    F = np.concatenate([face[i], face[i]])
    flip = (np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]) * F).sum(1) < 0
    P[flip], T[flip] = P[flip][:, ::-1], T[flip][:, ::-1]
    soup.add(kind, P, T, np.broadcast_to([0.25, 1.0], (len(P), 3, 2)), solid=solid, draw=draw)
    if both:
        soup.add(kind, P[:, ::-1], T[:, ::-1], solid=False)


def draw(soup, runs):
    """→ posts [(x, y, z, turn)], metres of rail, metres of concrete, and the solid strips for the check."""
    posts, metres, stone, solids = [], 0.0, 0.0, []
    for r in runs:
        k = thin(r.p, r.y, r.sink, r.concrete * 9.0)
        n = np.stack([r.n[:, 0], np.zeros(len(r.n)), r.n[:, 1]], 1)[k]
        foot = np.stack([r.p[:, 0], r.y - r.sink, r.p[:, 1]], 1)[k]
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(r.p, axis=0).T))])
        up = np.array([0, 1.0, 0])
        front = foot + n * FACE
        solids.append((r, front, n))  # solid: guard.ts makes one closed body of the points, LOW to HIGH
        tight = r.gap[k] < 1.5  # back to back: nobody sees the back
        for a, b in runs_of(np.ones(len(k) - 1, bool)):
            c = r.concrete[k]
            part = c[:-1] & c[1:]
            for kind, m in ((True, part), (False, ~part)):
                for u, v in runs_of(m):
                    q, nn, ss = foot[u:v + 1], n[u:v + 1], s[k][u:v + 1]
                    if kind:
                        L = [q + up * h + nn * d for h, d in CONCRETE]
                        F = [up + 0 * nn, nn + up * 0.1, nn + up, nn]
                        for x, y, f in zip(L[:-1], L[1:], F):
                            strip(soup, "concrete_light", x, y, f, ss)
                        strip(soup, "concrete_light", L[0], L[0] - up * 0.91 - nn * 0.12, -nn, ss)
                        stone += ss[-1] - ss[0]
                    else:
                        L = [q + up * h + nn * d for h, d in W]
                        for x, y, f in zip(L[:-1], L[1:], (nn + up, nn - up, nn + up, nn - up)):
                            strip(soup, "galvanised", x, y, f, ss)
                        if not tight[u:v + 1].all():
                            strip(soup, "galvanised", L[0], L[-1], -nn, ss)
                        metres += ss[-1] - ss[0]
        at = np.arange(1.0, s[-1] - 0.5, 4.0)
        i = np.clip(np.searchsorted(s, at), 0, len(s) - 1)
        for a, m in zip(at, i):
            if r.concrete[m] or r.sink[m] > 0.35:
                continue
            q = np.array([np.interp(a, s, r.p[:, c]) for c in (0, 1)]) - r.n[m] * 0.05
            posts.append((q[0], float(np.interp(a, s, r.y - r.sink)), q[1], float(np.arctan2(r.n[m][0], r.n[m][1]))))
    return posts, metres, stone, solids


def covers(runs):
    """Tells which points have a rail between them and the road: distance to the nearest run."""
    t = shapely.STRtree([shapely.LineString(r.p) for r in runs if len(r.p) > 1])
    return lambda q: np.array([t.query_nearest(shapely.Point(*a), return_distance=True)[1][0] if len(t) else 99.0 for a in q])
