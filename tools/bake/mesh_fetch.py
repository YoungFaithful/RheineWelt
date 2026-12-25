# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy"]
# ///
"""Download the NRW photorealistic 3D mesh for one state tile (1 km).

Source: Geobasis NRW "3D-Mesh", Datenlizenz Deutschland Zero 2.0, streamed as
Esri I3S. Walks the node tree and stores the finest-level nodes that touch the
tile. Safe to stop and start again: everything already on disk is skipped.

    uv run tools/bake/mesh_fetch.py --tile 351_5669

Cache layout (default $GAME_DATA/mesh-cache):
    nodepages/{n}.json     node tree pages
    nodes/{id}.drc, .jpg   geometry (Draco) and texture of one node
    tiles/{E}_{N}.json     the nodes of one state tile: id, centre, triangles
"""
import argparse
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

sys.path.append(str(Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA  # noqa: E402

LAYER = "https://www.gis.nrw.de/geobasis/3D_mesh/SceneServer/layers/0"
CACHE = GAME_DATA / "mesh-cache"
PER_PAGE = 64  # nodePages.nodesPerPage in the layer description
MARGIN = 20.0  # metres around the tile, for buildings that cross its edge


def fetch(url, path: Path):
    """Bytes of url, through the cache file `path`. Returns (bytes, was downloaded)."""
    if path.exists():
        return path.read_bytes(), False
    req = urllib.request.Request(LAYER + url, headers={"User-Agent": "generic-geo-script/1.0", "Accept-Encoding": "gzip"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            break
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code != 429:
                raise
        except OSError:
            pass
        if attempt == 4:
            raise RuntimeError(f"gave up on {url}")
        time.sleep(2 ** (attempt + 1))
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".part")
    tmp.write_bytes(data)
    os.replace(tmp, path)
    return data, True


def touches(obb, box):
    """Does the node's oriented box, seen from above, overlap (e0, n0, e1, n1)?"""
    x, y, z, w = obb["quaternion"]
    h, c = obb["halfSize"], obb["center"]
    ex = abs(1 - 2 * (y * y + z * z)) * h[0] + abs(2 * (x * y - z * w)) * h[1] + abs(2 * (x * z + y * w)) * h[2]
    ey = abs(2 * (x * y + z * w)) * h[0] + abs(1 - 2 * (x * x + z * z)) * h[1] + abs(2 * (y * z - x * w)) * h[2]
    return c[0] + ex >= box[0] and c[0] - ex <= box[2] and c[1] + ey >= box[1] and c[1] - ey <= box[3]


def find_leaves(cache: Path, box, pool):
    """Breadth-first walk; returns the childless nodes that touch the box."""
    pages, front, leaves, depth = {}, [0], [], 0
    while front:
        need = sorted({i // PER_PAGE for i in front} - pages.keys())
        for p, (data, _) in zip(need, pool.map(lambda p: fetch(f"/nodepages/{p}?f=json", cache / "nodepages" / f"{p}.json"), need)):
            pages[p] = {n["index"]: n for n in json.loads(data)["nodes"]}
        nxt = []
        for i in front:
            n = pages[i // PER_PAGE][i]
            if not touches(n["obb"], box):
                continue
            if n.get("children"):
                nxt += n["children"]
            elif "mesh" in n:
                leaves.append(n)
        front = nxt
        depth += 1
    return leaves, depth, len(pages)


def beside_buildings(leaves, gml, box):
    """The nodes whose box holds a wall: judged on a 2 m grid of all corner points and edges, 2 m around them."""
    grid = np.zeros((int(box[3] - box[1]) // 2 + 1, int(box[2] - box[0]) // 2 + 1), bool)
    for text in re.findall(r"<gml:posList[^>]*>([^<]+)", gml.read_text(encoding="utf-8")):
        p = np.array(text.split(), float).reshape(-1, 3)[:, :2]
        for a, b in zip(p[:-1], p[1:]):
            q = (a + (b - a) * np.linspace(0, 1, 2 + int(np.hypot(*(b - a))))[:, None] - box[:2]) // 2
            q = q[(q >= 1).all(1) & (q[:, 0] < grid.shape[1] - 1) & (q[:, 1] < grid.shape[0] - 1)].astype(int)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    grid[q[:, 1] + dy, q[:, 0] + dx] = True
    out = []
    for n in leaves:
        x, y, z, w = n["obb"]["quaternion"]
        h, c = n["obb"]["halfSize"], n["obb"]["center"]
        ex = abs(1 - 2 * (y * y + z * z)) * h[0] + abs(2 * (x * y - z * w)) * h[1] + abs(2 * (x * z + y * w)) * h[2]
        ey = abs(2 * (x * y + z * w)) * h[0] + abs(1 - 2 * (x * x + z * z)) * h[1] + abs(2 * (y * z - x * w)) * h[2]
        i0, i1, j0, j1 = (int(max(0, v // 2)) for v in (c[0] - ex - box[0], c[0] + ex - box[0], c[1] - ey - box[1], c[1] + ey - box[1]))
        if grid[j0:j1 + 1, i0:i1 + 1].any():
            out.append(n)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tile", required=True, help="state tile E_N in km, e.g. 351_5669")
    ap.add_argument("--cache", type=Path, default=CACHE)
    ap.add_argument("--parallel", type=int, default=3, choices=(1, 2, 3, 4))
    ap.add_argument("--buildings", type=Path, help="LoD2 file (.gml) of the tile: only nodes that touch a building are fetched, not woods and fields")
    a = ap.parse_args()
    ek, nk = (int(v) for v in a.tile.split("_"))
    core = (ek * 1000, nk * 1000, ek * 1000 + 1000, nk * 1000 + 1000)
    box = (core[0] - MARGIN, core[1] - MARGIN, core[2] + MARGIN, core[3] + MARGIN)

    t0 = time.time()
    with ThreadPoolExecutor(a.parallel) as pool:
        leaves, depth, n_pages = find_leaves(a.cache, box, pool)
        if a.buildings:
            full = len(leaves)
            leaves = beside_buildings(leaves, a.buildings, box)
            print(f"{len(leaves)} of {full} nodes touch a building")
        print(f"{len(leaves)} finest nodes, tree depth {depth}, {n_pages} tree pages, {time.time() - t0:.0f} s", flush=True)

        def one(n):
            g, m = n["mesh"]["geometry"]["resource"], n["mesh"]["material"]["resource"]
            geo, new_g = fetch(f"/nodes/{g}/geometries/1", a.cache / "nodes" / f"{g}.drc")
            tex, new_t = fetch(f"/nodes/{m}/textures/0", a.cache / "nodes" / f"{m}.jpg")
            return len(geo), len(tex), new_g + new_t

        geo_b = tex_b = new = 0
        for k, (g, t, d) in enumerate(pool.map(one, leaves), 1):
            geo_b, tex_b, new = geo_b + g, tex_b + t, new + d
            if k % 100 == 0:
                print(f"  {k}/{len(leaves)}  {(geo_b + tex_b) / 1e6:.0f} MB", flush=True)

    nodes = [{
        "geometry": n["mesh"]["geometry"]["resource"], "texture": n["mesh"]["material"]["resource"],
        "center": n["obb"]["center"], "triangles": n["mesh"]["geometry"]["vertexCount"] // 3,
    } for n in leaves]
    out = a.cache / "tiles" / f"{ek}_{nk}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"tile": [ek, nk], "margin": MARGIN, "nodes": nodes}))
    tris = np.array([n["triangles"] for n in nodes], dtype=int)  # a square of fields has none
    inside = np.array([core[0] <= n["center"][0] < core[2] and core[1] <= n["center"][1] < core[3] for n in nodes], dtype=bool)
    print(f"with {MARGIN:.0f} m margin: {len(nodes)} nodes, {geo_b / 1e6:.0f} MB geometry + {tex_b / 1e6:.0f} MB pictures, "
          f"{tris.sum() / 1e6:.2f} M triangles; centred inside the tile: {inside.sum()} nodes, {tris[inside].sum() / 1e6:.2f} M triangles")
    print(f"{new} files downloaded now, {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
