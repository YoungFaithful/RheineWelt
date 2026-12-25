# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow", "mapbox-earcut"]
# ///
"""Software picture of the overview tier: uv run render.py <scratch> <out.jpg> '<{"from":[x,y,z],"to":[x,y,z],"fov":50}>'"""
import json
import subprocess
import sys
from pathlib import Path

import mapbox_earcut as earcut
import numpy as np
from PIL import Image

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_DATA  # noqa: E402

scratch, out, view = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
src = GAME_DATA / "full/overview"
scratch.mkdir(parents=True, exist_ok=True)
for f in src.glob("*.webp"):
    r = scratch / f"{f.stem}.rgb"
    if not r.exists() or r.stat().st_mtime < f.stat().st_mtime:
        r.write_bytes(np.asarray(Image.open(f).convert("RGB")).tobytes())
tris = []
for w in json.loads((src / "water.json").read_text())["water"]:
    rings = [np.reshape(r, (-1, 2)) for r in w["rings"]]
    p = np.vstack(rings).astype(float)
    i = earcut.triangulate_float64(p, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
    for a, b, c in p[i]:
        if (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0:
            b, c = c, b
        tris.append([a[0], w["y"], a[1], b[0], w["y"], b[1], c[0], w["y"], c[1]])
(scratch / "water-tris.json").write_text(json.dumps(tris))
subprocess.run(["node", str(Path(__file__).parent / "render.mjs"), str(scratch), str(scratch / "out.ppm"), view], check=True)
Image.open(scratch / "out.ppm").save(out, quality=88)
