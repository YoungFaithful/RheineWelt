# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11", "numpy>=2", "scipy>=1.14"]
# ///
"""Makes the pictures of the model trees: bark (colour + normal) and sheets of twigs, bare and in leaf.

  uv run tools/assets/trees/pictures.py <folder with leaf_twig_*.png ...> <folder with p_bark_*.png> [out]

The sources are generated pictures (CREDITS.md). A sheet has 4 x 2 tiles; every tile is one spray that grows up from the
middle of its lower edge. Tiles 0-4: a spray of about a metre for near trees. Tiles 5-7: a whole bough for the far levels.
Colour sheets hold their own small levels (level 0 left, the rest stacked at its right side): each level keeps the share of
the picture that is covered, so far crowns do not thin out.
"""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

LEAVES, BARK = Path(sys.argv[1]), Path(sys.argv[2])
OUT = Path(sys.argv[3] if len(sys.argv) > 3 else Path(__file__).parents[3] / 'public/vegetation/trees')
(OUT / 'textures').mkdir(parents=True, exist_ok=True)
T = 512
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)


def cut(name: str, hangs=False) -> Image.Image:
    """The twig alone, base in the middle of the lower edge, pointing up, no magenta left in it."""
    a = np.asarray(Image.open(LEAVES / f'{name}.png').convert('RGB'), float) / 255
    h, w, _ = a.shape
    # the background is a soft gradient: fit a plane of colour through the border and measure the distance from it
    yy, xx = np.mgrid[0:h, 0:w] / h
    m = np.ones((h, w), bool); m[24:-24, 24:-24] = False
    m &= (a[..., 0] - a[..., 1]) > 0.35
    B = np.stack([np.ones_like(xx), xx, yy, xx * yy, xx**2, yy**2], -1)
    bg = np.stack([B @ np.linalg.lstsq(B[m], a[..., k][m], rcond=None)[0] for k in range(3)], -1)
    # magenta = red and blue above green; what the twig has of it, relative to the background, is background
    mag = np.minimum(a[..., 0], a[..., 2] * (bg[..., 0] / bg[..., 2])) - a[..., 1]
    share = np.clip(mag / np.maximum(bg[..., 0] - bg[..., 1], 0.1), 0, 1)
    # a soft shadow on the background is still magenta, only darker: compare hue, not brightness
    sat = mag / np.maximum(a.max(-1), 0.05) / np.maximum((bg[..., 0] - bg[..., 1]) / bg[..., 0], 0.1)
    alpha = 1 - np.clip(np.maximum(share, sat * 1.12 - 0.02), 0, 1)
    alpha = np.clip((alpha - 0.25) / 0.6, 0, 1)
    # un-mix the background, then take the last of the pink out
    al = np.maximum(alpha, 0.15)[..., None]
    c = np.clip((a - bg * (1 - al)) / al, 0, 1)
    c[..., 0] = np.minimum(c[..., 0], np.maximum(c[..., 1] * 1.42, c[..., 2]))
    c[..., 2] = np.minimum(c[..., 2], c[..., 1] * 1.02)
    lab, n = nd.label(alpha > 0.3)
    size = nd.sum(alpha > 0.3, lab, range(1, n + 1))
    alpha = alpha * nd.binary_dilation(lab == 1 + int(np.argmax(size)), iterations=2)
    # colour of the inside spreads under the soft edge
    c = spread(c, alpha > 0.85)
    im = Image.fromarray((np.dstack([c, alpha]) * 255).astype('uint8'), 'RGBA')
    if hangs:
        im = im.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    ys, xs = np.nonzero(np.asarray(im)[..., 3] > 128)
    i = int(np.argmax(ys)); base = np.array([np.median(xs[ys > ys[i] - 6]), ys[i]])
    far = int(np.argmax(np.hypot(xs - base[0], ys - base[1]))); tip = np.array([xs[far], ys[far]])
    turn = math.degrees(math.atan2(tip[0] - base[0], base[1] - tip[1]))
    pad = Image.new('RGBA', (3 * w, 3 * h)); pad.paste(im, (int(1.5 * w - base[0]), int(1.5 * h - base[1])))
    pad = pad.rotate(turn, Image.Resampling.BICUBIC)
    n = int(np.hypot(*(tip - base))) + 8
    half = int(n * 0.62)
    return pad.crop((int(1.5 * w) - half, int(1.5 * h) - n, int(1.5 * w) + half, int(1.5 * h) + 4))


def spread(c, solid):
    i = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    return c[i[0], i[1]]


small: dict = {}


def scaled(c: Image.Image, length: float, turn: float, flip: bool, light: float, warm: float) -> tuple[Image.Image, tuple[float, float]]:
    """The twig at a length in pixels and an angle; returns where its base is in the picture."""
    # from a copy that is already small: quicker, and nothing is skipped when it shrinks
    steps = small.setdefault(id(c), [c])
    while steps[-1].height > 60 and len(steps) < 5: steps.append(steps[-1].convert('RGBa').resize((steps[-1].width // 2, steps[-1].height // 2), Image.Resampling.BOX).convert('RGBA'))
    c = [x for x in steps if x.height >= min(length, c.height)][-1] if length < c.height else c
    k = length / c.height
    # premultiplied, or the rim takes colour from nothing
    a = np.asarray(c, 'float32') / 255
    a = a.copy(); a[..., :3] = np.clip(a[..., :3] * light * np.array([1 + warm, 1, 1 - warm]), 0, 1) * a[..., 3:]
    ch = [Image.fromarray(a[..., i]) for i in range(4)]
    if flip:
        ch = [x.transpose(Image.Transpose.FLIP_LEFT_RIGHT) for x in ch]
    size = (max(2, round(c.width * k)), max(2, round(c.height * k)))
    ch = [x.resize(size, Image.Resampling.BICUBIC) for x in ch]
    big = 2 * int(math.hypot(size[0] / 2, size[1])) + 4
    out = []
    for x in ch:
        p = Image.new('F', (big, big)); p.paste(x, ((big - size[0]) // 2, big // 2 - size[1])); out.append(np.asarray(p.rotate(-math.degrees(turn), Image.Resampling.BICUBIC)))
    return np.clip(np.dstack(out), 0, 1), (big / 2, big / 2)


class Tile:
    """Colour (premultiplied), cover and a tilt per spray; drawn at twice the size."""
    N = T * 2

    def __init__(self):
        self.c = np.zeros((self.N, self.N, 4), 'float32'); self.n = np.zeros((self.N, self.N, 2), 'float32')

    def put(self, im, base, x, y, tilt=(0, 0)):
        x0, y0 = round(x - base[0]), round(y - base[1]); h, w = im.shape[:2]
        X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(self.N, x0 + w), min(self.N, y0 + h)
        if X1 <= X0 or Y1 <= Y0: return
        s = im[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0]; d = self.c[Y0:Y1, X0:X1]
        d[:] = s + d * (1 - s[..., 3:])
        n = self.n[Y0:Y1, X0:X1]; n[:] = np.array(tilt) * s[..., 3:] + n * (1 - s[..., 3:])

    def stem(self, pts, widths, colour):
        im = Image.new('L', (self.N, self.N)); g = ImageDraw.Draw(im)
        for (a, b, w) in zip(pts, pts[1:], widths):
            g.line([tuple(a), tuple(b)], fill=255, width=max(1, round(w)))
            r = w / 2; g.ellipse([b[0] - r, b[1] - r, b[0] + r, b[1] + r], fill=255)
        a = nd.gaussian_filter(np.asarray(im, 'float32') / 255, 0.6)
        grain = nd.gaussian_filter(np.random.default_rng(5).random((self.N, self.N)), 1.2); grain = 0.85 + (grain - 0.5) * 2.2
        shade = nd.gaussian_filter(a, 2.0); shade = 0.72 + 0.4 * shade
        s = np.dstack([np.clip(np.array(colour)[None, None] * (grain * shade)[..., None], 0, 1) * a[..., None], a]).astype('float32')
        self.c = s + self.c * (1 - a[..., None])


def spray(R, twigs, st, big: bool) -> Tile:
    """A stem with side shoots that carry the pictured twigs. `st`: angle, crooked, thick, wood colour, step, hang."""
    t = Tile(); N = t.N
    metres = 3.0 if big else 1.15          # what a tile shows
    px = N / metres
    jobs = []

    def limb(x, y, a, length, w, order):
        steps = max(4, int(length / (0.05 * px)))
        pts, ws, x0, y0 = [(x, y)], [], x, y
        side = 1 if R.random() < 0.5 else -1
        gap = st['step'] * px * (1.0 if order == 0 else 0.8); due = gap * (0.9 if order == 0 else 0.5)
        own = a
        for i in range(steps):
            q = (i + 1) / steps
            a += R.normal(0, st['crooked']) + (own - a) * 0.12
            x += math.sin(a) * length / steps; y -= math.cos(a) * length / steps
            pts.append((x, y)); ws.append(max(1.6, w * (1 - 0.8 * q)))
            due -= length / steps
            if due <= 0 and q < 0.97:
                due = gap * R.uniform(0.7, 1.3)
                side = -side
                ang = a + side * st['angle'] * R.uniform(0.75, 1.25)
                reach = math.sin(math.pi * min(1, 0.22 + 0.74 * q)) ** 0.8
                if big and order == 0:
                    limb(x, y, ang, length * 0.52 * reach * R.uniform(0.75, 1.15), w * 0.5, 1)
                else:
                    jobs.append((x, y, ang, st['twig'] * px * R.uniform(0.7, 1.15) * (0.6 + 0.4 * reach)))
        jobs.append((x, y, a, st['twig'] * px * R.uniform(0.8, 1.0)))
        return_pts.append((pts, ws))

    return_pts = []
    limb(N / 2, N, R.normal(0, 0.05), N * (0.8 if big else 0.72 if not st['solid'] else 0.6), st['thick'] * px * (2.2 if big else 1), 0)
    R.shuffle(jobs)
    m = 6
    for k, (x, y, a, l) in enumerate(jobs):
        depth = k / max(1, len(jobs) - 1)  # those at the back are darker
        im, base = scaled(twigs[int(R.integers(len(twigs)))], l, a, R.random() < 0.5, (0.72 + 0.28 * depth) * R.uniform(0.93, 1.07), R.normal(0, 0.03))
        t.put(im, base, x, y, (R.normal(0, 0.3), R.normal(0, 0.3)))
    for pts, ws in return_pts:
        t.stem(pts, ws, st['wood'])
    # nothing may touch the rim, or neighbours bleed into each other
    yy, xx = np.mgrid[0:N, 0:N]
    t.c *= np.clip(np.minimum(np.minimum(xx, N - 1 - xx), yy) / m, 0, 1)[..., None]
    return t


def level_cover(a, cutoff=0.4): return float((a > cutoff).mean())


def sheet(name: str, twigs, st, seed: int, light=1.0, target=None):
    R = np.random.default_rng(seed)
    C = np.zeros((2 * T, 4 * T, 4)); NM = np.zeros((2 * T, 4 * T, 2))
    for i in range(8):
        t = spray(R, twigs, st, i >= 5)
        c = t.c.reshape(T, 2, T, 2, 4).mean((1, 3)); n = t.n.reshape(T, 2, T, 2, 2).mean((1, 3))
        y, x = (i // 4) * T, (i % 4) * T
        C[y:y + T, x:x + T] = c; NM[y:y + T, x:x + T] = n
    a = C[..., 3]; rgb = np.where(a[..., None] > 0.02, C[..., :3] / np.maximum(a[..., None], 0.02), 0)
    if target is not None:  # brightness of the material, linear
        L = lin(rgb) @ np.array([0.2126, 0.7152, 0.0722]); mean = float((L * a).sum() / a.sum())
        rgb = srgb(np.clip(lin(np.clip(rgb, 0, 1)) * target / mean, 0, 0.8)); print(f'{name}: mean {mean:.3f} -> {target}')
    rgb = spread(np.clip(rgb, 0, 1), a > 0.5)
    # small levels
    strip = np.zeros((2 * T, 6 * T, 4)); W = 4 * T
    lv, la, x, y = rgb * a[..., None], a, W, 0
    whole = level_cover(a)
    strip[:, :W, :3] = rgb; strip[:, :W, 3] = a
    cov = [round(whole, 3)]
    while lv.shape[0] > 1:
        lv = lv.reshape(lv.shape[0] // 2, 2, lv.shape[1] // 2, 2, 3).mean((1, 3)); la = la.reshape(la.shape[0] // 2, 2, la.shape[1] // 2, 2).mean((1, 3))
        h, w = la.shape
        col = np.where(la[..., None] > 1e-3, lv / np.maximum(la[..., None], 1e-3), rgb[a > 0.5].mean(0))
        if h > 4: col = spread(col, la > min(0.05, la.max() * 0.5))
        out = la
        if st['solid']:  # leaves are cut out at 0.4: raise the alpha until as much is left as in the first level
            lo, hi = 0.5, 12.0
            for _ in range(16):
                m = (lo + hi) / 2; lo, hi = (m, hi) if level_cover(la * m) < whole else (lo, m)
            out = np.clip(la * hi, 0, 1)
        strip[y:y + h, x:x + w, :3] = col; strip[y:y + h, x:x + w, 3] = out
        cov.append(round(level_cover(out) if st['solid'] else float(out.mean()), 3)); y += h
    Image.fromarray((np.clip(strip, 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA').save(OUT / f'textures/{name}.webp', quality=86, alpha_quality=95, exact=True, method=5)
    if st['solid']:  # relief: tilt of each twig and the fine relief of the leaves
        L = nd.gaussian_filter(rgb.mean(-1), 1.0); gy, gx = np.gradient(L)
        nx, ny = NM[..., 0] - gx * 5, NM[..., 1] + gy * 5
        n = np.dstack([nx, ny, np.ones_like(nx)]); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        n = n.reshape(T, 2, 2 * T, 2, 3).mean((1, 3))
        Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype('uint8')).save(OUT / f'textures/{name}_n.webp', quality=84, method=5)
    else:  # a coarse sheet for the shadows: there twigs are cut out, and averaged cover would cast all or nothing
        R = np.random.default_rng(3); la = a.reshape(T, 2, 2 * T, 2).mean((1, 3)); cut = np.zeros((T, 3 * T, 4)); cut[..., :3] = 0.3; x, y = 0, 0; whole = float(a.mean())
        while la.shape[0] >= 1:
            h, w = la.shape; g = la * R.uniform(0.45, 1.55, la.shape); lo, hi = 0.2, 40.0
            for _ in range(18):
                m = (lo + hi) / 2; lo, hi = (m, hi) if level_cover(g * m, 0.45) < whole else (lo, m)
            cut[y:y + h, x:x + w, 3] = np.clip(g * hi, 0, 1); y, x = (0, 2 * T) if x == 0 else (y + h, x)
            if h == 1: break
            la = la.reshape(h // 2, 2, w // 2, 2).mean((1, 3))
        Image.fromarray((cut * 255 + 0.5).astype('uint8'), 'RGBA').save(OUT / f'textures/{name}_cut.webp', quality=50, alpha_quality=90, exact=True, method=4)
    near = a[:T].mean(), a[T:, T:].mean()
    print(name, 'cover near/bough %.3f %.3f' % near, 'levels', cov)


def bark(name: str, src: str, target: float, tint=(1, 1, 1), turn=False, relief=3.0, contrast=1.0, zoom=1.0):
    a = np.asarray(Image.open(BARK / f'p_bark_{src}.png').convert('RGB'), float) / 255
    if turn: a = np.rot90(a).copy()
    N = 1024
    if zoom != 1.0:
        k = int(a.shape[0] / zoom); a = np.asarray(Image.fromarray((a[:k, :k] * 255).astype('uint8')).resize((N, N), Image.Resampling.LANCZOS), float) / 255
    a = lin(a)
    # no light in the picture: slow brightness goes, the grain stays
    L = a.mean(-1); slow = nd.gaussian_filter(L, 90, mode='reflect'); a = a * (L.mean() / slow)[..., None]
    # joins to itself: the picture shifted by half fades in towards the rim
    for ax in (0, 1):
        s = np.roll(a, N // 2, ax); d = np.abs(np.arange(N) - N / 2 + 0.5) / (N / 2)
        w = np.clip((d - 0.72) / 0.24, 0, 1); w = w * w * (3 - 2 * w)
        w = w[:, None, None] if ax == 0 else w[None, :, None]
        a = a * (1 - w) + s * w
    m = a.mean((0, 1)); a = np.clip(m * (np.clip(a, 1e-4, None) / m) ** contrast, 0, 1) * np.array(tint)
    a *= target / float((a @ np.array([0.2126, 0.7152, 0.0722])).mean())
    a = np.clip(a, 0.012, 0.8)
    H = nd.gaussian_filter(np.log(a.mean(-1)), 1.3, mode='wrap')
    gx = np.roll(H, -1, 1) - np.roll(H, 1, 1); gy = np.roll(H, -1, 0) - np.roll(H, 1, 0)
    n = np.dstack([-gx * relief, gy * relief, np.ones_like(H)]); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    n = n.reshape(512, 2, 512, 2, 3).mean((1, 3))
    Image.fromarray((srgb(a) * 255 + 0.5).astype('uint8')).save(OUT / f'textures/bark_{name}.webp', quality=84, method=5)
    Image.fromarray(((n * 0.5 + 0.5) * 255 + 0.5).astype('uint8')).save(OUT / f'textures/bark_{name}_n.webp', quality=82, method=5)
    print('bark', name, 'mean', round(float((a @ np.array([0.2126, 0.7152, 0.0722])).mean()), 3))


only = set(sys.argv[4].split(',')) if len(sys.argv) > 4 else None
want = lambda k: only is None or k in only
# reflectance (linear mean) of each bark; a wet winter trunk is darker, the weather of the game sees to that
for k, a in {
    'lime': ('lime', 0.13, (1.0, 0.97, 0.9), False, 2.2, 1.35), 'maple': ('lime', 0.12, (1.06, 0.98, 0.86), False, 2.6, 1.7, 1.5),
    'oak': ('oak', 0.12, (1.02, 0.98, 0.9), False, 1.6, 0.85), 'chestnut': ('oak', 0.115, (1.1, 0.96, 0.84), False, 1.2, 0.6, 1.4),
    'plane': ('plane', 0.26, (1, 1, 1), False, 0.8, 0.9), 'beech': ('beech', 0.2, (1, 1, 0.97), False, 0.8, 0.8), 'birch': ('birch', 0.5, (1, 0.98, 0.94), True, 0.8, 1.0),
}.items():
    if want('bark'): bark(k, *a)
ST = dict(angle=0.75, crooked=0.05, thick=0.011, wood=(0.36, 0.31, 0.27), step=0.07, twig=0.36, solid=True)
for k, (src, light, extra) in {
    'lime': ('leaf_twig_linden', 0.075, dict(twig=0.4)), 'maple': ('leaf_twig_maple', 0.07, dict(twig=0.42)), 'oak': ('leaf_twig_oak', 0.07, dict(twig=0.34, crooked=0.09)),
    'plane': ('leaf_twig_plane', 0.08, dict(twig=0.46)), 'chestnut': ('leaf_twig_chestnut', 0.06, dict(twig=0.5, step=0.1)), 'birch': ('leaf_twig_birch', 0.085, dict(twig=0.36, angle=0.4, step=0.055, thick=0.006, wood=(0.25, 0.17, 0.14))),
    'beech': ('leaf_twig_autumn_mixed', 0.065, dict(twig=0.34)),
}.items():
    if not want(k): continue
    c = cut(src, hangs=k == 'birch')
    if k == 'beech':  # the picture shows autumn leaves; in summer the same leaves are green
        a = np.asarray(c, float) / 255; l = a[..., :3] @ np.array([0.35, 0.5, 0.15]); leaf = nd.gaussian_filter(((a[..., 0] - a[..., 2]) > 0.22).astype(float), 1)[..., None]
        a[..., :3] = np.clip(a[..., :3] * (1 - leaf) + leaf * l[..., None] * np.array([0.66, 0.92, 0.36]), 0, 1); c = Image.fromarray((a * 255).astype('uint8'), 'RGBA')
    sheet(f'leaf_{k}', [c], {**ST, **extra}, 11, target=light)
for k, (src, light, extra) in {
    'fine': ('twig_winter_bare_fine', 0.075, dict(twig=0.42, step=0.095, angle=0.7, thick=0.009)),
    'strong': ('twig_winter_bare_fine', 0.075, dict(twig=0.36, step=0.13, angle=0.95, thick=0.014, crooked=0.13)),
    'birch': ('twig_winter_bare_birch', 0.06, dict(twig=0.44, step=0.075, angle=0.38, thick=0.005, wood=(0.27, 0.19, 0.17))),
}.items():
    if want(k): sheet(f'twig_{k}', [cut(src, hangs=k == 'birch')], {**ST, 'solid': False, **extra}, 5, target=light)
