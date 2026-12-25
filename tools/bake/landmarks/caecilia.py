"""St. Caecilia in Benrath (neo-Gothic, 1901-03, older tower raised with it) and the market square in front.
Plan and heights: state building model and the corner points of the City of Duesseldorf's textured model; window layout read
off that model's walls; paving from the aerial photo; lamps from the map. The church is built in its own axes (u = along the
nave to the east, v = to the south, metres from the west end of the nave ridge) and turned into the world at the end.
What had to be guessed is listed in NOTES["facades"]."""
import numpy as np
from annette import P2, pave
from bahnhof import GLYPHS  # noqa: F401  (lettering, used through annette.text)
from geom import Frame, Mesh, Op, band, box, fill, flat, lathe, lin, louvre, quad, rect, reveal, roof, shade, skirt, sweep, tube, wall
from gothic import (BRICK, BRICK2, DARK, GOLD, IRON, LEAD, OAK, SLATE, SLATED, STONE, STONED, UP3, Pointed, arch_band, blind, buttress, crossflower,
                    dormer, faced, finial, foil, frieze, gable_coping, lancet, octagon, plate, polys, slope, spire, string, window)
from schloss import Ctx
from shapely.geometry import Point, Polygon, box as sbox
from shapely.ops import unary_union

ANCHOR = np.array([370.0, 0.0, -1130.0])
CHURCH, SACRISTY = "DENW20AL00000lBe", "DENW20AL00000lBD"
SEATS = ["DENW20AL00013" + k for k in ("KHV", "KHE", "KHH", "KHF", "KHW", "KHD")]
LOD2 = {"351_5670": [CHURCH, SACRISTY, *SEATS]}
O, A = np.array([358.0, -1130.6]), np.radians(3.3)
C, S = np.cos(A), np.sin(A)
G0, FLOOR = 40.2, 41.6  # foot of all walls (below the ground), floor inside
PLINTH, SILL, EAVE, RIDGE = 42.35, 46.1, 56.4, 64.4
PAVER, PLASTER, BRONZE = lin("#8B8780"), lin("#75776F"), lin("#45484A")  # steps, plinth, portal door
E = lambda a, b: Frame.edge(a, b, 0)  # noqa: E731
CHOIRLIGHT, NAVELIGHT = (.34, .22, .10), (.16, .105, .05)


def W(u, v):
    """Church axes to world plan."""
    return float(O[0] + u * C - v * S), float(O[1] + u * S + v * C)


def turn(cx):
    """Church axes to world, for the whole build."""
    R = np.array([[C, 0, S], [0, 1, 0], [-S, 0, C]])  # row vectors
    off = np.array([O[0], 0, O[1]])
    for L in cx.m.b.values():
        L[:] = [(P @ R + off, N @ R, uv, c, a) for P, N, uv, c, a in L]
    cx.col[:] = [np.asarray(t, float).reshape(-1, 3, 3) @ R + off for t in cx.col]
    for q in cx.lights:
        for k in ("position", "target"):
            x, y, z = q[k]
            q[k] = [round(W(x, z)[0], 2), y, round(W(x, z)[1], 2)]


def face(cx, p0, p1, y1, wins=(), holes=(), col=BRICK, plinth=True, y0=G0, sill=True, eave=None, light=DARK, base=PLINTH, cornice=True):
    """Church wall: plinth, string course, eaves cornice, windows. wins: (t, w, y0, y1, lights, kind)."""
    m = cx.m
    fr, L = E(p0, p1)
    ops = [window(m, fr, Pointed(t, w, a, b, 1.0, 7), n, k, light=light) for t, w, a, b, n, k in wins]
    wall(m, "brick", fr, 0, L, y0, y1, [*ops, *holes], col)
    if plinth and not holes:
        foot(m, fr, 0, L, base)
    if sill:
        string(m, fr, 0, L, SILL, ends=False)
    if cornice:
        e = y1 if eave is None else eave
        string(m, fr, 0, L, e - .28, .28, .22, STONED, False)
        if not m.far:
            rect(m, "brick", fr, 0, L, e - .55, e - .28, .05, BRICK2)
    return fr, L


def foot(m, fr, t0, t1, base=PLINTH, d=.12):
    if t1 - t0 < .05:
        return
    box(m, "stone", fr, t0, t1, G0, base - .2, 0, d, PLASTER, "flr")
    slope(m, "stone", fr, t0, t1, base - .2, base, d + .06, 0, shade(STONED, .7), ends=False)


def foot3(m, fr, t, w, d, base=PLINTH):
    """Plinth on three sides of a buttress."""
    if m.far:
        return
    a, b, e = t - w / 2 - .1, t + w / 2 + .1, d + .12
    box(m, "stone", fr, a, b, G0, base - .2, 0, e, PLASTER, "flr")
    box(m, "stone", fr, a - .05, b + .05, base - .2, base - .1, 0, e + .05, shade(STONED, .7), "flrtd")
    slope(m, "stone", fr, a, b, base - .1, base + .02, e, d - .02, shade(STONED, .7))


def but(cx, fr, t, w, d, tops=(46.75, 51.0, 55.4), y=G0):
    """Buttress of the nave type: three stone-capped steps over a plinth (photo of the north side)."""
    m = cx.m
    buttress(m, fr, t, w, y, [(h, d * k) for h, k in zip(tops, (1, .72, .5))], BRICK, STONED)
    if not m.far:
        foot3(m, fr, t, w, d)
        string(m, fr.at(t - w / 2, 0, d), -.02, w + .02, SILL, .22, .1)
    cx.solid(Polygon([P2(fr, t - w / 2, -.1), P2(fr, t + w / 2, -.1), P2(fr, t + w / 2, d), P2(fr, t - w / 2, d)]), G0, tops[1])


# ================================================================== tower
T0, T1, TV = -6.5, .45, 3.42  # west and east face, half width
TC = (-3.02, 0.0)


def clock(m, fr, t, y, r=.86):
    k = np.linspace(0, 2 * np.pi, 25)[:-1]
    ring = np.column_stack([t + r * np.cos(k), y + r * np.sin(k)])
    if m.far:
        fill(m, "trim", fr, [ring[::3]], .06, lin("#17181A"))
        return
    band(m, "trim", fr, ring, np.column_stack([t + (r + .07) * np.cos(k), y + (r + .07) * np.sin(k)]), 0, .10, GOLD)
    fill(m, "trim", fr, [ring], .06, lin("#17181A"))
    for i in range(12):  # hour strokes, longer at the quarters
        a = i * np.pi / 6
        d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)])
        r0, w = (.42, .075) if i % 3 == 0 else (.50, .055)
        P = [d * r * r0 / .86 * 1.0 + s * w, d * (r - .05) + s * w, d * (r - .05) - s * w, d * r * r0 / .86 - s * w]
        faced(m, "glass", [fr(t + x, y + z, .07) for x, z in P], fr.n, (.55, .40, .14))
        faced(m, "trim", [fr(t + x, y + z, .075) for x, z in [(p[0] * 1.0, p[1] * 1.0) for p in P]], fr.n, GOLD)
    for a, l, w in ((np.radians(312), .46, .06), (np.radians(138), .72, .045)):  # hands
        d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)])
        faced(m, "trim", [fr(*(np.array([t, y]) + q), .10) for q in (-d * .14 + s * w, d * l * .7 + s * w, d * l, d * l * .7 - s * w, -d * .14 - s * w)], fr.n, GOLD)


def belfry(m, fr, L):
    """Bell stage of one side: tall traceried opening with louvres, blind lancets, inverted slate corners."""
    c = L / 2
    op = Pointed(c, 1.6, 65.4, 73.7, 1.0, 7)
    if m.far:
        fill(m, "trim", fr, [Pointed(c, 1.6, 65.4, 73.7, 1, 2).ring()], .05, lin("#4C4A44"))
        return op, []
    reveal(m, "brick", fr, op.ring(), .5, BRICK2)
    arch_band(m, fr, op, .28, .012, BRICK2)
    slope(m, "stone", fr, c - .95, c + .95, 65.05, 65.4, .18, -.5, STONE)
    plate(m, "stone", fr, Polygon(op.ring()).difference(unary_union(belfry_lights(op))), -.34, -.18, STONED)
    fill(m, "trim", fr, [op.ring()], -.62, lin("#141414"))
    for y in np.arange(65.75, 72.9, .52):  # sound louvres, sloping outward
        w = .76 if y < op.spring else max(.76 - (y - op.spring) * .42, .12)
        quad(m, "trim", fr, (c - w, y, -.30), (c + w, y, -.30), (c + w, y + .40, -.60), (c - w, y + .40, -.60), lin("#6D6A62"))
        quad(m, "trim", fr, (c - w, y, -.30), (c - w, y - .05, -.30), (c + w, y - .05, -.30), (c + w, y, -.30), lin("#55534C"))
    nic = [blind(m, fr, Pointed(c + s * 1.72, .62, 65.7, 70.3, 1.1, 5), .13) for s in (-1, 1)]
    return op, nic


def belfry_lights(op):
    a = [lancet(op.t + s * .37, .58, op.y0 + .05, op.spring + .15, 1.0, True) for s in (-1, 1)]
    return a + [foil(op.t, op.spring + .82, .36, 4, np.pi / 4)]


def tower(cx):
    m = cx.m
    m.group, m.eave, m.base = "tower", 72.5, 41
    P = [(T0, -TV), (T0, TV), (T1, TV), (T1, -TV)]  # west, south, east, north
    ch = 1.22  # width of the cut corners above 71.2
    for i, side in enumerate("wsen"):
        fr, L = E(P[i], P[(i + 1) % 4])
        c = L / 2
        holes = []
        y0 = G0 if side in "wsn" else 56
        if side == "w":
            holes.append(portal(cx, fr, c))
            holes.append(window(m, fr, Pointed(c, 2.3, 48.7, 54.1, 1.0, 8), 3, "bladder", light=NAVELIGHT))
        if side == "w":  # storey below the clock: lancet whose head disappears behind the dial, blind ones beside it
            holes.append(window(m, fr, Pointed(c, 1.0, 57.2, 61.7, 1.0, 6), 2, "plain", light=DARK, sill=.25, arch=.2))
            if not m.far:
                holes += [blind(m, fr, Pointed(c + q * 1.45, .8, 57.2, 61.3, 1.1, 5), .12) for q in (-1, 1)]
                slit(m, fr, c - 1.75, .24, 54.6, 55.7)
                slit(m, fr, c + 1.75, .24, 54.6, 55.7)
        bo, nic = belfry(m, fr, L)
        # wall up to the start of the cut corners, then the shape between the inverted triangles and the gable
        wall(m, "brick", fr, 0, L, y0, 64.0, holes, BRICK)
        ring = np.array([(0, 64.0), (L, 64.0), (L, 68.1), (L - ch, 71.2), (L - ch, 72.6), (c, 77.5), (ch, 72.6), (ch, 71.2), (0, 68.1)])
        fill(m, "brick", fr, [ring] + ([] if m.far else [o.ring()[::-1] for o in [bo, *nic]]), 0, BRICK)
        gable_coping(m, fr, ch, L - ch, 72.6, c, 77.5, -.2, .16, .26, shade(STONED, .75), knee=True)
        crossflower(m, fr(c, 77.75, -.05), 1.15, STONED)
        # courses
        slope(m, "stone", fr, -.16, L + .16, 64.05, 64.75, .16, 0, STONED, False)
        frieze(m, fr, 0, L, 64.05, BRICK, .58, .55, .09)
        string(m, fr, 0, L, 56.2, .3, .16, ends=False)
        if side in "wsn":
            string(m, fr, 0, L if side == "n" else (2.9 if side == "s" else c - 1.85), SILL, ends=False)
            if side == "w":
                string(m, fr, c + 1.85, L, SILL, ends=False)
            if side != "w":
                foot(m, fr, 0, L)
            else:
                foot(m, fr, 0, c - 1.9)
                foot(m, fr, c + 1.9, L)
        if side in "wsn":
            clock(m, fr, c, 61.75)
        # gable roof running into the spire
        a, b, t = fr(ch, 72.6, 0), fr(L - ch, 72.6, 0), fr(c, 77.5, 0)
        inn = np.array([TC[0], 0, TC[1]])
        k0, k1 = [q + (inn + UP3 * q[1] - q) * .55 for q in (a, b)], t + (inn + UP3 * t[1] - t) * .75
        faced(m, "slate", [a, t, k1, k0[0]], UP3 - fr.t * .5, SLATE)
        faced(m, "slate", [b, t, k1, k0[1]], UP3 + fr.t * .5, SLATE)
        # cut corner to the right of this side: slate triangle below, brick strip above
        n2 = E(P[(i + 1) % 4], P[(i + 2) % 4])[0]
        p, q, r = fr(L, 68.1, 0), fr(L - ch, 71.2, 0), n2(ch, 71.2, 0)
        d = fr.n + n2.n
        faced(m, "slate", [p, r, q], d + UP3, SLATED)
        faced(m, "brick", [q, r, r + UP3 * 1.4, q + UP3 * 1.4], d, BRICK)
        if not m.far:
            faced(m, "stone", [q + d * .05, r + d * .05, r + d * .05 + UP3 * .16, q + d * .05 + UP3 * .16], d, STONED)
            tube(m, "trim", [p, (p + q) / 2, q], .05, LEAD, 5)
            tube(m, "trim", [p, (p + r) / 2, r], .05, LEAD, 5)
    # spire: eight sides, slightly broken near the foot
    r0 = TV + .12
    T = spire(m, TC, r0, 72.55, 78.0, eave=.25, rtop=2.42 * .98, a0=np.pi / 8)
    T += spire(m, TC, 2.42 * .98 * np.cos(np.pi / 8), 78.0, 97.0, a0=np.pi / 8)
    finial(m, TC[0], 96.9, TC[1], 3.4, True, .24)
    # buttresses at the corners: two stone steps and a small stone gable just under the string course (photos)
    for (p0, p1), t in (((P[0], P[1]), .5), ((P[0], P[1]), 2 * TV - .5), ((P[1], P[2]), .55), ((P[3], P[0]), T1 - T0 - .55), ((P[3], P[0]), 1.0)):
        fr, L = E(p0, p1)
        a, b = t - .45, t + .45
        buttress(m, fr, t, .9, G0, [(46.75, .7), (51.0, .5)], BRICK, STONED)
        box(m, "brick", fr, a, b, 50.4, 54.3, -.05, .34, BRICK, "flr")
        g = fr.at(0, 0, .34)
        fill(m, "brick", g, [np.array([(a, 54.3), (b, 54.3), (t, 55.5)])], 0, BRICK)
        gable_coping(m, g, a - .06, b + .06, 54.25, t, 55.55, -.4, .08, .16, STONED, knee=False)
        foot3(m, fr, t, .9, .7)
        cx.solid(Polygon([P2(fr, a, -.1), P2(fr, b, -.1), P2(fr, b, .7), P2(fr, a, .7)]), G0, 50)
    cx.solid(Polygon(P), G0, 72.6)
    # stair turret between tower and south aisle
    m.group = "stairturret"
    c, r = (-1.55, 4.15), 1.62
    R = octagon(c, r)
    prism(m, R, G0, 59.2, BRICK)
    sweep(m, "stone", R, [(0, 0), (.14, .1), (.14, .22), (0, .30)], STONED, 56.2) if not m.far else None
    sweep(m, "stone", R, [(0, 0), (.16, .12), (.16, .3)], STONED, 58.95)
    if not m.far:
        sweep(m, "stone", R, [(0, -.12), (.12, -.1), (.12, 0), (0, .15)], STONED, PLINTH - .1)
        for i in range(8):
            a, b = R[i], R[(i + 1) % 8]
            fr, L = E(a, b)
            if fr.n[2] > .3:
                for y0, y1 in ((57.1, 58.35), (52.2, 53.6), (48.0, 49.4), (44.2, 45.6)):
                    if (i + int(y0)) % 2 == 0 or y0 > 57:
                        slit(m, fr, L / 2, .26, y0, y1)
    spire(m, c, r + .18, 59.25, 62.0, col=SLATE, a0=np.pi / 8)
    finial(m, c[0], 61.95, c[1], .8)
    cx.solid(Polygon(R), G0, 59)


def prism(m, R, y0, y1, col, mat="brick"):
    p = Polygon(R)
    skirt(m, mat, p, y0, y1, col)


def slit(m, fr, t, w, y0, y1):
    """Narrow window laid on the wall (stone frame, dark pane)."""
    if m.far:
        return
    box(m, "stone", fr, t - w / 2 - .1, t + w / 2 + .1, y0 - .12, y1 + .12, 0, .035, STONE, "flrtd")
    rect(m, "glass", fr, t - w / 2, t + w / 2, y0, y1, .045, DARK, [(.26, 0), (.74, 0), (.74, 1), (.26, 1)])


def portal(cx, fr, c):
    """West portal (photo 2007): stone, steep gable with blind tracery, moulded jambs with one shaft each side, tympanum
    of three lights over a double bronze door, globe lamps left and right."""
    m, y = cx.m, FLOOR
    op = Pointed(c, 2.75, y, 46.15, .86, 8)
    if m.far:
        plate(m, "stone", fr, Polygon([(c - 1.7, G0), (c + 1.7, G0), (c + 1.7, 45.3), (c, 47.6), (c - 1.7, 45.3)]), 0, .3, STONE)
        fill(m, "trim", fr, [Pointed(c, 1.8, y, 45.7, .86, 2).ring()], .33, BRONZE)
        return op
    f = fr.at(0, 0, .34)  # the stone front stands a hand's breadth before the brick
    front = Polygon([(c - 1.75, G0), (c + 1.75, G0), (c + 1.75, 45.25), (c + 1.5, 45.25), (c, 47.55), (c - 1.5, 45.25), (c - 1.75, 45.25)])
    tre = [foil(c, 46.72, .33, 4, 0), foil(c - .42, 46.27, .13, 3, .5), foil(c + .42, 46.27, .13, 3, np.pi - .5), foil(c, 47.12, .10, 3, np.pi / 2)]
    plate(m, "stone", f, front.difference(unary_union([Polygon(op.ring()), sbox(c - 1.375, G0, c + 1.375, y + .1), *tre])), -.34, 0, STONE)
    for g in tre:
        plate(m, "stone", f, g, -.2, -.1, shade(STONE, .7), edges=False)
    for q in (-1, 1):  # bases, capitals and shoulders of the outer piers
        t = c + q * 1.56
        box(m, "stone", f, t - .24, t + .24, G0, y + .32, 0, .12, shade(STONE, .85), "flrt")
        slope(m, "stone", f, t - .22, t + .22, y + .32, y + .52, .09, 0, STONE)
        box(m, "stone", f, t - .24, t + .24, 45.12, 45.32, -.3, .1, STONED, "flrtd")
    gable_coping(m, f, c - 1.66, c + 1.66, 45.2, c, 47.65, -.34, .14, .2, STONED, knee=False)
    o, n = op, 0.0
    for i in range(3):  # stepped mouldings
        reveal(m, "stone", f, o.ring(), .22, shade(STONE, 1.0 - .06 * i), n)
        q = o.grow(-.16, 0)
        band(m, "stone", f, q.ring(), o.ring(), n - .22, n - .22, STONE, inner=False, outer=False, skip_first=True)
        if i < 2:  # round moulding along the arch
            k = o.grow(-.05, 0).ring()[2:]
            tube(m, "stone", [f(a, b, n - .16) for a, b in k], .055, STONE, 6)
        for w in (-1, 1):
            t = c + w * (o.w / 2 - .08)
            if i == 1:
                lathe(m, "stone", f(t, y, n - .14), [(.14, 0), (.14, .35), (.10, .45), (.065, .5), (.065, o.spring - y - .38), (.09, o.spring - y - .34), (.08, o.spring - y - .28), (.15, o.spring - y - .06), (.16, o.spring - y + .04)], STONE, 10)
            else:
                lathe(m, "stone", f(t, y, n - .14), [(.10, 0), (.10, .35), (.055, .42), (.055, o.spring - y + .02)], STONE, 8)
        o, n = q, n - .22
    w, sp = o.w / 2, 44.35
    d = n - .12
    reveal(m, "stone", f, o.ring(), .12, STONE, n)
    head = Polygon(o.ring()).intersection(sbox(c - 3, sp, c + 3, 50))
    g = [lancet(c, .5, sp + .1, sp + 1.18, 1, True), lancet(c - .58, .42, sp + .1, sp + .52, .8, True), lancet(c + .58, .42, sp + .1, sp + .52, .8, True),
         foil(c - .47, sp + .72, .15, 3, .9), foil(c + .47, sp + .72, .15, 3, np.pi - .9)]
    hr = np.array(head.exterior.coords)[:-1]
    fill(m, "glass", f, [hr if head.exterior.is_ccw else hr[::-1]], d + .02, (.42, .27, .12), (c - 3, c + 3, sp, sp + 2))
    plate(m, "stone", f, head.difference(unary_union(g)), d + .02, d + .1, STONE)
    box(m, "stone", f, c - w, c + w, sp - .1, sp + .08, d, d + .14, STONE, "ftd")
    for q in (-1, 1):  # bronze leaves with a little relief: tree lines and roundels, city wall on the right one
        a, b = sorted((c + q * .012, c + q * w))
        box(m, "trim", f, a, b, y, sp - .1, d - .05, d + .02, BRONZE, "flr")
        for i in range(7):
            t = a + (b - a) * (i + .5) / 7
            h = .5 + 1.5 * ((i * 5 + 3) % 7) / 7
            tube(m, "trim", [f(t, y + .12, d + .02), f(t + .03 * (-1) ** i, y + .1 + h / 2, d + .025), f(t - .02, y + .15 + h, d + .02)], .010, shade(BRONZE, 1.5), 4, caps=False)
        for u, v in ((a + (b - a) * .35, y + .62), (a + (b - a) * .62, y + 1.72)):
            for k in range(4):
                an = k * np.pi / 2 + .4
                tube(m, "trim", [f(u, v, d + .03), f(u + .07 * np.cos(an), v + .07 * np.sin(an), d + .035), f(u + .13 * np.cos(an + .5), v + .13 * np.sin(an + .5), d + .025)], .014, shade(BRONZE, 1.6), 4)
        if q > 0:
            for i in range(5):
                box(m, "trim", f, a + .12 + i * .1, a + .19 + i * .1, sp - .75, sp - .35 + .05 * (i % 2), d + .02, d + .04, shade(BRONZE, 1.4), "flrt")
    tube(m, "trim", [f(c + .05, y + 1.0, d + .02), f(c + .08, y + 1.12, d + .09), f(c + .05, y + 1.27, d + .02)], .015, lin("#6B4A2C"), 5)
    for q in (-1, 1):
        globe(cx, fr, c + q * 2.12, 44.75)
    return op


def globe(cx, fr, t, y, light=True):
    """Wall lamp: glass globe under a dark holder (photos, on the west front and three times on the north side)."""
    m = cx.m
    if m.far:
        return
    tube(m, "trim", [fr(t, y + .22, 0), fr(t, y + .24, .12), fr(t, y + .2, .24)], .035, IRON, 6)
    lathe(m, "trim", fr(t, y + .1, .24), [(.09, 0), (.09, .1), (.03, .16)], IRON, 8)
    k = np.linspace(-np.pi / 2, np.pi / 2, 7)
    lathe(m, "glass", fr(t, y, .24), [(max(.17 * np.cos(a), .004), .17 * np.sin(a) - .04) for a in k], (1.0, .80, .50), 10, 60)
    if light:
        cx.light(*fr(t, y, .5), *fr(t, y - 3, 1.6), "door", .5)


def lantern(m, p, s=1.0, lamp=(1.0, .72, .36)):
    """Six-sided lantern hanging or standing at p (its foot)."""
    if m.far:
        return
    x, y, z = p
    lathe(m, "trim", (x, y, z), [(.02, -.06), (.07 * s, 0), (.08 * s, .03 * s)], IRON, 6)
    lathe(m, "glass", (x, y, z), [(.075 * s, .03 * s), (.13 * s, .38 * s)], lamp, 6, None)
    lathe(m, "trim", (x, y, z), [(.16 * s, .38 * s), (.15 * s, .41 * s), (.05 * s, .56 * s), (.05 * s, .6 * s), (.015, .68 * s)], IRON, 6)
    for k in np.arange(6) * np.pi / 3:
        d = np.array([np.cos(k), 0, -np.sin(k)])
        tube(m, "trim", [np.array(p) + d * .075 * s + UP3 * .03 * s, np.array(p) + d * .13 * s + UP3 * .38 * s], .008, IRON, 4, caps=False)


# ================================================================== nave and aisles
AV, NV0 = 10.07, 4.1
BAYS = (1.0, 7.05, 13.0, 18.95)


def roofs(cx):
    """Main roof, six cross roofs over the aisle bays, transept, the two eastern chapels, choir."""
    m = cx.m
    m.group, m.eave = "roofs", EAVE
    up = UP3
    T = []
    sl = (RIDGE - EAVE) / 5.0  # slope of the main roof
    f = lambda v: RIDGE - abs(v) * sl  # noqa: E731
    F = lambda *q, col=SLATE: T.extend(faced(m, "slate", q, up, col))  # noqa: E731
    CR, vr = 61.2, 7.6
    vi = (RIDGE - CR) / sl
    vv, yv = 4.35, f(4.35)
    for s in (-1, 1):
        P = lambda u, v, y: (u, y, s * v)  # noqa: E731, B023
        F(P(.3, 0, RIDGE), P(24, 0, RIDGE), P(24, vi, CR), P(.3, vi, CR))
        ends = [.3, *BAYS[1:3], 19.0]
        for a, b in zip(ends, ends[1:]):
            c = (a + b) / 2
            r0, r1, e0, e1 = P(c, vi, CR), P(c, vr, CR), P(a, AV + .26, EAVE - .17), P(b, AV + .26, EAVE - .17)
            i0, i1 = P(a, vv, yv), P(b, vv, yv)
            F(P(a, vi, CR), r0, i0)
            F(r0, P(b, vi, CR), i1)
            F(r0, r1, e0, i0, col=shade(SLATE, .96))
            F(r0, r1, e1, i1, col=shade(SLATE, 1.03))
            F(r1, e0, e1)
            if not m.far:
                for x in (e0, e1):
                    tube(m, "trim", [r1, (np.array(r1) + x) / 2, x], .05, SLATED, 4, caps=False)
                tube(m, "trim", [r0, (np.array(r0) + r1) / 2, r1], .06, SLATED, 4)
                for x, y in ((i0, e0), (i1, e1)):
                    tube(m, "trim", [np.array(x) + up * .02, np.array(y) + up * .02], .07, LEAD, 4, caps=False)
                dormer(m, P(c, vr + (AV + .22 - vr) * .74, 57.6), (0, s), .95, .8)
        # gutter and downpipes
        if not m.far:
            tube(m, "trim", [P(.3, AV + .34, EAVE - .2), P(9, AV + .34, EAVE - .2), P(18.9, AV + .34, EAVE - .2)], .09, LEAD, 6)
            for u in (6.45, 12.35):
                tube(m, "trim", [P(u, AV + .32, EAVE - .22), P(u, AV + .12, EAVE - .6), P(u, AV + .12, 48), P(u, AV + .12, 41)], .055, LEAD, 6)
    # transept, ridge across
    TR, tu, th = 64.1, 23.92, 5.35
    for a, b in ((-15.0, 0), (0, 15.15)):
        for s in (-1, 1):
            F((tu, TR, a), (tu, TR, b), (tu + s * th, 56.2, b), (tu + s * th, 56.2, a))
    if not m.far:
        for v, s in ((16.0 * .8, 1), (-16.0 * .8, -1)):
            for w, u0 in ((-1, tu - 3.9), (1, tu + 3.9)):
                dormer(m, (u0, TR - 3.9 / th * (TR - 56.2) - .1, v * .87), (w, 0), .8, .7)
    # main ridge on towards the choir, polygonal end
    ch = CHOIR
    F((24, RIDGE, 0), (36.4, RIDGE, 0), (37.95, EAVE - .17, ch[0][1] + .26), (24, EAVE - .17, ch[0][1] + .26))
    F((24, RIDGE, 0), (36.4, RIDGE, 0), (37.95, EAVE - .17, ch[-1][1] - .26), (24, EAVE - .17, ch[-1][1] - .26))
    out = [(u + .26 * (u > 38), v * 1.05 if u > 38 else v + .26 * np.sign(v)) for u, v in ch]
    for i, (a, b) in enumerate(zip(out, out[1:])):
        F((36.4, RIDGE, 0), (a[0], EAVE - .17, a[1]), (b[0], EAVE - .17, b[1]), col=shade(SLATE, .94 + .05 * (i % 2)))
    if not m.far:
        for a in out:
            tube(m, "trim", [(36.4, RIDGE, 0), ((36.4 + a[0]) / 2, (RIDGE + EAVE) / 2, a[1] / 2), (a[0], EAVE, a[1])], .05, SLATED, 4, caps=False)
        tube(m, "trim", [(.4, RIDGE + .02, 0), (18, RIDGE + .02, 0), (36.4, RIDGE + .02, 0)], .09, LEAD, 5)
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 4)):
            p, q = np.array(out[a]), np.array(out[b])
            mid = (p + q) / 2
            d = mid - (36.4, 0)
            pos = mid - d * .22
            if a in (1, 2):
                dormer(m, (pos[0], EAVE + .22 * (RIDGE - EAVE) - .1, pos[1]), d, .9, .8)
    # eastern chapels
    F((22, 61.8, 7.22), (31.6, 61.8, 7.22), (34.4, EAVE - .17, 10.66), (28.5, EAVE - .17, 10.66), (22, EAVE - .17, 10.66))
    F((22, 61.8, 7.22), (31.6, 61.8, 7.22), (34.2, 57.0, 4.4), (22, 57.0, 4.4))
    F((31.6, 61.8, 7.22), (34.4, EAVE - .17, 10.66), (34.4, 57.0, 4.4))
    ne = [(28.6, -10.6), (30.8, -11.78), (34.4, -10.62), (35.68, -6.9), (35.55, -4.6)]
    F((22, 61.9, -7.21), (31.24, 61.9, -7.21), (28.6, EAVE - .07, -10.6), (22, EAVE - .07, -10.6))
    F((22, 61.9, -7.21), (31.24, 61.9, -7.21), (35.3, 57.2, -4.4), (22, 57.2, -4.4))
    for a, b in zip(ne, ne[1:]):
        F((31.24, 61.9, -7.21), (a[0], EAVE - .07, a[1]), (b[0], EAVE - .07, b[1]))
    cx.col += [np.asarray(T)]
    # ridge turret over the crossing
    m.group = "fleche"
    c = (24.15, 0)
    R = octagon(c, .98)
    prism(m, R, 62.4, 64.6, SLATED, "slate")
    if m.far:
        prism(m, R, 64.6, 66.5, SLATED, "slate")
    else:
        sweep(m, "trim", R, [(0, 0), (.1, .05), (.1, .14), (0, .2)], LEAD, 64.5)
        for i in range(8):
            fr, L = E(R[i], R[(i + 1) % 8])
            box(m, "trim", fr, 0, .1, 64.6, 66.4, -.12, .02, SLATED, "flr")
            box(m, "trim", fr, L - .1, L, 64.6, 66.4, -.12, .02, SLATED, "flr")
            for y in np.arange(64.8, 66.2, .3):
                quad(m, "trim", fr, (.1, y, 0), (L - .1, y, 0), (L - .1, y + .22, -.16), (.1, y + .22, -.16), lin("#5C5F62"))
        prism(m, octagon(c, .72), 64.6, 66.5, lin("#141414"), "trim")
    spire(m, c, 1.14, 66.45, 74.6, a0=np.pi / 8)
    finial(m, c[0], 74.5, c[1], 1.5, False, .14)


CHOIR = [(37.95, 5.2), (40.6, 3.3), (41.65, 0.0), (40.6, -3.3), (37.95, -5.2)]


def nave(cx):
    m = cx.m
    m.group, m.eave, m.base = "nave", EAVE, 41
    c = [(a + b) / 2 for a, b in zip([1.3, *BAYS[1:3]], [*BAYS[1:3], 18.6])]
    kinds = ("bladder", "three", "bladder")
    # south
    fr, L = face(cx, (.3, AV), (18.9, AV), EAVE, [(u - .3, 2.1, 46.8, 55.1, 3, k) for u, k in zip(c, kinds)], light=NAVELIGHT)
    for u in (1.3, 7.05, 13.0):
        but(cx, fr, u - .3, .88, 1.5)
    # north
    fr, L = face(cx, (18.9, -AV), (.3, -AV), EAVE, [(18.9 - u, 2.1, 46.8, 55.1, 3, k) for u, k in zip(c, kinds)], [north_door(cx, E((18.9, -AV), (.3, -AV))[0], 18.9 - ND)], light=NAVELIGHT)
    foot(m, fr, 0, 18.9 - ND - .85)
    foot(m, fr, 18.9 - ND + .85, 18.6)
    for u in (1.3, 7.05, 13.0):
        but(cx, fr, 18.9 - u, .82, 1.45)
    for u in (2.35, 6.2, 12.2):
        globe(cx, fr, 18.9 - u, 44.45, u < 7)
    # west walls of the aisles beside the tower
    for a, b in (((.3, TV), (.3, AV)), ((.3, -AV), (.3, -TV))):
        fr, L = face(cx, a, b, EAVE)
        but(cx, fr, L - .75 if a[1] > 0 else .75, .9, .95)
        faced(m, "slate", [fr(0, EAVE, 0), fr(L, EAVE, 0), fr(L if a[1] < 0 else 0, 61.4, 0)], fr.n, SLATED)
    cx.solid(sbox(.3, -AV, 18.9, AV), G0, EAVE)


ND = 4.2  # middle of the side door on the north aisle


def north_door(cx, fr, c):
    """Side door of the market side (photo 2009): two green metal leaves, wired-glass light under a flat brick arch."""
    m, y = cx.m, FLOOR
    op = Op(c, 1.65, y, 45.35, .32, 6)
    green = lin("#55645C")
    if m.far:
        rect(m, "trim", fr, c - .82, c + .82, y, 45.2, .05, green)
        return op
    reveal(m, "brick", fr, op.ring(), .34, BRICK2)
    band(m, "brick", fr, op.ring(), op.grow(.27, 0).ring(), 0, .012, BRICK2, inner=False, outer=False, skip_first=True)
    n, h = -.34, 44.2
    fill(m, "glass", fr, [np.array([(c - .82, h), (c + .82, h), (c + .82, 45.03), *[tuple(q) for q in op.ring()[3:-1]], (c - .82, 45.03)])], n + .02, (.30, .26, .16), (c - 3, c + 3, h, 45.5))
    for a, b, c0, c1 in ((c - .82, c - .74, y, 45.1), (c + .74, c + .82, y, 45.1), (c - .82, c + .82, h - .1, h + .12)):
        box(m, "trim", fr, a, b, c0, c1, n, n + .09, green, "flrtd")
    for q in (-1, 1):
        a, b = sorted((c + q * .008, c + q * .74))
        box(m, "trim", fr, a, b, y + .02, h - .1, n, n + .05, green, "flr")
        for i in range(3):
            for t in (a + .06, b - .06):
                box(m, "trim", fr, t - .012, t + .012, y + .5 + i * .8, y + .53 + i * .8, n + .05, n + .06, shade(green, .6), "f")
    tube(m, "trim", [fr(c - .1, y + 1.05, n + .05), fr(c - .1, y + 1.05, n + .1), fr(c - .24, y + 1.05, n + .1)], .014, lin("#B5A45E"), 5)
    return op


def transepts(cx):
    m = cx.m
    m.group, m.eave = "transepts", EAVE
    a, b = 18.62, 29.24
    for s in (1, -1):
        V = 15.15 if s > 0 else 15.0
        e = 10.0
        P = [(a, s * e), (a, s * V), (b, s * V), (b, s * 10.4)]
        order = P if s > 0 else P[::-1]
        for i in range(3):
            p0, p1 = order[i], order[i + 1]
            if i != 1:
                face(cx, p0, p1, 56.2)
                continue
            fr, L = E(p0, p1)
            c = L / 2
            holes = [window(m, fr, Pointed(c, 2.75, 49.35, 54.75, .95, 8), 3, "three", light=NAVELIGHT)]
            tall = Pointed(c, .72, 58.2, 62.9, 1.1, 5)
            if m.far:
                fill(m, "glass", fr, [Pointed(c, .72, 58.2, 62.9, 1.1, 2).ring()], .05, DARK)
            else:
                reveal(m, "brick", fr, tall.ring(), .3, BRICK2)
                fill(m, "trim", fr, [tall.ring()], -.3, lin("#1C1B1A"))
                arch_band(m, fr, tall, .2, .012, BRICK2)
                for y in np.arange(58.4, 62.2, .4):
                    quad(m, "trim", fr, (c - .36, y, -.1), (c + .36, y, -.1), (c + .36, y + .3, -.28), (c - .36, y + .3, -.28), lin("#5F5B54"))
                slope(m, "stone", fr, c - .5, c + .5, 57.95, 58.2, .12, -.3, STONE)
            holes += [tall] + [blind(m, fr, Pointed(c + q * 1.45, .95, 57.0, 60.4, 1.1, 5), .13) for q in (-1, 1)]
            door = porch(cx, fr, c, real=s > 0)
            holes.append(door)
            ring = np.array([(0, G0), (L, G0), (L, 56.2), (c, 64.1), (0, 56.2)])
            fill(m, "brick", fr, [ring] + ([] if m.far else [o.ring()[::-1] for o in holes]), 0, BRICK)
            gable_coping(m, fr, 0, L, 56.2, c, 64.1, -.45, .14, .3)
            crossflower(m, fr(c, 64.3, -.1), 1.0, STONED)
            string(m, fr, 0, L, 56.15, .26, .14, ends=False)
            frieze(m, fr, .55, L - .55, 56.1, BRICK, .6, .5, .09)
            string(m, fr, 0, c - 2.2, SILL, ends=False)
            string(m, fr, c + 2.2, L, SILL, ends=False)
            foot(m, fr, 0, c - 2.15)
            foot(m, fr, c + 2.15, L)
            for t in (.5, L - .5):
                but(cx, fr, t, .95, 1.3)
            for t, q in (((order[0]), order[1]), ((order[2]), order[3])):
                f2, L2 = E(t, q)
                but(cx, f2, L2 - .5 if t is order[0] else .5, .95, 1.25)
        cx.solid(sbox(a, min(s * e, s * V), b, max(s * e, s * V)), G0, 56.2)


def porch(cx, fr, c, real=True):
    """Side entrance under a steep gable: the south one stands 0.75 m proud (state model); the north one is assumed alike."""
    m = cx.m
    d, w = .78, 2.2
    y = FLOOR if real else 41.6
    op = Pointed(c, 1.5, y, 45.15, .95, 6)
    g = fr.at(0, 0, d)
    out = np.array([(c - w, G0), (c + w, G0), (c + w, 46.35), (c, 48.3), (c - w, 46.35)])
    fill(m, "brick", g, [out] + ([] if m.far else [op.ring()[::-1]]), 0, BRICK)
    for s in (-1, 1):
        q = [fr(c + s * w, G0, 0), fr(c + s * w, G0, d), fr(c + s * w, 46.35, d), fr(c + s * w, 46.35, 0)]
        faced(m, "brick", q, fr.t * s, BRICK)
    gable_coping(m, g, c - w, c + w, 46.35, c, 48.3, -d, .14, .24, STONED)
    crossflower(m, g(c, 48.5, -.1), .7, STONED)
    cx.solid(Polygon([P2(fr, c - w, -.1), P2(fr, c + w, -.1), P2(fr, c + w, d), P2(fr, c - w, d)]), G0, 46.4)
    if m.far:
        fill(m, "trim", g, [Pointed(c, 1.5, y, 45.15, .95, 2).ring()], .04, OAK)
        return op
    reveal(m, "stone", g, op.ring(), .4, STONE)
    arch_band(m, g, op, .26, .06, STONE, "stone", legs=.3)
    foot(m, g, c - w, c - .85)
    foot(m, g, c + .85, c + w)
    fill(m, "trim", g, [op.ring()], -.4, OAK)
    for i in range(6):
        t = c - .72 + i * .24
        box(m, "trim", g, t + .01, t + .23, y + .04, op.top(t + .12) - .1, -.4, -.38, shade(OAK, .85 + .09 * (i % 3)), "flrt")
    for h in (.4, 1.35, 2.3):
        box(m, "trim", g, c - .7, c + .5, y + h, y + h + .07, -.38, -.36, IRON, "ftd")
    tube(m, "trim", [g(c + .58, y + 1.0, -.38), g(c + .58, y + 1.0, -.31), g(c + .44, y + 1.0, -.31)], .014, IRON, 5)
    lantern(m, g(c, 45.62, .24), .8)
    tube(m, "trim", [g(c, 46.18, 0), g(c, 46.2, .14), g(c, 46.14, .24)], .016, IRON, 5)
    if real:
        cx.light(*g(c, 45.8, .3), *g(c, 41.6, 1.2), "door", .35)
    return op


def east(cx):
    m = cx.m
    m.group, m.eave = "east", EAVE
    # choir
    P = [(34.2, 5.2), *CHOIR, (34.6, -5.2)]
    for i, (a, b) in enumerate(zip(P, P[1:])):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        fr, L = face(cx, a, b, EAVE, [(L / 2, 1.5, 46.9, 54.9, 2, "circle")] if L > 3.3 or 1 <= i <= 4 else [], light=CHOIRLIGHT)
    cc = np.array([36.4, 0.0])
    for p in CHOIR:
        d = np.array(p) - cc
        d /= np.hypot(*d)
        t = (d[1], 0, -d[0])
        fr = Frame((p[0], 0, p[1]), t)
        but(cx, fr, 0, .72, .95)
    # south-east chapel with its turret
    fr, L = face(cx, (29.24, 10.4), (34.2, 10.4), EAVE, [(1.75, 1.35, 47.4, 55.2, 2, "circle")], light=NAVELIGHT)
    faced(m, "brick", [(34.2, G0, 10.4), (34.2, EAVE, 10.4), (34.2, 57, 4.4), (34.2, G0, 4.4)], (1, 0, 0), BRICK)
    # north-east chapel: four sides of a polygon
    ne = [(35.3, -4.9), (35.4, -6.85), (34.2, -10.4), (30.8, -11.5), (28.8, -10.4)]
    for i, (a, b) in enumerate(zip(ne, ne[1:])):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        face(cx, a, b, EAVE + .1, [(L / 2, 1.3, 47.4, 54.6, 2, "circle")] if i in (1, 2) else [], light=NAVELIGHT)
    for p in ne[1:4]:
        d = np.array(p) - (31.24, -7.21)
        d /= np.hypot(*d)
        but(cx, Frame((p[0], 0, p[1]), (d[1], 0, -d[0])), 0, .7, .85)
    cx.solid(Polygon([(29.2, 10.4), (34.2, 10.4), (34.2, 5.2), *CHOIR, (35.3, -5.2), *ne[1:], (28.8, 0)]), G0, EAVE)
    m.group = "turret_se"
    c, r = (34.95, 8.6), 1.66
    R = octagon(c, r)
    prism(m, R, G0, 58.6, BRICK)
    sweep(m, "stone", R, [(0, 0), (.16, .12), (.16, .3)], STONED, 58.5)
    if not m.far:
        for y in (SILL, 56.1):
            sweep(m, "stone", R, [(0, 0), (.13, .08), (.13, .16), (0, .26)], STONED, y)
        for i in range(8):
            fr, L = E(R[i], R[(i + 1) % 8])
            if fr.n[2] > -.3:
                slit(m, fr, L / 2, .3, 57.0, 58.1)
    spire(m, c, r + .2, 58.8, 67.3, a0=np.pi / 8)
    finial(m, c[0], 67.2, c[1], 1.1, False, .13)
    cx.solid(Polygon(R), G0, 58.6)


def chapel(cx):
    """Low chapel north of the tower (Marienkapelle)."""
    m = cx.m
    m.group, m.eave = "chapel", 45.8
    R = [(-.1, -TV), (-.1, -11.95), (-1.8, -13.6), (-4.2, -13.6), (-5.9, -11.95), (-5.9, -TV)]
    ev = 46.1
    for i, (a, b) in enumerate(zip(R, R[1:])):
        L = np.hypot(b[0] - a[0], b[1] - a[1])
        w = [(L / 2, .8, 43.4, 45.55, 2, "quad")] if 1 <= i <= 3 else ([(L * .3, .8, 43.4, 45.55, 2, "quad"), (L * .7, .8, 43.4, 45.55, 2, "quad")] if i == 4 else [])
        face(cx, a, b, ev, w, sill=False, light=(.5, .28, .10))
    o = [(-3 + (p[0] + 3) * 1.1, p[1] - (.27 if p[1] < -12 else .1 if p[1] < -11 else 0)) for p in R]
    ev -= .17
    T = []
    top, ap = (-3, 50.2, -TV), (-3, 50.6, -10.6)
    for q in ([(o[0][0], ev, -TV), (o[1][0], ev, o[1][1]), ap, top], [(o[5][0], ev, -TV), (o[4][0], ev, o[4][1]), ap, top]):
        T += faced(m, "slate", q, UP3, SLATE)
    for a, b in zip(o[1:4], o[2:5]):
        T += faced(m, "slate", [(a[0], ev, a[1]), (b[0], ev, b[1]), ap], UP3, SLATE)
    cx.col += [np.asarray(T)]
    if not m.far:
        lathe(m, "trim", (ap[0], ap[1] - .15, ap[2]), [(.16, 0), (.10, .35), (.09, .7), (.13, .75), (.20, .85), (.20, .95), (.05, 1.05)], LEAD, 8)
    for p in R[1:5]:
        d = np.array(p) - (-3, -10.6)
        d /= np.hypot(*d)
        fr = Frame((p[0], 0, p[1]), (d[1], 0, -d[0]))
        buttress(m, fr, 0, .55, G0, [(44.0, .62), (45.75, .4)], BRICK, STONED)
        foot3(m, fr, 0, .55, .62)
        cx.solid(Polygon([P2(fr, -.27, -.1), P2(fr, .27, -.1), P2(fr, .27, .6), P2(fr, -.27, .6)]), G0, 45)
    cx.solid(Polygon(R), G0, 46.1)


def sacristy(cx):
    """Sacristy with a hipped roof and the lower wing with a mansard roof towards the parish house."""
    m = cx.m
    m.group, m.eave = "sacristy", 47.4
    a0, a1, b0, b1, ev = 31.0, 40.1, 10.4, 18.05, 47.4

    def small(fr, ts, y0=43.6, y1=45.4, w=1.0):
        out = []
        for t in ts:
            o = Op(t, w, y0, y1, .16, 5)
            out.append(o)
            if m.far:
                rect(m, "glass", fr, t - w / 2, t + w / 2, y0, y1, .05, DARK, [(.26, 0), (.74, 0), (.74, 1), (.26, 1)])
                continue
            reveal(m, "brick", fr, o.ring(), .16, BRICK2)
            band(m, "brick", fr, o.ring(), o.grow(.2, 0).ring(), 0, .012, BRICK2, inner=False, skip_first=True)
            fill(m, "glass", fr, [o.ring()], -.16, DARK, (t - w, t + w, y0, y1))
            for q in (-w / 2 + .04, 0, w / 2 - .04):
                box(m, "trim", fr, t + q - .035, t + q + .035, y0, y1 - .05, -.16, -.1, lin("#D9D6CC"), "flr")
            box(m, "trim", fr, t - w / 2, t + w / 2, y0 + 1.15, y0 + 1.21, -.16, -.1, lin("#D9D6CC"), "ftd")
            slope(m, "stone", fr, t - w / 2 - .08, t + w / 2 + .08, y0 - .16, y0, .1, -.1, STONED)
        return out

    def sidewall(p0, p1, y, ts, door=None, lit=DARK):
        fr, L = E(p0, p1)
        ops = small(fr, ts)
        if door is not None:
            o = Op(door, 1.05, 41.5, 43.75, .14, 5)
            ops.append(o)
            if not m.far:
                reveal(m, "brick", fr, o.ring(), .2, BRICK2)
                fill(m, "trim", fr, [o.ring()], -.2, OAK)
                box(m, "stone", fr, door - .75, door + .75, 41.35, 41.5, 0, .6, STONED, "flrt")
                box(m, "stone", fr, door - .75, door + .75, G0, 41.35, 0, 1.0, STONED, "flrt")
        wall(m, "brick", fr, 0, L, G0, y, ops, BRICK)
        string(m, fr, 0, L, y - .22, .22, .16, ends=False)
        if door is None:
            foot(m, fr, 0, L, 42.4, .08)
        return fr
    sidewall((34.6, b1), (a1, b1), ev, (1.6, 3.9))
    fd = sidewall((a1, b1), (a1, b0), ev, (2.0, 4.6), 6.6)
    sidewall((a1, b0), (36.4, b0), ev, (1.9,))
    p = 14.3
    T = []
    F = lambda *q: T.extend(faced(m, "slate", q, UP3, SLATE))  # noqa: E731
    q0, q1, o = 33.9, 37.2, .3
    ev -= .12
    F((a0, ev, b1 + o), (a1 + o, ev, b1 + o), (q1, 52.3, p), (q0, 52.3, p))
    F((a0, ev, b0 - o), (a1 + o, ev, b0 - o), (q1, 52.3, p), (q0, 52.3, p))
    F((a1 + o, ev, b1 + o), (a1 + o, ev, b0 - o), (q1, 52.3, p))
    F((a0, ev, b1 + o), (a0, ev, b0 - o), (q0, 52.3, p))
    dormer(m, (35.4, 48.7, b1 - .55), (0, 1), 1.0, .85)
    # wing: brick to 45.3, steep slate to 47.6, flatter slate to the ridge 50.6 along v
    u0, u1, v0, v1 = 27.35, 34.55, 15.15, 25.2
    sidewall((u0, v0), (u0, v1), 45.3, (3.2, 6.9))
    sidewall((u0, v1), (u1, v1), 45.3, (1.7, 5.4))
    sidewall((u1, v1), (u1, b1), 45.3, (3.6,), 1.6)
    um = (u0 + u1) / 2
    for s, u in ((-1, u0), (1, u1)):
        F((u + s * .25, 45.3, v0), (u + s * .25, 45.3, v1 + .15), (u - s * .75, 47.6, v1 + .15), (u - s * .75, 47.6, v0))
        F((u - s * .75, 47.6, v0), (u - s * .75, 47.6, v1 + .15), (um, 50.6, v1 + .15), (um, 50.6, v0))
    faced(m, "brick", [(u0, 45.3, v1), (u1, 45.3, v1), (u1 - .8, 47.55, v1), (um, 50.5, v1), (u0 + .8, 47.55, v1)], (0, 0, 1), BRICK)
    f = Frame((28.4, 0, 15.7), (1, 0, 0))
    box(m, "brick", f, -.5, .5, 46, 50.2, -.5, .5, BRICK2, "flrbt")
    cx.col += [np.asarray(T)]
    cx.solid(sbox(a0, b0, a1, b1), G0, 47.4)
    cx.solid(sbox(u0, v0, u1, v1), G0, 45.3)
    return fd


# ================================================================== steps in front of the portals
def steps(cx):
    """Landing in front of the tower with four steps on three sides (aerial photo: landing about 4 m deep, treads on the north side too)."""
    m = cx.m
    m.group = "steps"
    G = lambda u, v: cx.ground(*W(u, v))  # noqa: E731

    def platform(u0, u1, v0, v1, top, sides, n, tread=.34):
        core = sbox(u0, v0, u1, v1)
        low = min(G(u0, v0), G(u0, v1), G(u1, v0), G(u1, v1))
        n = max(1, int(np.ceil((top - low - .02) / .165))) if n is None else n
        rise = (top - low) / n
        for k in range(n):
            d = tread * k
            ring = sbox(u0 - d * ("w" in sides), v0 - d * ("n" in sides), u1 + d * ("e" in sides), v1 + d * ("s" in sides))
            y = top - k * rise
            q = Polygon(ring.exterior)
            flat(m, "stone", q if k == 0 else q.difference(sbox(u0 - d * ("w" in sides) + tread * ("w" in sides), v0 - d * ("n" in sides) + tread * ("n" in sides), u1 + (d - tread) * ("e" in sides), v1 + (d - tread) * ("s" in sides))), y, shade(PAVER, 1.0 - .03 * (k % 2)))
            skirt(m, "stone", q, y - rise if k < n - 1 else low - .5, y, shade(PAVER, .72))
        D = tread * n
        T = []
        a, b, c, d = (u0, v0), (u1, v0), (u1, v1), (u0, v1)
        T += faced(Mesh(), "x", [(p[0], top, p[1]) for p in (a, b, c, d)], UP3, (1, 1, 1))
        o = lambda p: (p[0] + D * (("e" in sides) * (p[0] == u1) - ("w" in sides) * (p[0] == u0)), low - .03, p[1] + D * (("s" in sides) * (p[1] == v1) - ("n" in sides) * (p[1] == v0)))  # noqa: E731
        for p, q, s in ((a, b, "n"), (b, c, "e"), (c, d, "s"), (d, a, "w")):
            if s in sides:
                T += faced(Mesh(), "x", [(p[0], top, p[1]), (q[0], top, q[1]), o(q), o(p)], UP3, (1, 1, 1))
            else:
                T += faced(Mesh(), "x", [(p[0], top, p[1]), (q[0], top, q[1]), (q[0], low - .3, q[1]), (p[0], low - .3, p[1])], ((p[0] + q[0]) / 2 - (u0 + u1) / 2, 0, (p[1] + q[1]) / 2 - (v0 + v1) / 2), (1, 1, 1))
        cx.col += [np.asarray(T)]
        area = Polygon([W(*p) for p in core.buffer(D, join_style=2).exterior.coords[:-1]])
        cx.pads.append((core_world(core), lambda x, z: np.full(len(x), top - .02)))
        return low, area
    platform(T0 - 3.0, T0 + .02, -2.3, 2.3, FLOOR, "wns", None)
    c = 23.93
    platform(c - 1.7, c + 1.7, 15.95, 17.2, FLOOR, "wes", None)
    platform(c - 1.5, c + 1.5, -17.0, -15.75, FLOOR, "wen", None)
    platform(ND - 1.1, ND + 1.1, -AV - 1.35, -AV, FLOOR, "wn", None)  # side door: steps to the north and west (photo)
    if not m.far:  # handrail in the middle of the west steps
        for v in (-1.9, 1.9):
            for u, y in ((T0 - 2.8, FLOOR), (T0 - 4.3, 40.75)):
                tube(m, "trim", [(u, y - .1, v), (u, y + .5, v), (u, y + .92, v)], .022, IRON, 6)
            tube(m, "trim", [(T0 - 2.6, FLOOR + .92, v), (T0 - 2.8, FLOOR + .92, v), (T0 - 4.3, 41.67, v), (T0 - 4.5, 41.67, v)], .024, IRON, 6)


def core_world(p):
    return Polygon([W(*q) for q in p.exterior.coords[:-1]])


def under_hall(cx):
    """The inside (landmark caecilia_inside) stands at the same place: keep the ground below its floor."""
    for q in (sbox(-5.6, -9.2, 34, 9.2), sbox(19.4, -14.3, 28.5, 14.3), sbox(34, -4.4, 40, 4.4), sbox(-5.3, -13, -.6, -4)):
        cx.pads.append((core_world(q), lambda x, z: np.full(len(x), FLOOR - .02)))


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    tower(cx)
    roofs(cx)
    nave(cx)
    transepts(cx)
    east(cx)
    chapel(cx)
    sacristy(cx)
    steps(cx)
    # floodlights at the foot of the tower and along the south side (assumed)
    for u, v, tu, tv, y in ((-11, 6, -5, 2, 62), (-11, -6, -5, -2, 62), (10, 15.5, 10, 9, 52), (45, 0, 40, 0, 52)):
        cx.light(u, ground(*W(u, v)) + .3, v, tu, y, tv, "floodlight", .7)
    turn(cx)
    under_hall(cx)
    cx.replaced += [CHURCH, SACRISTY, *SEATS]
    for k in SEATS:
        SEAT_RINGS[k] = max(lod[k]["ground"], key=len) if k in lod else None
    if not far:  # the driver keeps the lights of near.glb only: add those of the square, keep the market's apart
        cx.lights += square(ground).lights
        cx.notes = {"hooks": hooks(ground), "placements": placements(ground), "marketLights": market(ground).lights}
    return cx


# ================================================================== the square
ROS = (340.1, -1132.3)
LAMPS = {  # three lanterns each, 1 m apart in the map: read as one three-armed post
    "rosette_nw": (334.5, -1140.0), "rosette_ne": (347.1, -1138.7), "rosette_sw": (333.3, -1124.3), "rosette_se": (345.9, -1122.7),
    "fountain_w": (333.7, -1169.6), "fountain_e": (341.9, -1171.2), "fountain_n": (335.3, -1176.8)}
FOUNTAIN = (336.5, -1169.2)
SETT, SETT2, SLAB, BASALT = lin("#7E7A73"), lin("#8A857B"), lin("#98938A"), lin("#4A4A4A")


def candelabrum(cx, x, z):
    """Cast-iron post with three gas lanterns."""
    m, y = cx.m, cx.ground(x, z)
    G = lin("#2E3B33")
    lathe(m, "trim", (x, y, z), [(.24, -.1), (.24, .12), (.17, .2), (.15, .75), (.19, .82), (.10, .95), (.075, 1.4), (.06, 3.1), (.10, 3.2), (.06, 3.3), (.045, 3.75), (.02, 4.0)], G, 10)
    for k in range(3):
        a = k * 2 * np.pi / 3 + .4
        d = np.array([np.cos(a), 0, np.sin(a)])
        o = np.array([x, y, z])
        tube(m, "trim", [o + UP3 * 2.95, o + d * .25 + UP3 * 3.12, o + d * .5 + UP3 * 3.1, o + d * .72 + UP3 * 3.25, o + d * .72 + UP3 * 3.36], [.03, .026, .024, .022, .03], G, 6)
        lantern(m, o + d * .72 + UP3 * 3.4, 1.55)
    cx.light(x, y + 3.75, z, x, y, z, "gaslight", .9)
    p = Point(x, z).buffer(.2, quad_segs=2)
    cx.solid(p, y - .3, y + 3)


def rosette(cx):
    """Paving in front of the church: rings and spokes in small setts."""
    m = cx.m
    m.group = "rosette"
    x, z = ROS
    rings = [(0, .45, SETT), (.45, 1.0, SLAB), (1.0, 1.9, SETT), (1.9, 3.9, SLAB), (3.9, 4.3, SETT), (4.3, 7.7, None), (7.7, 8.3, SETT), (8.3, 8.8, SLAB), (8.8, 10.5, SETT), (10.5, 10.9, SLAB)]
    T, K = [], []
    rng = np.random.default_rng(1903)
    h = lambda px, pz: cx.ground(px, pz) + .035  # noqa: E731
    for r0, r1, col in rings:
        nr = max(1, round((r1 - r0) / .85))
        for i in range(nr):
            a0, a1 = r0 + (r1 - r0) * i / nr, r0 + (r1 - r0) * (i + 1) / nr
            n = 88 if col is None else max(8, int(2 * np.pi * a1 / .8))
            for k in range(n):
                p, q = 2 * np.pi * k / n, 2 * np.pi * (k + 1) / n
                c = col if col is not None else (SLAB if k % 2 else SETT)
                c = shade(c, rng.uniform(.93, 1.07))
                P = [(x + r * np.cos(t), z + r * np.sin(t)) for r, t in ((a0, p), (a1, p), (a1, q), (a0, q))]
                V = [np.array([u, h(u, v), v]) for u, v in P]
                for tri in ([V[0], V[1], V[2]], [V[0], V[2], V[3]]):
                    if np.linalg.norm(np.cross(tri[1] - tri[0], tri[2] - tri[0])) < 1e-6:
                        continue
                    if np.cross(tri[1] - tri[0], tri[2] - tri[0])[1] < 0:
                        tri = tri[::-1]
                    T.append(tri)
                    K.append([c] * 3)
    m.add("stone", np.array(T), np.array(K))
    for k in ("rosette_nw", "rosette_ne", "rosette_sw", "rosette_se"):
        px, pz = LAMPS[k]
        for r0, r1, c in ((0, 1.2, SLAB), (1.2, 1.7, SETT)):
            q = Point(px, pz).buffer(r1, quad_segs=5).difference(Point(px, pz).buffer(max(r0, .01), quad_segs=5))
            t = Mesh()
            flat(t, "x", q, lambda u, v: np.array([cx.ground(i, j) for i, j in zip(u, v)]) + .05, (1, 1, 1))
            for v in t.b.values():
                for w in v:
                    m.add("stone", w[0], c)


def seat_wall(cx, bid):
    """Horseshoe seat wall of dark basalt slabs. Plan = outline in the building register."""
    m = cx.m
    p = SEAT_RINGS[bid]
    poly = Polygon(p).buffer(0)
    y = min(cx.ground(a, b) for a, b in p)
    top = y + .62
    q = poly.buffer(.09, join_style=2)  # the register has the wall 0.3 m thick, the photos show slabs of about 0.45 m
    skirt(m, "stone", q, y - .3, top - .07, BASALT)
    flat(m, "stone", q.buffer(.03, join_style=2), top, shade(BASALT, 1.25))
    skirt(m, "stone", q.buffer(.03, join_style=2), top - .07, top, shade(BASALT, 1.1))
    r = np.array(q.exterior.coords)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(r, axis=0).T))])
    for d in np.arange(.25, s[-1], .55):  # joints between the slabs
        k = min(np.searchsorted(s, d) - 1, len(r) - 2)
        a, b = r[k], r[k + 1]
        c = a + (b - a) * (d - s[k]) / max(s[k + 1] - s[k], 1e-6)
        o = np.array([b[1] - a[1], a[0] - b[0]]) / max(np.hypot(*(b - a)), 1e-6)
        o = o if not q.contains(Point(*(c + o * .05))) else -o
        t = (b - a) / max(np.hypot(*(b - a)), 1e-6) * .012
        faced(m, "stone", [(*(v := c + o * .006 + w * t)[:1], h, v[1]) for w, h in ((-1, y), (1, y), (1, top - .08), (-1, top - .08))], (o[0], 0, o[1]), shade(BASALT, .3))
    cx.solid(q, y - .3, top)


SEAT_RINGS = {}


def fountain(cx):
    """Three round basins on top of each other, rims of split granite blocks, water in each (photo 2009)."""
    m = cx.m
    x, z = FOUNTAIN
    y = cx.ground(x, z)
    rng = np.random.default_rng(7)
    for r, h, foot_ in ((2.65, .38, -.2), (1.72, .64, .1), (.98, .88, .4)):
        n = int(2 * np.pi * r / .27)
        for k in range(n):
            a = 2 * np.pi * k / n
            f = Frame((x + r * np.cos(a), y, z + r * np.sin(a)), (-np.sin(a), 0, np.cos(a)))
            t, d = np.pi * r / n - .012, .15
            box(m, "stone", f, -t, t, foot_, h + rng.uniform(-.02, .02), -d + rng.uniform(-.015, .015), d + rng.uniform(-.02, .02), shade(lin("#8D8B85"), rng.uniform(.85, 1.15)), "flrbt")
        flat(m, "glass", Point(x, z).buffer(r - .1, quad_segs=6), y + h - .09, DARK)
    cx.solid(Point(x, z).buffer(2.82, quad_segs=5), y - .3, y + .38)
    cx.solid(Point(x, z).buffer(1.88, quad_segs=4), y, y + .64)


def square(ground):
    cx = Ctx(False, ground, {})
    m = cx.m
    rosette(cx)
    m.group = "paving"
    strip_ = Polygon([(331.0, -1158.5), (346.5, -1158.5), (346.5, -1180.0), (326.0, -1180.0), (326.0, -1161.5)])
    pave(cx, strip_.difference(Point(*FOUNTAIN).buffer(2.7)), (.9, .6), SLAB, .03, vary=.07, joint=.0)
    pave(cx, Point(*FOUNTAIN).buffer(4.6, quad_segs=6).difference(Point(*FOUNTAIN).buffer(2.6)), (.5, .5), SETT, .05, vary=.12)
    m.group = "seats"
    for k in SEATS:
        seat_wall(cx, k)
    m.group = "fountain"
    fountain(cx)
    m.group = "candelabra"
    for x, z in LAMPS.values():
        candelabrum(cx, x, z)
    return cx


# ================================================================== weekly market (on / off)
STALLS = [  # x, z, heading of the counter side, kind, goods. Places of the vans and stands: aerial photo 2025 and photos of 2019/2022
    (309.0, -1174.6, 200, "van", "bread"), (294.4, -1187.6, 28, "van", "cheese"), (281.8, -1190.8 + 13.5, 120, "van", "fish"),
    (303.4, -1181.2, 28, "stall", "fruit"), (318.6, -1174.0, 206, "stall", "flowers"), (320.5, -1186.8, 22, "stall", "vegetables"),
    (329.6, -1190.6, 22, "stall", "eggs"), (313.2, -1194.4, 24, "stall", "fruit"), (341.6, -1186.4, 200, "stall", "honey"), (299.6, -1176.0, 206, "stall", "vegetables")]
GOODS = {"bread": ("#C08A4A", "#9A6231", "#D9B27A"), "cheese": ("#E8C24A", "#E9D9A0", "#C98B2E"), "fish": ("#B8C4CC", "#8FA3AE", "#E9EEF0"), "fruit": ("#C8322B", "#E58A1F", "#6FA23A"),
         "flowers": ("#D84C7F", "#F2D34B", "#8A56B0"), "vegetables": ("#5E8E33", "#D8702A", "#7A3E63"), "eggs": ("#D9B48C", "#EFE3CF", "#C99A6B"), "honey": ("#C9861B", "#E5B045", "#8A5A18")}
AWN = {"fruit": ("#B5342C", "#EDE8DC"), "flowers": ("#3E7A4B", "#EDE8DC"), "vegetables": ("#2F6E46", "#E9DDB8"), "eggs": ("#D9A441", "#EDE8DC"), "honey": ("#C77F2A", "#EDE8DC"), "bread": ("#8A3B2C", "#E9DDB8"), "cheese": ("#D9A441", "#EDE8DC"), "fish": ("#2C5C8A", "#EDE8DC")}


def crates(m, f, t0, t1, y, goods, rng, rows=2, tilt=.12):
    c = [lin(k) for k in GOODS[goods]]
    n = max(1, int((t1 - t0) / .52))
    for i in range(n):
        for r in range(rows):
            t, d = t0 + (i + .5) * (t1 - t0) / n, -.28 - r * .42
            h = y + r * tilt
            box(m, "trim", f, t - .24, t + .24, h, h + .16, d - .19, d + .19, lin("#A9824F"), "flrb")
            k = c[(i + r) % 3]
            for a in (-.14, 0, .14):
                for b in (-.1, .1):
                    lathe(m, "trim", f(t + a, h + .12 + rng.uniform(0, .03), d + b), [(.07, 0), (.085, .05), (.05, .11), (.01, .125)], shade(k, rng.uniform(.8, 1.15)), 6, 60)


def market(ground):
    """Everything that stands on the square on market days only."""
    cx = Ctx(False, ground, {})
    m = cx.m
    rng = np.random.default_rng(40597)
    for i, (x, z, head, kind, goods) in enumerate(STALLS):
        m.group = f"market_{i:02d}_{goods}"
        a = np.radians(head)
        n = np.array([np.sin(a), 0, -np.cos(a)])  # counter side
        t = np.cross(UP3, n)
        y = ground(x, z)
        f = Frame((x, y, z), t)
        w, d = (2.4, 1.05) if kind == "van" else (1.6, .9)
        c1, c2 = (lin(k) for k in AWN[goods])
        if kind == "van":  # sales trailer: closed box, open flap, counter with glass
            white = lin("#E4E3DE")
            for q in ("l", "r", "b", "t"):
                box(m, "trim", f, -w, w, .45, 2.75, -d, d, white, q)
            box(m, "trim", f, -w, w, .45, 1.15, -d, d, white, "f")
            box(m, "trim", f, -w, w, 2.45, 2.75, -d, d, white, "f")
            for q in (-1, 1):
                s0, s1 = sorted((q * w, q * (w - .3)))
                box(m, "trim", f, s0, s1, 1.15, 2.45, d - .02, d, white, "f")
            box(m, "trim", f, -w + .05, w - .05, 1.15, 2.6, -d + .05, -d + .06, lin("#C9C4B8"), "f")
            box(m, "trim", f, -w + .3, w - .3, 1.1, 1.16, d - .5, d + .25, lin("#B9BDBF"), "flrtd")
            box(m, "glass", f, -w + .35, w - .35, 1.16, 1.5, d + .1, d + .115, DARK, "flrt")
            quad(m, "trim", f, (-w + .1, 2.5, d), (w - .1, 2.5, d), (w - .1, 2.95, d + 1.4), (-w + .1, 2.95, d + 1.4), shade(white, .7))
            quad(m, "trim", f, (-w + .1, 2.99, d + 1.4), (w - .1, 2.99, d + 1.4), (w - .1, 2.54, d), (-w + .1, 2.54, d), white)
            box(m, "trim", f, -w, w, .75, .95, d, d + .012, c1, "f")
            for q in (-.75, .75):
                for s in (-1, 1):
                    k = np.linspace(0, 2 * np.pi, 13)[:-1]
                    p = np.column_stack([q + .3 * np.cos(k), .32 + .3 * np.sin(k)])
                    fr2 = f if s > 0 else Frame(f(0, 0, 0), -f.t)
                    fill(m, "trim", fr2, [p], d - .05 if s > 0 else d - .05, lin("#1C1C1D"))
            tube(m, "trim", [f(-w, .5, 0), f(-w - .5, .5, 0), f(-w - 1.0, .55, 0)], .05, IRON, 6)
            crates(m, f, -w + .4, w - .4, 1.17, goods, rng, 1)
            cx.solid(Polygon([P2(f, -w, -d), P2(f, w, -d), P2(f, w, d + .2), P2(f, -w, d + .2)]), y - .3, y + 2.8)
            cx.light(*f(0, 2.35, .3), *f(0, 1.1, d + .3), "stall", .5)
        else:  # stall: four posts, striped awning, trestle tables with crates
            for q in (-w, w):
                for s, h in ((-d, 2.35), (d, 2.15)):
                    tube(m, "trim", [f(q, 0, s), f(q, h / 2, s), f(q, h, s)], .025, lin("#B7BBBC"), 6)
            k = 10
            ov = .55
            for j in range(k):
                t0, t1 = -w - .15 + (2 * w + .3) * j / k, -w - .15 + (2 * w + .3) * (j + 1) / k
                col = c1 if j % 2 else c2
                for p in (((t0, 2.12 - ov * .25, d + ov), (t1, 2.12 - ov * .25, d + ov), (t1, 2.75, 0), (t0, 2.75, 0)), ((t1, 2.3, -d - .15), (t0, 2.3, -d - .15), (t0, 2.75, 0), (t1, 2.75, 0))):
                    quad(m, "trim", f, *p, col)
                    quad(m, "trim", f, *[(a_, b_ - .015, c_) for a_, b_, c_ in p[::-1]], shade(col, .6))
                yb = 2.12 - ov * .25
                quad(m, "trim", f, (t0, yb - .22, d + ov), (t1, yb - .22, d + ov), (t1, yb, d + ov), (t0, yb, d + ov), col)
            box(m, "trim", f, -w, w, .74, .80, -.35, d, lin("#8A6A45"), "flrbtd")
            box(m, "trim", f, -w, w, .12, .74, d - .01, d, c1, "fb")
            crates(m, f, -w + .05, w - .05, .8, goods, rng, 2)
            for q in (-w + .5, w - .6):
                box(m, "trim", f, q - .25, q + .25, 0, .3, -d + .05, -d + .4, lin("#A9824F"), "flrbt")
            cx.solid(Polygon([P2(f, -w, -.35), P2(f, w, -.35), P2(f, w, d), P2(f, -w, d)]), y - .3, y + .95)
            cx.light(*f(0, 2.3, .2), *f(0, .8, .5), "stall", .35)
    return cx


def stall_list(g):
    out = []
    for x, z, head, kind, goods in STALLS:
        a = np.radians(head)
        n = np.array([np.sin(a), -np.cos(a)])
        d = 2.0 if kind == "van" else 1.7
        out.append({"goods": goods, "kind": kind, "position": [x, round(g(x, z), 2), z], "facing": head,
                    "trader": [round(x - n[0] * (.2 if kind == "van" else .75), 2), round(g(x, z), 2), round(z - n[1] * (.2 if kind == "van" else .75), 2)],
                    "customer": [round(x + n[0] * d, 2), round(g(x + n[0] * d, z + n[1] * d), 2), round(z + n[1] * d, 2)]})
    return out


def facing(u, v):
    """Compass direction of a direction given in church axes."""
    x, z = u * C - v * S, u * S + v * C
    return round(float(np.degrees(np.arctan2(x, -z)) % 360), 1)


def hooks(g):
    p = lambda u, v, y=None: [round(W(u, v)[0], 2), round(g(*W(u, v)) if y is None else y, 2), round(W(u, v)[1], 2)]  # noqa: E731
    return {
        "about": "World metres. facing = compass direction (0 north, 90 east) that the door looks to. The inside is a scene of its own: landmark `caecilia_inside`, same world position, same hook names.",
        "mainEntrance": {"position": p(T0, 0, FLOOR), "standAt": p(T0 - 1.2, 0, FLOOR), "facing": facing(-1, 0), "door": {"width": 1.79, "height": 2.65, "leaves": 2}, "status": "real (map, photo 2007)"},
        "sideDoor": {"position": p(ND, -AV, FLOOR), "standAt": p(ND, -AV - .9, FLOOR), "facing": facing(0, -1), "door": {"width": 1.48, "height": 2.5, "leaves": 2}, "inside": p(ND, -AV + 1.6, FLOOR), "status": "real (photo 2009)"},
        "southPorch": {"position": p(23.93, 15.93, FLOOR), "standAt": p(23.93, 16.8, FLOOR), "facing": facing(0, 1), "door": {"width": 1.5, "height": 3.2, "leaves": 1}, "inside": p(23.93, 13.6, FLOOR), "status": "gabled porch real (state and city model), that it is a door and its look guessed"},
        "sacristyDoor": {"position": p(40.1, 11.45, 41.5), "standAt": p(41.0, 11.45), "facing": facing(1, 0), "door": {"width": 1.05, "height": 2.25}, "status": "invented"},
        "bell": {"position": p(TC[0], 0, 69.0), "sound": ["church_bell", "church_bell_peal"], "about": "five bells of 1949 behind the louvres; one stroke per hour on the hour, peal Sunday 10 h (rule of the sound pack)", "status": "bells and tower real, exact height guessed"},
        "clock": {"position": p(TC[0], TV, 61.75), "radius": .86, "faces": [facing(0, 1), facing(-1, 0), facing(0, -1)], "status": "south, west and north faces seen in photos and the city model; east hidden by the nave roof"},
        "clockHands": "the modelled hands stand at 10:23; they are part of group `tower`",
        "market": {"days": "Tuesday, Thursday, Friday and Saturday mornings are an assumption of the game, not checked", "stalls": stall_list(g)},
        "fountain": {"position": [FOUNTAIN[0], round(g(*FOUNTAIN), 2), FOUNTAIN[1]], "status": "mapped"},
    }


def placements(g):
    out = []

    def put(model, x, z, head, source, **k):
        out.append({"model": model, "position": [x, round(g(x, z), 2), z], "heading": head, "source": source, **k})
    put("bench-classic", 339.3, -1098.2, 0, "map")
    put("info-board", 349.5, -1116.3, 270, "map")
    put("bike-stand", 388.9, -1148.4, 0, "map", count=4)
    put("bike-stand", 374.3, -1159.7, 0, "map", count=7)
    put("litfass", 314.5, -1172.7, 0, "map")
    for x, z, h in ((328.2, -1136.0, 90), (328.4, -1129.0, 90), (344.0, -1146.2, 180)):
        put("bench-classic", x, z, h, "invented")
    put("bin-city", 329.0, -1132.6, 90, "invented")
    put("planter-round", 349.0, -1126.2, 0, "invented")
    put("picnic-table", 326.6, -1180.6, 20, "photo", state="market")
    put("picnic-table", 323.2, -1179.0, 20, "photo", state="market")
    put("pavement-board", 306.6, -1178.0, 200, "invented", state="market")
    return out


EXTRA = {"square_near.glb": square, "market.glb": market}
COLLISION = {"market.glb": "market_col.bin"}  # neither *near.glb nor *collision.bin: game and bake leave the market out unless asked
CITY = "observed from the city model"
NOTES = {
    "facades": {
        "tower, bell stage": {"status": CITY, "also": "photo 2007 (louvres, inverted slate corners, frieze)", "guessed": "tracery detail, north and east side copied from south and west"},
        "tower, west front": {"status": CITY, "also": "photos 2007 (portal with gable, bronze door, globe lamps, windows)", "guessed": "relief of the door simplified"},
        "tower, north side": {"status": "photo 2007 (clock, no window)"},
        "tower clock": {"status": "photos 2007, also city model"},
        "stair turret": {"status": CITY, "guessed": "which slits exist below 56 m"},
        "south aisle": {"axes": 3, "status": CITY, "guessed": "which tracery stands in which window (taken from the north side)"},
        "north aisle": {"axes": 3, "status": "photos 2007 and 2009 (three bays, side door with steps, lamps, grey plinth)"},
        "south transept": {"status": CITY, "guessed": "the door inside the gabled porch"},
        "north transept": {"status": "guess", "note": "outline and gable real, front copied from the south; the state model shows more buttresses on this side"},
        "choir": {"axes": 4, "status": "photo 2014", "also": CITY},
        "eastern chapels and turret": {"status": CITY, "guessed": "windows of the north-east chapel"},
        "low chapel north of the tower": {"status": "photos 2009, state model"},
        "sacristy and wing": {"status": CITY, "guessed": "doors and most windows (behind trees and the parish house)"},
        "ridge turret": {"status": CITY},
        "cock, crosses, finials": {"status": "photo (cross and cock on the tower)", "guessed": "size, stone flowers on the gables"},
        "steps": {"status": "aerial photo and map (concrete steps)", "guessed": "number of steps on the west side; floor height 41.6 read off the photo of the side door", "handrails": "photo, place simplified"},
    },
    "square": {
        "rosette": "aerial photo (rings, spokes, four small circles); colours simplified", "candelabra": "map: three gas lamps about 1 m apart, seven times; three-armed posts seen in a photo",
        "seats": "outline from the building register, height and look from a photo; the world had them as buildings 3 m tall, hence in `replaces`", "fountain": "place mapped, look from a photo of 2009 (three basins of split granite)", "paving round the fountain": "colour from the aerial photo, slab size guessed"},
    "states": {"marketOff": {"files": ["near.glb", "square_near.glb"], "hide": "market_* (file market.glb and its collision market_col.bin; the names keep bake and game from adding them for good)", "about": "everyday state"},
               "marketOn": {"files": ["near.glb", "square_near.glb", "market.glb"], "about": "weekly market: groups market_*; placements with state 'market' belong to it; `lights` of the stalls are in marketLights"}},
    "roofs": "All slate (city model, photos).",
    "mapStepsModelled": ["w171499684"],
    "mapPointsModelled": ["n1037693039"] + [f"n{k}" for k in (3852726326, 3852726328, 3852726329, 3852726330, 3852726331, 3852726332, 3852726333, 3852726334, 3852726335, *range(3852776298, 3852776310))],
    "placementsAbout": "Street kit models (assets/street) by reference: position = world metres on the ground, heading = compass direction of the model's front (-z). Entries with source 'map' stand on mapped points; if the game already places furniture from data.json, skip those. `state: market` = only on market days.",
}
CREDITS = """St. Caecilia, Benrath, and the market square, model
Own work, generated by tools/bake/landmarks/caecilia.py and caecilia_inside.py (no third-party geometry).
Plans and heights: Geobasis NRW, 3D building model LoD2, terrain and aerial photo, dl-de/zero-2-0
Window layout and roof corners: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at and measured only
Lamps, steps, fountain, entrance, furniture: (c) OpenStreetMap contributors, ODbL 1.0
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
Looked at only, nothing copied into the files (Wikimedia Commons): noebse 2007 (public domain; CC BY-SA 3.0),
Velopilger 2009-2022 (public domain, CC0), Michielverbeek 2014 (CC BY-SA 3.0 de), Robert von Oliva (CC0),
Subbass1, interior (CC BY-SA 4.0)
"""
_ = louvre, roof, DARK, polys
