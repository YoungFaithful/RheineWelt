# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "rasterio", "lxml", "mapbox-earcut", "pillow", "pyproj", "DracoPy", "shapely>=2"]
# ///
"""Real wall and roof colours for the LoD2 buildings of one state tile.

    uv run tools/bake/mesh_fetch.py --tile 351_5669        (once)
    uv run tools/bake/facades.py --tile 351_5669 --raw $GAME_RAW

Walls: colours are read from the steep triangles of the NRW 3D mesh that lie on
each LoD2 wall. Roofs: from the aerial photo inside the roof outline. Method,
quality and the file layout are described in docs/research/facades/README.md.
"""
import argparse
import io
import json
import struct
import sys
import time
from pathlib import Path

import DracoPy
import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.features import rasterize
from scipy.ndimage import binary_dilation, distance_transform_edt
from scipy.spatial import cKDTree

from bake import E0, N0, find, read_buildings

sys.path.append(str(Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA  # noqa: E402

CACHE = GAME_DATA / "mesh-cache"
OUT = GAME_DATA / "facades"

STEEP = 0.35  # |vertical part of the unit normal| below this = wall-like (70 degrees or steeper)
AREA_PER_SAMPLE = 0.1  # m2
OUTWARD, INWARD = 1.3, 0.7  # metres a mesh wall may stand before / behind the LoD2 wall (eaves stick out)
FACING = 0.7  # cosine: how well mesh and LoD2 wall must face the same way
LOW, HIGH = 1.0, 0.4  # metres ignored at the foot (hedges, cars) and at the top (gutter)
CLIPPED = 0.965  # a channel above this is burnt out: brightness known, hue lost
MIN_WALL = 25  # usable samples for a wall to speak for itself (2.5 m2)
MIN_BUILDING = 80  # usable samples for a building to be called trustworthy (8 m2)
HAZE_PERCENTILE = 1.0  # the darkest pixels show the blue light scattered by the air, not the wall
SUN_TRUST = 3  # a sunlit pixel counts this much more on top of a shaded one
WALL_LEAN = 150  # with this many pixels a wall's own colour and the building's count equally
WHITE = 0.78  # linear brightness of white wall paint
AZ_BINS = 16
NO_DATA = -1000.0


# ---------------------------------------------------------------- colour
def to_linear(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def luminance(lin):
    return lin @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def is_green(srgb):
    """Leaves, ivy, moss: green clearly above the mean of red and blue."""
    s = srgb.sum(axis=-1) + 1e-6
    return (2 * srgb[..., 1] - srgb[..., 0] - srgb[..., 2]) / s > 0.06


def less_shade(lin, tint):
    """House walls are hardly ever blue; one that still is stands in deeper shade than
    computed. Take away just enough shade (at most 0.7 of the usual) to make it neutral."""
    excess = np.log(lin[2] / lin[0])
    if excess <= 0:
        return lin
    return lin * np.exp(min(excess / (tint[0] - tint[2]), 0.7) * tint)


def less_green(lin):
    """A faint green cast is light thrown back by lawn and trees; a real green paint is stronger."""
    top = max(lin[0], lin[2])
    return np.array([lin[0], top, lin[2]]) if top < lin[1] < 1.15 * top else lin


def in_range(lin):
    """Brighter than white paint is a lighting error: scale down, keep the hue."""
    return lin * min(1.0, 0.85 / lin.max())


def typical(lin):
    """Colour of the plain surface: median of the brighter part, so that windows,
    gutters and shadow edges (dark) do not pull it down."""
    lum = luminance(lin)
    lo, hi = np.percentile(lum, [35, 85])
    return np.median(lin[(lum >= lo) & (lum <= hi)], axis=0)


# ---------------------------------------------------------------- mesh
def load_node(cache, node):
    """Positions in world coordinates (x, y, z), texture coordinates, faces, picture (0..255)."""
    raw = (cache / "nodes" / f"{node['geometry']}.drc").read_bytes()
    m = DracoPy.decode(raw)
    pos = np.array(m.points, np.float64)
    for axis, key in enumerate((b"i3s-scale_x", b"i3s-scale_y")):  # I3S stores x and y squeezed
        at = raw.find(key)
        if at >= 0:
            at += len(key) + 1
            pos[:, axis] *= struct.unpack("<d", raw[at : at + 8])[0]
    pos += node["center"]
    pos = np.column_stack([pos[:, 0] - E0, pos[:, 2], N0 - pos[:, 1]])
    pic = Image.open(io.BytesIO((cache / "nodes" / f"{node['texture']}.jpg").read_bytes())).convert("RGB")
    return pos, np.asarray(m.tex_coord), np.asarray(m.faces).reshape(-1, 3), np.asarray(pic)


class Surface:
    """The mesh seen from above on a regular grid: height and colour of the topmost triangle."""

    def __init__(self, origin, metres, cell=0.5):
        self.origin, self.cell, self.size = np.array(origin), cell, int(metres / cell)
        self.h = np.full(self.size**2, NO_DATA, np.float32)
        self.rgb = np.zeros((self.size**2, 3), np.uint8)

    def cells(self, xz):
        ij = np.floor((xz - self.origin) / self.cell).astype(int)
        return ij[..., 1], ij[..., 0]

    def add(self, points, colours):
        row, col = self.cells(points[:, [0, 2]])
        ok = (row >= 0) & (col >= 0) & (row < self.size) & (col < self.size)
        q, y, c = row[ok] * self.size + col[ok], points[ok, 1], colours[ok]
        o = np.argsort(y)  # later writes win: the highest point of a cell stays
        q, y, c = q[o], y[o], c[o]
        up = y > self.h[q]
        self.h[q[up]], self.rgb[q[up]] = y[up], c[up]

    def finish(self):
        """Fill cells no triangle centre fell into from the nearest filled one."""
        self.h = self.h.reshape(self.size, self.size)
        self.rgb = self.rgb.reshape(self.size, self.size, 3)
        i = tuple(distance_transform_edt(self.h == NO_DATA, return_distances=False, return_indices=True))
        self.h, self.rgb = self.h[i], self.rgb[i]


def wall_samples(cache, nodes, near, surface):
    """Points on steep mesh triangles close to buildings: position, horizontal normal,
    colour (sRGB 0..1). `near` is a 1 m mask with the origin of `surface`, which is filled on the way."""
    rng = np.random.default_rng(1)
    pos_all, nrm_all, col_all = [], [], []

    def look_up(pic, t):
        h, w = pic.shape[:2]
        return pic[np.clip((t[:, 1] * h).astype(int), 0, h - 1), np.clip((t[:, 0] * w).astype(int), 0, w - 1)]

    for node in nodes:
        pos, uv, faces, pic = load_node(cache, node)
        a, b, c = (pos[faces[:, k]] for k in range(3))
        n = np.cross(b - a, c - a)
        area2 = np.linalg.norm(n, axis=1)
        n /= np.maximum(area2, 1e-12)[:, None]
        mid = (a + b + c) / 3
        surface.add(mid, look_up(pic, uv[faces].mean(axis=1)))
        col, row = np.floor(mid[:, [0, 2]] - surface.origin).astype(int).T
        ok = (np.abs(n[:, 1]) < STEEP) & (area2 > 1e-6)
        ok &= (col >= 0) & (row >= 0) & (col < near.shape[1]) & (row < near.shape[0])
        ok[ok] = near[row[ok], col[ok]]
        k = np.flatnonzero(ok)
        # as many samples as the area asks for, the fraction drawn by lot
        want = area2[k] / 2 / AREA_PER_SAMPLE
        k = np.repeat(k, (want + rng.random(len(k))).astype(int))
        if not len(k):
            continue
        r1, r2 = np.sqrt(rng.random(len(k))), rng.random(len(k))
        w = np.column_stack([1 - r1, r1 * (1 - r2), r1 * r2])[:, :, None]
        hn = n[k][:, [0, 2]]
        pos_all.append((pos[faces[k]] * w).sum(axis=1).astype(np.float32))
        nrm_all.append((hn / np.linalg.norm(hn, axis=1, keepdims=True)).astype(np.float32))
        col_all.append(look_up(pic, (uv[faces[k]] * w).sum(axis=1)))
    surface.finish()
    return np.vstack(pos_all), np.vstack(nrm_all), np.vstack(col_all).astype(np.float32) / 255


# ---------------------------------------------------------------- sun and shadow
def sun_vector(az, el):
    """(x, z) direction towards the sun, and its rise per horizontal metre."""
    return np.array([np.sin(np.radians(az)), -np.cos(np.radians(az))]), np.tan(np.radians(el))


def find_sun(surface):
    """Compass direction and height of the sun (degrees): the ones whose computed
    shadows match the dark parts of level ground best. Returns (azimuth, elevation, correlation)."""
    k = int(round(2 / surface.cell))  # 2 m cells are enough here
    h = surface.h[::k, ::k]
    lum = np.log(luminance(to_linear(surface.rgb[::k, ::k] / 255.0)) + 0.01)
    gy, gx = np.gradient(h)
    level = np.hypot(gx, gy) < 0.6
    level[:40], level[-40:], level[:, :40], level[:, -40:] = False, False, False, False
    size = len(h)

    def score(az, el):
        d, rise = sun_vector(az, el)
        dark = np.zeros(h.shape, bool)
        for m in np.arange(2, 80, 2):
            r, c = int(round(d[1] * m / 2)), int(round(d[0] * m / 2))
            dst = slice(max(-r, 0), size - max(r, 0)), slice(max(-c, 0), size - max(c, 0))
            src = slice(max(r, 0), size - max(-r, 0)), slice(max(c, 0), size - max(-c, 0))
            dark[dst] |= h[src] - m * rise > h[dst] + 0.6
        return -np.corrcoef(dark[level], lum[level])[0, 1]

    best = max((score(az, el), az, el) for az in range(90, 280, 10) for el in range(15, 63, 6))
    best = max((score(az, el), az, el) for az in range(best[1] - 8, best[1] + 9, 4) for el in range(best[2] - 4, best[2] + 5, 2))
    return best[1], best[2], best[0]


def in_sun(surface, pos, nrm, az, el):
    """Which wall points the sun reaches: facing it, and nothing in the mesh in between."""
    d, rise = sun_vector(az, el)
    lit = nrm @ d > 0.15
    left = np.flatnonzero(lit)
    top = np.percentile(surface.h, 99.9)
    for m in np.arange(1.5, 90, 0.7):
        y = pos[left, 1] + m * rise
        left = left[y < top]
        if not len(left):
            break
        row, col = surface.cells(pos[left][:, [0, 2]] + m * d)
        ok = (row >= 0) & (col >= 0) & (row < surface.size) & (col < surface.size)
        hit = np.zeros(len(left), bool)
        hit[ok] = surface.h[row[ok], col[ok]] > pos[left[ok], 1] + m * rise + 0.3
        lit[left[hit]] = False
        left = left[~hit]
    return lit


# ---------------------------------------------------------------- walls
class Wall:
    __slots__ = ("n", "o", "t", "length", "y0", "y1", "area", "open", "idx", "paint", "count")

    def __init__(self, rings, normal):
        p = rings[0]
        self.n = np.array([normal[0], normal[2]])
        self.n /= max(np.linalg.norm(self.n), 1e-9)
        self.t = np.array([-self.n[1], self.n[0]])
        s = p[:, [0, 2]] @ self.t
        self.length = s.max() - s.min()
        self.o = p[np.argmin(s)][[0, 2]]
        self.y0, self.y1 = p[:, 1].min(), p[:, 1].max()
        d = p[:, 1]
        self.area = 0.5 * abs(np.dot(s, np.roll(d, 1)) - np.dot(d, np.roll(s, 1)))
        self.open = 1.0  # share of the wall that no neighbouring building covers

    def points(self, out):
        """Points along the wall, `out` metres in front of it."""
        k = max(int(self.length / 0.5), 1)
        s = (np.arange(k) + 0.5) * self.length / k
        return self.o + s[:, None] * self.t + out * self.n


def height_map(buildings, origin, shape, cell=0.25):
    """Lowest roof edge per building, drawn from above: tells which walls are party walls."""
    shapes = []
    for b in buildings:
        if b["roofs"]:
            low = min(r[:, 1].min() for rings, _ in b["roofs"] for r in rings)
            shapes += [({"type": "Polygon", "coordinates": [r.tolist() + [r[0].tolist()]]}, float(low)) for r in b["foot"] if len(r) >= 3]
    tf = rasterio.transform.Affine(cell, 0, origin[0], 0, cell, origin[1])
    return rasterize(sorted(shapes, key=lambda s: s[1]), out_shape=(int(shape[0] / cell), int(shape[1] / cell)), transform=tf, fill=NO_DATA, dtype="float32"), cell


def assign(buildings, pos, nrm):
    """For every wall the indices of the mesh samples lying on it (w.idx)."""
    tree = cKDTree(pos[:, [0, 2]])
    for b in buildings:
        for w in b["walls"]:
            w.idx = np.zeros(0, int)
            if w.length < 0.8 or w.y1 - w.y0 < LOW + HIGH + 0.3 or w.open < 0.15:
                continue
            i = np.array(tree.query_ball_point(w.o + w.t * w.length / 2, w.length / 2 + OUTWARD), int)
            if not len(i):
                continue
            d = pos[i][:, [0, 2]] - w.o
            s, out, y = d @ w.t, d @ w.n, pos[i, 1]
            edge = min(0.4, w.length / 5)
            w.idx = i[(s > edge) & (s < w.length - edge) & (out < OUTWARD) & (out > -INWARD)
                      & (y > w.y0 + LOW) & (y < w.y1 - HIGH) & (nrm[i] @ w.n > FACING)]


def azimuth_bin(w):
    """0 = facing north, clockwise."""
    az = np.degrees(np.arctan2(w.n[0], -w.n[1])) % 360
    return int((az + 180 / AZ_BINS) // (360 / AZ_BINS)) % AZ_BINS


def robust_two_way(house, slot, v, n_slots):
    """Fit v = paint[house] + light[slot] per channel, down-weighting outliers; returns light."""
    n_houses = house.max() + 1
    out = np.zeros((n_slots, v.shape[1]))
    for ch in range(v.shape[1]):
        w = np.ones(len(v))
        for _ in range(25):
            hs = np.zeros((n_houses, n_slots))
            np.add.at(hs, (house, slot), w)
            wh = hs.sum(axis=1)
            wh[wh == 0] = 1
            hv = np.bincount(house, w * v[:, ch], n_houses)
            a = np.diag(np.bincount(slot, w, n_slots)) - hs.T @ (hs / wh[:, None])
            r = np.bincount(slot, w * v[:, ch], n_slots) - hs.T @ (hv / wh)
            light = np.linalg.lstsq(a, r, rcond=None)[0]
            paint = (hv - hs @ light) / wh
            w = 1 / np.maximum(np.abs(v[:, ch] - paint[house] - light[slot]), 0.05)
        out[:, ch] = light
    return out


def light_table(buildings, lin, lit, good):
    """Light falling on a wall, [0 shade | 1 sun][compass direction][r, g, b].

    The walls of one house mostly share one paint, so differences between its
    sides are light: a robust fit splits log colour into paint + light."""
    house, slot, v = [], [], []
    for k, b in enumerate(buildings):
        for w in b["walls"]:
            i = w.idx[good[w.idx]]
            for s in (0, 1):
                j = i[lit[i] == s]
                if len(j) >= MIN_WALL:
                    house.append(k)
                    slot.append(s * AZ_BINS + azimuth_bin(w))
                    v.append(np.log(np.maximum(typical(lin[j]), 1e-3)))
    house, slot, v = np.array(house), np.array(slot), np.array(v)
    count = np.bincount(slot, minlength=2 * AZ_BINS)
    light = robust_two_way(house, slot, v, 2 * AZ_BINS)
    light = light.reshape(2, AZ_BINS, 3)
    count = count.reshape(2, AZ_BINS)
    for s in (0, 1):  # directions with too few walls take the nearest one that has enough
        have = np.flatnonzero(count[s] >= 10)
        for a in range(AZ_BINS):
            if count[s, a] < 10 and len(have):
                gap = np.abs(have - a)
                light[s, a] = light[s, have[np.argmin(np.minimum(gap, AZ_BINS - gap))]]
    return np.exp(light), count


# ---------------------------------------------------------------- roofs
def roof_colours(buildings, photo_file, e_min, n_top):
    with rasterio.open(photo_file) as r:
        photo = r.read()  # R, G, B, near infrared
    size = photo.shape[1]
    for b in buildings:
        b["roof"] = None
        px = [np.column_stack([(r[:, 0] + E0 - e_min) * 10, (n_top - N0 + r[:, 2]) * 10]) for rings, _ in b["roofs"] for r in rings[:1]]
        if not px:
            continue
        allp = np.vstack(px)
        x0, y0 = np.maximum(np.floor(allp.min(axis=0)).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(allp.max(axis=0)).astype(int) + 1, size)
        if x1 - x0 < 5 or y1 - y0 < 5:
            continue
        im = Image.new("1", (int(x1 - x0), int(y1 - y0)))
        dr = ImageDraw.Draw(im)
        for p in px:
            dr.polygon([(float(x - x0), float(y - y0)) for x, y in p], fill=1)
        c = photo[:, y0:y1, x0:x1][:, np.asarray(im)].T.astype(np.float32) / 255
        if len(c) < 100:
            continue
        ndvi = (c[:, 3] - c[:, 0]) / (c[:, 3] + c[:, 0] + 1e-6)
        plain = ndvi < 0.15
        c = c[plain, :3] if plain.mean() > 0.3 else c[:, :3]  # mostly planted: it is a green roof
        b["roof"] = to_srgb(typical(to_linear(c)))


# ---------------------------------------------------------------- one tile
def weighted_median(v, w):
    o = np.argsort(v, axis=0)
    out = []
    for ch in range(v.shape[1]):
        cw = np.cumsum(w[o[:, ch]])
        out.append(v[o[:, ch], ch][np.searchsorted(cw, cw[-1] / 2)])
    return np.array(out)


def prepare(gml):
    buildings = []
    for bid, fn, roofs, walls, foot in read_buildings(gml):
        if roofs or walls:
            buildings.append({"id": bid, "fn": fn, "roofs": roofs, "walls": [Wall(r, n) for r, n in walls], "foot": foot, "polys": walls})
    for b in buildings:
        p = np.vstack([r for rings, _ in b["roofs"] + b["polys"] for r in rings])
        b["centre"] = p[:, [0, 2]].mean(axis=0)
        b["box"] = (p[:, 0].min(), p[:, 2].min(), p[:, 0].max(), p[:, 2].max())
    return buildings


def wall_colours(buildings, srgb, lit):
    """Sets paint (linear) and n per wall and per building, None where too few pixels are usable.
    Returns the light table for reporting."""
    lin = to_linear(srgb)
    haze = np.percentile(lin, HAZE_PERCENTILE, axis=0)
    lin = np.maximum(lin - haze, 5e-4)
    burnt = srgb.max(axis=1) > CLIPPED
    slot = np.zeros(len(lin), int)
    for b in buildings:
        for w in b["walls"]:
            slot[w.idx] = azimuth_bin(w)
    good = ~burnt & ~is_green(srgb)
    for _ in range(2):  # shade is blue-green, so leaves are told apart properly only once the light is known
        light, count = light_table(buildings, lin, lit, good)
        sun = np.average(light[1], axis=0, weights=count[1])  # sunlit colours stay as photographed
        plain = lin * sun / light[lit.astype(int), slot]
        green = is_green(to_srgb(plain))
        good = ~burnt & ~green

    # colour of shade against sun, averaged over all directions that see both
    shade_tint = np.log(sun) - np.average(np.log(light[0]), axis=0, weights=count[0])
    for b in buildings:
        n_burnt = n_seen = n_good = 0
        got, weight = [], []
        for w in b["walls"]:
            i = w.idx[good[w.idx]]
            w.paint, w.count = None, len(i)
            n_burnt += int(burnt[w.idx].sum())
            n_seen += int((burnt | ~green)[w.idx].sum())
            if len(i) >= MIN_WALL:
                w.paint = less_shade(np.maximum(typical(plain[i]), 0.004), shade_tint)
                everything = w.idx[(burnt | ~green)[w.idx]]  # burnt-out pixels lost their hue, not their brightness
                w.paint *= max(1.0, luminance(typical(plain[everything])) / luminance(typical(plain[i])))
                n_good += len(i)
                got.append(np.log(w.paint))
                weight.append(len(i) + SUN_TRUST * int(lit[i].sum()))
        b["n"], b["burnt"] = n_seen, n_burnt / max(n_seen, 1)
        b["paint"], b["ok"] = None, False
        if got:
            b["paint"] = np.exp(weighted_median(np.array(got), np.array(weight, float)))
            b["ok"] = n_good >= MIN_BUILDING

    # The photo is exposed so that white walls burn out. Bring the light end of the
    # houses to the brightness of white paint, so that brick lands where brick belongs.
    known = [b for b in buildings if b["paint"] is not None]
    exposure = WHITE / np.percentile([b["paint"].max() for b in known if b["ok"]], 85)
    for b in known:
        b["paint"] = in_range(less_green(b["paint"] * exposure))
        if b["burnt"] > 0.25:  # burnt out in the sun: at least this bright
            b["paint"] = in_range(b["paint"] * max(1.0, 0.6 / luminance(b["paint"])))
        r, g, bl = b["paint"]
        if bl > 1.25 * r or g > 1.25 * max(r, bl):  # blue or green beyond belief: shade or leaves
            b["ok"] = False
        for w in b["walls"]:
            if w.paint is not None:  # few pixels: lean on the building's colour
                own = in_range(less_green(w.paint * exposure))
                t = w.count / (w.count + WALL_LEAN)
                w.paint = np.exp(t * np.log(own) + (1 - t) * np.log(b["paint"]))
    return {"light": light, "walls": count, "haze": haze, "exposure": exposure}


def neighbour_colours(buildings):
    """Buildings without a trustworthy colour take the median of the nearest ones that have
    one, preferring their own kind of height (a garage looks to garages)."""
    good = [b for b in buildings if b["ok"]]
    size = lambda b: np.array([b["centre"][0], b["centre"][1], 15 * min(max((w.y1 - w.y0 for w in b["walls"]), default=3), 12)])
    tree = cKDTree([size(b) for b in good])
    for b in buildings:
        if not b["ok"]:
            _, i = tree.query(size(b), k=min(5, len(good)))
            around = np.median([good[j]["paint"] for j in np.atleast_1d(i)], axis=0)
            if b["paint"] is None:
                b["paint"] = around
            else:  # some pixels, but few: half and half
                b["paint"] = np.sqrt(b["paint"] * around) if b["paint"][2] <= 1.25 * b["paint"][0] else around
            for w in b["walls"]:
                w.paint = None


def run(ek, nk, raw, cache, out):
    t0 = time.time()
    listing = cache / "tiles" / f"{ek}_{nk}.json"
    if not listing.exists():
        raise SystemExit(f"no mesh in the cache: run tools/bake/mesh_fetch.py --tile {ek}_{nk} first")
    nodes = json.loads(listing.read_text())["nodes"]
    buildings = prepare(find(raw, f"LoD2_32_{ek}_{nk}_1_NW.gml"))
    origin = np.array([ek * 1000 - E0 - 100, N0 - (nk + 1) * 1000 - 100])  # north-west corner, 100 m margin
    near = mark_walls(buildings, origin, 1200)
    surface = Surface(origin, 1200)
    if not nodes or not buildings:
        out.mkdir(parents=True, exist_ok=True)
        (out / f"{ek}_{nk}.json").write_text("{}")
        print("no buildings in this square")
        return
    pos, nrm, srgb = wall_samples(cache, nodes, near, surface)
    print(f"{len(buildings)} buildings, {len(pos)} mesh samples, {time.time() - t0:.0f} s", flush=True)
    az, el, fit = find_sun(surface)
    lit = in_sun(surface, pos, nrm, az, el)
    print(f"sun at {az} deg, {el} deg high (shadow match {fit:.2f}); {lit.mean():.0%} of samples in the sun, {time.time() - t0:.0f} s", flush=True)
    assign(buildings, pos, nrm)
    info = wall_colours(buildings, srgb, lit)
    neighbour_colours(buildings)
    roof_colours(buildings, find(raw, f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2"), ek * 1000.0, nk * 1000.0 + 1000)
    result = {}
    for b in buildings:
        rgb = lambda lin: [round(float(v), 3) for v in to_srgb(lin)]
        result[b["id"]] = {
            "wall": rgb(b["paint"]),
            "walls": [rgb(b["paint"] if w.paint is None else w.paint) for w in b["walls"]],
            "roof": None if b["roof"] is None else [round(float(v), 3) for v in b["roof"]],
            "n": b["n"], "ok": bool(b["ok"]),
        }
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{ek}_{nk}.json").write_text(json.dumps(result, separators=(",", ":")))

    ok = np.array([b["ok"] for b in buildings])
    tall = np.array([max((w.y1 for w in b["walls"]), default=0) - min((w.y0 for w in b["walls"]), default=0) >= 5 for b in buildings])
    area = np.array([sum(w.area * w.open for w in b["walls"]) for b in buildings])
    own = sum(w.area * w.open for b in buildings for w in b["walls"] if w.paint is not None)
    print(f"trustworthy: {ok.mean():.0%} of all buildings, {ok[tall].mean():.0%} of those 5 m or higher ({tall.sum()}), "
          f"{area[ok].sum() / area.sum():.0%} of the visible wall area; {own / area.sum():.0%} of it from the wall's own pixels")
    print(f"done in {time.time() - t0:.0f} s")
    return buildings, info


def mark_walls(buildings, origin, metres):
    """Sets how open each wall is; returns a 1 m mask of the ground within 2 m of walls."""
    heights, cell = height_map(buildings, origin, (metres, metres))
    near = np.zeros((metres, metres), bool)
    for b in buildings:
        for w in b["walls"]:
            if w.length < 0.05:
                w.open = 0.0
                continue
            col, row = np.floor((w.points(0.6) - origin) / cell).astype(int).T
            ok = (row >= 0) & (col >= 0) & (row < heights.shape[0]) & (col < heights.shape[1])
            h = np.full(len(row), NO_DATA)
            h[ok] = heights[row[ok], col[ok]]
            w.open = float(np.mean(np.clip((w.y1 - np.maximum(h, w.y0)) / (w.y1 - w.y0 + 1e-9), 0, 1)))
            col, row = np.floor(w.points(0) - origin).astype(int).T
            ok = (row >= 0) & (col >= 0) & (row < metres) & (col < metres)
            near[row[ok], col[ok]] = True
    return binary_dilation(near, iterations=2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tile", required=True, help="state tile E_N in km, e.g. 351_5669")
    ap.add_argument("--raw", type=Path, required=True)
    ap.add_argument("--cache", type=Path, default=CACHE)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    ek, nk = (int(v) for v in a.tile.split("_"))
    run(ek, nk, a.raw, a.cache, a.out)


if __name__ == "__main__":
    main()
