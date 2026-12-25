# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow"]
# ///
"""Packs the road marking pictures (own work, tools/assets/street) into one stack for the game.

Input: the kit's eight PNG files, white paint with wear in the alpha channel. Output:
public/textures/streets/marks.webp, grey = how much paint, eight layers of 256 x 512 stacked
top to bottom in the order of LAYERS (MARKS in src/world/streets.ts repeats it).

Usage: uv run tools/assets/street_marks.py [--src $GAME_DATA/assets/street/markings]
"""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.append(str(Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA  # noqa: E402

LAYERS = ["line", "area", "bicycle", "thirty", "arrow_left", "arrow_right", "arrow_straight", "arrow_straightright"]
W, H = 256, 512

ap = argparse.ArgumentParser()
ap.add_argument("--src", type=Path, default=GAME_DATA / "assets/street/markings")
ap.add_argument("--out", type=Path, default=Path("public/textures/streets/marks.webp"))
a = ap.parse_args()
sheet = Image.new("L", (W, H * len(LAYERS)))
for k, name in enumerate(LAYERS):
    px = np.asarray(Image.open(a.src / f"{name}.png").convert("RGBA"), np.float32)
    paint = px[..., 3] * np.clip(px[..., :3].mean(-1) / 190, 0, 1)  # worn paint is a little darker: fold it in
    sheet.paste(Image.fromarray(paint.astype(np.uint8)).resize((W, H), Image.LANCZOS), (0, H * k))
a.out.parent.mkdir(parents=True, exist_ok=True)
sheet.convert("RGB").save(a.out, quality=90, method=6)
print(a.out, a.out.stat().st_size, "bytes")
