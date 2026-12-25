# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["resvg-py", "pillow", "numpy", "scipy"]
# ///
"""All sign faces on one picture with clear corners, and where each one is.

    uv run tools/signs/atlas.py --svg $GAME_DATA/signs/svg --out public/models/signs

Writes signs.webp and signs.json: number -> [width m, height m, u0, v0, u1, v1]. The drawings come from
fetch.py; the back, the post and the weathering are made by the game (src/world/dressing/sign-layer.ts).
"""
import argparse, io, json, math, pathlib
import numpy as np
import resvg_py
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as nd

ap = argparse.ArgumentParser(); ap.add_argument("--svg", type=pathlib.Path, required=True); ap.add_argument("--out", type=pathlib.Path, required=True)
a = ap.parse_args()
faces = json.loads((pathlib.Path(__file__).parent / "faces.json").read_text())
W, PAD, cells = 2048, 8, []


def speed_end(n: str) -> Image.Image:
    """278: the drawings on Commons may not be used here, so own ones after the catalogue."""
    S = 1000
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    d.ellipse((0, 0, S - 1, S - 1), fill="#8e9192"); d.ellipse((12, 12, S - 13, S - 13), fill="#f7f7f5")
    font = ImageFont.truetype(str(pathlib.Path(__file__).parent / "fonts/D-DIN-Bold.ttf"), 620)
    d.text((S / 2, S / 2), n, font=font, fill="#9a9d9e", anchor="mm")
    bars = Image.new("L", (S, S)); b = ImageDraw.Draw(bars)
    for k in range(-2, 3):  # five thin bars from lower left to upper right
        o = k * 52
        b.line((-100 + o, S + 100 + o, S + 100 + o, -100 + o), fill=255, width=24)
    disc = Image.new("L", (S, S)); ImageDraw.Draw(disc).ellipse((12, 12, S - 13, S - 13), fill=255)
    im.paste("#1c1c1c", (0, 0), Image.fromarray(np.minimum(np.array(bars), np.array(disc))))
    return im.resize((500, 500), Image.LANCZOS)


def cross() -> Image.Image:
    """201: the drawing on Commons carries dimension lines, so an own one: white arms with red ends."""
    S = 1200
    im = Image.new("RGBA", (S, S))
    for lean in (-32, 32):
        arm = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(arm); x0, x1 = S / 2 - 80, S / 2 + 80
        d.rectangle((x0, 20, x1, S - 20), fill="#f7f7f5")
        for y0, y1 in ((20, 270), (S - 270, S - 20)):
            d.rectangle((x0, y0, x1, y1), fill="#c1121c")
        arm = arm.rotate(lean, Image.BICUBIC); im.alpha_composite(arm)
    return im


for key, f in faces.items():
    png, svg = a.svg / f"{key}.png", a.svg / f"{key}.svg"
    if key.startswith("278-"):
        im = speed_end(key[4:])
    elif key == "201":
        im = cross()
    else:
        im = Image.open(png if png.exists() else io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=svg.read_text(), width=500)))).convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda v: 255 * (v > 40)).getbbox())
    w, h = f["w"], f["w"] * im.height / im.width
    if f.get("h"):
        w, h = f["h"] * im.width / im.height, f["h"]
    big = max(w, h)
    k = 0.96 * (128 if big <= 0.7 else 144 if big <= 0.95 else 168 if big <= 1.1 else 224) / big
    cells.append((key, im, w, h, round(w * k), round(h * k)))
cells.sort(key=lambda c: -c[5])
x = y = row = 0
spots = []
for c in cells:
    if x + c[4] + 2 * PAD > W:
        x, y, row = 0, y + row, 0
    spots.append((c, x + PAD, y + PAD)); x += c[4] + 2 * PAD; row = max(row, c[5] + 2 * PAD)
H = 2 ** math.ceil(math.log2(y + row))
sheet, book = np.zeros((H, W, 4), np.uint8), {}
for (key, im, w, h, pw, ph), px, py in spots:
    q = np.array(im.resize((pw, ph), Image.LANCZOS))
    # colour runs on over the clear corners and the gap, so that smaller levels of the picture do not turn dark
    q = np.pad(q, ((PAD, PAD), (PAD, PAD), (0, 0)))
    box = np.zeros(q.shape[:2], bool); box[PAD:-PAD, PAD:-PAD] = True
    i = nd.distance_transform_edt(~((q[..., 3] > 230) & box), return_distances=False, return_indices=True)
    q[..., :3] = q[i[0], i[1], :3]
    full = (im.getchannel("A").getextrema()[0] > 200)
    if full:
        q[..., 3] = 255
    sheet[py - PAD:py + ph + PAD, px - PAD:px + pw + PAD] = q
    book[key] = [round(w, 3), round(h, 3), *(round(v, 5) for v in (px / W, py / H, (px + pw) / W, (py + ph) / H))]
a.out.mkdir(parents=True, exist_ok=True)
Image.fromarray(sheet).save(a.out / "signs.webp", quality=92, exact=True)
(a.out / "signs.json").write_text(json.dumps({"credit": "Official German traffic signs (StVO), public domain; drawings: Wikimedia Commons", "faces": {k: book[k] for k in faces}}, separators=(",", ":")).replace('],"', '],\n"'))
print(f"{len(book)} faces on {W} x {H}, filled to {y + row}")
