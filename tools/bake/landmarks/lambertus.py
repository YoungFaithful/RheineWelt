"""St. Lambertus in the old town: brick hall church with three roofs, square tower of light tuff with dark corner stones and the twisted
slate spire with its crown of points, copper ball and cross; state of 2005."""
import numpy as np
from city import WARM, ball, lit, lit_parts, revolve
from geom import Frame, box, fill, flat, lin, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

OUTLINE = [(-6575.2, -8586.6), (-6576.2, -8587.1), (-6576.7, -8586.0), (-6579.1, -8587.1), (-6579.1, -8588.4), (-6580.3, -8588.5), (-6580.3, -8587.2), (-6583.2, -8586.8), (-6583.7, -8587.9), (-6584.7, -8587.5), (-6584.3, -8586.4), (-6586.8, -8585.4), (-6587.2, -8586.5), (-6588.3, -8586.1), (-6587.9, -8585.0), (-6590.8, -8583.8), (-6591.3, -8585.0), (-6592.3, -8584.6), (-6591.9, -8583.4), (-6594.6, -8582.4), (-6595.0, -8583.5), (-6596.1, -8583.1), (-6595.6, -8581.9), (-6599.9, -8580.3), (-6600.4, -8581.4), (-6601.4, -8581.0), (-6600.9, -8579.8), (-6605.1, -8578.2), (-6605.5, -8579.4), (-6606.6, -8578.9), (-6608.1, -8578.8), (-6612.0, -8577.4), (-6613.6, -8575.8), (-6614.0, -8574.9), (-6613.0, -8574.4), (-6611.9, -8571.5), (-6611.4, -8571.1), (-6610.5, -8568.8), (-6610.7, -8568.2), (-6610.0, -8566.3), (-6611.1, -8565.9), (-6610.8, -8565.1), (-6616.7, -8562.8), (-6615.7, -8560.0), (-6615.0, -8559.7), (-6614.4, -8558.0), (-6614.7, -8557.3), (-6613.6, -8554.4), (-6608.8, -8556.2), (-6607.9, -8553.9), (-6607.0, -8553.6), (-6605.9, -8554.0), (-6605.7, -8554.6), (-6605.5, -8554.1), (-6604.9, -8553.8), (-6604.3, -8552.1), (-6604.5, -8551.5), (-6603.4, -8548.7), (-6604.0, -8547.4), (-6603.3, -8547.1), (-6603.1, -8546.7), (-6601.6, -8545.9), (-6600.4, -8546.3), (-6599.8, -8547.7), (-6600.2, -8548.7), (-6596.1, -8550.3), (-6595.6, -8549.1), (-6594.4, -8549.6), (-6594.9, -8550.7), (-6590.8, -8552.3), (-6590.4, -8551.1), (-6589.2, -8551.6), (-6589.6, -8552.7), (-6585.5, -8554.3), (-6585.1, -8553.1), (-6584.0, -8553.5), (-6584.4, -8554.7), (-6581.6, -8555.8), (-6581.2, -8554.6), (-6582.1, -8554.2), (-6582.6, -8553.2), (-6582.1, -8551.9), (-6580.9, -8551.2), (-6580.0, -8551.6), (-6579.1, -8549.4), (-6579.6, -8548.2), (-6578.7, -8547.8), (-6578.1, -8548.9), (-6574.9, -8550.0), (-6574.5, -8548.9), (-6573.3, -8549.3), (-6573.7, -8550.4), (-6571.2, -8551.3), (-6570.8, -8550.2), (-6569.7, -8550.6), (-6570.1, -8551.8), (-6566.9, -8552.9), (-6565.8, -8552.4), (-6565.4, -8553.3), (-6566.3, -8553.8), (-6568.7, -8559.8), (-6569.4, -8560.7), (-6568.3, -8563.1), (-6567.2, -8562.6), (-6566.7, -8563.7), (-6567.8, -8564.2), (-6566.6, -8567.1), (-6565.4, -8566.6), (-6565.0, -8567.8), (-6566.1, -8568.3), (-6565.1, -8570.6), (-6563.9, -8570.6), (-6563.8, -8571.7), (-6565.0, -8571.8), (-6565.9, -8574.2), (-6564.7, -8574.6), (-6565.1, -8575.7), (-6566.3, -8575.3), (-6567.3, -8578.1), (-6566.2, -8578.6), (-6566.6, -8579.6), (-6567.8, -8579.2), (-6568.7, -8581.6), (-6567.8, -8582.6), (-6568.5, -8583.4), (-6569.5, -8582.5), (-6571.8, -8583.6), (-6571.3, -8584.7), (-6572.3, -8585.2), (-6572.9, -8584.1), (-6575.7, -8585.5)]
C, U, V = np.array([-6611.0, -8560.2]), np.array([.932, -.362]), np.array([.362, .932])  # middle of the tower, east along the nave, south
ANCHOR = (-6600.0, 0.0, -8562.0)
BASE, EAVE, RIDGE, VALLEY, TOP, H = 35.3, 50.7, 58.2, 52.2, 71.0, 4.47
BRICK, BRICK2, TUFF, TUFF2, BASALT, SLATE, LEDGE = lin("#8E5442"), lin("#7A4537"), lin("#B9A584"), lin("#A59170"), lin("#3E3C3A"), lin("#474B52"), lin("#A79C82")
GLASS_, COPPER, GOLD, DARK = lin("#3E4B52"), lin("#7DB59A"), lin("#C9A23C"), lin("#23272B")


def P(px, py):
    """Point measured in the plan picture (17 points a metre)."""
    return np.array([-6640 + px / 17, -8605 + py / 17])


def pointed(w, y0, y1, t, n=6):
    """Pointed arch, anticlockwise from the lower left corner."""
    h = w * .95
    a = np.linspace(0, 1, n)
    r = np.column_stack([t + w / 2 * np.cos(a * np.pi / 2) ** .8, y1 - h + h * np.sin(a * np.pi / 2)])
    return np.vstack([[(t - w / 2, y0), (t + w / 2, y0)], r, (np.array([2 * t, 0]) + r[:-1] * [-1, 1])[::-1]])


def tracery(m, f, t, w, y0, y1, on, far):
    if not far:
        fill(m, "trim", f, [pointed(w + .5, y0 - .25, y1 + .3, t)], .03, LEDGE)
    o = pointed(w, y0, y1, t, 4 if far else 6)
    q = o.mean(0)
    T = np.array([[q, a, b] for a, b in zip(o, np.roll(o, -1, 0))]).reshape(-1, 2)
    m.add("glass", f(T[:, 0], T[:, 1], .05), GLASS_, uv=lit(len(T), WARM, -on))
    if not far:
        for x in (-w / 6, w / 6):
            rect(m, "trim", f, t + x - .05, t + x + .05, y0, y1 - w * .75, .08, LEDGE)
        for y in np.arange(y0 + 1.5, y1 - w, 1.5):
            rect(m, "trim", f, t - w / 2, t + w / 2, y, y + .06, .07, DARK)


def roof_face(m, pts, mat="slate", col=SLATE):
    p = np.array(pts, float)
    T = np.array([[p[0], p[i], p[i + 1]] for i in range(1, len(p) - 1)])
    n = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    T[n[:, 1] < 0] = T[n[:, 1] < 0][:, ::-1]
    m.add(mat, T, col)


def church(cx, far):
    m = cx.m
    whole = Polygon(OUTLINE)
    tower = Polygon([C + a * U * (H + .3) + b * V * (H + .3) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    body = whole.buffer(-.95, join_style="mitre").buffer(.95, join_style="mitre").difference(tower.buffer(.05))
    body = max(body.geoms, key=lambda g: g.area) if hasattr(body, "geoms") else body
    body = body.simplify(.25)
    rng = np.random.default_rng(1394)
    skirt(m, "brick", body, BASE, EAVE, BRICK)
    if not far:
        for y in (38.6, 49.9):
            skirt(m, "trim", body.buffer(.1, join_style="mitre"), y, y + .25, LEDGE)
        for g in whole.difference(body.buffer(.12, join_style="mitre")).geoms:
            if .7 < g.area < 3 and not tower.buffer(.5).intersects(g):
                skirt(m, "brick", g, BASE, 47.6, BRICK2)
                flat(m, "stone", g, 47.6, LEDGE)
    flat(m, "stone", body, EAVE, SLATE)
    chapel = Polygon([P(1000, 850), P(1240, 740), P(1290, 900), P(1040, 990)])
    ring = np.array(OUTLINE)
    for a, b in zip(ring, np.roll(ring, -1, 0)):  # one window in every bay between two buttresses
        L = float(np.hypot(*(b - a)))
        c = (a + b) / 2
        if L < 2.35 or tower.buffer(1.0).contains(Point(c)):
            continue
        n = max(1, int(round(L / 4.6)))
        a2, b2 = (b, a) if Polygon(OUTLINE).exterior.is_ccw else (a, b)
        f, _ = Frame.edge(a2, b2, 0)
        if whole.contains(Point(f(L / 2, 0, .4)[[0, 2]])):
            f, _ = Frame.edge(b2, a2, 0)
        for i in range(n):
            t, w = L * (i + .5) / n, min(2.3, L / n * .6)
            on = rng.uniform(.5, .9) if rng.random() < .7 else .05
            if chapel.contains(Point(c)):
                tracery(m, f, t, w * .8, 39.2, 42.9, on, far)
                tracery(m, f, t, w * .8, 44.6, 49.3, on, far)
            else:
                tracery(m, f, t, w, 39.6, 49.3, on, far)
    up = lambda q, y: (q[0], y, q[1])  # noqa: E731
    N1, N2, A, B, D1, D, S1 = P(500, 590), P(1015, 397), P(1140, 455), P(1155, 512), P(1178, 573), P(1090, 705), P(600, 885)
    M1, n1, n2, s1, s2 = P(555, 740), P(530, 665), P(1060, 480), P(582, 815), P(1100, 607)
    e = [P(*q) for q in ((450, 500), (1017, 303), (1212, 382), (1277, 575), (1200, 750), (1105, 800), (628, 985))]
    r, v, w = RIDGE, VALLEY, EAVE - .1
    roof = [((e[0], w), (e[1], w), (N2, r), (N1, r)), ((e[1], w), (e[2], w), (A, r), (N2, r)), ((e[2], w), (e[3], w), (B, r), (A, r)), ((e[3], w), (D1, r), (B, r)),
            ((e[3], w), (e[4], w), (D, r), (D1, r)), ((e[4], w), (e[5], w), (D, r)), ((e[5], w), (e[6], w), (S1, r), (D, r)),
            ((N1, r), (N2, r), (n2, v), (n1, v)), ((N2, r), (A, r), (n2, v)), ((A, r), (B, r), (n2, v)), ((M1, r), (B, r), (n2, v), (n1, v)),
            ((M1, r), (B, r), (s2, v), (s1, v)), ((B, r), (D1, r), (s2, v)), ((D1, r), (D, r), (s2, v)), ((D, r), (S1, r), (s1, v), (s2, v))]
    for face in roof:
        roof_face(m, [up(q, y) for q, y in face])
    west = [(e[0], w), (N1, r), (n1, v), (M1, r), (s1, v), (S1, r), (e[6], w)]
    for (a, ya), (b, yb) in zip(west, west[1:]):  # three brick gables, seen from the west
        m.add("brick", [up(a, EAVE - .2), up(b, EAVE - .2), up(b, yb + .25), up(a, EAVE - .2), up(b, yb + .25), up(a, ya + .25)], BRICK)
        if not far:
            tube(m, "stone", [up(a, ya + .3), up(b, yb + .3)], .2, LEDGE, 4)
    # chapel on the south side with its bell turret
    R1, R2 = P(1015, 872), P(1172, 816)
    c = [P(*q) for q in ((1005, 800), (1200, 745), (1255, 882), (1035, 965))]
    for face in (((c[0], w), (c[1], w), (R2, 57), (R1, 57)), ((c[1], w), (c[2], w), (R2, 57)), ((c[2], w), (c[3], w), (R1, 57), (R2, 57)), ((c[3], w), (c[0], w), (R1, 57))):
        roof_face(m, [up(q, y) for q, y in face])
    t = R1 + (R2 - R1) * .12
    box(m, "trim", Frame((t[0], 0, t[1]), (*U[:1], 0, U[1])), -.55, .55, 56.4, 58.9, -.55, .55, lin("#5A2B26"), "flrb")
    revolve(m, "slate", (t[0], 0, t[1]), [(1.15, 58.8), (.55, 60.2), (.04, 62.6)], 6, SLATE, flat=True)
    # stair turrets at the south-west corner and beside the tower
    for q, rad, y1, y2 in ((P(650, 970), 2.0, 53.4, 57.6), (P(560, 855), 1.35, 43.0, 46.6)):
        revolve(m, "brick", (q[0], 0, q[1]), [(rad, BASE), (rad, y1)], 8, BRICK, flat=True)
        revolve(m, "slate", (q[0], 0, q[1]), [(rad + .25, y1), (.05, y2)], 8, SLATE, flat=True)
        cx.solid(Point(q).buffer(rad, 2), BASE, y1)
    cx.solid(whole, BASE, EAVE)


def tower(cx, far):
    m = cx.m
    K = [C + a * U * H + b * V * H for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))]  # south, east, north, west sides
    flood = lambda y: .75 * np.exp(-(np.asarray(y) - 52) ** 2 / 500)  # noqa: E731
    for k in range(4):
        f, L = Frame.edge(K[k], K[(k + 1) % 4], 0)
        with lit_parts(m, WARM, flood) as q:
            for y0, y1 in zip((BASE, 44, 52.5, 59.5, 66.3), (44, 52.5, 59.5, 66.3, TOP)):
                rect(q, "x", f, 0, L, y0, y1, 0, TUFF)
            if not far:
                for y0, y1 in ((53.2, 58.9), (60.2, 65.8)):
                    for i in range(3):
                        t = L * (i + .5) / 3
                        fill(q, "x", f, [pointed(2.1, y0, y1, t)], .025, TUFF2)
        for y in (44, 52.5, 59.5, 66.3):
            box(m, "stone", f, -.1, L + .1, y - .12, y + .14, 0, .14, shade(BASALT, 1.6), "ftd")
        for i in range(2):  # openings of the bell floor
            t = L * (.3 + .4 * i)
            fill(m, "stone", f, [pointed(1.55, 67.1, 70.0, t)], .04, DARK)
            if not far:
                for y in np.arange(67.3, 68.6, .3):
                    rect(m, "trim", f, t - .7, t + .7, y, y + .1, .07, lin("#5C4A3A"))
                rect(m, "stone", f, t - .09, t + .09, 67.1, 69.1, .1, TUFF)
        if not far:
            for i, y in enumerate(np.arange(BASE + .3, TOP - .4, .62)):  # corner stones of basalt
                a = .95 if (i + k) % 2 else .5
                rect(m, "stone", f, 0, a, y, y + .42, .035, BASALT)
                rect(m, "stone", f, L - (1.45 - a), L, y, y + .42, .035, BASALT)
        box(m, "slate", f, -.3, L + .3, TOP - .1, TOP + .15, -.2, .32, SLATE, "ftd")
    flat(m, "slate", Polygon([C + a * U * (H + .3) + b * V * (H + .3) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), TOP + .15, SLATE)
    # twisted spire: eight sides that turn to the right on the way up
    south = np.degrees(np.arctan2(V[1], V[0]))
    levels = [(71.1, 4.75), (72.2, 4.2), (73.6, 3.72), (75.6, 3.3), (78.5, 2.95), (82, 2.6), (86, 2.2), (89.8, 1.86), (91.4, 1.8)]
    levels = levels[::3] + levels[-1:] if far else levels
    turn = lambda y: 28 * np.clip((y - 71) / 19, 0, 1) ** .85  # noqa: E731
    corner = lambda y, r, k: (*(C + r * np.array([np.cos(a := np.radians(south + 22.5 + 45 * k - turn(y))), np.sin(a)])),)  # noqa: E731
    pt = lambda y, r, k: (lambda q: (q[0], y, q[1]))(corner(y, r, k))  # noqa: E731
    for (y0, r0), (y1, r1) in zip(levels, levels[1:]):
        for k in range(8):
            a, b, c, d = pt(y0, r0, k), pt(y0, r0, k - 1), pt(y1, r1, k - 1), pt(y1, r1, k)
            m.add("slate", [a, b, c, a, c, d], shade(SLATE, 1.06 if k % 2 else .94))
    for k in range(8):  # crown of points over the middle of the sides, seen from outside and inside
        a, b = np.array(pt(91.4, 1.8, k)), np.array(pt(91.4, 1.8, k - 1))
        c = (a + b) / 2
        out = c - (C[0], 91.4, C[1])
        tip = c + out * .06 + (0, 3.6 if k % 2 else 3.9, 0)
        m.add("slate", [a, b, tip], shade(SLATE, 1.06 if k % 2 else .94))
        m.add("slate", [b, a, tip], shade(SLATE, .7))
        if not far:
            ball(m, tip + (0, .1, 0), .13, lin("#8C9094"), None, 0, 6, 4)
            for q in (a, b):
                tube(m, "trim", [q, tip], .035, lin("#8C9094"), 3, caps=False)
            if k % 2 == 0:  # small round windows
                fr = Frame((c[0], 88.6, c[2]), np.array(b) - np.array(a))
                fill(m, "trim", fr, [np.column_stack([.5 * np.cos(t := np.linspace(0, 2 * np.pi, 9)[:-1]), .62 * np.sin(t)])], .3, LEDGE)
                fill(m, "trim", fr, [np.column_stack([.3 * np.cos(t), .4 * np.sin(t)])], .33, lin("#7A2A22"))
    revolve(m, "slate", (C[0], 0, C[1]), [(1.5, 90.6), (.85, 93.6), (.36, 96.4)], 8, shade(SLATE, .9), south + 22.5, south + 382.5)
    revolve(m, "trim", (C[0], 0, C[1]), [(.4, 96.3), (.34, 97.0)], 8, COPPER)
    ball(m, (C[0], 97.5, C[1]), .62, COPPER, None, 0, 6 if far else 12, 4 if far else 8)
    f = Frame((C[0], 0, C[1]), (V[0], 0, V[1]))
    for a, b in (((0, 98), (0, 101.6)), ((-.95, 100.2), (.95, 100.2))):
        tube(m, "trim", [f(*a, 0), f(*b, 0)], .1 if far else .06, DARK, 4)
    if not far:
        tube(m, "trim", [f(-.4, 101.8, 0), f(.35, 102.0, 0)], .09, GOLD, 4)
    # clocks on the south, west and north sides; the east side has a red shutter
    for k in range(4):
        f, L = Frame.edge(K[k], K[(k + 1) % 4], 0)
        ring = lambda r, n=20: np.column_stack([L / 2 + r * np.cos(t := np.linspace(0, 2 * np.pi, n + 1)[:-1]), 72.75 + r * np.sin(t)])  # noqa: E731
        n = -.42
        g = f.at(0, 0, n)
        if k == 1:
            fill(m, "trim", g, [ring(1.35, 12)], .1, lin("#7A2A22"))
            continue
        with lit_parts(m, WARM, .7) as q:
            fill(q, "x", g, [ring(1.4, 10 if far else 20)], .06, lin("#B5B2A6"))
        fill(m, "trim", g, [ring(1.18, 10 if far else 20)], .1, DARK)
        if far:
            continue
        with lit_parts(m, WARM, 1.3) as q:
            for h in range(12):
                a = np.radians(30 * h)
                d = np.array([np.sin(a), np.cos(a)])
                s = np.array([d[1], -d[0]]) * (.05 if h % 3 else .08)
                p = [np.array([L / 2, 72.75]) + d * r + s * z for r, z in ((.82, -1), (.82, 1), (1.1, 1), (1.1, -1))]
                fill(q, "x", g, [np.array(p)], .13, GOLD)
            for a, r in ((np.radians(325), .62), (np.radians(60), .95)):  # ten to two
                d = np.array([np.sin(a), np.cos(a)])
                s = np.array([d[1], -d[0]]) * .05
                fill(q, "x", g, [np.array([np.array([L / 2, 72.75]) + v for v in (-d * .15 - s, -d * .15 + s, d * r)])], .15, GOLD)
    # four corner turrets
    for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
        q = C + a * U * (H - .15) + b * V * (H - .15)
        ang = south + 22.5
        revolve(m, "slate", (q[0], 0, q[1]), [(.25, 69.9), (1.05, 71.2), (1.05, 73.4)], 6 if far else 8, SLATE, ang, ang + 360)
        revolve(m, "trim", (q[0], 0, q[1]), [(1.2, 73.35), (1.2, 73.6)], 6 if far else 8, lin("#8A3328"), ang, ang + 360)
        revolve(m, "slate", (q[0], 0, q[1]), [(1.2, 73.6), (.55, 75.4), (.06, 78.0)], 6 if far else 8, SLATE, ang, ang + 360)
        if not far:
            tube(m, "trim", [(q[0], 77.9, q[1]), (q[0], 78.7, q[1])], .04, GOLD, 4)
            ball(m, (q[0], 78.7, q[1]), .12, GOLD, None, 0, 6, 4)
    cx.solid(Polygon(K), BASE, TOP)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    cx.m.group, cx.m.eave, cx.m.base = "kirche", 103, BASE
    church(cx, far)
    tower(cx, far)
    cx.replaced += ["DENW20AL00009SkL"]
    return cx


NOTES = {"farDistance": 320, "skyline": True}
CREDITS = """St. Lambertus, state of 2005. Own model, built in code (tools/bake/landmarks/lambertus.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/lambertus/CREDITS.txt); no photo is part of the model.
"""
