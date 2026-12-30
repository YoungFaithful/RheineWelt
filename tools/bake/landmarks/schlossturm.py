"""Schlossturm at the Burgplatz, state of 2005: a round tower of cream ashlar on three floors over a smooth foot, above it a floor
with nine sides and round corner shafts, a red sandstone lantern with pairs of arched windows and a low slate roof with a vane;
the red porch looks south-east. What is where, and from which photo: docs/dev/landmarks.md."""
import numpy as np
from city import WARM, ball, lit, lit_parts, revolve
from geom import Frame, Mesh, box, fill, flat, lin, quad, rect, shade, sweep, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

C = np.array([-6628.1, -8473.05])
C3 = (C[0], 0, C[1])
ANCHOR = (float(C[0]), 0.0, float(C[1]))
BASE, SIDES = 34.6, 9
LIGHT, OCHRE, FOOT = lin("#E2D8C0"), lin("#D8AE62"), lin("#D6C7AA")
RED_, RED2, BASALT = lin("#8B5A4B"), lin("#6E473B"), lin("#4C4643")
GREY, LEAD, SLATE = lin("#5F5C50"), lin("#777A78"), lin("#4A4D52")
IRON, PANE, DEEP = lin("#22262A"), lin("#2C353B"), lin("#17191B")
DOOR = lin("#4A443F")
FLOOD = .62  # floodlight on the walls, from below: a cream wall must stay under full white
RIVER, TOWN, PORCH = 190, -10, 70  # the two columns of cross windows and the porch: middles of sides of the upper floor
TAN = np.tan(np.radians(180 / SIDES))
APO = np.cos(np.radians(180 / SIDES))  # middle of a side / corner
R0, R1, R2, R3 = 6.86, 6.82, 6.79, 6.76  # foot and the three round floors
UP_, TOP = 6.06, 6.12  # corners of the floor with nine sides and of the lantern
HALF = 84  # half stones round the tower
RING = HALF // 2  # facets of everything round: as wide as a stone, 2 cm from the true circle


def at(a, r):
    """Point at angle a (degrees, 0 east, 90 south) and distance r."""
    return C + r * np.array([np.cos(np.radians(a)), np.sin(np.radians(a))])


def side(k, r):
    """Frame and width of one of the nine sides (corner radius r); the corners lie at 90 + 40 k degrees, the middles 20 further."""
    return Frame.edge(at(130 + 40 * k, r), at(90 + 40 * k, r), 0)


def facing(a, r, w):
    """Frame of width w that touches the round wall of radius r at angle a; t = 0 is its left end."""
    n = np.array([np.cos(np.radians(a)), np.sin(np.radians(a))])
    p = C + r * n - np.array([n[1], -n[0]]) * w / 2
    return Frame((p[0], 0, p[1]), (n[1], 0, -n[0]))


# ------------------------------------------------------------------ walls of cut stone
def without(cells, holes):
    """Rectangles (u0, u1, y0, y1, colour) less the rectangles of the openings."""
    for a, b, c, d in holes:
        out = []
        for u0, u1, y0, y1, col in cells:
            if u1 <= a or u0 >= b or y1 <= c or y0 >= d:
                out.append((u0, u1, y0, y1, col))
                continue
            if y0 < c:
                out.append((u0, u1, y0, c, col))
            if y1 > d:
                out.append((u0, u1, d, y1, col))
            lo, hi = max(y0, c), min(y1, d)
            if u0 < a:
                out.append((u0, a, lo, hi, col))
            if u1 > b:
                out.append((b, u1, lo, hi, col))
        cells = out
    return cells


def courses(y0, y1, halves, step, tone, high=.44, gap=.022, facet=0):
    """Stones and joints of a wall in running bond, `halves` half stones long, each `step` wide; gap in the unit of step.
    The joints lie flush, as cells of their own: in a real gap the game's contact shadows turn them into black dashes.
    facet: a cell breaks at every so many halves (round walls)."""
    n = max(1, int(round((y1 - y0) / high)))
    h = (y1 - y0) / n
    out, joint, lap = [], shade(LIGHT, .81), .1  # joints reach 2 mm under the stones, or single pixels of the dark inside show through
    for i in range(n):
        for a in range(-(i % 2), halves, 2):
            u, v, c = max(a, 0), min(a + 2, halves), tone(i, a // 2 % HALF, n)
            cuts = [u] + [k for k in range(u + 1, v) if facet and k % facet == 0] + [v]
            for p, q in zip(cuts, cuts[1:]):
                out.append((p * step + gap * (p == a), q * step, y0 + i * h + .024, y0 + (i + 1) * h, c))
                if p == a:
                    out.append((max(0, p * step - gap * lap), p * step + gap * (1 + lap), y0 + i * h + .024, y0 + (i + 1) * h, joint))
        for p in range(0, halves, facet or halves):
            out.append((p * step, (p + (facet or halves)) * step, y0 + i * h - .002, y0 + i * h + .026, joint))
    return out


def tone(seed):
    """Every stone a little different, the courses under a string darker from the rain."""
    q = np.random.default_rng(seed).uniform(-.03, .03, (64, HALF))
    return lambda i, s, n: shade(LIGHT, 1 + q[i % 64, s % HALF] - .05 * (i == n - 1) - .03 * (i == 0))


def lay(q, cells, P, N):
    """Cells to triangles: P(u, y) and N(u) give points and normals of the wall."""
    A = np.array([c[:4] for c in cells])
    u, y = A[:, [0, 1, 1, 0, 1, 0]].reshape(-1), A[:, [2, 2, 3, 2, 3, 3]].reshape(-1)
    col = np.repeat(np.array([c[4] for c in cells]), 6, 0).reshape(-1, 3, 3)
    q.add("x", P(u, y), col, N=N(u).reshape(-1, 3, 3))


def round_wall(q, r, y0, y1, holes, seed):
    ring = np.arange(RING + 1) * 360 / RING
    wide = 360 / RING

    def skin(rad):
        def P(u, y):  # on the chord between two points of the ring, so that all courses meet
            k = np.minimum((u // wide).astype(int), RING - 1)
            f = u / wide - k
            a, b = (np.column_stack([np.cos(np.radians(ring[i])), np.sin(np.radians(ring[i]))]) for i in (k, k + 1))
            p = C + rad * (a * (1 - f[:, None]) + b * f[:, None])
            return np.column_stack([p[:, 0], y, p[:, 1]])[turned(len(u))]
        return P
    N = lambda u: np.column_stack([np.cos(np.radians(u)), np.zeros(len(u)), np.sin(np.radians(u))])[turned(len(u))]  # noqa: E731
    lay(q, without(courses(y0, y1, HALF, 360 / HALF, tone(seed), gap=np.degrees(.022 / r), facet=2), holes), skin(r), N)


def turned(n):
    """Angles run clockwise seen from above: the corners of each triangle in the other order, so that it looks outward."""
    return (np.arange(n).reshape(-1, 3)[:, ::-1]).reshape(-1)


def hole(a, r, w, y0, y1, slack=.05):
    """Opening for a frame of width w at angle a in the round wall, as a rectangle in degrees; one that crosses 0 degrees comes as two."""
    h = np.degrees(np.arcsin((w / 2 - slack) / r))
    a %= 360
    out = [(a - h, a + h, y0 + slack, y1 - slack)]
    if a - h < 0:
        out.append((a - h + 360, 360.1, y0 + slack, y1 - slack))
    if a + h > 360:
        out.append((-.1, a + h - 360, y0 + slack, y1 - slack))
    return out


# ------------------------------------------------------------------ mouldings of the nine sides
SLACK = 0.0  # metres a profile may be off; set in build(): the far level is seen from 260 m on, where 9 cm are a third of a pixel


def plain(prof):
    """The profile with only the points that show at this level (Douglas-Peucker)."""
    if not SLACK or len(prof) < 3:
        return prof
    p = np.array(prof, float)
    d = (p[-1] - p[0]) / (np.linalg.norm(p[-1] - p[0]) or 1)
    off = np.abs((p[:, 0] - p[0, 0]) * d[1] - (p[:, 1] - p[0, 1]) * d[0])
    k = int(off.argmax())
    return [prof[0], prof[-1]] if off[k] <= SLACK else plain(prof[:k + 1])[:-1] + plain(prof[k:])


def nine(m, mat, prof, col, r):
    """Moulding round all nine sides; prof: (metres before the wall, height); r: corner radius of the wall."""
    ring = np.array([at(90 + 40 * k, r) for k in range(SIDES)])[::-1]
    sweep(m, mat, ring, plain(prof), col, crease=1)


def corner(m, mat, k, prof, col, r, w):
    """The same moulding stepping forward round the corner k, w to both sides, with closed ends."""
    prof = plain(prof)
    for which in (0, 1):
        f, L = side(k - which, r)  # side k has the corner on its right end, side k - 1 on its left
        for (n0, y0), (n1, y1) in zip(prof, prof[1:]):
            if which:
                quad(m, mat, f, (-n0 * TAN, y0, n0), (w, y0, n0), (w, y1, n1), (-n1 * TAN, y1, n1), col)
            else:
                quad(m, mat, f, (L - w, y0, n0), (L + n0 * TAN, y0, n0), (L + n1 * TAN, y1, n1), (L - w, y1, n1), col)
        t, s = (w, 1) if which else (L - w, -1)
        lo, hi = prof[0][1], prof[-1][1]
        n = max(p[0] for p in prof)
        pts = [(t, lo, 0), (t, lo, n), (t, hi, n), (t, hi, 0)]
        quad(m, mat, f, *(pts if s < 0 else pts[::-1]), col)


def shaft(m, mat, p, prof, col, seg=12):
    revolve(m, mat, (p[0], 0, p[1]), plain(prof), seg, col)


# ------------------------------------------------------------------ windows
def ring_frame(m, f, t0, t1, y0, y1, w, back, proud, col):
    """Stone frame with its inner sides."""
    for a, b, c, d, faces in ((t0, t0 + w, y0, y1, "flr"), (t1 - w, t1, y0, y1, "flr"), (t0 + w, t1 - w, y1 - w, y1, "ftd"), (t0 + w, t1 - w, y0, y0 + w, "ftd")):
        box(m, "x", f, a, b, c, d, back, proud, col, faces)
    for a, b, c, d in ((t0 + w, t1 - w, y1, y1),):
        rect(m, "x", f, a, b, c, d, proud, col)
    quad(m, "x", f, (t0, y1, back), (t0, y1, proud), (t0 + w, y1, proud), (t0 + w, y1, back), col)
    quad(m, "x", f, (t1 - w, y1, back), (t1 - w, y1, proud), (t1, y1, proud), (t1, y1, back), col)
    quad(m, "x", f, (t0, y0, back), (t1, y0, back), (t1, y0, proud), (t0, y0, proud), col)


def pane(m, f, t0, t1, y0, y1, n, on):
    P = f([t0, t1, t1, t0, t1, t0], [y0, y0, y1, y0, y1, y1], n)
    m.add("glass", P, PANE, uv=lit(6, WARM, -(.55 if on else .03)))


def cross_window(m, q, a, r, y0, on, w=2.0, h=3.3, f=None):
    """Stone cross window: frame, upright and crossbar of sandstone, four casements set back."""
    f = f or facing(a, r, w)
    y1, s, back = y0 + h, .2, -.42
    if m.far:
        box(q, "x", f, 0, w, y0, y1, -.3, .06, RED_, "flrtd")
        for t in (s, w / 2 + .07):
            pane(m, f, t, t + w / 2 - s - .07, y0 + s, y1 - s, .075, on)
        return
    ring_frame(q, f, 0, w, y0, y1, s, back, .07, RED_)
    mid, bar = w / 2, y0 + h * .56
    box(q, "x", f, mid - .08, mid + .08, y0 + s, y1 - s, back, .02, RED_, "flr")
    for t in (s, mid + .08):
        box(q, "x", f, t, t + mid - s - .08, bar, bar + .16, back, .02, RED_, "ftd")
        for c, d in ((y0 + s, bar), (bar + .16, y1 - s)):
            b = t + mid - s - .08
            pane(m, f, t, b, c, d, -.33, on)
            for p in ((t, t + .06, c, d), (b - .06, b, c, d), (t, b, c, c + .06), (t, b, d - .06, d)):
                box(m, "trim", f, *p, -.33, -.27, IRON, "f")


def slit(q, m, f, t, y0, w=.56, h=.88):
    """Small framed light with a dark louvre."""
    if m.far:
        rect(q, "x", f, t - w / 2, t + w / 2, y0, y0 + h, .03, RED_)
        return rect(m, "trim", f, t - w / 2 + .12, t + w / 2 - .12, y0 + .12, y0 + h - .12, .05, DEEP)
    ring_frame(q, f, t - w / 2, t + w / 2, y0, y0 + h, .12, -.25, .05, RED_)
    rect(m, "trim", f, t - w / 2 + .12, t + w / 2 - .12, y0 + .12, y0 + h - .12, -.2, DEEP)
    for y in np.arange(y0 + .18, y0 + h - .14, .11):
        rect(m, "trim", f, t - w / 2 + .12, t + w / 2 - .12, y, y + .045, -.17, shade(RED2, .55))


def arch(t, r, y0, spring, n):
    k = np.linspace(0, np.pi, n)
    return np.vstack([[(t - r, y0), (t + r, y0)], np.column_stack([t + r * np.cos(k), spring + r * np.sin(k)])])


def arch_mould(q, f, t, spring, r0, r1, n, cut, col, seg=9):
    """Raised band round an arch; it stops where it meets that of the neighbour (cut: least or greatest t)."""
    k = np.linspace(0, np.pi, seg + 1)
    keep = lambda p: np.array([(min(max(x, cut[0]), cut[1]), y) for x, y in p])  # noqa: E731
    a, b = (keep(np.column_stack([t + r * np.cos(k), spring + r * np.sin(k)])) for r in (r0, r1))
    for i in range(seg):
        quad(q, "x", f, (*a[i], n), (*b[i], n), (*b[i + 1], n), (*a[i + 1], n), col)
        quad(q, "x", f, (*b[i], n), (*b[i], 0), (*b[i + 1], 0), (*b[i + 1], n), col)


# ------------------------------------------------------------------ the parts
def foot_and_floors(m, q, far, holes):
    seg = 24 if far else RING
    turn = lambda prof, col, mat="x", into=q: revolve(into, mat, C3, plain(prof), seg, col)  # noqa: E731
    turn([(R0, BASE), (R0, 37.2)], FOOT)
    turn([(R0, 37.12), (R0 + .1, 37.18), (R0 + .1, 37.34), (R1, 37.46)], GREY)
    for i, (r, y0, y1) in enumerate(((R1, 37.4, 41.55), (R2, 42.0, 47.0), (R3, 47.85, 52.1))):
        if far:
            turn([(r, y0), (r, y1)], LIGHT)
        else:
            turn([(r - .5, y0), (r - .5, y1)], shade(RED2, .4))  # behind the openings
            round_wall(q, r, y0, y1, holes[i], 11 + i)
    # strings: weathered grey stone; the two upper ones over a stripe of ochre paint
    for r, y in ((R1, 41.5), (R2, 47.38)):
        turn([(r - .02, y), (r + .06, y + .05), (r + .08, y + .16), (r + .15, y + .22), (r + .17, y + .36), (r - .06, y + .52)], GREY)
    for r, y in ((R2, 47.0), (R3, 52.1)):
        turn([(r, y), (r + .012, y), (r + .012, y + .17), (r, y + .17)], OCHRE)
        turn([(r, y + .16), (r, y + .45)], LIGHT)
    turn([(R3, 52.48), (R3 + .1, 52.52), (R3 + .12, 52.66), (R3 + .24, 52.74), (R3 + .26, 52.94), (R3 + .2, 52.98)], RED_)
    turn([(R3 + .22, 52.96), (UP_ * APO - .1, 53.42)], LEAD, "trim", m)


def nine_sided_floor(m, q, far):
    lo, hi = 53.28, 57.72
    for k in range(SIDES):
        f, L = side(k, UP_)
        mid = (110 + 40 * k) % 360
        cross = mid in (RIVER % 360, TOWN % 360)
        slits = [] if cross else [(L * .5, 56.3)] + ([(L * .5, 53.75)] if mid in (30, 110) else [])
        if mid in (150, 270):
            slits[0] = (L * .64, 56.3)
        if far:
            rect(q, "x", f, 0, L, lo, hi, 0, LIGHT)
        else:
            cut = [(L / 2 - .95, L / 2 + .95, 53.95, 57.15)] if cross else [(t - .23, t + .23, y + .05, y + .83) for t, y in slits]
            lay(q, without(courses(lo, hi, 8, L / 8, tone(31 + k)), cut), lambda u, y, f=f: f(u, y, 0), lambda u, f=f: np.broadcast_to(f.n, (len(u), 3)))
            rect(q, "x", f, 0, L, lo, hi, -.5, shade(RED2, .4))
        if cross:
            cross_window(m, q, 0, 0, 53.9, mid == RIVER, h=3.3, f=f.at(L / 2 - 1.0))
        for t, y in slits:
            slit(q, m, f, t, y)
        for t in L * np.array([.25, .5, .75]) if not far else ():  # brackets under the moulding
            for w, y0, n in ((.27, 57.44, .24), (.2, 57.32, .18), (.12, 57.2, .1)):
                box(q, "x", f, t - w, t + w, y0, y0 + .15, 0, n, RED_, "flrd")
        p = at(90 + 40 * k, UP_ + .04)
        s = 5 if far else 9
        shaft(q, "x", p, [(.36, lo), (.36, lo + .28), (.32, lo + .34), (.33, lo + .44), (.24, lo + .54), (.215, 57.3)], LIGHT, s)
        shaft(q, "x", p, [(.22, 57.28), (.26, 57.34), (.24, 57.42), (.32, 57.6), (.34, 57.72)], RED_, s)
    nine(q, "x", [(0, 57.58), (.12, 57.6), (.14, 57.76), (.24, 57.84), (.24, 57.96), (0, 58.02)], RED_, UP_)
    nine(q, "x", [(.02, 58.0), (.02, 58.42)], LIGHT, UP_)
    cap = [(.05, 58.38), (.16, 58.42), (.18, 58.52), (.42, 58.62), (.45, 58.78), (.04, 58.9)]
    nine(q, "x", cap, RED_, UP_)
    if not far:
        for k in range(SIDES):
            corner(q, "x", k, [(.36, 57.7), (.36, 57.82), (.42, 57.88), (.42, 57.98), (.1, 58.04)], RED_, UP_, .3)
            corner(q, "x", k, [(.2, 58.0), (.2, 58.44)], LIGHT, UP_, .24)
            corner(q, "x", k, [(n + .16, y) for n, y in cap], RED_, UP_, .36)


def lantern(m, q, far, glow):
    y0, sill, spring, r = 58.8, 59.62, 62.18, .71
    for k in range(SIDES):
        f, L = side(k, TOP)
        mid = L / 2
        O = [arch(mid + s * .86, r, sill + .1, spring, 4 if far else 10) for s in (1, -1)]
        with lit_parts(m, WARM, .3) as w:
            fill(w, "x", f, [np.array([(0, sill), (L, sill), (L, 63.3), (0, 63.3)])] + ([] if far else O), 0, RED_)
            for s, o in zip((1, -1), O):
                t = mid + s * .86
                if far:
                    pts = f(o[:, 0], o[:, 1], .03)
                    m.add("glass", np.array([[pts[0], pts[i], pts[i + 1]] for i in range(1, len(o) - 1)]), PANE, uv=lit(3 * (len(o) - 2), WARM, -.5))
                    continue
                for a, b in zip(o, np.roll(o, -1, 0)):
                    quad(w, "x", f, (*a, 0), (*b, 0), (*b, -.42), (*a, -.42), RED2)
                g = [f(o[:, 0], o[:, 1], -.4)]
                m.add("glass", np.array([[g[0][0], g[0][i], g[0][i + 1]] for i in range(1, len(o) - 1)]), PANE, uv=lit(3 * (len(o) - 2), WARM, -.5))
                top = lambda x, t=t: spring + np.sqrt(max(r * r - (x - t) ** 2, 0))  # noqa: E731
                for x, wide in ((t - .27, .045), (t + .27, .045), (t - r + .04, .05), (t + r - .04, .05)):
                    box(m, "trim", f, x - wide / 2, x + wide / 2, sill + .1, top(x), -.4, -.33, IRON, "f")
                for y, h in ((sill + .1, .09), (sill + .78, .05), (sill + 1.42, .09), (spring - .06, .07)):
                    box(m, "trim", f, t - r, t + r, y, y + h, -.4, -.32, IRON, "f")
                cut = (0, mid) if s < 0 else (mid, L)
                arch_mould(w, f, t, spring, r, r + .15, .07, cut, RED_)
                arch_mould(w, f, t, spring, r + .13, r + .2, .11, cut, shade(RED_, 1.08))
            if not far:
                # imposts at the piers, the slender middle column with its leafy capital, the console between the arches
                for a, b in ((.18, mid - .86 - r + .03), (mid + .86 + r - .03, L - .18)):
                    box(w, "x", f, a, b, spring - .2, spring - .1, -.2, .08, RED_, "flrtd")
                    box(w, "x", f, a, b, spring - .1, spring + .02, -.2, .13, RED_, "flrtd")
                c = f(mid, 0, -.08)[[0, 2]]
                shaft(w, "x", c, [(.2, sill), (.2, sill + .12), (.17, sill + .16), (.17, sill + .22), (.125, sill + .28), (.115, 61.66), (.14, 61.7), (.12, 61.74), (.15, 61.85), (.23, 61.98)], RED_, 6)
                box(w, "x", f, mid - .21, mid + .21, 61.96, spring, -.34, .12, RED_, "flrtd")
                for a, y, h, n in ((.13, 62.92, .14, .16), (.17, 63.06, .24, .24)):
                    box(w, "x", f, mid - a, mid + a, y, y + h, 0, n, RED_, "flrd")
            if not far:
                rect(w, "x", f, .3, L - .3, 63.72, 64.2, .02, LIGHT)
                for t in np.arange(.42, L - .36, .21):
                    box(w, "x", f, t - .06, t + .06, 64.3, 64.42, 0, .2, RED_, "flrd")
        with lit_parts(m, WARM, glow) as w:  # parapet: corner blocks and one in the middle before a smooth field
            rect(w, "x", f, 0, L, y0, sill, .04, LIGHT)
            if not far:
                box(w, "x", f, mid - .22, mid + .22, y0, sill - .06, 0, .1, LIGHT, "flr")
        p = at(90 + 40 * k, TOP - .02)
        with lit_parts(m, WARM, .3) as w:
            s = 5 if far else 9
            shaft(w, "x", p, [(.31, sill), (.31, sill + .14), (.27, sill + .2), (.28, sill + .28), (.225, sill + .36), (.205, 62.86), (.23, 62.9), (.21, 62.98), (.28, 63.16), (.3, 63.26)], RED_, s)
            corner(w, "x", k, [(.2, 63.2), (.2, 63.42), (.25, 63.46), (.25, 63.66), (.18, 63.7), (.18, 64.2), (.3, 64.26), (.3, 64.4)], RED_, TOP, .27)
        if not far:
            with lit_parts(m, WARM, glow) as w:
                corner(w, "x", k, [(.27, y0), (.27, sill - .06), (.12, sill)], LIGHT, TOP, .42)
    with lit_parts(m, WARM, .3) as w:
        nine(w, "x", [(.02, sill - .06), (.16, sill - .04), (.16, sill + .06), (0, sill + .1)], RED_, TOP)
        nine(w, "x", [(0, 63.24), (.07, 63.26), (.07, 63.42), (.12, 63.46), (.12, 63.6), (.17, 63.66), (.17, 63.72), (.0, 63.74)], RED_, TOP)
        eaves = [(0, 63.7), (0, 64.24), (.08, 64.24), (.08, 64.44), (.24, 64.46), (.26, 64.54), (.62, 64.62), (.66, 64.78), (.8, 64.86)]
        nine(w, "x", eaves[1:] if far else eaves, RED_, TOP)  # thinned out, its lower end would cover the light band
        if far:
            nine(w, "x", [(.02, 63.74), (.02, 64.2)], LIGHT, TOP)


def roof(m, far):
    eave = 7.32
    ring = [(eave, 64.98), (6.3, 65.42), (4.6, 66.35), (.12, 68.9)] if not far else [(eave, 64.98), (4.9, 66.2), (.12, 68.9)]
    for k in range(SIDES):
        a, b = 90 + 40 * k, 130 + 40 * k
        for (r0, y0), (r1, y1) in zip(ring, ring[1:]):
            p = [(*at(b, r0), y0), (*at(a, r0), y0), (*at(a, r1), y1), (*at(b, r1), y1)]
            p = [(x, y, z) for x, z, y in p]
            m.add("slate", [p[0], p[1], p[2], p[0], p[2], p[3]], SLATE)
        if not far and (110 + 40 * k) % 360 in (70, 150, 230, 310):  # roof lights
            f, L = side(k, 4.35)
            s = Frame(f(L / 2, 66.42, .05), f.t)
            quad(m, "trim", s, (-.4, 0, .06), (.4, 0, .06), (.4, .4, -.66), (-.4, .4, -.66), IRON)
    nine(m, "trim", [(-1.1, 64.84), (-.02, 64.84), (0, 64.9), (.02, 64.99), (-.05, 65.02)], LEAD, eave)
    if far:
        return
    for k in range(SIDES):  # strips of lead on the hips
        for (r0, y0), (r1, y1) in zip(ring, ring[1:]):
            tube(m, "trim", [(*np.insert(at(90 + 40 * k, r0), 1, y0 + .02),), (*np.insert(at(90 + 40 * k, r1), 1, y1 + .02),)], .045, shade(LEAD, .7), 4)


def vane(m):
    """A flying figure with a trumpet, openwork, over the letters of the compass."""
    col = lin("#46534F")
    x, z = C
    tube(m, "trim", [(x, 68.7, z), (x, 71.35, z)], .035, col, 5)
    ball(m, (x, 69.02, z), .11, col, None, 0, 6, 4)
    for a in range(0, 360, 90):
        d = at(a, .52)
        tube(m, "trim", [(x, 69.3, z), (d[0], 69.3, d[1])], .016, col, 4)
        f = Frame((d[0], 69.3, d[1]), (1, 0, 0) if a % 180 else (0, 0, 1))
        rect(m, "trim", f, -.09, .09, -.1, .12, 0, col)
        rect(m, "trim", Frame(f.o, -f.t), -.09, .09, -.1, .12, 0, col)
    v = Frame((x, 69.62, z), (.8, 0, -.6))
    parts = [([(.62, .02), (.5, .3), (.2, .42), (.22, .72)], .055), ([(-.12, -.02), (.2, .05), (.42, .22), (.24, .7)], .055),  # legs
             ([(.22, .7), (.3, 1.0), (.36, 1.22)], .12), ([(.36, 1.2), (.62, 1.1), (.78, 1.32)], .04), ([(.36, 1.2), (.7, 1.22), (1.02, 1.42)], .04),
             ([(.44, 1.4), (1.5, 1.66)], .025), ([(1.42, 1.64), (1.5, 1.66), (1.6, 1.69)], .07)]
    parts += [([(.3, 1.44 - .1 * i), (-.1, 1.5 - .1 * i), (-.42, 1.42 - .08 * i), (-.66 + .1 * i, 1.46 - .1 * i)], .035) for i in range(4)]  # hair in the wind
    parts += [([(.2, .8 + .12 * i), (-.05, .76 + .14 * i)], .025) for i in range(3)]
    for path, r in parts:
        tube(m, "trim", [v(a, b, 0) for a, b in path], r, col, 5)
    ball(m, v(.42, 1.38, 0), .11, col, None, 0, 6, 4)


def fluted(q, p, y0, y1, r, col, n=12):
    """Column without a base, tapering upwards, with n flutes, and its round and square cap."""
    k = np.linspace(0, 2 * np.pi, 2 * n, endpoint=False)
    rim = np.where(np.arange(2 * n) % 2, .9, 1.0)
    ring = lambda s, y: np.column_stack([p[0] + s * rim * np.cos(k), np.full(2 * n, y), p[1] - s * rim * np.sin(k)])  # noqa: E731
    j = (np.arange(2 * n) + 1) % (2 * n)
    H = [(r, y0), (r * .97, y0 + (y1 - y0) * .4), (r * .84, y1 - .42)]
    for (s0, a), (s1, b) in zip(H, H[1:]):
        A, B = ring(s0, a), ring(s1, b)
        q.add("x", np.stack([A, A[j], B[j], A, B[j], B], 1).reshape(-1, 3, 3), col)
    shaft(q, "x", p, [(r * .86, y1 - .42), (r * .9, y1 - .36), (r * .84, y1 - .3), (r * .86, y1 - .24), (r * 1.14, y1 - .13)], col, 10)


W_, D_, BACK = 4.9, 3.0, 6.3  # porch: width, depth before the wall, where its frame stands


def porch(m, q, far):
    f = facing(PORCH, BACK, W_)
    wall, front = .45, D_ + .45
    top, cap = 36.45, 40.15
    # dark foot: two blocks with the stairs between
    for a, b in ((0, 1.55), (W_ - 1.55, W_)):
        box(m, "stone", f, a, b, BASE, top - .1, 0, front, BASALT, "flrt")
        box(m, "stone", f, a - .05, b + .05, top - .22, top, 0, front + .05, shade(BASALT, 1.15), "flrtd")
    n = 6
    rise = (top - 35.4) / n
    for i in range(n):
        box(m, "stone", f, 1.55, W_ - 1.55, BASE, 35.4 + rise * (i + 1), 0, front - .05 - .3 * i, shade(BASALT, 1.5), "ft")
    # square piers at the wall, fluted columns in pairs before them
    for t in (.42, W_ - .42):
        box(q, "x", f, t - .36, t + .36, top, cap - .3, 0, 1.15, RED_, "flr")
        box(q, "x", f, t - .42, t + .42, cap - .3, cap - .14, 0, 1.21, RED_, "flrtd")
        box(q, "x", f, t - .4, t + .4, top, top + .2, 0, 1.2, RED_, "flrt")
        box(q, "x", f, t - .44, t + .44, cap - .14, cap, 0, 1.24, RED_, "flrtd")
    for t in (.42, 1.2, W_ - 1.2, W_ - .42):
        p = f(t, 0, front - .42)[[0, 2]]
        if far:
            shaft(q, "x", p, [(.34, top), (.3, cap)], RED_, 6)
        else:
            fluted(q, p, top, cap, .34, RED_)
        box(q, "x", f, t - .385, t + .385, cap - .13, cap, front - .8, front - .035, RED_, "flrbtd")
    # beams, triglyphs, cornice; the ceiling is dark
    box(q, "x", f, .06, W_ - .06, cap, 40.62, 0, front - .06, RED_, "flr")
    rect_down(m, f, .1, W_ - .1, 0, front - .1, cap + .02, shade(RED2, .5))
    box(q, "x", f, .02, W_ - .02, 40.62, 40.72, 0, front - .02, RED_, "flrtd")
    box(q, "x", f, .08, W_ - .08, 40.72, 41.22, 0, front - .08, shade(RED_, .94), "flr")
    if not far:
        sides = ((f, W_, front - .08), (Frame(f(.08, 0, 0), f.n * 1.0), front, None), (Frame(f(W_ - .08, 0, front), -f.n), front, None))
        for g, L, d in sides:
            k = max(2, int(round(L / .82)))
            for t in np.linspace(.27, L - .27, k):
                for s in (-.13, 0, .13):
                    box(q, "x", g, t + s - .045, t + s + .045, 40.72, 41.2, (d or 0) - .02, (d or 0) + .05, RED_, "flr")
    for a, b, o in ((41.2, 41.3, .08), (41.3, 41.42, .3), (41.42, 41.56, .38)):
        box(q, "x", f, -o, W_ + o, a, b, 0, front + o, RED_, "flrtd")
    box(m, "trim", f, -.3, W_ + .3, 41.56, 41.6, 0, front + .3, LEAD, "flrt")
    for t in (.35, W_ - .35):  # blocks at the corners of the roof
        box(q, "x", f, t - .35, t + .35, 41.6, 42.15, front - .75, front, RED_, "flrbt")
        box(q, "x", f, t - .4, t + .4, 42.15, 42.27, front - .8, front + .05, RED_, "flrbtd")
    # door in deep shade, with its stone frame
    c = W_ / 2
    box(q, "x", f, c - 1.15, c + 1.15, top, 39.7, 0, wall + .22, RED2, "flrt")
    rect(q, "x", f, c - .8, c + .8, top, 39.35, wall + .24, DEEP)
    for s in (-1, 1):  # two leaves with four raised panels each; they take the light of the porch like its stone
        box(q, "x", f, c + s * .4 - .34, c + s * .4 + .34, top + .1, 38.6, wall + .2, wall + .29, DOOR, "flrt")
        for y0, y1 in ((.22, .62), (.74, 1.14), (1.26, 1.66), (1.78, 2.06)) if not far else ():
            box(q, "x", f, c + s * .4 - .23, c + s * .4 + .23, top + y0, top + y1, wall + .29, wall + .33, shade(DOOR, 1.25), "flrtd")
    rect(m, "trim", f, c - .74, c + .74, 38.72, 39.25, wall + .27, PANE)
    # the tall window over the porch: frame of pilasters, beam and hood
    y0, y1 = 42.0, 46.0
    if not far:
        ring_frame(q, f.at(0, 0, .5), c - 1.2, c + 1.2, y0, y1, .36, -.6, .1, RED_)
        rect(m, "trim", f.at(0, 0, .5), c - .84, c + .84, y0 + .36, y1 - .36, -.3, DEEP)
        g = f.at(0, 0, .5)
        for t in (c - .84, c + .05):
            pane(m, g, t + .05, t + .74, y0 + .42, y1 - 1.3, -.26, True)
            pane(m, g, t + .05, t + .74, y1 - 1.2, y1 - .42, -.26, True)
        box(q, "x", g, c - .08, c + .08, y0 + .36, y1 - .36, -.4, -.05, RED_, "flr")
        box(q, "x", g, c - .84, c + .84, y1 - 1.32, y1 - 1.16, -.4, -.06, RED_, "ftd")
    else:
        box(q, "x", f.at(0, 0, .5), c - 1.2, c + 1.2, y0, y1, -.5, .1, RED_, "flrt")
        pane(m, f.at(0, 0, .5), c - .8, c + .8, y0 + .4, y1 - .4, .12, True)
    for a, b, o, n in ((46.0, 46.12, .08, .2), (46.12, 46.5, 0, .14), (46.5, 46.62, .14, .34), (46.62, 46.74, .22, .44)):
        box(q, "x", f.at(0, 0, .5), c - 1.2 - o, c + 1.2 + o, a, b, -.5, n, RED_, "flrtd")
    return f


def rect_down(m, f, t0, t1, n0, n1, y, col):
    quad(m, "trim", f, (t0, y, n0), (t1, y, n0), (t1, y, n1), (t0, y, n1), col)


LEDGES = (37.46, 42.02, 47.9, 53.45, 58.9)  # upper edges of the strings: rain splashes up from them …
EDGES = (37.15, 41.5, 47.0, 52.1, 57.3, 63.7)  # … and runs down below the next ones
SILLS = ((RIVER, 42.0, 1.0), (RIVER, 47.86, 1.0), (RIVER, 53.9, 1.0), (TOWN, 42.0, 1.0), (TOWN, 47.86, 1.0), (TOWN, 53.9, 1.0),
         (187, 39.2, .3), (102, 37.75, .3), (-16, 39.0, .3), (107, 43.9, .3), (28, 43.6, .3), (28, 45.9, .3), (107, 49.9, .3), (28, 49.7, .3))


def weather(m, far):
    """How much dirt rain leaves at every corner of the lit walls, written into the code of the light (city.lit: 7.2 to 7.9): above the
    ledges, below the strings and sills, more on the side of the river, from where the rain comes. Upper faces are black with soot."""
    parts = m.b[(m.group, "glass")]
    for i, (P, N, uv, col, a) in enumerate(parts):
        wall = (uv[..., 0] == WARM) & (uv[..., 1] >= 0)
        if not wall.any():
            continue
        y, d = P[..., 1], P[..., [0, 2]] - C
        turn = np.degrees(np.arctan2(d[..., 1], d[..., 0]))
        rain = .5 + .5 * np.cos(np.radians(turn - RIVER))
        if far:  # one face per storey: its corners cannot carry what lies between them
            w = .22 + .2 * rain
        else:
            up = max_of([np.exp(-(y - h) / .45) * (y > h - .1) for h in LEDGES])
            down = max_of([np.exp(-(h - y) / 1.0) * (y < h + .1) for h in EDGES])
            sill = max_of([np.exp(-(h - y) / .9) * (y < h + .05) * (np.abs((turn - t + 180) % 360 - 180) < np.degrees(half / R2) + 2) for t, h, half in SILLS])
            w = .1 + .25 * rain + .5 * up + .35 * down * (.5 + .5 * rain) + .45 * sill + .3 * (y < 37.2)
        uv = uv.copy()
        uv[..., 0] = np.where(wall, 7.2 + .7 * np.clip(w, 0, 1), uv[..., 0])
        soot = (N[..., 1] > .6) & wall
        parts[i] = (P, N, uv, np.where(soot[..., None], col * .42, col), a)


def max_of(parts):
    return np.max(np.stack(parts), 0)


def build(far, ground, lod):
    global SLACK
    SLACK = .09 if far else .01
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "turm", 73, BASE
    glow = lambda y: FLOOD * (.3 + .7 * np.exp(-np.maximum(np.mod(np.asarray(y) - 35, 18.1), 0) / 8))  # noqa: E731
    cross = [(1, RIVER, 42.0, True), (1, TOWN, 42.0, False), (2, RIVER, 47.86, False), (2, TOWN, 47.86, True)]
    small = [(0, 187, 39.2), (0, 102, 37.75), (0, -16, 39.0), (1, 107, 43.9), (1, 28, 43.6), (1, 28, 45.9), (2, 107, 49.9), (2, 28, 49.7)]
    radius = (R1, R2, R3)
    holes = [[], [], []]
    for i, a, y, _ in cross:
        holes[i] += hole(a, radius[i], 2.0, y, y + 3.3)
    for i, a, y in small:
        holes[i] += hole(a, radius[i], .56, y, y + .88)
    holes[1] += hole(PORCH, R2, 2.4, 42.0, 46.7, .1)
    with lit_parts(m, WARM, glow) as q:
        foot_and_floors(m, q, far, holes)
        nine_sided_floor(m, q, far)
    with lit_parts(m, WARM, .3) as q:
        for i, a, y, on in cross:
            cross_window(m, q, a, radius[i], y, on)
        for i, a, y in small:
            slit(q, m, facing(a, radius[i], .56), .28, y)
        f = porch(m, q, far)
    lantern(m, None, far, glow)
    weather(m, far)
    roof(m, far)
    if not far:
        vane(m)
    cx.solid(Point(C).buffer(6.9, 6), 35.0, 64.7)
    cx.solid(Polygon([f(a, 0, b)[[0, 2]] for a, b in ((0, 0), (W_, 0), (W_, D_ + .45), (0, D_ + .45))]), 35.0, 41.6)
    cx.replaced += ["DENW20AL00009Syi"]
    return cx


NOTES = {"farDistance": 260, "skyline": True}
CREDITS = """Schlossturm, state of 2005. Own model, built in code (tools/bake/landmarks/schlossturm.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons, category "Schlossturm (Düsseldorf)"; no photo is part of the model.
"""
_ = Mesh, flat
