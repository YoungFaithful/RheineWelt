"""Dormers for ordinary houses, and with plant.py the other parts of roofs: templates for public/models/roofs/roof-kit.glb. Original work, drawn after freely licensed photographs.

    blender -b -noaudio --python tools/assets/roofs/dormers.py [-- name …]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from mathutils import noise, Vector  # noqa: E402

import plant  # noqa: E402
from template import DUST, HIP, MOSS, SOOT, SUNK, Template, tube, write  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'models', 'roofs', 'roof-kit.glb')
POST, SILL, LINTEL = 0.16, 0.22, 0.14  # metres of front beside, below and above a window


def P(ox=0.0, oy=0.0, oz=0.0, ax=0.0, ay=0.0, back=0.0, ride=0):
    return (ox, oy, oz, ax, ay, back, ride)


def wave(i, seed=0.0):
    return noise.noise(Vector((i * 1.7 + seed, seed, 0.3)))


def grime(v):
    return tuple(v * m / 0.6 for m in MOSS)


def board(piece, a, b, role, cuts=4, seed=0.0):
    """A painted board (two points below, two above) that rain has marked: darker runs here and there."""
    mix = lambda p, q, k: tuple(u + (v - u) * k for u, v in zip(p, q))  # noqa: E731
    (a0, a1), (b0, b1) = a, b
    for i in range(cuts):
        k0, k1 = i / cuts, (i + 1) / cuts
        d = [tuple(min(1, 0.86 + 0.55 * wave(j, seed)) * m for m in (1, 0.98, 0.94)) for j in (i, i + 1)]
        piece.quad(mix(a0, a1, k0), mix(a0, a1, k1), mix(b0, b1, k1), mix(b0, b1, k0), role, [d[0], d[1], DUST, DUST])


def front(t, role='front', surface='trim', post=POST, sill=SILL, lintel=LINTEL):
    """The wall round each window. The windows are those of the houses' kit."""
    s = t['bay.' + surface]
    l0, l1, r1, r0 = (-0.5, 0), (-0.5, post), (0.5, -post), (0.5, 0)
    rows = [(0, -SUNK, SOOT), (0, 0.07, SOOT), (0, sill, 1.0), (1, -lintel, 1.0), (1, 0, DUST)]

    def quad(x0, x1, a, b):
        c = [P(x[1], y[1], 0, x[0], y[0]) for x, y in ((x0, a), (x1, a), (x1, b), (x0, b))]
        s.quad(*c, role, [a[2], a[2], b[2], b[2]])
    quad(l0, r0, rows[0], rows[1])
    quad(l0, r0, rows[1], rows[2])
    quad(l0, l1, rows[2], rows[3])
    quad(r1, r0, rows[2], rows[3])
    quad(l0, r0, rows[3], rows[4])


def cheeks(t, surface='clad', role='side', steps=(0, 0.3, 0.62, 1)):
    s = t[surface]
    for k in (-1, 1):
        for a, b in zip(steps, steps[1:]):
            def col(v):
                low = P(0, -SUNK * (1 - v), 0, 0.5 * k, 0, v, 2)
                high = P(0, 0, 0, 0.5 * k, 1, v, 1)
                return low, (high if v == 1 else P(0, 0.13, 0, 0.5 * k, 0, v, 2)), high
            (a0, a1, a2), (b0, b1, b2) = col(a), col(b)
            q = [((a0, b0, b1, a1), [MOSS, MOSS, 1.0, 1.0]), ((a1, b1, b2, a2), 1.0)]
            for c, d in q:
                if k > 0:
                    s.quad(*c, role, d)
                else:
                    s.quad(c[1], c[0], c[3], c[2], role, d if d == 1.0 else [MOSS, MOSS, 1.0, 1.0])


def flashing(t, role='metal', cuts=7, wide=0.1):
    """Lead below the front, dressed over the tiles, and strips along the sides where leaves and moss stay."""
    s = t['trim']
    xs = [(-0.5 + i / cuts, (-wide if i == 0 else wide if i == cuts else 0)) for i in range(cuts + 1)]
    for i in range(cuts):
        (a, oa), (b, ob) = xs[i], xs[i + 1]
        za, zb = (0.16 + 0.035 * wave(i), 0.16 + 0.035 * wave(i + 1))
        da, db = (0.62 + 0.45 * wave(i, 4), 0.62 + 0.45 * wave(i + 1, 4))
        s.quad(P(oa, 0.035, za, a, 0, 0, 2), P(ob, 0.035, zb, b, 0, 0, 2), P(ob, 0.05, 0.02, b, 0, 0, 2), P(oa, 0.05, 0.02, a, 0, 0, 2), role, [grime(da), grime(db), (db,) * 3, (da,) * 3])
        s.quad(P(oa * 0.2, 0.05, 0.02, a, 0, 0, 2), P(ob * 0.2, 0.05, 0.02, b, 0, 0, 2), P(ob * 0.2, 0.13, 0.008, b), P(oa * 0.2, 0.13, 0.008, a), role, [(da,) * 3, (db,) * 3, 0.9, 0.9])
    for k in (-1, 1):
        for v, w in ((0, 0.5), (0.5, 1)):
            c = [P(0, 0.07, 0, 0.5 * k, 0, v, 2), P(wide * k, 0.03, 0, 0.5 * k, 0, v, 2), P(wide * k, 0.03, 0, 0.5 * k, 0, w, 2), P(0, 0.07, 0, 0.5 * k, 0, w, 2)]
            d = [SOOT, MOSS, MOSS, SOOT]
            s.quad(*(c if k > 0 else c[::-1]), role, d)


def flat_top(t, out=0.3, side=0.16, thick=0.13, edge='edge', surface='top', rim=0.07):
    """A flat lid that reaches out: board all round, metal rim, felt inside it, a soffit in the shade."""
    s, top = t['trim'], t[surface]
    R = lambda x, ox, oy, oz, b: P(ox, oy, oz, x, 1, b, 1)  # noqa: E731
    l, r = (-0.5, -side), (0.5, side)
    board(s, (R(*l, 0, out, 0), R(*r, 0, out, 0)), (R(*l, thick, out, 0), R(*r, thick, out, 0)), edge)
    s.quad(R(*l, 0, 0, 0), R(*r, 0, 0, 0), R(*r, 0, out, 0), R(*l, 0, out, 0), 'front', 1.0)
    for k, x in ((-1, l), (1, r)):
        q = [R(*x, 0, out, 0), R(*x, 0, 0, 1), R(*x, thick, 0, 1), R(*x, thick, out, 0)]
        q = q if k > 0 else [q[1], q[0], q[3], q[2]]
        board(s, q[:2], q[:1:-1], edge, 3, k)
        q = [R(0.5 * k, 0, 0, 0, 0), R(*x, 0, 0, 0), R(*x, 0, 0, 1), R(0.5 * k, 0, 0, 0, 1)]
        s.quad(*(q[::-1] if k > 0 else q), 'front', 1.0)
        x1 = (x[0], x[1] - k * rim)
        q = [R(*x1, thick + 0.012, out - rim, 0), R(*x, thick, out, 0), R(*x, thick, 0, 1), R(*x1, thick + 0.012, 0, 1)]
        s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), 'metal', 1.0)
    li, ri = (l[0], l[1] + rim), (r[0], r[1] - rim)
    s.quad(R(*l, thick, out, 0), R(*r, thick, out, 0), R(*ri, thick + 0.012, out - rim, 0), R(*li, thick + 0.012, out - rim, 0), 'metal', 1.0)
    # leaves and moss gather at the back, where the lid runs into the slope
    top.quad(R(*li, thick + 0.004, out - rim, 0), R(*ri, thick + 0.004, out - rim, 0), R(*ri, thick + 0.004, 0, 0.55), R(*li, thick + 0.004, 0, 0.55), 'roof', 1.0)
    top.quad(R(*li, thick + 0.004, 0, 0.55), R(*ri, thick + 0.004, 0, 0.55), R(*ri, thick + 0.004, 0, 1), R(*li, thick + 0.004, 0, 1), 'roof', [1.0, 1.0, MOSS, MOSS])


def gutter(t, out, side, oy, radius=0.055, ride=1, pipe=-1):
    """Half a pipe along the eaves, open at the top, and its downpipe in two bends to the tiles."""
    s = t['trim']
    cut = [math.pi + math.pi * i / 4 for i in range(5)]
    ring = [(oy + radius * math.sin(a), out + radius + 0.005 - radius * math.cos(a) * -1) for a in cut]
    for (y0, z0), (y1, z1) in zip(ring, ring[1:]):
        a, b = P(-side, y0, z0, -0.5, 1, 0, ride), P(side, y0, z0, 0.5, 1, 0, ride)
        c, d = P(side, y1, z1, 0.5, 1, 0, ride), P(-side, y1, z1, -0.5, 1, 0, ride)
        s.quad(a, b, c, d, 'metal', DUST)
    (yb, zb), (yf, zf) = ring[0], ring[-1]
    s.quad(P(-side, oy - 0.03, zf - 0.01, -0.5, 1, 0, ride), P(side, oy - 0.03, zf - 0.01, 0.5, 1, 0, ride), P(side, oy - 0.03, zb, 0.5, 1, 0, ride), P(-side, oy - 0.03, zb, -0.5, 1, 0, ride), 'metal', SOOT)
    s.quad(P(side, oy - 0.03, zf - 0.008, 0.5, 1, 0, ride), P(-side, oy - 0.03, zf - 0.008, -0.5, 1, 0, ride), P(-side, yf, zf - 0.004, -0.5, 1, 0, ride), P(side, yf, zf - 0.004, 0.5, 1, 0, ride), 'metal', SOOT)
    for k in (-1, 1):
        e = [P(side * k, y, z, 0.5 * k, 1, 0, ride) for y, z in ring]
        for i in range(1, len(e) - 1):
            s.tri(*((e[0], e[i], e[i + 1]) if k < 0 else (e[0], e[i + 1], e[i])), 'metal', 1.0)
    if pipe:
        x = 0.5 * pipe
        zt = out + radius
        tube(s, [P(0.0, oy - radius + 0.01, zt, x, 1, 0, 0), P(0.01 * pipe, oy - radius - 0.06, zt - 0.01, x, 1), P(0.05 * pipe, oy - radius - 0.2, 0.05, x, 1), P(0.05 * pipe, oy - radius - 0.27, 0.03, x, 1), P(0.05 * pipe, 0.1, 0.03, x, 0)], 0.032, 'metal', 6, 0.95)


def casing(t, w=0.07, role='frame'):
    """A painted band round each window, a little proud, and a deeper sill."""
    s = t['bay.trim']
    x0, x1, z = (-0.5, POST), (0.5, -POST), 0.025

    def bar(xa, xb, ya, yb):
        s.quad(P(xa[1], ya[1], z, xa[0], ya[0]), P(xb[1], ya[1], z, xb[0], ya[0]), P(xb[1], yb[1], z, xb[0], yb[0]), P(xa[1], yb[1], z, xa[0], yb[0]), role)
    a0, b1 = (x0[0], x0[1] - w), (x1[0], x1[1] + w)
    bar(a0, x0, (0, SILL), (1, -LINTEL))
    bar(x1, b1, (0, SILL), (1, -LINTEL))
    bar(a0, b1, (1, -LINTEL), (1, -LINTEL + w))
    bar(a0, b1, (0, SILL - w), (0, SILL))
    for k, x in ((-1, a0), (1, b1)):
        q = [P(x[1], SILL - w, z, x[0]), P(x[1], SILL - w, 0, x[0]), P(x[1], w - LINTEL, 0, x[0], 1), P(x[1], w - LINTEL, z, x[0], 1)]
        s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), role, 0.95)


def R(x, ox, oy, oz=0.0, back=0.0):
    """A point on the dormer's own roof."""
    return P(ox, oy, oz, x, 1, back, 1)


def shed_top(t, out=0.26, side=0.12, thick=0.1, tails=True, edge='edge'):
    """Tiles that fall to the front over a thin board; under them the ends of the rafters."""
    s, top = t['trim'], t['top']
    l, r = (-0.5, -side), (0.5, side)
    top.quad(R(*l, thick, out), R(*r, thick, out), R(*r, thick, 0, 0.7), R(*l, thick, 0, 0.7), 'roof', 1.0)
    top.quad(R(*l, thick, 0, 0.7), R(*r, thick, 0, 0.7), R(*r, thick, 0, 1), R(*l, thick, 0, 1), 'roof', [1.0, 1.0, MOSS, MOSS])
    s.quad(R(*l, 0, out), R(*r, 0, out), R(*r, thick, out), R(*l, thick, out), edge, 0.9)
    s.quad(R(*l, 0, 0), R(*r, 0, 0), R(*r, 0, out), R(*l, 0, out), 'edge', 1.0)
    for k, x in ((-1, l), (1, r)):
        q = [R(*x, -0.04, out), R(*x, -0.04, 0, 1), R(*x, thick + 0.015, 0, 1), R(*x, thick + 0.015, out)]
        s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), edge, 1.0)
        q = [R(0.5 * k, 0, 0), R(*x, 0, 0), R(*x, 0, 0, 1), R(0.5 * k, 0, 0, 0, 1)]
        s.quad(*(q[::-1] if k > 0 else q), 'edge', 1.0)
    if tails:
        b = t['bay.trim']
        for x in (-0.5, 0.0) if tails is True else tails:
            ox, w = (0.05 if x < -0.4 else 0.0), 0.04
            y0, y1, z0, z1 = -0.13, 0.0, 0.0, out - 0.03
            b.quad(R(x, ox - w, y0 + 0.03, z1), R(x, ox + w, y0 + 0.03, z1), R(x, ox + w, y1, z1), R(x, ox - w, y1, z1), 'frame', 0.95)
            b.quad(R(x, ox - w, y0, z0), R(x, ox + w, y0, z0), R(x, ox + w, y0 + 0.03, z1), R(x, ox - w, y0 + 0.03, z1), 'frame', 1.0)
            b.quad(R(x, ox + w, y0 + 0.03, z1), R(x, ox + w, y0, z0), R(x, ox + w, y1, z0), R(x, ox + w, y1, z1), 'frame', 1.0)
            b.quad(R(x, ox - w, y0, z0), R(x, ox - w, y0 + 0.03, z1), R(x, ox - w, y1, z1), R(x, ox - w, y1, z0), 'frame', 1.0)


def gable_top(t, out=0.24, side=0.2, thick=0.09, deep=0.13, edge='edge', gable=('clad', 'side'), valley=True):
    """Two slopes with a board along the front, a cap on the ridge and metal where they run into the roof of the house."""
    s, top = t['trim'], t['top']
    if gable:
        t[gable[0]].tri(R(-0.5, 0, 0), R(0.5, 0, 0), R(0, 0, 0), gable[1], 1.0)
    for k in (-1, 1):
        x = (0.5 * k, side * k)

        def both(*q, on=s, role=edge, dirt=1.0):
            d = dirt if isinstance(dirt, list) else [dirt] * 4
            on.quad(*(q if k > 0 else q[::-1]), role, d if k > 0 else d[::-1])
        both(R(*x, thick, out), R(*x, thick, 0, 0.75), R(0, 0, thick, 0, 0.75), R(0, 0, thick, out), on=top, role='roof', dirt=[DUST, DUST, 1.0, 1.0])
        both(R(*x, thick, 0, 0.75), R(*x, thick, 0, 1), R(0, 0, thick, 0, 1), R(0, 0, thick, 0, 0.75), on=top, role='roof', dirt=[DUST, MOSS, MOSS, 1.0])
        q = (R(0, 0, -deep, out), R(*x, -deep, out), R(*x, thick + 0.012, out), R(0, 0, thick + 0.012, out))
        q = q if k > 0 else (q[1], q[0], q[3], q[2])
        board(s, q[:2], q[:1:-1], edge, 3, k)
        both(R(0, 0, 0, 0), R(*x, 0, 0), R(*x, -deep, out), R(0, 0, -deep, out), dirt=SOOT)
        both(R(*x, -0.03, out), R(*x, -0.03, 0, 1), R(*x, thick, 0, 1), R(*x, thick, out), dirt=0.95)
        both(R(*x, 0, 0), R(0.5 * k, 0, 0, 0), R(0.5 * k, 0, 0, 0, 1), R(*x, 0, 0, 1))
        both(R(0, 0.1 * k, thick + 0.008, out), R(0, 0.1 * k, thick + 0.008, 0, 1), R(0, 0, thick + 0.045, 0, 1), R(0, 0, thick + 0.045, out), role='roof', dirt=[SOOT, SOOT, DUST, DUST])
        both(R(0, 0, thick, out), R(0, 0.1 * k, thick, out), R(0, 0.1 * k, thick + 0.008, out), R(0, 0, thick + 0.045, out), role='roof')
        if valley:
            V = lambda ax, ox, oz: P(ox, 0.03, oz, ax, 0, 1, 3)  # noqa: E731
            both(V(*x, 0.16), V(*x, -0.02), V(0, 0, -0.2), V(0, 0, 0.0), role='metal', dirt=[MOSS, SOOT, 1.0, 1.0])


def hip_top(t, out=0.16, side=0.18, thick=0.09, edge='edge'):
    """A gable whose front falls back too, with caps on its hips, as over the small windows of old steep roofs."""
    s, top = t['trim'], t['top']
    A = lambda oy, oz=0.0: P(0, oy, oz - HIP, 0, 1, 0, 1)  # noqa: E731 - where the ridge ends
    top.tri(R(-0.5, -side, thick, out), R(0.5, side, thick, out), A(thick), 'roof', [DUST, DUST, 1.0])
    s.quad(R(-0.5, -side, 0, out), R(0.5, side, 0, out), R(0.5, side, thick, out), R(-0.5, -side, thick, out), edge)
    s.quad(P(0, 0, 0, -0.5, 1), P(0, 0, 0, 0.5, 1), R(0.5, side, 0, out), R(-0.5, -side, 0, out), 'edge')
    for k in (-1, 1):
        x = (0.5 * k, side * k)

        def both(*q, on=s, role=edge, dirt=1.0):
            d = dirt if isinstance(dirt, list) else [dirt] * len(q)
            q, d = (q, d) if k > 0 else (q[::-1], d[::-1])
            (on.quad if len(q) == 4 else on.tri)(*q, role, d)
        E = lambda oy, oz=0.0, b=0.0: P(side * k, oy, oz, 0.5 * k, 1, b, 1)  # noqa: E731
        both(E(thick, out), E(thick, 0, 1), P(0, thick, 0, 0, 1, 1, 1), A(thick), on=top, role='roof', dirt=[DUST, MOSS, MOSS, 1.0])
        both(E(-0.02, out), E(-0.02, 0, 1), E(thick, 0, 1), E(thick, out))
        both(E(0, out), P(0, 0, 0, 0.5 * k, 1), P(0, 0, 0, 0.5 * k, 1, 1, 1), E(0, 0, 1))
        # caps: a flat ridge along each hip and along the ridge
        w = 0.09
        c0, c1 = E(thick + 0.05, out), A(thick + 0.05)
        both(P(side * k - w * k, thick + 0.0, out, 0.5 * k, 1, 0, 1), P(side * k + 0.02 * k, thick, out - w, 0.5 * k, 1, 0, 1), c0, role='roof', dirt=DUST)
        both(P(side * k + 0.02 * k, thick + 0.01, out - w, 0.5 * k, 1, 0, 1), P(0.09 * k, thick + 0.01, -HIP - 0.06, 0, 1, 0, 1), c1, c0, role='roof', dirt=[SOOT, SOOT, DUST, DUST])
        both(P(0, thick + 0.01, 0.12 - HIP, 0, 1, 0, 1), P(side * k - w * k, thick + 0.01, out, 0.5 * k, 1, 0, 1), c0, c1, role='roof', dirt=[SOOT, SOOT, DUST, DUST])
        both(P(0.1 * k, thick + 0.01, -HIP, 0, 1, 0, 1), P(0.1 * k, thick + 0.01, 0, 0, 1, 1, 1), P(0, thick + 0.05, 0, 0, 1, 1, 1), A(thick + 0.05), role='roof', dirt=[SOOT, SOOT, DUST, DUST])


def corner_posts(t, w=0.1, role='edge'):
    s = t['trim']
    for k in (-1, 1):
        a, b = (0.02 * k, (0.02 - w) * k)
        q = [P(b, 0, 0.02, 0.5 * k), P(a, 0, 0.02, 0.5 * k), P(a, 0, 0.02, 0.5 * k, 1), P(b, 0, 0.02, 0.5 * k, 1)]
        s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), role, [SOOT, SOOT, 1.0, 1.0])
        q = [P(a, 0, 0.02, 0.5 * k), P(a, 0, -w, 0.5 * k), P(a, 0, -w, 0.5 * k, 1), P(a, 0, 0.02, 0.5 * k, 1)]
        s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), role, [SOOT, SOOT, 1.0, 1.0])


def seams(t, at=(0.0, 0.25, 0.5, 0.75)):
    """Standing seams of a metal side, and one over the lid at every window."""
    s, h = t['trim'], 0.028
    for k in (-1, 1):
        for v in at:
            low, high = P(0, 0.05, -0.02, 0.5 * k, 0, v, 2), P(0, 0, -0.02, 0.5 * k, 1, v, 1)
            lo, hi = (h * k,) + low[1:], (h * k,) + high[1:]
            back = lambda p: p[:2] + (p[2] - 0.02,) + p[3:]  # noqa: E731
            q = [low, lo, hi, high]
            s.quad(*(q if k > 0 else q[::-1]), 'side', 0.95)
            q = [lo, back(lo), back(hi), hi]
            s.quad(*(q if k > 0 else [q[1], q[0], q[3], q[2]]), 'side', 1.0)
            q = [back(lo), back(low), back(high), back(hi)]
            s.quad(*(q if k > 0 else q[::-1]), 'side', 0.7)


def flat_a():
    """Slated sides and posts, white windows, a lid that reaches far out, gutter and downpipe."""
    t = Template('flat-a', 'flat')
    front(t, 'side', 'clad')
    cheeks(t)
    flat_top(t)
    gutter(t, 0.3, 0.17, 0.09)
    flashing(t)
    return t


def flat_b():
    """A box of folded zinc: seams on its sides, a narrow lid, water runs off to the back."""
    t = Template('flat-b', 'flat')
    front(t)
    cheeks(t, 'trim')
    flat_top(t, 0.09, 0.05, 0.16, 'side')
    seams(t)
    flashing(t)
    return t


def flat_c():
    """Rendered front, slated sides, a deep painted board round the lid: the wide ones of the sixties and seventies."""
    t = Template('flat-c', 'flat')
    front(t)
    cheeks(t)
    flat_top(t, 0.34, 0.2, 0.24, 'front')
    corner_posts(t, 0.1, 'front')
    flashing(t)
    return t


def shed_a():
    """Small shingles on front and sides, white bands round the windows, rafter ends, gutter and downpipe."""
    t = Template('shed-a', 'shed')
    front(t, 'side', 'clad')
    casing(t)
    cheeks(t)
    shed_top(t)
    gutter(t, 0.26, 0.13, 0.06, pipe=1)
    flashing(t)
    return t


def shed_b():
    """Plain and thin, as after the war: rendered front, slated sides, a narrow board, a gutter without a pipe."""
    t = Template('shed-b', 'shed')
    front(t)
    cheeks(t)
    shed_top(t, 0.18, 0.07, 0.08, tails=False, edge='front')
    gutter(t, 0.18, 0.08, 0.04, 0.045, pipe=0)
    flashing(t)
    return t


def shed_c():
    """Dark timber: posts at the corners, a beam below and above the windows, the tiles go down the sides."""
    t = Template('shed-c', 'shed')
    front(t, 'edge')
    corner_posts(t, 0.13)
    casing(t, 0.05)
    cheeks(t, 'top', 'roof')
    shed_top(t, 0.3, 0.16, 0.1, tails=(-0.5,))
    flashing(t)
    return t


def gable_a():
    """All in slate with a pointed gable: boards that reach out in front, a white band round the window."""
    t = Template('gable-a', 'gable')
    front(t, 'side', 'clad')
    casing(t)
    cheeks(t)
    gable_top(t)
    flashing(t)
    return t


def gable_b():
    """Rendered, with a moulding under the gable like a small house front."""
    t = Template('gable-b', 'gable')
    front(t)
    cheeks(t)
    corner_posts(t, 0.14, 'front')
    gable_top(t, 0.12, 0.1, 0.09, 0.1, 'front', ('trim', 'front'))
    s = t['trim']
    for (y0, z0), (y1, z1) in zip(((-0.09, 0.02), (-0.02, 0.08)), ((-0.02, 0.08), (0.02, 0.08))):
        s.quad(P(-z0, y0, z0, -0.5, 1), P(z0, y0, z0, 0.5, 1), P(z1, y1, z1, 0.5, 1), P(-z1, y1, z1, -0.5, 1), 'front', 1.0)
    s.quad(P(-0.08, 0.02, 0.08, -0.5, 1), P(0.08, 0.02, 0.08, 0.5, 1), P(0.08, 0.05, 0, 0.5, 1), P(-0.08, 0.05, 0, -0.5, 1), 'metal', DUST)
    flashing(t)
    return t


def gable_c():
    """The front of its roof falls back as well; sheet metal round the window."""
    t = Template('gable-c', 'hip')
    front(t, 'edge')
    cheeks(t, 'trim', 'edge')
    hip_top(t)
    flashing(t)
    return t


ALL = [gable_a, gable_b, gable_c, shed_a, shed_b, shed_c, flat_a, flat_b, flat_c]
# only for the previews; the game brings its own paint
PAINT = {'shed-a': dict(side=(0.32, 0.09, 0.05)), 'shed-c': dict(edge=(0.07, 0.04, 0.03)), 'flat-b': dict(side=(0.3, 0.32, 0.33), front=(0.3, 0.32, 0.33), roof=(0.2, 0.21, 0.22)),
         'gable-a': dict(roof=(0.07, 0.075, 0.08), side=(0.07, 0.075, 0.08), edge=(0.1, 0.1, 0.085)), 'gable-c': dict(edge=(0.06, 0.05, 0.045)),
         'flat-a': dict(roof=(0.12, 0.12, 0.12)), 'flat-c': dict(roof=(0.12, 0.12, 0.12))}


if __name__ == '__main__':
    want = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    made = [f() for f in ALL + plant.ALL if not want or f.__name__.replace('_', '-') in want]
    for t in made:
        t.shade()
        print(f'  {t.name}: {t.triangles(1)} triangles with one window, {t.triangles(3)} with three')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    write(OUT, made, {'post': POST, 'sill': SILL, 'lintel': LINTEL})
