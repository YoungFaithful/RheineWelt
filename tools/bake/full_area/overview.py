# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "rasterio", "lxml", "scipy", "pillow", "mapbox-earcut"]
# ///
"""Stage 1: the simple far version of every tile -> <full>/overview/ (format: overview_format.md in this folder).

    uv run tools/bake/full_area/overview.py [--tiles 351_5669,351_5670]

Per 500 m tile one .webp (aerial photo, 512 px) and one .bin (height grid, exact border heights, building
blocks, tree points), for all tiles together water.json and manifest.json. Same world frame, same rule for
which tile owns a building and same wall colours as bake.py.
"""
import argparse
import json
import shutil
import struct
import time
from pathlib import Path

import numpy as np
import rasterio
import shapely
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize
from scipy import ndimage as ndi
from shapely.geometry import Polygon, box

import common as c
import bake
import layers_common as lc
import osm_all
from game_paths import GAME_WORLD

TILE = 500
GRID = 51  # height samples per side, 10 m apart: every fifth sample of height.bin
EDGE = 251  # samples along each border, 2 m apart: the border samples of height.bin
BLOCK = np.dtype([("n", "u1"), ("rings", "u1"), ("tris", "<u2"), ("base", "<u2"), ("top", "<u2"), ("roof", "u1", 3), ("wall", "u1", 3), ("pad", "<u2")])
TREE = np.dtype([("x", "<u2"), ("z", "<u2"), ("h", "u1"), ("r", "u1"), ("green", "u1"), ("seed", "u1")])
assert BLOCK.itemsize == 16 and TREE.itemsize == 8
CELL = 7  # metres between tree points
LIVE = GAME_WORLD / "tiles"  # read only


def outline(foot):
    """Footprint rings of a building as simple polygons with at most 255 corners each."""
    g = shapely.unary_union([shapely.make_valid(Polygon(r)) for r in foot if len(r) >= 3])
    parts = []
    for p in shapely.get_parts(g):
        if p.geom_type != "Polygon" or p.area < 6:
            continue
        for tol in (0.4, 0.8, 1.6, 3, 6):
            q = p.simplify(tol)
            holes = [h for h in q.interiors if Polygon(h).area > 40]
            q = Polygon(q.exterior, holes)
            if shapely.get_num_coordinates(q) - 1 - len(holes) <= 255:
                break
        if q.is_valid and q.area > 6:
            parts.append(shapely.orient_polygons(q))
    return parts


def roof_height(roofs, walls):
    """Mean height of the roof seen from above: a block of this height has the building's volume."""
    area = height = 0.0
    for rings, n in roofs:
        a = abs(n[1]) * np.linalg.norm(bake.newell(rings[0])) / 2
        area += a
        height += a * rings[0][:, 1].mean()
    return height / area if area > 0.5 else max(r[:, 1].max() for rings, _ in roofs + walls for r in rings)


def buildings(ek, nk, photo, tiles):
    x0, z0 = lc.state_origin(ek, nk)
    out = {t: [] for t, _, _ in tiles}
    masks = []
    for bid, fn, roofs, walls, foot in bake.read_buildings(lc.find(f"LoD2_32_{ek}_{nk}_1_NW.gml")):
        if not roofs and not walls:
            continue
        allp = np.vstack([r for rings, _ in roofs + walls for r in rings])
        masks += [Polygon(r) for r in foot if len(r) >= 3]
        ix, iz = (int(np.clip(np.floor(allp[:, a].mean() / TILE), o // TILE, o // TILE + 1)) for a, o in ((0, x0), (2, z0)))
        tid = f"{ix}_{iz}"  # each building is in one state file only, so none is left to a neighbour
        if fn.startswith(("53001", "51002_1251")):  # left out: bridges would close the roads, power pylons would be solid pillars
            continue
        for p in outline(foot):
            top, base = roof_height(roofs, walls), allp[:, 1].min()
            if top - base < 1.5:
                continue
            q = p.buffer(-0.5) if p.area > 40 else p
            m = rasterize([p if q.is_empty else q], (1000, 1000), transform=rasterio.Affine(1, 0, x0, 0, 1, z0)) > 0
            roof = np.median(photo[m], axis=0) if m.any() else np.array([130, 118, 112])
            out[tid].append((p, base, top, roof, np.clip(bake.wall_colour(bid, fn), 0, 1) * 255))
    return out, masks


def pack_blocks(rows, tx, tz):
    rec, lens, corners, tris = np.zeros(len(rows), BLOCK), [], [], []
    for r, (p, base, top, roof, wall) in zip(rec, rows):
        rings = [np.array(g.coords)[:-1] for g in (p.exterior, *p.interiors)]
        pts = np.vstack(rings)
        idx = bake.earcut.triangulate_float64(pts, np.cumsum([len(q) for q in rings]).astype(np.uint32))
        r["n"], r["rings"], r["tris"] = len(pts), len(rings), len(idx) // 3
        r["base"], r["top"] = round((base - 1) * 100), round(top * 100)  # walls reach 1 m into the ground
        r["roof"], r["wall"] = np.rint(roof), np.rint(wall)
        lens += [len(q) for q in rings]
        corners.append(np.rint((pts - [tx, tz]) * 50).astype("<i2"))  # 2 cm
        tris.append(idx.astype("u1"))
    cat = lambda a, d: np.concatenate([q.reshape(-1) for q in a]) if a else np.zeros(0, d)
    lens, corners, tris = np.array(lens, "u1"), cat(corners, "<i2"), cat(tris, "u1")
    return struct.pack("<IIII", len(rec), len(lens), len(corners) // 2, len(tris) // 3) + rec.tobytes() + corners.astype("<i2").tobytes() + lens.tobytes() + tris.tobytes()


def trees(ek, nk, osm, houses, photo, nir):
    """One point per 7 m cell with canopy above 3.5 m, at the cell's highest spot."""
    x0, z0 = lc.state_origin(ek, nk)
    ndom = np.nan_to_num(lc.mosaic("ndom50", ek, nk, 0.5, 0), nan=0)
    n = len(ndom)
    here = box(x0, z0, x0 + 1000, z0 + 1000)
    no = [g.buffer(1.5) for g in houses]
    for p, g in osm["roads"] + osm["rails"]:
        if p.get("bridge") and g.intersects(here):
            no.append(g.buffer(p["width"] / 2 + 3))
    for p, g in osm["rails"]:
        if p["class"] in ("rail", "light_rail", "tram") and g.intersects(here):
            no.append(g.buffer(3.5))
    for p, g in osm["areas"]:
        if p["kind"] in ("water", "pitch", "construction") and g.intersects(here):
            no.append(g.buffer(-2))
    for p, g in osm["osmBuildings"]:
        if g.intersects(here):
            no.append(g.buffer(1))
    no = [g for g in no if not g.is_empty]
    if no:
        ndom[rasterize(no, (n, n), transform=rasterio.Affine(0.5, 0, x0, 0, 0.5, z0)) > 0] = 0
    ndom = ndi.grey_opening(np.clip(ndom, 0, 45), size=(5, 5))  # masts, wires and lamp posts vanish
    red = photo[..., 0].astype(np.float32)
    ndvi = (nir - red) / (nir + red + 1)
    rough = np.hypot(*np.gradient(ndom)) > 0.15
    out, k = [], CELL * 2
    for j in range(0, n, k):
        for i in range(0, n, k):
            w = ndom[j:j + k, i:i + k]
            tall = w > 3.5
            share = tall.mean()
            if share < 0.18 or rough[j:j + k, i:i + k][tall].mean() < 0.12:  # flat tops are lorries and containers
                continue
            b, a = np.unravel_index(np.argmax(w), w.shape)
            x, z = (i + a + 0.5) / 2, (j + b + 0.5) / 2
            h = float(np.percentile(w[tall], 90))
            r = np.clip(np.sqrt(share * CELL * CELL / np.pi) * 1.15, 1.5, 4.6)
            out.append((x0 + x, z0 + z, h, r, float(ndvi[min(999, int(z)), min(999, int(x))])))
    return out


def heights(tid, tx, tz, terrain):
    """The 2 m grid of a detailed tile. For the four tiles of the running game its own file."""
    f = LIVE / tid / "height.bin"
    if f.exists():
        return np.fromfile(f, "<f4").reshape(EDGE, EDGE)
    gx, gz = np.meshgrid(tx + np.arange(EDGE) * 2.0, tz + np.arange(EDGE) * 2.0)
    h = terrain.sample(gx + bake.E0, bake.N0 - gz)
    ix, iz = tx // TILE, tz // TILE  # borders shared with a tile of the running game take its samples
    for dx, dz, mine, theirs in ((1, 0, np.s_[:, -1], np.s_[:, 0]), (-1, 0, np.s_[:, 0], np.s_[:, -1]), (0, 1, np.s_[-1], np.s_[0]), (0, -1, np.s_[0], np.s_[-1]),
                                 (1, 1, np.s_[-1, -1], np.s_[0, 0]), (1, -1, np.s_[0, -1], np.s_[-1, 0]), (-1, 1, np.s_[-1, 0], np.s_[0, -1]), (-1, -1, np.s_[0, 0], np.s_[-1, -1])):
        g = LIVE / f"{ix + dx}_{iz + dz}" / "height.bin"
        if g.exists():
            h[mine] = np.fromfile(g, "<f4").reshape(EDGE, EDGE)[theirs]
    return h


def sink(h, tx, tz, wet):
    """The 2 m heights with the samples under open water 1 m lower, so ground and water never share a plane.
    The mask depends on the place alone, so neighbours stay equal along their border."""
    gx, gz = np.meshgrid(tx + np.arange(EDGE) * 2.0, tz + np.arange(EDGE) * 2.0)
    return h - shapely.contains_xy(wet, gx, gz)


def state_tile(k, terrain, osm, wet):
    t0 = time.time()
    ek, nk = (int(v) for v in k.split("_"))
    x0, z0 = lc.state_origin(ek, nk)
    tiles = lc.game_tiles(ek, nk)
    with rasterio.open(lc.find(f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
        im = r.read(out_shape=(4, 1024, 1024), resampling=Resampling.average)
    rgb = np.ascontiguousarray(np.moveaxis(im[:3], 0, -1))
    one = np.asarray(Image.fromarray(rgb).resize((1000, 1000), Image.BOX))
    nir = np.asarray(Image.fromarray(im[3]).resize((1000, 1000), Image.BOX)).astype(np.float32)
    blocks, houses = buildings(ek, nk, one, tiles)
    points = trees(ek, nk, osm, houses, one, nir)
    rows = []
    for tid, tx, tz in tiles:
        a, b = round((tx - x0) * 1.024), round((tz - z0) * 1.024)
        pic = c.FULL / "overview" / f"{tid}.webp"
        if (LIVE / tid / "ground_far.webp").exists():
            shutil.copyfile(LIVE / tid / "ground_far.webp", pic)
        else:
            Image.fromarray(rgb[b:b + 512, a:a + 512]).save(pic, quality=72, method=6)
        h = sink(heights(tid, tx, tz, terrain), tx, tz, wet)
        cm = lambda v: np.rint(v * 100).astype("<u2").tobytes()
        t = [p for p in points if tx <= p[0] < tx + TILE and tz <= p[1] < tz + TILE]
        tr = np.zeros(len(t), TREE)
        for q, (x, z, hh, r, g) in zip(tr, t):
            q["x"], q["z"], q["h"], q["r"] = round((x - tx) * 100), round((z - tz) * 100), min(255, round(hh * 4)), round(r * 10)
            q["green"], q["seed"] = np.clip(round((g + 0.2) * 255 / 0.8), 0, 255), int(x * 7 + z * 13) % 256
        body = [cm(h[::5, ::5]), cm(np.stack([h[0], h[-1], h[:, 0], h[:, -1]])), pack_blocks(blocks[tid], tx, tz), struct.pack("<I", len(tr)) + tr.tobytes()]
        off, head = 24, []
        for i, s in enumerate(body):
            body[i] = s + b"\0" * (-len(s) % 4)
            head.append(off)
            off += len(body[i])
        data = struct.pack("<4sIIIII", b"OVW1", *head, off) + b"".join(body)
        (c.FULL / "overview" / f"{tid}.bin").write_bytes(data)
        rows.append({"id": tid, "x0": tx, "z0": tz, "minY": round(float(h.min()), 2), "maxY": round(float(h.max()), 2), "blocks": len(blocks[tid]), "trees": len(t),
                     "bytes": {"bin": len(data), "webp": pic.stat().st_size}})
    print(k, " ".join(f"{r['id']}:{r['blocks']}b/{r['trees']}t/{sum(r['bytes'].values()) // 1000}kB" for r in rows), f"{time.time() - t0:.0f}s", flush=True)
    return rows


def water(osm, tiles, terrain):
    """Water surfaces cut at the tile borders, each with one level taken from the terrain inside it."""
    out = []
    for t in tiles:
        cell = box(t["x0"], t["z0"], t["x0"] + TILE, t["z0"] + TILE)
        shapes = [(p["id"], p.get("name", ""), p.get("water", ""), g) for p, g in osm["areas"] if p["kind"] == "water" and g.area > 150 and g.intersects(cell)]
        taken = shapely.unary_union([s[3] for s in shapes]) if shapes else Polygon()
        shapes += [(p["id"], p.get("name", ""), p["class"], g.buffer(max(p["width"], 2) / 2, cap_style="flat").difference(taken))
                   for p, g in osm["waterways"] if not p.get("tunnel") and not p.get("intermittent") and g.intersects(cell) and p["width"] >= 2]
        for oid, name, kind, g in shapes:
            for p in shapely.get_parts(g.intersection(cell)):
                if p.geom_type != "Polygon" or p.area < 20:
                    continue
                p = p.simplify(0.7)
                q = p.representative_point()
                xy = np.array([q.coords[0]])
                if p.area > 2000:
                    gx, gz = np.meshgrid(np.arange(p.bounds[0], p.bounds[2], 6), np.arange(p.bounds[1], p.bounds[3], 6))
                    inside = shapely.contains_xy(p.buffer(-4), gx.ravel(), gz.ravel())
                    xy = np.column_stack([gx.ravel(), gz.ravel()])[inside] if inside.sum() > 5 else xy
                level = float(np.median(terrain.sample(xy[:, 0] + bake.E0, bake.N0 - xy[:, 1])))
                rings = [[round(float(v), 1) for v in np.array(r.coords)[:-1].ravel()] for r in (p.exterior, *p.interiors)]
                out.append({"id": oid, "tile": t["id"], **({"name": name} if name else {}), "kind": kind or "water", "y": level + 0.1, "rings": rings, "_area": p.area})
    return out


def levelled(out):
    still = {}  # a lake has one level over all its pieces; a river falls from tile to tile
    for w in out:
        if w["kind"] not in ("river", "stream", "canal", "ditch", "drain"):
            still.setdefault(w["id"], []).append(w)
    for ws in still.values():
        y = np.average([w["y"] for w in ws], weights=[w["_area"] for w in ws])
        for w in ws:
            w["y"] = float(y)
    for w in out:
        w["y"] = round(w["y"], 2)
        del w["_area"]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", help="state tiles E_N,E_N; default all")
    a = ap.parse_args()
    lc.RAW_DIRS = [c.RAW_LINKS]
    c.link_raw()
    out = c.FULL / "overview"
    doc = c.tiles_doc()
    osm = osm_all.load()
    have = sorted(tuple(int(v) for v in f.name.split("_")[2:4]) for f in c.RAW_LINKS.glob("dgm1_*.tif"))
    if a.tiles:  # a whole city does not fit into memory
        want = [tuple(int(v) for v in k.split("_")) for k in a.tiles.split(",")]
        have = [k for k in have if any(max(abs(k[0] - e), abs(k[1] - n)) <= 1 for e, n in want)]
    terrain = bake.Terrain(c.RAW_LINKS, have)
    zone = box(terrain.e_min - bake.E0, bake.N0 - terrain.n_top, terrain.e_min - bake.E0 + terrain.grid.shape[1], bake.N0 - terrain.n_min)
    wet = shapely.unary_union([g.buffer(-2) for p, g in osm["areas"] if p["kind"] == "water" and g.area > 150 and g.intersects(zone)])
    shapely.prepare(wet)
    mf = out / "manifest.json"
    rows = {t["id"]: t for t in json.loads(mf.read_text())["tiles"]} if mf.exists() else {}
    for k in a.tiles.split(",") if a.tiles else doc["stateTiles"]:
        c.guard(2e6)
        for r in state_tile(k, terrain, osm, wet):
            rows[r["id"]] = r
    wanted = {t["id"]: t for t in doc["tiles"]}
    for r in rows.values():
        r["districts"] = wanted[r["id"]]["districts"] if r["id"] in wanted else []  # empty: only fills up a square kilometre
    tiles = sorted(rows.values(), key=lambda r: (r["z0"], r["x0"]))
    made = {t for k in (a.tiles.split(",") if a.tiles else doc["stateTiles"]) for t, _, _ in lc.game_tiles(*map(int, k.split("_")))}
    parts = out / "water-parts.json"  # pieces of the tiles made in earlier runs
    w = [q for q in (json.loads(parts.read_text()) if parts.exists() else []) if q["tile"] not in made] + water(osm, [t for t in tiles if t["id"] in made], terrain)
    parts.write_text(json.dumps(w, ensure_ascii=False))
    w = levelled(w)
    text = json.dumps({"credit": "© OpenStreetMap contributors, ODbL 1.0", "water": w}, ensure_ascii=False, separators=(",", ":"))
    (out / "water.json").write_text(text)
    total = sum(sum(t["bytes"].values()) for t in tiles) + len(text.encode())
    mf.write_text(json.dumps({"version": 1, "tileSize": TILE, "gridSamples": GRID, "gridStep": 10, "edgeSamples": EDGE, "edgeStep": 2, "bytes": total,
                              "credits": bake.CREDITS, "tiles": tiles}, ensure_ascii=False, indent=1))
    shutil.copyfile(c.HERE / "overview_format.md", out / "FORMAT.md")
    shutil.copyfile(c.HERE.parents[1] / "assets/overview-viewer/decode.js", out / "decode.js")
    worst = max(tiles, key=lambda t: sum(t["bytes"].values()))
    print(f"{len(tiles)} tiles, {total / 1e6:.1f} MB, largest {worst['id']} {sum(worst['bytes'].values()) / 1e3:.0f} kB, {len(w)} water pieces, "
          f"{sum(t['blocks'] for t in tiles)} blocks, {sum(t['trees'] for t in tiles)} trees")


if __name__ == "__main__":
    main()
