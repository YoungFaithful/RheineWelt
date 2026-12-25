# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Atlas textures of the street-furniture kit: kit_color / kit_orm / kit_normal (opaque),
cutout (alpha-tested wire mesh, wheels, covers) and road-marking decals.
Surfaces are generated here, except wood, brick, concrete and render, which are cut from
CC0 Poly Haven textures (see CREDITS.txt).
usage: uv run textures.py --src <folder with the Poly Haven jpgs> --out <street/textures>"""
import argparse, json, pathlib, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from cells import CELLS, CUT, DECALS, SIZE

sys.path.append(str(pathlib.Path(__file__).resolve().parents[2]))
from game_paths import GAME_DATA  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--src", required=True); ap.add_argument("--out", required=True)
a = ap.parse_args()
SRC = pathlib.Path(a.src); CAND = GAME_DATA / "assets-candidates"
OUT = pathlib.Path(a.out); OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7)

def noise(h, w, sx, sy=None, seed=0):
    """tileable smooth noise, 0..1"""
    r = np.random.default_rng(seed).standard_normal((h, w))
    n = nd.gaussian_filter(r, (sy or sx, sx), mode="wrap")
    lo, hi = np.percentile(n, [1, 99]); return np.clip((n - lo) / (hi - lo), 0, 1)
def fbm(h, w, s, seed=0, o=4):
    t = 0; k = 0
    for i in range(o):
        t = t + noise(h, w, max(s / 2**i, .4), seed=seed + i) * .55**i; k += .55**i
    return t / k
def load(p, size=None, mode="RGB"):
    im = Image.open(p).convert(mode)
    if size: im = im.resize(size, Image.LANCZOS)
    return np.asarray(im, np.float32) / 255

col = np.full((SIZE, SIZE, 3), .8, np.float32)
rough = np.full((SIZE, SIZE), .7, np.float32); metal = np.zeros((SIZE, SIZE), np.float32)
hgt = np.zeros((SIZE, SIZE), np.float32)      # height in texels
def put(name, c, r, m, h):
    x, y, w, hh = CELLS[name]; s = np.s_[y:y + hh, x:x + w]
    col[s] = c if np.ndim(c) == 3 else np.repeat(np.asarray(c)[..., None], 3, 2)
    rough[s] = r; metal[s] = m; hgt[s] = h
def dims(n): return CELLS[n][3], CELLS[n][2]

# painted steel: nearly white (tinted per vertex), rain streaks, small chips showing primer and rust
h, w = dims("paint")
streak = noise(h, w, 1.6, 40, 1); cloud = fbm(h, w, 34, 5)
chip = fbm(h, w, 5, 11) ; chips = np.clip((chip - .80) * 22, 0, 1)
v = .90 + .10 * (cloud - .5) - .10 * np.clip(streak - .55, 0, 1) + .03 * (noise(h, w, .6, seed=3) - .5)
c = np.repeat(v[..., None], 3, 2); rust = np.array([.52, .34, .24]) * (.8 + .4 * noise(h, w, 1, seed=9))[..., None]
c = c * (1 - chips[..., None]) + rust * chips[..., None]
put("paint", c, .46 + .22 * cloud + .3 * chips, 0, -1.2 * chips + .35 * noise(h, w, 1.2, seed=21))
# galvanised steel: spangles
h, w = dims("galv")
pts = rng.random((420, 2)) * [h, w]; tone = rng.random(420)
yy, xx = np.mgrid[0:h, 0:w]; best = np.full((h, w), 1e9); t = np.zeros((h, w))
for (py, px), tt in zip(pts, tone):
    dy = np.minimum(abs(yy - py), h - abs(yy - py)); dx = np.minimum(abs(xx - px), w - abs(xx - px))
    d = dy * dy + dx * dx; m = d < best; best[m] = d[m]; t[m] = tt
white = np.clip(fbm(h, w, 22, 31) - .58, 0, 1) * 1.2
v = .70 + .07 * (t - .5) + .10 * white - .09 * noise(h, w, 2, 30, 32)
put("galv", np.stack([v, v * 1.005, v * 1.015], 2), .46 + .12 * t + .3 * white, .30 - .2 * np.clip(white * 2, 0, 1), .15 * t)
# cast iron under many coats of paint
h, w = dims("iron")
b = fbm(h, w, 3, 41, 3); cl = fbm(h, w, 30, 44); ch = np.clip((fbm(h, w, 6, 47) - .80) * 16, 0, 1)
v = .84 + .16 * (b - .5) + .14 * (cl - .5)
c = np.repeat(v[..., None], 3, 2); c = c * (1 - ch[..., None]) + np.array([.42, .29, .22]) * ch[..., None]
put("iron", c, .50 + .2 * cl + .25 * ch, 0, 1.6 * b - 1.2 * ch)
# brushed stainless
h, w = dims("steel")
v = .62 + .08 * (noise(h, w, 40, .5, 51) - .5) + .06 * (fbm(h, w, 40, 52) - .5) - .10 * np.clip(fbm(h, w, 7, 54) - .7, 0, 1)
put("steel", np.stack([v, v, v * 1.01], 2), .34 + .22 * fbm(h, w, 25, 53), .60, .12 * noise(h, w, 40, .5, 51))
# plastic
h, w = dims("plastic")
s = fbm(h, w, 28, 61); scr = np.zeros((h, w)); im = Image.new("L", (w, h)); d = ImageDraw.Draw(im)
for _ in range(90):
    x, y = rng.random(2) * [w, h]; an = rng.normal(1.57, .7); L = rng.uniform(6, 46)
    d.line([x, y, x + np.cos(an) * L, y + np.sin(an) * L], fill=int(rng.uniform(40, 160)))
scr = np.asarray(im, np.float32) / 255
v = .84 + .12 * (s - .5) + .12 * scr - .08 * noise(h, w, 2, 30, 66)
put("plastic", v, .50 + .2 * s + .2 * scr, 0, .3 * noise(h, w, .8, seed=65))
h, w = dims("rubber"); put("rubber", .85 + .15 * (fbm(h, w, 10, 71) - .5), .88, 0, .5 * noise(h, w, .8, seed=72))
h, w = dims("flat"); put("flat", .95 + .05 * (fbm(h, w, 20, 73) - .5), .5, 0, 0)
h, w = dims("granite")
g = .5 * noise(h, w, .7, seed=81) + .5 * noise(h, w, 1.6, seed=82)
v = .60 + .34 * (g - .5) + .10 * (fbm(h, w, 30, 83) - .5); v = np.where(noise(h, w, 1.1, seed=84) > .9, v * .55, v)
put("granite", np.stack([v * 1.01, v, v * .97], 2), .82, 0, 1.0 * g)
# photographic CC0 surfaces
def even(img, target, keep=.8):
    lum = img.mean(2, keepdims=True); big = nd.gaussian_filter(lum[..., 0], 60, mode="wrap")[..., None]
    return np.clip(img / big * target * keep + img / img.mean() * target * (1 - keep), 0, 1)
P = lambda n, m, s=None, mode="RGB": load(SRC / f"{n}_{m}_1k.jpg", s, mode)
wd, wa, wh = P("weathered_planks", "diff"), P("weathered_planks", "arm"), P("weathered_planks", "disp", mode="L")
wd, wa, wh = [np.rot90(x) for x in (wd, wa, wh)]      # planks now run along x
x, y, w, h = CELLS["wood"]; rows = [(18 + int(1024 * k / 9.05)) for k in range(9)]
centre = [1024 - r for r in (120, 233, 348, 462)]
for i, cy in enumerate(centre):
    s = np.s_[cy - 32:cy + 32]
    d = wd[s]; lum = d.mean(2, keepdims=True); d = (lum * .55 + d * .45); d = np.clip(.72 * (d / d.mean()) ** .8, 0, 1)
    yy = y + i * 64
    col[yy:yy + 64, x:x + w] = d; rough[yy:yy + 64, x:x + w] = np.clip(wa[s][..., 1] * 1.0 + .1, .55, .95)
    hh = wh[s]; hgt[yy:yy + 64, x:x + w] = (hh - nd.gaussian_filter(hh, 8)) * 14
B = CAND / "tex-brick-red"
bd, ba, bh = [load(B / f"red_brick_{m}_1k.jpg", (512, 512), md) for m, md in (("diff", "RGB"), ("arm", "RGB"), ("disp", "L"))]
bd = bd * .72 + bd.mean(2, keepdims=True) * .28      # calmer, older brick
put("brick", np.clip(bd[:256] * .92, 0, 1), ba[:256, :, 1], 0, bh[:256] * 7)
c2 = P("concrete_wall_001", "diff", (768, 768)); y0 = 768 * 200 // 1024
crop = np.concatenate([c2[395:600, 0:256], c2[395:446, 256:512]], 0)[:256]
crop = np.repeat((crop.mean(2) / crop.mean())[..., None], 3, 2)
g = fbm(256, 256, 20, 91); pores = np.clip((fbm(256, 256, 2.2, 95, 2) - .82) * 14, 0, 1)
v = np.clip(.66 * crop + .16 * (g[..., None] - .5) - .28 * pores[..., None], 0, 1) * [1.01, 1, .965]
put("concrete", v, .86, 0, .9 * noise(256, 256, 1, seed=92) - 2 * pores)
R = CAND / "tex-render-white"; f = sorted(R.glob("*diff_1k.jpg"))[0]; rd = load(f, (256, 256)); rl = rd.mean(2)
v = .80 * (rl / rl.mean())**.8; put("render", np.clip(np.stack([v * 1.01, v, v * .97], 2), 0, 1), .92, 0, 1.6 * noise(256, 256, .9, seed=93))

def save(arr, name, **k):
    Image.fromarray((np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8)).save(OUT / name, **k)
nx = np.zeros_like(hgt); ny = np.zeros_like(hgt)      # per cell, so that no edge appears between cells
ao = np.ones_like(hgt)
for x, y, w, hh in CELLS.values():
    s = np.s_[y:y + hh, x:x + w]; H = hgt[s]
    nx[s] = nd.sobel(H, 1, mode="nearest") / 8; ny[s] = nd.sobel(H, 0, mode="nearest") / 8
    ao[s] = np.clip(1 + (H - nd.gaussian_filter(H, 4)) * .10, .6, 1)
n = np.stack([-nx, ny, np.ones_like(nx)], 2); n /= np.linalg.norm(n, axis=2, keepdims=True)
save(col, "kit_color.jpg", quality=90); save(np.stack([ao, rough, metal], 2), "kit_orm.jpg", quality=90)
save(n * .5 + .5, "kit_normal.jpg", quality=92)

# ---------------------------------------------------------------- cutout atlas, drawn 4x and reduced
K = 4; S = SIZE
im = Image.new("RGBA", (S * K, S * K), (110, 112, 114, 0)); d = ImageDraw.Draw(im)
def box(n): return [v * K for v in CUT[n]]
def solid(n, rgb):                                    # colour under the alpha, against pale fringes
    x, y, w, h = box(n); d.rectangle([x, y, x + w - 1, y + h - 1], fill=(*rgb, 0))
# wire mesh, tile = 0.4 m, 50 mm diamonds
x, y, w, h = box("mesh"); solid("mesh", (128, 131, 130))
t = Image.new("RGBA", (w, h), (128, 131, 130, 0)); td = ImageDraw.Draw(t); n = 8
for i in range(-n, 2 * n + 1):
    p = i * w / n
    td.line([p, 0, p + w, h], fill=(150, 153, 152, 255), width=int(1.7 * K)); td.line([p + w, 0, p, h], fill=(118, 121, 120, 255), width=int(1.7 * K))
im.paste(t, (x, y))
# spoked wheel (alpha), tyre and rim are geometry
x, y, w, h = box("spokes"); solid("spokes", (170, 172, 174)); cx, cy, r = x + w / 2, y + h / 2, w / 2 - 2 * K
for i in range(36):
    a0 = i * 2 * np.pi / 36; off = .34 * (1 if i % 2 else -1) * (1 if (i // 2) % 2 else -1)
    hub = r * .07
    d.line([cx + np.cos(a0 + off * 4) * hub, cy + np.sin(a0 + off * 4) * hub, cx + np.cos(a0) * r, cy + np.sin(a0) * r], fill=(178, 180, 182, 255), width=int(1.15 * K))
d.ellipse([cx - r * .08, cy - r * .08, cx + r * .08, cy + r * .08], fill=(120, 122, 125, 255))
# grass tufts and weeds, flowers for tubs: painted blade by blade
def blades(n, cnt, lo, hi, cols, spread, wid):
    x, y, w, h = box(n); solid(n, cols[0]); L = Image.new("RGBA", (w, h), (*cols[0], 0)); dd = ImageDraw.Draw(L)
    for _ in range(cnt):
        bx = w / 2 + rng.normal(0, .5) * w * spread; bx = np.clip(bx, w * .06, w * .94); H = h * rng.uniform(lo, hi); lean = rng.normal(0, .35) * H; c = np.array(cols[rng.integers(len(cols))]) * rng.uniform(.75, 1.2); ww = wid * K * rng.uniform(.7, 1.3)
        p = [(bx + lean * t * t, h - H * t) for t in np.linspace(0, 1, 7)]
        dd.polygon([(px - ww * (1 - t), py) for (px, py), t in zip(p, np.linspace(0, 1, 7))] + [(px + ww * (1 - t), py) for (px, py), t in list(zip(p, np.linspace(0, 1, 7)))[::-1]], fill=(*[int(min(v, 255)) for v in c], 255))
    im.paste(L, (x, y)); return x, y, w, h
blades("grass", 130, .35, .95, [(92, 112, 52), (116, 128, 66), (74, 96, 44), (150, 146, 92)], .55, 2.2)
x, y, w, h = blades("weed", 70, .25, .75, [(84, 108, 50), (106, 122, 58)], .30, 3.4)
for _ in range(9): px, py = x + w * rng.uniform(.25, .75), y + h * rng.uniform(.2, .55); q = 5 * K; d.ellipse([px - q, py - q, px + q, py + q], fill=(226, 190, 40, 255))
x, y, w, h = blades("flowers", 230, .45, .95, [(66, 96, 44), (84, 112, 52)], .75, 3.2)
for _ in range(75):
    px, py = x + w * rng.uniform(.06, .94), y + h * rng.uniform(.06, .60); q = rng.uniform(4, 8) * K; c = [(196, 38, 46), (226, 96, 60), (238, 224, 214), (206, 72, 120)][rng.integers(4)]
    for a0 in range(5): qx, qy = px + np.cos(a0 * 1.257) * q * .7, py + np.sin(a0 * 1.257) * q * .7; d.ellipse([qx - q * .6, qy - q * .6, qx + q * .6, qy + q * .6], fill=(*c, 255))
    d.ellipse([px - q * .3, py - q * .3, px + q * .3, py + q * .3], fill=(236, 190, 60, 255))
save(np.asarray(im.resize((S, S), Image.BOX), np.float32) / 255, "cutout.png", optimize=True)

# ---------------------------------------------------------------- decals on the ground
im = Image.new("RGBA", (S * K, S * K), (90, 86, 82, 0)); d = ImageDraw.Draw(im)
def box(n): return [v * K for v in DECALS[n]]
def ring(cx, cy, r0, r1, c): d.ellipse([cx - r1, cy - r1, cx + r1, cy + r1], fill=c); d.ellipse([cx - r0, cy - r0, cx + r0, cy + r0], fill=(70, 68, 66, 255))
x, y, w, h = box("manhole"); solid("manhole", (90, 86, 82)); cx, cy, r = x + w / 2, y + h / 2, w / 2 - 3 * K
ring(cx, cy, r * .93, r, (96, 90, 85, 255)); ring(cx, cy, r * .80, r * .915, (112, 104, 97, 255))
d.ellipse([cx - r * .795, cy - r * .795, cx + r * .795, cy + r * .795], fill=(138, 134, 127, 255))
for i in range(16):
    a0 = i * np.pi / 8; px, py = cx + np.cos(a0) * r * .87, cy + np.sin(a0) * r * .87; q = r * .035
    d.ellipse([px - q, py - q, px + q, py + q], fill=(34, 33, 32, 255))
for sx in (-1, 1): d.rounded_rectangle([cx + sx * r * .6 - r * .07, cy - r * .03, cx + sx * r * .6 + r * .07, cy + r * .03], r * .03, fill=(30, 30, 30, 255))
# gully grate 500 x 500
x, y, w, h = box("drain"); solid("drain", (84, 80, 76)); d.rectangle([x + 2 * K, y + 2 * K, x + w - 2 * K, y + h - 2 * K], fill=(98, 92, 86, 255))
for i in range(9):
    for j in (0, 1):
        q = w / 11; x0 = x + w * .10 + j * w * .42; y0 = y + h * .10 + i * h * .8 / 8.6
        d.rounded_rectangle([x0, y0, x0 + w * .38, y0 + h * .045], 2 * K, fill=(16, 16, 16, 255))
# oval hydrant cap, small round valve cap
x, y, w, h = box("hydrant"); solid("hydrant", (80, 76, 73)); m = 3 * K
d.rounded_rectangle([x + m, y + m, x + w - m, y + h - m], (h - 2 * m) / 2, fill=(92, 87, 83, 255)); m = 11 * K
d.rounded_rectangle([x + m, y + m, x + w - m, y + h - m], (h - 2 * m) / 2, outline=(40, 38, 37, 255), width=2 * K, fill=(108, 101, 95, 255))
for i in range(7):
    for j in range(3): q = 3 * K; px = x + w * (.24 + .087 * i); py = y + h * (.36 + .14 * j); d.rectangle([px - q, py - q, px + q, py + q], fill=(82, 77, 73, 255))
x, y, w, h = box("valve"); solid("valve", (80, 76, 73)); m = 3 * K
d.ellipse([x + m, y + m, x + w - m, y + h - m], fill=(94, 89, 85, 255)); m = 11 * K
d.ellipse([x + m, y + m, x + w - m, y + h - m], outline=(38, 36, 35, 255), width=2 * K, fill=(112, 105, 98, 255))
dec = np.asarray(im.resize((S, S), Image.BOX), np.float32) / 255
for nme in ("manhole", "drain", "hydrant", "valve"):
    x, y, w, h = DECALS[nme]; s = np.s_[y:y + h, x:x + w]
    k = .78 + .44 * fbm(h, w, 14, 101); dec[s][..., :3] *= k[..., None]; dec[s][..., :3] += np.array([.05, .025, 0]) * np.clip(fbm(h, w, 9, 111) - .5, 0, 1)[..., None]
def cell(n): x, y, w, h = DECALS[n]; return np.s_[y:y + h, x:x + w], h, w
def edge(h, w, k=.12): yy, xx = np.mgrid[0:h, 0:w]; return np.clip(np.minimum(np.minimum(xx, w - 1 - xx) / (w * k), np.minimum(yy, h - 1 - yy) / (h * k)), 0, 1)
def crack(n, seed, along):
    s, h, w = cell(n); r = np.random.default_rng(seed); i = Image.new("L", (w * 3, h * 3)); dd = ImageDraw.Draw(i)
    def walk(x, y, a, L, ww, depth):
        while L > 0 and 0 <= x < w * 3 and 0 <= y < h * 3:
            st = r.uniform(6, 16); a += r.normal(0, .35); nx_, ny_ = x + np.cos(a) * st, y + np.sin(a) * st; dd.line([x, y, nx_, ny_], fill=255, width=max(1, int(ww * r.uniform(.6, 1.3)))); x, y, L = nx_, ny_, L - st
            a += (along - a) * .12
            if depth and r.random() < .07: walk(x, y, a + r.choice([-1, 1]) * r.uniform(.6, 1.2), L * .3, ww * .6, depth - 1)
    walk(*((w * .1, h * 1.5) if along == 0 else (w * 1.5, h * .1)), along, max(w, h) * 2.9, 4.5, 2)
    a_ = np.asarray(i.resize((w, h), Image.LANCZOS), np.float32) / 255; dec[s] = np.dstack([np.full((h, w, 3), .06), np.clip(a_ * .85 + nd.gaussian_filter(a_, 3) * .5, 0, .9) * edge(h, w, .05)])
crack("crack1", 5, 0.0); crack("crack2", 8, np.pi / 2)
s, h, w = cell("patch"); m_ = Image.new("L", (w, h)); ImageDraw.Draw(m_).polygon([(22, 26), (w * .55, 18), (w - 20, 30), (w - 26, h * .6), (w - 18, h - 24), (w * .4, h - 18), (24, h - 26)], fill=255)
m_ = np.asarray(m_, np.float32) / 255; g_ = noise(h, w, .8, seed=301); seam = np.clip(nd.gaussian_filter(m_, 2) * (1 - nd.gaussian_filter(m_, 2)) * 4.4, 0, 1); v = .17 + .11 * g_ + .03 * fbm(h, w, 30, 303)
dec[s] = np.dstack([np.repeat((v * (1 - seam) + .025 * seam)[..., None], 3, 2), np.maximum(m_ * .93, seam)])
s, h, w = cell("stain"); f_ = fbm(h, w, 26, 311); yy, xx = np.mgrid[0:h, 0:w]; rr = np.hypot(xx - w / 2, yy - h / 2) / (w / 2)
dec[s] = np.dstack([np.full((h, w, 3), .05), np.clip((1 - rr) * 1.4 * f_ * 1.3, 0, .55) * edge(h, w)])
s, h, w = cell("puddle"); dec[s] = np.dstack([np.full((h, w, 3), .10), np.clip((f_ * .9 + .55 - rr * 1.15) * 3, 0, .5) * edge(h, w)])
s, h, w = cell("moss"); f_ = fbm(h, w, 7, 321); yy = np.abs(np.mgrid[0:h, 0:w][0] - h / 2) / (h / 2)
dec[s] = np.dstack([(np.array([.20, .25, .10]) * (.7 + .6 * noise(h, w, .8, seed=325))[..., None]), np.clip((f_ + .25 - yy * 1.1) * 3, 0, .8) * edge(h, w, .06)])
s, h, w = cell("gum"); i = Image.new("L", (w * 4, h * 4)); dd = ImageDraw.Draw(i)
for _ in range(26): px, py = rng.uniform(.05, .95, 2) * w * 4; q = rng.uniform(6, 14); dd.ellipse([px - q, py - q * rng.uniform(.7, 1), px + q, py + q], fill=int(rng.uniform(110, 200)))
dec[s] = np.dstack([np.full((h, w, 3), .13), np.asarray(i.resize((w, h), Image.LANCZOS), np.float32) / 255])
def scatter(n, cnt, fn, base):
    s, h, w = cell(n); i = Image.new("RGBA", (w * 4, h * 4), (*base, 0)); dd = ImageDraw.Draw(i)
    for _ in range(cnt): fn(dd, *(rng.normal(.5, .19, 2).clip(.07, .93) * w * 4), rng.uniform(0, 6.28))
    dec[s] = np.asarray(i.resize((w, h), Image.LANCZOS), np.float32) / 255
def leaf(dd, x, y, a):
    c = [(150, 100, 42), (118, 76, 38), (176, 136, 58), (96, 70, 44), (134, 116, 58)][rng.integers(5)]; L = rng.uniform(20, 36); p = [(x + np.cos(a) * u * L - np.sin(a) * v * L, y + np.sin(a) * u * L + np.cos(a) * v * L) for u, v in ((-1, 0), (-.4, .42), (.3, .36), (1, 0), (.3, -.36), (-.4, -.42))]
    dd.polygon(p, fill=(*c, 255)); dd.line([p[0], p[3]], fill=(70, 50, 30, 255), width=2)
def bit(dd, x, y, a):
    k = rng.integers(4)
    if k == 0: L = 14; dd.line([x, y, x + np.cos(a) * L * 2.2, y + np.sin(a) * L * 2.2], fill=(222, 216, 200, 255), width=9); dd.line([x, y, x + np.cos(a) * 11, y + np.sin(a) * 11], fill=(196, 128, 60, 255), width=9)
    else: L = rng.uniform(24, 58); p = [(x + np.cos(a + t) * L * rng.uniform(.7, 1), y + np.sin(a + t) * L * .7) for t in (0, 1.4, 3.1, 4.5)]; dd.polygon(p, fill=(*[(214, 210, 198), (186, 176, 150), (170, 60, 52)][k - 1], 255)); dd.line([p[0], p[2]], fill=(150, 146, 134, 255), width=3)
scatter("leaves", 75, leaf, (130, 90, 45)); scatter("litter", 13, bit, (200, 195, 180))
save(dec, "decals.png", optimize=True)

# ---------------------------------------------------------------- road markings (white, worn; alpha = paint)
RM = OUT.parent / "markings"; RM.mkdir(exist_ok=True)
def worn(mask, seed, name, wear=.30):
    """mask 0..1 -> white paint with chips, tyre polish and dirt"""
    h, w = mask.shape; e = fbm(h, w, 6, seed, 4); f = noise(h, w, .7, seed=seed + 7); pol = fbm(h, w, 60, seed + 9, 2)
    keep = np.clip((e * .55 + f * .45 + .30 * pol - wear) * 6, 0, 1)
    v = .80 + .10 * (fbm(h, w, 30, seed + 5) - .5) - .10 * f
    save(np.dstack([v, v * .995, v * .96, mask * keep]), name, optimize=True)
worn(np.ones((512, 128), np.float32), 201, "../markings/line.png")          # tiles along v: 4 m x 1 m of paint
worn(np.ones((512, 512), np.float32), 221, "../markings/area.png", .26)     # zebra bars, stop lines, hatching: 2 m x 2 m
def shape(w, h, fn):
    i = Image.new("L", (w * 4, h * 4)); fn(ImageDraw.Draw(i), w * 4, h * 4)
    return np.asarray(i.resize((w, h), Image.LANCZOS), np.float32) / 255
def arrow(kind):
    def f(d, w, h):
        c = w / 2; s = w * .075
        if kind == "straight":
            d.rectangle([c - s, h * .42, c + s, h * .98], fill=255); d.polygon([(c, h * .02), (c - w * .22, h * .44), (c + w * .22, h * .44)], fill=255)
        if kind in ("left", "right"):
            q = -1 if kind == "left" else 1
            d.rectangle([c - s, h * .40, c + s, h * .98], fill=255)
            d.polygon([(c - s * q, h * .46), (c - s * q, h * .40), (c + q * w * .20, h * .24), (c + q * w * .20, h * .33), (c + s * q, h * .50)], fill=255)
            d.polygon([(c + q * w * .46, h * .20), (c + q * w * .16, h * .10), (c + q * w * .16, h * .42)], fill=255)
        if kind == "straightright":
            d.rectangle([c - s, h * .34, c + s, h * .98], fill=255); d.polygon([(c, h * .02), (c - w * .2, h * .36), (c + w * .2, h * .36)], fill=255)
            d.polygon([(c, h * .62), (c, h * .54), (c + w * .24, h * .46), (c + w * .24, h * .53), (c + s, h * .66)], fill=255)
            d.polygon([(c + w * .47, h * .445), (c + w * .21, h * .37), (c + w * .21, h * .62)], fill=255)
    return f
for k, sd in (("straight", 231), ("left", 232), ("right", 233), ("straightright", 234)): worn(shape(256, 1024, arrow(k)), sd, f"../markings/arrow_{k}.png")
def bike(d, w, h):
    lw = int(w * .045); R = w * .19; y = h * .62; a, b = w * .22, w * .78
    for cx in (a, b): d.ellipse([cx - R, y - R * 1.35, cx + R, y + R * 1.35], outline=255, width=lw)
    L = lambda *p: d.line(p, fill=255, width=lw, joint="curve")
    L((a, y), (w * .38, h * .30), (w * .70, h * .30), (w * .48, y), (a, y)); L((w * .48, y), (w * .36, h * .24)); L((w * .28, h * .23), (w * .44, h * .23))
    L((b, y), (w * .67, h * .18), (w * .56, h * .18))
worn(shape(512, 512, bike), 241, "../markings/bicycle.png")
def thirty(d, w, h):
    from PIL import ImageFont
    f = ImageFont.truetype(str(pathlib.Path(__file__).parent / "fonts" / "barlow-semi-condensed-latin-600-normal.woff2"), int(h * .5))
    i = Image.new("L", (w, h // 2)); ImageDraw.Draw(i).text((w / 2, h / 4), "30", fill=255, font=f, anchor="mm")
    d._image.paste(i.crop(i.getbbox()).resize((int(w * .86), int(h * .9))), (int(w * .07), int(h * .05)))
worn(shape(512, 1024, thirty), 251, "../markings/thirty.png")
print("ok", {p.name: p.stat().st_size // 1024 for p in OUT.iterdir()})
