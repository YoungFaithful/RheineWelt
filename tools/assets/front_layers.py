# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Layers for house fronts (src/world/fronts): cuts, evens out and stacks the pictures of the two layer packs.

    uv run tools/assets/front_layers.py <facade pack> <second pack> [contact sheet.jpg]

Writes public/textures/fronts/fronts.webp (squares of 512, two columns, row by row) and fronts.json. Kinds of layers:
  wall    repeats (mirrored). Light taken out (divided by a wide blur), mean of every channel brought to 0.25 linear;
          the colour comes from the house, `mean` says what the picture itself had
  band    repeats along the wall, one height: socles and the cornice; true colour
  over    multiplies, never brighter than 1
  window  one picture; alpha 1 = frame, about 0.6 = cloth or blind behind glass, 0.2 = clear glass
  door    the same
  cut     one picture with nothing round it (alpha = cover); `hole` = the opening it goes round, as shares of the picture
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

N, MEAN = 512, 0.25
A, B = Path(sys.argv[1]), Path(sys.argv[2])
OUT = Path(__file__).parents[2] / "public/textures/fronts"

# name, picture, crop (shares: x0, y0, x1, y1), metres (width, height) of the crop
WALLS = [("brick", "wall_brick_old_red", (0, 0, 1, 1), 2.05), ("clinker_dark", "wall_clinker_dark", (0, 0, 1, 1), 2.35), ("clinker_buff", "wall_clinker_buff", (0, 0, 1, 1), 1.72),
         ("clinker_violet", "w_clinker_violet", (0, 0, 1, 1), 2.0), ("ashlar", "wall_sandstone_ashlar", (.03, 0, .97, 1), 3.4), ("small_tiles", "wall_tiles_beige_60s", (0, 0, 1, 1), 2.6),
         ("roughcast", "wall_roughcast_grey", (0, 0, 1, 1), 1.6), ("plaster", "wall_plaster_offwhite", (.02, .02, .98, .98), 3.1), ("plaster_worn", "wall_plaster_greygreen", (.02, .02, .98, .98), 3.7),
         ("washed_concrete", "w_washed_concrete_70s", (.02, .02, .98, .98), 2.4)]
BANDS = [("socle_basalt", "socle_basalt", (0, .53, 1, 1), 2.0), ("socle_clinker", "socle_clinker_dark", (0, .41, 1, .605), 2.2), ("socle_plaster", "socle_plaster_grey", (0, .50, 1, .92), 2.6),
         ("socle_sandstone", "socle_sandstone_rusticated", (0, .355, 1, .64), 2.4), ("socle_tiles", "socle_tiles_brown_70s", (0, .355, .40, .665), 1.3), ("cornice", "cornice_stucco", (.0, .345, 1, .665), 1.35)]
OVERS = [("splash", "over_socle_splash", (.06, .45, .92, .90), 2.6), ("soot", "over_soot_eaves", (0, 0, 1, .48), 3.0)]
WINDOWS = [("w_wide_net", "win_50s_wide", (.178, .276, .82, .70)), ("w_plants", "win_50s_plants", (.285, .302, .715, .705)), ("w_shutter_dark", "win_50s_shutter_closed", (.296, .262, .70, .715)),
           ("w_frosted", "win_50s_small_frosted", (.29, .29, .708, .70)), ("w_blinds", "win_70s_blinds", (.272, .33, .728, .668)), ("w_brown", "win_70s_brown", (.30, .288, .686, .712)),
           ("w_drapes", "win_altbau_flowerbox", (.328, .265, .675, .766)), ("w_transom", "win_altbau_pediment", (.372, .418, .628, .768)), ("w_half_shade", "win_altbau_shutter_half", (.37, .33, .63, .738)),
           ("w_pvc", "win_pvc_tilted", (.305, .268, .692, .735)), ("w_bars", "win_30s_clinker", (.310, .285, .685, .735)), ("w_band", "win_60s_band", (.112, .398, .888, .598)),
           ("w_kitchen", "win_kitchen_tilted", (.306, .282, .698, .714)), ("w_shutter_white", "win_white_shutter_closed", (.316, .20, .682, .83))]
DOORS = [("d_grid", "door_50s", (.348, .235, .636, .832)), ("d_alu", "door_70s_alu", (.296, .256, .70, .756)), ("d_oak", "door_altbau_oak", (.306, .26, .692, .925)),
         ("d_round", "door_30s_clinker", (.388, .392, .607, .81)), ("d_modern", "door_modern_glass", (.312, .138, .686, .893)), ("d_green", "door_altbau_green", (.35, .315, .648, .768))]
# where the glass is in a door: shares of the crop
PANES = {"d_grid": [(.08, .04, .92, .94)], "d_alu": [(.03, .04, .2, .47), (.03, .54, .2, .94), (.3, .06, .7, .5), (.3, .57, .7, .92), (.8, .04, .95, .28)], "d_oak": [(.36, .17, .63, .37)],
         "d_round": [(.25, .14, .75, .45)], "d_modern": [(.06, y, .8, y + .14) for y in (.05, .24, .44, .62, .81)], "d_green": []}
# picture, crop round it, opening in it (None = none)
CUTS = [("c_pediment", "win_altbau_pediment", (.25, .18, .75, .82), (.372, .418, .628, .768)), ("c_crown", "win_altbau_shutter_half", (.255, .125, .745, .855), (.37, .33, .63, .738)),
        ("c_keystone", "win_white_shutter_closed", (.215, .09, .785, .91), (.316, .20, .682, .83)), ("c_brick_arch", "win_30s_clinker", (.28, .16, .715, .84), (.310, .285, .685, .735)),
        ("c_shutters", "win_shutters_green", (.268, .23, .72, .775), None), ("c_door_stucco", "door_altbau_oak", (.14, .07, .86, .95), (.306, .26, .692, .925)),
        ("c_door_brick", "door_30s_clinker", (.24, .17, .755, .825), (.388, .392, .607, .81)),
        ("c_cellar", "extra_basement_window", (.20, .22, .80, .785), None)]


def lin(v):
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


def srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055)


def picture(name):
    p = next(q for q in (A / f"{name}.png", B / f"{name}.png") if q.exists())
    return Image.open(p).convert("RGB")


def crop(im, c, size=N):
    w, h = im.size
    return np.asarray(im.resize((size, size), Image.LANCZOS, box=(c[0] * w, c[1] * h, c[2] * w, c[3] * h)), float) / 255


def even(a, sigma):
    """Takes slow light and dark out of a linear picture and keeps its mean."""
    m = a.mean((0, 1))
    slow = np.stack([nd.gaussian_filter(a[..., k], sigma, mode="reflect") for k in range(3)], -1)
    return a / np.maximum(slow, 1e-3) * m


def cover(name):
    """What is not background: grey that hangs together with the edge of the picture."""
    a = np.asarray(picture(name), float)
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]] / 1024.0
    ring = (yy < .06) | (yy > .94) | (xx < .06) | (xx > .94)
    X = np.column_stack([np.ones(ring.sum()), xx[ring], yy[ring]])
    fit = np.linalg.lstsq(X, a[ring], rcond=None)[0]  # the background's slow gradient
    back = fit[0] + xx[..., None] * fit[1] + yy[..., None] * fit[2]
    d = nd.gaussian_filter(np.abs(a - back).max(-1), .8)
    lab, _ = nd.label(d < 13)
    out = np.isin(lab, np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) & (lab > 0)
    keep = nd.binary_opening(~out, iterations=2)
    lab, n = nd.label(keep)
    if n > 1:
        size = nd.sum(keep, lab, range(1, n + 1))
        keep = np.isin(lab, 1 + np.flatnonzero(size > 1500))
    keep = nd.binary_erosion(nd.binary_fill_holes(keep), iterations=1)
    return a, keep


layers, stack = [], []


def add(name, kind, rgb, alpha=None, **more):
    a = np.ones((N, N)) if alpha is None else alpha
    stack.append(np.dstack([rgb, a]))
    layers.append({"name": name, "kind": kind, **more})


for name, pic, c, m in WALLS:
    a = even(lin(crop(picture(pic), c)), 45 if "plaster" in name or name == "roughcast" else 70)
    mean = a.mean((0, 1))
    if name.startswith("plaster"):
        a = (a / mean - 1) * 1.5 + 1  # so fine that the size of the layer swallows it
        a *= mean
    add(name, "wall", srgb(a / mean * MEAN), metres=m, mean=[round(float(v), 4) for v in np.clip(mean, .03, .8)])
for name, pic, c, m in BANDS:
    a = lin(crop(picture(pic), c))
    row = a.mean(1, keepdims=True)  # only along the wall: from top to bottom the band has its own light and dark
    slow = np.stack([nd.gaussian_filter1d(nd.gaussian_filter1d(a[..., k], 90, axis=1, mode="reflect"), 40, axis=0, mode="reflect") for k in range(3)], -1)
    flat = np.stack([nd.gaussian_filter1d(row[..., k], 40, axis=0, mode="reflect") for k in range(3)], -1)
    a = np.clip(a / np.maximum(slow, 1e-3) * flat, .015, .8)
    add(name, "band", srgb(a), metres=m, mean=[round(float(v), 4) for v in a.mean((0, 1))])
for name, pic, c, m in OVERS:
    a = crop(picture(pic), c)
    a = np.clip(a / np.quantile(a, .97, axis=(0, 1)), 0, 1)
    if name == "splash":  # only what is dirt: nothing brown and dead straight at the very foot
        a = 1 - (1 - a) * np.linspace(0, 1, N)[:, None, None] ** .5
    add(name, "over", a, metres=m)
for kind, rows in (("window", WINDOWS), ("door", DOORS)):
    for name, pic, c in rows:
        a = crop(picture(pic), c)
        v = nd.gaussian_filter(a.max(-1), 1.2)
        colour = nd.gaussian_filter(a.max(-1) - a.min(-1), 1.5)
        clear = (v < .30) & (colour < .10)
        if name == "w_shutter_dark":  # dark, but no glass
            y = np.linspace(0, 1, N)[:, None]
            clear &= (y > .80) & (y < .95)
        if name == "w_blinds":
            clear[:] = False
        if name == "w_brown":
            x, y = np.meshgrid(np.linspace(0, 1, N), np.linspace(0, 1, N))
            clear = (x > .12) & (x < .88) & (y > .22) & (y < .90)
        lab, n = nd.label(nd.binary_opening(clear, iterations=3))
        if n:
            size = nd.sum(lab > 0, lab, range(1, n + 1))
            clear = np.isin(lab, 1 + np.flatnonzero(size > 500))
        cloth = {"w_wide_net": (.05, .95, .06, .93), "w_plants": (.06, .47, .08, .92), "w_blinds": (.06, .94, .1, .9), "w_drapes": (.07, .93, .06, .75), "w_band": (.02, .98, .08, .92),
                 "w_kitchen": (.16, .86, .1, .88), "w_half_shade": (.05, .95, .02, .3)}.get(name)
        alpha = np.ones((N, N))
        if cloth:
            x, y = np.meshgrid(np.linspace(0, 1, N), np.linspace(0, 1, N))
            inside = (x > cloth[0]) & (x < cloth[1]) & (y > cloth[2]) & (y < cloth[3])
            alpha[inside & ((v < .80) | (colour > .06))] = .6
        if kind == "door":  # half clear: ribbed and bar glass, a light behind it shows, the room does not
            clear[:] = False
            for x0, y0, x1, y1 in PANES[name]:
                box = np.zeros((N, N), bool)
                box[int(y0 * N):int(y1 * N), int(x0 * N):int(x1 * N)] = True
                alpha[box & (v < .34)] = .5
        alpha[clear] = .2
        add(name, kind, np.clip(a * .95, 0, .906), nd.gaussian_filter(alpha, .7), aspect=round((c[2] - c[0]) / (c[3] - c[1]), 3))
for name, pic, c, hole in CUTS:
    a, keep = cover(pic)
    k = keep.astype(float)
    if hole:
        x0, y0, x1, y1 = [round(v * 1024) for v in hole]
        k[y0:y1, x0:x1] = 0
    # colour bled outwards, so that no grey rim is drawn
    i = nd.distance_transform_edt(k == 0, return_distances=False, return_indices=True)
    a = a[i[0], i[1]]
    box = tuple(v * 1024 for v in c)
    rgb = np.asarray(Image.fromarray(a.astype("u1")).resize((N, N), Image.LANCZOS, box=box), float) / 255
    al = np.asarray(Image.fromarray((k * 255).astype("u1")).resize((N, N), Image.LANCZOS, box=box), float) / 255
    more = {}
    if hole:
        w, h = c[2] - c[0], c[3] - c[1]
        more["hole"] = [round(v, 4) for v in ((hole[0] - c[0]) / w, (hole[1] - c[1]) / h, (hole[2] - c[0]) / w, (hole[3] - c[1]) / h)]
    # alpha never below 0.2: a canvas forgets the colour of what cannot be seen
    add(name, "cut", np.clip(rgb * .95, 0, .906), .2 + .8 * al, aspect=round((c[2] - c[0]) / (c[3] - c[1]), 3), **more)

# a plain painted band with a sill, drawn here: the most common one of all
x, y = np.meshgrid((np.arange(N) + .5) / N, (np.arange(N) + .5) / N)
plain, sill = (y > .02) & (y < .93) & (x > .03) & (x < .97), (y >= .90) & (y < .985)
hole = (x > .12) & (x < .88) & (y > .09) & (y < .90)
light = np.where(sill, .60, .74) + np.where(sill & (y > .965), -.18, 0) + np.random.default_rng(1).normal(0, .012, (N, N))
add("c_plain", "cut", srgb(light[..., None] * np.array([1, .98, .93])), .2 + .8 * nd.gaussian_filter(((plain | sill) & ~hole).astype(float), .6), aspect=.94, hole=[.12, .09, .88, .90])

rows = -(-len(stack) // 2)
sheet = np.zeros((rows * N, 2 * N, 4))
for i, s in enumerate(stack):
    sheet[i // 2 * N:(i // 2 + 1) * N, i % 2 * N:(i % 2 + 1) * N] = s
OUT.mkdir(parents=True, exist_ok=True)
Image.fromarray(np.round(np.clip(sheet, 0, 1) * 255).astype("u1"), "RGBA").save(OUT / "fronts.webp", quality=84, alpha_quality=90, method=6, exact=True)
(OUT / "fronts.json").write_text(json.dumps({"size": N, "wallMean": MEAN, "layers": layers}, separators=(",", ":")).replace('{"name"', '\n{"name"') + "\n")
print(len(stack), "layers", (OUT / "fronts.webp").stat().st_size // 1024, "KB; on the graphics chip with mip levels", round(len(stack) * N * N * 4 * 4 / 3 / 1e6, 1), "MB")
if len(sys.argv) > 3:
    s = 256
    n = 8
    im = Image.new("RGB", (n * s, -(-len(stack) // n) * s))
    for i, q in enumerate(stack):
        t = np.clip(q, 0, 1)
        k = t[..., 3:]
        im.paste(Image.fromarray((np.clip(t[..., :3] * k + np.array([1, 0, 1]) * (1 - k), 0, 1) * 255).astype("u1")).resize((s, s)), (i % n * s, i // n * s))
    im.save(sys.argv[3], quality=88)
