# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "scipy", "pillow", "pyproj"]
# ///
"""Fences, walls, guard rails, railings, gates: `barriers/{tile}.json` of a baked world (docs/contracts/world.md).

Works on the baked world alone, so it runs at the end of bake.py and also on a world that is already there:

    uv run tools/bake/barriers.py --world <baked world> [--out <folder>] [--places regions/de-0211-duesseldorf/content/places] [--tiles 0_-1,1_-1]

Everything is tested against the ground as it is drawn (triangles of roads.glb and bridges.glb), not against
middle lines with a guessed width. `from` says for every piece whether the map shows it ("map") or a rule
put it there ("rule"); `why` names the rule. With --out the world itself is not touched. --dry writes nothing.
"""
import argparse
import hashlib
import json
import math
import struct
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
import shapely.ops
from PIL import Image
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon, box

sys.path.append(str(Path(__file__).resolve().parents[1]))
import own_folder

TILE, STEP, NS = 500, 2, 251
MARGIN = 40  # metres looked at beyond the border of a tile
CAR = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary",
       "tertiary_link", "unclassified", "residential", "living_street", "service"}
FAST = {"motorway", "motorway_link", "trunk", "trunk_link"}
HALF = {"tram": 1.45, "light_rail": 1.45, "rail": 1.9}  # half the room a vehicle needs, bends included
GROUNDS = (("lane", ("road_", "gutter_")), ("drive", ("drive_",)), ("pave", ("pave_",)), ("verge", ("verge_",)), ("path", ("path_",)))
CREDIT = "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW (dl-de/zero-2-0); pieces with from = rule are invented"
PLACES = Path(__file__).resolve().parents[2] / "regions/de-0211-duesseldorf/content/places"  # start places and finds stay free
OFF = 0.12  # metres between a piece and the edge of what must stay free
DOOR = 0.6  # half the width kept free from a door to the street
HOUSE = ("31001_1", "31001_2700")  # building functions that have a front garden; the rest are sheds, shops, schools
EMPTY = Polygon()
# what a place really has, looked up by hand from photos: sorts by map id, and which rules do not count on its grounds
KNOWN = json.loads((Path(__file__).resolve().parent / "palace_fences.json").read_text(encoding="utf-8"))


def h01(*key):
    """A fixed number 0..1 from any key: the same world after every bake."""
    return int.from_bytes(hashlib.blake2b(repr(key).encode(), digest_size=6).digest()) / 2**48


# ---------------------------------------------------------------- reading
def flat_triangles(path, frame):
    """{kind: triangles (n, 3, 2)} of a street or bridge model that do not stand upright, near `frame`."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, start = json.loads(b[20:20 + n]), 28 + n
    types = {5121: "<u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}

    def array(i, width):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        kind = np.dtype(types[a["componentType"]])
        at = start + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.ndarray((a["count"], width), kind, b, at, (v.get("byteStride") or kind.itemsize * width, kind.itemsize))
        return raw.astype(float) / np.iinfo(kind).max if a.get("normalized") else raw

    out = defaultdict(list)
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            pos = array(p["attributes"]["POSITION"], 3).astype(float) * node.get("scale", [1, 1, 1]) + node.get("translation", [0, 0, 0])
            idx = array(p["indices"], 1)[:, 0].astype(int) if "indices" in p else np.arange(len(pos))
            t = pos[idx].reshape(-1, 3, 3)[:, :, [0, 2]]
            u, v = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
            lo, hi = t.min(1), t.max(1)
            ok = (np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) > 2e-5) & (hi[:, 0] > frame[0]) & (lo[:, 0] < frame[2]) & (hi[:, 1] > frame[1]) & (lo[:, 1] < frame[3])
            if ok.any():
                out[node.get("extras", {}).get("kind", "")].append(t[ok])
    return {k: np.concatenate(v) for k, v in out.items()}


def line_of(r):
    return LineString(np.reshape(r["line"], (-1, 2)))


def area_of(rings):
    return Polygon(np.reshape(rings[0], (-1, 2)), [np.reshape(q, (-1, 2)) for q in rings[1:] if len(q) >= 6]).buffer(0)


def union(parts):
    return shapely.union_all(parts) if len(parts) else EMPTY


class World:
    """Reads a baked world piece by piece."""

    def __init__(self, folder, places=None):
        self.dir = Path(folder)
        self.manifest = json.loads((self.dir / "manifest.json").read_text())
        self.tiles = {t["id"]: t for t in self.manifest["tiles"]}
        self.cache = {}
        self.spots = np.array(self.places(places) if places else []).reshape(-1, 2)

    def places(self, folder):
        from pyproj import Transformer
        tr = Transformer.from_crs(4326, 25832, always_xy=True)
        ll = []
        for f in sorted(folder.glob("*.json")):
            ll.append(json.loads(f.read_text())["spawn"])
        for f in sorted((folder.parent / "pickups").glob("*.json")):
            ll += json.loads(f.read_text())["spots"]
        return [(e - self.manifest["origin"]["e"], self.manifest["origin"]["n"] - n) for e, n in (tr.transform(b, a) for a, b in ll)]

    def _get(self, key, make):
        if key not in self.cache:
            if len(self.cache) > 80:
                self.cache.pop(next(iter(self.cache)))
            self.cache[key] = make()
        return self.cache[key]

    def data(self, tid):
        return self._get(("data", tid), lambda: json.loads((self.dir / "tiles" / tid / "data.json").read_text())) if tid in self.tiles else None

    def heights(self, tid):
        f = self.dir / "tiles" / tid / "height.bin"
        return self._get(("h", tid), lambda: np.fromfile(f, "<f4").reshape(NS, NS)) if tid in self.tiles else None

    def surface(self, tid):
        f = self.dir / "tiles" / tid / "surface.png"
        return self._get(("s", tid), lambda: np.array(Image.open(f)) if f.exists() else None) if tid in self.tiles else None

    def _sample(self, p, one, empty):
        p = np.asarray(p, float).reshape(-1, 2)
        out = np.full(len(p), empty, float)
        t = np.floor(p / TILE).astype(int)
        for ix, iz in np.unique(t, axis=0):
            m = (t[:, 0] == ix) & (t[:, 1] == iz)
            v = one(f"{ix}_{iz}", p[m, 0] - ix * TILE, p[m, 1] - iz * TILE)
            if v is not None:
                out[m] = v
        return out

    def ground(self, p):
        """Height of the terrain, the same triangles as in the game; NaN outside the world."""
        def one(tid, x, z):
            h = self.heights(tid)
            if h is None:
                return None
            fx, fz = np.minimum(x / STEP, NS - 1.00001), np.minimum(z / STEP, NS - 1.00001)
            i, j = fx.astype(int), fz.astype(int)
            u, v = fx - i, fz - j
            a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))
        return self._sample(p, one, np.nan)

    def ground_class(self, p):
        def one(tid, x, z):
            s = self.surface(tid)
            return None if s is None else s[np.minimum((z * s.shape[0] / TILE).astype(int), s.shape[0] - 1), np.minimum((x * s.shape[1] / TILE).astype(int), s.shape[1] - 1)]
        return self._sample(p, one, 0)

    def doors(self, tid):
        """(x, z, outward x, outward z, width, is garage) of every door the houses are drawn with."""
        kit, f = self.dir / "houses/kit/kit.json", self.dir / "houses" / tid / "instances.bin"
        if not f.exists():
            return np.zeros((0, 6))
        name = {p["id"]: p["name"] for p in json.loads(kit.read_text())["parts"]}
        rec = np.dtype([("p", "<f4", 3), ("yaw", "<i2"), ("part", "u1"), ("seed", "u1"), ("size", "<u2", 3), ("q", "u1"), ("f", "u1"), ("c", "u1", 8)])
        a = np.fromfile(f, rec)
        door = np.isin(a["part"], [i for i, n in name.items() if n in ("door1", "door2", "door3", "door4", "door5", "shop")])
        garage = np.isin(a["part"], [i for i, n in name.items() if n.startswith("garage")])
        k = door | garage
        yaw = a["yaw"][k] / 1e4
        return np.column_stack([a["p"][k][:, 0], a["p"][k][:, 2], -np.sin(yaw), -np.cos(yaw), a["size"][k][:, 0] / 1000, garage[k]])


# ---------------------------------------------------------------- one tile and what lies around it
class Site:
    def __init__(self, world, tid):
        self.world, self.tid = world, tid
        ix, iz = map(int, tid.split("_"))
        self.x0, self.z0 = ix * TILE, iz * TILE
        self.box = box(self.x0, self.z0, self.x0 + TILE, self.z0 + TILE)
        frame = (self.x0 - MARGIN, self.z0 - MARGIN, self.x0 + TILE + MARGIN, self.z0 + TILE + MARGIN)
        self.window = w = box(*frame)
        near = [f"{ix + i}_{iz + j}" for j in (-1, 0, 1) for i in (-1, 0, 1) if f"{ix + i}_{iz + j}" in world.tiles]
        m = world.manifest
        tri = defaultdict(list)
        self.drops, doors, hedge_cells = [], [], []
        roads_dir = m.get("roads", {}).get("path", "roads")
        for n in near:
            f = world.dir / roads_dir / n / "roads.glb"
            if f.exists():
                for kind, t in flat_triangles(f, frame).items():
                    for name, starts in GROUNDS:
                        if kind.startswith(starts) and not kind.endswith("_edge"):
                            tri[name].append(t)
                for k in json.loads((f.parent / "edges.json").read_text())["kerbs"]:
                    line = line_of(k)
                    if line.intersects(w):
                        self.drops += [shapely.ops.substring(line, a, b).buffer(4, cap_style="flat") for a, b, why in k["drops"] if why in ("driveway", "garage", "crossing") and b > a]
            f = world.dir / "bridges" / n / "bridges.glb"
            if f.exists():
                tri["deck"] += list(flat_triangles(f, frame).values())
            doors.append(world.doors(n))
            f = world.dir / "tiles" / n / "shrubs.bin"
            if f.exists():
                a = np.frombuffer(f.read_bytes(), np.dtype("<u2,<u2,<u2,u1,u1"), offset=4)
                nx, nz = map(int, n.split("_"))
                a = a[(a["f3"] & 1) == 1]
                hedge_cells.append(np.column_stack([nx * TILE + a["f0"] / 100, nz * TILE + a["f1"] / 100]))

        def solid(t):
            g = shapely.polygons(np.concatenate(t))
            return shapely.make_valid(shapely.union_all(g).buffer(0.02, quad_segs=2).buffer(-0.02, quad_segs=2)).intersection(w)
        self.of = {name: solid(tri[name]) if tri[name] else EMPTY for name in ("lane", "drive", "pave", "verge", "path", "deck")}

        def every(key):
            seen = {}
            for n in near:
                for o in world.data(n).get(key) or []:
                    seen.setdefault((o.get("id"), n, len(seen)), o)
            return seen.values()
        self.roads = [(r, g) for r in every("roads") if (g := line_of(r)).intersects(w)]
        self.rails = [(r, g) for r in every("rails") if (g := line_of(r)).intersects(w)]
        self.water = union([area_of(q["rings"]) if q.get("rings") else line_of(q).buffer(q.get("width", 2) / 2) for q in every("water") if not q.get("tunnel")]).intersection(w)
        self.areas = [(a, g) for a in every("areas") if (g := area_of(a["rings"])).intersects(w)]
        self.grounds_known = union([g for a, g in self.areas if a["kind"] == KNOWN["grounds"]["kind"] and a.get("name") == KNOWN["grounds"]["name"]]).buffer(KNOWN["grounds"]["reach"])
        self.points = [p for p in every("points") if w.contains(Point(p["x"], p["z"])) and not p.get("underground")]
        self.lines = [(b, g) for b in every("barriers") if len(b["line"]) >= 4 and (g := line_of(b)).intersects(w)]
        self.houses = [(b, g) for b in every("buildings") if len(b["ring"]) >= 6 and (g := area_of([b["ring"]])).intersects(w)]
        self.house = union([g for b, g in self.houses if not b["fn"].startswith("51009_161")])
        self.house_tree = shapely.STRtree([g for _, g in self.houses])
        d = np.concatenate(doors) if doors else np.zeros((0, 6))
        self.doors = d[(d[:, 0] > frame[0]) & (d[:, 0] < frame[2]) & (d[:, 1] > frame[1]) & (d[:, 1] < frame[3])]
        c = np.concatenate(hedge_cells) if hedge_cells else np.zeros((0, 2))
        c = c[(c[:, 0] > frame[0]) & (c[:, 0] < frame[2]) & (c[:, 1] > frame[1]) & (c[:, 1] < frame[3])]
        self.hedge = union(list(shapely.buffer(shapely.points(c), 1.4)) + [g.buffer(1.4) for b, g in self.lines if b["kind"] == "hedge"] + [g.buffer(0.5) for a, g in self.areas if a["kind"] == "hedge_area"])

        ways = [(r, g) for r, g in self.roads if not r.get("tunnel") and not r.get("bridge")]
        self.ways = ways
        wide = lambda test, more=0.0: union([g.buffer(r["width"] / 2 + more, cap_style="flat") for r, g in ways if test(r)])
        self.of["way"] = wide(lambda r: r["class"] not in CAR and r["class"] != "steps").intersection(w)
        self.of["steps"] = wide(lambda r: r["class"] == "steps").intersection(w)
        self.of["yard"] = wide(lambda r: r["class"] == "service", 0.2).intersection(w)
        # streets without a drawn surface (left out by the street bake) are kept free by their map width
        self.of["car"] = wide(lambda r: r["class"] in CAR and r["class"] != "service").difference(self.of["lane"].buffer(0.5)).intersection(w) if not self.of["lane"].is_empty else wide(lambda r: r["class"] in CAR)
        self.of["track"] = union([g.buffer(HALF[r["class"]] + 0.3, cap_style="flat") for r, g in self.rails if r["class"] in HALF and not r.get("tunnel")]).intersection(w)
        self.street = union([self.of[k] for k in ("lane", "pave", "verge")]).buffer(0.05).buffer(-0.05)
        shapely.prepare(self.street)
        door = []
        for x, z, nx, nz, width, garage in self.doors:
            reach, half = 1.6, max(DOOR, width / 2)
            if garage:  # the drive runs out to the street, if that is what the garage looks at
                reach, half = 8.0, width / 2 + 0.3
                ahead = LineString([(x, z), (x + nx * 16, z + nz * 16)])
                if self.street.intersects(ahead):
                    reach = max(reach, Point(x, z).distance(ahead.intersection(self.street)) + 0.5)
            door.append(LineString([(x, z), (x + nx * reach, z + nz * reach)]).buffer(half, cap_style="flat"))
        self.door = union(door)
        self.spots = union(list(shapely.buffer(shapely.points(world.spots), 1.5))) if len(world.spots) else EMPTY
        # nothing solid ever stands here
        self.free = union([self.of[k] for k in ("lane", "drive", "pave", "path", "deck", "way", "steps", "yard", "car", "track")] + [self.door, self.spots])
        self.free_wide = self.free.buffer(OFF)
        shapely.prepare([self.free, self.free_wide, self.house, self.water])
        self.runs, self.pieces, self.hedges, self.notes = [], [], [], Counter()
        self.taken = [g for _, g in self.lines]

    # ------------------------------------------------------------ putting things down
    def add(self, kind, line, height, src, why, oid=None, colour=None, cut=None, least=0.8, **more):
        """Cuts a line free of everything that must stay open, and to the tile. Returns metres placed."""
        made = 0.0
        if src == "rule" and why in KNOWN["rules"] and line.intersects(self.grounds_known):
            real = KNOWN["rules"][why]
            if real:
                made += self.add(real["t"], line.intersection(self.grounds_known), real["h"], src, f"{why}, park", oid, real.get("c"), cut, least)
            line = line.difference(self.grounds_known)
        line = line.difference(self.free_wide if cut is None else cut)
        if src == "rule" and not why.startswith("closed"):  # also the solid blocks that stand for bridges in the state's building data; a closure must reach from wall to wall
            line = line.difference(self.house)
        for g in shapely.get_parts(line):
            if g.geom_type != "LineString" or g.length < least:
                continue
            for q in shapely.get_parts(g.intersection(self.box)):
                if q.geom_type != "LineString" or q.length < 0.3:
                    continue
                c = np.round(np.asarray(q.simplify(0.04).coords), 2)
                self.runs.append({"t": kind, "h": round(float(height), 2), "from": src, "why": why} | ({"id": oid} if oid else {}) | ({"c": colour} if colour else {}) | more | {"line": [float(v) for v in c.ravel()]})
                made += q.length
        return made

    def nudge(self, line):
        """A mapped line that runs along inside a path or street by a hand's breadth is set beside it, not cut away."""
        n = max(1, math.ceil(line.length / 0.5))
        s = np.linspace(0, line.length, n + 1)
        p = shapely.line_interpolate_point(line, s)
        inside = shapely.contains(self.free_wide, p)
        if not inside.any():
            return line
        c = shapely.get_coordinates(p)
        edge = self.free_wide.boundary
        for a, b in stretches(inside):
            q = shapely.get_coordinates(shapely.line_interpolate_point(edge, shapely.line_locate_point(edge, p[a:b])))
            d = np.hypot(*(q - c[a:b]).T)
            if (b - a) * line.length / n >= 4 and d.max() < 1.3:
                c[a:b] = q + (q - c[a:b]) / np.maximum(d, 1e-6)[:, None] * 0.03
                self.notes["mapped lines set beside a way"] += 1
        return LineString(c).simplify(0.05)

    def edges(self, ground, offset, step=0.5):
        """Walks along the outside of a surface: per ring (line, distances, points, outward normals), street on the right."""
        for poly in shapely.get_parts(ground.buffer(offset, quad_segs=4)):
            if poly.geom_type != "Polygon" or poly.area < 4:
                continue
            for ring in (poly.exterior, *poly.interiors):
                if ring.length < 4 or not ring.intersects(self.box):
                    continue
                line = LineString(ring.coords)
                s = np.arange(0, line.length, step)
                p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
                q = shapely.get_coordinates(shapely.line_interpolate_point(line, np.minimum(s + 0.1, line.length)))
                q0 = shapely.get_coordinates(shapely.line_interpolate_point(line, np.maximum(s - 0.1, 0)))
                u = q - q0
                u /= np.maximum(np.hypot(*u.T), 1e-9)[:, None]
                left = np.column_stack([u[:, 1], -u[:, 0]])
                probe = shapely.contains(poly, shapely.points(p + left * 0.05))
                if probe.mean() > 0.5:  # the surface lies on the left: walk the other way
                    line = LineString(np.asarray(line.coords)[::-1])
                    p, left = p[::-1], -left[::-1]
                    s = line.length - s[::-1]
                yield line, s, p, left

    def drop(self, p, n, reach):
        """How far the ground falls below the point within `reach` metres outwards."""
        at = self.world.ground(p)
        low = np.min([self.world.ground(p + n * d) for d in np.arange(0.5, reach + 0.01, 0.5)], axis=0)
        return np.nan_to_num(at - low, nan=0.0)

    def beside_taken(self, p, reach):
        t = shapely.STRtree(self.taken)
        out = np.zeros(len(p), bool)
        if len(self.taken):
            out[np.unique(t.query(shapely.points(p), "dwithin", reach)[0])] = True
        return out

    # ------------------------------------------------------------ 1. what the map knows
    def mapped(self):
        gates = [p for p in self.points if p["kind"] in ("gate", "lift_gate", "cycle_barrier")]
        openings = []
        for p in gates:
            openings.append(self.gate(p))
        openings = union([o for o in openings if o is not None])
        for b, g in self.lines:
            kind = b["kind"]
            if kind not in ("fence", "wall", "retaining_wall", "guard_rail", "handrail") or not g.intersects(self.box):
                continue
            if b.get("type") == "temporary":  # a building site of today, not of 2005
                self.notes["temporary site fences of today left out"] += 1
                continue
            real = KNOWN["ways"].get(b["id"])
            if real and "skip" in real:
                self.notes["mapped lines left out: " + real["skip"]] += 1
                continue
            t, h, more = (real["t"], real["h"], {k: real[k] for k in ("c", "retain") if k in real}) if real else self.look(b)
            before = g.intersection(self.box).length
            line = self.nudge(g).difference(openings) if not openings.is_empty else self.nudge(g)
            if t == "guard":
                line = self.face_traffic(line)
            made = self.add(t, line, h, "map", "map", b["id"], **more)
            self.notes["mapped metres"] += round(before)
            self.notes["mapped metres cut for ways, doors and gates"] += max(0, round(before - made))
        o = self.world.manifest["origin"]
        for q in KNOWN["unmapped"]:
            self.add(q["t"], LineString([(e - o["e"], o["n"] - n) for e, n in q["en"]]).difference(openings), q["h"], "rule", q["why"], least=0.3)

        self.hang_gates()

    def hang_gates(self):
        """A gate of the palace hangs between the two ends its fence was cut to, wherever the path runs."""
        ends = [np.array(e) for r in self.runs if r["t"] == "palace" for e in (r["line"][:2], r["line"][-2:])]
        for p in self.pieces:
            if p["t"] != "gate_palace":
                continue
            c, u = np.array([p["x"], p["z"]]), np.array(p["u"])
            side = [min((e for e in ends if s * ((e - c) @ u) > 0.3 and np.hypot(*(e - c)) < 3.2), key=lambda e: np.hypot(*(e - c)), default=None) for s in (-1, 1)]
            if any(e is None for e in side):
                self.notes["palace gates without a fence on both sides"] += 1
                continue
            a, b = side
            w = float(np.hypot(*(b - a)))
            p |= {"x": round(float(a[0] + b[0]) / 2, 2), "z": round(float(a[1] + b[1]) / 2, 2), "u": [round(float(v), 4) for v in (b - a) / w], "w": round(w, 2)}

    def look(self, b):
        t, m, h, tagged = b.get("type") or "", b.get("material") or "", b.get("height", 1.4), b.get("heightFrom") == "tag"
        r = h01(b["id"])
        if h > 6:
            h, tagged = 1.4, False
        if b["kind"] == "guard_rail":
            return ("concrete", 0.85, {}) if m == "concrete" else ("guard", 0.75, {})
        if b["kind"] == "handrail":
            return "tube", 0.95, {}
        if b["kind"] == "retaining_wall":
            return ("stone" if "stone" in (t, m) else "concrete"), (h if tagged else 0.0), {"retain": 1}
        if b["kind"] == "wall":
            if t == "noise_barrier":
                return "noise", (h if tagged else 3.0), {}
            if t == "brick" or m == "brick":
                return "brick", h, {}
            if "stone" in t or "stone" in m:
                return "stone", h, {}
            return ("render" if r < 0.5 else "brick" if r < 0.8 else "concrete"), h, {}
        if m == "wood" or t in ("wood", "paling", "split_rail", "picket"):
            return ("picket" if r < 0.6 else "jaeger"), min(h, 1.2) if not tagged else h, {"c": "wood"}
        if t in ("chain_link", "wire", "barbed_wire", "chain"):
            return "chain", h, {"c": "green" if r < 0.6 else "zinc"}
        if t in ("railing", "bars") or h <= 1.05:
            return "rail", h, {"c": "dark" if r < 0.6 else "green"}
        if t == "metal" or m == "metal":
            return "weld", h, {"c": "green" if r < 0.7 else "zinc"}
        return ("chain", h, {"c": "green"}) if r < 0.6 else ("weld", h, {"c": "green"})

    def face_traffic(self, line):
        """Guard rails carry their band on the side of the traffic: street on the right of the line."""
        if self.of["lane"].is_empty:
            return line
        out = []
        for g in shapely.get_parts(line):
            m = g.interpolate(0.5, normalized=True)
            a, b = g.interpolate(max(0, g.length / 2 - 0.3)), g.interpolate(min(g.length, g.length / 2 + 0.3))
            q = shapely.shortest_line(m, self.of["lane"]).coords[-1]
            right = -(b.y - a.y) * (q[0] - m.x) + (b.x - a.x) * (q[1] - m.y)
            out.append(g if right >= 0 else LineString(np.asarray(g.coords)[::-1]))
        return shapely.multilinestrings(out) if out else line

    def gate(self, p):
        """Gate, lift gate or cycle barrier at a mapped point -> the opening it needs in a fence."""
        at = Point(p["x"], p["z"])
        near = min(((g.distance(at), i) for i, (_, g) in enumerate(self.ways)), default=None)
        way = self.ways[near[1]] if near and near[0] < 1.5 else None
        fence = min(((g.distance(at), g) for b, g in self.lines if b["kind"] != "bollard_row"), key=lambda q: q[0], default=None)
        if way:
            r, g = way
            s = g.project(at)
            a, b = g.interpolate(max(0, s - 0.5)), g.interpolate(min(g.length, s + 0.5))
            q, w = g.interpolate(s), r["width"]
            along = np.array([b.x - a.x, b.y - a.y])
            x, z = q.x, q.y
        elif fence and fence[0] < 1.0 and p["kind"] == "gate":
            g = fence[1]
            s = g.project(at)
            a, b = g.interpolate(max(0, s - 0.5)), g.interpolate(min(g.length, s + 0.5))
            q, w = g.interpolate(s), 1.0
            along = np.array([b.y - a.y, -(b.x - a.x)])
            x, z = q.x, q.y
        else:
            return None
        if not np.hypot(*along) > 1e-6:
            return None
        along = along / np.hypot(*along)
        across = np.array([-along[1], along[0]])
        real = KNOWN["gates"].get(p["id"], {})
        opening = Point(x, z).buffer(w / 2 + 0.25)
        if "skip" in real:
            return opening
        if not self.box.contains(Point(x, z)):
            return opening
        put = lambda t, c, w, d: self.pieces.append({"t": t, "from": "map", "why": "map", "id": p["id"], "x": round(float(c[0]), 2), "z": round(float(c[1]), 2), "u": [round(float(v), 4) for v in d], "w": round(float(w), 2)})
        c = np.array([x, z])
        feet = [Point(c + across * s * (w / 2 + 0.2)) for s in (1, -1)]
        lane = self.of["lane"]
        if p["kind"] == "cycle_barrier":
            if lane.distance(Point(x, z)) < 1.0:
                self.notes["mapped gates and barriers left out: in a carriageway"] += 1
                return None
            hoop = min(1.1, max(0.5, w - 1.0))
            for s in (1, -1):
                put("hoop", c + along * 0.8 * s + across * s * (w / 2 - hoop / 2), hoop, across)
        elif any(lane.contains(f) or self.of["track"].contains(f) for f in feet):
            self.notes["mapped gates and barriers left out: in a carriageway"] += 1
            return None
        elif p["id"] in OPEN_GATES:
            return opening
        elif p["kind"] == "lift_gate":
            put("lift", c + across * (w / 2 + 0.35), max(2.5, w), -across)
        else:
            put(real.get("t") or ("gate" if w < 1.8 else "gate_wide"), c, w + 0.3, across)
            if "h" in real:
                self.pieces[-1]["h"] = real["h"]
        return opening

    # ------------------------------------------------------------ 2. guard rails and railings by rule
    def guard_rails(self):
        lane = self.of["lane"]
        if lane.is_empty or not self.ways:
            return
        cars = [(r, g) for r, g in self.roads if r["class"] in CAR and not r.get("tunnel")]
        if not cars:
            return
        tree = shapely.STRtree([g for _, g in cars])
        near_deck = self.of["deck"].buffer(1.2)
        noise = union([g for b, g in self.lines if b.get("type") == "noise_barrier"])
        self.central_reserve()
        fast_lane = union([g.buffer(r["width"] / 2 + 1) for r, g in cars if r["class"] in FAST])
        for line, s, p, n in self.edges(lane, 0.6, 1.0):
            pts = shapely.points(p)
            road = tree.nearest(pts)
            fast = np.array([cars[i][0]["class"] in FAST for i in road])
            way = np.array([cars[i][0]["class"] in ("motorway", "trunk") for i in road])
            across = shapely.intersects(lane.intersection(fast_lane), shapely.linestrings(np.stack([p + n * 0.6, p + n * 7], 1)))  # the other carriageway
            fall = self.drop(p, n, 4.5)
            link = np.array([cars[i][0]["class"] in ("motorway_link", "trunk_link") for i in road])
            shield = shapely.intersects(noise, shapely.linestrings(np.stack([p, p + n * 10], 1))) if not noise.is_empty else np.zeros(len(p), bool)
            want = (way & across) | (fast & (fall > 0.9)) | (fall > 1.6) | (link & (outer_bend(n) > 1 / 130)) | (way & shield)
            want &= ~shapely.contains(self.free_wide, pts) & ~shapely.intersects(near_deck, pts) & ~self.beside_taken(p, 1.5)
            for g in self.pick(line, s, want, least=12, close=8):
                self.taken.append(g)
                self.add("guard", g, 0.75, "rule", "embankment, ramp or noise barrier", least=6)

    def central_reserve(self):
        """Half way between the two carriageways of a motorway or trunk road. The street bake often draws both as one
        surface, so this one rail is placed by the middle lines and the widths of the map."""
        main = [(r, g) for r, g in self.ways if r["class"] in ("motorway", "trunk") and r.get("oneway")]
        if len(main) < 2:
            return
        tree = shapely.STRtree([g for _, g in main])
        keep = union([self.of[k] for k in ("path", "way", "steps", "yard", "track", "drive")] + [self.of["deck"].buffer(1.2), self.house.buffer(0.3), self.spots]
                     + [g.buffer(r["width"] / 2 + (0 if r["class"] in FAST else 4)) for r, g in self.ways if r["class"] in CAR and r["class"] not in ("motorway", "trunk")])

        def way_at(r, g, d):
            a, b = g.interpolate(max(0, d - 1)), g.interpolate(min(g.length, d + 1))
            u = np.array([b.x - a.x, b.y - a.y]) * (-1 if r.get("onewayReversed") else 1)
            return u / max(np.hypot(*u), 1e-9)
        for i, (r, g) in enumerate(main):
            chain = []
            for d in [*np.arange(0, g.length, 4), g.length, None]:
                spot = None
                if d is not None:
                    at, u = g.interpolate(d), way_at(r, g, d)
                    for j in sorted(tree.query(at, "dwithin", 24), key=lambda j: main[j][1].distance(at)):
                        q, h = main[j]
                        e = h.project(at)
                        o = h.interpolate(e)
                        gap = at.distance(o) - (r["width"] + q["width"]) / 2
                        if j != i and u @ way_at(q, h, e) < -0.9 and gap > 0.8 and 0 < e < h.length:
                            spot = ((at.x + o.x) / 2, (at.y + o.y) / 2) if (u[0], u[1]) > (0, 0) else None  # once per pair
                            break
                if spot:
                    chain.append(spot)
                    continue
                if len(chain) > 2:
                    line = LineString(chain).simplify(0.1)
                    self.taken.append(line)
                    self.add("guard2", line, 0.75, "rule", "central reserve", cut=keep, least=6)
                chain = []

    def railings(self):
        """Along a drop or water next to a path or pavement, and at steps."""
        walk = union([self.of["path"], self.of["pave"]])
        near_deck = self.of["deck"].buffer(1.5)
        if not walk.is_empty:
            for line, s, p, n in self.edges(walk, 0.25):
                pts = shapely.points(p)
                fall = self.drop(p, n, 2.5)
                wet = shapely.dwithin(self.water, pts, 1.3) if not self.water.is_empty else np.zeros(len(p), bool)
                want = (fall > 1.1) | (wet & (fall > 0.45))
                want &= ~shapely.contains(self.free_wide, pts) & ~shapely.intersects(near_deck, pts) & ~self.beside_taken(p, 1.5) & ~shapely.contains(self.water, pts)
                want &= ~shapely.dwithin(self.house, pts, 0.6)
                for g in self.pick(line, s, want, least=4, close=2):
                    self.taken.append(g)
                    self.add("tube", g, 1.0, "rule", "drop or water beside a path", least=2)
        for r, g in self.ways:
            if r["class"] != "steps" or g.length < 1.2 or not g.intersects(self.box) or near_deck.intersects(g) or r.get("layer", 0) < 0:
                continue
            for side in (1, -1):
                q = g.parallel_offset(r["width"] / 2 + 0.15, "left" if side > 0 else "right")
                if q.is_empty or q.geom_type != "LineString" or self.house.distance(q) < 0.4 or self.beside_taken(shapely.get_coordinates(q), 0.6).any():
                    continue
                self.taken.append(q)
                self.add("tube", q, 0.95, "rule", "steps", r["id"], cut=self.steps_free())

    def steps_free(self):
        if not hasattr(self, "_steps"):  # steps are drawn as a path: only their own surface may touch the rail
            self._steps = union([self.of[k] for k in ("lane", "pave", "drive", "yard", "car", "track", "deck", "steps")] + [self.door, self.spots, self.of["way"].difference(self.of["steps"].buffer(0.4))]).buffer(0.05)
        return self._steps

    def pick(self, line, s, want, least, close):
        """The wanted stretches of a line walked in steps `s`: small gaps closed, short ones left out."""
        want = want.copy()
        step = s[1] - s[0] if len(s) > 1 else 1
        for a, b in stretches(~want):
            if 0 < a and b < len(want) and (b - a) * step <= close:
                want[a:b] = True
        for a, b in stretches(want):
            if (b - a) * step >= least:
                g = shapely.ops.substring(line, s[a], s[b - 1]).simplify(0.06)
                if g.geom_type == "LineString" and g.length > 0.5:
                    yield g

    # ------------------------------------------------------------ 3. front gardens
    def gardens(self):
        if self.street.is_empty or not self.houses:
            return
        homes = [i for i, (b, _) in enumerate(self.houses) if b["fn"].startswith(HOUSE) and b.get("source") != "landmark"]
        shape = [g for _, g in self.houses]
        yards = union([g for a, g in self.areas if a["kind"] in ("parking", "road_area", "square", "platform", "school_ground", "pitch", "playground", "park", "nature_reserve", "forest")] + self.drops)
        cars = [(r, g) for r, g in self.ways if r["class"] in CAR and r["class"] != "service"]
        if not cars:
            return
        names = shapely.STRtree([g for _, g in cars])
        corners = self.corners(cars)
        at_door = self.doors[self.doors[:, 5] == 0]
        for line, s, p, n in self.edges(self.street, 0.3):
            pts = shapely.points(p)
            rays = shapely.linestrings(np.stack([p, p + n * 14], 1))
            i, j = self.house_tree.query(rays, "intersects")
            front, home = np.full(len(p), np.inf), np.full(len(p), -1)
            if len(i):
                d = shapely.distance(pts[i], shapely.intersection(rays[i], np.array(shape, object)[j]))
                for a, b, dist in zip(i, j, d):
                    if dist < front[a]:
                        front[a], home[a] = dist, b
            soft = ~np.isin(self.world.ground_class(p + n * 0.8), (1, 8, 10))  # asphalt, water, ballast; "paved" is also what shade looks like
            want = np.isin(home, homes) & (front >= 1.9) & soft
            want &= ~shapely.contains(self.free_wide, pts) & ~shapely.intersects(yards, pts) & ~shapely.intersects(self.hedge, pts) & ~self.beside_taken(p, 1.6)
            home = np.where(want, home, -1)
            for a, b in runs_of(home):
                k = home[a]
                if k < 0 or (s[b - 1] - s[a]) < 2.4:
                    continue
                self.plot(line, s, a, b, self.houses[k][0], shape[k], cars[names.nearest(pts[(a + b) // 2])][0], at_door, corners, n)

    def corners(self, cars):
        """Eight metres round every junction of two or more streets: nothing one cannot look over."""
        ends = Counter()
        for r, g in cars:
            c = [tuple(np.round(q, 1)) for q in g.coords]
            for k, q in enumerate(c):
                ends[q] += 1 if k in (0, len(c) - 1) else 2
        return union([Point(q).buffer(11) for q, k in ends.items() if k >= 3])

    def plot(self, line, s, a, b, house, shape, road, doors, corners, n):
        g = shapely.ops.substring(line, s[a], s[b - 1])
        # to the ridge: town houses of two or three storeys with a steep roof reach 16 m; flats are higher or much longer
        flats = house["h"] > 16.5 or (house["h"] > 9 and shape.area > 330)
        town = house["h"] > 11.5 and not flats
        street = road.get("name") or road["id"]
        # a street has its own three or four sorts, and neighbours often match: three houses in a row share a throw
        m = shape.centroid
        group = (street, round(m.x / 18), round(m.y / 18))
        sorts = [("hedge", 0.30), ("brick", 0.12), ("render", 0.10), ("jaeger", 0.13), ("picket", 0.11), ("rail", 0.10), ("weld", 0.07), ("chain", 0.07)]
        weight = [w * (0.35 + 1.9 * h01(street, t)) for t, w in sorts]
        if town:  # narrow front gardens: low walls, kerb stones, hedges
            sorts = [("hedge", 0.28), ("brick", 0.22), ("render", 0.2), ("kerb", 0.14), ("rail", 0.1), ("low_rail", 0.06)]
            weight = [w * (0.6 + 0.8 * h01(street, t)) for t, w in sorts]
        if flats:  # blocks of flats: lawn, now and then a low hedge or rail
            sorts, weight = [("hedge", 1), ("low_rail", 1)], [0.6, 0.4]
        r = h01("open", group if h01(house["id"], "own") < 0.7 else house["id"])
        if r < (0.55 if flats else 0.16):
            self.notes["front gardens left open"] += 1
            return
        pick = h01("sort", group if h01(house["id"], "own") < 0.65 else house["id"]) * sum(weight)
        kind = next(t for (t, _), c in zip(sorts, np.cumsum(weight)) if pick <= c + 1e-9)
        size = h01("size", group)
        h = {"hedge": 1.0 + 0.6 * size, "brick": 0.5 + 0.35 * size, "render": 0.5 + 0.4 * size, "jaeger": 0.8 + 0.2 * size, "picket": 0.85 + 0.25 * size,
             "rail": 0.8 + 0.25 * size, "weld": 1.0 + 0.2 * size, "chain": 1.0 + 0.2 * size, "low_rail": 0.45, "kerb": 0.2}[kind]
        colour = {"jaeger": "wood" if size < 0.7 else "brown", "picket": ("white", "brown", "wood")[int(size * 3)], "rail": ("dark", "white", "green")[int(size * 3)],
                  "weld": "green", "chain": "green" if size < 0.7 else "zinc", "render": ("white", "sand", "grey")[int(size * 3)], "low_rail": "zinc"}.get(kind)
        # the way to every door of this house stays open; without a known door one gap in the middle part
        cuts, gates = [], []
        own = [d for d in doors if shape.distance(Point(d[0], d[1])) < 0.4 and g.distance(Point(d[0], d[1])) < 16]
        mid = len(n[a:b]) // 2
        out = n[a + mid]
        for d in own:
            if -(d[2] * out[0] + d[3] * out[1]) < 0.3:  # looks to another side
                continue
            q = g.interpolate(g.project(Point(d[0], d[1])))
            cuts.append(LineString([(d[0], d[1]), q]).buffer(DOOR))
            gates.append(q)
        if not gates:
            q = g.interpolate(g.length * (0.35 + 0.3 * h01(house["id"], "gate")))
            cuts.append(q.buffer(DOOR))
            gates.append(q)
        cut = union([self.free_wide, *cuts] + ([corners] if h > 0.95 else []))
        why = "front garden"
        self.taken.append(g)
        if kind == "hedge":
            g = g.parallel_offset(0.35, "right")  # shapely counts y upwards, z runs down: its right is the garden
            for q in shapely.get_parts(g.difference(union([cut.buffer(0.35), self.house.buffer(0.3)]))):
                for q in shapely.get_parts(q.intersection(self.box)):
                    if q.geom_type == "LineString" and q.length >= 0.8:
                        self.hedges.append({"h": round(h, 2), "from": "rule", "why": why, "line": [round(float(v), 2) for v in np.ravel(q.simplify(0.06).coords)]})
        else:
            if not self.add("concrete" if kind == "kerb" else kind, g, h, "rule", why, house["id"], colour, cut=cut, least=0.7):
                return
        if kind in ("low_rail", "kerb") or h01(house["id"], "leaf") > 0.75:
            return
        for q in gates:
            if self.box.contains(q) and not self.free_wide.contains(q):
                i = int(np.argmin(np.hypot(*(shapely.get_coordinates(q)[0] - shapely.get_coordinates(shapely.line_interpolate_point(line, s[a:b]))).T)))
                u = (-n[a + i][1], n[a + i][0])  # along the fence, street on the right
                self.pieces.append({"t": "gate", "from": "rule", "why": why, "x": round(q.x, 2), "z": round(q.y, 2), "u": [round(float(v), 4) for v in u], "w": 2 * DOOR, "h": round(max(0.8, min(h, 1.1)), 2), "c": colour if kind in ("jaeger", "picket", "rail", "weld", "chain") else "dark"})

    # ------------------------------------------------------------ 4. railway, grounds
    def railway(self):
        tracks = [g.buffer(5.5, cap_style="flat") for r, g in self.rails if r["class"] == "rail" and not any(r.get(k) for k in ("tunnel", "embedded"))]
        if not tracks:
            return
        land = union(tracks).buffer(2).buffer(-2)
        bridges = union([g.buffer(9) for r, g in self.rails if r.get("bridge")] + [self.of["deck"].buffer(3)] + [g.buffer(6) for a, g in self.areas if a["kind"] == "platform"])
        public = union([self.of[k] for k in ("lane", "pave", "path", "way", "yard")])
        for line, s, p, n in self.edges(land, 0.0, 1.0):
            pts = shapely.points(p)
            want = shapely.dwithin(public, pts, 25) if not public.is_empty else np.zeros(len(p), bool)
            want &= ~shapely.contains(self.free_wide, pts) & ~shapely.intersects(bridges, pts) & ~shapely.dwithin(self.house, pts, 0.8) & ~self.beside_taken(p, 7)
            for g in self.pick(line, s, want, least=10, close=0):
                self.taken.append(g)
                # nobody is shut in between two fences: every 60 m the wire has been cut, as it always had been
                holes = union([g.interpolate(d).buffer(0.7) for d in np.arange(30, g.length, 60)])
                self.add("chain", g.difference(holes), 1.5, "rule", "railway", colour="zinc", least=2)

    def grounds(self):
        """Sports grounds, schools, playgrounds, allotments and cemeteries have a border; the map often leaves it out."""
        looks = {"playground": ("weld", 1.0, "green"), "allotments": ("chain", 1.2, "green"), "sports_ground": ("chain", 1.8, "green"), "school_ground": ("weld", 1.3, "green"), "cemetery": ("render", 1.6, "sand")}
        done = []
        for a, g in sorted(self.areas, key=lambda q: -q[1].area):
            if a["kind"] not in looks or g.area < 150:
                continue
            kind, h, colour = looks[a["kind"]]
            for poly in shapely.get_parts(g.buffer(-0.3)):
                if poly.geom_type != "Polygon" or not poly.intersects(self.box):
                    continue
                line = LineString(poly.exterior.coords)
                s = np.arange(0, line.length, 0.5)
                p = shapely.get_coordinates(shapely.line_interpolate_point(line, s))
                # the border as it is, not the cut of the area at the edge of a tile
                rim = np.min([np.abs((p[:, i] + TILE / 2) % TILE - TILE / 2) for i in (0, 1)], axis=0) < 0.6
                want = ~shapely.contains(self.free_wide, shapely.points(p)) & ~rim & ~shapely.dwithin(self.house, shapely.points(p), 0.5) & ~self.beside_taken(p, 3.5)
                want &= ~shapely.intersects(self.water.buffer(0.5), shapely.points(p)) & ~shapely.intersects(self.hedge, shapely.points(p))
                for q in self.pick(line, s, want, least=3, close=0):
                    done.append(q)
                    self.add(kind, q, h, "rule", a["kind"], a["id"], colour, least=1.5)
        self.taken += done

    # ------------------------------------------------------------ nobody is shut in
    def open_pockets(self):
        """Ground that only these pieces cut off from every way gets an opening of 1.4 m (or loses the rule's piece)."""
        cell = 0.4
        n = round((TILE + 2 * 10) / cell)
        ox, oz = self.x0 - 10, self.z0 - 10
        xs, zs = ox + (np.arange(n) + 0.5) * cell, oz + (np.arange(n) + 0.5) * cell
        gx, gz = np.meshgrid(xs, zs)

        def raster(geom):
            if geom.is_empty:
                return np.zeros((n, n), bool)
            shapely.prepare(geom)
            return shapely.contains_xy(geom, gx, gz)
        still = raster(self.house) | raster(self.water)
        ways = raster(union([self.of[k] for k in ("lane", "pave", "path", "way", "drive", "yard")]))
        for turn in range(4):
            lines = [LineString(np.reshape(r["line"], (-1, 2))) for r in self.runs + self.hedges]
            if not lines:
                return
            fat = union([g.buffer(0.35) for g in lines])
            wall = raster(fat)
            before, _ = ndimage.label(~still)
            after, count = ndimage.label(~still & ~wall)
            open_before = np.unique(before[ways & ~still])
            open_after = np.unique(np.concatenate([after[ways & ~still & ~wall], after[0], after[-1], after[:, 0], after[:, -1]]))
            size = np.bincount(after.ravel(), minlength=count + 1)
            shut = [k for k in range(1, count + 1) if size[k] * cell * cell > 6 and k not in set(open_after)]
            found = 0
            slices = ndimage.find_objects(after)
            tree = shapely.STRtree(lines)
            out = np.isin(after, open_after) & (after > 0)
            for k in shut:
                a, b = slices[k - 1]
                grow = (slice(max(0, a.start - 5), a.stop + 5), slice(max(0, b.start - 5), b.stop + 5))
                me = after[grow] == k
                if not np.isin(before[grow][me][0], open_before):
                    continue  # a courtyard: shut without us
                reach = ndimage.binary_dilation(me, iterations=4) & ndimage.binary_dilation(out[grow], iterations=4)
                if not reach.any():
                    continue
                j, i = np.argwhere(reach)[len(np.argwhere(reach)) // 2]
                at = Point(xs[grow[1].start + i], zs[grow[0].start + j])
                near = tree.query(at, "dwithin", 2.0)
                if not len(near):
                    continue
                hole = at.buffer(1.2)
                for q in sorted(near, reverse=True):
                    src = self.runs if q < len(self.runs) else self.hedges
                    src[q if q < len(self.runs) else q - len(self.runs)]["cut"] = hole
                found += 1
            if not found:
                break
            self.notes["openings made in enclosed ground"] += found
            for name in ("runs", "hedges"):
                fresh = []
                for r in getattr(self, name):
                    hole = r.pop("cut", None)
                    if hole is None:
                        fresh.append(r)
                        continue
                    for g in shapely.get_parts(LineString(np.reshape(r["line"], (-1, 2))).difference(hole)):
                        if g.length >= 0.4:
                            fresh.append(r | {"line": [round(float(v), 2) for v in np.ravel(g.coords)]})
                setattr(self, name, fresh)


def outer_bend(n, reach=10):
    """Curvature (1 / metres) along points a metre apart with outward normals n; positive on the outer side of a bend."""
    a, b = np.roll(n, reach, axis=0), np.roll(n, -reach, axis=0)
    return np.arctan2(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0], (a * b).sum(1)) / (2 * reach)


def stretches(mask):
    """[from, to) of every run of True."""
    e = np.flatnonzero(np.diff(np.concatenate([[0], mask.astype(int), [0]])))
    return list(zip(e[::2], e[1::2]))


def runs_of(v):
    """[from, to) of every run of equal values."""
    e = np.concatenate([[0], np.flatnonzero(np.diff(v)) + 1, [len(v)]])
    return list(zip(e[:-1], e[1:]))


CLOSED = Path(__file__).parent / "full_area/closed.json"  # streets that cannot be driven yet
OPEN_GATES = {o["id"] for o in json.loads(CLOSED.read_text())["open"]}  # mapped gates a car may pass: their opening stays, no bar is built


def make_tile(world, tid):
    s = Site(world, tid)
    for step in (s.mapped, s.guard_rails, s.railings, s.railway, s.grounds, s.gardens, s.open_pockets):
        step()
    for q in json.loads(CLOSED.read_text())["lines"]:
        s.add("concrete", LineString(np.reshape(q["line"], (-1, 2))), 1.1, "rule", q["why"], cut=Polygon())
    return s


def bake(folder, out=None, places=None, tiles=None, dry=False, log=print, manifest=True):
    """Writes barriers/{tile}.json for all tiles of a baked world and names them in the manifest."""
    world = World(folder, places or PLACES)
    out = Path(out) if out else world.dir
    have, table = [], Counter()
    for tid in world.tiles if tiles is None else tiles:
        if tid not in world.tiles or "barriers" not in world.data(tid):
            continue
        s = make_tile(world, tid)
        doc = {"version": 1, "credit": CREDIT, "runs": s.runs, "pieces": s.pieces, "hedges": s.hedges}
        count = Counter()
        for r in s.runs + [q | {"t": "hedge"} for q in s.hedges]:
            count[r["from"], r["t"], r["why"]] += LineString(np.reshape(r["line"], (-1, 2))).length
        for q in s.pieces:
            count[q["from"], q["t"] + " (pieces)", q["why"]] += 1
        table.update(count)
        log(f"  {tid}: {len(s.runs)} runs, {len(s.hedges)} hedges, {len(s.pieces)} single pieces; " + "; ".join(f"{k}: {v}" for k, v in s.notes.items()))
        for k, v in sorted(count.items()):
            log(f"      {k[0]:4} {k[1]:20} {k[2]:32} {v:7.0f}")
        if not dry:
            (out / "barriers").mkdir(parents=True, exist_ok=True)
            (out / "barriers" / f"{tid}.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        have.append(tid)
    if not dry and manifest:
        m = json.loads((out / "manifest.json").read_text()) if (out / "manifest.json").exists() else world.manifest
        have = [t for t in world.tiles if (out / "barriers" / f"{t}.json").exists()]
        m["barriers"] = {"path": "barriers", "tiles": have, "bytes": sum((out / "barriers" / f"{t}.json").stat().st_size for t in have)}
        (out / "manifest.json").write_text(json.dumps(m, indent=1, ensure_ascii=False), encoding="utf-8")
    log("  all tiles: " + ", ".join(f"{a} {b} {v:.0f}" for (a, b), v in sorted(sum((Counter({k[:2]: v}) for k, v in table.items()), Counter()).items())))
    return table


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--out", type=Path, help="write barriers/ and a manifest here instead of into the world")
    ap.add_argument("--places", type=Path)
    ap.add_argument("--tiles", help="only these, comma separated")
    ap.add_argument("--dry", action="store_true", help="count only")
    ap.add_argument("--parts", action="store_true", help="tiles only, the manifest is left alone: several runs side by side")
    ap.add_argument("--list", action="store_true", help="only name the finished tiles in the manifest")
    a = ap.parse_args()
    if not a.dry:
        out = a.out or a.world
        tiles = [] if a.list else a.tiles.split(",") if a.tiles else [t["id"] for t in json.loads((a.world / "manifest.json").read_text())["tiles"]]
        own_folder.no_links(out, [out / "barriers" / f"{t}.json" for t in tiles] + ([] if a.parts else [out / "manifest.json"]))
    bake(a.world, a.out, a.places, [] if a.list else a.tiles.split(",") if a.tiles else None, a.dry, manifest=not a.parts)


if __name__ == "__main__":
    main()
