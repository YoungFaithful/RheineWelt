# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""The outside stairs of Schloss Benrath as single stones, laid a finger's breadth over the smooth flights of the published model
(switch `palaceSteps`): blocks of a man's length with dark joints, dark grey-brown as in photos of both flights, rough and
mottled; front edges chipped, rounded and trodden pale, most of all on the way to the doors, dirt where a tread meets the next riser, a few damp and mossy stains. Length, tone and stains are drawn, not measured.

  uv run tools/bake/landmarks/palace_steps.py [--out public/models/landmarks/schloss-steps.glb]"""
import argparse
from pathlib import Path

import numpy as np
from build import MATS
from geom import Mesh, write_glb
from schloss import ANCHOR, FLOOR, HV, W
from shapely.geometry import LineString, Point, Polygon, box as sbox
from shapely.ops import linemerge, nearest_points

ROOT = Path(__file__).resolve().parents[3]
LIFT, OUT = 0.03, 0.026  # over the old tread, before the old riser
STONE = (1.05, 1.75)  # length of a block, metres
JOINT = 0.014
TREAD = np.array([0.1, 0.087, 0.072])  # linear; the wall texture takes about a third of it
RISER = np.array([0.16, 0.139, 0.114])  # stands in its own shade, see finish.json
MOSS = np.array([0.7, 0.8, 0.58])
FINE = (1.7, 1.7)  # the plaster picture has grit without a direction (trowelled concrete looked like planks); finer than on a wall
FOOT = 24.0  # texture height far above the street: the house material dirties the lowest metre (finish.json `raise`)
rng = np.random.default_rng(172)


def noise(x, z, size, seed):
    """0..1, soft patches."""
    def h(i, j):
        s = np.sin(i * 12.9898 + j * 78.233 + seed * 37.7) * 43758.5453
        return s - np.floor(s)
    x, z = x / size, z / size
    i, j = np.floor(x), np.floor(z)
    u, v = (x - i) ** 2 * (3 - 2 * (x - i)), (z - j) ** 2 * (3 - 2 * (z - j))
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v


def block(m, at, s0, s1, y, riser, depth, door):
    """One stone. at(s, d) = plan point at s along the front edge, d behind it; `door`: 0..1, how much it is walked on."""
    n = max(2, int(np.ceil((s1 - s0) / 0.4)) + 1)
    inner = np.linspace(s0 + JOINT, s1 - JOINT, n)
    inner[1:-1] += rng.uniform(-0.1, 0.1, n - 2)
    s = np.concatenate([[s0], inner, [s1]])
    chip = rng.uniform(0, 1, len(s)) ** 3  # little is gone at most places, a thumb's breadth at some
    seam = np.zeros(len(s))
    seam[[0, -1]] = 1
    wear = 0.011 * door * (1 - seam * 0.3)
    tone = rng.uniform(0.84, 1.14) * (1 + rng.uniform(-0.018, 0.018, 3))
    # rows from the foot of the riser to the back of the tread: (depth, height over the step, colour, share of the base tone)
    rows = [(-OUT, -riser + 0.004, RISER, 0.62), (-OUT, -0.034, RISER, 1.0), (-OUT * 0.4, LIFT - 0.012, TREAD, 2.6), (0.022, LIFT, TREAD, 2.15),
            (0.1, LIFT, TREAD, 1.12), (depth * 0.72, LIFT, TREAD, 0.98), (depth, LIFT, TREAD, 0.5)]
    P, C, D = [], [], []
    for k, (d, h, base, share) in enumerate(rows):
        nose = k in (2, 3)
        q = np.array([at(v, d + (0.008 * g if nose else 0)) for v, g in zip(s, chip)])
        h = np.full(len(s), h) - (wear if 2 <= k <= 4 else 0) * (0.5 if k == 4 else 1) - (0.005 * chip if nose else 0)
        P.append(np.column_stack([q[:, 0], y + h, q[:, 1]]))
        damp = np.clip(noise(q[:, 0], q[:, 1], 1.9, 1) * 1.6 - 0.95, 0, 1) * (1 - 0.7 * door) * (0.4 if nose else 1)
        grain = 0.62 + 0.5 * noise(q[:, 0], q[:, 1], 0.27, 2 + k) + 0.26 * noise(q[:, 0], q[:, 1], 1.1, 20)
        c = base * tone * share * grain[:, None]
        if nose:
            c = c * (0.8 + 0.35 * door)
        c = c * (1 - 0.45 * damp[:, None]) * (1 - damp[:, None] * (1 - MOSS))
        C.append(c * (1 - 0.62 * seam[:, None]))
        D.append(d if k > 1 else -abs(h))
    P, C = np.array(P), np.clip(np.array(C), 0, 1)
    du, dv = rng.uniform(-20, 20), rng.uniform(0, 6)
    across = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, 1], axis=0), axis=1))])
    T = np.stack(np.broadcast_arrays((s[None, :] - s0) * FINE[0] + du, (across * FINE[1] + FOOT + dv)[:, None]), -1)
    quad = lambda A: np.concatenate([np.stack([A[:-1, :-1], A[:-1, 1:], A[1:, 1:]], 2).reshape(-1, 3, A.shape[-1]), np.stack([A[:-1, :-1], A[1:, 1:], A[1:, :-1]], 2).reshape(-1, 3, A.shape[-1])])  # noqa: E731
    p, c, t = quad(P), quad(C), quad(T)
    up = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])[:, 1].sum()
    if up < 0:
        p, c, t = p[:, ::-1], c[:, ::-1], t[:, ::-1]
    m.add("render", p, c, uv=t, crease=50)


def cuts(length):
    """Joints along a front edge."""
    s = [0.0]
    while length - s[-1] > STONE[1]:
        s.append(s[-1] + rng.uniform(*STONE))
    if length - s[-1] < 0.5 and len(s) > 1:
        s.pop()
    return [*s, length]


def flight(m, top, n, riser, tread, y, clip, axis, round_=False):
    """As schloss.py `steps`. `axis`: line that people walk along to the door."""
    js = 1 if round_ else 2
    P = [(top.buffer(k * tread, join_style=js, mitre_limit=3) if k else top).intersection(clip) for k in range(n + 1)]
    walk = lambda q: float(np.clip(1.25 - axis.distance(Point(q)) / 4.5, 0.12, 1))  # noqa: E731
    for k in range(n + 1):
        ring = P[k].exterior.simplify(0.01)
        line = ring.difference(clip.exterior.buffer(0.03))
        line = linemerge(line) if line.geom_type != "LineString" else line
        for ln in getattr(line, "geoms", [line]):
            h, inside = y - k * riser, P[k].buffer(-0.01)
            if round_:
                def at(s, d, ln=ln):
                    q = ln.interpolate(float(np.clip(s, 0, ln.length)))
                    b = nearest_points(P[0], q)[0]
                    v = np.array([b.x - q.x, b.y - q.y])
                    w = np.linalg.norm(v)
                    if w < 1e-6:  # the uppermost edge itself
                        a, e = (np.array(ln.interpolate(float(np.clip(s + g, 0, ln.length))).coords[0]) for g in (-0.05, 0.05))
                        v = np.array([-(e - a)[1], (e - a)[0]])
                        w = np.linalg.norm(v)
                        if not P[0].buffer(0.01).contains(Point(np.array([q.x, q.y]) + v / w * 0.05)):
                            v = -v
                    return np.array([q.x, q.y]) + v / w * d
                s = cuts(ln.length)
                for a, b in zip(s, s[1:]):
                    block(m, at, a, b, h, riser, tread, walk(at((a + b) / 2, 0)))
                continue
            c = np.array(ln.coords)
            if ln.is_ring:
                c = c[:-1]
            e = np.diff(np.vstack([c, c[:1]]) if ln.is_ring else c, axis=0)
            u = e / np.linalg.norm(e, axis=1)[:, None]
            for i in range(len(e)):
                a, L = c[i], np.linalg.norm(e[i])
                nn = np.array([-u[i][1], u[i][0]])
                if not inside.contains(Point(a + e[i] / 2 + nn * 0.05)):
                    nn = -nn
                # the tread narrows towards the back where two sides meet
                slope = lambda v: 0.0 if v is None else np.tan(np.arccos(np.clip(u[i] @ v, -1, 1)) / 2)  # noqa: B023, E731
                r0 = slope(u[i - 1] if i or ln.is_ring else None)
                r1 = slope(u[(i + 1) % len(e)] if i + 1 < len(e) or ln.is_ring else None)
                at = lambda s, d, a=a, i=i, nn=nn, r0=r0, r1=r1, L=L: a + u[i] * (r0 * d if s <= 0 else L - r1 * d if s >= L else np.clip(s, r0 * d, L - r1 * d)) + nn * d  # noqa: E731
                s = cuts(L)
                for p, q in zip(s, s[1:]):
                    block(m, at, p, q, h, riser, tread if k else 0.42, walk(a + u[i] * (p + q) / 2))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks/schloss-steps.glb")
    o = ap.parse_args()
    m = Mesh()
    m.group, m.eave, m.base = "steps", 60.0, 41.0
    L = lambda p: Polygon(W(np.array(p, float)))  # noqa: E731
    way = lambda a, b: LineString(W(np.array([a, b], float)))  # noqa: E731
    F = FLOOR
    # the same outlines and sizes as in schloss.py `terrace`
    bottom = Polygon([(-19.6, 8), (-19.6, 18.7), (-11.3, 26.7), (11.3, 26.7), (19.6, 18.7), (19.6, 8)])
    half = sbox(-30, HV - 0.2, 30, 40)
    top = bottom.buffer(-4.56, join_style=2).union(sbox(-15.0, HV - 0.2, 15.0, 18)).intersection(half)
    flight(m, L(top.exterior.coords), 13, 0.168, 0.38, F - 0.03, L(half.exterior.coords), way((0, 10), (0, 40)))
    for s in (-1, 1):
        q = L([(s * 24, -4.2), (s * 29.8, -4.2), (s * 30.4, -3.4), (s * 30.4, 3.4), (s * 29.8, 4.2), (s * 24, 4.2)])
        cl = L([(s * 25.4, -30), (s * 50, -30), (s * 50, 30), (s * 25.4, 30)])
        flight(m, q, 13, 0.165, 0.38, F - 0.03, cl, way((s * 24, 0), (s * 40, 0)))
    zt, y0 = -25.0, F - 0.05 - 0.24
    cl = L([(-13.2, zt + 0.21), (13.2, zt + 0.21), (13.2, -40), (-13.2, -40)])
    flight(m, L([(-9.9, zt + 0.6), (9.9, zt + 0.6), (9.9, zt), (-9.9, zt)]), 11, 0.172, 0.36, y0, cl, way((0, -20), (0, -45)), True)
    cl = L([(-20.2, -33.95), (20.2, -33.95), (20.2, -40), (-20.2, -40)])
    flight(m, L([(-20.2, -34.0), (20.2, -34.0), (20.2, -33.9), (-20.2, -33.9)]), 3, 0.17, 0.42, y0 - 11 * 0.172, cl, way((0, -20), (0, -45)))
    o.out.parent.mkdir(parents=True, exist_ok=True)
    print(o.out.name, write_glb(o.out, m, ANCHOR, {k[1]: MATS[k[1]] for k in m.b}), o.out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
