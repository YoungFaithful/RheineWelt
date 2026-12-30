# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2"]
# ///
"""Cycle paths beside pavements for src/world/cycle-paths/: where the map has a path of its own for bicycles, laid into the
cross-section of the baked streets. The tiles' data.json does not keep what this needs (separated from the walkers or not,
the surface and width of the cycle part), so it is read from the raw map.

  uv run tools/traffic/cycle_paths.py <osm.pbf> <baked world> <tiles, e.g. 0_-1,0_-2> <out: traffic/cycle-paths.json>

Taken: ways for bicycles and walkers that the map calls separated, cycle paths of their own beside a street, and streets with a
cycle path as a tag (`track`). Lanes on the carriageway (`lane`) give a list of their own: the line towards the cars. Not taken: shared paths (no line parts bicycles from walkers there), crossings and islands.
The map draws one line for both parts. It is taken as the border between them, moved so that the walkers keep their slabs and
the kerb its strip; bicycles ride on the side of the street.

A stretch: `line` = its middle, x, z, x, z ..., the walkers to the right of it; `width`; `surface` = asphalt or paving;
`alone` = no footway beside it; `age` 0 to 1 from the mapped condition of path and street; `trees` = x, z, height of trees near it.
"""
import json
import math
import re
import struct
import sys
from pathlib import Path

import numpy as np
import osmium
import shapely
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, box

from join_lines import join_lanes

pbf, world, tiles, out = sys.argv[1:]
world, tiles = Path(world), tiles.split(",")
manifest = json.loads((world / "manifest.json").read_text())
E0, N0, SIZE = manifest["origin"]["e"], manifest["origin"]["n"], manifest["tileSize"]
WIDTH, LEAST, MOST = 1.6, 1.2, 2.0  # metres: where the map names none, and the limits of what it names
WALK = 1.2  # metres of paving the walkers keep
STRIP = 0.5  # from the front of the kerb to the cycle path
GAP = 8  # a shorter gap between two pieces of one path is closed
SHORT = 6  # shorter pieces are left out
REACH = 9.0
FINE = 0.1
CONDITION = {"excellent": 0.1, "good": 0.35, "intermediate": 0.6, "bad": 0.85, "very_bad": 1.0}
PAVED = {"pave_slabs", "pave_blocks"}
PATHS = {"path_paving", "path_asphalt", "path_gravel", "drive_paving", "drive_asphalt", "drive_concrete", "drive_sett"}
GREEN = {"verge_grass", "bank_paved", "bank_grass"}

area = shapely.union_all([box(x, z, x + SIZE, z + SIZE) for x, z in ((t["x0"], t["z0"]) for t in manifest["tiles"] if t["id"] in tiles)])


def ways():
    to = Transformer.from_crs(4326, manifest["origin"]["epsg"], always_xy=True)
    back = Transformer.from_crs(manifest["origin"]["epsg"], 4326, always_xy=True)
    x0, z0, x1, z1 = area.bounds
    lon, lat = back.transform([x0 + E0, x1 + E0], [N0 - z1, N0 - z0])
    for o in osmium.FileProcessor(pbf).with_locations():
        if not o.is_way() or "highway" not in o.tags:
            continue
        c = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if len(c) < 2 or not any(lon[0] - 0.01 < x < lon[1] + 0.01 and lat[0] - 0.01 < y < lat[1] + 0.01 for x, y in c):
            continue
        e, n = to.transform(*zip(*c))
        line = LineString([(a - E0, N0 - b) for a, b in zip(e, n)])
        if line.length > 0.5 and line.intersects(area):
            yield f"w{o.id}", dict(o.tags), line


def glb(file):
    """(kind, triangles as an n x 3 x 2 array of x, z) of every mesh."""
    raw = file.read_bytes()
    n = struct.unpack("<I", raw[12:16])[0]
    head, data = json.loads(raw[20 : 20 + n]), raw[28 + n :]

    def read(i, parts):
        a = head["accessors"][i]
        v = head["bufferViews"][a["bufferView"]]
        t = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[a["componentType"]]
        at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        assert v.get("byteStride", parts * np.dtype(t).itemsize) == parts * np.dtype(t).itemsize
        return np.frombuffer(data, t, a["count"] * parts, at).reshape(-1, parts)

    for node in head["nodes"]:
        if "mesh" in node:
            p = head["meshes"][node["mesh"]]["primitives"][0]
            yield node["extras"]["kind"], read(p["attributes"]["POSITION"], 3)[:, [0, 2]][read(p["indices"], 1).reshape(-1, 3)].astype(float)


kinds, triangles, kerbs, trees = [], [], [], []
for t in manifest["tiles"]:
    if t["id"] not in tiles:
        continue
    for kind, tri in glb(world / "roads" / t["id"] / "roads.glb"):
        if not kind.endswith("_edge"):
            kinds += [kind] * len(tri)
            triangles.append(tri)
    edges = json.loads((world / "roads" / t["id"] / "edges.json").read_text())
    kerbs += [LineString(np.reshape(k["line"], (-1, 2))) for k in edges["kerbs"] if k["behind"] == "pavement" and len(k["line"]) > 3]
    raw = (world / "tiles" / t["id"] / "trees.bin").read_bytes()
    for i in range(struct.unpack_from("<I", raw)[0]):
        x, z, _, h, _, _, _, flags, _ = struct.unpack_from("<HHfHHBBBB", raw, 4 + 16 * i)
        if not flags & 2:
            trees.append((t["x0"] + x / 100, t["z0"] + z / 100, h / 100))
kinds = np.array(kinds)
ring = np.concatenate(triangles)
polygons = shapely.polygons(np.concatenate([ring, ring[:, :1]], axis=1))
ground, kerb_tree, tree_tree = STRtree(polygons), STRtree(kerbs), STRtree([Point(x, z) for x, z, _ in trees])


def under(points):
    """The kind of street at each point, '' beside all of them; a raised one before the road below it."""
    at, tri = ground.query(shapely.points(points), predicate="intersects")
    found = np.full(len(points), "", dtype=object)
    for i, k in zip(at, kinds[tri]):
        if not found[i] or found[i].startswith(("road_", "gutter_")):
            found[i] = k
    return found


def smooth(v, reach):
    n = len(v)
    middle = np.array([np.median(v[max(0, i - reach) : i + reach + 1]) for i in range(n)])
    w = np.exp(-0.5 * (np.arange(-reach, reach + 1) / (reach / 2)) ** 2)
    padded = np.pad(middle, reach, mode="edge")
    return np.convolve(padded, w / w.sum(), mode="valid")


def stations(line, side):
    """A point each metre with the direction away from the street. `side`: +1/-1 = to the right/left of the line, None = by the nearest kerb."""
    n = max(2, round(line.length) + 1)
    s = np.linspace(0, line.length, n)
    at = lambda v: shapely.get_coordinates(shapely.line_interpolate_point(line, np.clip(v, 0, line.length)))
    p, d = at(s), at(s + 2) - at(s - 2)
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-6)[:, None]
    right = np.stack([-d[:, 1], d[:, 0]], axis=1)
    if side is not None:
        return p, right * side
    vote = 0
    for q, r in zip(p, right):
        near = kerb_tree.query(Point(q), predicate="dwithin", distance=REACH)
        if len(near):
            foot = min((kerbs[i].interpolate(kerbs[i].project(Point(q))) for i in near), key=lambda f: f.distance(Point(q)))
            vote += np.sign(np.dot(q - [foot.x, foot.y], r))
    return p, right * (1 if vote >= 0 else -1)


def cross_section(line, side, want, tagged):
    """Per station: distance of the border to the walkers from the line, and the width there; nan = nothing fits."""
    p, o = stations(line, side)
    t = np.arange(-REACH, REACH + FINE / 2, FINE) if side is None else np.arange(0, 16, FINE)
    found = under((p[:, None] + o[:, None] * t[None, :, None]).reshape(-1, 2)).reshape(len(p), len(t))
    border, wide = np.full(len(p), np.nan), np.full(len(p), np.nan)
    alone = np.zeros(len(p), bool)
    for i, row in enumerate(found):
        paved = np.isin(row.astype(str), list(PAVED))
        own = np.isin(row.astype(str), list(PATHS))
        runs = []
        for mask, path in ((paved, False), (own, True)):
            edge = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(int), [0]])))
            runs += [(t[a], t[b - 1] + FINE, path) for a, b in edge.reshape(-1, 2) if (b - a) * FINE > 0.8]
        if not runs:
            continue
        # the paving under the line or next to it, a pavement before a path; for a street's own path the first one
        a, b, path = min(runs, key=lambda r: (max(r[0], -r[1], 0) + (0.7 if r[2] else 0)) if side is None else (r[2], r[0]))
        if side is None and max(a, -b, 0) > 3:
            continue
        if path:
            both = b - a
            if both > 3.4:  # a yard or a square: nothing says where the path lies on it
                continue
            alone[i] = tagged == "alone" or both < LEAST + 0.7
            border[i] = b if alone[i] else min(b - 0.8, a + want)
            wide[i] = min(want, border[i] - a)
            continue
        # from the paving back to the kerb: grass in between belongs to the pavement and may give way
        k = int(np.searchsorted(t, a - 1e-6)) - 1
        green = 0
        while k >= 0 and row[k] in GREEN:
            k -= 1
            green += 1
        front = t[k] + STRIP if k >= 0 and (row[k].startswith(("kerb", "gutter_", "road_"))) else a - green * FINE + 0.2
        mid = a + want if side is not None else 0.0
        limit = max(a, b - WALK)
        border[i] = min(max(mid, a, front + want), limit)
        wide[i] = min(want, border[i] - front)
    return p, o, border, wide, alone


def clear_of_trunks(p, o, edge, w):
    """The path goes round a tree: on its other side from the street where the slabs leave room, as a gentle bend."""
    push = np.zeros(len(p))
    for i in tree_tree.query(LineString(p), predicate="dwithin", distance=4.0):
        x, z, h = trees[i]
        n = int(np.argmin(np.hypot(p[:, 0] - x, p[:, 1] - z)))
        off = float(np.dot([x - p[n, 0], z - p[n, 1]], o[n]))
        room = 0.2 + min(0.35, h * 0.018)
        inner, outer = edge[n] - w, edge[n]
        if inner - room < off < outer + room:
            need = off + room - inner if off < (inner + outer) / 2 + 0.2 else off - room - outer
            if abs(need) < 1.0:
                push[n] = need if abs(need) > abs(push[n]) else push[n]
    if not push.any():
        return edge
    # the full way beside the trunk, back in line after five metres
    s = np.arange(len(p))
    bend = np.zeros(len(p))
    for n in np.flatnonzero(push):
        f = np.clip(1 - (np.abs(s - n) - 1) / 5, 0, 1)
        v = push[n] * f * f * (3 - 2 * f)
        bend = np.where(np.abs(v) > np.abs(bend), v, bend)
    return edge + bend


def pieces(name, tags, line, side, surface, want, tagged, age, covered, mapped=False):
    p, o, border, wide, alone = cross_section(line, side, want, tagged)
    ok = np.isfinite(border) & (np.nan_to_num(wide) > 1.0)
    if covered is not None:
        ok &= ~shapely.dwithin(covered, shapely.points(p + o * np.nan_to_num(border)[:, None]), 3)
    ok &= shapely.contains(area, shapely.points(p))
    bad = np.flatnonzero(~ok)
    # a hole of three metres, a post or a narrow spot, is bridged
    for i in bad:
        lo, hi = np.flatnonzero(ok[:i])[-1:], np.flatnonzero(ok[i:])[:1] + i
        if len(lo) and len(hi) and hi[0] - lo[0] <= 4 and not covered:
            border[i], wide[i], alone[i] = border[lo[0]], wide[lo[0]], alone[lo[0]]
    ok = np.isfinite(border) & (np.nan_to_num(wide) > 1.0) & shapely.contains(area, shapely.points(p))
    if covered is not None:
        ok &= ~shapely.dwithin(covered, shapely.points(p + o * np.nan_to_num(border)[:, None]), 3)
    # where the border jumps the street's cross-section changes: a new stretch begins
    split = np.flatnonzero(~ok | np.concatenate([[False], (np.abs(np.diff(np.nan_to_num(border))) > 2.2) | (alone[1:] != alone[:-1])]))
    for a, b in zip(np.concatenate([[-1], split]), np.concatenate([split, [len(p)]])):
        a = a if a >= 0 and ok[a] else a + 1
        if b - a < SHORT:
            continue
        w = want if mapped else round(float(np.percentile(wide[a:b], 15)), 2)
        edge = clear_of_trunks(p[a:b], o[a:b], smooth(border[a:b], 4), w)
        middle = p[a:b] + o[a:b] * (edge - w / 2)[:, None]
        path = LineString(middle).simplify(0.03)
        # what the strip would lie on
        on = under(shapely.get_coordinates(shapely.line_interpolate_point(path, np.arange(0.5, path.length, 1.0))))
        road = np.char.startswith(on.astype(str), "road_") | np.char.startswith(on.astype(str), "gutter")
        if road.mean() > 0.25:
            continue
        c = np.round(shapely.get_coordinates(path), 2)
        d = c[-1] - c[0]
        if np.dot([-d[1], d[0]], o[(a + b) // 2]) < 0:
            c = c[::-1]
        near = [trees[i] for i in tree_tree.query(path, predicate="dwithin", distance=5.0) if trees[i][2] > 6]
        yield {"way": name, "surface": surface, "width": w, "alone": bool(alone[a:b].mean() > 0.5), "age": round(age, 2),
               "line": c.ravel().tolist(), "trees": [[round(x, 1), round(z, 1), round(h)] for x, z, h in near]}


number = lambda v: float(m[1]) if v and (m := re.match(r"([\d.]+)", v)) else None
found = list(ways())
streets = [(tags, line) for _, tags, line in found if tags["highway"] in ("primary", "secondary", "tertiary", "residential", "unclassified")]


def age_of(tags, line):
    """From the mapped condition of the path itself and of the street it goes along: old streets have old paths."""
    middle = line.interpolate(0.5, normalized=True)
    street = min(streets, key=lambda s: s[1].distance(middle))[0]
    v = [CONDITION[t["smoothness"]] for t in (tags, street) if t.get("smoothness") in CONDITION]
    return sum(v) / len(v) if v else 0.5


made, taken = [], []
for name, tags, line in found:
    own = tags["highway"] == "cycleway"
    if not own and not (tags["highway"] == "path" and tags.get("bicycle") == "designated" and tags.get("segregated") == "yes"):
        continue
    part = tags.get("path") or tags.get("cycleway")
    if part in ("crossing", "traffic_island", "link") or not (tags.get("is_sidepath") == "yes" or part == "sidewalk" or kerb_tree.query(line.interpolate(0.5, normalized=True), predicate="dwithin", distance=REACH).size):
        continue
    taken.append(line)
    surface = tags.get("cycleway:surface") or tags.get("surface")
    known = number(tags.get("cycleway:width")) or (number(tags.get("width")) if own else None)
    want = min(MOST, max(LEAST, known or WIDTH))
    made += pieces(name, tags, line, None, "asphalt" if surface == "asphalt" else "paving", want, "alone" if own else "", age_of(tags, line), None, bool(known))
beside = shapely.union_all(taken)
for name, tags, line in found:
    for side in (-1, 1):
        if tags.get(f"cycleway:{'right' if side > 0 else 'left'}") == "track" or tags.get("cycleway:both") == "track":
            made += pieces(name, tags, line, side, "asphalt", WIDTH, "", age_of(tags, line), beside)


def joined(parts):
    """A path that one way describes is one band: pieces of it that end shortly before each other become one."""
    parts = list(parts)
    i = 0
    while i < len(parts):
        for k, s in enumerate(parts):
            a = parts[i]
            same = k != i and (s["way"], s["surface"], s["width"]) == (a["way"], a["surface"], a["width"])
            if same and math.dist(a["line"][-2:], s["line"][:2]) < GAP:
                a["line"] += s["line"]
                a["trees"] = [list(t) for t in dict.fromkeys(tuple(t) for t in a["trees"] + s["trees"])]
                del parts[k]
                i = -1
                break
        i += 1
    return parts


def lanes(name, tags, line, side):
    """A lane for bicycles on the carriageway: the line that parts it from the cars. Broad and unbroken, or broken where cars may cross it."""
    left = "right" if side > 0 else "left"
    get = lambda k: tags.get(f"cycleway:{left}{k}") or tags.get(f"cycleway:both{k}") or tags.get(f"cycleway{k}")
    if get("") != "lane" or re.search("lane|half|street_side", tags.get(f"parking:{left}") or tags.get("parking:both") or ""):
        return
    p, o = stations(line, side)
    t = np.arange(0, 16, FINE)
    found = under((p[:, None] + o[:, None] * t[None, :, None]).reshape(-1, 2)).reshape(len(p), len(t)).astype(str)
    edge = np.full(len(p), np.nan)
    for i, row in enumerate(found):
        road = np.char.startswith(row, "road_")
        if road[0]:
            edge[i] = t[int(np.argmin(road)) - 1] if not road.all() else np.nan
    wide = min(2.0, max(1.25, number(get(":width")) or 1.5))
    off = edge - wide
    ok = np.isfinite(off) & (np.nan_to_num(off) > 2.3) & shapely.contains(area, shapely.points(p))
    # none across the mouth of a street, where the edge jumps away
    calm = np.array([np.nanmedian(edge[max(0, i - 12) : i + 13]) if np.isfinite(edge[max(0, i - 12) : i + 13]).any() else np.nan for i in range(len(p))])
    ok &= np.abs(np.nan_to_num(edge) - np.nan_to_num(calm)) < 0.6
    split = np.flatnonzero(~ok)
    for a, b in zip(np.concatenate([[0], split + 1]), np.concatenate([split, [len(p)]])):
        if b - a < SHORT:
            continue
        c = np.round(shapely.get_coordinates(LineString(p[a:b] + o[a:b] * smooth(off[a:b], 4)[:, None]).simplify(0.03)), 2)
        yield {"way": name, "broken": get(":lane") == "advisory", "line": c.ravel().tolist()}


on_road = [s for name, tags, line in found if tags["highway"] in ("primary", "secondary", "tertiary", "residential", "unclassified") for side in (-1, 1) for s in lanes(name, tags, line, side)]
on_road = join_lanes(on_road)  # one line where two ways of a street meet
made = joined(made)
made.sort(key=lambda s: (s["way"], s["line"]))
length = lambda s: LineString(np.reshape(s["line"], (-1, 2))).length
Path(out).write_text('{\n "credit": "© OpenStreetMap contributors, ODbL 1.0",\n "stretches": [\n  ' + ",\n  ".join(json.dumps(s, separators=(",", ":")) for s in made) + "\n ],\n \"lanes\": [\n  " + ",\n  ".join(json.dumps(s, separators=(",", ":")) for s in on_road) + "\n ]\n}\n", encoding="utf-8")
for s in sorted(made, key=length, reverse=True):
    path = LineString(np.reshape(s["line"], (-1, 2)))
    trunks = [t for t in s["trees"] if path.distance(Point(t[0], t[1])) < s["width"] / 2 + 0.2]
    on = under(shapely.get_coordinates(shapely.line_interpolate_point(path, np.arange(0.5, path.length, 1.0))))
    v, c = np.unique(on.astype(str), return_counts=True)
    print(s["way"], round(path.length), s["surface"], s["width"], "alone" if s["alone"] else "", s["age"], "trunks in it:", len(trunks), dict(zip(v.tolist(), c.tolist())), s["line"][:2], s["line"][-2:])
print("lanes", round(sum(length(s) for s in on_road)), "m in", len(on_road))
for k in ("asphalt", "paving"):
    print(k, round(sum(length(s) for s in made if s["surface"] == k)), "m")
