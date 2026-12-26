"""Motorway roadside: the lines of `alignment.json` (docs/dev/motorway.md) with what is asked of them again and again."""
import json

import numpy as np
import shapely
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

T = 500
ROOM = 4.7  # metres over a road that are kept free
smooth = lambda v: (lambda x: x * x * (3 - 2 * x))(np.clip(v, 0, 1))


class Line:
    def __init__(self, d):
        self.d, self.id, self.kind, self.ref, self.L, self.step = d, d["id"], d["kind"], d["ref"], d["length"], d["step"]
        self.fast = self.kind in ("main", "link")
        self.p = np.stack([d["x"], d["z"]], 1).astype(float)
        self.s = np.arange(len(self.p)) * self.step
        self.L = float(self.s[-1])
        self.val = {k: np.array(d[k], float) for k in ("y", "ground", "left", "right", "lanes", "laneWidth", "laneLeft", "railLeft", "railRight") if k in d}
        # as the lines on the road are drawn (corridor.py): the edge runs smoothly where a lane begins
        self.val["half"] = np.minimum(gaussian_filter1d(self.val["lanes"] * self.val["laneWidth"] / 2, 25 / self.step, mode="nearest"), self.val["left"] - 0.2)
        t = np.gradient(self.p, axis=0)
        self.t = t / np.hypot(*t.T)[:, None]
        a = np.unwrap(np.arctan2(self.t[:, 1], self.t[:, 0]))
        self.bend = gaussian_filter1d(np.gradient(a, self.step), 15 / self.step, mode="nearest") if len(a) > 2 else a * 0  # > 0: to the right
        self.geom = shapely.LineString(self.p)
        self.cum = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.p, axis=0).T))])
        self.near = None  # made when first asked
        self.spans = d["spans"]
        self.under = []  # places where something passes over this line

    def at(self, s, off=0.0):
        s = np.asarray(s, float)
        q = np.stack([np.interp(s, self.s, self.p[:, a]) for a in (0, 1)], -1)
        d = self.dir(s)
        return q + np.stack([-d[..., 1], d[..., 0]], -1) * np.asarray(off, float)[..., None]

    def dir(self, s):
        d = np.stack([np.interp(s, self.s, self.t[:, a]) for a in (0, 1)], -1)
        return d / np.hypot(d[..., 0], d[..., 1])[..., None]

    def v(self, k, s):
        return np.interp(s, self.s, self.val[k])

    def span(self, kind, s, more=0.0):
        s = np.asarray(s, float)
        m = np.zeros(s.shape, bool)
        for a in self.spans:
            if a["kind"] == kind:
                m |= (s >= a["from"] - more) & (s <= a["to"] + more)
        return m

    def locate(self, q):
        """Metres along to the nearest place on the line: on the pieces beside the four nearest points of it, not on all 10,000 of a long motorway."""
        if len(self.p) < 60 or not len(q):
            return shapely.line_locate_point(self.geom, shapely.points(q))
        if self.near is None:
            self.near = cKDTree(self.p)
        k = self.near.query(q, k=4)[1]
        k = np.clip(np.concatenate([k - 1, k], 1), 0, len(self.p) - 2)
        a, d = self.p[k], self.p[k + 1] - self.p[k]
        f = np.clip(((q[:, None] - a) * d).sum(2) / (d * d).sum(2), 0, 1)
        far = np.hypot(*np.moveaxis(q[:, None] - a - d * f[..., None], 2, 0))
        n, r = far.argmin(1), np.arange(len(q))
        return self.cum[k[r, n]] + f[r, n] * np.hypot(*d[r, n].T)

    def local(self, q):
        """(metres along, metres to the right, metres beyond an end) of points."""
        s = np.interp(self.locate(np.asarray(q, float)), self.cum, self.s)
        b, d = self.at(s), self.dir(s)
        v = q - b
        return s, v[:, 1] * d[:, 0] - v[:, 0] * d[:, 1], np.abs((v * d).sum(1))

    def inside(self, q, lanes=False):
        """Metres that points lie within the paving (< 0 outside), and the metres along. `lanes`: on the inner side of a carriageway its lanes count, not the strip beside them."""
        s, lat, off = self.local(q)
        left = self.lane(s) if lanes and self.kind == "main" else self.v("left", s)
        return np.minimum(np.minimum(lat + left, self.v("right", s) - lat), 0.3 - off), s

    def lane(self, s):
        """Metres from the line to the left edge of its first lane (`laneLeft` of the alignment, else the lanes lie centred)."""
        return self.v("laneLeft", s) if "laneLeft" in self.val else self.v("half", s)


class Near:
    """Which points lie within a line's widest paving and `more` metres: asked piece by piece, a motorway can be 50 km long."""

    def __init__(self, lines, more, step=200.0):
        parts, self.of = [], []
        for n, l in enumerate(lines):
            c, wide = shapely.get_coordinates(l.geom), max(l.val["left"].max(), l.val["right"].max()) + more
            s = np.append(0, np.cumsum(np.hypot(*np.diff(c, axis=0).T)))
            cuts = np.unique(np.append(np.searchsorted(s, np.arange(0, s[-1], step)), len(c) - 1))
            for a, b in zip(cuts, cuts[1:]):
                parts.append(shapely.LineString(c[a:b + 1]).buffer(wide))
                self.of.append(n)
        self.of, self.tree = np.array(self.of, int), shapely.STRtree(parts)

    def query(self, points, predicate):
        i, k = self.tree.query(points, predicate)
        return np.unique(np.stack([i, self.of[k]]), axis=1) if len(i) else (i, k)


class Ways:
    def __init__(self, folder):
        self.folder = folder
        a = json.loads((folder / "alignment.json").read_text())
        self.a, self.stretch, self.squares = a, a["stretch"], a["squares"]
        self.lines = {d["id"]: Line(d) for d in a["lines"] if len(d["x"]) > 1}
        self.paved = [l for l in self.lines.values() if l.kind in ("main", "link", "road")]
        self.tree = Near(self.paved, 6)
        self.all = list(self.lines.values())  # tracks and footpaths too
        self.wide = Near(self.all, 4)
        for l in self.lines.values():
            for sp in l.spans:
                for o in sp.get("over", []):
                    if o["line"] in self.lines:
                        self.lines[o["line"]].under.append((o["atOther"], l.id, o["clearance"]))
        self.own, self.heights = set(self.squares), {}

    def height(self, t):
        """A square's terrain, also that of the stretches beside this one: at a seam both must see the same."""
        if t not in self.heights:
            files = [self.folder / "tiles" / t / "height.bin", *sorted(self.folder.parent.glob(f"*/tiles/{t}/height.bin"))]
            f = next((f for f in files if f.exists()), None)
            self.heights[t] = np.fromfile(f, "<f4").reshape(251, 251) if f else None
        return self.heights[t]

    def ground(self, q):
        """The finished terrain; NaN where none is baked."""
        out = np.full(len(q), np.nan)
        i, j = (np.floor(q[:, a] / T).astype(int) for a in (0, 1))
        for k in {(int(a), int(b)) for a, b in zip(i, j)}:
            h = self.height(f"{k[0]}_{k[1]}")
            if h is None:
                continue
            m = (i == k[0]) & (j == k[1])
            g = (q[m] - [k[0] * T, k[1] * T]) / 2
            a, b = (np.clip(np.floor(g[:, n]).astype(int), 0, 249) for n in (0, 1))
            u, v = g[:, 0] - a, g[:, 1] - b
            p, r, d, s = h[b, a], h[b, a + 1], h[b + 1, a], h[b + 1, a + 1]
            out[m] = np.where(u + v <= 1, p + (r - p) * u + (d - p) * v, s + (d - s) * (1 - u) + (r - s) * (1 - v))
        return out

    def room(self, q, y, skip=(), same=2.5, lanes=False):
        """Metres from points to the nearest paving at about their height (< 0: on it), 6 at most."""
        out = np.full(len(q), 6.0)
        i, k = self.tree.query(shapely.points(q), "intersects")
        for n in np.unique(k):
            o = self.paved[n]
            if o.id in skip:
                continue
            m = i[k == n]
            inn, s = o.inside(q[m], lanes)
            near = np.abs(o.v("y", s) - y[m]) < same
            out[m[near]] = np.minimum(out[m[near]], -inn[near])
        return out

    def taken(self, q, lo, hi, more=0.3):
        """Which upright things at points q, from height `lo` to `hi`, would stand in the space a road needs, at whatever height that
        road runs: a leg that goes down through the roof of a tunnel, a wall whose foot follows the bank into an underpass."""
        q, out = np.atleast_2d(q), np.zeros(len(np.atleast_2d(q)), bool)
        lo, hi = np.broadcast_to(lo, len(q)), np.broadcast_to(hi, len(q))
        i, k = self.wide.query(shapely.points(q), "intersects")
        for n in np.unique(k):
            o, m = self.all[n], i[k == n]
            inn, s = o.inside(q[m])
            y, tube = o.v("y", s), o.span("tunnel", s, 3)
            side = np.where(tube, 2.0, more if o.kind in ("main", "link", "road") else 0.0)  # a tunnel with its walls and its roof
            out[m] |= (inn > -side) & (hi[m] > y + 0.05) & (lo[m] < y + np.where(tube, 6.5, ROOM))
        return out

    def surface(self, l, q, y):
        """Height of the finished road at points beside line `l`: slip roads run into the road that is drawn before them."""
        y = y.copy()
        i, k = self.tree.query(shapely.points(q), "intersects")
        for n in np.unique(k):
            o = self.paved[n]
            if o.id >= l.id or not o.fast:
                continue
            m = i[k == n]
            inn, s = o.inside(q[m])
            yo = o.v("y", s)
            w = smooth(1 + inn / 4) * (np.abs(yo - y[m]) < 0.8) * (((o.dir(s) * l.dir(l.local(q[m])[0])).sum(1)) > 0.5)
            y[m] = y[m] * (1 - w) + yo * w
        return y

    def square(self, q):
        """The square of this stretch a point lies in, else None."""
        t = f"{int(q[0] // T)}_{int(q[1] // T)}"
        return t if t in self.own else None


def even(w, step):
    """Widths that jump where lanes begin, drawn smooth without ever coming nearer to the road."""
    n = max(1, int(10 / step))
    return np.maximum(w, gaussian_filter1d(maximum_filter1d(w, 2 * n + 1, mode="nearest"), n * 0.6, mode="nearest"))
