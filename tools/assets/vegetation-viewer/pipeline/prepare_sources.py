# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Fetch the CC0 leaf, bark and ground sources and turn them into bake inputs.

Leaf atlases are cut into single leaves (stem down, colour bled under the
transparent area); barks are cropped to 512x1024 or 1024x1024 with their normal map.
Birch bark has no CC0 source, so it is painted here.
"""
import io, sys, zipfile, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

sys.path.append(str(Path(__file__).resolve().parents[3]))
from game_paths import GAME_DATA  # noqa: E402

ROOT = GAME_DATA / "assets/vegetation/source"
CACHE = ROOT / "download"
CACHE.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": "asset-fetch/1.0"}


def fetch(url, name):
    p = CACHE / name
    if not p.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r:
            p.write_bytes(r.read())
    return p


def acg(asset, res="1K"):
    """All maps of an ambientCG material as {map name: PIL image}."""
    z = zipfile.ZipFile(fetch(f"https://ambientcg.com/get?file={asset}_{res}-JPG.zip", f"{asset}_{res}.zip"))
    out = {}
    for n in z.namelist():
        if n.endswith(".jpg"):
            out[n.rsplit("_", 1)[1][:-4]] = Image.open(io.BytesIO(z.read(n)))
    return out


def ph(asset, m, res="1k"):
    return Image.open(fetch(f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{res}/{asset}/{asset}_{m}_{res}.jpg", f"{asset}_{m}.jpg"))


def bleed(rgb, mask):
    """Replace colours outside the mask by the nearest colour inside it."""
    idx = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return rgb[idx[0], idx[1]]


# name: (asset, clockwise turns of 90 degrees that bring the stem down, max leaves)
LEAVES = {
    "lime": ("LeafSet004", 0, 6), "lime2": ("LeafSet023", 3, 6), "beech": ("LeafSet024", 0, 9),
    "plane": ("LeafSet010", 0, 4), "oak": ("LeafSet016", 0, 6), "chestnut": ("LeafSet014", 0, 6),
    "birch": ("LeafSet005", 0, 3), "fruit": ("LeafSet022", 0, 6), "hedge": ("LeafSet001", 0, 6),
    "dogwood": ("LeafSet018", 0, 3), "laurel": ("LeafSet003", 0, 4), "ivy": ("LeafSet029", 3, 6),
    "litter_oak": ("LeafSet012", 3, 8), "litter": ("LeafSet011", 0, 6),
    "daisy": ("FlowerSet001", 0, 6), "seedhead": ("Foliage002", 0, 4),
}


def cut_leaves():
    out = ROOT / "leaves"
    out.mkdir(exist_ok=True)
    for name, (asset, rot, limit) in LEAVES.items():
        m = acg(asset)
        rgb = np.asarray(m["Color"].convert("RGB"))
        op = np.asarray(m["Opacity"].convert("L").resize(m["Color"].size)).astype(float) / 255
        solid = ndi.binary_opening(op > 0.5, iterations=1 if name == "seedhead" else 2)
        lab, n = ndi.label(ndi.binary_dilation(solid, iterations=6 if name == "seedhead" else 2))
        areas = ndi.sum(solid, lab, range(1, n + 1))
        keep = [i + 1 for i in np.argsort(areas)[::-1][:limit] if areas[i] > 0.15 * areas.max()]
        cells = []
        for i in keep:
            ys, xs = ndi.find_objects((lab == i).astype(int))[0]
            sel = (lab[ys, xs] == i)
            a = ndi.binary_erosion(sel & (op[ys, xs] > 0.5), iterations=1)
            a = ndi.gaussian_filter(np.where(a, op[ys, xs], 0), 0.6)
            c = bleed(rgb[ys, xs], ndi.binary_erosion(sel & (op[ys, xs] > 0.9), iterations=2) if name != "seedhead" else sel & (op[ys, xs] > .5))
            im = Image.fromarray(np.dstack([c, (a * 255).clip(0, 255).astype(np.uint8)]), "RGBA")
            im = im.rotate(-90 * rot, expand=True)
            w, h = im.size
            # The colour is resized on its own so that transparent texels never tint the edge.
            k = 252 / max(w, h)
            sz = (max(1, round(w * k)), max(1, round(h * k)))
            r, g, b, al = im.split()
            col = np.asarray(Image.merge("RGB", (r, g, b)).resize(sz, Image.LANCZOS))
            alp = np.asarray(al.resize(sz, Image.LANCZOS))
            cell = np.zeros((256, 256, 4), np.uint8)
            x0, y0 = (256 - sz[0]) // 2, 254 - sz[1]
            cell[y0:y0 + sz[1], x0:x0 + sz[0], :3] = col
            cell[y0:y0 + sz[1], x0:x0 + sz[0], 3] = alp
            inside = np.zeros((256, 256), bool)
            inside[y0:y0 + sz[1], x0:x0 + sz[0]] = True
            cell[..., :3] = bleed(cell[..., :3], inside)
            cells.append(cell)
        Image.fromarray(np.hstack(cells), "RGBA").save(out / f"{name}.png")
        print(name, len(cells))


def tone(img, target, sat=1.0, contrast=1.0):
    """Shift the mean of an sRGB image to a target colour, keeping its variation."""
    a = np.asarray(img.convert("RGB")).astype(float)
    grey = a.mean(axis=2, keepdims=True)
    a = grey + (a - grey) * sat
    a = (a - a.mean(axis=(0, 1))) * contrast + np.array(target)
    return a.clip(0, 255)


def flatten(img, sigma=0.18):
    """Take out large light/dark patches so the tile repeat is not visible."""
    a = np.asarray(img.convert("RGB")).astype(float)
    s = [sigma * a.shape[0], sigma * a.shape[1], 0]
    return Image.fromarray((a - ndi.gaussian_filter(a, s, mode="wrap") + a.mean(axis=(0, 1))).clip(0, 255).astype(np.uint8))


def birch():
    """White papery bark: horizontal lenticels, grey bands and black rhombic scars."""
    rng = np.random.default_rng(4)
    H, W = 1024, 512
    n = lambda sy, sx, s: (lambda f: (f - f.mean()) / f.std())(ndi.gaussian_filter(rng.standard_normal((H, W)), (sy, sx), mode="wrap"))
    h = 0.35 * n(3, 40, 0) + 0.25 * n(1.2, 14, 0) + 0.2 * n(40, 60, 0)
    col = np.array([214, 208, 196.0]) + h[..., None] * np.array([9, 10, 11])
    col -= (np.clip(n(28, 70, 0) - 0.6, 0, 2))[..., None] * np.array([26, 26, 24])
    height = 0.25 * n(3, 40, 0)
    yy, xx = np.mgrid[0:H, 0:W]
    dark = np.zeros((H, W))
    for _ in range(230):  # lenticels
        cy, cx, w, t = rng.uniform(0, H), rng.uniform(0, W), rng.uniform(8, 46), rng.uniform(1.0, 2.6)
        dy = (yy - cy + H / 2) % H - H / 2; dx = (xx - cx + W / 2) % W - W / 2
        dark = np.maximum(dark, rng.uniform(.4, .85) * np.clip(1.3 - np.hypot(dx / w, dy / t), 0, 1))
    wob = n(6, 6, 0) * 0.22 + n(2, 2, 0) * 0.12
    for _ in range(9):  # rhombic scars
        cy, cx, w, t = rng.uniform(0, H), rng.uniform(0, W), rng.uniform(24, 62), rng.uniform(20, 58)
        dy = (yy - cy + H / 2) % H - H / 2; dx = (xx - cx + W / 2) % W - W / 2
        dark = np.maximum(dark, np.clip((1.05 - np.abs(dx) / w - np.abs(dy) / t + wob) * 3, 0, 1))
    col = col * (1 - dark[..., None]) + np.array([44, 39, 35]) * dark[..., None]
    height = height - dark * 2.2
    gy, gx = np.gradient(height)
    nrm = np.dstack([-gx * 1.2, gy * 1.2, np.ones_like(gx)])
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    return col.clip(0, 255), (nrm * 127.5 + 127.5)


def barks():
    out = ROOT / "bark"
    out.mkdir(exist_ok=True)
    a = lambda n: (acg(n)["Color"], acg(n)["NormalGL"])
    p = lambda n: (ph(n, "diff"), ph(n, "nor_gl"))
    table = {  # source, mean colour, saturation, contrast
        "lime": (a("Bark002"), (98, 90, 78), .55, 1.0), "beech": (a("Bark011"), (122, 119, 108), .5, .8),
        "plane": (a("Bark009"), (158, 154, 128), .8, 1.0), "oak": (a("Bark001"), (104, 98, 86), .8, 1.0),
        "chestnut": (p("bark_willow_02"), (100, 88, 74), .7, .9), "pine": (p("pine_bark"), (112, 84, 66), .9, 1.0),
        "spruce": (a("Bark014"), (94, 78, 68), .6, .9), "fruit": (p("sakura_bark"), (92, 82, 74), .6, 1.0),
    }
    for name, ((c, n), target, sat, con) in table.items():
        c = flatten(c)
        size = (512, 1024) if c.size[1] >= 1.5 * c.size[0] else (1024, 1024) if name in ("plane",) else (512, 512)
        Image.fromarray(tone(c, target, sat, con).astype(np.uint8)).resize(size, Image.LANCZOS).save(out / f"{name}.png")
        n.convert("RGB").resize(size, Image.LANCZOS).save(out / f"{name}_n.png")
        print(name, c.size, size)
    c, n = birch()
    Image.fromarray(c.astype(np.uint8)).save(out / "birch.png")
    Image.fromarray(n.astype(np.uint8)).save(out / "birch_n.png")


def ground():
    """Only for the viewer scene: lawn, gravel and forest floor tiles and a sky."""
    out = ROOT / "ground"
    out.mkdir(exist_ok=True)
    for name, asset in {"lawn": "Grass004", "gravel": "Gravel022", "litter": "Ground020"}.items():
        try:
            m = acg(asset)
        except Exception as e:
            print("no", asset, e); continue
        m["Color"].convert("RGB").save(out / f"{name}.jpg", quality=90)
        m["NormalGL"].convert("RGB").save(out / f"{name}_n.jpg", quality=90)
    fetch("https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr", "sky.hdr")


if __name__ == "__main__":
    cut_leaves(); barks(); ground()
