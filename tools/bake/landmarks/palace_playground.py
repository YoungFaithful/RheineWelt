# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely", "lxml", "mapbox-earcut", "scikit-image", "rasterio", "pillow", "pyproj"]
# ///
"""The playground in the park of Schloss Benrath (switch `parkPlayground`): the three sands of the map with a border of round
timbers, sand that was played in, and what stands in them. The outlines are those of the map; no free photo of the place was found,
so the equipment is invented after what such parks have: untreated wood, steel slide, rubber seats.

  uv run tools/bake/landmarks/palace_playground.py --world W [--out public/models/landmarks/schloss-playground.glb]"""
import argparse
import json
from pathlib import Path

import numpy as np
from build import MATS, ground_fn
from geom import Frame, Mesh, box, lathe, lin, shade, tube, write_glb
from schloss import ANCHOR
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[3]
BIG, ROUND, SMALL = "w1068164970", "w1068164968", "w1068164969"
SAND, DAMP = np.array(lin("#C9B48C")), np.array(lin("#8F7654"))
WOOD, GREY, STEEL, RUBBER, DARK = lin("#9A7650"), lin("#8D8371"), lin("#B9BEC2"), lin("#26282A"), lin("#3E4A44")
RED, BLUE, YELLOW, GREEN = lin("#B8392F"), lin("#2F62A0"), lin("#E0A92B"), lin("#4E7F4A")
FOOT = 24.0  # above the dirt that the house material lays on the lowest metre
rng = np.random.default_rng(706)


def noise(x, z, size, seed):
    def h(i, j):
        s = np.sin(i * 12.9898 + j * 78.233 + seed * 37.7) * 43758.5453
        return s - np.floor(s)
    x, z = np.asarray(x) / size, np.asarray(z) / size
    i, j = np.floor(x), np.floor(z)
    u, v = (x - i) ** 2 * (3 - 2 * (x - i)), (z - j) ** 2 * (3 - 2 * (z - j))
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v


def sand(m, ring, ground, dents, step=0.3):
    """Sand inside a ring, a little below the timber. dents: (x, z, radius, depth); a negative depth is a heap."""
    inner = ring.buffer(-0.08)
    x0, z0, x1, z1 = inner.bounds
    xs, zs = np.arange(x0, x1 + step, step), np.arange(z0, z1 + step, step)
    X, Z = np.meshgrid(xs, zs)
    edge = np.array([[inner.exterior.distance(Point(a, b)) if inner.contains(Point(a, b)) else 0 for a in xs] for b in zs])
    # corners outside go to the nearest point of the outline, so the rim is clean
    for i in range(X.shape[0]):
        for j in range(X.shape[1]):
            if edge[i, j] == 0:
                p = inner.exterior.interpolate(inner.exterior.project(Point(X[i, j], Z[i, j])))
                if p.distance(Point(X[i, j], Z[i, j])) < step * 1.5:
                    X[i, j], Z[i, j] = p.x, p.y
                else:
                    edge[i, j] = -1
    base = np.array([[ground(a, b) for a, b in zip(r, s)] for r, s in zip(X, Z)])
    low = np.zeros_like(X)
    for a, b, r, d in dents:
        low += d * np.exp(-(((X - a) ** 2 + (Z - b) ** 2) / r ** 2))
    rough = 0.05 * noise(X, Z, 0.75, 1) + 0.035 * noise(X, Z, 0.32, 2)
    Y = base + 0.045 + rough * np.clip(np.maximum(edge, 0) * 3, 0.3, 1) - np.minimum(low, 0.04 + rough)
    Y = np.maximum(Y, base + 0.032)  # the ground of the game lies up to 2 cm off the bilinear one: no hollow may reach it
    damp = np.clip(low * 7, 0, 0.75) + 0.3 * np.clip(noise(X, Z, 2.3, 5) * 2 - 1.1, 0, 1)
    C = (SAND * (1 - damp[..., None]) + DAMP * damp[..., None]) * (0.86 + 0.2 * noise(X, Z, 0.4, 7) + 0.1 * rng.random(X.shape))[..., None]
    P = np.stack([X, Y, Z], -1)
    T = np.stack([X, Z + 1000 + FOOT], -1)
    T[..., 0] -= X.mean()
    T[..., 1] -= Z.mean() + 1000
    T[..., 1] += FOOT
    ok = edge >= 0
    tri = []
    for i in range(X.shape[0] - 1):
        for j in range(X.shape[1] - 1):
            for q in (((i, j), (i + 1, j), (i + 1, j + 1)), ((i, j), (i + 1, j + 1), (i, j + 1))):
                if all(ok[k] for k in q):
                    tri.append(q)
    tri = np.array(tri)
    g = lambda A: A[tri[..., 0], tri[..., 1]]  # noqa: E731
    m.add("stone", g(P), g(C), uv=g(T), crease=80)


def border(m, ring, ground, gap=None):
    """Round timbers end to end on the outline, half in the ground. gap = plan point where one lies low for small feet."""
    c = np.array(ring.exterior.coords)
    for a, b in zip(c, c[1:]):
        L = np.linalg.norm(b - a)
        n = max(1, round(L / 2.3))
        for k in range(n):
            s0, s1 = k / n * L + 0.004, (k + 1) / n * L - 0.004
            p, q = a + (b - a) * s0 / L, a + (b - a) * s1 / L
            low = 0.07 if gap is not None and np.hypot(*((p + q) / 2 - gap)) < 1.4 else 0.0
            r = rng.uniform(0.105, 0.125)
            col = shade(tuple(np.array(WOOD) * 0.45 + np.array(GREY) * 0.55), rng.uniform(0.75, 1.12))
            y = [ground(*p) + 0.07 - low, ground(*q) + 0.07 - low]
            tube(m, "trim", [(p[0], y[0], p[1]), (*((p[0] + q[0]) / 2,), sum(y) / 2, (p[1] + q[1]) / 2), (q[0], y[1], q[1])], r, col, 9)
            tube(m, "trim", [(p[0], y[0] + r * 0.98, p[1]), (q[0], y[1] + r * 0.98, q[1])], 0.022, shade(col, 1.25), 4)  # the worn back of the timber


def swing(m, at, turn, ground):
    """Two seats under a beam on slanting posts."""
    t = np.array([np.cos(turn), np.sin(turn)])
    n = np.array([-t[1], t[0]])
    y = ground(*at)
    p = lambda s, h, d: (at[0] + t[0] * s + n[0] * d, y + h, at[1] + t[1] * s + n[1] * d)  # noqa: E731
    for s in (-2.15, 2.15):
        for d in (-1.05, 1.05):
            tube(m, "trim", [p(s * 1.05, -0.2, d), p(s, 2.42, 0)], 0.075, shade(WOOD, rng.uniform(0.85, 1.05)), 8)
            tube(m, "trim", [p(s * 1.05, -0.02, d), p(s * 1.044, 0.13, d * 0.95)], 0.088, DARK, 8)
        tube(m, "trim", [p(s * 1.03, 0.75, -0.72), p(s * 1.03, 0.75, 0.72)], 0.045, shade(WOOD, 0.9), 6)
    tube(m, "trim", [p(-2.35, 2.47, 0), p(2.35, 2.47, 0)], 0.085, WOOD, 9)
    for s, lean in ((-1.05, 0.10), (1.05, -0.04)):
        for e in (-0.23, 0.23):
            tube(m, "trim", [p(s + e, 2.40, 0), p(s + e, 0.50, lean)], 0.0085, shade(STEEL, 0.7), 4, caps=False)
            tube(m, "trim", [p(s + e, 2.33, 0), p(s + e, 2.44, 0)], 0.022, shade(STEEL, 0.55), 5)
        f = Frame(p(s, 0.47, lean), (t[0], 0, t[1]))
        box(m, "trim", f, -0.25, 0.25, 0, 0.035, -0.085, 0.085, RUBBER, "flrbtd")
    return [(*(np.array(at) + t * s), 0.55, 0.14) for s in (-1.05, 1.05)]


def tower(m, at, turn, ground):
    """A hut on posts with a ladder, a net of bars and a steel slide."""
    t = np.array([np.cos(turn), np.sin(turn)])
    n = np.array([-t[1], t[0]])
    y = ground(*at)
    p = lambda s, h, d: (at[0] + t[0] * s + n[0] * d, y + h, at[1] + t[1] * s + n[1] * d)  # noqa: E731
    f = Frame((at[0], y, at[1]), (t[0], 0, t[1]))
    side = np.sign((f(0, 0, 1) - f(0, 0, 0))[[0, 2]] @ n)
    b = lambda s0, s1, y0, y1, d0, d1, col, faces="flrbtd": box(m, "trim", f, s0, s1, y0, y1, *sorted((d0 * side, d1 * side)), col, faces)  # noqa: E731
    H = 1.45
    for s in (-0.65, 0.65):
        for d in (-0.65, 0.65):
            tube(m, "trim", [p(s, -0.2, d), p(s, 2.95, d)], 0.065, shade(WOOD, rng.uniform(0.85, 1.05)), 8)
            tube(m, "trim", [p(s, -0.02, d), p(s, 0.14, d)], 0.078, DARK, 8)
    for k in range(8):  # floor boards
        b(-0.68 + k * 0.17, -0.68 + k * 0.17 + 0.155, H - 0.045, H, -0.68, 0.68, shade(WOOD, rng.uniform(0.8, 1.1)))
    for s in (-0.6, 0.6):
        b(s - 0.04, s + 0.04, H - 0.17, H - 0.045, -0.66, 0.66, shade(WOOD, 0.75))
    for d in (-0.67, 0.67):  # boarded sides
        for k in range(7):
            c = [RED, YELLOW, GREEN, BLUE][k % 4] if k in (1, 5) else WOOD
            b(-0.56 + k * 0.165, -0.56 + k * 0.165 + 0.13, H + 0.08, H + 0.78, d - 0.015, d + 0.015, shade(c, rng.uniform(0.85, 1.05)))
        b(-0.62, 0.62, H + 0.62, H + 0.70, d - 0.04, d + 0.04, shade(WOOD, 0.8))
    for sgn in (-1, 1):  # pitched roof of boards
        for k in range(6):
            u0, u1 = k / 6, (k + 1) / 6 + 0.02
            q = lambda u, e: p(e, 3.42 - 0.62 * u, sgn * 0.98 * u)  # noqa: B023, E731
            A, B, C_, D = q(u0, -0.92), q(u0, 0.92), q(u1, 0.92), q(u1, -0.92)
            col = shade(WOOD, rng.uniform(0.55, 0.8))
            for lift, flip in ((0.0, False), (0.025, True)):
                V = [np.array(v) + (0, lift, 0) for v in (A, B, C_, D)]
                T = np.array([[V[0], V[1], V[2]], [V[0], V[2], V[3]]])
                up = np.cross(T[0][1] - T[0][0], T[0][2] - T[0][0])[1] > 0
                m.add("trim", T if up == flip else T[:, ::-1], col)
    # slide towards +s, ladder at -s
    top, end = np.array([0.66, H + 0.02]), np.array([3.35, 0.32])
    prof = [top, top + (0.28, -0.03), (top + end) / 2 + (0.03, 0.0), end + (-0.35, 0.09), end, end + (0.35, 0.0)]
    for a, c in zip(prof, prof[1:]):
        V = [np.array(p(a[0], a[1], -0.24)), np.array(p(a[0], a[1], 0.24)), np.array(p(c[0], c[1], 0.24)), np.array(p(c[0], c[1], -0.24))]
        T = np.array([[V[0], V[1], V[2]], [V[0], V[2], V[3]]])
        up = np.cross(T[0][1] - T[0][0], T[0][2] - T[0][0])[1] > 0
        m.add("trim", T if up else T[:, ::-1], shade(STEEL, 1.05))
        m.add("trim", T[:, ::-1] if up else T, shade(STEEL, 0.5))
    for d in (-0.26, 0.26):
        tube(m, "trim", [p(a[0], a[1] + 0.13, d) for a in prof], 0.03, RED, 6)
        tube(m, "trim", [p(a[0], a[1] + 0.03, d) for a in prof], 0.018, shade(STEEL, 0.7), 5)
        tube(m, "trim", [p(end[0], -0.1, d), p(end[0], end[1], d)], 0.03, shade(STEEL, 0.6), 6)
        tube(m, "trim", [p(-1.25, -0.1, d * 1.15), p(-0.66, H + 0.75, d * 1.15)], 0.032, shade(WOOD, 0.9), 6)
    for k in range(1, 6):
        h = k * 0.27
        s = -1.25 + 0.59 * (h + 0.1) / (H + 0.85)
        tube(m, "trim", [p(s, h, -0.3), p(s, h, 0.3)], 0.024, WOOD, 6)
    far = np.array(at) + t * 3.75
    return [(*far, 0.6, 0.16), (*(np.array(at) - t * 1.4), 0.5, 0.08)]


def rocker(m, at, turn, ground, body, seat):
    """A plate in the shape of an animal's side on a steel spring."""
    t = np.array([np.cos(turn), np.sin(turn)])
    y = ground(*at)
    a = np.linspace(0, 2 * np.pi * 4, 40)
    tube(m, "trim", np.column_stack([at[0] + 0.085 * np.cos(a), y + 0.02 + a / a[-1] * 0.36, at[1] + 0.085 * np.sin(a)]), 0.014, shade(STEEL, 0.45), 5)
    f = Frame((at[0], y + 0.38, at[1]), (t[0], 0, t[1]))
    for d in (-0.13, 0.13):
        for x0, x1, y0, y1 in ((-0.36, 0.30, 0.02, 0.30), (0.22, 0.46, 0.18, 0.56), (0.40, 0.56, 0.36, 0.50), (-0.46, -0.32, 0.14, 0.42)):
            box(m, "trim", f, x0, x1, y0, y1, d - 0.012, d + 0.012, body, "flrbtd")
    box(m, "trim", f, -0.24, 0.12, 0.30, 0.34, -0.15, 0.15, seat, "flrbtd")
    for h in (0.12, 0.44):
        q = [f(0.26, h, -0.27), f(0.26, h, 0.27)]
        tube(m, "trim", q, 0.016, shade(STEEL, 0.6), 6)
    return [(*at, 0.6, 0.09)]


def toys(m, ground, heap):
    """What was left behind: a bucket, moulds, a shovel, and sand cakes."""
    x, z = heap
    y = ground(x, z)
    for k in range(5):  # cakes from a mould, one crushed
        a, r = k * 1.25 + 0.4, 0.62 + 0.12 * (k % 2)
        c = (x + r * np.cos(a), ground(x + r * np.cos(a), z + r * np.sin(a)) + 0.06, z + r * np.sin(a))
        h = 0.13 if k != 3 else 0.05
        lathe(m, "stone", c, [(0.095 if k != 3 else 0.14, -0.03), (0.075, h), (0.0, h)], tuple(DAMP * 1.05), 10)
    q = (x + 1.25, ground(x + 1.25, z + 0.2) + 0.08, z + 0.2)
    lathe(m, "trim", q, [(0.0, 0.0), (0.075, 0.0), (0.105, 0.19), (0.112, 0.19), (0.112, 0.2), (0.095, 0.2), (0.07, 0.03), (0, 0.03)], RED, 14)
    tube(m, "trim", [(q[0] - 0.105, q[1] + 0.19, q[2]), (q[0] - 0.08, q[1] + 0.1, q[2] + 0.12), (q[0] + 0.08, q[1] + 0.1, q[2] + 0.12), (q[0] + 0.105, q[1] + 0.19, q[2])], 0.006, lin("#E8E4DA"), 4)
    s = (x - 0.95, y + 0.1, z + 0.75)
    tube(m, "trim", [s, (s[0] + 0.34, s[1] + 0.03, s[2] + 0.1)], 0.012, YELLOW, 6)
    f = Frame((s[0] - 0.09, s[1] - 0.01, s[2] - 0.03), (0.96, 0, 0.28))
    box(m, "trim", f, -0.1, 0.1, 0, 0.012, -0.055, 0.055, YELLOW, "flrbtd")
    for dx, dz, c in ((0.55, -1.0, BLUE), (0.85, -0.85, GREEN)):
        lathe(m, "trim", (x + dx, ground(x + dx, z + dz) + 0.06, z + dz), [(0.075, 0), (0.06, 0.045), (0.0, 0.05)], c, 8)
    return [(x, z, 0.55, -0.26), (x + 0.5, z + 0.9, 0.32, 0.12), (x - 0.9, z - 0.5, 0.35, 0.1)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--world", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=ROOT / "public/models/landmarks/schloss-playground.glb")
    o = ap.parse_args()
    tile = o.world / "tiles/0_-2"
    data = json.loads((tile / "data.json").read_text())
    grid = np.fromfile(tile / "height.bin", "<f4").reshape(251, 251)
    ground = ground_fn(lambda i, j: grid if (i, j) == (0, -2) else None)
    ring = lambda i: Polygon(np.reshape(next(a for a in data["areas"] if a["id"] == i)["rings"][0], (-1, 2)))  # noqa: E731
    m = Mesh()
    m.group, m.eave, m.base = "playground", 60.0, 30.0
    big, rnd, small = ring(BIG), ring(ROUND), ring(SMALL)
    def steps(outline, n):
        """Where feet and hands were: small hollows all over a sand."""
        x0, z0, x1, z1 = outline.bounds
        q = [(rng.uniform(x0, x1), rng.uniform(z0, z1)) for _ in range(n)]
        return [(x, z, rng.uniform(0.22, 0.42), rng.uniform(0.03, 0.075)) for x, z in q if outline.contains(Point(x, z))]
    dents = steps(big, 260) + swing(m, (150.2, -790.6), np.radians(-24), ground)
    dents += tower(m, (144.4, -791.6), np.radians(82), ground)
    sand(m, big, ground, [*dents, (147.2, -786.2, 0.7, 0.1), (146.6, -788.6, 0.5, -0.08)])
    border(m, big, ground, np.array([148.5, -794.9]))
    sand(m, rnd, ground, [*steps(rnd, 110), *toys(m, ground, (155.4, -800.6))], 0.2)
    border(m, rnd, ground, np.array([158.4, -798.2]))
    d = rocker(m, (166.4, -791.0), 0.6, ground, GREEN, RED) + rocker(m, (169.9, -789.4), 2.4, ground, YELLOW, BLUE)
    sand(m, small, ground, [*steps(small, 90), *d], 0.22)
    border(m, small, ground)
    o.out.parent.mkdir(parents=True, exist_ok=True)
    print(o.out.name, write_glb(o.out, m, ANCHOR, {k[1]: MATS[k[1]] for k in m.b}), o.out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
