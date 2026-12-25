# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow"]
# ///
"""Downloads the CC0 surface textures for buildings and turns them into small WebP pairs.

    uv run tools/assets/building_materials.py --work <scratch folder> --out $GAME_DATA/assets/materials

Per material: albedo.webp, normal.webp (OpenGL, +Y up), SOURCE.md. materials.json lists
real-world tile sizes, roughness and the mean linear colour: the game divides by that mean,
so a wall's average colour is exactly the building's own colour.
"""
import argparse
import io
import json
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

UA = {"User-Agent": "asset-fetch/1.0"}
ACG = "https://ambientcg.com/get?file={}_2K-JPG.zip"
# name: colour source, normal source, metres per tile (colour, normal), roughness, contrast kept, use AO
MATS = {
    "render": ("Plaster001", "ph:white_stucco_02", 5.0, 1.3, 0.95, 0.8, False),
    "brick": ("Bricks101", "Bricks101", 1.95, 1.95, 0.95, 0.85, False),
    "clinker": ("Bricks054", "Bricks054", 1.25, 1.25, 0.9, 1.0, False),
    "concrete": ("Concrete034", "Concrete034", 3.0, 3.0, 0.9, 1.0, False),
    "tiles": ("RoofingTiles006", "RoofingTiles006", 2.6, 2.6, 0.9, 0.5, True),
    "slate": ("RoofingTiles003", "RoofingTiles003", 3.2, 3.2, 0.85, 0.8, False),
    "gravel": ("Gravel022", "Gravel022", 1.5, 1.5, 0.95, 0.8, True),
    "bitumen": ("ph:bitumen", "ph:bitumen", 6.0, 6.0, 0.95, 0.35, False),
}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()


def maps(src, work):
    """Returns {'color','normal','ao'} images, cached in the work folder."""
    d = work / src.replace(":", "_")
    d.mkdir(parents=True, exist_ok=True)
    if not (d / "color.jpg").exists():
        if src.startswith("ph:"):
            f = json.loads(get(f"https://api.polyhaven.com/files/{src[3:]}"))
            (d / "color.jpg").write_bytes(get(f["Diffuse"]["2k"]["jpg"]["url"]))
            (d / "normal.jpg").write_bytes(get(f["nor_gl"]["2k"]["jpg"]["url"]))
        else:
            z = zipfile.ZipFile(io.BytesIO(get(ACG.format(src))))
            for n in z.namelist():
                for tag, out in (("_Color.jpg", "color.jpg"), ("_NormalGL.jpg", "normal.jpg"), ("_AmbientOcclusion.jpg", "ao.jpg")):
                    if n.endswith(tag):
                        (d / out).write_bytes(z.read(n))
    return {k: Image.open(d / f"{k}.jpg") for k in ("color", "normal", "ao") if (d / f"{k}.jpg").exists()}


def fit(im, mode):
    """1024 px wide; keeps 2:1 textures 2:1."""
    return im.convert(mode).resize((1024, 1024 * im.height // im.width), Image.LANCZOS)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    meta = {}
    (a.out / "licences").mkdir(parents=True, exist_ok=True)
    for name, (cs, ns, size, nsize, rough, contrast, use_ao) in MATS.items():
        c, n = maps(cs, a.work), maps(ns, a.work)
        col = np.asarray(fit(c["color"], "RGB"), np.float32) / 255
        lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
        mean = lin.mean((0, 1))
        lin = mean + (lin - mean) * contrast
        if use_ao and "ao" in c:
            lin *= (0.35 + 0.65 * np.asarray(fit(c["ao"], "L"), np.float32) / 255)[..., None]
        lin = np.clip(lin, 0.002, 1)
        mean = lin.mean((0, 1))
        srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
        d = a.out / name
        d.mkdir(parents=True, exist_ok=True)
        Image.fromarray((srgb * 255 + 0.5).astype("u1")).save(d / "albedo.webp", quality=82, method=6)
        fit(n["normal"], "RGB").save(d / "normal.webp", quality=88, method=6)
        aspect = c["color"].height / c["color"].width
        naspect = n["normal"].height / n["normal"].width
        meta[name] = {"size": [size, size * aspect], "normalSize": [nsize, nsize * naspect], "roughness": rough,
                      "meanLinear": [round(float(v), 4) for v in mean],
                      "bytes": (d / "albedo.webp").stat().st_size + (d / "normal.webp").stat().st_size}
        srcs = sorted({cs, ns})
        lines = [f"- Poly Haven \"{s[3:]}\", https://polyhaven.com/a/{s[3:]} — CC0 1.0" if s.startswith("ph:") else f"- ambientCG \"{s}\", https://ambientcg.com/view?id={s} — CC0 1.0" for s in srcs]
        (d / "SOURCE.md").write_text(f"# {name}\n\n" + "\n".join(lines) + "\n\nResized to 1024 px, contrast adjusted, saved as WebP. Licence copies in ../licences/.\n")
        print(name, meta[name])
    for f, u in (("ambientcg-license.html", "https://docs.ambientcg.com/license/"), ("polyhaven-license.html", "https://polyhaven.com/license"),
                 ("CC0-1.0.txt", "https://creativecommons.org/publicdomain/zero/1.0/legalcode.txt")):
        (a.out / "licences" / f).write_bytes(get(u))
    (a.out / "materials.json").write_text(json.dumps(meta, indent=1))
    print("total MB", sum(m["bytes"] for m in meta.values()) / 1e6)


if __name__ == "__main__":
    main()
