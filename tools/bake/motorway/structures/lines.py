"""The carriageways a stretch was baked with, read from `alignment.json`, and the finished ground from `height.bin`."""
import json
import sys
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import chains as ch  # noqa: E402

T = 500
smooth = lambda v: (lambda x: x * x * (3 - 2 * x))(np.clip(v, 0, 1))  # noqa: E731


def line_of(j):
    """A line of the alignment with the questions a Chain answers (local, inside, val, flag)."""
    c = object.__new__(ch.Chain)
    c.i, c.kind, c.cls, c.ref, c.ways, c.spans, c.limits = j["id"], j["kind"], j["class"], j["ref"], j["ways"], j["spans"], j.get("limits", [])
    c.p = np.stack([j["x"], j["z"]], 1).astype(float)
    c.h, c.g, c.wl, c.wr = (np.array(j[k], float) for k in ("y", "ground", "left", "right"))
    c.ds, c.L = j["step"], j["length"]
    c.s = np.arange(len(c.p)) * c.ds
    c.lanes, c.lw = np.array(j["lanes"]), np.array(j["laneWidth"], float)
    for k in ("bridge", "tunnel"):
        f = np.zeros(len(c.s), bool)
        for sp in c.spans:
            if sp["kind"] == k:
                f |= (c.s >= sp["from"] - 0.6 * c.ds) & (c.s <= sp["to"] + 0.6 * c.ds)
        setattr(c, k, f)
    c.frame()
    return c


class Stretch:
    def __init__(self, folder):
        a = json.loads((folder / "alignment.json").read_text())
        self.folder, self.name, self.tiles, self.credit = folder, a["stretch"], a["squares"], a["credit"]
        self.lines = [line_of(j) for j in a["lines"]]
        self.region = shapely.union_all([shapely.box(i * T, j * T, i * T + T, j * T + T) for i, j in (map(int, t.split("_")) for t in self.tiles)])
        self.beside = self.side_paths()  # way ids of footpaths that are part of a road's bridge
        self.lines = [c for c in self.lines if not (c.kind == "path" and c.i in self.beside)]
        self.pave = [shapely.LineString(c.p).buffer(max(c.wl.max(), c.wr.max()) + 6) for c in self.lines]
        self.tree = shapely.STRtree(self.pave)
        self.grid = {}
        self.bare = False  # True: the ground is not baked yet, the terrain on the lines stands in

    def side_paths(self):
        """Footpath bridges the map draws beside a road bridge: one structure in reality, {line: (way of the path, way of the road)}."""
        roads = [c for c in self.lines if c.kind in ("main", "link", "road") and c.bridge.any()]
        tree, out = shapely.STRtree([shapely.LineString(c.p) for c in roads]), {}
        for c in self.lines:
            if c.kind != "path" or not c.bridge.any():
                continue
            k = np.flatnonzero(c.bridge)
            for m in tree.query(shapely.LineString(c.p), "dwithin", distance=14):
                o = roads[m]
                s, lat, off = o.local(c.p[k])
                along = np.abs((o.d[np.clip(np.rint(s / o.ds).astype(int), 0, len(o.s) - 1)] * c.d[k]).sum(1))
                if ((np.abs(lat) < 14) & (off < 1) & (along > 0.95) & o.flag("bridge", s)).mean() > 0.6:
                    out[c.i] = (int(c.ways[0]["id"][1:]), int(o.ways[0]["id"][1:]))
                    break
        return out

    def ground(self, q):
        """Finished terrain at points; NaN outside the stretch."""
        q = np.asarray(q, float)
        out = np.full(len(q), np.nan)
        ix, iz = np.floor(q[:, 0] / T).astype(int), np.floor(q[:, 1] / T).astype(int)
        for i, j in {(int(a), int(b)) for a, b in zip(ix, iz)}:
            t = f"{i}_{j}"
            if t not in self.tiles:
                continue
            if t not in self.grid:
                if not (self.folder / "tiles" / t / "height.bin").exists():
                    self.bare = True
                    continue
                self.grid[t] = np.fromfile(self.folder / "tiles" / t / "height.bin", "<f4").reshape(251, 251).astype(float)
            h, m = self.grid[t], (ix == i) & (iz == j)
            u = (q[m] - [i * T, j * T]) / 2
            a, b = (np.clip(np.floor(u[:, k]).astype(int), 0, 249) for k in (0, 1))
            x, z = u[:, 0] - a, u[:, 1] - b
            p, r, d, s = h[b, a], h[b, a + 1], h[b + 1, a], h[b + 1, a + 1]
            out[m] = np.where(x + z <= 1, p + (r - p) * x + (d - p) * z, s + (d - s) * (1 - x) + (r - s) * (1 - z))
        return out

    def near(self, geom, but=None):
        return [self.lines[k] for k in sorted(self.tree.query(geom, "intersects")) if self.lines[k] is not but]

    def y(self, c, q):
        """Surface of a line at points: level across, running into earlier lines at its own height."""
        q = np.asarray(q, float)
        y = c.val("h", c.local(q)[0])
        if c.kind in ("path", "rail"):
            return y
        for o in self.near(shapely.MultiPoint(q), c):
            if o.i > c.i or o.kind in ("path", "rail"):
                continue
            s, _, off = o.local(q)
            w = smooth(1 + o.inside(q) / 4) * (np.abs(o.val("h", s) - y) < 1.0)
            y = y * (1 - w) + o.val("h", s) * w
        return y

    def gap(self, c, q, y):
        """Metres from points to the paving of the nearest other line at about the same height, and whether that one is on a bridge."""
        g, br = np.full(len(q), 99.0), np.zeros(len(q), bool)
        for o in self.near(shapely.MultiPoint(q).buffer(6), c):
            s, _, _ = o.local(q)
            d = np.where(np.abs(o.val("h", s) - y) < 1.5, -o.inside(q), 99)
            m = d < g
            g[m], br[m] = d[m], o.flag("bridge", s)[m]
        return g, br


def paving(c, a, b, left=0.0, right=0.0):
    """Outline of the paving between two distances, wider by `left` and `right`."""
    m = np.unique(np.clip(np.concatenate([[a, b], c.s[(c.s > a) & (c.s < b)]]), 0, c.L))
    if len(m) < 2:
        return shapely.Polygon()
    p, n = (np.stack([np.interp(m, c.s, v[:, k]) for k in (0, 1)], 1) for v in (c.p, c.n))
    l, r = p - n * (c.val("wl", m) + left)[:, None], p + n * (c.val("wr", m) + right)[:, None]
    g = shapely.Polygon(np.concatenate([l, r[::-1]]))
    return g if g.is_valid else g.buffer(0)
