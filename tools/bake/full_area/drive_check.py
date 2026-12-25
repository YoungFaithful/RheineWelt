# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "scipy>=1.14", "shapely>=2", "rasterio>=1.4", "mapbox-earcut>=1"]
# ///
"""Can one drive under and over every bridge? Runs on a finished world and uses only what the game collides with.

Under: along each street, path and railway that passes below a bridge or is mapped as tunnel, a box 2.5 m wide and 2 m high is moved
0.3 m above the ground; every solid triangle that touches it is a fault, and so is a step of the ground.
Through: the same ride as over, from the road before a tunnel tube (tubes.py) to the road behind it.
Over: along the middle of each mapped bridge, from the road before to the road behind, the highest surface a car can roll onto is
followed every 25 cm; a step over 15 cm, a fall and anything solid in the box above it are faults.

  uv run tools/bake/full_area/drive_check.py --world DIR [--json OUT]     exit 1 with faults
"""
import argparse
import functools
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString

import common as c
import decks
import osm_all
import roads_common as rc


class Solid:
    def __init__(self, world):
        self.w = world
        self.tiles = {d.name for d in (world / "tiles").iterdir() if (d / "height.bin").exists()}

    @functools.lru_cache(16)
    def tile(self, t):
        out = []
        for f in (self.w / "tiles" / t / "buildings_col.bin", self.w / "roads" / t / "collision.bin"):
            if not f.exists() or f.stat().st_size < 9:
                continue
            nv, nt = (int(v) for v in np.fromfile(f, "<u4", 2))
            if nt:
                v = np.fromfile(f, "<f4", nv * 3, offset=8).reshape(-1, 3)
                out.append(v[np.fromfile(f, "<u4", nt * 3, offset=8 + 12 * nv).reshape(-1, 3)].astype(float))
        tri = np.concatenate(out) if out else np.zeros((0, 3, 3))
        h = np.fromfile(self.w / "tiles" / t / "height.bin", "<f4").reshape(251, 251)
        return tri, h, STRtree(shapely.box(tri[:, :, 0].min(1), tri[:, :, 2].min(1), tri[:, :, 0].max(1), tri[:, :, 2].max(1))) if len(tri) else None

    def names(self, q, r=0.0):
        x, z = q[:, 0], q[:, 1]
        return {f"{int(a)}_{int(b)}" for dx in (-r, r) for dz in (-r, r) for a, b in np.unique(np.stack([(x + dx) // 500, (z + dz) // 500], 1), axis=0)} & self.tiles

    def near(self, line, r):
        q = np.array(line.segmentize(20).coords)[:, :2]
        out = [np.zeros((0, 3, 3))]
        for t in self.names(q, r):
            tri, _, tree = self.tile(t)
            if tree is not None:
                out.append(tri[tree.query(line.buffer(r), "intersects")])
        return np.concatenate(out)

    def ground(self, q):
        out = np.full(len(q), np.nan)
        for t in self.names(q):
            i0, j0 = (int(v) * 500 for v in t.split("_"))
            m = (q[:, 0] // 500 * 500 == i0) & (q[:, 1] // 500 * 500 == j0)
            h = self.tile(t)[1]
            u, v = (q[m, 0] - i0) / 2, (q[m, 1] - j0) / 2
            i, j = np.minimum(u.astype(int), 249), np.minimum(v.astype(int), 249)
            a, b = u - i, v - j
            p, r, s, w = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            out[m] = np.where(a + b <= 1, p + (r - p) * a + (s - p) * b, w + (s - w) * (1 - a) + (r - w) * (1 - b))
        return out


    @functools.lru_cache(16)
    def lowered(self, t):
        """Metres the ground was lowered by for a structure, on the ground's grid."""
        out = np.zeros((251, 251), "f4")
        f = self.w / "bridges" / t / "edit.json"
        if f.exists():
            i0, j0 = (int(v) * 500 for v in t.split("_"))
            for x, z, d in json.loads(f.read_text()).get("settle", {}).get("drops", []):
                i, j = round((x - i0) / 2), round((z - j0) / 2)
                if 0 <= i < 251 and 0 <= j < 251:
                    out[j, i] = d
        return out

    def drop(self, q):
        """The most the ground was lowered by at the grid points round each point."""
        out = np.zeros(len(q))
        for t in self.names(q):
            i0, j0 = (int(v) * 500 for v in t.split("_"))
            m = (q[:, 0] // 500 * 500 == i0) & (q[:, 1] // 500 * 500 == j0)
            h = self.lowered(t)
            i, j = np.minimum(((q[m, 0] - i0) / 2).astype(int), 249), np.minimum(((q[m, 1] - j0) / 2).astype(int), 249)
            out[m] = np.stack([h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]]).max(0)
        return out


def begin(w, r, tubes, q, g, top):
    """Where a wheel's height on a road is known for sure, and which: (point, [heights to try])."""
    mid = len(q) // 2
    near = lambda i, y: min([g[i], *top[i]], key=lambda v: abs(v - y))
    if r["id"] in tubes:
        return mid, [near(mid, float(tube_floor(tubes[r["id"]], q[mid:mid + 1])[0]))]
    above = [[v for v in c if v > g[i] + 0.4] for i, c in enumerate(top)]
    free = [i for i in range(len(q)) if not above[i]]  # nothing above: the road lies on the ground there
    if not r.get("bridge") and (free or r.get("tunnel")):
        d = w.drop(q)
        calm = [i for i in free if d[i] < 0.3]  # and no tunnel was dug under it
        if calm or r.get("tunnel") or not d.any():
            i0 = min(calm or free or [mid], key=lambda i: abs(i - mid))
            return i0, [max([g[i0], *[v for v in top[i0] if v < g[i0] + 0.4]])]
        i0 = min(range(len(q)), key=lambda i: (round(float(d[i]), 1), abs(i - mid)))
        return i0, [near(i0, g[i0] + d[i0] + 0.1)]
    a = above[mid]  # a deck with another one or a roof over it
    return mid, sorted({max(a, default=near(mid, g[mid])), max([v for v in a if v < min(a) + 2], default=near(mid, g[mid]))})


def fences(world):
    """Fences, walls, guard rails and hedges of barriers/ as (lines, names); they stand on the ground."""
    lines, names = [], []
    for f in sorted((world / "barriers").glob("*_*.json")) if (world / "barriers").exists() else []:
        d = json.loads(f.read_text())
        for k in d["runs"] + d["hedges"]:
            q = np.reshape(k["line"], (-1, 2))
            if len(q) > 1:
                lines.append(LineString(q))
                names.append(f"{k.get('t', 'hedge')} {k['h']} m ({k['why']}) {f.stem}")
    return STRtree(lines), names


def box_hits(tri, a, b, half, lo, hi):
    """Triangles that touch the upright box between two points (x, y, z): the box follows the slope from a to b."""
    if not len(tri):
        return np.zeros(0, bool)
    d = b - a
    L = np.hypot(d[0], d[2])
    f = np.array([d[0], 0, d[2]]) / max(L, 1e-9)
    r = np.array([-f[2], 0, f[0]])
    q = tri - a
    s, t = q @ f, q @ r
    y = q[..., 1] - s * (d[1] / max(L, 1e-9))  # shear the slope away
    p = np.stack([s - L / 2, y - (lo + hi) / 2, t], -1)
    e = np.array([L / 2, (hi - lo) / 2, half])
    hit = (p.min(1) <= e).all(1) & (p.max(1) >= -e).all(1)
    k = np.flatnonzero(hit)
    if not len(k):
        return hit
    p = p[k]
    edge = np.roll(p, -1, 1) - p
    n = np.cross(edge[:, 0], edge[:, 1])
    ok = np.abs((n * p[:, 0]).sum(1)) <= (np.abs(n) * e).sum(1)
    for i in range(3):
        for ax in np.eye(3):
            v = np.cross(edge[:, i], ax)
            w = np.einsum("nij,nj->ni", p, v)
            rad = (np.abs(v) * e).sum(1)
            ok &= (w.min(1) <= rad) & (w.max(1) >= -rad)
    hit[k] = ok
    return hit


def surfaces(tri, q):
    """Heights of all upward triangles over each point: list of arrays."""
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]) if len(tri) else np.zeros((0, 3))
    keep = np.abs(n[:, 1]) > 0.35 * np.linalg.norm(n, axis=1).clip(1e-9)
    tri, n = tri[keep], n[keep]
    out = [[] for _ in q]
    if len(tri):
        i, j = STRtree(shapely.polygons(tri[:, :, [0, 2]])).query(shapely.points(q), "intersects")
        y = tri[j, 0, 1] - (n[j, 0] * (q[i, 0] - tri[j, 0, 0]) + n[j, 2] * (q[i, 1] - tri[j, 0, 2])) / n[j, 1]
        for a, b in zip(i, y):
            out[a].append(b)
    return out


def tube_floor(tube, q):
    """Height of a tunnel's floor (crossings.json, `tubes`) at points along it."""
    p = np.array(tube["line"])
    l = LineString(p[:, [0, 2]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p[:, [0, 2]], axis=0).T))]
    return np.interp([l.project(shapely.Point(v)) for v in q], s, p[:, 1])


def passage(w, v, l, back):
    """Go through as a wheel does: start 10 m outside and always take the highest surface that is at most 0.4 m above.
    So a road on a cover stays on the cover, whatever the ground below it was lowered to, and a ramp is used."""
    a, b = sorted(l.project(shapely.Point(v.coords[k])) for k in (0, -1))
    n = max(1, int(np.ceil((b - a) / 2)))
    s = np.concatenate([np.arange(a - 10, a, 0.5), np.linspace(a, b, 4 * n + 1)[:-1], np.arange(b, b + 10, 0.5)])
    e, L = np.array(l.coords)[:, :2], l.length
    u0, u1 = (e[1] - e[0]) / np.hypot(*(e[1] - e[0])), (e[-1] - e[-2]) / np.hypot(*(e[-1] - e[-2]))
    q = np.array([e[0] + u0 * t if t < 0 else e[-1] + u1 * (t - L) if t > L else l.interpolate(t).coords[0][:2] for t in s])
    g = w.ground(q)
    i0, i1 = 20, 20 + 4 * n
    if np.isnan(g[i0:i1 + 1]).any():
        return None
    tri = w.near(LineString(q), 1.5)
    top = surfaces(tri, q)
    y, h = np.full(len(q), np.nan), None
    for i in (range(len(q) - 1, -1, -1) if back else range(len(q))):
        if np.isnan(g[i]):
            continue
        reach = [t for t in top[i] if g[i] - 0.05 < t < (g[i] + 0.2 if h is None else h) + 0.4]
        h = y[i] = max([g[i], *reach])
    p, f = q[i0:i1 + 1:4], y[i0:i1 + 1:4]
    at = lambda i: (np.array([p[i][0], f[i], p[i][1]]), np.array([p[i + 1][0], f[i + 1], p[i + 1][1]]))
    bad = [i for i in range(n) if box_hits(tri, *at(i), 1.25, 0.3, 2.3).any()]
    walk = not any(box_hits(tri, *at(i), 0.35, 0.4, 1.9).any() for i in bad)
    slope = np.abs(np.diff(f)) / np.maximum(np.hypot(*np.diff(p, axis=0).T), 0.3)
    jump = np.abs(np.diff(y[i0:i1 + 1]))
    return p, bad, walk, float(slope.max()), bool(slope.max() > 0.6 or jump.max() > 0.4), int(slope.argmax())  # steeper than any garage ramp


def under(w, ways, bridges, fence, tubes):
    tree = STRtree([l.buffer((r.get("width") or 4) / 2 + 1) for r, l in bridges])
    tree2, names = fence
    for r, l in ways:
        if r.get("bridge"):
            continue
        part = [l] if r.get("tunnel") else []
        if not part:
            g = [bridges[k] for k in tree.query(l, "intersects")]
            g = [b.buffer((q.get("width") or 4) / 2 + 5, cap_style="flat") for q, b in g if (q.get("layer") or 1) > (r.get("layer") or 0) and b.intersection(l).geom_type != "LineString" and b.intersects(l) and l.boundary.distance(b.intersection(l)) > 0.5]
            if not g:
                continue
            x = l.intersection(shapely.union_all(g))
            part = [v for v in (x.geoms if hasattr(x, "geoms") else [x]) if v.geom_type == "LineString" and v.length > 0.5]
        for v in part:
            best = min((passage(w, v, l, back) for back in (False, True)), key=lambda x: (len(x[1]) + 100 * x[4], x[3]) if x else (1e9, 0))
            if best is None:
                continue
            if r["id"] in tubes:  # tubes can lie one over the other: each has its own floor
                n = max(1, int(np.ceil(v.length / 2)))
                q = np.array([v.interpolate(k, normalized=True).coords[0][:2] for k in np.linspace(0, 1, n + 1)])
                g, tri = w.ground(q), w.near(v, 1.5)
                floor, top = tube_floor(tubes[r["id"]], q), surfaces(tri, q)
                g = [max([y for y in [g[i], *top[i]] if y < floor[i] + 0.4], default=g[i]) for i in range(n + 1)]
                bad = [i for i in range(n) if box_hits(tri, np.array([q[i][0], g[i], q[i][1]]), np.array([q[i + 1][0], g[i + 1], q[i + 1][1]]), 1.25, 0.3, 2.3).any()]
                slope = np.abs(np.diff(g)) / np.maximum(np.hypot(*np.diff(q, axis=0).T), 0.3)
                walk, k = not bad, int(slope.argmax())
                steepest, steep = float(slope.max()), slope.max() > 0.6
            else:
                q, bad, walk, steepest, steep, k = best
            steep = steep and r["class"] != "steps"
            yield {"way": r["id"], "class": r["class"], "name": r.get("name") or r.get("ref"), "tunnel": bool(r.get("tunnel")), "metres": round(v.length, 1),
                   "blocked": len(bad), "personFits": walk, "at": np.round(q[bad[len(bad) // 2]] if bad else q[k], 1).tolist(), "steepest": round(steepest, 2), "fences": sorted({names[k] for k in tree2.query(v, "dwithin", 1.2)}), "ok": not bad and not steep}


def over(w, chains, fence, tubes=None):
    tree2, names = fence
    for d in chains:
        l = LineString(d["p"])
        a, b = max(0, d["a"] - 60), min(l.length, d["b"] + 60)
        s = np.arange(a, b, 0.25)
        q = np.array([l.interpolate(v).coords[0][:2] for v in s])
        g = w.ground(q)
        inside = (s >= d["a"]) & (s <= d["b"])
        if len(s) < 4 or np.isnan(g[inside]).any():
            continue
        k = np.flatnonzero(~np.isnan(g))
        s, q, g = s[k], q[k], g[k]
        tri = w.near(LineString(q), 1.5)
        have = surfaces(tri, q)
        starts = [max([g[0]] + [v for v in have[0] if v < g[0] + 0.4])]
        if tubes and d["ids"][0] in tubes:  # a ride may begin inside a tunnel, on a certain floor
            want = tube_floor(tubes[d["ids"][0]], q[[np.abs(s - d["a"]).argmin()]])[0]
            starts = [min([g[0], *have[0]], key=lambda v: abs(v - want))]
        elif max(have[0], default=g[0]) > g[0] + 0.4:  # the line begins on another bridge: the car comes along that deck, not on the ground below
            back = (q[0] - q[min(8, len(q) - 1)]) / max(np.hypot(*(q[0] - q[min(8, len(q) - 1)])), 1e-6)  # does it go on 8 m before the line?
            behind = np.array([q[0] + 8 * (np.cos(t) * back + np.sin(t) * np.array([-back[1], back[0]])) for t in (-0.35, 0, 0.35)])
            more = [v for u in surfaces(w.near(LineString(behind), 1.5), behind) for v in u]
            starts += sorted({round(float(v), 2) for v in have[0] if v > g[0] + 0.4 and any(abs(v - u) < 0.8 for u in more)})
        best = None
        for start in starts:
            y = np.zeros(len(s))
            y[0] = start
            faults = []
            for i in range(1, len(s)):
                y[i] = max([g[i]] + [v for v in have[i] if v < y[i - 1] + 0.45])
                if abs(y[i] - y[i - 1]) > (0.15 if d["fam"] != "path" else 0.2) and d["r"]["class"] != "steps":
                    faults.append((round(float(y[i] - y[i - 1]), 2), np.round(q[i], 1).tolist()))
            hits = 0
            pos = None
            for i in range(0, len(s) - 8, 8):
                hh = box_hits(tri, np.array([q[i][0], y[i], q[i][1]]), np.array([q[i + 8][0], y[i + 8], q[i + 8][1]]), 1.0 if d["fam"] != "path" else 0.5, 0.35, 2.0)
                if hh.any():
                    hits += 1
                    pos = pos or np.round(q[i], 1).tolist()
            if best is None or len(faults) + hits < best[0]:
                best = len(faults) + hits, y, faults, hits, pos
            if not best[0]:
                break
        _, y, faults, hits, pos = best
        low = q[(y - g < 1.0)]
        on = sorted({names[k] for v in low[::2] for k in tree2.query(shapely.Point(v), "dwithin", 1.0)})
        yield {"way": d["ids"][0], "class": d["r"]["class"], "name": d["r"].get("name") or d["r"].get("ref"), "metres": round(d["b"] - d["a"]),
               "steps": len(faults), "worst": max(faults, key=lambda f: abs(f[0])) if faults else None, "blocked": hits, "at": faults[0][1] if faults else pos or np.round(q[len(q) // 2], 1).tolist(), "fences": on, "ok": not faults and not hits}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--json", type=Path)
    ap.add_argument("--near", type=float, nargs=3, metavar=("X", "Z", "R"))
    a = ap.parse_args()
    w = Solid(a.world)
    data = osm_all.load()
    ways = [(r, l) for r, l in data["roads"] + data["rails"] if decks.family(r) and l.length > 0.5]
    rep = c.FULL / "bridges/report.json"  # tracks over mapped tunnels that decks.py made bridges
    if rep.exists():
        ways = decks.split(ways, json.loads(rep.read_text()).get("overTunnels", []))
    m = json.loads((a.world / "manifest.json").read_text())
    streets = set(m["roads"]["tiles"]) if "roads" in m else w.tiles  # tiles without streets are not finished
    w.tiles &= streets
    if a.near:
        q = shapely.Point(a.near[:2]).buffer(a.near[2])
        ways = [v for v in ways if v[1].intersects(q)]
    bridges = [v for v in ways if v[0].get("bridge")]
    f = a.world / "bridges/crossings.json"
    tubes = {t["way"]: t for t in json.loads(f.read_text()).get("tubes", [])} if f.exists() else {}
    fence = fences(a.world)
    rep = {"world": str(a.world), "under": list(under(w, ways, bridges, fence, tubes)), "over": list(over(w, decks.chains(ways), fence)),
           "through": list(over(w, decks.chains([v for v in ways if not v[0].get("tunnel") or v[0]["id"] in tubes], "tunnel"), fence, tubes))}
    if a.json:
        a.json.write_text(json.dumps(rep, ensure_ascii=False, indent=1))
    n = 0
    for k in ("under", "over", "through"):
        bad = [r for r in rep[k] if not r["ok"]]
        n += len(bad)
        print(f"{k}: {len(rep[k])} checked, {len(bad)} faults (cars {sum(rc.base(r) in rc.CAR for r in bad)}" + (f", of the others {sum(rc.base(r) not in rc.CAR and r['personFits'] for r in bad)} leave room for a person" if k == "under" else "") + ")")
        for r in rep[k]:
            if r["fences"]:
                n += 1
                print("   FENCE", r["way"], r["class"], r["name"], r["at"], r["fences"][:4])
        for r in sorted(bad, key=lambda r: (rc.base(r) not in rc.CAR, r["class"])):
            print("  ", {i: v for i, v in r.items() if i not in ("ok",)})
    sys.exit(1 if n else 0)


if __name__ == "__main__":
    main()
