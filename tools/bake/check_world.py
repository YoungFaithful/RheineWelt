# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow"]
# ///
"""Checks a baked world folder against docs/contracts/world.md and against its inputs.

    uv run tools/bake/check_world.py --world $GAME_WORLD --layers $GAME_DATA/layers

Reads the files the way a game would and shares no code with bake.py on purpose.
Exits with 1 if anything is wrong.
"""
import argparse
import json
import struct
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

from barriers_check import check_barriers

HERE = Path(__file__).resolve().parent
TREE = np.dtype("<u2,<u2,<f4,<u2,<u2,u1,u1,u1,u1")
SHRUB = np.dtype("<u2,<u2,<u2,u1,u1")
bad = 0


def check(ok, text):
    global bad
    bad += not ok
    print("  ok   " if ok else "  WRONG", text)


def linear(c):
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


def read_glb(path):
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, data = json.loads(b[20:20 + n]), b[28 + n:]

    def array(i):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[a["type"]]
        kind = {5126: "<f4", 5125: "<u4"}[a["componentType"]]
        return np.frombuffer(data, kind, a["count"] * width, v["byteOffset"]).reshape(-1, width)

    out = {}
    for m in doc["meshes"]:
        p = m["primitives"][0]
        out[m["name"]] = {k: array(i) for k, i in p["attributes"].items()} | {"index": array(p["indices"])[:, 0]}
    return out


def ground_at(h, x0, z0, x, z):
    fx, fz = np.minimum((np.asarray(x) - x0) / 2, 249.99999), np.minimum((np.asarray(z) - z0) / 2, 249.99999)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
    return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))


def edge_distance(p, ring):
    """Distance of points (n, 2) to the outline of a ring."""
    a = np.reshape(ring, (-1, 2))
    best = np.full(len(p), np.inf)
    for s, e in zip(a, np.roll(a, -1, axis=0)):
        d = e - s
        t = np.clip(((p - s) @ d) / max(d @ d, 1e-9), 0, 1)
        best = np.minimum(best, np.hypot(*(p - s - t[:, None] * d).T))
    return best


def check_roads(d, h, t):
    """The real streets of one tile: collision on the ground, hidden terrain, kerb lines."""
    x0, z0 = t["x0"], t["z0"]
    nv, nt = (int(v) for v in np.fromfile(d / "collision.bin", "<u4", 2))
    check((d / "collision.bin").stat().st_size == 8 + 12 * nv + 12 * nt, f"roads: collision with {nt} triangles")
    if nt == 0:  # forest or water: no streets with raised kerbs in this tile
        print("  note  roads: no triangles to drive on in this tile, street checks skipped")
        return
    pos = np.fromfile(d / "collision.bin", "<f4", nv * 3, offset=8).reshape(-1, 3)
    check(np.isfinite(pos).all() and np.fromfile(d / "collision.bin", "<u4", nt * 3, offset=8 + 12 * nv).max() < nv, "roads: collision positions and indices")
    inside = (pos[:, 0] >= x0) & (pos[:, 0] <= x0 + 500) & (pos[:, 2] >= z0) & (pos[:, 2] <= z0 + 500)
    over = np.max([x0 - pos[:, 0], pos[:, 0] - x0 - 500, z0 - pos[:, 2], pos[:, 2] - z0 - 500])
    check(over < 5, f"roads: kerb pieces hang at most {max(over, 0):.1f} m over the tile border")
    up = pos[inside, 1] - ground_at(h, x0, z0, pos[inside, 0], pos[inside, 2])
    if len(up):
        check(up.min() > -0.05 and up.max() < 0.25, f"roads: raised surfaces {up.min():.3f} to {up.max():.3f} m above the terrain")
    else:
        print("  note  roads: every raised surface lies over the tile border, heights not checked")
    hide = np.fromfile(d / "terrain_hide.bin", "u1")
    check(len(hide) == 250 * 250 * 2 // 8, f"roads: {int(np.unpackbits(hide).sum())} terrain triangles hidden")
    edges = json.loads((d / "edges.json").read_text())
    ok = all(len(k["line"]) == 2 * len(k["top"]) == 2 * len(k["depth"]) and max(k["top"]) < 0.2 and k["behind"] in ("pavement", "bank") for k in edges["kerbs"])
    check(ok and all(p["length"] > 0 and len(p["line"]) >= 4 for p in edges["parking"]), f"roads: {len(edges['kerbs'])} kerb lines, {sum(p['length'] for p in edges['parking']):.0f} m of parking rows")
    kinds = set()
    for name in ("roads.glb", "markings.glb"):
        b = (d / name).read_bytes()
        doc = json.loads(b[20:20 + struct.unpack_from("<I", b, 12)[0]])
        kinds |= {n["extras"]["kind"] for n in doc["nodes"]}
    known = (HERE.parents[1] / "src/world/streets.ts").read_text()
    lost = [k for k in kinds if (f"'{k[5:]}'" if k.startswith("mark_") else f"  {k.removesuffix('_edge')}: ") not in known]
    check(not lost, f"roads: the game has a look for all {len(kinds)} kinds {lost or ''}")


def flat_triangles(path, wanted):
    """(n, 3, 2) corners in x, z of the triangles of these kinds that do not stand upright."""
    b = path.read_bytes()
    n = struct.unpack_from("<I", b, 12)[0]
    doc, out = json.loads(b[20:20 + n]), [np.zeros((0, 3, 2))]
    for node in doc["nodes"]:
        if not node.get("extras", {}).get("kind", "").startswith(wanted):
            continue
        for p in doc["meshes"][node["mesh"]]["primitives"]:
            a, i = doc["accessors"][p["attributes"]["POSITION"]], doc["accessors"][p["indices"]]
            va, vi = doc["bufferViews"][a["bufferView"]], doc["bufferViews"][i["bufferView"]]
            pos = np.ndarray((a["count"], 3), "<f4", b, 28 + n + va.get("byteOffset", 0) + a.get("byteOffset", 0), (va.get("byteStride", 12), 4))
            idx = np.frombuffer(b, {5123: "<u2", 5125: "<u4"}[i["componentType"]], i["count"], 28 + n + vi.get("byteOffset", 0) + i.get("byteOffset", 0))
            t = pos[idx].reshape(-1, 3, 3)[:, :, [0, 2]].astype(float)
            u, v = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
            out.append(t[np.abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) > 2e-5])
    return np.concatenate(out)


def distance_to(tri, p, reach=3.0):
    """Metres from each point to the nearest triangle: 0 inside, at most `reach`."""
    best = np.full(len(p), reach)
    lo, hi = tri.min(1) - reach, tri.max(1) + reach
    for k, q in enumerate(p):
        t = tri[(lo[:, 0] < q[0]) & (hi[:, 0] > q[0]) & (lo[:, 1] < q[1]) & (hi[:, 1] > q[1])]
        if not len(t):
            continue
        d = np.roll(t, -1, axis=1) - t
        w = q - t
        side = d[..., 0] * w[..., 1] - d[..., 1] * w[..., 0]
        if (np.all(side >= 0, 1) | np.all(side <= 0, 1)).any():
            best[k] = 0
            continue
        f = np.clip((w * d).sum(2) / np.maximum((d * d).sum(2), 1e-12), 0, 1)
        best[k] = min(reach, np.hypot(*np.moveaxis(w - f[..., None] * d, 2, 0)).min())
    return best


THIN = 0.2  # metres: the thinnest trunk the game gives a tree, as a body and as a picture


def check_streets_clear(world, manifest):
    """No trunk in a carriageway, in the way of a tram or on a bridge deck (rule: tree_clearance.py)."""
    folders = [world / manifest["roads"]["path"] / t for t in manifest["roads"]["tiles"]]
    lane = np.concatenate([flat_triangles(f / "roads.glb", ("road_", "gutter_")) for f in folders])
    b = manifest.get("bridges", {"tiles": []})
    decks = [world / b["path"] / t["id"] / "bridges.glb" for t in b["tiles"]]
    deck = np.concatenate([np.zeros((0, 3, 2))] + [flat_triangles(f, ("road_", "gutter_", "path_", "pave_", "ballast")) for f in decks if f.exists()])
    rails = []
    for t in manifest["tiles"]:
        for r in json.loads((world / "tiles" / t["id"] / "data.json").read_text()).get("rails", []):
            if r["class"] in ("tram", "light_rail") and not r.get("tunnel"):
                q = np.reshape(r["line"], (-1, 2)).astype(float)
                rails += list(np.stack([q[:-1], q[1:], q[1:]], 1))
    rails = np.array(rails).reshape(-1, 3, 2)
    for t in manifest["tiles"]:
        if "trees.bin" not in t["files"] or t["id"] not in manifest["roads"]["tiles"]:
            continue
        rows = np.frombuffer((world / "tiles" / t["id"] / "trees.bin").read_bytes(), TREE, offset=4)
        p = np.column_stack([t["x0"] + rows["f0"] / 100, t["z0"] + rows["f1"] / 100])
        for what, tri, need in (("closer than 0.6 m to a carriageway", lane, THIN + 0.58), ("in the way of a tram", rails, THIN + 1.45 + 0.48), ("on or under a bridge", deck, THIN + 0.28)):
            d = distance_to(tri, p)
            wrong = np.flatnonzero(d < need)
            check(not len(wrong), f"{t['id']}: {len(wrong)} of {len(p)} trunks {what}" + "".join(f"\n           tree {i} at {p[i][0]:.1f}, {p[i][1]:.1f}: {d[i]:.2f} m" for i in wrong))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--roads", type=Path, help="input folder of the real streets (surface_patch.png), if the world was baked with --roads")
    ap.add_argument("--layers", type=Path, help="also compare with the inputs of the bake")
    a = ap.parse_args()
    manifest = json.loads((a.world / "manifest.json").read_text())
    hand = {k: v for k, v in json.loads((HERE / "colour_overrides.json").read_text()).items() if "wall" in v}
    total, found = Counter(), set()
    check(manifest["version"] == 3, f"manifest version {manifest['version']}")
    for t in manifest["tiles"]:
        d, files, x0, z0 = a.world / "tiles" / t["id"], t["files"], t["x0"], t["z0"]
        print(t["id"])
        check(all((d / f).stat().st_size == n for f, n in files.items()), f"{len(files)} files with the listed sizes")
        h = np.fromfile(d / "height.bin", "<f4").reshape(251, 251)
        data = json.loads((d / "data.json").read_text())
        inside = lambda x, z: bool(np.all((np.asarray(x) >= x0) & (np.asarray(x) < x0 + 500) & (np.asarray(z) >= z0) & (np.asarray(z) < z0 + 500)))

        if "buildings.glb" in files:
            mesh = read_glb(d / "buildings.glb")
            c = mesh["walls"]["COLOR_0"]
            check(c.min() >= 0 and c.max() <= 1, f"vertex colours {c.min():.4f} to {c.max():.4f}")
            check(all(m["index"].max() < len(m["POSITION"]) and np.isfinite(m["POSITION"]).all() for m in mesh.values()), "mesh indices and positions")
            # a tile whose only building is drawn but not solid (a canopy) has no collision file
            solid = "buildings_col.bin" in files
            nv, nt = np.fromfile(d / "buildings_col.bin", "<u4", 2) if solid else (0, 0)
            # with detailed houses the open canopies are drawn but have no collision
            # and a landmark's own collision joins the tile of its anchor, a bridge's the tiles it lies in
            same = True if "landmarks" in manifest or "bridges" in manifest else nt <= t["tris"] if "houses" in manifest else nt == t["tris"]
            check((not solid or files["buildings_col.bin"] == 8 + 12 * nv + 12 * nt) and same, f"collision: {nt} triangles")
            pos = mesh["walls"]["POSITION"][:, [0, 2]]
            for bid, rec in hand.items():
                rings = [b["ring"] for b in data["buildings"] if b["id"] == bid]
                if not rings:
                    continue
                found.add(bid)
                if any(b["id"] == bid and b.get("source") == "landmark" for b in data["buildings"]):
                    continue  # a landmark model stands there: the plain shape with its colour is not baked
                has = np.all(np.abs(c - linear(rec["wall"])) < 1e-5, axis=1)
                corners = np.reshape(sum(rings, []), (-1, 2))
                ours = [bool((has & (np.hypot(*(pos - k).T) < 0.15)).any()) for k in corners]
                check(all(ours), f"{bid} ({rec['note'].split(':')[0]}): {sum(ours)} of {len(ours)} corners carry the hand-set colour")
                total["hand-set vertices"] += int((has & (np.min([edge_distance(pos, r) for r in rings], axis=0) < 0.15)).sum())

        if "trees.bin" in files:
            for name, dtype in (("trees.bin", TREE), ("shrubs.bin", SHRUB)):
                raw = (d / name).read_bytes()
                n = struct.unpack_from("<I", raw)[0]
                rows = np.frombuffer(raw, dtype, offset=4)
                check(len(rows) == n == t["counts"][name[:-4]], f"{name}: {n}")
                x, z = x0 + rows["f0"] / 100, z0 + rows["f1"] / 100
                check(inside(x, z), f"{name}: all inside the tile")
                total[name[:-4]] += n
                if name == "trees.bin":
                    trees, off = rows, np.abs(rows["f2"] - ground_at(h, x0, z0, x, z))
                    check(off.max(initial=0) < 0.5, f"trees.bin: at most {off.max(initial=0):.3f} m off the height grid")
                    check(rows["f3"].min(initial=1) > 0 and rows["f4"].min(initial=1) > 0 and rows["f5"].max(initial=0) <= 2 and rows["f6"].max(initial=0) <= len(t["treeSpecies"]), "trees.bin: heights, radii, codes")
            invented = json.loads((d / "furniture.json").read_text())
            check(invented["invented"] is True, f"furniture.json: {len(invented['points'])} invented objects")
            for name, pts in [("furniture", invented["points"])] + [(k, data[k]) for k in ("points", "pois", "entrances", "names")]:
                # a point moved off the car lanes to the kerb may land a little over the border; it stays in its tile
                over = max([max(x0 - p["x"], p["x"] - x0 - 500, z0 - p["z"], p["z"] - z0 - 500) for p in pts], default=0)
                check(over < (5 if name == "points" else 1e-9), f"{name}: {len(pts)}, " + (f"at most {over:.1f} m outside the tile" if over > 0 else "all inside the tile"))
                check(not any("y" in p for p in pts), f"{name}: no ground height claimed")
                total[name] += len(pts)
            check(not any(p["kind"] == "tree" or "place" in p for p in data["points"]), "points: no trees, no unapplied `place`")
            check(not any(r["class"] == "abandoned" for r in data["rails"]), "rails: none abandoned")
            check(data["trees"] == len(trees), "data.json has the same tree count")
            check(all(len(data[k]) == n for k, n in t["counts"].items() if isinstance(data.get(k), list)), "counts in the manifest")

        roads = manifest.get("roads")
        if roads and t["id"] in roads["tiles"]:
            check_roads(a.world / roads["path"] / t["id"], h, t)
        if a.layers and (a.layers / t["id"]).is_dir():
            src = a.layers / t["id"]
            osm, green, inv = (json.loads((src / f"{n}.json").read_text()) for n in ("osm", "trees", "generated"))
            if not (roads and t["id"] in roads["tiles"]):
                check((d / "surface.png").read_bytes() == (src / "surface.png").read_bytes(), "surface.png identical to the input")
            elif a.roads:
                was, now, patch = (np.array(Image.open(f)) for f in (src / "surface.png", d / "surface.png", a.roads / t["id"] / "surface_patch.png"))
                check(np.array_equal(now, np.where(patch > 0, patch, was)), f"surface.png = input with the streets laid over it ({(patch > 0).mean():.1%})")
            log = json.loads((a.world / "trees-moved.json").read_text()).get(t["id"], {}) if (a.world / "trees-moved.json").exists() else {}
            lost, shifted = {m["n"] for m in log.get("removed", [])}, {m["n"] for m in log.get("moved", [])}
            check(len(green["trees"]) - len(lost) == len(trees) and len(green["shrubs"]) - len(log.get("shrubsRemoved", [])) == t["counts"]["shrubs"] and len(inv["points"]) == t["counts"]["furniture"],
                  f"trees, shrubs, furniture: as many as in the input, less {len(lost)} trees and {len(log.get('shrubsRemoved', []))} shrubs in streets; {len(shifted)} trees moved")
            # where the ground was edited for a bridge, a tree stands on the edited ground
            edit = a.world / "bridges" / t["id"] / "edit.json"
            moved = {(x, z) for x, z, _ in json.loads(edit.read_text())["settle"]["drops"]} if edit.exists() else set()
            near = lambda s: any((2 * (int(s["x"] // 2) + i), 2 * (int(s["z"] // 2) + j)) in moved for i in (0, 1) for j in (0, 1))
            stay = [(i, s) for i, s in enumerate(green["trees"]) if i not in lost]
            pairs = [(float(y), s) for y, (i, s) in zip(trees["f2"], stay) if i not in shifted]
            off = max((abs(y - s["y"]) for y, s in pairs if not near(s)), default=0)
            on_edit = sum(near(s) for _, s in pairs)
            check(off < 0.5, f"tree ground heights at most {off:.2f} m from the layer's own" + (f" ({on_edit} trees on ground edited for bridges left aside)" if on_edit else ""))
            kinds = Counter(p["kind"] for p in osm["points"])
            check(len(data["points"]) == len(osm["points"]) - kinds["tree"], f"points: {len(osm['points'])} minus {kinds['tree']} trees")
            check(len(data["water"]) + len(data["areas"]) == len(osm["waterways"]) + len(osm["areas"]), "water and areas complete")
            check(len(data["roads"]) == len(osm["roads"]), "roads complete")
    if "roads" in manifest:
        print("streets clear of trees")
        check_streets_clear(a.world, manifest)
        r = manifest["roads"]
        check(sum(f.stat().st_size for f in (a.world / r["path"]).rglob("*") if f.is_file()) == r["bytes"], f"roads: {r['bytes'] / 1e6:.1f} MB as listed")
    if "barriers" in manifest:
        check_barriers(a.world, manifest, check)
    print("total", dict(total))
    check(found == set(hand), f"hand-set colours found for {len(found)} of {len(hand)} buildings")
    if bad:
        sys.exit(f"{bad} checks failed")
    print("all checks passed")


if __name__ == "__main__":
    main()
