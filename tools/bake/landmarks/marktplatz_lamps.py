# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""The four lanterns of marktplatz.py as two small files, for worlds that were baked with the earlier model: they take its place when the
game loads it (region content landmarks/finish.json, switch `crownLanterns`).   uv run tools/bake/landmarks/marktplatz_lamps.py [--out DIR]
Once a world is baked with this marktplatz.py, the files, the entry in finish.json and the switch can go."""
import argparse
from pathlib import Path

from build import MATS
from geom import Mesh, write_glb
from marktplatz import ANCHOR, LAMPS, LEVEL, lantern

ROOT = Path(__file__).resolve().parents[3]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks")
    o = ap.parse_args()
    for name, far in (("marktplatz-lamps.glb", True), ("marktplatz-lamps-near.glb", False)):
        m = Mesh(far)
        m.group, m.base, m.eave = "lamps", LEVEL[0][1], 60.0
        for x, z in LAMPS:
            lantern(m, (x, LEVEL[0][1] - .05, z))
        total = write_glb(o.out / name, m, ANCHOR, {k[1]: MATS[k[1]] for k in m.b})
        print(name, total, (o.out / name).stat().st_size, "bytes")


if __name__ == "__main__":
    main()
