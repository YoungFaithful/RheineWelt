"""The market square in front of the old town hall: brown brick wing with stone bands and two rows of windows in its slate roof, the
cream link with the archway, the Grupello house, the four red lamps round the rider, state of 2005. The
paving with its chains of dark arcs is only described here; paving.py lays it into the street files.
The town hall itself and the rider are in rathaus.py."""
import numpy as np
from city import WARM, lit, lit_parts, revolve
from geom import Clay, Frame, Op, band, box, fill, lin, rect, reveal, roof, rings_of, shade, sweep, tube, wall
from parts import cast, inscription, planter
from schloss import Ctx
from shapely.geometry import Point, Polygon
from shapely.geometry import box as sbox
from shapely.ops import unary_union

ANCHOR = (-6600.0, 0.0, -8302.0)
LOD2 = {"344_5677": ["DENW20AL00009Sv6", "DENW20AL00009SuW"]}
G, TOP = 34.6, 47.3  # ground at the fronts, top of the brick = cornice of the town hall
BRICK, BAND, CREAM, GREY, SLATE, SLATE2, LEAD = (lin(h) for h in ("#6B564C", "#A9A498", "#E2DACB", "#8D8980", "#4A4D51", "#404347", "#6F757A"))
CURTAIN = lin("#A9B8A6")
GLASS_, DARK, WHITE_, RED, GOLD, BRONZE = (lin(h) for h in ("#4A575F", "#23272A", "#DFDDD5", "#7E1F22", "#C9A23C", "#5C4A34"))
IRON, FLAME = lin("#2A3036"), lin("#FFF0DC")
RIDER = np.array([-6570.05, -8299.55])
RAIL = Polygon([(-6577.5, -8305.25), (-6565.0, -8306.6), (-6563.6, -8295.5), (-6576.0, -8294.0)])
LAMPS = ((-6577.8, -8304.0), (-6564.4, -8295.2), (-6576.5, -8293.7), (-6565.6, -8305.3))
GLOW_PANE = 7.25  # lit surface that the game shows at night only (glassMaterial in src/world/landmarks.ts)
SQUARE = [(-6596.9, -8275.2), (-6597.2, -8283.0), (-6598.9, -8305.9), (-6599.95, -8324.95), (-6557.3, -8331.5), (-6546.0, -8330.5), (-6544.2, -8318.0), (-6543.0, -8300.0), (-6541.0, -8287.0),
                  (-6539.0, -8276.0), (-6552.0, -8273.4), (-6571.0, -8273.0), (-6575.0, -8275.0)]
LEVEL = [(RAIL.buffer(1.5), 34.8), (sbox(-6606, -8325, -6592, -8309), 34.66)]  # the height model still carries the plinth and the canopy


def rows(on):
    r = np.random.default_rng(on)
    return lambda: r.uniform(.4, .9) if r.random() < .3 else .03


def pane(m, f, t, y0, y1, w, on, n, frame=WHITE_, bars=(2, 3), k=.05):
    m.add("glass", f([t - w / 2, t + w / 2, t + w / 2, t - w / 2, t + w / 2, t - w / 2], [y0, y0, y1, y0, y1, y1], n), GLASS_, uv=lit(6, WARM, -on))
    if m.far:
        return
    for a, b, c, d in ((-w / 2, -w / 2 + k, y0, y1), (w / 2 - k, w / 2, y0, y1), (-w / 2, w / 2, y0, y0 + k), (-w / 2, w / 2, y1 - k, y1)):
        rect(m, "trim", f, t + a, t + b, c, d, n + .03, frame)
    for i in range(1, bars[0]):
        rect(m, "trim", f, (x := t - w / 2 + w * i / bars[0]) - k * .2, x + k * .2, y0, y1, n + .025, frame)
    for i in range(1, bars[1]):
        rect(m, "trim", f, t - w / 2, t + w / 2, (y := y0 + (y1 - y0) * i / bars[1]) - k * .2, y + k * .2, n + .025, frame)


def hole(m, f, t, y0, y1, w, on, d, col, frame=WHITE_, bars=(2, 3), rim=.12, rise=0.0):
    """Window set back in the wall with a flat stone rim; returns the opening."""
    op = Op(t, w, y0, y1, rise, 8)
    if m.far:
        rect(m, "stone", f, t - w / 2 - rim, t + w / 2 + rim, y0 - rim, y1 + rim, .02, col)
        pane(m, f, t, y0, y1, w, on, .04)
        return op
    band(m, "stone", f, op.ring(), op.grow(rim).ring(), 0, .05, col, inner=False)
    reveal(m, "stone", f, op.ring(), d, shade(col, .85), n=.05)
    if rise:
        fill(m, "glass", f, [op.ring()], -d, (0, 0, 0), (t - w, t + w, y0, y1))
    pane(m, f, t, y0, y1 - rise * .9 if rise else y1, w, on, -d + .01, frame, bars)
    return op


def edges(poly):
    for r in rings_of(poly):
        for a, b in zip(r, np.roll(r, -1, 0)):
            yield Frame.edge(a, b, 0)


def wing(cx, plan):
    """Brown brick between stone bands; in the slate above the cornice a row of tall and a row of small windows."""
    m, on = cx.m, rows(11)
    m.group, m.base, m.eave = "wing", G, TOP
    axes = [4.7 + 3.03 * i for i in range(5)]
    for f, L in edges(plan):
        front = f.n[0] > .95 and f.o[2] > -8310 and L > 12
        ops = []
        ts = axes if front else [L * (i + .5) / k for i in range(k)] if (k := int(L // 3.1)) else []
        for i, t in enumerate(ts):
            for y0, y1 in ((1.0, 3.3), (5.95, 8.3), (9.3, 11.1)):
                if front and y0 < 2:
                    if i != 2:  # broad office windows with pale curtains, the entrance between them
                        ops.append(hole(m, f, t, G + 1.0, G + 3.4, 1.8, .3, .18, BAND, DARK, (1, 1), .1))
                        with lit_parts(m, WARM, .45) as q:
                            rect(q, "x", f, t - .82, t + .82, G + 1.08, G + 3.32, -.165 if not m.far else .05, CURTAIN)
                    continue
                ops.append(hole(m, f, t, G + y0, G + y1, 1.25, on(), .18, BAND, DARK, (1, 2), .1))
                if front and y0 > 2 and not m.far:
                    planter(m, f, t, G + y0 - .1, 1.3)
        if front:
            t0, t1 = 9.35, 12.25
            ops.append(Op((t0 + t1) / 2, t1 - t0, G - .3, G + 3.15))
            m.add("glass", f([t0, t1, t1, t0, t1, t0], [G - .3, G - .3, G + 3.15, G - .3, G + 3.15, G + 3.15], -.35 if not m.far else .03), GLASS_, uv=lit(6, WARM, -.6))
            if not m.far:
                reveal(m, "stone", f, ops[-1].ring(), .35, BAND)
                for x in (t0 + .04, t0 + .85, t0 + 1.66):  # glass doors on the left, a bronze panel with bent bars on the right
                    rect(m, "trim", f, x - .04, x + .04, G - .3, G + 3.15, -.3, DARK)
                rect(m, "trim", f, t0, t0 + 1.66, G + 2.25, G + 2.33, -.3, DARK)
                rect(m, "trim", f, t0 + 1.7, t1, G - .3, G + 2.6, -.28, shade(BRONZE, .45))
                for x in (.22, .5, .78):
                    zig = [(t0 + 1.7 + x + (.13 if j % 2 else -.05), G + .5 + .32 * j) for j in range(7)]
                    tube(m, "trim", [f(x_, y_, -.25) for x_, y_ in zig], .035, GOLD, 4)
                inscription(m, f, (t0 + t1) / 2 + .1, G + 3.83, .3, .4, ("RATHAUS",), 1.8, GOLD)
        wall(m, "brick", f, 0, L, G - 1.2, TOP, ops, BRICK)
        for y, h in ((3.75, .3), (5.45, .22), (8.62, .3), (11.55, .22)):
            rect(m, "stone", f, 0, L, G + y, G + y + h, .03, BAND)
        if front:
            for y, h in ((1.0, .2), (1.85, .2), (2.7, .2), (7.0, .26), (10.05, .24)):  # short bands between the windows
                xs = [0] + [e for i, t in enumerate(ts) for e in ((t - .75, t + .75) if y > 4 else (t - 1.0, t + 1.0) if i != 2 else (9.25, 12.35))] + [L]
                for a, b in zip(xs[::2], xs[1::2]):
                    if b - a > .2:
                        rect(m, "stone", f, a, b, G + y, G + y + h, .03, BAND)
            box(m, "trim", f, 8.6, 13.0, G + 3.2, G + 3.5, 0, 1.9, DARK, "flrtd")  # canopy without posts
            for x in (8.9, 12.7):  # two small lanterns and two clipped bushes in tubs
                q = f(x, G - .05, 2.6)
                revolve(m, "trim", tuple(q), [(.14, 0), (.09, .25), (.04, .5), (.035, 2.5), (.09, 2.56)], 6, DARK)
                revolve(m, "glass", tuple(q), [(.09, 2.58), (.17, 2.95)], 6, lin("#D8D2C0"), hue=WARM, power=1.6, flat=True)
                revolve(m, "trim", tuple(q), [(.2, 2.94), (.07, 3.1), (.01, 3.25)], 6, DARK)
                q = f(x + (.75 if x < 10 else -.75), G - .05, 2.2)
                revolve(m, "stone", tuple(q), [(.22, 0), (.32, .5), (.26, .5)], 8, GREY)
                tube(m, "trim", [q + (0, .4, 0), q + (0, .95, 0)], .03, BRONZE, 4)
                revolve(m, "trim", tuple(q), [(.02, .8), (.32, .95), (.45, 1.25), (.32, 1.55), (.02, 1.7)], 9, lin("#2C4424"))
            for t in axes:  # tall windows in the steep lower slates, leaning less than the roof
                box(m, "trim", f, t - .62, t + .62, TOP + .75, TOP + 2.5, -.95, .02, LEAD, "flrtd")
                pane(m, f, t, TOP + .85, TOP + 2.4, 1.04, on(), .04, DARK, (1, 1))
            for t in np.arange(3.0, L - .8, 2.95):  # small ones in the upper slope
                box(m, "trim", f, t - .42, t + .42, TOP + 3.95, TOP + 4.8, -2.7, -1.5, LEAD, "flrtd")
                pane(m, f, t, TOP + 4.02, TOP + 4.72, .7, on(), -1.48, DARK, (1, 1))
            q = f(11.0, 0, -.55)  # pole with a red and white flag
            tube(m, "trim", [(q[0], TOP + 2.8, q[2]), (q[0], TOP + 11.5, q[2])], .05, DARK, 6)
            for s in (-1, 0, 1):
                tube(m, "trim", [(q[0], TOP + 11.4, q[2]), (q[0], TOP + 11.7, q[2] + s * .22), (q[0], TOP + 12.2, q[2] + s * .2)], .025, DARK, 4)
            u = np.linspace(0, 1, 7)
            for y0, y1, c in ((8.0, 9.4, WHITE_), (9.4, 10.8, lin("#B8242A"))):
                for a, b in zip(u, u[1:]):
                    P = lambda x, y: (q[0] + .12 * np.sin(6 * x) + .25 * x, TOP + y - .5 * x, q[2] + .05 + 1.5 * x)  # noqa: E731, B023
                    for k in ((0, 1, 2, 0, 2, 3), (0, 2, 1, 0, 3, 2)):
                        v = [P(a, y0), P(b, y0), P(b, y1), P(a, y1)]
                        m.add("trim", [v[i] for i in k], c)
    r = np.array(rings_of(plan)[0])
    sweep(m, "trim", r, [(0, TOP - .1), (.3, TOP - .05), (.36, TOP + .12), (.2, TOP + .16)], DARK)
    roof(m, plan.buffer(.22, join_style=2), [(0, TOP + .1, "slate", SLATE2), (.6, TOP + 2.85, "trim", LEAD), (.68, TOP + 2.95, "slate", SLATE), (4.4, TOP + 6.2, "slate", SLATE), (6.2, TOP + 7.1, "slate", SLATE)])
    cx.solid(plan, G - 1, TOP + 2.8)
    cx.solid(plan.buffer(-2.4), TOP + 2.6, TOP + 5.6)


def link(cx, plan):
    """Low part with the archway and three round-headed windows under blind arches."""
    m, on = cx.m, rows(5)
    m.group, m.base, m.eave = "link", G, G + 10.6
    for f, L in edges(plan):
        front = f.n[0] > .95 and f.o[0] > -6602
        ops = []
        if front:
            arch = Op(2.65, 2.9, G - .4, G + 3.65, 1.0, 12)
            ops = [arch]
            if not m.far:
                band(m, "render", f, arch.ring(), arch.grow(.12, down=0).ring(), 0, .04, shade(CREAM, .9), inner=False)
                for y in np.arange(.55, 4.3, .42):  # joints in the plaster
                    for a, b in ((0, 1.05), (4.25, L)) if y < 3.5 else ((0, L),):
                        rect(m, "render", f, a, b, G + y, G + y + .035, .012, shade(CREAM, .6))
                reveal(m, "render", f, arch.ring(), 4.5, shade(CREAM, .6))
                fill(m, "trim", f, [arch.ring()], -4.4, lin("#1B2022"))
            else:
                rect(m, "trim", f, 1.25, 4.05, G - .4, G + 3.3, .03, DARK)
            for t in (1.1, 2.7, 4.3):  # tall windows, over each a white half round with a gold wreath
                ops.append(hole(m, f, t, G + 5.1, G + 7.35, 1.2, on(), .16, WHITE_, WHITE_, (2, 4), .07))
                if not m.far:
                    half = Op(t, 1.3, G + 7.5, G + 8.2, .64, 12)
                    fill(m, "render", f, [half.ring()], .03, shade(WHITE_, 1.05))
                    band(m, "render", f, half.ring(), half.grow(.09, down=.02).ring(), 0, .07, CREAM)
                    tube(m, "trim", [f(t + .15 * np.sin(a), G + 7.8 + .17 * np.cos(a), .06) for a in np.linspace(.5, 5.8, 9)], .03, GOLD, 4)
                    planter(m, f, t, G + 5.0, 1.55)
            rect(m, "stone", f, 0, L, G + 4.45, G + 4.62, .05, GREY)
            rect(m, "stone", f, 0, L, G + 9.2, G + 9.32, .04, GREY)
        wall(m, "render", f, 0, L, G - 1.2, G + 10.6, ops, CREAM)
    r = np.array(rings_of(plan)[0])
    sweep(m, "stone", r, [(0, G + 10.3), (.12, G + 10.35), (.3, G + 10.6), (.34, G + 10.72), (.1, G + 10.8)], CREAM)
    x0, z0, x1, z1 = plan.bounds  # roof sloping to the west, between its two neighbours
    a, b = [np.array(p) for p in ((x1 + .4, z1), (x1 + .4, z0))]
    P = lambda x, y, z: (x, y, z)  # noqa: E731
    for u0, y0, u1, y1, c in ((0, G + 10.7, 3.2, G + 15.6, SLATE2), (3.2, G + 15.6, 8.6, G + 17.0, SLATE), (8.6, G + 17.0, x1 - x0, G + 13.0, SLATE)):
        v = [P(a[0] - u0, y0, a[1]), P(b[0] - u0, y0, b[1]), P(b[0] - u1, y1, b[1]), P(a[0] - u1, y1, a[1])]
        m.add("slate", [v[i] for i in (0, 1, 2, 0, 2, 3)], c)
    cx.solid(plan, G - 1, G + 12)


def grupello(cx, plan):
    """House of the court sculptor: cream plaster, grey stone frames with small gables, two arched gates, mansard roof."""
    m, on = cx.m, rows(7)
    m.group, m.base, m.eave = "grupello", G, G + 11.6
    for f, L in edges(plan):
        front = f.n[0] > .9 and L > 12
        k = int(L // 3.1)
        ts = [2.75 + 3.13 * i for i in range(6)] if front else [L * (i + .5) / k for i in range(k)] if k else []
        ops = []
        for i, t in enumerate(ts):
            for j, (y0, y1) in enumerate(((1.2, 3.55), (5.55, 8.0), (9.25, 10.65))):
                if front and j == 0 and i in (0, 5):
                    op = Op(t, 2.3, G - .4, G + 3.5, 1.1, 12)
                    ops.append(op)
                    if m.far:
                        rect(m, "stone", f, t - 1.6, t + 1.6, G, G + 4.3, .03, GREY)
                        continue
                    big = op.grow(.5, down=0)
                    band(m, "stone", f, op.ring(), big.ring(), 0, .1, GREY, inner=False)
                    for s in (-1, 1):
                        box(m, "stone", f, t + s * 1.62 - .2, t + s * 1.62 + .2, G - .4, G + 3.9, 0, .16, GREY, "flrt")
                    box(m, "stone", f, t - 1.95, t + 1.95, G + 4.1, G + 4.4, 0, .3, GREY, "flrtd")
                    reveal(m, "stone", f, op.ring(), .4, shade(GREY, .8))
                    fill(m, "glass", f, [op.ring()], -.38, (0, 0, 0), (t - 2.3, t + 2.3, G, G + 4))
                    for x in np.linspace(-1.15, 1.15, 7):
                        rect(m, "trim", f, t + x - .025, t + x + .025, G - .3, G + 2.4 + np.sqrt(max(0, 1.3 - x * x)) * .95, -.35, WHITE_)
                    for y in (.9, 1.65, 2.4):
                        rect(m, "trim", f, t - 1.15, t + 1.15, G + y - .03, G + y + .03, -.345, WHITE_)
                    continue
                ops.append(hole(m, f, t, G + y0, G + y1, 1.2, on(), .16, GREY, WHITE_, (4, 6) if j < 2 else (4, 4), .19))
                if front and not m.far:
                    if j < 2:
                        fill(m, "stone", f, [np.array([(t - .95, G + y1 + .3), (t + .95, G + y1 + .3), (t, G + y1 + .72)])], .13, GREY)
                        box(m, "stone", f, t - .95, t + .95, G + y1 + .19, G + y1 + .31, 0, .16, GREY, "flrtd")
                    if j:
                        planter(m, f, t, G + y0 - .2, 1.35)
        wall(m, "render", f, 0, L, G - 1.2, G + 11.6, ops, CREAM)
        rect(m, "stone", f, 0, L, G - .5, G + .5, .05, GREY)
        rect(m, "stone", f, 0, L, G + 4.72, G + 4.9, .06, GREY)
    r = np.array(rings_of(plan)[0])
    sweep(m, "stone", r, [(0, G + 11.2), (.1, G + 11.25), (.35, G + 11.55), (.4, G + 11.7), (.1, G + 11.78)], GREY)
    roof(m, plan.buffer(.42, join_style=2), [(0, G + 11.72, "slate", SLATE2), (.55, G + 12.3, "slate", SLATE2), (1.9, G + 15.7, "trim", LEAD), (2.0, G + 15.8, "slate", SLATE), (9.4, G + 19.4, "slate", SLATE)])
    cx.solid(plan, G - 1, G + 12)
    cx.solid(plan.buffer(-1.2), G + 11.8, G + 15.8)


def lamp(cx, x, z):
    lantern(cx.m, (x, cx.level(x, z) - .05, z))


def lantern(m, p):
    """Slim cast post with rings, six-sided glass cage in red iron with the burner in it, red hood, gilded crown. Heights read off
    free photographs against people and the railing: 5.4 m in all, the cage from 4.05 m."""
    p, far = np.array(p, float), m.far
    six = np.radians(60 * np.arange(7))
    on = lambda r, y, a: p + (r * np.cos(a), y, -r * np.sin(a))  # noqa: E731
    turn = lambda prof, seg, col, mat="trim", **k: revolve(m, mat, tuple(p), prof, seg, col, **k)  # noqa: E731
    bar = lambda q, r, col, seg=4: tube(m, "trim", q, r, col, seg, caps=False)  # noqa: E731
    low, high, y0, y1 = .165, .335, 4.06, 4.62  # the cage: half width below and above, its heights
    turn([(.047, 4.17), (.06, 4.2), (.06, 4.42), (.03, 4.45)], 6 if far else 12, FLAME, "glass", hue=WARM, power=3.2)
    # the lit glass, seen from inside only: the burner stands before it. Hue 7.25: the game shows it at night (src/world/landmarks.ts)
    turn([(high - .012, y1), ((low + high) / 2, 4.34), (low - .01, y0 + .02)], 6, lin("#F2DDB8"), "glass", hue=GLOW_PANE, power=lambda h, a: 1.3 - 1.2 * abs(h - 4.34), flat=True)
    turn([(.001, 4.63), (high - .01, 4.612)], 6, lin("#DAD8CF"), "glass", hue=WARM, power=.9, flat=True)  # white below the hood, lit by the burner
    if far:
        turn([(.21, 0), (.18, .45), (.12, .5), (.1, 1.08), (.068, 1.15), (.062, 2.45), (.1, 2.5), (.056, 2.6), (.054, 3.9)], 6, IRON)
        turn([(.05, 3.9), (.17, 4.02), (.17, 4.09)], 6, GOLD, flat=True)
        for a in six[:-1]:
            bar([on(low, y0, a), on(high, y1, a)], .014, RED, 3)
        turn([(.345, 4.61), (.31, 4.75), (.15, 4.87), (.14, 5.06), (.06, 5.12)], 6, RED, flat=True)
        return turn([(.06, 5.12), (.095, 5.24), (.005, 5.36)], 6, GOLD)
    turn([(.21, 0), (.21, .15), (.18, .18), (.17, .39), (.19, .42), (.19, .46), (.15, .49)], 8, IRON, flat=True)
    turn([(.13, .48), (.115, .75), (.105, 1.02), (.135, 1.05), (.135, 1.1), (.085, 1.14)], 16, IRON)
    for a in np.radians(36 * np.arange(10)):  # flutes
        bar([on(.13, .52, a), on(.108, 1.0, a)], .012, IRON, 3)
    turn([(.075, 1.12), (.07, 1.9), (.066, 2.42), (.095, 2.45), (.115, 2.49), (.115, 2.52), (.08, 2.56), (.062, 2.6), (.054, 3.5), (.08, 3.53), (.08, 3.57),
          (.058, 3.61), (.06, 3.78), (.1, 3.82), (.105, 3.86), (.07, 3.89), (.075, 3.93)], 12, IRON)
    turn([(.02, 4.0), (.15, 4.01), (.185, 4.03), (.185, 4.08), (.15, 4.09), (.02, 4.09)], 6, RED, flat=True)
    for a, b in zip(six, six[1:]):
        bar([on(.07, 3.88, a), on(.105, 3.95, a), on(.15, 4.03, a), on(.185, 4.01, a)], [.018, .022, .016, .005], GOLD, 5)  # leaves that carry the cage
        bar([on(low, y0, a), on(high, y1, a)], .012, RED)
        bar([on(high, y1, a), on(high, y1, b)], .018, RED)
        bar([on(high + .004, y1 + .022, a), on(high + .004, y1 + .022, b)], .007, GOLD, 3)
        bar([on(high + .02, y1 - .09, a), on(high + .045, y1, a), on(high + .015, y1 + .09, a)], [.008, .032, .01], GOLD, 5)
    turn([(.345, 4.61), (.335, 4.66), (.315, 4.74), (.27, 4.81), (.2, 4.85), (.15, 4.87)], 6, RED, flat=True)
    turn([(.15, 4.86), (.16, 4.89), (.14, 4.91), (.135, 5.02), (.165, 5.05), (.165, 5.08), (.09, 5.1), (.07, 5.14)], 14, RED)
    for a in np.radians(36 * np.arange(10)):  # wreath on the collar
        bar([on(.15, 5.07, a), on(.17, 5.13, a)], [.022, .012], GOLD)
    turn([(.055, 5.13), (.08, 5.16), (.085, 5.2), (.06, 5.2)], 12, GOLD)
    for a in np.radians(45 * np.arange(8)):  # the crown: points, hoops, orb
        bar([on(.082, 5.19, a), on(.098, 5.25, a)], [.016, .004], GOLD)
    for a in np.radians(90 * np.arange(4)):
        bar([on(.08, 5.2, a), on(.092, 5.27, a), on(.055, 5.32, a), on(0, 5.33, a)], .009, GOLD)
    turn([(.004, 5.315), (.024, 5.345), (.004, 5.42)], 6, GOLD)


def small_things(cx):
    """The boy of the casting legend on his stone at the corner of the Grupello house, and the touch model of the town by the tower."""
    m = cx.m
    m.group = "bronzes"
    y = cx.level(-6596.0, -8277.3)
    f = Frame((-6596.6, y, -8277.3), (0, 0, -1))
    box(m, "stone", f, -.35, .35, -.2, 1.15, -.35, .35, GREY)
    c, p = Clay(.03), lambda x, h, z=0.0: np.array([x, h, z], float)
    for s in (-1, 1):
        c.limb(p(s * .1, 0, .05 * s), p(s * .08, .7), .06, .08).limb(p(s * .18, 1.18), p(s * .26, .86, .12), .05, .045).limb(p(s * .26, .86, .12), p(s * .08, .95, .28), .045, .04)
    c.limb(p(0, .7), p(0, 1.15), .13, .16).limb(p(0, 1.2), p(0, 1.35), .05).ball(p(0, 1.45, .02), .11).ball(p(0, .98, .3), (.16, .07, .12))
    cast(m, Frame(f.o + (0, 1.15, 0), f.t), 0, c, BRONZE, .1 if m.far else .05)
    y = cx.level(-6565.4, -8328.9)
    f = Frame((-6565.4, y, -8328.9), (.988, 0, -.152))
    box(m, "stone", f, -.5, .5, -.2, .82, -.35, .35, GREY)
    box(m, "trim", f, -.62, .62, .82, .9, -.45, .45, BRONZE)
    r = np.random.default_rng(3)
    if not m.far:
        for x in np.arange(-.55, .5, .11):
            for z in np.arange(-.38, .33, .11):
                box(m, "trim", f, x, x + .085, .9, .92 + r.uniform(0, .05), z, z + .08, BRONZE, "flrtb")


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    low = {}

    def at(i, j):  # height grid with the bumps of plinth and canopy taken off
        if (i, j) not in low:
            h = float(ground(2 * i, 2 * j))
            low[i, j] = (min([h] + [t for q, t in LEVEL if q.contains(Point(2 * i, 2 * j))]), h)
        return low[i, j][0]

    def level(x, z):
        a, b = int(np.floor(x / 2)), int(np.floor(z / 2))
        u, v = x / 2 - a, z / 2 - b
        p, q, r, s = at(a, b), at(a + 1, b), at(a, b + 1), at(a + 1, b + 1)
        return p + (q - p) * u + (r - p) * v if u + v <= 1 else s + (r - s) * (1 - u) + (q - s) * (1 - v)
    cx.level = level
    whole = lambda k: unary_union([Polygon(r).buffer(.03, join_style=2) for r in lod["DENW20AL00009" + k]["ground"]]).buffer(-.03, join_style=2).simplify(.3)  # noqa: E731
    south = whole("SuW")
    cut = sbox(-6640, -8320, -6590, -8300.55)
    bits = lambda g: max(g.geoms, key=lambda q: q.area) if hasattr(g, "geoms") else g  # noqa: E731
    wing(cx, bits(whole("Sv6")))
    link(cx, bits(south.intersection(cut)))
    grupello(cx, bits(south.difference(cut)))
    cx.m.group = "lamps"
    for q in LAMPS:
        lamp(cx, *q)
        cx.solid(sbox(q[0] - .15, q[1] - .15, q[0] + .15, q[1] + .15), G - .2, G + 5)
    small_things(cx)
    cx.solid(sbox(-6596.95, -8277.65, -6596.25, -8276.95), G - .3, G + 2.6)
    cx.solid(sbox(-6566.0, -8329.35, -6564.8, -8328.5), G - .3, G + 1.3)
    cx.replaced += LOD2["344_5677"] + ["DENW20AL0000yyIp", "DENW20AL0001ho4c", "DENW20AL0000D8tE"]
    for z in range(-4164, -4132):
        for x in range(-3305, -3268):
            at(x, z)
    slab = [[RIDER[0] + a, RIDER[1] + b] for a, b in ((-2.6, -1.4), (2.4, -2.0), (2.7, 1.4), (-2.3, 2.0))]  # below the plinth
    paving = {"area": SQUARE, "holes": [slab], "kind": "path_sett",
              "scallops": {"kind": "gutter_sett", "from": [-6600.0, -8325.0], "along": [.152, .988], "arc": 1.2, "rise": .3, "chains": 1.25, "band": .11, "dirt": .5}}
    cx.notes = {"paving": paving, "clears": {"points": ["n5037040192", "n5037040194", "n5037040195", "n5037040198", "n6878355285", "n1328444343"]},
                "mapBarriersModelled": ["w54561540"],  # the fence round the rider
                "terrain": {"about": "[x, z, new height, old height]: plinth and canopy taken out of the 2 m height grid", "points": [[2 * i, 2 * j, round(n, 2), round(h, 2)] for (i, j), (n, h) in sorted(low.items()) if h - n > .02]}}
    return cx


NOTES = {"farDistance": 260}
CREDITS = """Market square of Düsseldorf. Own model, built in code (tools/bake/landmarks/marktplatz.py).
Plans and heights: building model LoD2 and terrain model DGM1 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0. Places of the lamps: OpenStreetMap, ODbL.
Divisions and colours of the fronts after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/rathaus/CREDITS.txt); no photo is part of the model. Backs are assumed.
"""
