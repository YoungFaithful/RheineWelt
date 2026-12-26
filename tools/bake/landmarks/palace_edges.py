# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""Stone edges round Schloss Benrath: the coping of the pond, the kerbs of the lawns, and cores that close the slits in the
round corners of the entrance. A small model of its own, laid over the published palace by the switch `palaceLook`.

  uv run tools/bake/landmarks/palace_edges.py --world W [--out public/models/landmarks/schloss-edges.glb]

The lines come from the world's own map data; the profile of the stone is derived, not measured."""
import argparse
import json
from pathlib import Path

import numpy as np
from build import MATS, ground_fn
from geom import Mesh, flat, lathe, lin, shade, skirt, write_glb
from schloss import ANCHOR, FLOOR, W
from shapely.geometry import LineString, Polygon, box as sbox

ROOT = Path(__file__).resolve().parents[3]
COPING, FACE, WET = lin("#C9C3B4"), lin("#A9A394"), lin("#6E6C62")
POND, LAWNS = "r119392", ("w922382496", "w113807071", "w113807077")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks/schloss-edges.glb")
    o = ap.parse_args()
    tile = o.world / "tiles/0_-2"
    data = json.loads((tile / "data.json").read_text())
    grid = np.fromfile(tile / "height.bin", "<f4").reshape(251, 251)
    ground = ground_fn(lambda i, j: grid if (i, j) == (0, -2) else None)
    ring = lambda kind, i: Polygon(np.reshape(next(a for a in data[kind] if a["id"] == i)["rings"][0], (-1, 2)))  # noqa: E731
    m = Mesh()
    m.group, m.eave, m.base = "edges", 60.0, 41.0  # far below any eaves: no rain streaks

    # the pond: a level kerb of cut stone, a slightly projecting cap over a face that is dark where the water wets it
    pond = ring("water", POND)
    inside = sbox(0, -999.6, 400, -900)  # the tile ends at z = -1000, and so does the pond's straight side
    shore = pond.exterior.intersection(inside.buffer(0.1))
    level = float(np.median([ground(*shore.interpolate(d).coords[0]) for d in np.arange(0, shore.length, 1.0)]))
    top = level + 0.24
    face, cap = (shore.buffer(w, cap_style=2, join_style=2, mitre_limit=3).intersection(inside) for w in (0.26, 0.31))
    skirt(m, "stone", face, level - 0.5, level + 0.07, WET)
    skirt(m, "stone", face, level + 0.07, top - 0.09, FACE)
    flat(m, "stone", cap, top - 0.09, shade(FACE, 0.6), up=False)
    skirt(m, "stone", cap, top - 0.09, top, shade(COPING, 0.95))
    flat(m, "stone", cap, top, COPING)

    # the lawns: a narrow edging that follows the ground
    for i in LAWNS:
        line = LineString(ring("areas", i).exterior.coords).segmentize(1.0)
        edge = line.buffer(0.09, join_style=2, mitre_limit=2)
        h = lambda x, z: np.array([ground(a, b) + 0.07 for a, b in zip(x, z)])  # noqa: E731
        flat(m, "stone", edge, h, COPING)
        skirt(m, "stone", edge, lambda x, z, h=h: h(x, z) - 0.3, h, FACE)

    # behind the rounded ashlar at both sides of the entrance (schloss.py, main_plan): the courses leave slits at the bends
    for s in (-1, 1):
        x, z = W((s * 5.35, -13.70))
        lathe(m, "stone", (x, FLOOR, z), [(0.605, -0.15), (0.605, 6.8)], shade(lin("#CBC6BA"), 0.5), 24)

    o.out.parent.mkdir(parents=True, exist_ok=True)
    print(o.out, "water level", round(level, 2), write_glb(o.out, m, ANCHOR, {k[1]: MATS[k[1]] for k in m.b}), o.out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
