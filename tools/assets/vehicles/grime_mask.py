# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""Packs four overlay pictures of dirt (dark on white) into the channels of one mask that repeats without a seam.

  uv run tools/assets/vehicles/grime_mask.py <folder with over_bus_*.png> public/textures/vehicles/grime.png [preview.png]

r = fine mottle of road spray, 0.5 is the mean    g = wiped, dry dust
b = drip lines of dried rain                       a = blotches of soot, 0.5 is the mean (never 0: browsers may drop the colour there)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SIZE = 512


def dark(path: Path, box: tuple[float, float, float, float]) -> np.ndarray:
    im = Image.open(path).convert("L")
    w, h = im.size
    im = im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h))).resize((640, 640), Image.LANCZOS)
    return 1 - np.asarray(im, float) / 255


def blur(a: np.ndarray, r: float) -> np.ndarray:
    pad = int(r * 3)
    p = np.pad(a, pad, mode="reflect")
    lo, hi = p.min(), max(p.max(), p.min() + 1e-6)
    im = Image.fromarray(((p - lo) / (hi - lo) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
    return (np.asarray(im, float) / 255 * (hi - lo) + lo)[pad:-pad, pad:-pad]


def seamless(a: np.ndarray) -> np.ndarray:
    """The 128 px beyond the edge fade into the beginning, along both axes; equal-power, so that the grain stays as strong."""
    n = a.shape[0] - SIZE
    k = np.sin(np.linspace(0, np.pi / 2, n))[:, None]
    m = a.mean()
    for _ in range(2):
        out = a[:SIZE].copy()
        out[:n] = m + (a[:n] - m) * k + (a[SIZE:SIZE + n] - m) * k[::-1]
        a = out.T
    return a


def mottle(a: np.ndarray, coarse: float) -> np.ndarray:
    """Only the fine structure: where the dirt lies is worked out by the shader."""
    a = blur(a, 1.6)
    d = a - blur(a, coarse)
    # as strong everywhere, also where the picture is pale
    d /= np.sqrt(blur(d * d, coarse)) + 0.02
    d = seamless(d)
    return np.clip(0.5 + d * 0.2, 0, 1)


def spread(a: np.ndarray, top: float) -> np.ndarray:
    a = seamless(a)
    lo, hi = np.percentile(a, [3, top])
    return np.clip((a - lo) / (hi - lo), 0, 1)


def main() -> None:
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    r = mottle(dark(src / "over_bus_road_spray.png", (0.24, 0.74, 0.74, 0.99)), 40)
    g = spread(blur(dark(src / "over_bus_dry_dust.png", (0.0, 0.0, 0.84, 1.0)), 1.5), 98)
    b = spread(blur(dark(src / "over_bus_dried_rain_streaks.png", (0, 0, 1, 1)), 1.0), 99.3)
    a = mottle(dark(src / "over_bus_rear_soot.png", (0.0, 0.35, 0.6, 0.95)), 60)
    px = [np.round(c * 31) / 31 * 255 for c in (r, g, b)] + [64 + np.round(a * 31) / 31 * 191]
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.stack(px, -1).astype(np.uint8), "RGBA").save(out, optimize=True)
    if len(sys.argv) > 3:
        Image.fromarray(np.vstack([np.hstack([np.tile(c, (2, 1)) for c in px[:2]]), np.hstack([np.tile(c, (2, 1)) for c in px[2:]])]).astype(np.uint8)).save(sys.argv[3])
    print(out, out.stat().st_size // 1024, "kB", [round(float(c.mean()), 1) for c in px])


main()
