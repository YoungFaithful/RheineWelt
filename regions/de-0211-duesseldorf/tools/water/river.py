# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy", "pillow"]
# ///
"""Where the Rhine goes when it rises or falls: writes content/water/river.json and roads.json from a finished world folder.

    uv run regions/de-0211-duesseldorf/tools/water/river.py <world folder> [--rise 5.2] [--picture <file.png>]

The world has the river at one level: its terrain there is the water's surface as it was surveyed. From the terrain
this works out, on the whole grid of 2 m,
- `level`: height of that surface at the corners of the tiles, also beside the river (centimetres), so that the river
  can rise by so many metres everywhere and keep its slope;
- `wet`: which cells of 4 m the river reaches when it stands `rise` metres higher. Low land behind a dyke or a wall is
  not reached, because no way of low ground leads there. There is no list of dykes, only of the few walls that the
  terrain does not show (walls.json);
- `bed`: how deep the bed is below the surveyed surface (a rule, not a sounding: flat inside a bend, steep outside).
roads.json: which pieces of road go under, and where a barrier stands before them.
The world folder is only read.
"""
import argparse
import json
import pathlib

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

ap = argparse.ArgumentParser()
ap.add_argument("world", type=pathlib.Path)
ap.add_argument("--rise", type=float, default=5.2)
ap.add_argument("--picture", type=pathlib.Path)
ap.add_argument("--out", type=pathlib.Path, default=pathlib.Path(__file__).parents[2] / "content/water/river.json")
a = ap.parse_args()
WATER, BUILDING, N, SIZE, CELL, FINE = 8, 11, 250, 500, 5, 2  # classes; cells of 2 m per tile; metres; 2 m cells per cell of `bed` and of `wet`

tiles = {(t["ix"], t["iz"]) for t in json.loads((a.world / "manifest.json").read_text())["tiles"]}
data = {t: json.loads((a.world / f"tiles/{t[0]}_{t[1]}/data.json").read_text()).get("water", []) for t in tiles}
rhine = [t for t, w in data.items() if any(s.get("line") and s.get("name") == "Rhein" for s in w)]
area = {(i + p, j + q) for i, j in rhine for p in range(-5, 6) for q in range(-5, 6)} & tiles
i0, j0 = min(i for i, _ in area), min(j for _, j in area)
ni, nj = max(i for i, _ in area) - i0 + 1, max(j for _, j in area) - j0 + 1
h = np.full((nj * N, ni * N), 1e4, np.float32)
cls = np.zeros(h.shape, np.uint8)
river = np.zeros(h.shape, bool)
harbour = np.zeros(h.shape, bool)


def outline(t, kind):
    im = Image.new("L", (N, N))
    g = ImageDraw.Draw(im)
    for s in data[t]:
        if s.get("water") == kind and s.get("rings"):
            for k, r in enumerate(s["rings"]):
                g.polygon([((r[q] - t[0] * SIZE) / 2, (r[q + 1] - t[1] * SIZE) / 2) for q in range(0, len(r), 2)], fill=0 if k else 1)
    return np.asarray(im) > 0


for t in area:
    y, x = (t[1] - j0) * N, (t[0] - i0) * N
    d = a.world / f"tiles/{t[0]}_{t[1]}"
    h[y:y + N, x:x + N] = np.fromfile(d / "height.bin", np.float32).reshape(N + 1, N + 1)[:N, :N]
    cls[y:y + N, x:x + N] = np.asarray(Image.open(d / "surface.png").convert("L").resize((N, N), Image.NEAREST))
    if t in rhine:
        river[y:y + N, x:x + N] = outline(t, "river")
    harbour[y:y + N, x:x + N] = outline(t, "harbour")

# the surveyed surface, block by block, spread over the land and smoothed
B = 25
blocks = np.where(river & (cls == WATER), h, np.nan).reshape(nj * N // B, B, ni * N // B, B).transpose(0, 2, 1, 3).reshape(nj * N // B, ni * N // B, -1)
seen = np.isfinite(blocks).sum(2)
mid = np.full(seen.shape, np.nan)
mid[seen > 150] = np.nanmedian(blocks[seen > 150], axis=1)
mid = nd.gaussian_filter(mid[tuple(nd.distance_transform_edt(np.isnan(mid), return_indices=True)[1])], 5)
rows, cols = np.minimum(np.arange(nj + 1) * N // B, mid.shape[0] - 1), np.minimum(np.arange(ni + 1) * N // B, mid.shape[1] - 1)
corner = np.round(mid[np.ix_(rows, cols)], 2).astype(np.float32)
ys, xs = np.arange(nj * N) / N, np.arange(ni * N) / N
yi, xi = ys.astype(int), xs.astype(int)
fy, fx = (ys - yi)[:, None].astype(np.float32), (xs - xi)[None].astype(np.float32)
surface = (corner[np.ix_(yi, xi)] * (1 - fx) + corner[np.ix_(yi, xi + 1)] * fx) * (1 - fy) + (corner[np.ix_(yi + 1, xi)] * (1 - fx) + corner[np.ix_(yi + 1, xi + 1)] * fx) * fy


im = Image.new("L", (ni * N, nj * N))
for w in json.loads((pathlib.Path(__file__).parent / "walls.json").read_text())["walls"]:
    ImageDraw.Draw(im).line([((x - i0 * SIZE) / 2, (z - j0 * SIZE) / 2) for x, z in w], fill=1, width=2)
wall = np.asarray(im) > 0


def reached(rise):
    label, _ = nd.label((h < surface + rise) & ~wall)
    n = np.bincount(label[river & (cls == WATER)], minlength=label.max() + 1)
    keep = n > 5000
    keep[0] = False
    return keep[label]


wet = reached(a.rise)
joined, _ = nd.label((h < surface + 0.35) & (river | harbour | (cls == WATER)))
main = np.bincount(joined[river & (cls == WATER)], minlength=joined.max() + 1) > 5000
main[0] = False
water = main[joined]  # what falls with the river: itself, and the basins open to it

# the bed: metres from the bank, and on which side of a bend that bank lies
bank = nd.distance_transform_edt(water)[::CELL, ::CELL] * 2
segs = []
for t in rhine:
    for s in data[t]:
        if s.get("line") and s.get("name") == "Rhein":
            l = np.array(s["line"], float).reshape(-1, 2)
            for p, q in zip(l, l[1:]):
                n = max(1, int(np.hypot(*(q - p)) // 40))
                segs += [(*(p + (q - p) * (k + 0.5) / n), *((q - p) / max(1e-6, np.hypot(*(q - p))))) for k in range(n)]
segs = np.array(segs)
cell = np.argwhere(bank > 0)
from scipy.spatial import cKDTree  # noqa: E402

tree = cKDTree(segs[:, :2])
# how the line turns: mean direction ahead minus mean direction behind, over some 500 m
turn = np.zeros(len(segs))
for k, near in enumerate(tree.query_ball_point(segs[:, :2], 500)):
    p, d = segs[k, :2], segs[k, 2:]
    o = segs[near]
    o = o[(o[:, 2:] @ d) > -0.3]
    along = (o[:, :2] - p) @ d
    f, b = o[along > 60, 2:].mean(0) if (along > 60).any() else d, o[along < -60, 2:].mean(0) if (along < -60).any() else d
    turn[k] = np.arctan2(b[0] * f[1] - b[1] * f[0], b @ f)
at = cell[:, ::-1] * 2.0 * CELL + np.array([i0, j0]) * SIZE
_, k = tree.query(at)
side = np.sign(segs[k, 2] * (at[:, 1] - segs[k, 1]) - segs[k, 3] * (at[:, 0] - segs[k, 0]))
inside = np.clip(turn[k] * side / 0.5, -1, 1)  # 1 = inner bank of a real bend
slope = np.where(inside > 0, 0.12 + (0.045 - 0.12) * inside, 0.12 + (0.12 - 0.35) * inside)
bed = np.zeros(bank.shape, np.float32)
bed[tuple(cell.T)] = slope
bed = nd.gaussian_filter(bed, 6) / np.maximum(nd.gaussian_filter((bank > 0).astype(np.float32), 6), 1e-3)
bed = np.where(harbour[::CELL, ::CELL], 1.2, bed) * bank
bed = np.where(bank > 0, np.clip(bed, 0.2, 5), 0)


def runs(codes):
    """Letters, each with how often it follows on itself: `A40CB3`."""
    out, i = [], 0
    while i < len(codes):
        j = i
        while j < len(codes) and codes[j] == codes[i]:
            j += 1
        out.append(chr(65 + int(codes[i])) + (str(j - i) if j - i > 1 else ""))
        i = j
    return "".join(out)


pad = np.pad(np.round(bed / 0.2).astype(int), ((0, 1), (0, 1)), mode="edge")
made = {}
for i, j in sorted(area):
    y, x = (j - j0) * N, (i - i0) * N
    w = wet[y:y + N, x:x + N].reshape(N // FINE, FINE, N // FINE, FINE).any((1, 3))
    b = pad[y // CELL:y // CELL + N // CELL + 1, x // CELL:x // CELL + N // CELL + 1]
    e = {}
    if w.any():
        e["wet"] = runs(w.ravel())
    if b.any():
        e["bed"] = runs(b.ravel())
    if e:
        made[f"{i}_{j}"] = e
out = {
    "about": "Made by tools/water/river.py from the finished world; do not edit. What the fields mean stands there.",
    "rise": a.rise,
    "level": {"x": i0 * SIZE, "z": j0 * SIZE, "step": SIZE, "wide": ni + 1, "cm": [int(v) for v in np.round(corner.ravel() * 100)]},
    "tiles": made,
}
text = json.dumps(out, separators=(",", ":")).replace('"tiles":{', '"tiles":{\n').replace('},"', '},\n"')
a.out.write_text(text + "\n")

# roads that go under: cells of 8 m with the rise from which there are 15 cm of water on them; and a barrier where a road
# for vehicles comes from the dry into the highest water
ROAD, DEEP, SHY, BACK = 8, 0.15, 0.25, 7  # SHY: a barrier keeps 10 cm above the water
DRIVEN = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "service", "track", "pedestrian"}
under, gates, decks = {}, [], set()
for t in sorted(tiles & area):
    for r in json.loads((a.world / f"tiles/{t[0]}_{t[1]}/data.json").read_text())["roads"]:
        l = np.array(r["line"], float).reshape(-1, 2)
        if r.get("bridge") or (r.get("layer") or 0) > 0:
            for p, q in zip(l, l[1:]):
                for k in range((n := max(1, int(np.hypot(*(q - p)) // 2))) + 1):
                    x, z = p + (q - p) * k / n
                    decks |= {(int((x + u) // ROAD), int((z + v) // ROAD)) for u in (-6, 0, 6) for v in (-6, 0, 6)}
            continue
        if r.get("tunnel") or r.get("layer") or r["class"] in ("steps", "construction"):
            continue
        spots = [(*(p + (q - p) * k / n), *((q - p) / max(1e-6, np.hypot(*(q - p))))) for p, q in zip(l, l[1:]) for n in [max(1, int(np.hypot(*(q - p)) // 2))] for k in range(n)]
        deep = []
        for x, z, *_ in spots:
            v, u = int((z - j0 * SIZE) // 2), int((x - i0 * SIZE) // 2)
            ok = 0 <= v < wet.shape[0] and 0 <= u < wet.shape[1] and wet[v, u]
            deep.append(float(h[v, u] - surface[v, u]) + DEEP if ok else None)
        for (x, z, *_), d in zip(spots, deep):
            if d is not None and d <= a.rise and r["class"] in DRIVEN | {"cycleway"}:
                c = (int(x // ROAD), int(z // ROAD))
                under[c] = min(under.get(c, 99), max(0.1, d))
        if r["class"] not in DRIVEN or r["width"] < 2.4:
            continue
        w = [d is not None and d - SHY <= a.rise for d in deep]
        for k in range(1, len(w)):
            if w[k] == w[k - 1]:
                continue
            step = 1 if w[k] else -1  # which way along the line the water lies
            run = deep[k:k + 30] if w[k] else deep[max(0, k - 30):k][::-1]
            n = next((i for i, d in enumerate(run) if d is None or d - SHY > a.rise), len(run))
            stand = max(0, k - 1 - BACK // 2) if w[k] else min(len(w) - 1, k + BACK // 2)
            if (n < 8 and n < len(run)) or min(run[:n]) > a.rise or w[stand]:  # too short, or it never goes under
                continue
            x, z, dx, dz = spots[stand]
            gates.append([round(x, 1), round(z, 1), round(float(np.degrees(np.arctan2(dx * step, -dz * step))) % 360), round(r["width"], 1), round(min(run[:n]) * 100), r["class"], r.get("name")])
gates = [g for k, g in enumerate(gates) if not any(np.hypot(g[0] - o[0], g[1] - o[1]) < 12 for o in gates[:k])]
# a closure knows no heights: what lies under a bridge would close the bridge as well
over = decks & under.keys()
for c in over:
    del under[c]
print(f"{len(over)} cells under bridges left out")
rows = {}
for (x, z), d in sorted(under.items()):
    rows.setdefault(z, []).extend((x, round(d * 100)))
(a.out.parent / "roads.json").write_text(json.dumps({
    "about": "Made by tools/water/river.py; do not edit. cells: by z the x, both in steps of `cell` metres, each with the rise of the river in cm from which the road there is under water. barriers: x, z, compass degrees towards the water, width of the road, the rise in cm from which it stands.",
    "cell": ROAD, "cells": rows, "barriers": [g[:5] for g in gates],
}, separators=(",", ":")).replace('"cells":{', '\n"cells":{').replace('"barriers":[', '\n"barriers":[') + "\n")
print(f"{len(under)} cells of road go under, {len(gates)} barriers")
for g in gates:
    if g[6]:
        print("  ", *g)

land = wet & (cls != WATER)
stray = (h < surface + a.rise) & ~wet & (cls != WATER) & np.kron(wet.reshape(nj * N // FINE, FINE, ni * N // FINE, FINE).any((1, 3)), np.ones((FINE, FINE), bool))
print(f"{len(made)} tiles, {len(text) / 1e3:.0f} kB; {land.sum() * 4 / 1e6:.2f} km2 of land under water at +{a.rise}, {(land & (cls == BUILDING)).sum() * 4 / 1e4:.1f} ha of it buildings; low land the river does not reach: {((h < surface + a.rise) & ~wet & (cls != WATER)).sum() * 4 / 1e6:.2f} km2; taken for wet by the coarse cells: {stray.sum() * 4 / 1e4:.2f} ha")
if a.picture:
    img = np.repeat(np.clip((h - 25) * 5, 0, 200).astype(np.uint8)[..., None], 3, 2)
    img[cls == BUILDING] = (150, 90, 60)
    img[cls == WATER] = (60, 90, 200)
    img[(h < surface + a.rise) & ~wet & (cls != WATER)] = (200, 60, 200)
    img[land] = (40, 170, 120)
    big = np.kron(bed[: nj * N // CELL, : ni * N // CELL], np.ones((CELL, CELL), np.float32))
    img[(big > 0) & (big < 3.57)] = (230, 200, 120)
    Image.fromarray(img[::4, ::4]).save(a.picture)
