"""Rheinturm (1979 to 1982), state of 2005: concrete shaft with the light clock, bowl, glass head, two aerial platforms, mast
with the red and white aerial of autumn 2004 (240.5 m). Foot: sunken yard, ring gallery, bridge with the stair to the door.
Plan and heights from the state's building model, terrain and surface model; profile, divisions and colours from the photos."""
import numpy as np
from city import BLUE, RED, WARM, WHITE, ball, clock_lamp, disc, lit, post, revolve, smooth_profile, spot
from geom import Frame, box, flat, lin, quad, shade, tube
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon

ANCHOR = np.array([-7317.65, 0.0, -7443.75])
G = 34.7  # yard at the foot, metres above sea level; all heights below are above it
C = np.array([ANCHOR[0], G, ANCHOR[2]])
LOD2 = {}
CONCRETE, WARMGREY, ALU, SOFFIT = lin("#A99C88"), lin("#8E857A"), lin("#B9B6B0"), lin("#8A7B69")
PANEL, DARK, STEEL, WHITEP, REDP = lin("#7F807B"), lin("#1A1C1E"), lin("#A7AAAD"), lin("#E4E4DF"), lin("#C23A22")
GLASS = lin("#24494F")
DECK, DOOR = 4.15, -17.2  # gallery level; direction of the entrance (degrees, anticlockwise from east)
CLOCK = 48.0  # the light clock looks to the old town
SHAFT = [(8.7, 8.7), (8.2, 25), (7.4, 50), (6.63, 75), (5.85, 100), (5.07, 125), (4.42, 146), (4.3, 151), (4.85, 154.5), (6.1, 157.5), (7.5, 160), (9.6, 163.2), (11.3, 166.4)]  # 17.4 m across above the foot, 8.6 m at 150 m


def flood(h, _a=0):
    """Light of the lamps at the foot on the concrete: strong below, a second set lights the bowl; little between, where the lamps of the clock are read."""
    share = np.interp(h, (12, 30, 60, 90, 130, 146, 156), (1, .62, .34, .26, .26, .5, 1))
    return share * (.5 * np.exp(-max(h - 10, 0) / 40) + 0.13 + 0.17 * np.clip((h - 135) / 18, 0, 1))


def shaft(m, far):
    rng = np.random.default_rng(1982)
    prof = smooth_profile(SHAFT, 26 if far else 2.45)
    if far:
        prof = [p for p in smooth_profile(SHAFT, 1.2) if any(abs(p[1] - h) < .61 for h in (8.7, 30, 60, 90, 120, 148, 153, 156, 159.5, 166.4))]
        return revolve(m, "glass", C, prof, 14, CONCRETE, hue=WHITE, power=flood)
    seg = 60
    tone = 1 + rng.normal(0, .028, (len(prof), seg)) + rng.normal(0, .035, (len(prof), 1))  # one shade per lift of the formwork
    for i, (r, h) in enumerate(prof):
        if h > 154:
            tone[i, ::2] *= .90  # the boards of the bowl
            tone[i] *= 1 - .1 * rng.random(seg) ** 3
    revolve(m, "glass", C, prof, seg, lambda i, j, h: shade(CONCRETE, tone[i, j]), hue=WHITE, power=flood)
    for r, h in prof[1:-1]:  # joints between the lifts
        w = .035
        slope = (np.interp(h + .1, [p[1] for p in prof], [p[0] for p in prof]) - np.interp(h - .1, [p[1] for p in prof], [p[0] for p in prof])) / .2
        revolve(m, "glass", C, [(r + .012 - slope * w, h - w), (r + .012 + slope * w, h + w)], seg, shade(CONCRETE, .62), hue=WHITE, power=flood)
    revolve(m, "glass", C, [(11.3, 166.4), (11.37, 166.55), (11.15, 166.6)], seg, shade(CONCRETE, .9), hue=WHITE, power=.6)


def radius(h):
    from scipy.interpolate import PchipInterpolator
    r, y = np.array(SHAFT).T
    f = PchipInterpolator(y, r)
    return float(f(h)), float(f(h, 1))


def clock(m, far):
    """62 portholes in one line, 11 to 56 are the clock: units and tens of seconds, minutes, hours from the foot upward, one dark one
    between units and tens, two and a ring of red lamps between the groups. Every lens has its number, the game lights it (light-clock.ts)."""
    for i in range(62):
        y = 13 + 2.45 * i
        r, k = radius(y)
        if far:
            if 11 <= i <= 56:
                clock_lamp(m, spot(C, r + .5, CLOCK, y), 1.0, 0, shade(CONCRETE, .8), i, 6, k)
            continue
        f = spot(C, r + (.14 if y > 152 else .02), CLOCK, y)
        disc(m, f, .46, .02, shade(CONCRETE, .55), WHITE, flood(y), 12, k)
        clock_lamp(m, f, .36, .05, lin("#4A4F55"), i, 12, k)
    for y in (79.45, 118.65):  # obstruction lights all round
        r, k = radius(y)
        for a in range(0, 360, 45):
            disc(m, spot(C, r + (.5 if far else .03), CLOCK + a, y), .75 if far else .3, 0, CONCRETE if far else lin("#8C3B30"), RED, 7.9, 6 if far else 8, k)
    if not far:
        for a in (DOOR, DOOR + 60, DOOR + 120, DOOR + 180, DOOR + 240, DOOR + 300):  # openings of the bowl
            for y in (157.6, 161.4):
                r, k = radius(y)
                disc(m, spot(C, r + .2, a, y), .62, 0, DARK, WHITE, 0, 14, k)


def head(m, far):
    seg = 24 if far else 60
    gb, gt, rb, rt = 167.7, 180.1, 12.4, 17.6  # glass skin: lower and upper edge
    R = lambda f: rb + (rt - rb) * f  # noqa: E731
    Y = lambda f: gb + (gt - gb) * f  # noqa: E731
    # dark gap under the glass with its columns, blue at night
    revolve(m, "glass", C, [(10.95, 166.4), (10.5, 167.6)], seg // 2, DARK, hue=BLUE, power=1.6)
    revolve(m, "glass", C, [(10.5, 167.62), (12.4, 167.6)], seg // 2, shade(SOFFIT, .5), hue=BLUE, power=1.6)
    if far:
        revolve(m, "glass", C, [(rb, gb), (rt, gt)], seg, GLASS, hue=WARM, power=lambda h, a: -2.4 - 1.2 * np.sin(a * .29))
        for f in (0, .53):
            revolve(m, "trim", C, [(R(f) + .06, Y(f) - .3), (R(f) + .2, Y(f) + .3)], seg, shade(ALU, .7))
    else:
        for i in range(24):
            f = spot(C, 11.2, i * 15 + 7.5, 0)
            tube(m, "trim", [f(0, 166.5, 0), f(0, 167.7, .45)], .13, shade(ALU, .8), 6, caps=False)
        rng = np.random.default_rng(172)
        rows = (0, .075, .425, .56, .915, 1)  # sill, lounge, floor band, restaurant, head strip
        for k, (f0, f1) in enumerate(zip(rows, rows[1:])):
            room = k in (1, 3)
            glow = rng.uniform(1.5, 4.8, seg) if room else rng.uniform(.4, .9, seg)
            tint = [shade(GLASS if room else lin("#5B6B70"), v) for v in rng.uniform(.75, 1.25, seg)]
            for j in range(seg):
                revolve(m, "glass", C, [(R(f0), Y(f0)), (R(f1), Y(f1))], 1, tint[j], j * 6, j * 6 + 6, WARM, -glow[j], flat=True)
        for j in range(seg):  # bars
            f = spot(C, 1 / np.cos(np.radians(3)), j * 6, 0)
            a, b = R(0) / np.cos(np.radians(3)) - 1, R(1) / np.cos(np.radians(3)) - 1
            for (t0, n0), (t1, n1) in (((-.07, .1), (.07, .1)), ((.07, .1), (.07, -.05)), ((-.07, -.05), (-.07, .1))):
                quad(m, "trim", f, (t0, gb, a + n0), (t1, gb, a + n1), (t1, gt, b + n1), (t0, gt, b + n0), ALU)
        for f, w in zip(rows, (.1, .05, .06, .06, .05, .05)):
            s = (rt - rb) / (gt - gb)
            revolve(m, "trim", C, [(R(f) - w * s - .02, Y(f) - w), (R(f) - w * s + .09, Y(f) - w), (R(f) + w * s + .09, Y(f) + w), (R(f) + w * s - .02, Y(f) + w)], seg, ALU, flat=True)
        g = spot(C, 0, -40, 0)  # rail of the cleaning cradle
        for t in (-.35, .35):
            tube(m, "trim", [g(t, gb - .8, rb + .15), g(t, gt + .5, rt + .75)], .09, shade(STEEL, .45), 4)
        box(m, "trim", g, -.9, .9, gt + .2, gt + 1.1, rt - .6, rt + .9, shade(STEEL, .8), "flrbtd")
    revolve(m, "trim", C, [(rt + .02, gt), (rt + .16, gt + .1), (rt + .16, gt + .5), (rt - .1, gt + .55), (9.0, gt + .75)], seg, WHITEP, flat=not far)
    # drums and platforms
    for y0, y1, r0, r1 in ((180.6, 186.6, 9.55, 9.0), (188.5, 193.9, 4.5, 4.2)):
        revolve(m, "glass", C, [(r0, y0), (r1, y1)], 16 if far else 40, WARMGREY, hue=BLUE, power=.8)
        if not far:
            for a in range(0, 360, 45):
                f = spot(C, (r0 + r1) / 2 + .05, a + 20, y0 + 3.4)
                disc(m, f, .52, 0, shade(ALU, .7), BLUE, 1.0, 14)
                disc(m, f, .42, .03, lin("#3A4247"), WARM, 1.6, 14)
            for a in range(0, 360, 15):
                f = spot(C, 0, a, 0)
                quad(m, "trim", f, (-.05, y0, r0 + .05), (.05, y0, r0 + .05), (.05, y1, r1 + .05), (-.05, y1, r1 + .05), shade(WARMGREY, .45))
    n = 24 if far else 72
    for yt, r, inner, yi, glow in ((188.45, 15.25, 9.0, 186.5, 1.2), (195.6, 13.25, 4.2, 193.8, 1.2)):
        low = yt - .75
        ribs = (lambda i, j, h, q=shade(SOFFIT, .55): shade(SOFFIT, .8) if j % 3 == 0 else SOFFIT) if not far else SOFFIT
        prof = [(inner, yi), (r * .72, yi + .25), (r - .15, low)]
        revolve(m, "glass", C, prof if not far else [prof[0], prof[-1]], n, ribs, hue=BLUE, power=glow)
        revolve(m, "glass", C, [(r - .15, low), (r, low + .08), (r, yt - .1), (r - .1, yt)], n, lin("#AFA694"), hue=BLUE, power=.8)
        flat(m, "stone", Point(C[0], C[2]).buffer(r - .1, 6 if far else 18), C[1] + yt, lin("#A39F96"))
    if far:
        return
    for a in range(0, 360, 5):  # joints of the soffits
        f = spot(C, 0, a, 0)
        for yt, r, inner, yi in ((188.45, 15.25, 9.0, 186.5), (195.6, 13.25, 4.2, 193.8)):
            p = [f(-.035, yi - .012, inner), f(-.035, yi + .238, r * .72), f(.035, yi + .238, r * .72), f(.035, yi - .012, inner)]
            q = [f(-.035, yi + .238, r * .72), f(-.035, yt - .765, r - .15), f(.035, yt - .765, r - .15), f(.035, yi + .238, r * .72)]
            for v in (p, q):
                m.add("trim", [v[0], v[1], v[2], v[0], v[2], v[3]], shade(SOFFIT, .3))


def aerials(m):
    """What stands on the platforms in 2005: dishes, two old horn aerials, panels, rods, red lamps."""
    rng = np.random.default_rng(2005)
    for i in range(20):
        up = i % 2
        y, r = ((195.6, 12.1) if up else (188.45, 14.0))
        a = i * 18 + rng.uniform(-6, 6)
        f = spot(C, r, a, y)
        h = rng.uniform(2.0, 4.2)
        tube(m, "trim", [f(0, 0, 0), f(0, h, 0)], .07, shade(STEEL, .55), 5)
        kind = i % 5
        if kind in (0, 3) and not up:
            d = rng.uniform(.5, 1.05)
            for n0, n1, r0, r1 in ((.15, .3, d * .6, d), (.3, .75, d, d)):
                k = np.linspace(0, 2 * np.pi, 13)
                P = [f(np.cos(k) * q, h * .62 + np.sin(k) * q, n) for q, n in ((r0, n0), (r1, n1))]
                m.add("trim", np.stack([P[0][:-1], P[0][1:], P[1][1:], P[0][:-1], P[1][1:], P[1][:-1]], 1).reshape(-1, 3, 3), WHITEP, crease=50)
            disc(m, f.at(0, h * .62, .75), d, 0, WHITEP, None, 0, 12)
        elif kind in (1, 2, 4):
            box(m, "trim", f, -.17, .17, h - 1.9, h, .08, .28, WHITEP, "flrbtd")
    for a in (20.0, 200.0):  # horn aerials
        for y, r in ((188.45, 12.8), (180.7, 14.9)):
            f = spot(C, r, a, y)
            p = [(-.45, .1), (.45, .1), (1.35, 2.9), (0, 3.25), (-1.35, 2.9)]
            pts = np.array(p)
            fr = [f(pts[:, 0], pts[:, 1], .9)[list(i)] for i in ((0, 1, 2), (0, 2, 3), (0, 3, 4))]
            m.add("trim", fr, lin("#CFCFC8"))
            for u, v in zip(p, p[1:] + p[:1]):
                quad(m, "trim", f, (*v, .9), (*u, .9), (u[0] * .3, u[1] * .6, -.5), (v[0] * .3, v[1] * .6, -.5), lin("#A9AAA5"))


def mast(m, far):
    seg = 8 if far else 24
    white = lambda h, a=0: .5  # noqa: E731
    revolve(m, "glass", C, [(2.7, 195.6), (1.8, 214.6)], seg, WARMGREY, hue=WHITE, power=white)
    bands = [((1.8, 214.6), (.75, 218.2), REDP), ((.75, 218.2), (.72, 222.8), REDP), ((.72, 222.8), (.7, 231.7), WHITEP), ((.7, 231.7), (.68, 240.0), REDP)]
    for p, q, c in bands:
        revolve(m, "glass", C, [p, q], seg if far else 16, c, hue=WHITE, power=.8)
    revolve(m, "trim", C, [(.68, 240.0), (.01, 240.15)], 8, REDP)
    if far:
        return ball(m, (C[0], C[1] + 240.2, C[2]), .9, REDP, RED, 7.9, 6, 2)
    for h in np.arange(198, 213, 1.55):  # rung holes
        for a in range(0, 360, 60):
            r = 2.7 - .9 * (h - 195.6) / 19
            disc(m, spot(C, r + .02, a + 10, h), .13, 0, shade(WARMGREY, .3), WHITE, 0, 6)
    for a in (0, 120, 240):
        f = spot(C, 0, a, 0)
        tube(m, "trim", [f(0, 239.6, .68), f(0, 240.1, 1.25), f(0, 240.9, 1.25)], .04, REDP, 4)
    k = np.linspace(0, 2 * np.pi, 17)
    for y in (240.1, 240.9):
        tube(m, "trim", np.column_stack([C[0] + 1.25 * np.cos(k), np.full(17, C[1] + y), C[2] + 1.25 * np.sin(k)]), .04, REDP, 4)
    ball(m, (C[0], C[1] + 240.45, C[2]), .3, REDP, RED, 7.9)
    for a in range(0, 360, 120):
        f = spot(C, 14.9, a + 30, 188.5)
        ball(m, f(0, .7, 0), .3, REDP, RED, 7.9, 8, 4)


def lamp(m, p, h=2.45):
    """Globe lamp of the foot."""
    post(m, p[0], p[2], p[1], p[1] + h, .09, STEEL, 6)
    ball(m, (p[0], p[1] + h + .24, p[2]), .27, lin("#D9DEDC"), WHITE, 6.0, 8, 4)


def foot(cx, far):
    m = cx.m
    seg = 20 if far else 72
    # skirt round the shaft
    revolve(m, "glass", C, [(11.5, -1.0), (11.5, DECK - .1), (8.8, 8.7), (8.65, 8.75)], seg, PANEL, hue=WHITE, power=lambda h, a: .9 if h > 4 else .15, flat=True)
    if not far:
        for j in range(24):
            f = spot(C, 0, j * 15 + 7.5, 0)
            quad(m, "trim", f, (-.03, DECK, 11.5), (.03, DECK, 11.5), (.03, 8.7, 8.85), (-.03, 8.7, 8.85), shade(PANEL, .4))
    # ring gallery: from the bridge round by north and west to the south
    a0, a1 = DOOR + 4, 258.0
    n = 16 if far else 92
    revolve(m, "stone", C, [(18.7, -1.0), (18.7, .55)], n, shade(PANEL, .8), a0, a1)
    revolve(m, "glass", C, [(18.72, .55), (18.72, 2.95)], n, lin("#2B2E2C"), a0, a1, WARM, (lambda h, a: -2.5) if far else (lambda h, a: -2.0 - 1.2 * np.sin(a * .7)))
    revolve(m, "trim", C, [(18.7, 2.95), (19.75, 2.9), (19.1, DECK + .32), (18.85, DECK + .32), (18.85, DECK)], n, PANEL, a0, a1)
    ring = lambda r0, r1, u, v, k: Polygon([(C[0] + r * np.cos(np.radians(a)), C[2] - r * np.sin(np.radians(a))) for r, A in ((r0, np.linspace(u, v, k)), (r1, np.linspace(v, u, k))) for a in A])  # noqa: E731
    walk = ring(11.0, 18.9, a0 - 2, a1, 10 if far else 60)
    flat(m, "stone", walk, G + DECK, lin("#8F8B84"))
    for a, s in ((a1, 1), (a0, -1)):  # ends of the gallery
        f = spot(C, 0, a, 0)
        v = [f(0, -1, 11.4), f(0, -1, 18.8), f(0, DECK + .1, 18.8), f(0, DECK + .1, 11.4)]
        v = v if s > 0 else v[::-1]
        m.add("stone", [v[0], v[2], v[1], v[0], v[3], v[2]], shade(PANEL, .85))
        m.add("stone", [v[0], v[1], v[2], v[0], v[2], v[3]], shade(PANEL, .85))
    cx.solid(ring(11.0, 19.3, a0 - 2, a1, 40), G - 1, G + DECK)
    cx.solid(ring(19.0, 19.35, a0 + 6, a1, 40), G + DECK - .1, G + DECK + 1.0)
    cx.solid(Point(C[0], C[2]).buffer(11.2, 8), G - 1, G + DECK + 1)
    cx.solid(Point(C[0], C[2]).buffer(9.2, 8), G + DECK, G + 14)
    # bridge and stair; frame: t to the right as seen from outside, n outward along the axis
    f = spot(C, 0, DOOR, 0)
    w, n0, n1, n2 = 2.75, 10.8, 23.6, 29.6  # half width; door, head of the stair, foot of the stair
    plaza = float(cx.ground(*f(0, 0, n2 + .3)[[0, 2]])) - G
    box(m, "stone", f, -w, w, DECK - .6, DECK, n0, n1, lin("#8F8B84"), "tdlr")
    steps, fall = 13, DECK - plaza
    landing = 1.3
    run = (n2 - n1 - landing) / steps
    n, y = n1, DECK
    line = [(n1, DECK)]
    for i in range(steps):
        if i == 6:
            n += landing
            line.append((n, y))
        y2 = y - fall / steps
        if not far:
            q = f.at(0, 0, 0)
            box(m, "stone", q, -w - .25 * (n - n1) / 6, w + .25 * (n - n1) / 6, y2 - .5, y, n - run - (landing if i == 6 else 0) - .02, n, lin("#8B8882"), "ft")
        n, y = n + run, y2
        if i in (5, steps - 1):
            line.append((n, y))
    if far:
        quad(m, "stone", f, (-w, plaza, n2), (w, plaza, n2), (w, DECK, n1), (-w, DECK, n1), lin("#8B8882"))
    for s in (-1, 1):  # side walls with rail and globe lamps
        top = [(n0 + 1.5, DECK + .45), (n1 - .6, DECK + .95), *[(a, b + .75) for a, b in line[1:]]]
        for (a, b), (c, d) in zip(top, top[1:]):
            u0, u1 = s * w, s * (w + .35)
            low = lambda q: max(-1.0, plaza - .6) if q > n1 else DECK - .75  # noqa: E731
            t0, t1 = min(u0, u1), max(u0, u1)
            for v in ([(t1, low(a), a), (t1, b, a), (t1, d, c), (t1, low(c), c)], [(t0, low(a), a), (t0, low(c), c), (t0, d, c), (t0, b, a)], [(t0, b, a), (t0, d, c), (t1, d, c), (t1, b, a)]):
                P = [f(*q) for q in v]
                nrm = np.cross(P[1] - P[0], P[2] - P[0])
                want = f.t if v[0][0] == t1 and v[1][0] == t1 and v[2][0] == t1 else (-f.t if v[2][0] == t0 and v[3][0] == t0 and v[1][0] == t0 else np.array([0, 1.0, 0]))
                if nrm @ want < 0:
                    P = P[::-1]
                m.add("stone", [P[0], P[1], P[2], P[0], P[2], P[3]], PANEL)
        a, b = top[-1]
        quad(m, "stone", f, (min(s * w, s * (w + .35)), plaza - .6, a), (max(s * w, s * (w + .35)), plaza - .6, a), (max(s * w, s * (w + .35)), b, a), (min(s * w, s * (w + .35)), b, a), PANEL)
        if not far:
            tube(m, "trim", [f(s * (w + .17), b + .28, a) for a, b in top], .07, STEEL, 8)
            for (a, b) in [top[1], top[2], top[3], *[(q, DECK + .5 + .45 * (q - 12.3) / 10.7) for q in (13.5, 16.5, 19.5)]]:
                lamp(m, f(s * (w + .17), b, a))
        line_ = LineString([f(s * (w + .17), 0, q)[[0, 2]] for q in (n0, n1)])
        cx.solid(line_.buffer(.2, cap_style=2), G + DECK - 1, G + DECK + .95)
        slope = LineString([f(s * (w + .3), 0, q)[[0, 2]] for q in (n1, n2)])
        cx.solid(slope.buffer(.2, cap_style=2), G - .5, G + DECK - .2)
    cx.solid(Polygon([f(t, 0, q)[[0, 2]] for t, q in ((-w, n0), (w, n0), (w, n1), (-w, n1))]), G - 1, G + DECK)
    v = [f(-w, plaza - .02, n2), f(w, plaza - .02, n2), f(w, DECK, n1), f(-w, DECK, n1)]
    cx.col.append(np.array([[v[0], v[1], v[2]], [v[0], v[2], v[3]]]))  # the stair as a ramp
    # door: blue arch in the skirt
    r = 1.05
    k = np.linspace(0, np.pi, 5 if far else 13)
    arch = np.vstack([[(r, 0)], np.column_stack([r * np.cos(k), 1.75 + r * np.sin(k)]), [(-r, 0)]])
    d = f.at(0, DECK, 12.0)
    pts = np.array(arch)
    mid = np.array([0, 1.2])
    P = d(pts[:, 0], pts[:, 1], -.25)
    cxy = d(*mid, -.25)
    m.add("glass", np.stack([np.broadcast_to(cxy, P[:-1].shape), P[:-1], P[1:]], 1), lin("#1E2427"), uv=lit((len(P) - 1) * 3, WARM, -7.0))
    blue = lin("#3F66B4")
    out = np.vstack([[(r + .28, 0)], np.column_stack([(r + .28) * np.cos(k), 1.75 + (r + .28) * np.sin(k)]), [(-r - .28, 0)]])
    F = lambda q, n: d(q[:, 0], q[:, 1], n)  # noqa: E731
    for A, B in ((F(out, 0), F(arch, 0)), (F(arch, 0), F(arch, -.3)), (F(out, -3.2), F(out, 0))):
        m.add("trim", np.stack([A[:-1], A[1:], B[1:], A[:-1], B[1:], B[:-1]], 1).reshape(-1, 3, 3), blue, crease=30)
    if far:
        return
    # rail and lamps on the gallery's edge
    A = np.linspace(a0 + 6, a1, 60)
    tube(m, "trim", [spot(C, 19.0, a, DECK + .62)(0, 0, 0) for a in A], .06, STEEL, 6)
    for a in np.linspace(a0 + 8, a1 - 1, 27):
        q = spot(C, 19.0, a, DECK + .3)
        post(m, *q.o[[0, 2]], q.o[1], q.o[1] + .34, .07, STEEL, 4)
    for a in np.linspace(a0 + 10, a1 - 4, 18):
        lamp(m, spot(C, 19.0, a, DECK + .3).o)
    for a in range(20, 250, 15):  # window posts under the gallery
        g = spot(C, 18.72, a, 0)
        box(m, "trim", g, -.06, .06, .5, 2.95, 0, .08, shade(STEEL, .5), "flr")
    for a in (70, 100):
        g = spot(C, 13.2, a, DECK)
        post(m, *g.o[[0, 2]], g.o[1], g.o[1] + 3.2, .55, STEEL, 12)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "tower", G + 240, G
    shaft(m, far)
    clock(m, far)
    head(m, far)
    mast(m, far)
    if not far:
        aerials(m)
    foot(cx, far)
    cx.replaced += ["DENW20AL0000NSvR", "DENW20AL0000YmJu"]
    return cx


NOTES = {"farDistance": 650, "skyline": True}
CREDITS = """Rheinturm, state of 2005. Own model, built in code (tools/bake/landmarks/rheinturm.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/rheinturm/CREDITS.txt); no photo is part of the model.
"""
