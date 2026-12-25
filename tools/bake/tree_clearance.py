# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "matplotlib", "pillow"]
# ///
"""No tree in a street: the one rule for where a trunk may stand (docs/contracts/world.md, trees.bin).

trees.py places trunks before the real streets exist and knows only middle lines with a guessed
width. bake.py calls `settle_tile` when it writes trees.bin, with the streets as they are drawn
(roads.glb, bridges.glb): a trunk that breaks the rule goes the short way out, at most REACH metres;
only where no place exists it is left out. So every tile baked with --roads keeps the rule.

    uv run tools/bake/tree_clearance.py --world <baked world> --layers <layers> --out <folder>

measures a baked world (counts per ground and source, pictures from above of the worst places).
"""
import argparse
import json
import math
import struct
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from shapely.geometry import LineString, Point, Polygon, box

TILE = 500
REACH = 3.0  # metres a trunk may be moved
LAST_REACH = 4.0  # tried before a tree is given up
# free metres between the bark and the edge of the ground
GAP = {"lane": 0.6, "tram": 0.5, "rail": 0.5, "cycle": 0.3, "service": 0.3, "path": 0.1, "deck": 0.3}
WALK = 1.5  # what a tree leaves free of a pavement
YARD = 3.0  # a tree on a yard or car park leaves a car this much on one side; the lane through it (service) stays free
SQUARE = 2.5  # a tree inside a path leaves this much on one side: a square with trees, not a blocked path
HALF_CAR = {"tram": 1.45, "rail": 1.6}  # half the outline of the vehicle, bends included
KINDS = (("lane", ("road_", "gutter_")), ("drive", ("drive_",)), ("pave", ("pave_",)), ("verge", ("verge_",)), ("path", ("path_",)))
SOLID_LINES = ("wall", "fence", "hedge", "retaining_wall", "city_wall", "guard_rail")
NO_BODY = ("tree", "crossing", "tram_crossing", "turning_circle", "bus_stop", "station", "parking_entrance", "small_pitch", "fitness_station")
MANIFEST = Path(__file__).resolve().parents[2] / "public/vegetation/manifest.json"
FAR = 63  # largest distance step of `room`


# ---------------------------------------------------------------- trunks
class Trunks:
    """Radius of the trunk the game draws (src/world/vegetation/pick-tree.ts). Which model a tree gets
    depends on its place, so this is the thickest one it can get."""

    def __init__(self):
        m = json.loads(MANIFEST.read_text())
        self.species, self.latin, self.rules = m["species"], m["treeRules"]["latin"], m["treeRules"]["rules"]

    def radius(self, t):
        h, r = max(t["h"], 0.5), t["r"]
        known = self.latin.get((t.get("species") or "").split(" ")[0])
        if known:
            names = {known}
        elif t["kind"] != "conifer" and t.get("row") and h >= 5:
            names = {"lime", "lime_box"} if h < 14 else {"lime"}
        else:
            kind = "conifer" if t["kind"] == "conifer" else "broadleaf"
            names = {n for q in self.rules if q.get("kind", "broadleaf") == kind and q["h"][0] <= h < q["h"][1] and q.get("setting") != ["clipped"] for n, _ in q["models"]}
        best = 0.1
        for n in names or {"lime"}:
            for v in self.species[n]["variants"]:
                k = h / v["height"]
                spread = min(1.2, max(0.8, r / (v["crownRadius"] * k)))
                body = max(0.0, v["camera"].get("trunkRadius", 0) - 0.25) * k * spread
                best = max(best, body, min(0.5, max(0.2, body)))  # what is drawn, and the post one bumps into
        return best


# ---------------------------------------------------------------- the ground
def flat_triangles(path, box_):
    """(kind, polygons) of a street or bridge model: all triangles that are not upright, near `box_`."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, data = json.loads(b[20:20 + n]), 28 + n
    types = {5120: "<i1", 5121: "<u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}

    def array(i, width):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        kind = np.dtype(types[a["componentType"]])
        stride = v.get("byteStride") or kind.itemsize * width
        at = data + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.ndarray((a["count"], width), kind, b, at, (stride, kind.itemsize))
        return raw.astype(float) / np.iinfo(kind).max if a.get("normalized") else raw

    out = defaultdict(list)
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        kind = node.get("extras", {}).get("kind", "")
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            pos = array(p["attributes"]["POSITION"], 3).astype(float) * node.get("scale", [1, 1, 1]) + node.get("translation", [0, 0, 0])
            idx = array(p["indices"], 1)[:, 0].astype(int) if "indices" in p else np.arange(len(pos))
            t = pos[idx].reshape(-1, 3, 3)[:, :, [0, 2]]
            u, v = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
            area = np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) / 2
            lo, hi = t.min(1), t.max(1)
            near = (hi[:, 0] > box_[0]) & (lo[:, 0] < box_[2]) & (hi[:, 1] > box_[1]) & (lo[:, 1] < box_[3])
            t = t[(area > 1e-5) & near]
            if len(t):
                out[kind].append(t)
    return {k: shapely.polygons(np.concatenate(v)) for k, v in out.items()}


def neighbours(tid):
    ix, iz = map(int, tid.split("_"))
    return [f"{ix + i}_{iz + j}" for j in (-1, 0, 1) for i in (-1, 0, 1)]


def line_of(r):
    return LineString(np.reshape(r["line"], (-1, 2)))


def area_of(rings):
    return Polygon(np.reshape(rings[0], (-1, 2)), [np.reshape(q, (-1, 2)) for q in rings[1:]]).buffer(0)


class Ground:
    """Everything around one tile that a trunk must keep away from, `margin` metres beyond its border included."""

    def __init__(self, tid, roads, bridges, osm_of, rings, points, margin=15):
        ix, iz = map(int, tid.split("_"))
        self.x0, self.z0 = ix * TILE, iz * TILE
        frame = (self.x0 - margin, self.z0 - margin, self.x0 + TILE + margin, self.z0 + TILE + margin)
        window = box(*frame)
        parts = defaultdict(list)
        cars, drops = [], []
        for n in neighbours(tid):
            f = roads / n / "roads.glb"
            if f.exists():
                for kind, tri in flat_triangles(f, frame).items():
                    for name, starts in KINDS:
                        if kind.startswith(starts) and not kind.endswith("_edge"):
                            parts[name].append(tri)
                edges = json.loads((roads / n / "edges.json").read_text())
                cars += [line_of(p) for p in edges["parking"]]
                for k in edges["kerbs"]:
                    line = line_of(k)
                    drops += [shapely.ops.substring(line, a, b).buffer(2.5) for a, b, why in k["drops"] if why in ("driveway", "garage", "crossing") and b > a]
            f = bridges / n / "bridges.glb" if bridges else None
            if f and f.exists():
                parts["deck"] += list(flat_triangles(f, frame).values())
            osm = osm_of(n)
            if not osm:
                continue
            for r in osm["rails"]:
                if r["class"] in ("tram", "light_rail", "rail") and not r.get("tunnel"):
                    name = "rail" if r["class"] == "rail" else "tram"
                    parts[name].append(np.array([line_of(r).buffer(HALF_CAR[name], cap_style="flat")]))
            parts["cycle"] += [np.array([line_of(r).buffer(r["width"] / 2, cap_style="flat")]) for r in osm["roads"] if r["class"] == "cycleway" and not r.get("tunnel")]
            parts["service"] += [np.array([line_of(r).buffer(r["width"] / 2, cap_style="flat")]) for r in osm["roads"] if r["class"] == "service" and not r.get("tunnel") and not r.get("bridge")]
            parts["water"] += [np.array([area_of(a["rings"])]) for a in osm["areas"] if a["kind"] in ("water", "pool")]
            parts["water"] += [np.array([line_of(w).buffer(w["width"] / 2)]) for w in osm["waterways"] if not w.get("tunnel")]
            parts["fence"] += [np.array([line_of(b)]) for b in osm["lines"] if b["kind"] in SOLID_LINES]
            rings = rings + [m["rings"][0] for m in osm["missingBuildings"]]
            points = points + [(p["x"], p["z"]) for p in osm["points"] if p["kind"] not in NO_BODY]
        parts["house"] = [np.array([Polygon(np.reshape(r, (-1, 2))).buffer(0) for r in rings if len(r) >= 6])] if rings else []
        parts["drop"] = [np.array(drops)] if drops else []
        parts["body"] = [shapely.points(np.array(points))] if points else []
        self.of = {}
        for name in ("lane", "drive", "pave", "verge", "path", "deck", "tram", "rail", "cycle", "service", "water", "fence", "house", "drop", "body"):
            g = [p[shapely.intersects(p, window)] for p in parts[name] if len(p)]
            g = shapely.union_all(np.concatenate(g)) if g else Polygon()
            if name in ("lane", "drive", "pave", "verge", "path", "deck") and not g.is_empty:
                g = g.buffer(0.02, quad_segs=2).buffer(-0.02, quad_segs=2)  # slits between triangles
            g = shapely.make_valid(g)
            self.of[name] = g
        # where one can walk or drive: how much room is left beside a trunk is measured on this
        self.of["firm"] = shapely.union_all([self.of[k] for k in ("pave", "path", "drive")]).buffer(0.02, quad_segs=2)
        self.parking = shapely.union_all([c.buffer(1.0, cap_style="flat") for c in cars]) if cars else Polygon()
        self.index = {k: shapely.STRtree(shapely.get_parts(g)) for k, g in self.of.items()}

    def local(self, x, z, r):
        """The same grounds cut to a square around a place, for many questions close together."""
        window = box(x - r, z - r, x + r, z + r)
        return {k: g if g.is_empty else shapely.union_all(shapely.intersection(t.geometries[t.query(window)], window)) for (k, g), t in zip(self.of.items(), self.index.values())}


def beside(firm, x, z, r):
    """Widest strip of firm ground left beside a trunk at (x, z): the short way to the edge, and the way opposite."""
    p = Point(x, z)
    if firm.is_empty:
        return 0.0
    if firm.contains(p):
        q = shapely.shortest_line(p, firm.boundary).coords[-1]
        d = math.dist((x, z), q)
        ways = [((q[0] - x) / d, (q[1] - z) / d)] if d > 1e-6 else [(1, 0), (0, 1)]
    else:
        q = shapely.shortest_line(p, firm).coords[-1]
        d = math.dist((x, z), q)
        ways = [((x - q[0]) / d, (z - q[1]) / d)] if d > 1e-6 else [(1, 0), (0, 1)]
    best = 0.0
    for ux, uz in ways:
        for s in (1, -1):
            ray = LineString([(x + s * ux * r, z + s * uz * r), (x + s * ux * (r + 8), z + s * uz * (r + 8))])
            inside = shapely.intersection(ray, firm)
            first = [g for g in shapely.get_parts(inside) if g.length > 0.05]
            if first:
                best = max(best, max(g.length for g in first))
    return best


def faults(near, x, z, r):
    """Which grounds a trunk of radius r at (x, z) stands in or too close to: {ground: metres missing}."""
    p, out = Point(x, z), {}
    for name, gap in GAP.items():
        g = near[name]
        if g.is_empty:
            continue
        d = p.distance(g) - r
        if d < gap - 1e-3:
            if name == "path" and beside(near["firm"], x, z, r) >= SQUARE:
                continue
            out[name] = round(gap - d, 2)
    if not near["drive"].is_empty and "service" not in out and p.distance(near["drive"]) < r:
        free = beside(near["firm"], x, z, r)
        if free < YARD:
            out["drive"] = round(YARD - free, 2)
    if not near["pave"].is_empty and p.distance(near["pave"]) < r and "lane" not in out:
        free = beside(near["firm"], x, z, r)
        if free < WALK:
            out["pave"] = round(WALK - free, 2)
    return out


RING = [(0.0, 0.0)] + [(k * math.cos(a), k * math.sin(a)) for k in np.arange(0.1, LAST_REACH + 0.01, 0.1) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)]


def place(ground, near, x, z, r, others, tile_only=True):
    """The best allowed place around (x, z), or None. Verge before open ground before pavement."""
    c = np.array(RING) + (x, z)
    ok = np.ones(len(c), bool)
    if tile_only:  # the tile keeps its trees: positions in trees.bin are relative to it
        ok &= (c[:, 0] >= ground.x0) & (c[:, 0] < ground.x0 + TILE - 0.05) & (c[:, 1] >= ground.z0) & (c[:, 1] < ground.z0 + TILE - 0.05)
    pts = shapely.points(c)
    for name, gap in (*((k, g) for k, g in GAP.items() if k != "path"), ("house", 0.6), ("fence", 0.15), ("water", 0.3), ("drop", -r), ("body", 0.4)):
        if not near[name].is_empty:
            ok &= shapely.distance(pts, near[name]) >= r + gap
    if len(others):  # not closer to another tree than it was, or 2.5 m
        d0 = np.hypot(*(others - (x, z)).T)
        ok &= (np.hypot(c[:, None, 0] - others[:, 0], c[:, None, 1] - others[:, 1]) >= np.minimum(2.5, d0) - 0.02).all(1)
    if not ok.any():
        return None
    cost = np.hypot(c[:, 0] - x, c[:, 1] - z)
    cost = cost + np.where(cost > REACH + 0.01, 3.0, 0)
    verge = shapely.contains(near["verge"], pts)
    firm = shapely.contains(near["firm"], pts)
    cost = cost + np.where(verge, 0, np.where(firm, 0.6, 0.3))
    for name, extra in (("fence", 1.0), ("house", 9.0)):
        if not near[name].is_empty:
            cost = cost + extra * shapely.intersects(shapely.linestrings(np.stack([np.broadcast_to((x, z), c.shape), c], 1)), near[name])
    for i in np.argsort(np.where(ok, cost, np.inf), kind="stable"):
        if not ok[i] or cost[i] >= 9:
            return None
        if not {k for k in faults(near, *c[i], r) if k in ("pave", "path", "drive")}:
            return float(c[i][0]), float(c[i][1])
    return None


def rows_of(trees):
    rows = defaultdict(list)
    for i, t in enumerate(trees):
        if t.get("row"):
            rows[t["row"]].append(i)
    return [r for r in rows.values() if len(r) >= 3]


def settle_tile(ground, trees, trunks=None):
    """Trees of one tile, in their order -> (kept trees with the new places and `room`, report)."""
    trunks = trunks or Trunks()
    trees = [dict(t) for t in trees]
    at = np.array([(t["x"], t["z"]) for t in trees], float).reshape(-1, 2)
    was = at.copy()
    radius = [trunks.radius(t) + 0.01 for t in trees]  # places are stored in centimetres
    lanes = ground.index["lane"]
    near, bad = {}, {}
    roomy = np.full(len(trees), 99.0)
    reach = max(HALF_CAR.values()) + max(GAP.values()) + 2
    for i, (x, z) in enumerate(at):
        b = box(x - reach, z - reach, x + reach, z + reach)
        if not any(len(ground.index[k].query(b)) for k in (*GAP, "pave", "drive")):
            continue
        near[i] = ground.local(x, z, 10)
        f = faults(near[i], x, z, radius[i])
        if f:
            bad[i] = f
    first = dict(bad)

    # a planted row that mostly offends moves as one: same offset across for all, so it stays a row
    in_row = 0
    for row in rows_of(trees):
        out = [i for i in row if i in bad]
        if len(out) * 2 <= len(row):
            continue
        across = {}
        for i in row:
            others = sorted((j for j in row if j != i), key=lambda j: math.dist(at[i], at[j]))[:2]
            d = at[others[-1]] - at[others[0]] if len(others) > 1 and np.dot(at[others[0]] - at[i], at[others[-1]] - at[i]) < 0 else at[others[0]] - at[i]
            d = d / (np.hypot(*d) or 1)
            across[i] = np.array([-d[1], d[0]])
        ref = across[row[0]]
        for i in row[1:]:  # the same side for the whole row
            if np.dot(across[i], ref) < 0:
                across[i] = -across[i]
            ref = across[i]
        best = None
        for s in sorted(np.arange(-REACH, REACH + 0.01, 0.1), key=abs):
            left = 0
            for i in row:
                x, z = at[i] + across[i] * s
                n = near.get(i) or near.setdefault(i, ground.local(*at[i], 10))
                left += bool(faults(n, x, z, radius[i])) or blocked(n, x, z, radius[i]) or not inside(ground, x, z)
            if best is None or left < best[0]:
                best = (left, s)
        if best[0] < len(out) / 2 and abs(best[1]) > 0.05:
            for i in row:
                x, z = at[i] + across[i] * best[1]
                if i in bad or not (blocked(near[i], x, z, radius[i]) or faults(near[i], x, z, radius[i])):
                    if not blocked(near[i], x, z, radius[i]) and inside(ground, x, z):
                        at[i] = x, z
                        in_row += 1
                f = faults(near[i], *at[i], radius[i])
                bad.pop(i, None)
                if f:
                    bad[i] = f

    gone = {}
    for i in sorted(bad, key=lambda i: -trees[i]["h"]):
        near[i] = ground.local(*was[i], 10)
        keep = np.array([j for j in range(len(trees)) if j != i and j not in gone and abs(at[j][0] - at[i][0]) < 8 and abs(at[j][1] - at[i][1]) < 8], int)
        spot = place(ground, near[i], *at[i], radius[i], at[keep])
        if spot is None:
            gone[i] = first.get(i) or bad[i]
        else:
            at[i] = spot
    kept, moved = [], []
    for i, t in enumerate(trees):
        if i in gone:
            continue
        x, z = round(float(at[i][0]), 2), round(float(at[i][1]), 2)
        d = math.dist((x, z), was[i])
        if d > 0.005:
            t["x"], t["z"] = x, z
            moved.append({"n": i, "id": t["id"], "source": t["source"], "why": first.get(i, {"row": 0}), "from": was[i].round(2).tolist(), "to": [x, z], "by": round(d, 2)})
        k = lanes.query_nearest(Point(x, z), max_distance=FAR * 0.2, return_distance=True, all_matches=False)[1]
        t["room"] = int(min(FAR, max(1, k[0] // 0.2))) if len(k) else 0  # 0.2 m steps from the middle of the trunk to the carriageway
        kept.append(t)
    removed = [{"n": i, "id": trees[i]["id"], "source": trees[i]["source"], "row": bool(trees[i].get("row")), "h": trees[i]["h"], "why": w, "at": was[i].round(2).tolist()} for i, w in sorted(gone.items())]
    return kept, {"trees": len(trees), "offending": len(first), "moved": moved, "removed": removed, "movedAsRow": in_row}


def clear_hedges(ground, shrubs, lines):
    """Low green and hedge lines without what grows into a carriageway -> (shrub cells, their numbers left out, lines)."""
    lane = ground.of["lane"]
    if lane.is_empty:
        return shrubs, [], lines
    at = shapely.points([(s["x"], s["z"]) for s in shrubs]) if shrubs else []
    out = {int(i) for i in np.unique(ground.index["lane"].query(at, "dwithin", 1.0)[0])} if len(at) else set()
    kept = []
    for b in lines:
        cut = line_of(b).difference(lane.buffer(0.9)) if b["kind"] == "hedge" and len(b["line"]) >= 4 else None
        if cut is None or cut.length > line_of(b).length - 0.01:
            kept.append(b)
            continue
        kept += [b | {"line": [round(float(v), 2) for v in np.ravel(g.coords)]} for g in shapely.get_parts(cut) if g.length > 0.5]
    return [s for i, s in enumerate(shrubs) if i not in out], sorted(out), kept


def inside(ground, x, z):
    return ground.x0 <= x < ground.x0 + TILE - 0.05 and ground.z0 <= z < ground.z0 + TILE - 0.05


def blocked(near, x, z, r):
    p = Point(x, z)
    return any(not near[k].is_empty and p.distance(near[k]) < r + gap for k, gap in (("house", 0.6), ("fence", 0.15), ("water", 0.3), ("drop", -r), ("body", 0.4)))


# ---------------------------------------------------------------- measuring a baked world
def read_world(world, layers, tid):
    data = json.loads((world / "tiles" / tid / "data.json").read_text())
    rec = np.dtype("<u2,<u2,<f4,<u2,<u2,u1,u1,u1,u1")
    rows = np.frombuffer((world / "tiles" / tid / "trees.bin").read_bytes(), rec, offset=4)
    x0, z0 = (int(v) * TILE for v in tid.split("_"))
    names = next(t for t in json.loads((world / "manifest.json").read_text())["tiles"] if t["id"] == tid)["treeSpecies"]
    source = [t["source"] for t in json.loads((layers / tid / "trees.json").read_text())["trees"]]
    log = world / "trees-moved.json"
    if log.exists():
        lost = {m["n"] for m in json.loads(log.read_text()).get(tid, {"removed": []})["removed"]}
        source = [s for i, s in enumerate(source) if i not in lost]
    trees = [{"id": str(i), "x": x0 + a / 100, "z": z0 + b / 100, "h": h / 100, "r": r / 100, "kind": "conifer" if k == 1 else "broadleaf",
              "species": names[s - 1]["name"] if s else None, "row": bool(f & 1), "source": source[i]} for i, (a, b, _, h, r, k, s, f, _) in enumerate(rows.tolist())]
    return data, trees


def picture(path, ground, trees, marks, title, x, z, size=30, before=None):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(9, 9))
    ax.set_facecolor("#dfe8cf")
    colours = {"verge": "#9cc77a", "pave": "#d9d2c5", "path": "#e6cf9c", "drive": "#b9b3ab", "lane": "#6d6f75", "tram": "#7b5ca8", "rail": "#a08870", "cycle": "#c98080", "deck": "#4d6f91", "house": "#403a38", "water": "#7fb2dd"}
    for k, c in colours.items():
        for p in shapely.get_parts(ground.of[k].intersection(box(x - size, z - size, x + size, z + size))):
            if p.geom_type == "Polygon":
                q = [np.asarray(p.exterior.coords)] + [np.asarray(h.coords) for h in p.interiors]
                from matplotlib.path import Path as Outline
                ax.add_patch(__import__("matplotlib").patches.PathPatch(Outline.make_compound_path(*[Outline(v) for v in q]), fc=c, ec="none", alpha=0.6 if k in ("tram", "rail", "cycle") else 1))
    trunks = Trunks()
    for i, t in enumerate(trees):
        if abs(t["x"] - x) < size and abs(t["z"] - z) < size:
            ax.add_patch(plt.Circle((t["x"], t["z"]), trunks.radius(t), color="#d01c1c" if i in marks else "#1d5c22"))
            if i in marks:
                ax.add_patch(plt.Circle((t["x"], t["z"]), 1.4, fill=False, color="#d01c1c", lw=2))
    for a, b in before or []:
        ax.annotate("", b, a, arrowprops={"arrowstyle": "->", "color": "#1c4fd0", "lw": 1.4}, annotation_clip=True)
    ax.set(xlim=(x - size, x + size), ylim=(z + size, z - size), aspect="equal", title=title)
    fig.savefig(path, dpi=100, bbox_inches="tight")
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--layers", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--worst", type=int, default=6, help="pictures of this many places")
    ap.add_argument("--at", nargs="*", default=[], help="more pictures at x,z,name")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    tiles = [t["id"] for t in json.loads((a.world / "manifest.json").read_text())["tiles"]]
    osm_of = lambda t: json.loads((a.layers / t / "osm.json").read_text()) if (a.layers / t / "osm.json").exists() else None
    worlds = {t: read_world(a.world, a.layers, t) for t in tiles}
    rings = [b["ring"] for d, _ in worlds.values() for b in d["buildings"]]
    trunks, table, found, grounds = Trunks(), Counter(), [], {}
    for tid in tiles:
        g = grounds[tid] = Ground(tid, a.world / "roads", a.world / "bridges", osm_of, rings, [])
        trees = worlds[tid][1]
        n = 0
        for i, t in enumerate(trees):
            r = trunks.radius(t)
            p = Point(t["x"], t["z"])
            source = t["source"] + (" (row)" if t["row"] and t["source"] != "osm-row" else "")
            table["trees", source] += 1
            if g.of["house"].intersects(p):
                table["inside a house (not drawn)", source] += 1
                continue
            near = g.local(t["x"], t["z"], 10)
            f = faults(near, t["x"], t["z"], r)
            if not near["lane"].is_empty and p.distance(near["lane"]) < r:
                f["touching the lane"] = 1
            if g.parking.distance(p) < r:
                table["in a parking row (information)", source] += 1
            for k in f:
                table[k, source] += 1
            if f:
                n += 1
                found.append((tid, i, f))
                table["any", source] += 1
        print(tid, len(trees), "trees,", n, "break the rule", flush=True)
    sources = sorted({s for _, s in table})
    lines = ["| ground | " + " | ".join(sources) + " | all |", "|---" * (len(sources) + 2) + "|"]
    for k in dict.fromkeys(["trees", "any", "touching the lane", *GAP, "drive", "pave", *(k for k, _ in table)]):
        lines.append(f"| {k} | " + " | ".join(str(table[k, s]) for s in sources) + f" | {sum(table[k, s] for s in sources)} |")
    print("\n".join(lines))
    (a.out / "table.md").write_text("\n".join(lines) + "\n")
    (a.out / "found.json").write_text(json.dumps([{"tile": t, "n": i, "x": worlds[t][1][i]["x"], "z": worlds[t][1][i]["z"], "source": worlds[t][1][i]["source"], "why": f} for t, i, f in found]))
    spots, left = [], [(t, worlds[t][1][i]["x"], worlds[t][1][i]["z"]) for t, i, f in found if "lane" in f]
    for _ in range(a.worst):
        if not left:
            break
        c = max(left, key=lambda p: sum(math.dist(p[1:], q[1:]) < 30 for q in left))
        spots.append((c[0], c[1], c[2], f"worst-{len(spots) + 1}"))
        left = [q for q in left if math.dist(c[1:], q[1:]) > 45]
    for s in a.at:
        x, z, name = s.split(",")
        spots.append((f"{math.floor(float(x) / TILE)}_{math.floor(float(z) / TILE)}", float(x), float(z), name))
    log = a.world / "trees-moved.json"
    moves = {t: [(m["from"], m["to"]) for m in v["moved"]] for t, v in json.loads(log.read_text()).items()} if log.exists() else {}
    for t, x, z, name in spots:
        picture(a.out / f"{name}.png", grounds[t], worlds[t][1], {i for u, i, _ in found if u == t}, f"{name}: tile {t}, x {x:.0f}, z {z:.0f}", x, z, before=moves.get(t))
        print(name, t, round(x), round(z))


if __name__ == "__main__":
    main()
