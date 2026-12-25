# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow"]
# ///
"""Packs the tiling ground materials the game blends near the camera.

Input: CC0 material folders (colour, OpenGL normal, AO/roughness/metal) as fetched from
Poly Haven into the asset folder outside the repository. Output, in public/textures/ground/:

  ground_c.webp  colour, sRGB; the layers stacked top to bottom, each SIZE x SIZE
  ground_n.webp  R, G = normal x, y (OpenGL: y up in the picture); B = roughness
  ground.json    layer order, real-world size of one tile in metres, mean colour (linear light)
  SOURCES.txt    title, author, page and licence of every material used

Usage: uv run tools/assets/ground_textures.py [--src $GAME_DATA/assets-candidates]
"""
import argparse, glob, json, os, sys
import numpy as np
from PIL import Image

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from game_paths import GAME_DATA  # noqa: E402

SIZE = 512
# layer name -> source folder
LAYERS = [
    ("asphalt", "tex-asphalt-worn"),
    ("paved", "tex-paving-slabs"),
    ("gravel", "tex-gravel-path"),
    ("lawn", "tex-lawn"),
    ("meadow", "tex-meadow"),
    ("forest_floor", "tex-forest-floor"),
    ("soil", "tex-compacted-path"),
    ("ballast", "tex-railway-ballast"),
    # streets (src/world/streets.ts)
    ("asphalt_patched", "tex-asphalt-patched"),
    ("asphalt_new", "tex-asphalt-new"),
    ("sett", "tex-cobble-sett"),
    ("herringbone", "tex-paving-herringbone"),
    ("blocks", "tex-paving-interlocking"),
]


def find(folder: str, *keys: str) -> str:
    for f in sorted(glob.glob(os.path.join(folder, "*"))):
        low = os.path.basename(f).lower()
        if any(k in low for k in keys) and low.endswith((".jpg", ".png")):
            return f
    raise SystemExit(f"no file with {keys} in {folder}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=str(GAME_DATA / "assets-candidates"))
    ap.add_argument("--out", default="public/textures/ground")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    colour = Image.new("RGB", (SIZE, SIZE * len(LAYERS)))
    normal = Image.new("RGB", (SIZE, SIZE * len(LAYERS)))
    info, sources = [], []
    for k, (name, folder) in enumerate(LAYERS):
        d = os.path.join(a.src, folder)
        c = Image.open(find(d, "_diff", "_col")).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
        n = Image.open(find(d, "_nor_gl_")).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
        arm = Image.open(find(d, "_arm_")).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
        colour.paste(c, (0, SIZE * k))
        nr = np.asarray(n).copy()
        nr[..., 2] = np.asarray(arm)[..., 1]  # roughness is the green channel of AO/rough/metal
        normal.paste(Image.fromarray(nr), (0, SIZE * k))
        s = np.asarray(c, np.float64) / 255
        lin = np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
        src = open(os.path.join(d, "SOURCE.txt")).read()
        size_mm = json.loads(next(l for l in src.splitlines() if l.startswith("Real-world size")).split(":", 1)[1])
        info.append({"name": name, "metres": round(size_mm[0] / 1000, 3), "mean": [round(float(v), 4) for v in lin.reshape(-1, 3).mean(0)], "roughness": round(float(nr[..., 2].mean() / 255), 3)})
        sources.append(f"[{name}]\n{src.strip()}\n")
    colour.save(os.path.join(a.out, "ground_c.webp"), quality=90, method=6)
    normal.save(os.path.join(a.out, "ground_n.webp"), quality=94, method=6)
    json.dump({"size": SIZE, "layers": info}, open(os.path.join(a.out, "ground.json"), "w"), indent=1)
    open(os.path.join(a.out, "SOURCES.txt"), "w").write(
        "Ground materials, all CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), from Poly Haven.\n"
        "Resized to 512 px and packed by tools/assets/ground_textures.py.\n\n" + "\n".join(sources)
    )
    for f in ("ground_c.webp", "ground_n.webp"):
        print(f, os.path.getsize(os.path.join(a.out, f)), "bytes")
    print(json.dumps(info))


if __name__ == "__main__":
    main()
