"""Orangerie of Schloss Benrath: L-shaped range, two storeys, ochre render, grey stone frames.
Footprint, eaves and ridge from the state building model; window axes counted in the city's facade
pictures; heights of openings, doors and details read off openly licensed photos (see the README in
docs/research/assets/landmarks-2). All heights are metres above sea level (frames start at y = 0)."""
import numpy as np
from geom import Frame, Op, band, box, fill, glazing, lathe, lin, offset_ring, quad, rect, reveal, rings_of, shade, sweep, tube, wall
from parts import WHITE, fan, leaf_panels, surround
from schloss import Ctx, steps
from shapely.geometry import LineString, Polygon
from shapely.geometry import box as sbox

ANCHOR = np.array([185.0, 0.0, -630.0])
ID = "DENW20AL00000kB0"
G, EAVE, RIDGE = 41.5, 50.25, 55.78
OCHRE, FRAME, FOOT = lin("#DBAA45"), lin("#A7A59B"), lin("#8D8A80")
TILE, CAP, ZINC = lin("#5F4B46"), lin("#7F8286"), lin("#8C9194")
MAROON, DARK, IRON = lin("#5A1518"), lin("#3C3E40"), lin("#2B2C2E")
P = dict(NW=(134.5, -645.6), NE=(211.3, -642.7), KE=(210.8, -632.3), SE=(209.5, -604.7), SW=(200.0, -605.2), IN=(201.4, -632.8), WS=(134.0, -636.1))
RNG = np.random.default_rng(1770)


def night():
    """Only a few rooms are used in the evening."""
    if RNG.random() > .13:
        return (0., 0., 0.)
    w = RNG.uniform(.5, .95)
    return (w, .66 * w, .36 * w)


def tint(c):
    return shade(c, RNG.uniform(.93, 1.05))


def stone_op(m, fr, op, w=.2, down=None, d=.17):
    """Flush frame of separate stones: jambs, lintel, sill, with fine joints."""
    b = w if down is None else down
    if m.far:
        return rect(m, "stone", fr, op.t - op.w / 2 - w, op.t + op.w / 2 + w, op.y0 - b, op.y1 + w, .025, FRAME)
    t0, t1, y0, y1 = op.t - op.w / 2, op.t + op.w / 2, op.y0, op.y1
    mid = y0 + (y1 - y0) * RNG.uniform(.4, .62)
    parts = [(t0 - w, t1 + w, y1, y1 + w)] + ([(t0 - w, t1 + w, y0 - b, y0)] if b else [])
    for x0, x1 in ((t0 - w, t0), (t1, t1 + w)):
        parts += [(x0, x1, y0, mid - .006), (x0, x1, mid + .006, y1)]
        rect(m, "stone", fr, x0, x1, y0, y1, .012, shade(FRAME, .55))
    for x0, x1, h0, h1 in parts:
        box(m, "stone", fr, x0, x1, h0, h1, 0, .03, tint(FRAME), "flrtd")
    reveal(m, "stone", fr, op.ring(), d, shade(FRAME, .92), .03)


def upper(m, fr, t):
    op = Op(t, 1.16, 47.7, 49.75)
    stone_op(m, fr, op)
    glazing(m, fr, op, .17, WHITE, (6, 6), frame=.07, light=night(), bar=.024)
    return op


def lower(m, fr, t, base=42.85, top=45.62):
    op, li = Op(t, 1.16, base, top), night()
    stone_op(m, fr, op)
    if m.far:
        glazing(m, fr, op, 0, WHITE, light=li)
        return op
    tr = base + (top - base) * .66
    glazing(m, fr, Op(t, 1.16, base, tr), .17, WHITE, (6, 5), frame=.07, light=li, bar=.024)
    glazing(m, fr, Op(t, 1.16, tr, top), .17, WHITE, (6, 3), frame=.07, light=li, bar=.024)
    box(m, "trim", fr, t - .58, t + .58, tr - .05, tr + .05, -.17, -.08, WHITE, "ftd")
    return op


def crossed(m, fr, t, y0, y1, w=1.0):
    """Older window with a stone cross; four small lights."""
    op, li = Op(t, w, y0, y1), night()
    stone_op(m, fr, op, .17)
    if m.far:
        glazing(m, fr, op, 0, WHITE, light=li)
        return op
    ym = (y0 + y1) / 2
    box(m, "stone", fr, t - .08, t + .08, y0, y1, -.17, .0, FRAME, "flr")
    box(m, "stone", fr, t - w / 2, t + w / 2, ym - .08, ym + .08, -.17, .0, FRAME, "ftd")
    for a, b in ((t - w / 2, t - .08), (t + .08, t + w / 2)):
        for c, d in ((y0, ym - .08), (ym + .08, y1)):
            glazing(m, fr, Op((a + b) / 2, b - a, c, d), .16, WHITE, (2, 3), frame=.045, mull=False, light=li, bar=.02)
    return op


def cellar(m, fr, t, g):
    """Barred cellar window at the foot of the wall."""
    op = Op(t, .8, g + .1, g + .5)
    if m.far:
        rect(m, "trim", fr, t - .4, t + .4, op.y0, op.y1, .055, DARK)
        return op
    band(m, "stone", fr, op.ring(), op.grow(.14, .14).ring(), 0, .05, FRAME)
    reveal(m, "stone", fr, op.ring(), .25, shade(FRAME, .7), .05)
    rect(m, "trim", fr, t - .4, t + .4, op.y0, op.y1, -.25, lin("#17181A"))
    for x in np.linspace(t - .3, t + .3, 5):
        box(m, "trim", fr, x - .011, x + .011, op.y0, op.y1, -.06, -.038, IRON, "flr")
    return op


def wall_lamp(m, fr, t, y, r=.13):
    if m.far:
        return
    k = np.linspace(0, 2 * np.pi, 14, endpoint=False)
    c, i = (np.column_stack([t + q * np.cos(k), y + q * np.sin(k)]) for q in (r, r * .72))
    band(m, "trim", fr, i, c, 0, .07, lin("#6F7376"))
    fill(m, "trim", fr, [i], .08, lin("#E9E6DA"))


def white_door(m, fr, t, g, w=1.2, two=False, col=WHITE):
    """Panelled door in a stone frame, with a separate small window above it."""
    op, hi = Op(t, w, g + .12, 44.22), Op(t, max(w - .06, 1.16), 44.82, 45.62)
    stone_op(m, fr, op, .2, 0, .2)
    stone_op(m, fr, hi, .2)
    glazing(m, fr, hi, .17, WHITE, (5, 2), frame=.06, mull=False, light=(.55, .38, .2), bar=.024)
    if m.far:
        rect(m, "trim", fr, t - w / 2, t + w / 2, op.y0, op.y1, .04, col)
        return [op, hi]
    for a, b in ((t - w / 2, t - .006), (t + .006, t + w / 2)) if two else ((t - w / 2, t + w / 2),):
        leaf_panels(m, fr, a, b, op.y0, op.y1, -.16, col, ((.03, .2), (.24, .44), (.47, .72), (.75, .97)))
    box(m, "trim", fr, t - w / 2 + .12, t + w / 2 - .12, op.y0 + .03, op.y0 + .24, -.12, -.105, DARK, "ft")
    box(m, "trim", fr, t - w / 2 + .06, t - w / 2 + .1, op.y0 + 1.0, op.y0 + 1.2, -.14, -.06, lin("#B59A52"))
    box(m, "stone", fr, t - w / 2 - .45, t + w / 2 + .45, g - .3, g + .12, 0, .5, FOOT)
    for x in (t - w / 2 - .62, t + w / 2 + .62):
        wall_lamp(m, fr, x, 43.75)
    return [op, hi]


def portal(m, fr, t, w, crown, floor, col):
    """Round-arched stone portal: imposts, keystone, two panelled leaves, fan light."""
    op = Op(t, w, floor, crown, w / 2 - .001, 6 if m.far else 16)
    spring = crown - w / 2
    if m.far:
        fill(m, "stone", fr, [op.grow(.3, 0).ring()], .03, FRAME)
        fill(m, "trim", fr, [op.ring()], .05, col)
        return op
    surround(m, fr, op, .3, .07, FRAME)
    band(m, "stone", fr, op.grow(.2, 0).ring(), op.grow(.3, 0).ring(), .07, .1, shade(FRAME, .95), skip_first=True)
    reveal(m, "stone", fr, op.ring(), .32, shade(FRAME, .85), .07)
    fill(m, "glass", fr, [Op(t, w, spring, crown, w / 2 - .001, 16).ring()], -.3, (.6, .42, .22), (t - w / 2, t + w / 2, spring, crown))
    fan(m, fr, op, spring, col, 7, .3)
    box(m, "trim", fr, t - w / 2, t + w / 2, spring - .12, spring + .04, -.32, -.2, col)
    for a, b in ((t - w / 2, t - .006), (t + .006, t + w / 2)):
        leaf_panels(m, fr, a, b, floor, spring - .12, -.28, col, ((.03, .22), (.26, .58), (.62, .97)))
    box(m, "trim", fr, t - .035, t + .035, floor, spring - .12, -.28, -.21, col, "flr")
    box(m, "trim", fr, t + .08, t + .11, floor + 1.0, floor + 1.25, -.25, -.17, lin("#B59A52"))
    for s in (-1, 1):
        x = t + s * (w / 2 + .15)
        box(m, "stone", fr, x - .19, x + .19, spring - .13, spring + .05, 0, .15, FRAME)
        box(m, "stone", fr, x - .18, x + .18, floor - .02, floor + .3, 0, .13, FRAME)
    box(m, "stone", fr, t - .13, t + .13, crown + .02, crown + .4, 0, .14, FRAME)
    return op


def flight(cx, fr, t, w, n, floor, deep=.5):
    """Open steps before a raised door."""
    q = fr(np.array([t - w / 2, t + w / 2, t + w / 2, t - w / 2]), 0, np.array([-.05, -.05, deep, deep]))
    c = fr(np.array([t - 5, t + 5, t + 5, t - 5]), 0, np.array([0, 0, 4, 4]))
    steps(cx, Polygon(q[:, [0, 2]]), n, .16, .34, floor, Polygon(c[:, [0, 2]]))


def pipe(m, fr, t, g, y=EAVE - .05):
    if m.far:
        return
    tube(m, "trim", [fr(t, g + .02, .11), fr(t, g + .6, .11), fr(t, g + 1.1, .11)], .058, DARK, 7)
    tube(m, "trim", [fr(t, g + 1.1, .11), fr(t, 46, .11), fr(t, y - .5, .11), fr(t, y, .36)], .05, ZINC, 7)
    for h in (g + 2.2, 45.6, 48.4):
        box(m, "trim", fr, t - .07, t + .07, h - .02, h + .02, 0, .17, ZINC, "flrtd")


def face(cx, a, b, ops_fn):
    fr, L = Frame.edge(a, b, 0)
    wall(cx.m, "render", fr, 0, L, 40.4, EAVE - .1, ops_fn(fr, L), OCHRE)
    return fr


def build(far, ground, lod):
    global RNG
    RNG = np.random.default_rng(1770)
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "orangerie", EAVE, G

    def court(fr, L):  # long courtyard front, 15 axes
        o = [portal(m, fr, 2.9, 1.46, 45.35, 42.3, MAROON), upper(m, fr, 2.9), crossed(m, fr, 7.7, 43.1, 45.5), crossed(m, fr, 7.7, 47.6, 49.7)]
        for i, t in enumerate((12.1, 16.5, 21.0, 25.4, 29.7, 34.2, 38.6, 43.0, 47.4, 51.8, 56.2, 60.6, 64.9)):
            o.append(upper(m, fr, t))
            o += white_door(m, fr, t, G) if i == 9 else [lower(m, fr, t)]
        o += [cellar(m, fr, t, G - .02) for t in (12.1, 25.4, 38.6, 47.4)]
        for t in (18.9, 36.3, 58.4):
            pipe(m, fr, t, G)
        return o
    fr = face(cx, P["WS"], P["IN"], court)
    flight(cx, fr, 2.9, 1.7, 5, 42.3)
    if not far:
        for s in (-1, 1):  # handrails on the wall
            tube(m, "trim", [fr(2.9 + s * 1.35, 43.2, .14), fr(2.9 + s * 1.9, 42.9, .14), fr(2.9 + s * 2.4, 42.5, .14)], .022, IRON, 6)
            wall_lamp(m, fr, 2.9 + s * 1.35, 44.0)

    def wing(fr, L):  # short wing, courtyard side, 9 axes
        o = white_door(m, fr, .98, 41.85) + [upper(m, fr, .98)]
        for t in (4.1, 6.9, 9.6, 12.4, 15.3, 18.2, 20.9):
            o += [upper(m, fr, t), lower(m, fr, t, 43.0)]
        o += [upper(m, fr, 25.7), *white_door(m, fr, 25.7, 42.25, 1.7, True, lin("#C9CBC8"))]
        o += [cellar(m, fr, t, 41.86) for t in (6.9, 12.4, 18.2)]
        pipe(m, fr, 5.5, 41.85)
        return o
    face(cx, P["IN"], P["SW"], wing)

    def south(fr, L):  # glazed door with an iron grille
        d = Op(2.1, 1.16, 42.78, 45.62)
        stone_op(m, fr, d, .2, 0)
        glazing(m, fr, d, .2, WHITE, (4, 6), transom=45.0, frame=.08, light=(.6, .42, .24))
        if not m.far:
            for x in np.linspace(1.6, 2.6, 9):
                box(m, "trim", fr, x - .01, x + .01, 42.8, 45.55, -.1, -.08, IRON, "flr")
            for y in (43.1, 43.9, 44.7, 45.4):
                box(m, "trim", fr, 1.55, 2.65, y - .012, y + .012, -.1, -.075, IRON, "ftd")
            box(m, "stone", fr, 1.3, 2.9, 42.3, 42.78, 0, .45, FOOT)
            box(m, "trim", fr, 3.6, 4.2, 44.1, 44.5, 0, .025, lin("#4A3B28"))  # plates without text
            box(m, "trim", fr, 4.5, 5.2, 44.0, 44.5, 0, .02, lin("#3D4146"))
        pipe(m, fr, L - .2, 42.65)
        return [d, upper(m, fr, 2.1), upper(m, fr, 7.6), lower(m, fr, 7.6, 43.05)]
    face(cx, P["SW"], P["SE"], south)

    # east front, 12 axes; its plane bends slightly north of the portal
    fr, _ = Frame.edge(P["SE"], P["KE"], 0)
    bend = tuple(fr(28.55, 0, 0)[[0, 2]])

    def east(fr, L):
        T = lambda z: (-604.7 - z) * 1.0011  # noqa: E731
        o = []
        for i, z in enumerate((-607.7, -611.6, -614.4, -617.2, -620.0, -622.8, -625.7, -628.5)):
            o += [upper(m, fr, T(z)), lower(m, fr, T(z), 42.95 if i == 0 else 42.85)]
            if i in (1, 2, 4, 5, 7):
                o.append(cellar(m, fr, T(z), 41.58))
        pipe(m, fr, T(-618.7), 41.5)
        pipe(m, fr, T(-630.0), 41.5)
        t = T(-631.35)
        o.append(portal(m, fr, t, 1.62, 44.95, 41.72, MAROON))
        for y0, y1 in ((45.8, 46.7), (48.2, 49.5)):  # small twin windows over the portal
            for dx in (-.42, .42):
                op = Op(t + dx, .56, y0, y1)
                stone_op(m, fr, op, .12, d=.15)
                glazing(m, fr, op, .15, WHITE, (2, 3 if y1 > 48 else 2), frame=.05, mull=False, light=night(), bar=.02)
                o.append(op)
        if not m.far:
            box(m, "stone", fr, t - 1.35, t + 1.35, 41.2, 41.72, 0, .75, FOOT)
            box(m, "trim", fr, t + 1.45, t + 1.57, 43.7, 44.0, 0, .2, IRON)
        return o
    face(cx, P["SE"], bend, east)
    face(cx, bend, P["NE"], lambda fr, L: [w for z in (-635.0, -638.0, -641.0) for w in (upper(m, fr, bend[1] - z), lower(m, fr, bend[1] - z))])
    f = Frame((211.4, 0, -604.4), (-.049, 0, -1))  # low stone wall that holds the higher southern ground
    box(m, "stone", f, 0, 7.6, 41.2, 43.05, 0, .32, FOOT, "flrbt")
    box(m, "stone", f, -.04, 7.64, 43.05, 43.14, -.04, .36, FRAME, "flrbtd")
    cx.solid(sbox(211.1, -612.0, 211.75, -604.4), 41, 43.14)

    def garden(fr, L):  # garden front, 17 axes and eight pilasters
        o, T = [], lambda x: (P["NE"][0] - x) * 1.0007  # noqa: E731
        X = [208.3, 203.5, 199.3, 195.0, 190.6, 186.3, 181.9, 177.5, 173.1, 168.7, 164.2, 160.0, 155.5, 151.1, 146.9, 142.2, 137.4]
        for i, x in enumerate(X):
            t = T(x)
            if i == 16:
                o += [portal(m, fr, t, 1.4, 45.05, 42.1, lin("#4A2A22")), upper(m, fr, t)]
                if not m.far:  # small balustrade in front of the window above
                    for y0, y1 in ((47.38, 47.58), (48.2, 48.36)):
                        box(m, "stone", fr, t - .85, t + .85, y0, y1, 0, .3, FRAME, "flrtd")
                    for q in np.linspace(t - .75, t + .75, 7):
                        box(m, "stone", fr, q - .06, q + .06, 47.58, 48.2, .12, .24, FRAME, "flrb")
            elif i == 15:
                o += [crossed(m, fr, t, 43.1, 45.5), crossed(m, fr, t, 47.6, 49.7)]
            else:
                o += [upper(m, fr, t), *(white_door(m, fr, t, 41.45) if i == 11 else [lower(m, fr, t)])]
        for x in (206.9, 191.9, 158.7, 143.7):
            pipe(m, fr, T(x), 41.45)
        for x0, x1 in ((144.0, 145.2), (148.5, 149.6), (152.4, 153.7), (157.1, 158.3), (192.2, 193.4), (196.4, 197.7), (200.8, 202.1), (205.2, 206.5)):
            a, b = T(x1), T(x0)
            box(m, "render", fr, a, b, 40.6, 49.5, 0, .85, OCHRE, "flr")
            box(m, "stone", fr, a - .06, b + .06, 40.6, 42.15, 0, .93, FOOT, "flrt")
            if not m.far:
                for y0, y1, e in ((49.3, 49.42, .05), (49.42, 49.62, .1), (49.62, 49.8, .17)):
                    box(m, "render", fr, a - e, b + e, y0, y1, 0, .85 + e, WHITE, "flrtd")
                quad(m, "trim", fr, (a - .17, 49.8, 1.02), (b + .17, 49.8, 1.02), (b + .17, 50.12, 0), (a - .17, 50.12, 0), ZINC)
            p = fr(np.array([a, b, b, a]), 0, np.array([0, 0, .93, .93]))
            cx.solid(Polygon(p[:, [0, 2]]), 40.5, 49.8)
        return o
    fr = face(cx, P["NE"], P["NW"], garden)
    flight(cx, fr, (P["NE"][0] - 137.4) * 1.0007, 1.7, 4, 42.1)
    face(cx, P["NW"], P["WS"], lambda fr, L: [w for t in (2.6, 6.9) for w in (upper(m, fr, t), lower(m, fr, t))])

    # ---- cornice, gutter, roof
    ring = rings_of(Polygon(list(P.values())))[0]
    poly = Polygon(ring)
    sweep(m, "render", ring, [(0, 49.98), (.05, 50.0), (.08, 50.1), (.2, 50.16), (.22, 50.26), (0, 50.28)], WHITE, crease=20)
    if not far:
        sweep(m, "trim", ring, [(.30, 50.18), (.42, 50.17), (.48, 50.24), (.49, 50.33), (.44, 50.33)], ZINC, crease=40)
        sweep(m, "trim", ring, [(.46, 50.27), (.0, 50.24)], shade(WHITE, .5), crease=20)
    # ridge: the points half a wing width away from the eaves
    r0, r1, r2 = np.array([139.1, -640.95]), np.array([206.1, -638.0]), np.array([204.9, -609.6])
    up = lambda p, y: (p[0], y, p[1])  # noqa: E731
    names = ("NW", "WS", "IN", "SW", "SE", "NE")
    out = offset_ring(rings_of(Polygon([P[k] for k in names]))[0], .42)
    e = {k: up(out[np.argmin(np.hypot(*(out - P[k]).T))], EAVE + .04) for k in names}
    t0, t1, t2 = (up(r, RIDGE) for r in (r0, r1, r2))
    planes = []
    for face_ in ((e["WS"], e["IN"], t1, t0), (e["IN"], e["SW"], t2, t1), (e["SW"], e["SE"], t2), (e["SE"], e["NE"], t1, t2), (e["NE"], e["NW"], t0, t1), (e["NW"], e["WS"], t0)):
        q = np.array(face_)
        T = [q[[0, i, i + 1]] for i in range(1, len(q) - 1)]
        planes += T
        m.add("tiles", T, TILE, crease=20)
    if not far:
        for a, b in ((r0, r1), (r1, r2)):
            f, L = Frame.edge(a, b, 0)
            n = int(L / .9)
            for i in range(n):
                ridge_stone(m, f, i * L / n, (i + 1) * L / n - .015, RIDGE - .02)
        for c, r in ((P["NW"], r0), (P["WS"], r0), (P["NE"], r1), (P["SE"], r2), (P["SW"], r2)):
            c = np.array(c) + (np.array(c) - r) / np.linalg.norm(np.array(c) - r) * .55
            tube(m, "slate", [up(c, EAVE + .1), up((c + r) / 2, (EAVE + .14 + RIDGE) / 2), up(r, RIDGE + .04)], .11, CAP, 6)
        a = np.array(P["IN"]) + [-.4, .4]
        tube(m, "trim", [up(a, EAVE + .08), up((a + r1) / 2, (EAVE + RIDGE) / 2 + .03), up(r1, RIDGE)], .09, shade(ZINC, .7), 5)
        roof_bits(cx, planes)
    for x, z, y in ((144.0, -640.75, 56.75), (162.0, -639.95, 56.85), (188.0, -638.8, 56.85), (205.0, -612.0, 56.7)):
        f = Frame((x, 0, z), (1, 0, .044))
        box(m, "render", f, -.47, .47, 54.4, y - .2, -.42, .42, lin("#B9A077"), "flrb")
        box(m, "trim", f, -.53, .53, y - .2, y - .08, -.48, .48, DARK, "flrbtd")
        if not far:
            box(m, "trim", f, -.4, .4, y - .08, y + .12, -.36, .36, lin("#1C1C1D"), "flrb")
            box(m, "trim", f, -.55, .55, y + .12, y + .18, -.5, .5, DARK, "flrbtd")
    cx.solid(poly, 40, 50.3)
    cx.solid(poly.buffer(-2.2, join_style=2), 50.3, 54.8)

    # ---- lawn in the angle: globe lamps and flagpoles
    m.group = "lawn"
    for x, z in ((156, -627), (174, -626.3), (192, -625.6), (194.6, -613.6), (212.9, -602.2)):
        g = ground(x, z)
        if not far:
            tube(m, "trim", [(x, g - .2, z), (x, g + .8, z)], .055, IRON, 8)
            tube(m, "trim", [(x, g + .8, z), (x, g + 2.85, z)], .04, IRON, 8)
            lathe(m, "trim", (x, g + 3.05, z), [(.07, -.23), (.14, -.19), (.22, -.06), (.235, .04), (.2, .16), (.1, .24), (0, .255)], lin("#EFECE2"), 14, 60)
        cx.solid(sbox(x - .05, z - .05, x + .05, z + .05), g - .3, g + 2.9)
        cx.light(x, g + 3.05, z, x, g, z, kind="globe", watt=.35)
    for z in (-621.4, -617.2, -613.0):
        x = 196.6
        g = ground(x, z)
        tube(m, "trim", [(x, g - .2, z), (x, g + 4.2, z), (x, g + 8.6, z)], [.07, .055, .035], WHITE, 4 if far else 9)
        if not far:
            lathe(m, "trim", (x, g + 8.6, z), [(.05, 0), (.07, .05), (.05, .1), (0, .12)], lin("#C9CBCC"), 8)
            tube(m, "trim", [(x, g, z), (x, g + .12, z)], .16, FOOT, 10)
        cx.solid(LineString([(x - .06, z), (x + .06, z)]).buffer(.06, cap_style=2), g - .3, g + 4)
    cx.replaced.append(ID)
    return cx


def ridge_stone(m, f, t0, t1, y):
    """One ridge stone laid over the crest."""
    c = shade(CAP, RNG.uniform(.9, 1.1))
    quad(m, "slate", f, (t0, y + .02, .2), (t1, y + .02, .2), (t1, y + .12, 0), (t0, y + .12, 0), c)
    quad(m, "slate", f, (t1, y + .02, -.2), (t0, y + .02, -.2), (t0, y + .12, 0), (t1, y + .12, 0), c)


def roof_bits(cx, planes):
    """Roof lights, vents, lightning wires, and newer brick-red tiles between the old brown ones."""
    m = cx.m
    fr, L = Frame.edge(P["WS"], P["IN"], 0)
    fg, Lg = Frame.edge(P["NE"], P["NW"], 0)
    fw, Lw = Frame.edge(P["IN"], P["SW"], 0)
    fe, Le = Frame.edge(P["SE"], P["KE"], 0)

    def on(f, t, s, up):  # point on the roof, s metres in from the wall: the slopes differ a little along the wing
        x, _, z = f(t, 0, -s)
        best = None
        for A, B, C in planes:
            M = np.array([[B[0] - A[0], C[0] - A[0]], [B[2] - A[2], C[2] - A[2]]])
            u, v = np.linalg.solve(M, (x - A[0], z - A[2]))
            out = max(-u, -v, u + v - 1)
            if best is None or out < best[0]:
                best = out, A[1] + u * (B[1] - A[1]) + v * (C[1] - A[1])
        return np.array([x, best[1] + up, z])

    def patch(f, t0, t1, s0, s1, mat, col, up=.035):
        q = [on(f, *c, up) for c in ((t0, s0), (t1, s0), (t1, s1), (t0, s1))]
        m.add(mat, [[q[0], q[1], q[2]], [q[0], q[2], q[3]]], col)
    red = [lin(c) for c in ("#8A5140", "#7C4C3F", "#544340", "#8F5640")]
    for f, a, b, n in ((fr, 6, L - 6, 95), (fg, 6, Lg - 6, 22), (fw, 6, Lw - 6, 16), (fe, 6, Le - 2, 14)):
        for _ in range(n):
            t, s, w = RNG.uniform(a, b), .05 + .33 * RNG.integers(0, 13), .22 * RNG.integers(1, 5)
            patch(f, t, t + w, s, s + .33, "tiles", red[RNG.integers(0, 4)])
    for f, t, s in ((fr, 12.6, 2.3), (fr, 45.6, 1.9), (fr, 60.5, 2.2), *((fg, t, 1.7) for t in (13, 22.5, 27.5, 38.5, 45.5, 51.5, 57.5, 66, 70.5)), (fw, 13.0, 2.0), (fe, 15.0, 2.0)):
        q = [(-.3, 0), (.3, 0), (.3, .56), (-.3, .56)]
        lo, hi = ([on(f, t + a, s + b, h) for a, b in q] for h in (-.05, .1))
        for i in range(4):
            j = (i + 1) % 4
            m.add("trim", [lo[i], lo[j], hi[j], lo[i], hi[j], hi[i]], ZINC)
        patch(f, t - .3, t + .3, s, s + .56, "trim", ZINC, .1)
        patch(f, t - .23, t + .23, s + .07, s + .49, "glass", (0, 0, 0), .115)
    for f, t in ((fr, 7.0), (fr, 22.5), (fr, 36.3), (fr, 50.3), (fr, 58.4), *((fg, t) for t in (12, 22, 30, 38, 46, 55, 62, 69)), (fw, 7.5), (fe, 14)):
        patch(f, t - .008, t + .008, -.4, 4.7, "trim", lin("#A9ADB0"), .06)
    for f, t, s in ((fr, 27.0, 3.1), (fr, 47.2, 2.9), (fg, 28, 3.2), (fg, 40, 3.0), (fw, 9, 3.0)):
        patch(f, t - .12, t + .12, s, s + .22, "trim", ZINC, .08)


CITY = "observed from the city model"
NOTES = {
    "replacesNodesOf": {"schloss": {"nodes": ["orangery:*"], "buildingIds": [ID],
                                    "how": "Load this model together with the palace files of landmarks/schloss-next/, which are built without the simple orangery. With the old palace files, hide every node whose name starts with 'orangery:' in near.glb and far.glb; their collision.bin still contains the old block, which has the same footprint."}},
    "facades": {
        "court long (faces south)": {"axes": 15, "storeys": 2, "status": CITY, "also": "photos of 2012 to 2017 (heights, doors, details)"},
        "court short (faces west)": {"axes": 9, "storeys": 2, "status": CITY, "also": "photos", "guessed": "height and leaves of the wide grey door at the south end"},
        "south end": {"axes": 2, "storeys": 2, "status": CITY, "also": "photos"},
        "east": {"axes": 12, "storeys": 2, "status": CITY, "also": "photos of the southern eight axes and the portal"},
        "garden (faces north)": {"axes": 17, "storeys": 2, "status": CITY, "also": "photos", "guessed": "the lower opening of axis 12 is modelled as a door"},
        "west end": {"axes": 2, "storeys": 2, "status": "guess", "note": "hidden by trees in every source"},
    },
    "leftOut": "The state model shows a flat-roofed box on the garden side (x 182.6 to 189.4). No photo or city facade picture shows it, so it is not modelled. Names on plates are left out.",
}
CREDITS = """Orangerie of Schloss Benrath, model
Own work, generated by tools/bake/landmarks/orangerie.py (no third-party geometry).
Plan and heights: Geobasis NRW, 3D building model LoD2, terrain and aerial photo, dl-de/zero-2-0
Window layout: City of Duesseldorf, textured 3D city model, dl-de/zero-2-0
(https://www.duesseldorf.de/vermessung/service-infos-und-fachkunden/3d-stadtmodell), looked at only
Textures: none in these files. The materials refer to the shared house textures (CC0; see the credits there).
Looked at only, nothing copied into the files (Wikimedia Commons): photos by Frank Vincentz (CC BY-SA 3.0), noebse (CC BY-SA 3.0),
Velopilger (public domain and CC BY-SA 4.0), Duesseldorf Business School GmbH (CC BY-SA 3.0), DiAuras (CC BY-SA 4.0), Hermann Luyken (CC0)
"""
