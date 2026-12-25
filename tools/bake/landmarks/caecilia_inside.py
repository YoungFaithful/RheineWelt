"""St. Caecilia inside: a scene of its own, at the church's place in the world (same axes and anchor as caecilia.py).
Hall church with ribbed vaults, west gallery with the organ, stair turret, side chapels, pews. After photos (looked at only)
and the outside plan; what is guessed stands in NOTES["parts"]."""
import numpy as np
from caecilia import ANCHOR, FLOOR, ND, STONE, UP3, E, W, facing, turn, under_hall
from geom import Frame, Mesh, Op, band, box, fill, flat, lathe, lin, quad, rect, reveal, shade, skirt, tube, wall
from gothic import GOLD, IRON, Pointed, arch_band, faced, foil, octagon, plate, tracery
from schloss import Ctx
from shapely.geometry import Point, Polygon, box as sbox
from shapely.ops import unary_union

WHITE, PIER, GREY, RED = lin("#E4E0D5"), lin("#CDBF9C"), lin("#A9A79F"), lin("#7E2E28")
SLATEF, SLATEG, WOOD, WOOD2 = lin("#5D6165"), lin("#4F5357"), lin("#7A5230"), lin("#5E3D22")
CASE, PIPE, BRONZE, CLOTH = lin("#E9E2CC"), lin("#A9ACAC"), lin("#6E5433"), lin("#5B1F2A")
F, LOFT, TOP = FLOOR, 47.0, 56.7
BU = (1.0, 7.05, 13.0, 18.95)  # bays of the nave
NV, AV = 4.15, 9.2  # pillar line, inner face of the aisle wall
XA, XB, TV = 19.4, 28.5, 14.3  # transept
CP = [(37.5, 4.4), (40.0, 2.8), (40.8, 0.0), (40.0, -2.8), (37.5, -4.4)]
TC, TR = (-1.55, 4.15), 1.45  # stair turret, inner radius
D0, D1 = (4.45, 5.35), (2.95, 3.85)  # stair doors in the west wall: below, above
PANES = [(.10, .16, .34), (.32, .09, .07), (.34, .25, .08), (.10, .24, .15), (.24, .24, .22), (.16, .10, .26)]


def hall():
    return unary_union([sbox(BU[0], -AV, 19.5, AV), sbox(XA, -TV, XB, TV), sbox(XB - .1, -4.4, 37.5, 4.4), Polygon([(36, 4.4), *CP, (36, -4.4)]),
                        sbox(XB - .1, 4.0, 33.5, 9.6), Polygon([(XB - .1, -4.0), (34.4, -4.0), (34.5, -6.8), (33.4, -9.6), (30.8, -10.6), (XB - .1, -9.6)])]).buffer(0)


def solid_tris(cx, mesh):
    cx.col += [x[0] for v in mesh.b.values() for x in v]


# ================================================================== walls and windows
def glass_in(m, fr, op, lights, kind, depth, rng):
    """Traceried window seen from inside: stone lattice, coloured panes in lead."""
    r = op.ring()
    reveal(m, "render", fr, r, depth, shade(WHITE, .92))
    plate(m, "stone", fr, Polygon(r).difference(unary_union(tracery(op, lights, kind, .12))), -depth + .02, -depth + .12, STONE)
    keep = m.group
    m.group = "windows"
    poly = Polygon(r)
    nx, ny = lights * 2, max(4, int((op.y1 - op.y0) / .62))
    w, h = op.w / nx, (op.y1 - op.y0) / ny
    for i in range(nx):
        for j in range(ny):
            q = sbox(op.t - op.w / 2 + i * w, op.y0 + j * h, op.t - op.w / 2 + (i + 1) * w, op.y0 + (j + 1) * h).intersection(poly)
            if q.is_empty or q.area < 1e-3 or q.geom_type != "Polygon":
                continue
            c = np.array(q.exterior.coords)[:-1]
            c = c if q.exterior.is_ccw else c[::-1]
            k = PANES[4] if rng.random() < .52 else PANES[rng.integers(0, 6)]
            fill(m, "glass", fr, [c], -depth, shade(k, rng.uniform(.6, 1.1)), (op.t - op.w * 2, op.t + op.w * 2, op.y0, op.y1))
    m.group = keep
    for y in np.arange(op.y0 + 1, op.spring + .3, 1.0):
        rect(m, "trim", fr, op.t - op.w / 2, op.t + op.w / 2, y - .015, y + .015, -depth + .03, IRON)


WINDOWS = [(4.2, AV, 2.1, 46.8, 55.1, 3, "bladder"), (10.0, AV, 2.1, 46.8, 55.1, 3, "three"), (15.8, AV, 2.1, 46.8, 55.1, 3, "bladder"),
           (4.2, -AV, 2.1, 46.8, 55.1, 3, "bladder"), (10.0, -AV, 2.1, 46.8, 55.1, 3, "three"), (15.8, -AV, 2.1, 46.8, 55.1, 3, "bladder"),
           (23.93, TV, 2.75, 49.35, 54.75, 3, "three"), (23.93, -TV, 2.75, 49.35, 54.75, 3, "three"), (31.0, 9.6, 1.35, 47.4, 55.2, 2, "circle"),
           (38.75, 3.6, 1.5, 46.9, 54.9, 2, "circle"), (40.4, 1.4, 1.5, 46.9, 54.9, 2, "circle"), (40.4, -1.4, 1.5, 46.9, 54.9, 2, "circle"), (38.75, -3.6, 1.5, 46.9, 54.9, 2, "circle"),
           (33.95, -8.2, 1.3, 47.4, 54.6, 2, "circle"), (32.1, -10.1, 1.3, 47.4, 54.6, 2, "circle")]


def walls(cx):
    m = cx.m
    m.group = "walls"
    rng = np.random.default_rng(1903)
    hp = hall()
    ring = np.array(hp.exterior.coords)[:-1]
    if not hp.exterior.is_ccw:  # seen from inside: run so that n points into the hall
        ring = ring[::-1]
    ring = ring[::-1]
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        fr, L = E(a, b)
        if L < .05:
            continue
        mid = (a + b) / 2
        if not hp.contains(Point(mid[0] + fr.n[0] * .05, mid[1] + fr.n[2] * .05)):
            fr, L = E(b, a)
        p0 = fr.o[[0, 2]]
        west = abs(a[0] - BU[0]) < .01 and abs(b[0] - BU[0]) < .01
        ops, cuts = [], []
        for u, v, w, y0, y1, n, k in WINDOWS:
            d = np.array([u, v]) - p0
            t, off = d @ fr.t[[0, 2]], d @ fr.n[[0, 2]]
            if abs(off) < .35 and w / 2 < t < L - w / 2:
                o = Pointed(t, w, y0, y1, 1.0, 7)
                ops.append(o)
                glass_in(m, fr, o, n, k, .55, rng)
        if west:
            T = lambda v: (v - p0[1]) * fr.t[2]  # noqa: E731, B023
            for (v0, v1), y0, y1 in ((D0, F, 43.9), (D1, LOFT, 49.2)):
                o = Op((T(v0) + T(v1)) / 2, v1 - v0, y0, y1, .2, 4)
                ops.append(o)
                cuts.append(o)
                band(m, "stone", fr, o.ring(), o.grow(.14, 0).ring(), 0, .04, GREY, skip_first=True)
            o = Pointed(T(0), 3.5, F, 46.0, .9, 7)
            ops.append(o)
            cuts.append(o)
            arch_band(m, fr, o, .3, .06, GREY, "stone", legs=3)
            reveal(m, "render", fr, o.ring(), 1.4, WHITE)
            g = Op(T(-6.3), 2.3, F, 44.9, .55, 6)
            ops.append(g)
            reveal(m, "render", fr, g.ring(), 1.6, WHITE)
            grille(m, fr, g)
        wall(m, "render", fr, 0, L, F - .1, TOP + .6, ops, WHITE)
        t = Mesh()
        wall(t, "x", fr, 0, L, F - .4, TOP + .6, cuts, WHITE)
        solid_tris(cx, t)
        for s0, s1 in gaps(L, [(o.t - o.w / 2, o.t + o.w / 2) for o in ops if o.y0 < F + .1]):  # skirting
            box(m, "stone", fr, s0, s1, F, F + .16, 0, .03, SLATEG, "ft")
    m.group = "floor"
    slabs(cx, hp, F)
    flat(m, "render", hp, TOP + .55, shade(WHITE, .5), up=False)
    cx.col += [t for t in (tri_flat(hp.buffer(.05), F),)]


def tri_flat(p, y):
    t = Mesh()
    flat(t, "x", p, y, (1, 1, 1))
    return np.concatenate([x[0] for v in t.b.values() for x in v])


def gaps(L, holes):
    x, out = 0.0, []
    for a, b in sorted(holes):
        if a > x:
            out.append((x, a))
        x = max(x, b)
    return out + ([(x, L)] if x < L else [])


def slabs(cx, poly, y, s=.62, col=SLATEF):
    """Square slate slabs laid on the diagonal."""
    from shapely import affinity
    rng = np.random.default_rng(4)
    p = affinity.rotate(poly, 45, origin=(20, 0))
    x0, z0, x1, z1 = p.bounds
    T, K = [], []
    for i in range(int((x1 - x0) / s) + 1):
        for j in range(int((z1 - z0) / s) + 1):
            q = sbox(x0 + i * s, z0 + j * s, x0 + (i + 1) * s, z0 + (j + 1) * s)
            if not p.intersects(q):
                continue
            if not p.contains(q):
                q = q.intersection(p)
            for g in q.geoms if hasattr(q, "geoms") else [q]:
                if g.geom_type != "Polygon" or g.area < .01:
                    continue
                t = tri_flat(affinity.rotate(g, -45, origin=(20, 0)), y)
                T.append(t)
                K.append(np.ones(t.shape) * shade(col, (1.0 if (i + j) % 2 else .84) * rng.uniform(.93, 1.07)))
    cx.m.add("stone", np.concatenate(T), np.concatenate(K))


def grille(m, fr, o):
    """Wrought-iron grille to the low chapel."""
    a, b = o.t - o.w / 2, o.t + o.w / 2
    for t in np.linspace(a + .08, b - .08, 15):
        tube(m, "trim", [fr(t, F, -.2), fr(t, F + 1.5, -.2), fr(t, o.top(t), -.2)], .012, IRON, 4, caps=False)
    for y in (F + .15, F + 1.15, F + 2.2):
        box(m, "trim", fr, a, b, y, y + .04, -.22, -.18, IRON, "flrtd")
    for t in np.linspace(a + .24, b - .24, 7):
        for k in range(2):
            y = F + 1.3 + k * .42
            s = np.linspace(0, 1.5 * np.pi, 7)
            tube(m, "trim", [fr(t + .10 * np.cos(q) * (1 - q / 9), y + .12 * np.sin(q) * (1 - q / 9) + .1, -.19) for q in s], .008, IRON, 4, caps=False)


# ================================================================== vaults and pillars
K9 = .92
prof = lambda s: np.sqrt(np.maximum(K9 ** 2 - (np.abs(s) / 2 + K9 - .5) ** 2, 0)) / np.sqrt(K9 ** 2 - (K9 - .5) ** 2)  # noqa: E731


def vault(m, u0, u1, v0, v1, spring, crown, ribs=True, n=14):
    a = np.linspace(-1, 1, n + 1)
    X, Y = np.meshgrid(a, a, indexing="ij")
    H = np.maximum(prof(X), prof(Y))
    P = np.stack([(u0 + u1) / 2 + X * (u1 - u0) / 2, spring + H * (crown - spring), (v0 + v1) / 2 + Y * (v1 - v0) / 2], -1)
    c = .70 + .30 * H ** 2
    A, B, D, G = (P[:-1, :-1], P[1:, :-1], P[1:, 1:], P[:-1, 1:])
    ca, cb, cd, cg = c[:-1, :-1], c[1:, :-1], c[1:, 1:], c[:-1, 1:]
    T = np.concatenate([np.stack([A, B, D], 2).reshape(-1, 3, 3), np.stack([A, D, G], 2).reshape(-1, 3, 3)])
    K = np.concatenate([np.stack([ca, cb, cd], 2).reshape(-1, 3), np.stack([ca, cd, cg], 2).reshape(-1, 3)])
    # shorter diagonal along the groins
    flip = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])[:, 1] > 0
    T[flip], K[flip] = T[flip][:, ::-1], K[flip][:, ::-1]
    m.add("render", T, K[..., None] * np.asarray(WHITE), crease=50)
    if not ribs:
        return
    q = np.linspace(-1, 1, 19)
    mu, mv = (u0 + u1) / 2, (v0 + v1) / 2
    for sg in (-1, 1):
        L = np.column_stack([mu + q * (u1 - u0) / 2, spring + prof(q) * (crown - spring) - .06, mv + sg * q * (v1 - v0) / 2])
        tube(m, "render", L, .085, shade(WHITE, 1.0), 6, caps=False)
        tube(m, "trim", L[8:11] + UP3 * -.004, .092, RED, 6, caps=False)
    lathe(m, "trim", (mu, crown - .26, mv), [(.02, 0), (.20, .03), (.24, .10), (.16, .2)], RED, 10)
    lathe(m, "trim", (mu, crown - .28, mv), [(.004, 0), (.09, .01), (.10, .04)], GOLD, 8)


def rib(m, p, q, spring, crown, r=.2, col=GREY, mat="stone"):
    """Transverse arch from plan point p to q."""
    s = np.linspace(-1, 1, 17)
    p, q = np.array(p, float), np.array(q, float)
    X = (p + q) / 2 + np.outer(s, (q - p) / 2)
    tube(m, mat, np.column_stack([X[:, 0], spring + prof(s) * (crown - spring) - r * .55, X[:, 1]]), r, col, 8, caps=False)


def pillar(cx, u, v, top, r=.40, half=None):
    """Clustered pillar: core and eight shafts, red foot, red and white capital."""
    m = cx.m
    lathe(m, "stone", (u, F, v), [(r + .30, 0), (r + .30, .22), (r + .22, .28), (r + .22, .52), (r + .14, .62)], shade(GREY, .85), 8)
    lathe(m, "trim", (u, F, v), [(r + .15, .60), (r + .17, .68), (r + .1, .78), (r + .02, .84)], RED, 16)
    lathe(m, "stone", (u, F, v), [(r, .8), (r, top - F)], PIER, 16)
    for k in range(8):
        a = k * np.pi / 4
        c = (u + (r + .03) * np.cos(a), v + (r + .03) * np.sin(a))
        lathe(m, "stone", (c[0], F, c[1]), [(.10, .8), (.10, top - F)], shade(PIER, 1.05), 7)
    for y in np.arange(F + 1.5, top - .6, .78):  # bed joints
        lathe(m, "stone", (u, y, v), [(r + .006, 0), (r + .006, .012)], shade(PIER, .7), 16)
    lathe(m, "trim", (u, top - .55, v), [(r + .13, 0), (r + .15, .05)], RED, 16)
    lathe(m, "stone", (u, top - .5, v), [(r + .10, 0), (r + .14, .15), (r + .26, .38), (r + .30, .42)], WHITE, 16)
    lathe(m, "trim", (u, top - .08, v), [(r + .31, 0), (r + .33, .04), (r + .33, .10), (r + .1, .12)], RED, 16)
    cx.solid(Polygon(octagon((u, v), r + .16)), F - .2, top, False)


def vaults(cx):
    m = cx.m
    m.group = "vaults"
    sn, cn, sa, ca = 51.0, TOP, 51.4, 56.3
    for u0, u1 in zip(BU, BU[1:]):
        vault(m, u0, u1, -NV, NV, sn, cn)
        for s in (-1, 1):
            vault(m, u0, u1, *sorted((s * NV, s * AV)), sa, ca)
            rib(m, (u0, s * NV), (u1, s * NV), sn, cn - .1, .26)
    for u in BU[1:]:
        rib(m, (u, -NV), (u, NV), sn, cn, .24)
        for s in (-1, 1):
            rib(m, (u, s * NV), (u, s * AV), sa, ca, .2)
    x0, x1 = BU[3], 29.0
    vault(m, x0, x1, -NV, NV, sn, cn, n=18)
    rib(m, (x1, -NV), (x1, NV), sn, cn, .26)
    for s in (-1, 1):
        rib(m, (x0, s * NV), (x1, s * NV), sn, cn, .24)
        vault(m, x0, x1, *sorted((s * NV, s * TV)), sn, cn, n=18)
        vault(m, x1, 33.6 if s > 0 else 34.6, *sorted((s * NV, s * (9.7 if s > 0 else 10.7))), sa, ca)
        rib(m, (x1, s * NV), (x1, s * 9.6), sa, ca, .2)
    vault(m, x1, 35.4, -4.4, 4.4, sn, cn)
    rib(m, (35.4, -4.4), (35.4, 4.4), sn, cn, .16)
    # apse: webs from the boss down to the corners
    c = np.array([36.2, 0.0])
    pts = [(35.4, 4.4), *CP, (35.4, -4.4)]
    for a, b in zip(pts, pts[1:]):
        a, b = np.array(a), np.array(b)
        n = 8
        for i in range(n):
            for j in range(n):
                def P(k, q):
                    g = k / n  # 0 at the boss, 1 at the wall
                    w = q / n * 2 - 1
                    e = c + (a + (b - a) * q / n - c) * g
                    return np.array([e[0], sn + (cn - sn) * max(prof(g), prof(w) * .93 * g ** .5), e[1]])
                q4 = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]
                if i == 0:
                    q4 = [q4[0], q4[1], q4[2]]
                faced(m, "render", q4, (0, -1, 0), shade(WHITE, .72 + .28 * (1 - i / n)))
    for p in pts:
        g = np.linspace(0, 1, 10)
        L = np.array([[*(c + (np.array(p) - c) * k)[:1], sn + (cn - sn) * prof(k) - .06, (c + (np.array(p) - c) * k)[1]] for k in g])
        tube(m, "render", L, .085, WHITE, 6, caps=False)
    lathe(m, "trim", (c[0], cn - .28, 0), [(.02, 0), (.22, .03), (.26, .12), (.16, .24)], RED, 10)
    m.group = "pillars"
    for s in (-1, 1):
        for u in BU[1:3]:
            pillar(cx, u, s * NV, sn)
        for u in (x0, x1):
            pillar(cx, u, s * NV, sn, .52)
        shafts = [(u, s * AV, sa) for u in BU[1:3]] + [(BU[0], s * NV, sn), (BU[0], s * AV, sa), (BU[3], s * AV, sa), (x0 + .5, s * TV, sn), (XB, s * TV, sn), (35.4, s * 4.4, sn)]
        shafts += [(p[0], p[1], sn) for p in CP if p[1] * s > 0 or (p[1] == 0 and s > 0)]
        for u, v, y in shafts:
            lathe(m, "stone", (u, F, v), [(.27, 0), (.27, .3), (.17, .45), (.14, .5), (.14, y - F - .4), (.24, y - F - .05), (.27, y - F)], shade(PIER, 1.02), 10)
            lathe(m, "trim", (u, y - .06, v), [(.28, 0), (.29, .07)], RED, 10)


# ================================================================== west end: tower hall, gallery, stair, organ
def west(cx):
    m = cx.m
    m.group = "porch"
    room(cx, sbox(-5.6, -2.5, -.4, 2.5), F, 46.9, [((-.4, 0), 3.5, F, 46.0)])
    flat(m, "stone", sbox(-.4, -1.75, 1.0, 1.75), F + .002, SLATEF)
    cx.col.append(tri_flat(sbox(-.45, -1.75, 1.05, 1.75), F))
    for s in (-1, 1):
        cx.solid(sbox(-.4, min(s * 1.75, s * 1.95), 1.0, max(s * 1.75, s * 1.95)), F, 46)
    fr = Frame((-5.6, 0, 0), (0, 0, -1))  # main door from inside
    for q in (-1, 1):
        a, b = sorted((q * .01, q * .9))
        box(m, "trim", fr, a, b, F, 44.25, 0, .08, lin("#45484A"), "flrt")
    box(m, "trim", fr, -1.02, 1.02, 44.25, 44.4, 0, .12, WOOD2, "flrtd")
    tube(m, "trim", [(-3, 46.9, 0), (-3, 46, 0), (-3, 45.2, 0)], .008, IRON, 4)
    lathe(m, "glass", (-3, 44.75, 0), [(.02, 0), (.17, .08), (.17, .4), (.02, .46)], (.9, .62, .32), 10)
    cx.light(-3, 44.9, 0, -3, F, 0, "pendant", .4)
    # glass screen between tower hall and nave
    m.group = "screen"
    f = Frame((1.06, 0, 0), (0, 0, -1))
    op = Pointed(0, 3.5, F, 46.0, .9, 7)
    for t in (-1.72, -.92, 0, .92, 1.72):
        box(m, "trim", f, t - .035, t + .035, F, op.top(max(min(t, 1.7), -1.7)) - .03, -.04, .04, WOOD2, "flrb")
    for y in (F + .05, F + 1.0, F + 2.3, F + 2.42):
        box(m, "trim", f, -1.72, 1.72, y - .04, y + .04, -.035, .035, WOOD2, "ftbd")
    for t in (-.1, .1):
        tube(m, "trim", [f(t, F + .85, .08), f(t, F + 1.1, .09), f(t, F + 1.35, .08)], .014, lin("#B79A55"), 5)
    cx.solid(sbox(1.0, -1.75, 1.12, 1.75), F, 46)
    gallery(cx)
    stair(cx)
    organ(cx)


def room(cx, poly, y0, y1, openings=(), col=WHITE):
    """Plain side room: floor, ceiling, walls seen from inside; openings: ((u, v) on the wall, width, y0, y1)."""
    m = cx.m
    ring = np.array(poly.exterior.coords)[:-1]
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        fr, L = E(a, b)
        mid = (a + b) / 2
        if not poly.contains(Point(mid[0] + fr.n[0] * .05, mid[1] + fr.n[2] * .05)):
            fr, L = E(b, a)
        p0 = fr.o[[0, 2]]
        ops = []
        for c, w, h0, h1 in openings:
            d = np.array(c) - p0
            if abs(d @ fr.n[[0, 2]]) < .1:
                ops.append(Op(d @ fr.t[[0, 2]], w, h0, h1, .2 if w < 2 else 1.4, 6))
        wall(m, "render", fr, 0, L, y0 - .05, y1, ops, col)
        t = Mesh()
        wall(t, "x", fr, 0, L, y0 - .05, y1, ops, col)
        solid_tris(cx, t)
    flat(m, "stone", poly, y0, SLATEF)
    flat(m, "render", poly, y1, shade(col, .8), up=False)
    cx.col.append(tri_flat(poly.buffer(.05), y0))


def gallery(cx):
    m = cx.m
    m.group = "gallery"
    u0, u1, v = 1.0, 7.0, NV + .1
    y0 = 46.55
    flat(m, "trim", sbox(u0, -v, u1, v), LOFT, WOOD)
    for i, a in enumerate(np.arange(-v, v - .1, .16)):  # boards
        box(m, "trim", Frame((u0, 0, a), (1, 0, 0)), 0, u1 - u0 - .14, LOFT, LOFT + .012, 0, .16, shade(WOOD, .82 + .2 * ((i * 7) % 5) / 5), "t")
    flat(m, "render", sbox(u0, -v, u1, v), y0, WHITE, up=False)
    cx.solid(sbox(u0, -v, u1, v), y0, LOFT)
    # front with three pointed arches on two columns, trefoils in the spandrels
    fr, L = E((u1, v), (u1, -v))
    c = L / 2
    arches = [Pointed(c, 3.5, F, 46.0, .72, 8), Pointed(c - 3.05, 1.7, F, 45.6, 1.0, 7), Pointed(c + 3.05, 1.7, F, 45.6, 1.0, 7)]
    body = Polygon([(.15, F), (L - .15, F), (L - .15, LOFT), (.15, LOFT)])
    tre = [foil(c + s * 2.02, 46.1, .26, 3, np.pi / 2) for s in (-1, 1)] + [foil(c + s * 4.0, 46.2, .2, 3, np.pi / 2) for s in (-1, 1)]
    legs = [sbox(t0, F - 1, t1, 44.0) for t0, t1 in ((-1, .3), (c - 2.28, c - 1.7), (c + 1.7, c + 2.28), (L - .3, L + 1))]
    g = body.difference(unary_union([*(Polygon(a.ring()) for a in arches), *tre])).difference(unary_union(legs))
    plate(m, "render", fr, g, -.35, 0, WHITE, back=True)
    for q in tre:
        plate(m, "trim", fr, q, -.1, -.06, RED, edges=False)
    for a, n in zip(arches, (.05, .05, .05)):
        arch_band(m, fr, a, .13, n, GREY, "stone", legs=0)
    for s in (-1, 1):
        p = fr(c + s * 1.99, F, -.17)
        lathe(m, "stone", p, [(.30, 0), (.30, .25), (.2, .4), (.15, .46), (.15, 2.0), (.26, 2.32), (.30, 2.4), (.30, 2.46)], PIER, 12)
        lathe(m, "trim", p, [(.29, 2.38), (.32, 2.41), (.32, 2.5)], RED, 12)
        cx.solid(Point(p[0], p[2]).buffer(.25, quad_segs=2), F, 44.1)
    box(m, "stone", fr, 0, L, LOFT - .22, LOFT, -.35, .1, GREY, "flrtd")
    # parapets: front and both sides
    H = 1.02
    for a, b in (((u1, v), (u1, -v)), ((u0 + .1, v), (u1, v)), ((u1, -v), (u0 + .1, -v))):
        f, l = E(a, b)
        n = max(1, round((l - .3) / .82))
        s = (l - .3) / n
        q = [foil(.15 + (i + .5) * s, LOFT + .5, .31, 4, np.pi / 4) for i in range(n)]
        if a[0] == b[0]:
            q = [k for k in q if abs(k.centroid.x - l / 2) > 1.35]
        plate(m, "render", f, Polygon([(0, LOFT), (l, LOFT), (l, LOFT + H), (0, LOFT + H)]).difference(unary_union(q)), -.16, 0, WHITE, back=True)
        for i in range(n + 1):
            box(m, "render", f, max(.15 + i * s - .05, 0), min(.15 + i * s + .05, l), LOFT, LOFT + H, 0, .04, WHITE, "flr")
        box(m, "trim", f, 0, l, LOFT + H, LOFT + H + .08, -.22, .06, WOOD2, "flrbtd")
        cx.solid(Polygon([(f(t, 0, k)[0], f(t, 0, k)[2]) for t, k in ((0, 0), (l, 0), (l, -.18), (0, -.18))]), LOFT, LOFT + H + .08)


def ang(k0, k1, n):
    return np.linspace(k0, k1, n + 1)


A0, A1 = np.radians(31), np.radians(31 + 658)  # foot and head of the spiral, turning over south


def stair_height(a):
    """Height of the ramp under the treads at angle a (flat for the first and last 24 degrees)."""
    e = np.radians(24)
    return F + (LOFT - F) * np.clip((a - A0 - e) / (A1 - A0 - 2 * e), 0, 1)


def stair(cx):
    m = cx.m
    m.group = "stair"
    c, r, rn = TC, TR, .15
    P = lambda a, q: (c[0] + q * np.cos(a), c[1] + q * np.sin(a))  # noqa: E731
    risers = 30
    e = np.radians(24)
    ks = np.concatenate([[A0 - .35], np.linspace(A0 + e, A1 - e, risers + 1)[:-1], [A1 + .35]])
    hs = [F] + [F + (LOFT - F) * (i + 1) / risers for i in range(risers)]
    st = lin("#9A9184")
    for a0, a1, h in zip(ks, ks[1:], hs):
        n = 4 if a1 - a0 > .7 else 1
        for b0, b1 in zip(ang(a0, a1, n), ang(a0, a1, n)[1:]):
            q = [P(b0, rn), P(b0, r), P(b1, r), P(b1, rn)]
            faced(m, "stone", [(x, h, z) for x, z in q], UP3, shade(st, 1.0))
            faced(m, "stone", [(x, h - .2, z) for x, z in q], -UP3, shade(st, .7))
        if h > F:
            q = [P(a0, rn), P(a0, r)]
            faced(m, "stone", [(q[0][0], h - .2, q[0][1]), (q[1][0], h - .2, q[1][1]), (q[1][0], h, q[1][1]), (q[0][0], h, q[0][1])], (np.sin(a0), 0, -np.cos(a0)), shade(st, .8))
    lathe(m, "stone", (c[0], F, c[1]), [(rn, 0), (rn, 8.7)], PIER, 10)
    # ramp for walking
    T = []
    k = np.linspace(A0 - .35, A1 + .35, 100)
    for a, b in zip(k, k[1:]):
        q = [(*P(a, .02), stair_height(a)), (*P(a, r + .1), stair_height(a)), (*P(b, r + .1), stair_height(b)), (*P(b, .02), stair_height(b))]
        T += faced(Mesh(), "x", [(x, h, z) for x, z, h in q], UP3, (1, 1, 1))
    cx.col.append(np.array(T))
    cx.solid(Point(c).buffer(rn, quad_segs=2), F, 50.3)
    # round wall with the two doors, handrail rope, slit windows of the outside
    top = 50.3
    W_ = []
    for a, b in zip(ang(0, 2 * np.pi, 48), ang(0, 2 * np.pi, 48)[1:]):
        p, q = P(a, r), P(b, r)
        mid = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        cut = []
        if mid[0] > c[0]:
            if D0[0] - .02 < mid[1] < D0[1] + .02:
                cut = [(F, 43.9)]
            if D1[0] - .02 < mid[1] < D1[1] + .02:
                cut = [(LOFT, 49.2)]
        y = F - .1
        for lo, hi in [*cut, (top, top)]:
            if lo > y:
                want = (c[0] - mid[0], 0, c[1] - mid[1])
                W_ += faced(m, "render", [(p[0], y, p[1]), (q[0], y, q[1]), (q[0], lo, q[1]), (p[0], lo, p[1])], want, shade(WHITE, .9))
            y = hi
    cx.col.append(np.array(W_))
    flat(m, "render", Point(c).buffer(r, quad_segs=12), top, shade(WHITE, .7), up=False)
    k = np.linspace(A0 + .5, A1 - .5, 60)
    tube(m, "trim", [(c[0] + (r - .06) * np.cos(a), stair_height(a) + .95, c[1] + (r - .06) * np.sin(a)) for a in k], .022, lin("#8E6B3E"), 6)
    # passages through the wall
    for (v0, v1), y0, y1 in ((D0, F, 43.9), (D1, LOFT, 49.2)):
        du = np.sqrt(r * r - (max(abs(v0 - c[1]), abs(v1 - c[1]))) ** 2)
        a, b = c[0] + du - .02, 1.0
        flat(m, "stone", sbox(a - .3, v0, b, v1), y0 + .002, st)
        flat(m, "render", sbox(a, v0, b, v1), y1, shade(WHITE, .8), up=False)
        cx.col.append(tri_flat(sbox(a - .3, v0 - .02, b + .05, v1 + .02), y0))
        for v, s in ((v0, 1), (v1, -1)):
            t = faced(m, "render", [(a, y0, v), (b, y0, v), (b, y1, v), (a, y1, v)], (0, 0, s), WHITE)
            cx.col.append(np.array(t))
    # the oak door below stands open against the wall
    f = Frame((1.03, 0, D0[1] + .08), (0, 0, 1))
    f = Frame((1.03, 0, D0[1] + 1.0), (0, 0, -1))
    box(m, "trim", f, 0, .88, F + .02, 43.75, .03, .08, WOOD2, "flrtb")
    for y in (F + .4, F + 1.7):
        box(m, "trim", f, .05, .86, y, y + .06, .08, .092, IRON, "ftd")
    lathe(m, "glass", (c[0], 49.7, c[1]), [(.01, 0), (.09, .04), (.09, .16), (.01, .2)], (.7, .5, .28), 8)
    cx.light(c[0], 49.6, c[1], c[0], F, c[1], "stair", .25)


def pipes(m, fr, t0, t1, y, tops, rng, n=None, r=None, d=0.0, col=PIPE):
    """Row of display pipes; tops = function of the relative place 0..1 -> height."""
    n = n or max(3, int((t1 - t0) / .13))
    w = (t1 - t0) / n
    for i in range(n):
        t, x = t0 + (i + .5) * w, (i + .5) / n
        q = (w / 2 - .008) if r is None else r
        h = tops(x)
        mouth = .32 + .10 * abs(2 * x - 1)
        lathe(m, "trim", fr(t, y, d), [(q * .35, 0), (q, mouth), (q, h - y), (q * .85, h - y)], shade(col, rng.uniform(.93, 1.07)), 9, 60)
        faced(m, "trim", [fr(t - q * .55, y + mouth + .02, d + q * .98), fr(t + q * .55, y + mouth + .02, d + q * .98), fr(t, y + mouth + .02 + q * 2.4, d + q * 1.03)], fr.n, lin("#33363A"))


def organ(cx):
    """Main case at the west wall, small case in the parapet, console between them."""
    m = cx.m
    m.group = "organ"
    rng = np.random.default_rng(1908)
    fr = Frame((2.35, 0, 0), (0, 0, -1))  # faces the altar
    y0, D = LOFT, -1.05
    # lower case: panels
    box(m, "trim", fr, -2.45, 2.45, y0, y0 + 2.1, D, 0, CASE, "flrt")
    for i in range(8):
        a = -2.4 + i * .6
        box(m, "trim", fr, a + .06, a + .54, y0 + .25, y0 + 1.75, 0, .02, shade(CASE, .93), "flrtd")
        o = Pointed(a + .3, .36, y0 + .38, y0 + 1.6, 1, 4)
        arch_band(m, fr.at(0, 0, .02), o, .035, .015, GOLD, "trim", legs=.8)
    box(m, "trim", fr, -2.55, 2.55, y0 + 2.1, y0 + 2.24, D, .1, CASE, "flrtd")
    b = y0 + 2.24
    # outer towers, inner fields, tall middle (photo)
    parts = [(-2.45, -1.65, 53.0, "tower"), (-1.6, -.85, 52.9, "field"), (-.8, .8, 54.4, "middle"), (.85, 1.6, 52.9, "field"), (1.65, 2.45, 53.0, "tower")]
    for a, e, top, kind in parts:
        n = .12 if kind != "field" else 0
        g = fr.at(0, 0, n)
        c = (a + e) / 2
        w = e - a
        box(m, "trim", g, a, e, b, top, D - n, -.35, shade(CASE, .5), "f")
        for t0, t1 in ((a, a + .07), (e - .07, e)):
            box(m, "trim", g, t0, t1, b, top, D, 0, CASE, "flr")
        if kind == "middle":
            o = Pointed(c, w - .14, b, top - .1, .95, 8)
            plate(m, "trim", g, Polygon([(a, top - 2.0), (e, top - 2.0), (e, top - .4), (c, top + .75), (a, top - .4)]).difference(Polygon(o.ring())), -.08, 0, CASE)
            arch_band(m, g, o, .05, .02, GOLD, "trim", legs=.4)
            pipes(m, g, a + .1, e - .1, b + .02, lambda x: 53.0 + .95 * (1 - abs(2 * x - 1)) - .35, rng, 11, d=-.14)
            for s in (-1, 1):
                q0, q1 = g(c + s * w / 2, top - .4, 0), g(c, top + .75, 0)
                tube(m, "trim", [q0, (q0 + q1) / 2, q1], .045, CASE, 6)
                for k in np.linspace(.12, .88, 6):
                    p = q0 + (q1 - q0) * k
                    lathe(m, "trim", p, [(.03, 0), (.07, .06), (.02, .15)], GOLD, 6)
            lathe(m, "trim", g(c, top + .72, 0), [(.05, 0), (.04, .2), (.11, .28), (.04, .36), (.02, .55)], GOLD, 8)
        elif kind == "field":
            up = 1 if c < 0 else -1
            hh = lambda x, s=up: 51.5 + (.9 * x if s > 0 else .9 * (1 - x))  # noqa: E731
            pipes(m, g, a + .08, e - .08, b + .02, hh, rng, 6, d=-.14)
            P = [(a, hh(0) + .12), (e, hh(1) + .12), (e, hh(1) + .5), (a, hh(0) + .5)]
            plate(m, "trim", g, Polygon(P).difference(unary_union([foil(a + (i + .5) * w / 3, hh((i + .5) / 3) + .31, .12, 4, .4) for i in range(3)])), -.06, 0, CASE)
        else:
            pipes(m, g, a + .08, e - .08, b + .02, lambda x: 51.9 + .25 * (1 - abs(2 * x - 1)), rng, 5, d=-.12)
            plate(m, "trim", g, Polygon([(a, 52.15), (e, 52.15), (e, top), (a, top)]).difference(foil(c, 52.58, .28, 6, 0)), -.06, 0, CASE)
            for i in range(5):
                box(m, "trim", g, a + i * w / 5 + .02, a + (i + 1) * w / 5 - .02, top, top + .18, -.12, 0, CASE, "flrbt")
            for t in (a, e):
                lathe(m, "trim", g(t, top, -.05), [(.06, 0), (.06, .3), (.02, .7)], CASE, 6)
    skirt(m, "trim", sbox(1.3, -2.45, 2.0, 2.45), y0, 52.9, shade(CASE, .7))
    cx.solid(sbox(1.25, -2.5, 2.45, 2.5), LOFT, 53)
    # case in the parapet
    f = Frame((7.38, 0, 0), (0, 0, -1))
    b = LOFT + .25
    box(m, "trim", f, -1.32, 1.32, LOFT - .3, b, -.75, 0, CASE, "flrtd")
    box(m, "trim", f, -1.38, 1.38, b, b + .08, -.78, .05, CASE, "flrtd")
    for a, e, h0, h1 in ((-1.3, -.48, 48.75, 49.0), (-.44, .44, 49.2, 49.55), (.48, 1.3, 48.75, 49.0)):
        w = e - a
        for t0, t1 in ((a, a + .05), (e - .05, e)):
            box(m, "trim", f, t0, t1, b + .08, h1, -.7, 0, CASE, "flrb")
        pipes(m, f, a + .06, e - .06, b + .1, lambda x, h=h0: h - .12 - .22 * abs(2 * x - 1), rng, 7, d=-.1)
        k = 3
        zig = [(a, h1 - .28)] + [(a + w * (i + .5 * j) / k, h1 + (.22 if j else -.02)) for i in range(k) for j in (0, 1)] + [(e, h1 - .02), (e, h1 - .28)]
        plate(m, "trim", f, Polygon(zig).buffer(0), -.06, 0, CASE, back=True)
        g = Frame(f(0, 0, -.725), -f.t)  # plain panels towards the player
        band(m, "trim", g, np.array([(-e + .12, b + .3), (-a - .12, b + .3), (-a - .12, h1 - .3), (-e + .12, h1 - .3)]), np.array([(-e + .05, b + .2), (-a - .05, b + .2), (-a - .05, h1 - .2), (-e + .05, h1 - .2)]), 0, .025, shade(CASE, .9))
        for i in range(k):
            lathe(m, "trim", f(a + w * (i + .5) / k, h1 + .2, -.03), [(.02, 0), (.045, .05), (.01, .13)], GOLD, 6)
        box(m, "trim", f, a, e, b + .08, h1 - .1, -.72, -.7, CASE, "b")
    cx.solid(sbox(6.62, -1.36, 7.42, 1.36), LOFT - .3, 49.2)
    console(cx)


KEYS = 4.05  # u of the keyboards' front edge; the player sits east of it, looking west to the main case


def console(cx):
    m = cx.m
    m.group = "console"
    f = Frame((KEYS, 0, 0), (0, 0, -1))  # n = east, towards the player
    y = LOFT
    box(m, "trim", f, -.85, .85, y, y + .72, -.75, -.32, WOOD, "flrb")
    box(m, "trim", f, -.85, .85, y + .72, y + 1.28, -.75, -.42, WOOD, "flrbt")
    for s in (-1, 1):  # cheeks with the stop tabs
        a, b = sorted((s * .66, s * .85))
        box(m, "trim", f, a, b, y, y + 1.05, -.42, -.02, WOOD, "flrt")
        for i in range(6):
            for j in range(3):
                t = s * (.69 + j * .055)
                lathe(m, "trim", f(t, y + 1.05, -.36 + i * .05), [(.016, 0), (.016, .03), (.002, .032)], lin("#EDE8DA"), 6)
    for i in range(3):  # three manuals
        h, n = y + .74 + i * .085, -.05 - i * .115
        box(m, "trim", f, -.62, .62, h - .03, h, n - .15, n - .01, WOOD2, "ft")
        box(m, "trim", f, -.60, .60, h, h + .018, n - .14, n, lin("#EFECE2"), "ft")
        for k in range(36):
            t = -.60 + (k + .5) * 1.2 / 36
            box(m, "trim", f, t - .0165, t - .0155, h, h + .0185, n - .14, n + .001, lin("#55524C"), "tf")
            if k % 7 not in (2, 6):
                box(m, "trim", f, t + .009, t + .024, h + .018, h + .03, n - .14, n - .05, lin("#17181A"), "flrt")
    q = Frame(f(0, 0, -.42), f.t)  # music desk
    quad(m, "trim", q, (-.42, y + 1.12, .10), (.42, y + 1.12, .10), (.42, y + 1.45, -.04), (-.42, y + 1.45, -.04), WOOD)
    for s in (-1, 1):
        quad(m, "trim", q, (s * .15 - .13, y + 1.15, .102), (s * .15 + .13, y + 1.15, .102), (s * .15 + .13, y + 1.43, -.016), (s * .15 - .13, y + 1.43, -.016), lin("#EFEBDD"))
    tube(m, "trim", [f(-.5, y + 1.28, -.5), f(-.5, y + 1.55, -.45), f(-.3, y + 1.6, -.28)], .012, lin("#B79A55"), 5)
    lathe(m, "glass", f(-.25, y + 1.55, -.26), [(.05, 0), (.03, .06), (.01, .07)], (1.0, .75, .4), 8)
    cx.light(*f(-.25, y + 1.54, -.25), *f(0, y + .8, -.05), "music", .25)
    for i in range(27):  # pedals
        t = -.55 + i * 1.1 / 26
        blk = i % 7 in (1, 3, 5)
        box(m, "trim", f, t - .012, t + .012, y + .05, y + (.12 if blk else .085), -.30, .10 if blk else .42, WOOD2 if blk else shade(WOOD, 1.2), "flrt")
    box(m, "trim", f, -.7, .7, y + .52, y + .57, .20, .52, WOOD, "flrbtd")  # bench
    for s in (-1, 1):
        a, b = sorted((s * .64, s * .69))
        box(m, "trim", f, a, b, y, y + .52, .22, .5, WOOD, "flrb")
    cx.solid(sbox(KEYS - .76, -.86, KEYS - .02, .86), y, y + 1.3)
    cx.solid(sbox(KEYS + .2, -.7, KEYS + .52, .7), y, y + .57)


# ================================================================== furniture
def pew(cx, u, v0, v1, front=False):
    m = cx.m
    f = Frame((u, F, (v0 + v1) / 2), (0, 0, -1))  # n = east: people look that way
    w = (v1 - v0) / 2
    y = .10
    box(m, "trim", f, -w, w, 0, y, -.55, .42, shade(WOOD2, .8), "flrbt")
    quad(m, "trim", f, (-w, .52, .0), (w, .52, .0), (w, .50, -.36), (-w, .50, -.36), WOOD)
    box(m, "trim", f, -w, w, .47, .50, -.36, 0, WOOD, "fd")
    box(m, "trim", f, -w, w, y, .98, -.42, -.38, WOOD, "ftb")
    box(m, "trim", f, -w, w, .98, 1.03, -.52, -.34, WOOD, "ftbd")
    box(m, "trim", f, -w, w, .24, .28, -.72, -.56, WOOD2, "ftbd")
    for s in (-1, 1):
        P = Polygon([(-.05, 0), (.62, 0), (.62, .62), (.55, .72), (.52, .95), (.42, 1.08), (.30, .98), (.12, .62), (-.05, .55)])
        side = Frame(f(s * (w + .055), 0, 0), -f.n if s < 0 else f.n)
        flipx = Polygon([(-x if s > 0 else x, y_) for x, y_ in P.exterior.coords[:-1]])
        plate(m, "trim", side, flipx, -.05, 0, WOOD, back=True)
    cx.solid(sbox(u - .52, v0 - .05, u + .02, v1 + .05), F, F + .98)


def pew_front(cx, u, v0, v1):
    """Kneeling desk with lozenge panels before the first row."""
    m = cx.m
    f = Frame((u, F, (v0 + v1) / 2), (0, 0, -1))
    w = (v1 - v0) / 2
    box(m, "trim", f, -w, w, 0, .95, -.05, 0, WOOD, "flrbt")
    box(m, "trim", f, -w - .03, w + .03, .95, 1.0, -.16, .04, WOOD, "flrbtd")
    n = round(2 * w / .62)
    for i in range(n):
        c = -w + (i + .5) * 2 * w / n
        r = np.array([(c, .16), (c + .24, .48), (c, .80), (c - .24, .48)])
        band(m, "trim", f, (r - (c, .48)) * .8 + (c, .48), r, 0, .025, WOOD2)
    cx.solid(sbox(u - .1, v0, u + .03, v1), F, F + 1)


ROWS = np.arange(8.6, 17.9, 1.02)


def furniture(cx):
    m = cx.m
    for name, bands in (("pews_nave", ((-3.45, -.95), (.95, 3.45))), ("pews_aisles", ((-7.7, -5.0), (5.0, 7.7)))):
        for v0, v1 in bands:
            m.group = name + ("_n" if v0 < 0 else "_s")
            for u in ROWS:
                pew(cx, u, v0, v1)
            pew_front(cx, ROWS[-1] + .85, v0, v1)
    m.group = "things"
    # confessional on the south aisle wall
    f = Frame((10.0, F, AV - .02), (-1, 0, 0))
    box(m, "trim", f, -1.35, 1.35, 0, 2.35, 0, 1.05, WOOD2, "lrt")
    for a, b in ((-1.35, -1.22), (-.5, -.38), (.38, .5), (1.22, 1.35)):
        box(m, "trim", f, a, b, 0, 2.35, .95, 1.05, WOOD, "flr")
    box(m, "trim", f, -1.42, 1.42, 2.2, 2.45, 0, 1.12, WOOD, "flrtd")
    for i in range(3):
        c = (i - 1) * .86
        plate(m, "trim", f, Polygon([(c - .4, 2.45), (c + .4, 2.45), (c, 2.95)]).difference(foil(c, 2.62, .1, 3, np.pi / 2)), .9, 1.0, WOOD, back=True)
    box(m, "trim", f, -.38, .38, 0, 2.2, .85, .92, WOOD, "f")
    for s in (-1, 1):  # curtains; the left compartment is open behind
        for k in range(8):
            t = s * .86 - .34 + k * .097
            lathe(m, "trim", f(t, .12, .9), [(.05, 0), (.045, 1.0), (.04, 2.05)], shade(CLOTH, .8 + .3 * (k % 2)), 6, 60)
    cx.solid(sbox(8.62, AV - 1.05, 9.2, AV), F, F + 2.3)
    cx.solid(sbox(9.55, AV - 1.05, 11.38, AV), F, F + 2.3)
    cx.solid(sbox(8.62, AV - .3, 11.38, AV), F, F + 2.3)
    # literature rack, font, candle stand, notice table
    f = Frame((1.04, F, 7.6), (0, 0, -1))
    for i in range(4):
        quad(m, "trim", f, (-.7, .7 + i * .33, .30 - i * .05), (.7, .7 + i * .33, .30 - i * .05), (.7, .95 + i * .33, .14 - i * .03), (-.7, .95 + i * .33, .14 - i * .03), WOOD)
        for k in range(6):
            t = -.6 + k * .235
            quad(m, "trim", f, (t, .72 + i * .33, .305 - i * .05), (t + .15, .72 + i * .33, .305 - i * .05), (t + .15, .93 + i * .33, .17 - i * .03), (t, .93 + i * .33, .17 - i * .03), lin(("#D8C9A0", "#A8B9C8", "#C98F6B", "#DADAD2")[(i + k) % 4]))
    box(m, "trim", f, -.74, .74, 0, .66, 0, .32, WOOD2, "flrt")
    cx.solid(sbox(1.0, 6.85, 1.38, 8.35), F, F + 1.9)
    lathe(m, "stone", (4.0, F, 6.3), [(.62, 0), (.62, .15), (.32, .22), (.26, .7), (.55, .92), (.58, 1.05), (.5, 1.08)], GREY, 8)
    lathe(m, "trim", (4.0, F, 6.3), [(.5, 1.06), (.42, 1.2), (.12, 1.34), (.03, 1.5)], BRONZE, 8)
    cx.solid(Point(4.0, 6.3).buffer(.6, quad_segs=2), F, F + 1.1)
    doors(cx)
    sanctuary(cx)
    lady_chapel(cx)
    # pendant lamps: cylinders on long wires
    m.group = "lamps"
    for u in (4.0, 10.0, 16.0, 24.0):
        for v in (-2.3, 2.3) if u > 5 else ():
            pend(cx, u, v, 56.0)
        for v in (-6.7, 6.7):
            if u < 20:
                pend(cx, u, v, 55.4)
    for v in (-10.5, 10.5):
        pend(cx, 24.0, v, 56.0)


def pend(cx, u, v, top, y=46.6):
    m = cx.m
    tube(m, "trim", [(u, top, v), (u, (top + y) / 2, v), (u, y + .55, v)], .006, IRON, 3, caps=False)
    lathe(m, "trim", (u, y, v), [(.13, .5), (.13, .56), (.02, .6)], lin("#B79A55"), 10)
    lathe(m, "glass", (u, y, v), [(.01, 0), (.125, .01), (.125, .5)], (1.0, .74, .42), 10)
    cx.light(u, y - .05, v, u, F, v, "pendant", .8)


def leaf(m, fr, t, w, h, col, two=False, arch=True):
    """A door seen from inside, on the wall."""
    n = 2 if two else 1
    for i in range(n):
        a, b = t - w / 2 + i * w / n, t - w / 2 + (i + 1) * w / n
        box(m, "trim", fr, a + .01, b - .01, F + .01, F + h, 0, .07, col, "flrt")
        for k in range(1, 5):
            x = a + (b - a) * k / 5
            box(m, "trim", fr, x - .006, x + .006, F + .02, F + h - .02, .07, .074, shade(col, .6), "f")
    box(m, "stone", fr, t - w / 2 - .16, t - w / 2, F, F + h + .16, 0, .1, GREY, "flrt")
    box(m, "stone", fr, t + w / 2, t + w / 2 + .16, F, F + h + .16, 0, .1, GREY, "flrt")
    box(m, "stone", fr, t - w / 2, t + w / 2, F + h, F + h + .16, 0, .1, GREY, "ftd")
    tube(m, "trim", [fr(t + (w / 2 - .12 if not two else .08), F + 1.05, .07), fr(t + (w / 2 - .12 if not two else .08), F + 1.05, .13), fr(t + (w / 2 - .26 if not two else .22), F + 1.05, .13)], .013, lin("#B79A55"), 5)


def doors(cx):
    m = cx.m
    leaf(m, Frame((ND, 0, -AV), (1, 0, 0)), 0, 1.55, 2.55, lin("#55645C"), True)
    leaf(m, Frame((23.93, 0, TV), (-1, 0, 0)), 0, 1.5, 2.9, WOOD2, True)
    leaf(m, Frame((31.6, 0, 9.6), (-1, 0, 0)), 0, 1.0, 2.15, WOOD2)
    box(m, "glass", Frame((ND, 0, -AV), (1, 0, 0)), -.2, .2, F + 2.8, F + 2.95, 0, .06, (.05, .55, .16), "flrtd")  # exit light
    cx.light(ND, F + 2.85, -AV + .15, ND, F, -AV + 1.2, "exit", .12)


def sanctuary(cx):
    m = cx.m
    m.group = "sanctuary"
    p = hall().intersection(sbox(27.3, -4.35, 42, 4.35))
    q = hall().intersection(sbox(27.7, -4.35, 42, 4.35))
    for poly, y0, y1 in ((p, F, F + .15), (q, F + .15, F + .30)):
        skirt(m, "stone", poly, y0, y1, GREY)
        flat(m, "stone", poly, y1, shade(GREY, 1.05 if y1 > F + .2 else .95))
    cx.solid(p, F - .1, F + .15)
    cx.solid(q, F - .1, F + .30)
    y = F + .30
    f = Frame((31.0, y, 0), (0, 0, 1))  # altar: n = west, towards the people
    box(m, "stone", f, -1.05, 1.05, 0, .88, -.4, .4, PIER, "flrb")
    box(m, "stone", f, -1.2, 1.2, .88, 1.0, -.5, .5, PIER, "flrbtd")
    box(m, "trim", f, -.8, .8, .14, .76, .4, .425, BRONZE, "flrtd")
    for i in range(7):  # little figures of the relief
        t = -.66 + i * .22
        lathe(m, "trim", f(t, .2, .43), [(.05, 0), (.045, .22), (.06, .3), (.02, .36), (.035, .4), (.01, .46)], shade(BRONZE, 1.35), 7)
    box(m, "trim", f, -1.2, 1.2, 1.0, 1.008, -.5, .5, lin("#EDEAE2"), "t")
    cx.solid(sbox(30.5, -1.2, 31.5, 1.2), y, y + 1)
    for v in (-1.75, 1.75):  # floor candlesticks
        lathe(m, "trim", (31.0, y, v), [(.16, 0), (.14, .04), (.03, .08), (.03, .95), (.09, 1.0), (.09, 1.03)], BRONZE, 8)
        lathe(m, "trim", (31.0, y, v), [(.04, 1.03), (.04, 1.4), (.005, 1.41)], lin("#EFE9D6"), 8)
    # eagle lectern on the north side
    x, z = 28.6, -2.7
    lathe(m, "trim", (x, y, z), [(.26, 0), (.22, .06), (.06, .14), (.05, .85), (.10, .92), (.12, 1.0)], BRONZE, 8)
    f = Frame((x, y, z), (0, 0, 1))
    for s in (-1, 1):
        tube(m, "trim", [f(0, 1.05, .05), f(s * .16, 1.22, .10), f(s * .34, 1.32, .02)], [.07, .06, .015], BRONZE, 6)
    tube(m, "trim", [f(0, 1.0, .06), f(0, 1.18, .14), f(0, 1.30, .22)], [.09, .07, .02], BRONZE, 7)
    quad(m, "trim", f, (-.27, 1.36, .16), (.27, 1.36, .16), (.27, 1.20, -.22), (-.27, 1.20, -.22), BRONZE)
    faced(m, "trim", [f(-.24, 1.375, .14), f(.24, 1.375, .14), f(.24, 1.225, -.2), f(-.24, 1.225, -.2)], UP3, lin("#EFEBDD"))
    cx.solid(Point(x, z).buffer(.28, quad_segs=2), y, y + 1.2)
    # tabernacle pillar with the red lamp, seats
    f = Frame((38.2, y, 0), (0, 0, 1))
    box(m, "stone", f, -.32, .32, 0, 1.15, -.3, .3, PIER, "flrbt")
    box(m, "trim", f, -.27, .27, 1.15, 1.75, -.25, .25, GOLD, "flrbt")
    lathe(m, "trim", f(0, 1.75, 0), [(.3, 0), (.03, .35), (.02, .5)], GOLD, 4)
    cx.solid(sbox(37.9, -.32, 38.5, .32), y, y + 1.8)
    lathe(m, "glass", (38.2, y + 2.55, 1.5), [(.03, 0), (.07, .05), (.07, .18), (.05, .2)], (1.0, .10, .05), 8)
    tube(m, "trim", [(38.2, 55, 1.5), (38.2, 50, 1.5), (38.2, y + 2.75, 1.5)], .006, IRON, 3)
    cx.light(38.2, y + 2.6, 1.5, 37.0, y, 1.0, "sanctuary", .25)
    for v in (-3.7, -3.0, 3.0, 3.7):
        f = Frame((33.0, y, v), (1, 0, 0) if v < 0 else (-1, 0, 0))
        box(m, "trim", f, -.27, .27, 0, .45, -.25, .25, WOOD, "flrbt")
        box(m, "trim", f, -.27, .27, .45, 1.05, -.25, -.19, WOOD, "flrbt")


def lady_chapel(cx):
    """The low chapel behind the grille: candles, dark Madonna in a niche. Seen through the bars only."""
    m = cx.m
    m.group = "lady_chapel"
    P = Polygon([(-.6, -4.0), (-.6, -11.7), (-1.9, -13.0), (-4.1, -13.0), (-5.3, -11.7), (-5.3, -4.0)])
    room(cx, P, F, 46.3, [((-.6, -6.3), 2.3, F, 44.9)], shade(WHITE, .9))
    flat(m, "stone", sbox(-.6, -7.45, 1.0, -4.9), F + .002, SLATEF)
    f = Frame((-3.0, F, -12.95), (1, 0, 0))
    box(m, "stone", f, -1.0, 1.0, 0, 1.0, 0, .7, PIER, "flrt")
    lathe(m, "trim", (-3.0, F + 1.0, -12.6), [(.20, 0), (.24, .1), (.17, .6), (.13, .8), (.05, .86), (.085, .95), (.08, 1.05), (.02, 1.12)], lin("#2F211A"), 10)
    lathe(m, "trim", (-3.0, F + 1.0, -12.6), [(.26, .02), (.30, .1), (.19, .58), (.14, .76)], lin("#3C4E86"), 10)
    lathe(m, "trim", (-3.0, F + 2.10, -12.6), [(.07, 0), (.10, .12), (.09, .12)], GOLD, 8)
    f = Frame((-.95, F, -7.9), (0, 0, 1))  # n = west
    for r in range(3):
        box(m, "trim", f, -.6, .6, .8 + r * .1, .83 + r * .1, .1 + (2 - r) * .2, .28 + (2 - r) * .2, IRON, "flrtd")
        for k in range(8):
            c = f(-.52 + k * .15, .83 + r * .1, .19 + (2 - r) * .2)
            if (k * 5 + r * 3) % 4:
                lathe(m, "trim", c, [(.022, 0), (.022, .05), (.003, .052)], lin("#C9302A"), 6)
                lathe(m, "glass", c + UP3 * .055, [(.002, 0), (.011, .015), (.002, .05)], (1.0, .62, .2), 5)
    for t in (-.55, .55):
        box(m, "trim", f, t - .02, t + .02, 0, .83, .3, .34, IRON, "flrb")
    cx.light(-1.4, F + 1.35, -7.9, -3.0, F + 1, -9, "candle", .5)
    cx.light(-1.2, F + 1.4, -6.6, 2.5, F, -6.2, "candle", .4)
    cx.col.append(np.array(faced(Mesh(), "x", [(1.0, F, -7.5), (1.0, F, -5.1), (1.0, 45.0, -5.1), (1.0, 45.0, -7.5)], (1, 0, 0), (1, 1, 1))))


# ================================================================== build
def build(far, ground, lod):
    cx = Ctx(False, ground, lod)
    cx.m.eave = 100.0  # no rain streaks inside
    cx.m.base = F
    if far:  # stand-in for the simple level: floor and walls only
        hp = hall()
        cx.m.group = "shell"
        flat(cx.m, "stone", hp, F, SLATEF)
        skirt(cx.m, "render", hp, F, TOP, WHITE)
        turn(cx)
        return cx
    walls(cx)
    vaults(cx)
    west(cx)
    furniture(cx)
    turn(cx)
    under_hall(cx)
    cx.replaced = []
    cx.notes = {"hooks": hooks()}
    return cx


def hooks():
    def p(u, v, y=F):
        x, z = W(u, v)
        return [round(x, 2), round(y, 2), round(z, 2)]

    r = lambda a, b=.8: (TC[0] + b * np.cos(a), TC[1] + b * np.sin(a))  # noqa: E731
    path = [p(1.9, 4.9), p(.3, 4.9)] + [p(*r(a), stair_height(a)) for a in np.linspace(A0, A1, 22)] + [p(.3, 3.4, LOFT), p(2.9, 3.4, LOFT), p(4.42, 1.2, LOFT)]
    return {
        "about": "World metres, same place as the outside model. facing = compass direction (0 north, 90 east); for doors the direction a person walks in.",
        "sideDoor": {"position": p(ND, -AV), "standAt": p(ND, -AV + 1.0), "facing": facing(0, 1), "door": {"width": 1.55, "height": 2.55, "leaves": 2}, "outside": "hook sideDoor of landmark caecilia", "status": "real (photo from outside)"},
        "mainEntrance": {"position": p(-5.6, 0), "standAt": p(-4.4, 0), "facing": facing(1, 0), "status": "real; the glass screen behind it is shut in this scene"},
        "sacristyDoor": {"position": p(31.6, 9.6), "standAt": p(31.6, 8.7), "facing": facing(0, -1), "status": "guess: the sacristy lies behind this wall"},
        "southDoor": {"position": p(23.93, TV), "standAt": p(23.93, 13.3), "facing": facing(0, -1), "status": "guess"},
        "stairFoot": {"position": p(1.0, 4.9), "standAt": p(1.9, 4.9), "facing": facing(-1, 0), "door": {"width": .9, "height": 2.3, "open": True}, "status": "the turret is real, that it leads to the gallery is a guess"},
        "loftDoor": {"position": p(1.0, 3.4, LOFT), "standAt": p(1.7, 3.4, LOFT), "facing": facing(1, 0), "status": "guess"},
        "loft": {"position": p(5.4, 2.6, LOFT), "facing": facing(1, 0), "floor": LOFT, "area": [p(2.5, -4.0, LOFT), p(6.6, -4.0, LOFT), p(6.6, 4.0, LOFT), p(2.5, 4.0, LOFT)], "status": "gallery real (photo), height guessed"},
        "console": {"position": p(KEYS - .1, 0, LOFT + .8), "sitAt": p(KEYS + .36, 0, LOFT + .57), "standAt": p(KEYS + .36, 1.15, LOFT), "facing": facing(-1, 0), "manuals": 3, "status": "guess: between the main case and the case in the parapet"},
        "organ": {"position": p(2.3, 0, 51), "status": "real (photo): sound comes from here"},
        "stairPath": path,
        "candles": p(-1.4, -7.9, F + 1.0),
    }


NOTES = {
    "scene": "inside",
    "sceneAbout": "A scene of its own at the church's true place: load it instead of the outside (landmark `caecilia`), or far below and add an offset. Everything is seen from inside only.",
    "mapsTo": "caecilia",
    "windowsAbout": "Group `windows`: coloured panes, COLOR_0 = their light; use it by day too (night = 1 lights them).",
    "states": {"service": "all lights", "night": "only the lights of kind candle, sanctuary, exit"},
    "parts": {
        "hall with three aisles, ribbed vaults, red bosses": "photo; bays from the outside plan, heights of the vault guessed (56.7)",
        "pillars, red feet and capitals": "photo; number and place from the outside plan",
        "gallery on three arches, trefoils, quatrefoil parapet": "photo; floor height 47.0 guessed",
        "organ cases": "photo, simplified; today's state (the small case was changed in 2006/07)",
        "console": "guess", "stair in the turret": "turret real, inside guess", "tower hall and glass screen": "photo, size guessed",
        "pews with lozenge fronts, slate floor, pendant lamps": "photo, number and place approximate",
        "side door": "real (photo from outside)", "sacristy door, south door": "guess", "confessional, rack, font": "photo; place approximate",
        "altar with relief, eagle lectern": "photo, simplified", "tabernacle, seats": "guess",
        "grille and Lady Chapel": "grille and candles from a photo, here in the west wall because the chapel stands there; the chapel's inside is a guess",
        "coloured glass": "invented patterns, no copy of the real windows"},
}
CREDITS = """St. Caecilia inside, model
Own work, generated by tools/bake/landmarks/caecilia_inside.py (no third-party geometry).
Plan: from the outside model (Geobasis NRW and City of Duesseldorf, dl-de/zero-2-0)
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
Looked at only, nothing copied into the files: photos by Subbass1 (Wikimedia Commons, CC BY-SA 4.0).
The coloured glass is invented; the real windows are not reproduced.
"""
_ = ANCHOR
