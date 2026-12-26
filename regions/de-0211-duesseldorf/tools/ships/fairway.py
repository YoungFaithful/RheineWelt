# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "shapely"]
# ///
"""The way of the ships on the Rhine: content/ships/fairway.json.

    uv run regions/de-0211-duesseldorf/tools/ships/fairway.py <world folder> [<world folder> ...] [--check]

Reads from finished world folders (only reads; the first one that has a tile counts) the outline of the river and the
terrain, which is the water's surface. Writes one sample every STEP metres, downstream:
  x, z     middle of the water, smoothed
  y        height of the surface in metres, made even: it never rises downstream
  right, left   metres from there to the bank on the right and on the left of somebody who looks downstream
--check also lists what stands in the river near the ships' lanes (piers), from the solid triangles of the tiles.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

STEP = 20
OUT = Path(__file__).parents[2] / 'content/ships/fairway.json'
worlds = [Path(a) for a in sys.argv[1:] if not a.startswith('--')]
tiles: dict[str, Path] = {}
for w in worlds:
    for t in json.loads((w / 'manifest.json').read_text())['tiles']:
        if (w / 'tiles' / t['id'] / 'data.json').exists():
            tiles.setdefault(t['id'], w / 'tiles' / t['id'])

lines, areas = [], []
for d in tiles.values():
    for w in json.loads((d / 'data.json').read_text()).get('water', []):
        if w.get('line') and w['kind'] == 'river' and w.get('name') == 'Rhein':
            lines.append(np.array(w['line']).reshape(-1, 2))
        if w.get('rings') and w.get('water') == 'river':
            r = [np.array(q).reshape(-1, 2) for q in w['rings']]
            areas.append(Polygon(r[0], r[1:]).buffer(0))
river = max(getattr(u := unary_union([a.buffer(0.3) for a in areas]), 'geoms', [u]), key=lambda g: g.area)

# the pieces of the map's line, end to start
left = list(lines)
way = next(l for l in left if not any(np.hypot(*(l[0] - m[-1])) < 2 for m in left if m is not l))
left = [l for l in left if l is not way]
while left:
    k = min(range(len(left)), key=lambda i: np.hypot(*(left[i][0] - way[-1])))
    gap = np.hypot(*(left[k][0] - way[-1]))
    if gap > 50:
        print('gap of', round(gap), 'm at', way[-1], '->', left[k][0])
    if gap > 1500:
        break
    way = np.vstack([way, left.pop(k)])


def even(p: np.ndarray) -> np.ndarray:
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    keep = np.r_[True, np.diff(s) > 1e-6]
    n = int(s[-1] // STEP)
    at = np.arange(n + 1) * STEP
    return np.c_[np.interp(at, s[keep], p[keep, 0]), np.interp(at, s[keep], p[keep, 1])]


def smooth(v: np.ndarray, metres: float) -> np.ndarray:
    pad = round(3 * metres / STEP)
    k = np.exp(-0.5 * (np.arange(-pad, pad + 1) * STEP / metres) ** 2)
    ends = np.r_['0', 2 * v[:1] - v[pad:0:-1], v, 2 * v[-1:] - v[-2:-pad - 2:-1]]
    f = lambda c: np.convolve(c, k / k.sum(), 'valid')
    return f(ends) if v.ndim == 1 else np.c_[f(ends[:, 0]), f(ends[:, 1])]


def across(p: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    t = np.gradient(p, axis=0)
    t /= np.hypot(*t.T)[:, None]
    right = np.c_[-t[:, 1], t[:, 0]]
    room = np.zeros((len(p), 2))
    for i, (q, n) in enumerate(zip(p, right)):
        for j, side in enumerate((1, -1)):
            hit = LineString([q, q + side * n * 400]).intersection(river)
            part = min(getattr(hit, 'geoms', [hit]), key=lambda g: g.distance(Point(q)))
            room[i, j] = part.length if part.length and part.distance(Point(q)) < 1 else 0
    return room[:, 0], room[:, 1], right


p = smooth(even(way), 60)
for _ in range(4):
    r, l, n = across(p)
    width = np.median(r + l)
    # harbour mouths and flooded groyne fields must not pull the way aside
    r, l = np.minimum(r, width * 0.75), np.minimum(l, width * 0.75)
    p = smooth(even(p + n * smooth((r - l) / 2, 150)[:, None]), 60)
r, l, n = across(p)


def ground(x: float, z: float) -> float:
    i, j = int(x // 500), int(z // 500)
    d = tiles.get(f'{i}_{j}')
    if d is None:
        return np.nan
    if d not in heights:
        a = np.fromfile(d / 'height.bin', '<f4')
        heights[d] = a.reshape(int(len(a) ** 0.5), -1)
    h = heights[d]
    s = 500 / (len(h) - 1)
    return float(h[min(len(h) - 1, round((z - j * 500) / s)), min(len(h) - 1, round((x - i * 500) / s))])


heights: dict[Path, np.ndarray] = {}
raw = np.array([np.nanmedian([ground(*(q + m * k)) for k in (-60, -30, 0, 30, 60)]) for q, m in zip(p, n)])
ok = np.isfinite(raw)
y = np.interp(np.arange(len(p)), np.flatnonzero(ok), raw[ok])
y = smooth(np.minimum.accumulate(np.maximum(y, np.median(y) - 4)), 200)
print(len(p), 'samples,', round(len(p) * STEP / 1000, 1), 'km; surface', round(y[0], 2), '->', round(y[-1], 2), '; terrain differs by at most', round(float(np.nanmax(np.abs(raw - y))), 2))
print('narrowest: right', round(r.min()), 'left', round(l.min()), '; median width', round(float(np.median(r + l))))
OUT.write_text(json.dumps({'about': 'Made by tools/ships/fairway.py from the finished world; do not edit. What the fields mean stands there.', 'step': STEP,
                           'x': p[:, 0].round(1).tolist(), 'z': p[:, 1].round(1).tolist(), 'y': y.round(2).tolist(),
                           'right': r.round().astype(int).tolist(), 'left': l.round().astype(int).tolist()}, separators=(',', ':')) + '\n')

if '--check' in sys.argv:
    lane = LineString(p).buffer(110)
    seen: dict[tuple, list] = {}
    for d in tiles.values():
        i, j = (int(v) * 500 for v in d.name.split('_'))
        if not lane.intersects(Polygon([(i, j), (i + 500, j), (i + 500, j + 500), (i, j + 500)])) or not (d / 'buildings_col.bin').exists():
            continue
        b = (d / 'buildings_col.bin').read_bytes()
        v = np.frombuffer(b, '<f4', struct.unpack('<I', b[:4])[0] * 3, 8).reshape(-1, 3)
        for q in v[contains_xy(lane, v[:, 0], v[:, 2])]:
            k = int(np.argmin(np.hypot(p[:, 0] - q[0], p[:, 1] - q[2])))
            off = float(np.dot(np.array([q[0], q[2]]) - p[k], n[k]))
            seen.setdefault((k // 3, round(off / 10) * 10), []).append(q[1] - y[k])
    for k in sorted({a for a, _ in seen}):
        low = {o: round(min(h), 1) for (a, o), h in sorted(seen.items()) if a == k and min(h) < 9}
        deck = [min(h) for (a, o), h in seen.items() if a == k and min(h) >= 5]
        print('sample', k * 3, p[k * 3].round(), 'clear height %.1f' % (min(deck) if deck else 0), 'low things at', low)
