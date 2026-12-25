"""Part of check_world.py: nothing of `barriers/` stands in a street, a path, the way of a tram or before a door.

Reads the finished files like a game would; shares no code with barriers.py on purpose. Needs numpy only.
"""
import json
import struct

import numpy as np

STEP = 0.2  # metres between the points looked at along a piece
BEFORE_DOOR = 1.0  # metres kept free in front of a door, on half the width of a person
TRAM = 1.45
ON_WAYS = ("gate", "gate_wide", "gate_palace", "hoop", "lift")  # belong on a way: only their posts count, and only in a carriageway


def flat_triangles(path, wanted):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, out = json.loads(b[20:20 + n]), [np.zeros((0, 3, 2))]
    for node in doc["nodes"]:
        kind = node.get("extras", {}).get("kind", "")
        if not kind.startswith(wanted) or kind.endswith("_edge"):
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            a, i = doc["accessors"][p["attributes"]["POSITION"]], doc["accessors"][p["indices"]]
            va, vi = doc["bufferViews"][a["bufferView"]], doc["bufferViews"][i["bufferView"]]
            pos = np.ndarray((a["count"], 3), "<f4", b, 28 + n + va.get("byteOffset", 0) + a.get("byteOffset", 0), (va.get("byteStride", 12), 4))
            idx = np.frombuffer(b, {5123: "<u2", 5125: "<u4"}[i["componentType"]], i["count"], 28 + n + vi.get("byteOffset", 0) + i.get("byteOffset", 0))
            out.append(pos[idx].reshape(-1, 3, 3)[:, :, [0, 2]].astype(float))
    return np.concatenate(out)


def inside(tri, p, cell=12.0):
    """Which points lie in any of the triangles."""
    out = np.zeros(len(p), bool)
    if not len(tri) or not len(p):
        return out
    lo, hi = tri.min(1), tri.max(1)
    keys = np.floor(p / cell).astype(int)
    for key in np.unique(keys, axis=0):
        mine = np.flatnonzero((keys == key).all(1))
        a = key * cell
        t = tri[(lo[:, 0] < a[0] + cell) & (hi[:, 0] > a[0]) & (lo[:, 1] < a[1] + cell) & (hi[:, 1] > a[1])]
        if not len(t):
            continue
        d = np.roll(t, -1, axis=1) - t
        w = p[mine][:, None, None] - t[None]
        side = d[None, ..., 0] * w[..., 1] - d[None, ..., 1] * w[..., 0]
        out[mine] = ((side > 1e-4).all(2) | (side < -1e-4).all(2)).any(1)
    return out


def to_lines(p, seg):
    """Metres from each point to the nearest of the segments (n, 2, 2)."""
    best = np.full(len(p), np.inf)
    for a, b in seg:
        d = b - a
        t = np.clip(((p - a) @ d) / max(d @ d, 1e-9), 0, 1)
        best = np.minimum(best, np.hypot(*(p - a - t[:, None] * d).T))
    return best


def along(line):
    q = np.reshape(line, (-1, 2)).astype(float)
    out = []
    for a, b in zip(q[:-1], q[1:]):
        n = max(1, int(np.ceil(np.hypot(*(b - a)) / STEP)))
        out.append(a + (b - a) * (np.arange(n + 1) / n)[:, None])
    return np.concatenate(out)


def doors(world, tid):
    f = world / "houses" / tid / "instances.bin"
    if not f.exists():
        return np.zeros((0, 4))
    names = {p["id"]: p["name"] for p in json.loads((world / "houses/kit/kit.json").read_text())["parts"]}
    a = np.fromfile(f, np.dtype([("p", "<f4", 3), ("yaw", "<i2"), ("part", "u1"), ("rest", "u1", 17)]))
    a = a[np.isin(a["part"], [i for i, n in names.items() if n in ("door1", "door2", "door3", "door4", "door5", "shop", "garage1", "garage2")])]
    yaw = a["yaw"] / 1e4
    return np.column_stack([a["p"][:, 0], a["p"][:, 2], -np.sin(yaw), -np.cos(yaw)])


def check_barriers(world, manifest, check):
    entry = manifest["barriers"]
    tiles = {t["id"]: t for t in manifest["tiles"]}
    files = [world / entry["path"] / f"{t}.json" for t in entry["tiles"]]
    check(all(f.exists() for f in files) and sum(f.stat().st_size for f in files) == entry["bytes"], f"barriers: {len(files)} tiles, {entry['bytes'] / 1e3:.0f} kB as listed")
    roads = {t: world / manifest["roads"]["path"] / t / "roads.glb" for t in manifest.get("roads", {"tiles": []})["tiles"]}
    known = {"brick", "render", "concrete", "stone", "noise", "jaeger", "picket", "rail", "low_rail", "tube", "weld", "chain", "guard", "guard2", "palace", "pond"}
    for tid in entry["tiles"]:
        doc = json.loads((world / entry["path"] / f"{tid}.json").read_text())
        t = tiles[tid]
        what, pts = [], []
        for r in doc["runs"] + [h | {"t": "hedge"} for h in doc["hedges"]]:
            p = along(r["line"])
            pts.append(p)
            what += [(r["t"], r["from"], r["why"])] * len(p)
        for r in doc["pieces"]:
            c, u = np.array([r["x"], r["z"]]), np.array(r["u"])
            ends = [c] if r["t"] in ("lift", "hoop") else [c + u * r["w"] / 2, c - u * r["w"] / 2]
            pts.append(np.array(ends))
            what += [(r["t"], r["from"], r["why"])] * len(ends)
        check(all(r["t"] in known and r["from"] in ("map", "rule") for r in doc["runs"]), f"{tid}: {len(doc['runs'])} fences, walls and rails, {len(doc['hedges'])} hedges, {len(doc['pieces'])} single pieces of known sorts")
        if not pts:
            continue
        p = np.concatenate(pts)
        over = np.max([t["x0"] - p[:, 0], p[:, 0] - t["x0"] - 500, t["z0"] - p[:, 1], p[:, 1] - t["z0"] - 500])
        check(over < 3, f"{tid}: barriers inside the tile")
        on_way = np.array([k in ON_WAYS for k, _, _ in what])
        steps = np.array([why == "steps" for _, _, why in what])
        middle = np.array([why == "central reserve" for _, _, why in what])  # the streets are often drawn as one surface there
        faults = {}
        if tid in roads:
            faults["in a carriageway"] = inside(flat_triangles(roads[tid], ("road_", "gutter_")), p) & ~middle
            faults["on a pavement or driveway"] = inside(flat_triangles(roads[tid], ("pave_", "drive_")), p) & ~on_way & ~middle
            faults["on a path"] = inside(flat_triangles(roads[tid], ("path_",)), p) & ~on_way & ~steps
        data = json.loads((world / "tiles" / tid / "data.json").read_text())
        rails = [np.reshape(r["line"], (-1, 2)).astype(float) for r in data.get("rails", []) if r["class"] in ("tram", "light_rail", "rail") and not r.get("tunnel")]
        faults["in the way of a tram or train"] = to_lines(p, [s for q in rails for s in zip(q[:-1], q[1:])]) < TRAM
        if middle.any():
            cars = [np.reshape(r["line"], (-1, 2)).astype(float) for r in data["roads"] if r["class"].split("_")[0] in ("motorway", "trunk", "primary", "secondary", "tertiary", "residential")]
            faults["closer than 2.5 m to the middle of a carriageway"] = middle & (to_lines(p, [s for q in cars for s in zip(q[:-1], q[1:])]) < 2.5)
        door = np.zeros(len(p), bool)
        for x, z, nx, nz in doors(world, tid):
            d = p - (x, z)
            ahead, beside = d @ (nx, nz), np.abs(d @ (-nz, nx))
            door |= (ahead > 0.05) & (ahead < BEFORE_DOOR) & (beside < 0.4)
        faults["in front of a door"] = door
        for name, bad in faults.items():
            places, last = [], None
            for i in np.flatnonzero(bad):
                if last is None or np.hypot(*(p[i] - last)) > 3:
                    places.append(f"\n           {' '.join(what[i])} at {p[i][0]:.1f}, {p[i][1]:.1f}")
                    last = p[i]
            check(not places, f"{tid}: {len(places)} places where a barrier stands {name}" + "".join(places))
