"""Schloss Benrath: palace (corps de logis), both curved wings, gatehouses, orangery, gate towers,
chapel, garden sculpture. Plans come from the state building model, heights from it and the photos."""
import numpy as np
from geom import (Frame, Mesh, Op, band, box, fill, flat, glazing, lathe, lin, loft, louvre, offset_ring, oriented,
                  oval, place, quad, railing, rect, reveal, rings_of, roof, rustic, shade, skirt, sweep, tube, wall)
from parts import (BLACK, GOLD, GREEN, LEAD, OCHRE, PINK, SCULPT, SLATE, SLATE2, STEP, STONE, WHITE, ZINC, arch_door, carved,
                   leaf_panels, oval_dormer, pediment, pedestal, place as _p, spike, statue, surround, tall_window)
from shapely.geometry import LineString, Point, Polygon, box as sbox
from shapely.ops import substring, unary_union

ANCHOR = np.array([100.0, 0.0, -900.0])
WITH_ORANGERY = True  # build.py switches it off for schloss-next; the detailed one is orangerie.py
C, A = np.array([98.6, -890.4]), np.radians(1.97)
U, V = np.array([np.cos(A), np.sin(A)]), np.array([-np.sin(A), np.cos(A)])
FLOOR = 44.60  # entrance level, m above sea; the terrain in front of the door is 44.4 to 44.5
W = lambda p: C + np.asarray(p, float)[..., 0:1] * U + np.asarray(p, float)[..., 1:2] * V  # noqa: E731
L2 = lambda p: np.stack([(np.asarray(p, float) - C) @ U, (np.asarray(p, float) - C) @ V], -1)  # noqa: E731


class Ctx:
    """Shared state of one build: the mesh, collision triangles, lights."""

    def __init__(self, far, ground, lod):
        self.m, self.col, self.lights, self.ground, self.lod, self.replaced, self.pads = Mesh(far), [], [], ground, lod, [], []

    def solid(self, poly, y0, y1, top=True):
        t = Mesh()
        skirt(t, "x", poly, y0, y1, (1, 1, 1))
        if top:
            flat(t, "x", poly, y1, (1, 1, 1))
        self.col += [x[0] for v in t.b.values() for x in v]

    def light(self, x, y, z, tx, ty, tz, kind="floodlight", watt=1.0):
        self.lights.append({"kind": kind, "position": [round(float(v), 2) for v in (x, y, z)], "target": [round(float(v), 2) for v in (tx, ty, tz)], "strength": watt})


def ring_local(r):
    return [tuple(p) for p in r]


def mir(p):
    return (-p[0], p[1])


# ================================================================== corps de logis
HU, HV = 23.10, 13.45
arc = lambda cx, cy, r, a: [(cx + r * np.cos(np.radians(k)), cy + r * np.sin(np.radians(k))) for k in a]  # noqa: E731


def main_plan():
    """Edges (p0, p1, kind) in local coordinates, running west along the north front, then round by west, south, east."""
    E = []

    def run(pts, kinds):
        for a, b, k in zip(pts, pts[1:], kinds):
            E.append((a, b, k))
    nw = arc(-5.35, -13.70, 0.56, (270, 240, 210, 180))  # rounded corner of the entrance projection
    ne = [mir(p) for p in nw][::-1]
    run([(HU, -HV), (5.91, -HV)], ["north_e"])
    run([(5.91, -HV), *ne], ["pier"] * 4)
    run([ne[-1], nw[0]], ["entrance"])
    run([*nw, (-5.91, -HV)], ["pier"] * 4)
    run([(-5.91, -HV), (-HU, -HV)], ["north_w"])
    # west side: straight, short pier, hollow corner with a niche window, middle with pediment, mirrored
    n0 = arc(-25.45, -5.62, 2.12, (0, 22, 68, 90))
    s0 = [(p[0], -p[1]) for p in n0][::-1]
    west = [(-HU, -HV), (-HU, -5.62), *n0, *s0, (-HU, 5.62), (-HU, HV)]
    wk = ["side", "pier", "hollow", "niche", "hollow", "front_side", "hollow", "niche", "hollow", "pier", "side"]
    run(west, wk)
    # south side: straight, pier, round corner with a door, middle, mirrored
    c0 = arc(-4.62, 13.72, 2.98, (180, 158, 112, 90))
    c1 = [mir(p) for p in c0][::-1]
    run([(-HU, HV), (-8.75, HV), (-8.75, 13.88), (c0[0][0], 13.88), *c0[1:], (-4.62, 17.35), (4.62, 17.35), *c1[:-1], (c1[-1][0], 13.88), (8.75, 13.88), (8.75, HV), (HU, HV)],
        ["south", "ret", "pier", "round", "door", "round", "ret", "garden", "ret", "round", "door", "round", "pier", "ret", "south"])
    east = [(-p[0], -p[1]) for p in west]
    run(east, wk)
    return E


def corps(cx):
    m, F = cx.m, FLOOR
    m.group, m.eave, m.base = "corps", F + 6.8, F - 0.1
    E = main_plan()
    plan = [e[0] for e in E]
    ringw = W(np.array(plan))
    poly = Polygon(ringw)
    WT = 6.8  # top of the wall, underside of the entablature
    WN, WS = [20.0, 14.35, 8.65], [20.0, 15.2, 10.45]  # axes measured in the photos (north, garden side)
    PL = 0.92  # plinth
    for k, (a, b, kind) in enumerate(E):
        pa, pb = W(a), W(b)
        fr, L = Frame.edge(pa, pb, F)
        ops = []
        if kind in ("north_e", "north_w", "south"):
            east_side = (a[0] + b[0]) > 0
            ts = [abs(a[0] - (u if east_side else -u)) for u in (WS if kind == "south" else WN)]
            q0 = abs(a[0]) > 20  # the corner pier is at the start
            for i, t in enumerate(ts):
                st = "closed" if kind == "north_e" and i != 1 else "open"
                if kind == "south" and east_side and i == 2:
                    st = "closed"
                ops.append(tall_window(m, fr, t, st))
            lo, hi = (1.2, L) if q0 else (0, L - 1.2)
            rustic(m, fr, 0 if q0 else L - 1.2, 1.2 if q0 else L, PL, WT, STONE)
            wall(m, "render", fr, lo, hi, -0.2, WT, ops, PINK)
            for i in range(4):  # shallow raised strips between the windows
                e = sorted(ts + [lo - 1.25, hi + 1.25])
                c0, c1 = e[i] + 1.4, e[i + 1] - 1.4
                c0, c1 = max(c0, lo + 0.02), min(c1, hi - 0.02)
                if c1 - c0 > 0.3 and not m.far:
                    box(m, "render", fr, c0, c1, PL + 0.1, WT - 0.35, 0, 0.035, PINK)
        elif kind == "side":
            t = L / 2 + (0.25 if abs(a[1]) > 10 else -0.25)
            ops.append(tall_window(m, fr, t, "open"))
            q0 = abs(a[1]) > 10
            rustic(m, fr, 0 if q0 else L - 1.2, 1.2 if q0 else L, PL, WT, STONE)
            lo, hi = (1.2, L) if q0 else (0, L - 1.2)
            wall(m, "render", fr, lo, hi, -0.2, WT, ops, PINK)
        elif kind in ("pier", "ret", "hollow", "round"):
            if kind == "ret" or L < 0.25:
                rect(m, "stone", fr, 0, L, -0.2, WT, 0.0, STONE)
            rustic(m, fr, 0, L, PL, WT, STONE, left=False, right=False)
            rect(m, "stone", fr, 0, L, -0.2, WT, 0.0, shade(STONE, 0.6))
        elif kind == "entrance":
            half = L / 2
            for t in (half - 3.05, half, half + 3.05):
                ops.append(arch_door(m, fr, t, 1.86, 5.10, solid=True, shutters=False, crest="garland", surr=0.27))
            rustic(m, fr, 0, 1.05, PL, WT, STONE, left=False)
            rustic(m, fr, L - 1.05, L, 0, WT, STONE, right=False)
            wall(m, "render", fr, 1.05, L - 1.05, -0.2, WT, ops, PINK)
            for t in (half - 4.24, half - 1.525, half + 1.525, half + 4.24):  # stone feet between the doors
                w = 0.30 if abs(t - half) < 2 else 0.05
                box(m, "stone", fr, t - w - 0.02, t + w + 0.02, 4.02, 4.24, 0, 0.13, STONE)
            for t in (0.25, 0.8, L - 0.8, L - 0.25):
                place(m, fr.at(t, WT + 0.42, 0.2), carved("lionmask"), SCULPT, s=0.8)
        elif kind == "niche":
            op = Op(L / 2, 0.86, 0.95, 4.75, 0.42, 10)
            surround(m, fr, op, 0.16, 0.10)
            reveal(m, "stone", fr, op.ring(), 0.3, STONE, 0.085)
            glazing(m, fr, Op(L / 2, 0.86, 0.95, 3.6), 0.2, WHITE, (2, 5), mull=False)
            fill(m, "stone", fr, [Op(L / 2, 0.86, 3.6, 4.75, 0.42, 10).ring()], -0.1, shade(STONE, 0.8))
            for i in range(5 if not m.far else 0):  # shell in the niche head
                d = (i - 2) * 0.36
                tube(m, "stone", [fr(L / 2, 3.75, -0.08), fr(L / 2 + 0.36 * np.sin(d * 1.3), 4.55 - 0.1 * abs(d), -0.04)], [0.03, 0.09], SCULPT, 5)
            n = 16
            for i in range(n):  # joints stop at the opening
                y0, y1 = WT * i / n, WT * (i + 1) / n - 0.028
                if y1 < 0.95 or y0 > 4.85:
                    box(m, "stone", fr, 0, L, y0, y1, 0.05, 0.085, STONE, "ftd")
                else:
                    box(m, "stone", fr, 0, L / 2 - 0.59, y0, y1, 0.05, 0.085, STONE, "ftdr")
                    box(m, "stone", fr, L / 2 + 0.59, L, y0, y1, 0.05, 0.085, STONE, "ftdl")
            wall(m, "stone", fr, 0, L, -0.2, WT, [op], shade(STONE, 0.55), 0.05)
            place(m, fr.at(L / 2, 5.45, 0.08), carved("lionmask"), SCULPT, s=1.7)
            place(m, fr.at(L / 2, 5.0, 0.08), carved("seg"), SCULPT, s=0.8)
        elif kind == "front_side":
            h = L / 2
            ops.append(arch_door(m, fr, h, 1.95, 5.15, solid=False, shutters=True, imp=False, crest="hoodbig", surr=0.24))
            for t in (0, L - 1.0):
                rustic(m, fr, t, t + 1.0, PL, WT, STONE)
            wall(m, "render", fr, 1.0, L - 1.0, -0.2, WT, ops, PINK)
            for t in (h - 2.15, h + 2.15):
                box(m, "stone", fr, t - 0.09 + (0.62 if t > h else -0.62), t + 0.09 + (0.62 if t > h else -0.62), 0, WT, 0, 0.06, STONE)
                place(m, fr.at(t + (0.12 if t > h else -0.12), 3.85, 0.03), carved("bust"), SCULPT, s=1.05)
            pediment(m, fr.at(h), h + 0.55, 8.06, 1.58, 0.72, "tympside")
        elif kind == "garden":
            h = L / 2
            ops.append(arch_door(m, fr, h, 2.05, 5.2, solid=False, shutters=True, imp=False, crest="hoodbig", surr=0.26))
            for t in (0, L - 1.25):
                rustic(m, fr, t, t + 1.25, PL, WT, STONE)
            wall(m, "render", fr, 1.25, L - 1.25, -0.2, WT, ops, PINK)
        elif kind == "door":
            ops.append(arch_door(m, fr, L / 2, 1.32, 4.95, solid=False, shutters=True, imp=False, crest=None, surr=0.2, bars=(2, 6)))
            place(m, fr.at(L / 2, 5.2, 0.06), carved("hood"), SCULPT, s=0.95)
            wall(m, "render", fr, 0, L, -0.2, WT, ops, PINK)
        # plinth, stopped at doors
        doors = sorted((o.t - o.w / 2 - 0.27, o.t + o.w / 2 + 0.27) for o in ops if o.y0 < 0.3)
        x = 0.0
        for d0, d1 in [*doors, (L, L)]:
            if d0 - x > 0.05:
                box(m, "stone", fr, x, d0, -0.2, PL, 0, 0.12, shade(STONE, 0.95), "ftlr")
            x = d1
    # entablature and parapet
    sweep(m, "stone", ringw, [(-0.05, WT), (0.09, WT), (0.10, WT + 0.36), (0.15, WT + 0.38), (0.15, WT + 0.72), (0.24, WT + 0.80), (0.30, WT + 0.92), (0.62, WT + 0.98),
                              (0.62, WT + 1.12), (0.72, WT + 1.26), (0.02, WT + 1.32), (0.02, WT + 1.62), (-0.35, WT + 1.62)], STONE, F, crease=20)
    # ---- roof: curved mansard, lead roll, flat zinc
    R0 = 8.38
    mans = [(0.12, R0), (0.17, 9.15), (0.34, 9.95), (0.66, 10.75), (1.12, 11.45), (1.72, 12.05), (2.4, 12.5), (2.75, 12.65)]
    if m.far:
        mans = mans[::2] + [mans[-1]]
    prof = [(d, h, "slate", SLATE) for d, h in mans[:-1]] + [(2.75, 12.65, "trim", LEAD), (2.72, 12.88, "trim", LEAD), (2.98, 13.0, "trim", LEAD), (3.2, 12.9, "trim", ZINC), (5.45, 13.3)]  # open inside: the light wells
    prof = [prof[i] for i in range(len(prof)) if prof[i][1] != 12.88] if m.far else [p if p[1] != 12.88 else (2.751, 12.88, "trim", LEAD) for p in prof]
    base = Polygon(W(np.array([(HU, -HV), (-HU, -HV), (-HU, HV), (HU, HV)])))
    roof(m, base, [p for p in prof], F)
    # inner valley roofs around the two light wells
    for s in (-1, 1):
        r0 = [(s * 17.6, -7.95), (s * 0.7, -7.95), (s * 0.7, 7.95), (s * 17.6, 7.95)]
        e = [(s * 9.0 + 3.7 * np.cos(a), 3.0 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 16, endpoint=False)]
        ring0 = LineString([*r0, r0[0]])
        q = np.array(e)
        d = (q - [s * 9.15, 0]) * 6
        top = []
        for c0, dd in zip(q, d):
            hit = LineString([c0, c0 + dd]).intersection(ring0)
            top.append((hit.x, hit.y))
        i = np.arange(16)
        j = (i + 1) % 16
        hi, lo = W(np.array(top)), W(q)
        P = lambda r, h, k: np.column_stack([r[k, 0], np.full(len(k), F + h), r[k, 1]])  # noqa: E731
        T = np.stack([P(hi, 13.3, i), P(hi, 13.3, j), P(lo, 11.2, j), P(hi, 13.3, i), P(lo, 11.2, j), P(lo, 11.2, i)], 1).reshape(-1, 3, 3)
        up = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])[:, 1] < 0
        T[up] = T[up][:, ::-1]
        m.add("trim", T, shade(ZINC, 0.8))
        T = np.stack([P(lo, 11.2, i), P(lo, 11.2, j), P(lo, 5.5, j), P(lo, 11.2, i), P(lo, 5.5, j), P(lo, 5.5, i)], 1).reshape(-1, 3, 3)
        m.add("render", np.concatenate([T, T[:, ::-1]]), shade(PINK, 0.55))
        for c0 in r0:  # corners between rays and rectangle
            near = min(top, key=lambda t: np.hypot(t[0] - c0[0], t[1] - c0[1]))
            other = sorted(top, key=lambda t: np.hypot(t[0] - c0[0], t[1] - c0[1]))[1]
            T = np.array([[*(v := W(np.array(p)))[:1], F + 13.3, v[1]] for p in (c0, near, other)])
            if np.cross(T[1] - T[0], T[2] - T[0])[1] < 0:
                T = T[::-1]
            m.add("trim", T[None], shade(ZINC, 0.8))
    flat(m, "trim", Polygon(W(np.array([(-0.7, -7.95), (0.7, -7.95), (0.7, 7.95), (-0.7, 7.95)]))), F + 13.3, ZINC)
    if not m.far:
        for x, z, a, b in ((86.2, -897.2, 1.1, 0.9), (94, -897.6, 0.8, 0.7), (83.3, -895.2, 0.8, 1.1), (83.8, -891, 1.4, 0.7), (83.2, -887.3, 0.8, 0.9), (90.2, -885.5, 1.5, 1.4),
                           (104.5, -896.7, 0.8, 0.8), (111.2, -896.3, 1.0, 1.0), (114.2, -893.7, 1.0, 1.5), (114.1, -886.9, 1.2, 1.1), (105.3, -884.5, 1.6, 0.9)):
            f = Frame((x, F, z), (U[0], 0, U[1]))
            box(m, "stone", f, -a / 2, a / 2, 10.8, 13.75, -b / 2, b / 2, shade(STONE, 0.75), "flrbt")
    # hips
    hip = [p for p in mans]
    for su, sv in ((1, -1), (-1, -1), (-1, 1), (1, 1)):
        path = [(*W((su * (HU - d - 0.02), sv * (HV - d - 0.02))), h) for d, h in hip]
        tube(m, "trim", [(p[0], F + p[2] + 0.03, p[1]) for p in path], 0.16, LEAD, 6 if not m.far else 3)
        x, z = W((su * (HU - 5.3), sv * (HV - 5.3)))
        spike(m, (x, F + 13.2, z), 2.3, 0.025, LEAD)

    def bay(pts, top, h1, ribs, col=SLATE):
        """Domed roof over a projecting part; ribs = indices of the outline that carry a lead roll."""
        P = loft(m, "slate", W(np.array(pts)), W(np.array(top)), F + R0 - 0.1, F + h1, col, 4 if m.far else 9)
        for r in ribs:
            tube(m, "trim", P[:, r] + [0, 0.03, 0], 0.13, LEAD, 6 if not m.far else 3)
    inset = lambda r, d: offset_ring(r, -d)  # noqa: E731
    loc = inset(np.array(plan), 0.12)
    kinds = [e[2] for e in E]
    # entrance side
    i0 = kinds.index("pier")
    seg = loc[i0:i0 + 9]
    tp = [(np.clip(p[0], -5.3, 5.3) * 0.52, -11.0) for p in seg]
    tp[0], tp[-1] = (2.75, -8.6), (-2.75, -8.6)
    bay(seg, tp, 13.15, (2, 6) if len(seg) > 6 else (0,))
    f = Frame((*[(v := W((0, 0)))[0], F, v[1]],), (-U[0], 0, -U[1]))
    box(m, "trim", f, -2.7, 2.7, 13.0, 13.75, 8.3, 10.9, LEAD, "flrb")
    box(m, "trim", f, -2.95, 2.95, 13.75, 13.92, 8.05, 11.15, ZINC, "flrbtd")
    # garden side: dome with lantern
    i0 = kinds.index("round")
    seg = loc[i0 - 1:i0 + 8]
    oc = [(2.35 * np.cos(np.radians(k)), 9.15 + 2.35 * np.sin(np.radians(k))) for k in np.linspace(188, -8, len(seg))]
    bay(seg, oc, 13.6, range(1, len(seg) - 1, 2))
    c = W((0, 9.15))
    lathe(m, "slate", (c[0], F, c[1]), [(2.75, 13.35), (2.7, 13.6), (2.5, 13.7), (2.45, 14.5)], shade(SLATE, 0.6), 8, 20)
    lathe(m, "trim", (c[0], F, c[1]), [(2.45, 14.42), (2.6, 14.6), (3.0, 14.9), (3.05, 15.08), (0.0, 15.12)], shade(LEAD, 0.8), 8, 20)
    lathe(m, "trim", (c[0], F, c[1]), [(2.7, 15.12), (0.0, 15.3)], lin("#7FAE9B"), 8, 20)
    ringp = [tuple(c + 2.88 * np.array([np.cos(a), np.sin(a)])) for a in np.linspace(0, 2 * np.pi, 9)]
    railing(m, ringp, F + 15.08, 1.0, GREEN, 0.16, 2.0)
    spike(m, (c[0], F + 15.2, c[1]), 3.6, 0.035, LEAD)
    fs = Frame((c[0], F, c[1]), (U[0], 0, U[1]))
    if not m.far:
        band(m, "trim", fs.at(0, 14.08, 2.36), oval(0, 0, 0.42, 0.3, 14), oval(0, 0, 0.55, 0.42, 14), 0, 0.1, WHITE)
        fill(m, "trim", fs.at(0, 14.08, 2.36), [oval(0, 0, 0.42, 0.3, 14)], 0.05, BLACK)
    # west and east sides
    for s in (-1, 1):
        ks = [i for i, k in enumerate(kinds) if k == "hollow" and E[i][0][0] * s > 0]
        seg = loc[ks[0]:ks[-1] + 2]
        n = len(seg)
        tv = np.linspace(-0.95, 0.95, n) * (-1 if s > 0 else 1)
        tv = np.sign(tv) * 0.95
        tp = [(s * (20.4 if 0 < i < n - 1 else 19.3), t) for i, t in enumerate(tv)]
        bay(seg, tp, 13.2, (1, 3, 4, n - 2))
        c = W((s * 19.9, 0))
        lathe(m, "trim", (c[0], F, c[1]), [(1.5, 13.05), (1.05, 13.35), (0.75, 13.55), (0.72, 14.25), (0.95, 14.35), (0.95, 14.5), (0, 14.55)], shade(LEAD, 0.75), 8, 20)
        spike(m, (c[0], F + 14.5, c[1]), 2.6, 0.03, LEAD)
    # ---- dormers
    def dormer(p, nrm, y=9.72, **k):
        """Oval dormer at plan point p, facing plan direction nrm."""
        q = W(p)
        n = nrm[0] * U + nrm[1] * V
        oval_dormer(m, Frame((q[0], F, q[1]), (n[1], 0, -n[0])), 0, y, **k)
    for un, us in zip(WN, WS):
        for s in (-1, 1):
            dormer((s * un, -HV + 0.1), (0, -1), state="closed" if s > 0 else "open")
            dormer((s * us, HV - 0.1), (0, 1), state="closed" if us == 20.0 and s < 0 else "open")
    for s in (-1, 1):
        dormer((s * 3.35, -14.0), (0, -1), 10.5, wide=True, s=0.92, deep=2.4)
        dormer((s * (4.62 + 2.98 * 0.62), 13.72 + 2.98 * 0.66), (s * 0.7071, 0.7071), state="open", deep=1.6)
        for q in (-1, 1):
            dormer((s * (HU - 0.1), q * 9.45), (s, 0), state="closed" if q > 0 else "open")
            dormer((s * 24.0, q * 4.35), (s * 0.7071, q * 0.7071), state="closed", deep=1.6)
    # ---- sculpture of the entrance and garden side
    fN = Frame((*[(v := W((0, -14.27)))[0], F, v[1]],), (-U[0], 0, -U[1]))
    pediment(m, fN, 5.95, 8.06, 2.05, 0.74, "tymp", back=2.5)
    yc = 11.75
    if not m.far:
        _p(m, fN.at(0, 9.85, -0.05), clay_tpl("clock"), SCULPT)
        for s in (-1, 1):
            _p(m, fN.at(s * 5.55, 8.42, -0.25), clay_tpl("urn"), SCULPT, s=1.05)
            box(m, "stone", fN, s * 5.55 - 0.95, s * 5.55 + 0.95, 8.1, 8.46, -0.7, 0.2, STONE)
    d = fN.at(0, yc, 0.28)
    band(m, "stone", d, oval(0, 0, 0.66, 0.66, 24), oval(0, 0, 0.8, 0.8, 24), -0.15, 0.1, STONE)
    fill(m, "trim", d, [oval(0, 0, 0.67, 0.67, 24)], 0.04, BLACK)
    for i in range(12 if not m.far else 0):
        a = i * np.pi / 6
        c0, s0 = np.cos(a), np.sin(a)
        for w in ((-0.055, 0.0, 0.055) if i % 3 == 0 else (-0.03, 0.03)):
            p = [(w - 0.014, 0.41), (w + 0.014, 0.41), (w + 0.014, 0.61), (w - 0.014, 0.61)]
            quad(m, "trim", d, *[(x * c0 + y * s0, -x * s0 + y * c0, 0.055) for x, y in p], GOLD)
        p = [(-0.03, 0.06), (0.03, 0.06), (0, 0.3 if i % 2 else 0.2)]
        q = d(*np.array([(x * c0 + y * s0, -x * s0 + y * c0, 0.05) for x, y in p]).T)
        m.add("trim", q[None], GOLD)
    for a, ln in ((np.radians(-62), 0.34), (np.radians(-108), 0.55)):  # hands
        c0, s0 = np.cos(a), np.sin(a)
        quad(m, "trim", d, *[(x * c0 + y * s0, -x * s0 + y * c0, 0.07) for x, y in ((-0.022, 0), (0.022, 0), (0.01, ln), (-0.01, ln))], GOLD)
    p = W((1.75, -8.8))  # between its place in palace-front.jpg and the foot of its shadow in the aerial photo
    tube(m, "trim", [(p[0], F + 13.9, p[1]), (p[0], F + 18, p[1]), (p[0], F + 22.4, p[1])], [0.085, 0.07, 0.045], GREEN, 7)
    if not m.far:
        lathe(m, "trim", (p[0], F + 22.35, p[1]), [(0.0, 0), (0.11, 0.1), (0.11, 0.18), (0.0, 0.32)], GOLD, 8)
        fS = Frame((*[(v := W((0, 17.2)))[0], F, v[1]],), (U[0], 0, U[1]))
        _p(m, fS.at(0, 8.36, 0.0), clay_tpl("glory"), lin("#DDD8CC"))
        box(m, "stone", fS, -4.7, 4.7, 8.1, 8.75, -0.6, 0.12, STONE)
        for s in (-1, 1):
            q = W((s * 8.2, 13.6))
            _p(m, Frame((q[0], F + 8.42, q[1]), (U[0], 0, U[1])), clay_tpl("urn"), SCULPT, s=0.8)
    terrace(cx, poly)
    cx.solid(poly.buffer(0.1, join_style=2), 41.0, F + 13)
    cx.replaced.append("DENW20AL00000kBh")
    for u in (-21.6, -12.7, -7.2, 7.2, 12.7, 21.6):
        a, b = W((u, -HV - 1.6)), W((u, -HV))
        cx.light(a[0], F + 0.15, a[1], b[0], F + 5.5, b[1])
        a, b = W((u, HV + 1.6)), W((u, HV))
        cx.light(a[0], F + 0.15, a[1], b[0], F + 5.5, b[1])
    for s in (-1, 1):
        for v in (-8, 0, 8):
            a, b = W((s * (HU + (4.3 if v == 0 else 1.6)), v)), W((s * HU, v))
            cx.light(a[0], F + 0.15, a[1], b[0], F + 5.5, b[1])


def clay_tpl(name):
    from parts import clay
    return clay(name)


# ================================================================== terrace and steps
def steps(cx, top, n, riser, tread, y, clip=None, round_=False):
    """Open flight around a plan polygon: every step is the polygon widened by one tread. Collision is a smooth ramp."""
    m, prev = cx.m, None
    js = 1 if round_ else 2
    P = [top.buffer(k * tread, join_style=js, mitre_limit=3) if k else top for k in range(n + 1)]
    P = [p.intersection(clip) if clip is not None else p for p in P]
    if m.far:
        cols = [0, n]
    else:
        cols = range(n + 1)
    for k in cols:
        h = y - k * riser
        ring = P[k] if prev is None else P[k].difference(prev)
        flat(m, "stone", ring, h, shade(STEP, 1.0 - 0.06 * (k % 2)))
        skirt(m, "stone", P[k], h - (riser if not m.far and k < n else 0.6), h, shade(STEP, 0.62))
        prev = P[k]
    # ramp
    lo = y - n * riser
    A, B = P[0], P[-1]
    from shapely import distance, points
    cx.pads.append((B, lambda x, z: np.maximum(lo, y - np.ceil(distance(points(np.column_stack([x, z])), A) / tread - 1e-6) * riser)))
    t = Mesh()
    flat(t, "x", A, y, (1, 1, 1))

    def h(x, z):
        d = distance(points(np.column_stack([x, z])), A)
        return np.where(d < 1e-3, y, np.maximum(lo, y - d / tread * riser))
    for k in range(n):
        flat(t, "x", P[k + 1].difference(P[k]), h, (1, 1, 1))
    cx.col += [x[0] for v in t.b.values() for x in v]


def terrace(cx, poly):
    m, F = cx.m, FLOOR
    m.group = "terrace"
    ledge = Polygon(W(np.array([(HU + 1.85, -HV - 1.85), (-HU - 1.85, -HV - 1.85), (-HU - 1.85, HV + 1.85), (HU + 1.85, HV + 1.85)])))
    side = [Polygon(W(np.array([(s * 20, -5.6), (s * 27.2, -5.6), (s * 27.2, 5.6), (s * 20, 5.6)]))) for s in (-1, 1)]
    ledge = unary_union([ledge, *side])
    flat(m, "stone", ledge.difference(poly.buffer(-0.3)), F - 0.02, shade(STEP, 1.25))
    r = rings_of(ledge)[0]
    skirt(m, "stone", ledge, 41.2, F - 0.22, shade(STONE, 0.85))
    sweep(m, "stone", r, [(0.0, F - 0.24), (0.1, F - 0.2), (0.1, F - 0.02), (0, F - 0.02)], STONE)
    cx.solid(ledge, 41.2, F - 0.02)
    # cellar windows in the terrace wall
    for a, b in zip(r, np.roll(r, -1, 0)):
        fr, L = Frame.edge(a, b, F)
        if L < 9 or m.far:
            continue
        for t in np.arange(4.9, L - 3, 4.9):
            p = fr(t, 0, 0.3)
            g = cx.ground(p[0], p[2])
            if F - g > 1.45:
                op = Op(t, 1.3, max(-1.5, g - F + 0.1), -0.5, 0.35)
                band(m, "stone", fr, op.ring(), op.grow(0.18, 0).ring(), 0, 0.07, STONE, skip_first=True)
                fill(m, "trim", fr, [op.ring()], 0.012, lin("#23262B"))
                for x in np.linspace(t - 0.4, t + 0.4, 4):
                    box(m, "trim", fr, x - 0.02, x + 0.02, op.y0, op.y1 - 0.12, 0.012, 0.04, WHITE, "flr")
    # railings
    e = 1.72
    for su in (-1, 1):
        path = [(su * 8.6, -HV - e), (su * (HU + e), -HV - e), (su * (HU + e), -5.6 + 0.1), (su * 27.05, -5.5), (su * 27.05, -4.6)]
        railing(m, [tuple(W(p)) for p in path], F - 0.02, 0.95, GREEN)
        path = [(su * 27.05, 4.6), (su * 27.05, 5.5), (su * (HU + e), 5.5), (su * (HU + e), HV + e), (su * 14.9, HV + e)]
        railing(m, [tuple(W(p)) for p in path], F - 0.02, 0.95, GREEN)
    # garden side: wide polygonal flight
    bottom = Polygon([(-19.6, 8), (-19.6, 18.7), (-11.3, 26.7), (11.3, 26.7), (19.6, 18.7), (19.6, 8)])
    top = bottom.buffer(-4.56, join_style=2)
    half = sbox(-30, HV - 0.2, 30, 40)
    top = top.union(sbox(-15.0, HV - 0.2, 15.0, 18)).intersection(half)
    steps(cx, Polygon(W(np.array(top.exterior.coords))), 13, 0.168, 0.38, F - 0.03, Polygon(W(np.array(half.exterior.coords))))
    # west and east flights
    for s in (-1, 1):
        q = Polygon(W(np.array([(s * 24, -4.2), (s * 29.8, -4.2), (s * 30.4, -3.4), (s * 30.4, 3.4), (s * 29.8, 4.2), (s * 24, 4.2)])))
        cl = Polygon(W(np.array([(s * 25.4, -30), (s * 50, -30), (s * 50, 30), (s * 25.4, 30)])))
        steps(cx, q, 13, 0.165, 0.38, F - 0.03, cl)
    # entrance side: upper flight between the inner lions, landing, three long lower steps
    lion = [L2(p) for p in ((88.1, -914.0), (110.3, -913.4), (79.35, -923.9), (120.3, -922.6))]
    zt = -25.0
    topn = Polygon(W(np.array([(-9.9, -HV), (-9.9, zt + 0.2), (9.9, zt + 0.2), (9.9, -HV)])))
    up = lambda x, z: F - 0.05 - np.clip((-HV - 2 - L2(np.column_stack([x, z]))[:, 1]) / 9.0, 0, 1) * 0.24  # noqa: E731
    flat(m, "stone", topn.difference(poly), up, shade(STEP, 1.15))
    skirt(m, "stone", topn, 43.6, up, shade(STEP, 0.7))
    t = Mesh()
    flat(t, "x", topn, up, (1, 1, 1))
    cx.col += [x[0] for v in t.b.values() for x in v]
    y0 = F - 0.05 - 0.24
    cx.pads.append((topn.difference(poly), up))
    cx.pads.append((ledge.difference(poly), lambda x, z: np.full(len(x), F - 0.02)))
    cl = Polygon(W(np.array([(-13.2, zt + 0.21), (13.2, zt + 0.21), (13.2, -40), (-13.2, -40)])))
    flight = Polygon(W(np.array([(-9.9, zt + 0.6), (9.9, zt + 0.6), (9.9, zt), (-9.9, zt)])))
    steps(cx, flight, 11, 0.172, 0.36, y0, cl, True)
    # landing: an oval bounded by the curved walls
    yl = y0 - 11 * 0.172
    a0 = np.linspace(0, np.pi / 2, 9)
    cur = [(-20.55 + (1 - np.cos(a)) * 9.2, -34.1 + np.sin(a) * 9.6) for a in a0]
    land = Polygon(W(np.array([*cur, *[mir(p) for p in cur][::-1]])))
    flat(m, "stone", land, yl, shade(STEP, 1.1))
    cx.solid(land, yl - 0.5, yl)
    cx.pads.append((land, lambda x, z: np.full(len(x), yl)))
    edge = Polygon(W(np.array([(-20.2, -34.0), (20.2, -34.0), (20.2, -33.9), (-20.2, -33.9)])))
    cl = Polygon(W(np.array([(-20.2, -33.95), (20.2, -33.95), (20.2, -40), (-20.2, -40)])))
    steps(cx, edge, 3, 0.17, 0.42, yl, cl)
    # curved side walls rising from the outer to the inner lions
    for s in (-1, 1):
        pts = np.array([(s * p[0], p[1]) for p in cur])
        w = np.array(substring(LineString(W(pts)), 1.3, 1e3).coords)
        g = LineString(w).buffer(0.24, cap_style=2)
        d0, ln = LineString(w), LineString(w).length

        def rise(x, z, d0=d0, ln=ln):
            return np.array([yl + 0.55 + (F + 0.12 - yl - 0.55) * (d0.project(Point(a, b)) / ln) for a, b in zip(x, z)])
        flat(m, "stone", g, rise, STONE)
        skirt(m, "stone", g, 41.2, rise, shade(STONE, 0.9))
        t = Mesh()
        skirt(t, "x", g, 41.2, rise, (1, 1, 1))
        cx.col += [x[0] for v in t.b.values() for x in v]
    for (x, z), y0_, y1_, big in ((lion[0], 43.0, F + 0.55, 0), (lion[1], 43.0, F + 0.55, 0), (lion[2], 41.3, 43.45, 1), (lion[3], 41.3, 43.45, 1)):
        q = W((x, z))
        f = Frame((q[0], 0, q[1]), (U[0], 0, U[1])) if not big else Frame((q[0], 0, q[1]), (-V[0], 0, -V[1]))
        pedestal(m, f, 1.75, 0.95, y0_, y1_, WHITE)
        cx.solid(Polygon(f([-.9, .9, .9, -.9], 0, [-.5, -.5, .5, .5])[:, [0, 2]]), y0_, y1_ + 0.8)
        out = 1 if x > 0 else -1
        # the lions look away from the axis or towards the pond
        head = 180 if big else (90 * out)
        statue(m, "lion", (q[0], y1_, q[1]), (head - 90) % 360, 0.95)
    for p, u in (("DENW20AL0000PUUT", 0), ("DENW20AL0000PUUS", 0), ("DENW20AL0000PUUU", 0), ("DENW20AL0000PUUV", 0)):
        cx.replaced.append(p)
    # clipped trees in green tubs (moved about by the gardeners; positions after palace-front.jpg)
    m.group = "tubs"
    for u, v in ((8.6, -21.5), (-8.6, -21.5), (17.2, -18.6), (-17.2, -18.6), (22.2, -31.2), (-22.2, -31.2)):
        tub(cx, W((u, v)))


def tub(cx, q, s=1.0):
    m = cx.m
    if m.far:
        return
    y = cx.ground(*q)
    f = Frame((q[0], y - 0.05, q[1]), (U[0], 0, U[1]))
    w = 0.55 * s
    box(m, "trim", f, -w, w, 0.12, 1.05 * s, -w, w, GREEN, "flrbt")
    for sx in (-1, 1):
        for sn in (-1, 1):
            box(m, "trim", f, sx * w - 0.05, sx * w + 0.05, 0, 1.2 * s, sn * w - 0.05, sn * w + 0.05, shade(GREEN, 0.85), "flrbt")
    tube(m, "trim", [(q[0], y + 1.0, q[1]), (q[0], y + 1.6, q[1]), (q[0], y + 2.05, q[1])], 0.05, lin("#5A4A3A"), 6)
    P = ball_tpl()
    m.add("trim", P[0] * 0.62 * s + [q[0], y + 2.5 * s, q[1]], P[2], N=P[1])
    cx.solid(Polygon(f([-w, w, w, -w], 0, [-w, -w, w, w])[:, [0, 2]]), y - 0.2, y + 1.1)


_BALL = []


def ball_tpl():
    """Leafy ball: a rough sphere with leaf-green speckle."""
    if not _BALL:
        rng = np.random.default_rng(3)
        n, k = 26, 15
        th = np.linspace(0, np.pi, k + 1)
        ph = np.linspace(0, 2 * np.pi, n, endpoint=False)
        R = 1 + rng.uniform(-0.1, 0.1, (k + 1, n))
        R[0], R[-1] = 1, 1
        P = np.stack([R * np.sin(th)[:, None] * np.cos(ph), R * np.cos(th)[:, None] * np.ones(n), -R * np.sin(th)[:, None] * np.sin(ph)], -1)
        S = (0.35 + 0.75 * rng.random((k + 1, n)))[..., None] * np.array(lin("#6F8449")) * (0.75 + 0.4 * np.cos(th))[:, None, None]
        j = (np.arange(n) + 1) % n
        i = np.arange(n)
        f = lambda A: np.concatenate([np.stack([A[a + 1][i], A[a + 1][j], A[a][j], A[a + 1][i], A[a][j], A[a][i]], 1).reshape(-1, 3, 3) for a in range(k)])  # noqa: E731
        N = P / np.linalg.norm(P, axis=-1, keepdims=True)
        _BALL.extend([f(P), f(N), f(S)])
    return _BALL


# ================================================================== generic wall runs (wings, orangery)
def clean(ring, jog=0.75):
    """Drop the 30 cm offsets of the survey outline."""
    p = [np.array(q) for q in ring]
    ch = True
    while ch:
        ch = False
        for i in range(len(p)):
            j = (i + 1) % len(p)
            a, b, c, d = p[i - 1], p[i], p[j], p[(j + 1) % len(p)]
            if np.linalg.norm(b - c) < jog:
                u0, u1 = (b - a) / np.linalg.norm(b - a), (d - c) / np.linalg.norm(d - c)
                if u0 @ u1 > 0.85:  # a step in a straight wall
                    p[i] = (b + c) / 2
                    del p[j]
                    ch = True
                    break
    return np.array(p)


def runs(ring, turn=25):
    """Split a ring at its corners into polylines."""
    n = len(ring)
    e = np.roll(ring, -1, 0) - ring
    a = np.degrees(np.arctan2(e[:, 1], e[:, 0]))
    corner = [i for i in range(n) if abs((a[i] - a[i - 1] + 180) % 360 - 180) > turn]
    return [np.array([ring[k % n] for k in range(i, (j if j > i else j + n) + 1)]) for i, j in zip(corner, corner[1:] + corner[:1])]


def small_window(m, fr, t, y0, y1, w=1.15, shut=True, surr=0.17, bars=(4, 5), col=STONE, crest=True, state=None, d=0.2):
    op = Op(t, w, y0, y1)
    surround(m, fr, op, surr, 0.05, col)
    if m.far:
        if state == "closed":
            rect(m, "trim", fr, t - w / 2, t + w / 2, y0, y1, 0.05, shade(WHITE, 0.8))
        else:
            glazing(m, fr, op, d, WHITE)
            for x in (t - w - 0.06, t + w / 2 + 0.06) if shut else ():
                rect(m, "trim", fr, x, x + w / 2, y0, y1, 0.06, shade(WHITE, 0.8))
        return op
    box(m, "stone", fr, t - w / 2 - surr - 0.05, t + w / 2 + surr + 0.05, y0 - 0.13, y0, 0, 0.13, col)
    if crest:
        box(m, "stone", fr, t - w / 2 - surr - 0.06, t + w / 2 + surr + 0.06, y1 + surr, y1 + surr + 0.12, 0, 0.14, col)
    reveal(m, "stone", fr, op.ring(), d, shade(col, 0.9))
    if state == "closed":
        for a, b in ((-w / 2, -0.01), (0.01, w / 2)):
            louvre(m, fr, t + a, t + b, y0, y1, -0.06, WHITE, 0.19)
    else:
        glazing(m, fr, op, d, WHITE, bars)
        if shut:
            lw = w / 2
            for x in (t - w / 2 - lw - 0.06, t + w / 2 + 0.06):
                louvre(m, fr, x, x + lw, y0 - 0.02, y1 + 0.02, 0.07, WHITE, 0.19)
    return op


def box_dormer(m, fr, t, y, w=0.9, h=1.25, inset=0.0, arched=False, deep=1.6, col=SLATE2, shut=True):
    """Upright dormer on the steep part of the wing roofs."""
    f = fr.at(t, y, -inset)
    if m.far:
        box(m, "trim", f, -w / 2 - 0.2, w / 2 + 0.2, 0, h + (0.6 if arched else 0.2), -deep, 0.0, STONE if arched else WHITE, "ft")
        return rect(m, "glass", f, -w / 2 + 0.1, w / 2 - 0.1, 0.15, h, 0.03, (0, 0, 0))
    H = w / 2 if arched else 0.1
    op = Op(0, w, 0.08, h + (H if arched else 0), H if arched else 0.0, 10)
    out = op.grow(0.16, 0.08)
    fill(m, "stone" if arched else "trim", f, [out.ring(), op.ring()[::-1]], 0.02, STONE if arched else WHITE)
    r = out.ring()
    i = np.arange(len(r))
    j = (i + 1) % len(r)
    P = [f(r[i, 0], r[i, 1], 0.02), f(r[i, 0], r[i, 1], -deep), f(r[j, 0], r[j, 1], -deep), f(r[j, 0], r[j, 1], 0.02)]
    m.add("trim", np.stack([P[0], P[1], P[2], P[0], P[2], P[3]], 1).reshape(-1, 3, 3), col, crease=40)
    if arched:
        band(m, "stone", f, op.grow(0.05, 0).ring(), op.grow(0.24, 0.0).ring(), 0.0, 0.09, STONE, skip_first=True)
    else:
        box(m, "trim", f, -w / 2 - 0.26, w / 2 + 0.26, h + 0.12, h + 0.2, -deep, 0.14, LEAD, "flrtd")
    glazing(m, f, op, 0.12, WHITE, (4, 4) if arched else (2, 3))
    if shut and not m.far:
        for x in (-w - 0.12, w / 2 + 0.12):
            louvre(m, f, x, x + w / 2, 0.1, h, 0.03, WHITE, 0.2)


def wing(cx, name, ids, poly, closed_seed):
    m = cx.m
    m.group = name
    B = 41.70
    m.eave, m.base = B + 4.8, B
    ET, rng = 4.72, np.random.default_rng(closed_seed)
    rings, facade = [], []
    for ri, ring in enumerate(rings_of(poly)):
        nodes = []
        for r in runs(clean(ring)):
            ls = LineString(r)
            L = ls.length
            e = np.diff(r, axis=0)
            ang = np.unwrap(np.arctan2(e[:, 1], e[:, 0]))
            curved = abs(np.degrees(ang[-1] - ang[0])) > 30
            if ri == 0 and curved:
                b1, g = 5.1, 4.6
                p = (L - 2 * b1 - g) / 10
                s = [0, b1, *[b1 + p * i for i in range(1, 6)], b1 + 5 * p + g, *[b1 + 5 * p + g + p * i for i in range(1, 6)], L]
                kinds = ["endbay", *["bay"] * 5, "gate", *["bay"] * 5, "endbay"]
            elif ri == 0 and 12 < L < 16:
                s, kinds = [0, L], ["pavilion"]
            elif L < 6.5:
                s, kinds = [0, L], ["return" if L > 2.6 else "blank"]
            else:
                n = max(1, round((L - 1.0) / 3.25))
                s = list(np.linspace(0, L, n + 1)) if curved else [0, L]
                kinds = ["court"] * n if curved else [("garden" if ri == 0 else "yard", n)]
            pts = [np.array(ls.interpolate(v).coords[0]) for v in s]
            for a, b, k in zip(pts, pts[1:], kinds):
                facade.append((a, b, k))
            nodes += pts[:-1]
        rings.append(np.array(nodes))
    for a, b, k in facade:
        fr, L = Frame.edge(a, b, B)
        ops, piers, dorm = [], [], []
        n = 1
        if isinstance(k, tuple):
            k, n = k
        if k == "pavilion":
            c = L / 2
            for t in (2.55, L - 2.55):
                ops.append(small_window(m, fr, t, 1.15, 3.65, 1.2, state="closed" if rng.random() < 0.25 else None))
                dorm.append((t, False))
            dorm.append((c, True))
            piers = [(0, 0.95), (L - 0.95, L), (c - 1.55, c - 0.86), (c + 0.86, c + 1.55)]
            op = Op(c, 1.3, 0.3, 3.75, 0.2)
            surround(m, fr, op, 0.21, 0.13)
            reveal(m, "stone", fr, op.ring(), 0.25, STONE)
            glazing(m, fr, Op(c, 1.3, 2.95, 3.75, 0.2), 0.25, WHITE, (4, 1))
            for x0, x1 in ((c - 0.65, c - 0.005), (c + 0.005, c + 0.65)):
                leaf_panels(m, fr, x0, x1, 0.3, 2.87, -0.2, WHITE, ((0.03, 0.3), (0.34, 0.62), (0.66, 0.97)))
            box(m, "trim", fr, c - 0.65, c + 0.65, 2.85, 2.98, -0.25, -0.12, WHITE)
            rect(m, "stone", fr, c - 0.9, c + 0.9, 3.95, ET, 0.06, STONE)
            for i in (0, 1):
                box(m, "stone", fr, c - 1.1 - 0.35 * (1 - i), c + 1.1 + 0.35 * (1 - i), -0.3, 0.15 + 0.15 * i, 0, 0.8 - 0.35 * i, shade(STEP, 1.1), "flrt")
            place(m, fr.at(c, 4.05, 0.08), carved("seg"), SCULPT, s=0.7)
            ops.append(op)
        elif k in ("return", "endbay"):
            t = L / 2
            ops.append(small_window(m, fr, t, 1.15, 3.65, 1.2))
            dorm.append((t, k == "endbay"))
            if k == "endbay":
                piers = [(0, 0.9), (L - 0.9, L)]
            else:
                piers = [(0, 0.55), (L - 0.55, L)]
        elif k == "gate":
            c = L / 2
            op = Op(c, 2.5, 0.05, 3.85, 0.75)
            surround(m, fr, op, 0.3, 0.14)
            reveal(m, "stone", fr, op.ring(), 0.35, STONE)
            fill(m, "trim", fr, [op.ring()], -0.33, WHITE)
            for x0, x1 in ((c - 1.25, c - 0.01), (c + 0.01, c + 1.25)):
                leaf_panels(m, fr, x0, x1, 0.05, 3.05, -0.3, WHITE, ((0.03, 0.3), (0.35, 0.95)))
            piers = [(0, c - 1.62), (c + 1.62, L)]
            rect(m, "stone", fr, 0, L, 4.1, ET, 0.06, STONE)
            place(m, fr.at(c, 4.0, 0.12), carved("seg"), SCULPT, s=0.95)
            ops.append(op)
            dorm.append((c, True))
        elif k != "blank":
            for i in range(n):
                t = (i + 0.5) * L / n if k in ("bay", "court") else 0.5 + (i + 0.5) * (L - 1) / n
                st = "closed" if k == "garden" and rng.random() < 0.3 else None
                ops.append(small_window(m, fr, t, 1.15, 3.65, 1.12, shut=k in ("bay", "garden"), crest=k == "bay", state=st, bars=(4, 5) if k != "yard" else (2, 4)))
                if k in ("bay", "garden") or i % 2 == 0:
                    dorm.append((t, False))
            if k == "garden":
                piers = [(0, 0.95), (L - 0.95, L)]
        wall(m, "render", fr, 0, L, -0.8, ET, ops, PINK)
        for x0, x1 in piers:
            rustic(m, fr, x0, x1, 0.0, ET, STONE, 0.42, 0.07)
        x = 0.0
        for d0, d1 in [*[(o.t - o.w / 2 - 0.2, o.t + o.w / 2 + 0.2) for o in ops if o.y0 < 0.5], (L, L)]:
            box(m, "stone", fr, x, d0, -0.8, 0.55, 0, 0.1, shade(STONE, 0.85), "ftlr")
            x = d1
        for t, ar in dorm:
            box_dormer(m, fr, t, 5.5 if not ar else 5.45, 0.88 if not ar else 1.05, arched=ar, h=1.15 if not ar else 1.0)
        if k in ("pavilion", "gate", "endbay"):
            for t in ((0.5, L - 0.5) if k != "gate" else (0.6, L - 0.6)):
                p, q = fr(t, 0.1, 0.7), fr(t, 3.5, 0)
                cx.light(*p, *q, watt=0.6)
    prof = [(0.08, ET - 0.06), (0.12, ET + 0.18), (0.2, ET + 0.24), (0.36, ET + 0.32), (0.4, ET + 0.5), (0.48, ET + 0.6), (-0.1, ET + 0.64)]
    for r in rings:
        sweep(m, "stone", r, prof, STONE, B, crease=20)
    P = Polygon(rings[0], [r for r in rings[1:]])
    e = ET + 0.62
    top = 9.07
    pr = [(0, e, "slate", SLATE2), (0.18, e + 0.65, "slate", SLATE2), (0.45, e + 1.35, "slate", SLATE2), (0.85, e + 2.05, "trim", LEAD), (0.86, e + 2.17, "slate", SLATE2), (4.15, top, "trim", ZINC)]
    if m.far:
        pr = [pr[0], pr[2], (*pr[3][:2], "slate", SLATE2), pr[5]]
    roof(m, P, pr, B)
    # chimneys along the ridge, about every 7 m as in the aerial photo
    ridge = P.buffer(-3.7, join_style=2)
    for g in (ridge.geoms if hasattr(ridge, "geoms") else [ridge]):
        if g.is_empty or m.far:
            continue
        ls = LineString(oriented(g).exterior.coords)
        for i in range(int(ls.length // 9)):
            q, q2 = np.array(ls.interpolate(4 + i * 9.0).coords[0]), np.array(ls.interpolate(4.3 + i * 9.0).coords[0])
            f = Frame((q[0], B, q[1]), (q2[0] - q[0], 0, q2[1] - q[1]))
            w = 0.45 + 0.2 * (i % 2)
            box(m, "stone", f, -w, w, 7.8, 10.0, -0.38, 0.38, shade(STONE, 0.9), "flrbt")
            box(m, "stone", f, -w - 0.08, w + 0.08, 9.75, 9.88, -0.46, 0.46, STONE, "flrbtd")
    cx.solid(P, B - 1.0, B + 8.5)
    cx.replaced += ids


# ================================================================== gatehouse
def gatehouse(cx, name, ids, c, L, D, portico):
    """c = centre; L = length of the front, D = depth; portico = plan direction the front looks to."""
    m = cx.m
    m.group = name
    B = 41.52
    m.eave, m.base = B + 4.6, B
    n = np.array(portico, float)
    t = np.array([n[1], -n[0]])
    P = lambda a, b: np.asarray(c) + a * t + b * n  # noqa: E731  a along the front, b outward
    ET = 4.35
    cor = [P(-L / 2, D / 2), P(L / 2, D / 2), P(L / 2, -D / 2), P(-L / 2, -D / 2)]
    for i, (a, b) in enumerate(zip(cor, cor[1:] + cor[:1])):
        fr, l = Frame.edge(a, b, B)
        ops = []
        if i == 0:
            h = l / 2
            for q in (2.35, l - 2.35):
                ops.append(small_window(m, fr, q, 0.85, 3.05, 1.25, bars=(4, 6)))
            op = Op(h, 2.85, 0.03, 4.0)
            ops.append(op)
            reveal(m, "stone", fr, op.ring(), 0.45, STONE)
            glazing(m, fr, Op(h, 2.85, 0.03, 2.75), 0.45, lin("#3A3D40"), (4, 1), mull=True, light=(0.9, 0.62, 0.34))
            fill(m, "trim", fr, [Op(h, 2.85, 2.75, 4.0).ring()], -0.4, WHITE)
            for q in (-0.7, 0.7):
                box(m, "trim", fr, h + q - 0.55, h + q + 0.55, 2.95, 3.8, -0.4, -0.36, WHITE, "flrtd")
            for q in (-2.95, 2.95):
                o = oval(h + q, 2.15, 0.36, 0.36, 16)
                band(m, "stone", fr, o, oval(h + q, 2.15, 0.56, 0.56, 16), 0, 0.09, STONE)
                fill(m, "glass", fr, [o], -0.1, (0.7, 0.45, 0.22), (h + q - 0.36, h + q + 0.36, 1.79, 2.51))
                reveal(m, "stone", fr, o, 0.1, STONE)
                for u, v in ((0.36, 0.03), (0.03, 0.36)):
                    box(m, "trim", fr, h + q - u, h + q + u, 2.15 - v, 2.15 + v, -0.1, -0.05, WHITE)
                ops.append(o)
            for q in (-4.15, -1.83, 1.83, 4.15):  # pilasters
                box(m, "stone", fr, h + q - 0.38, h + q + 0.38, -0.3, ET, 0, 0.24, STONE)
                box(m, "stone", fr, h + q - 0.46, h + q + 0.46, 3.85, 4.0, 0, 0.32, STONE)
                box(m, "stone", fr, h + q - 0.46, h + q + 0.46, -0.3, 0.45, 0, 0.32, STONE)
            f2 = fr.at(h)
            for y0, y1, g, dep in ((ET - 0.02, ET + 0.35, 0, 0.28), (ET + 0.35, ET + 0.62, 0.22, 0.55), (ET + 0.62, ET + 1.05, -0.2, 0.15)):
                box(m, "stone", f2, -4.55 - g, 4.55 + g, y0, y1, -0.6, dep, STONE)
            for q in (-3.95, -1.6, 1.6, 3.95):
                p = f2(q, ET + 1.05, -0.05)
                lathe(m, "stone", p, [(0.16, 0), (0.1, 0.12), (0.26, 0.32), (0.26, 0.45), (0, 0.66)], STONE, 10)
            for q in (-2.8, 2.8):
                oval_dormer(m, f2, q, ET + 1.75, "open", deep=1.8, s=0.5)
        else:
            for q in np.linspace(0, l, (5 if l > 14 else 4))[1:-1]:
                ops.append(small_window(m, fr, q, 0.85, 3.05, 1.2, state="closed" if i == 2 else None))
        wall(m, "render", fr, 0, l, -0.8, ET, ops, PINK)
        for q0, q1 in ((0, 0.75), (l - 0.75, l)):
            box(m, "stone", fr, q0, q1, -0.5, ET, 0, 0.09, STONE)
        for x0, x1 in ([(0, l / 2 - 4.6), (l / 2 + 4.6, l)] if i == 0 else [(0, l)]):
            box(m, "stone", fr, x0, x1, -0.8, 0.42, 0, 0.13, shade(STONE, 0.85), "ftlr")
    r = np.array(cor)
    sweep(m, "stone", r, [(0.05, ET - 0.05), (0.1, ET + 0.2), (0.3, ET + 0.3), (0.42, ET + 0.42), (0.42, ET + 0.5), (0, ET + 0.52)], STONE, B, crease=20)
    base = Polygon(offset_ring(r, 0.5))
    roof(m, base, [(0, ET + 0.5, "slate", SLATE2), (1.3, ET + 0.95, "slate", SLATE2), (2.6, ET + 1.75, "slate", SLATE2), (3.7, ET + 2.75, "slate", SLATE2), (4.7, ET + 3.95, "trim", LEAD), (4.7001, ET + 4.1, "trim", ZINC)], B, crease=20)
    f = Frame((*[c[0], B, c[1]],), (t[0], 0, t[1]))
    box(m, "render", f, -2.0, 2.0, ET + 3.9, ET + 5.5, -1.1, 1.1, WHITE, "flrb")
    box(m, "trim", f, -2.2, 2.2, ET + 5.5, ET + 5.68, -1.3, 1.3, LEAD, "flrbtd")
    for q in (-1.4, 1.4):
        box(m, "stone", f, q - 0.35, q + 0.35, ET + 5.6, ET + 5.95, -0.3, 0.3, shade(STONE, 0.7), "flrbt")
    cx.solid(Polygon(r), B - 1, B + ET + 4)
    cx.replaced += ids
    for q in (-4.15, 4.15):
        a, b = P(q, D / 2 + 1.0), P(q, D / 2)
        cx.light(a[0], B + 0.1, a[1], b[0], B + 3.5, b[1], watt=0.6)


# ================================================================== orangery, towers, chapel
def orangery(cx, polys):
    m = cx.m
    m.group = "orangery"
    B = 41.52
    m.eave, m.base = B + 8.4, B
    poly = unary_union([p.buffer(0.06, join_style=2) for p in polys])
    ring = np.array(poly.simplify(0.7).exterior.coords)[:-1]
    ring = rings_of(Polygon(ring))[0]
    GREY = lin("#9B988E")
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        fr, L = Frame.edge(a, b, B)
        ops = []
        n = int((L - 1.6) // 3.75) if L > 6 else 0
        door = {n // 2} if L > 25 else ({0} if 20 < L <= 25 else set())
        for i in range(n):
            t = 0.8 + (i + 0.5) * (L - 1.6) / n
            if i in door:
                op = Op(t, 1.35, 0.1, 3.2)
                surround(m, fr, op, 0.2, 0.06, GREY)
                reveal(m, "stone", fr, op.ring(), 0.2, GREY)
                glazing(m, fr, Op(t, 1.35, 2.4, 3.2), 0.2, WHITE, (4, 2))
                rect(m, "trim", fr, t - 0.675, t + 0.675, 0.1, 2.4, -0.16, WHITE)
                leaf_panels(m, fr, t - 0.675, t + 0.675, 0.1, 2.4, -0.15, WHITE, ((0.05, 0.45), (0.5, 0.95)))
                box(m, "stone", fr, t - 0.95, t + 0.95, -0.2, 0.1, 0, 0.6, GREY)
                ops.append(op)
            else:
                ops.append(small_window(m, fr, t, 1.0, 3.15, 1.2, False, 0.13, (4, 6), GREY, False, d=0.16))
            ops.append(small_window(m, fr, t, 5.2, 7.2, 1.2, False, 0.13, (4, 6), GREY, False, d=0.16))
        wall(m, "render", fr, 0, L, -0.8, 8.45, ops, OCHRE)
        box(m, "stone", fr, 0, L, -0.8, 0.35, 0, 0.05, GREY, "ftlr")
        k = max(1, round(L / 17))
        for i in range(k + 1):
            t = min(max(i * L / k, 0.3), L - 0.3)
            tube(m, "trim", [fr(t, 0.1, 0.09), fr(t, 4, 0.09), fr(t, 8.3, 0.09)], 0.05, lin("#7C6A58"), 5)
    sweep(m, "render", ring, [(0.0, 8.2), (0.12, 8.3), (0.16, 8.42), (0.38, 8.5), (0.4, 8.62), (0, 8.64)], shade(OCHRE, 0.95), B, crease=20)
    T, half = lin("#7A5442"), 5.02
    roof(m, Polygon(offset_ring(ring, 0.4)), [(0, 8.6, "tiles", T), (half + 0.18, 14.25, "tiles", T)], B)
    for x, z in ((144, -640.4), (162, -639.7), (188, -638.6)):
        f = Frame((x, B, z), (1, 0, 0.03))
        box(m, "brick", f, -0.5, 0.5, 13.4, 15.4, -0.45, 0.45, lin("#A89888"), "flrbt")
    cx.solid(poly, B - 1, B + 13)
    cx.replaced.append("DENW20AL00000kB0")


def square(c, w, d, a):
    u = np.array([np.cos(a), np.sin(a)])
    v = np.array([-np.sin(a), np.cos(a)])
    c = np.asarray(c)
    return rings_of(Polygon([c - u * w / 2 - v * d / 2, c + u * w / 2 - v * d / 2, c + u * w / 2 + v * d / 2, c - u * w / 2 + v * d / 2]))[0]


def tower(cx, bid, c, w, B, eave, a):
    """Square ochre gate tower with a hollow-curved slate roof and a small onion."""
    m = cx.m
    m.group, m.eave, m.base = "towers", B + eave, B
    r = square(c, w, w, a)
    for p, q in zip(r, np.roll(r, -1, 0)):
        fr, L = Frame.edge(p, q, B)
        ops = [small_window(m, fr, L / 2, 5.0, 7.0, 0.85, False, 0.08, (2, 4), shade(OCHRE, 0.7), False),
               small_window(m, fr, L / 2, 1.7, 3.0, 0.8, False, 0.08, (4, 3), shade(OCHRE, 0.7), False)]
        wall(m, "render", fr, 0, L, -1.6, eave, ops, OCHRE)
        box(m, "stone", fr, -0.05, L + 0.05, -1.6, 0.45, 0, 0.07, lin("#8E8B82"), "ftlr")
    sweep(m, "render", r, [(0.0, 7.75), (0.12, 7.85), (0.2, 8.0), (0.05, 8.08), (0.05, 8.6), (0.18, 8.75), (0.34, 8.9), (0.4, 9.1), (0, 9.12)], shade(OCHRE, 0.97), B, crease=20)
    base = Polygon(offset_ring(r, 0.45))
    h = w / 2 + 0.45
    roof(m, base, [(0, 9.08, "slate", SLATE2), (h * 0.35, 10.0, "slate", SLATE2), (h * 0.65, 11.2, "slate", SLATE2), (h - 0.32, 12.75, "trim", LEAD)], B, 20)
    lathe(m, "trim", (c[0], B, c[1]), [(0.35, 12.6), (0.55, 12.75), (0.3, 12.95), (0.42, 13.3), (0.36, 13.6), (0.1, 13.95), (0.05, 14.4), (0, 14.9)], LEAD, 8, 50)
    cx.solid(Polygon(r), B - 1.5, B + 12)
    cx.replaced.append(bid)


def chapel(cx):
    m = cx.m
    B = 42.1
    m.group, m.eave, m.base = "chapel", B + 8.1, B
    r = square((135.6, -564.0), 9.6, 9.65, 0.012)
    CR = lin("#E8D28A")
    for p, q in zip(r, np.roll(r, -1, 0)):
        fr, L = Frame.edge(p, q, B)
        ops = []
        if fr.n[0] > 0.9:  # door towards the open lawn
            op = Op(L / 2, 1.5, 0.05, 2.95, 0.745, 14)
            surround(m, fr, op, 0.3, 0.08, lin("#A7A49A"))
            reveal(m, "stone", fr, op.ring(), 0.35, STONE)
            fill(m, "trim", fr, [op.ring()], -0.33, lin("#5B2A22"))
            box(m, "trim", fr, L / 2 - 0.03, L / 2 + 0.03, 0.05, 2.8, -0.33, -0.27, lin("#3E1C17"))
        else:
            op = Op(L / 2, 0.9, 4.0, 6.3, 0.449, 12)
            surround(m, fr, op, 0.14, 0.05, lin("#A7A49A"))
            reveal(m, "stone", fr, op.ring(), 0.35, STONE)
            glazing(m, fr, op, 0.35, lin("#6A6A66"), (3, 6), mull=False)
        ops.append(op)
        wall(m, "render", fr, 0, L, -2.2, 8.25, ops, CR)
        box(m, "stone", fr, 0, L, -2.2, 0.2, 0, 0.06, STONE, "ftlr")
    sweep(m, "render", r, [(0, 7.95), (0.12, 8.05), (0.2, 8.25), (0.3, 8.33), (0, 8.35)], shade(CR, 0.95), B, crease=20)
    roof(m, Polygon(offset_ring(r, 0.35)), [(0, 8.3, "slate", SLATE2), (5.1, 13.2, "trim", LEAD)], B)
    spike(m, (135.6, B + 13.1, -564.0), 1.3, 0.03, LEAD)
    cx.solid(Polygon(r), B - 2, B + 12)
    cx.replaced.append("DENW20AL00000kBl")


# ================================================================== garden sculpture
def garden(cx):
    m = cx.m
    m.group = "garden"
    S = [("DENW20AL0000PUTN", 71.1, -845.7, 180), ("DENW20AL0000PUTM", 89.7, -845.3, 180), ("DENW20AL0000PUTP", 104.5, -844.8, 180), ("DENW20AL0000PUTO", 123.3, -844.4, 180),
         ("DENW20AL0000PUTT", 61.1, -856.3, 135), ("DENW20AL0000PUTL", 134.0, -853.8, 225), ("DENW20AL0000PUTU", 55.1, -859.2, 135), ("DENW20AL0000PUTK", 139.9, -856.7, 225)]
    for i, (bid, x, z, h) in enumerate(S):
        g = cx.ground(x, z)
        f = Frame((x, 0, z), (U[0], 0, U[1]))
        pedestal(m, f, 1.25, 1.25, g - 0.4, g + 1.6, WHITE)
        statue(m, f"figure{i % 2}", (x, g + 1.6, z), h, 1.12, WHITE)
        cx.solid(Point(x, z).buffer(0.75, 2), g - 0.4, g + 3.4)
        cx.replaced.append(bid)
    for bid, a, b in (("DENW20AL0000PUTR", S[0], S[1]), ("DENW20AL0000PUTQ", S[2], S[3])):  # low garden walls between them
        p, q = np.array(a[1:3]), np.array(b[1:3])
        fr, L = Frame.edge(p, q, 0)
        g = cx.ground(*((p + q) / 2))
        box(m, "stone", fr, 0.6, L - 0.6, g - 0.5, g + 0.62, -0.22, 0.22, STONE, "flrbt")
        box(m, "stone", fr, 0.6, L - 0.6, g + 0.62, g + 0.76, -0.29, 0.29, STONE, "flrbtd")
        cx.solid(LineString([p, q]).buffer(0.29, cap_style=2), g - 0.5, g + 0.76)
        cx.replaced.append(bid)
    for bid, x, z, h in (("DENW20AL0000PUTX", 57.2, -924.5, 0), ("DENW20AL0000PUUP", 142.1, -921.8, 0)):
        g = cx.ground(x, z)
        f = Frame((x, 0, z), (V[0], 0, V[1]))
        pedestal(m, f, 1.9, 1.05, g - 0.4, g + 1.9, WHITE)
        statue(m, "lion", (x, g + 1.9, z), h + 90, 1.0, WHITE)
        cx.solid(Point(x, z).buffer(0.95, 2), g - 0.4, g + 2.8)
        cx.replaced.append(bid)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    ID = "DENW20AL00000"
    corps(cx)
    west = lod[ID + "kAY"]
    hole = max((r for r in west["roofs"] if len(r) > 1), key=len)[1]
    pw = Polygon(max(west["ground"], key=len), [np.array(Polygon(hole).simplify(0.15).buffer(-0.9, join_style=2).exterior.coords)])
    wing(cx, "wing_west", [ID + "kAY"], pw, 11)
    pe = unary_union([Polygon(r).buffer(0.04, join_style=2) for r in lod[ID + "kBc"]["ground"]])
    pe = max(pe.geoms, key=lambda g: g.area) if hasattr(pe, "geoms") else pe
    pe = Polygon(pe.exterior, [h for h in pe.interiors if Polygon(h).area > 50])
    wing(cx, "wing_east", [ID + "kBc"], pe, 12)
    a = np.radians(1.55)
    gatehouse(cx, "gatehouse_east", [ID + "kBk"], (221.27, -991.93), 17.9, 11.95, (-np.cos(a), -np.sin(a)))
    if WITH_ORANGERY:
        orangery(cx, [Polygon(r) for r in lod[ID + "kB0"]["ground"] if Polygon(r).area > 30])
    tower(cx, ID + "kBa", (234.2, -616.3), 5.95, 42.62, 9.05, 0.03)
    tower(cx, ID + "kBb", (232.75, -581.05), 5.9, 42.75, 9.1, -0.04)
    chapel(cx)
    garden(cx)
    return cx


def build_west_gatehouse(far, ground):
    """The western gatehouse stands outside the baked square kilometre and its state tile: mirrored from the
    eastern one across the palace axis, so its position is an estimate."""
    cx = Ctx(far, ground, None)
    p = L2((221.27, -991.93))
    c = W((-p[0], p[1]))
    a = np.radians(2 * 1.97 - 1.55)
    gatehouse(cx, "gatehouse_west", [], tuple(c), 17.9, 11.95, (np.cos(a), np.sin(a)))
    return cx

