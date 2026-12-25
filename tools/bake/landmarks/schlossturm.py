"""Schlossturm at the Burgplatz, state of 2005: round tower of light ashlar on three floors, above it a floor with nine sides, a red
sandstone loggia with pairs of arched windows and a low slate roof with a weather vane; red porch towards the square."""
import numpy as np
from city import WARM, ball, lit, lit_parts, post, revolve
from geom import Frame, box, fill, lin, quad, rect, tube
from schloss import Ctx
from shapely.geometry import Point, Polygon

C = np.array([-6628.1, -8473.05])
ANCHOR = (float(C[0]), 0.0, float(C[1]))
BASE, SIDES = 35.0, 9
LIGHT, LINE, RED_, RED2, DARK, SLATE = lin("#E2D8C0"), lin("#B9AD93"), lin("#8A4A3A"), lin("#74392D"), lin("#6B665A"), lin("#4A4D52")
GLASS_ = lin("#39454B")
FLOOD = 1.5  # floodlight on the walls, from below


def at(a, r):
    """Point at angle a (degrees, 0 east, 90 south) and distance r."""
    return C + r * np.array([np.cos(np.radians(a)), np.sin(np.radians(a))])


def side(k, r):
    """Frame and width of one of the nine sides; the corners lie at 90 + 40 k degrees."""
    return Frame.edge(at(130 + 40 * k, r), at(90 + 40 * k, r), 0)


def arch(w, y0, y1, t, n=8):
    a = np.linspace(0, np.pi, n)
    return np.vstack([[(t - w / 2, y0), (t + w / 2, y0)], np.column_stack([t + w / 2 * np.cos(a), y1 - w / 2 + w / 2 * np.sin(a)])])


def cross_window(m, f, t, y0, w, h, on):
    """Stone cross window with its frame."""
    box(m, "stone", f, t - w / 2 - .22, t + w / 2 + .22, y0 - .25, y0 + h + .25, -.4, .1, RED_, "flrtd")
    P = f([t - w / 2, t + w / 2, t + w / 2, t - w / 2, t + w / 2, t - w / 2], [y0, y0, y0 + h, y0, y0 + h, y0 + h], .12)
    m.add("glass", P, GLASS_, uv=lit(6, WARM, -(.9 if on else .04)))
    rect(m, "stone", f, t - .09, t + .09, y0, y0 + h, .16, RED_)
    rect(m, "stone", f, t - w / 2, t + w / 2, y0 + h * .58, y0 + h * .58 + .16, .16, RED_)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "turm", 73, BASE
    c3 = (C[0], 0, C[1])
    seg = 18 if far else 54
    glow = lambda y: FLOOD * (.25 + .75 * np.exp(-np.maximum(np.mod(np.asarray(y) - 35, 18.1), 0) / 7))  # noqa: E731
    # round floors
    with lit_parts(m, WARM, glow) as q:
        for a, b in (((6.95, BASE), (6.9, 37.2)), ((6.78, 37.2), (6.72, 41.6)), ((6.7, 41.9), (6.62, 47.2)), ((6.6, 47.5), (6.52, 52.7))):
            n = 1 if far else 3
            for i in range(n):
                p = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in (i / n, (i + 1) / n)]
                revolve(q, "x", c3, p, seg, LIGHT)
        for r, y in ((6.78, 41.6), (6.68, 47.2)):
            revolve(q, "x", c3, [(r - .06, y - .1), (r + .14, y), (r + .14, y + .22), (r - .1, y + .34)], seg, DARK)
        revolve(q, "x", c3, [(6.5, 52.5), (6.85, 52.8), (6.85, 53.1), (6.2, 53.45)], seg, RED_)
    if not far:
        for y0, y1, r in ((37.2, 41.6, 6.77), (41.9, 47.2, 6.7), (47.5, 52.5, 6.6)):
            for y in np.arange(y0 + .55, y1 - .2, .55):
                revolve(m, "trim", c3, [(r, y), (r, y + .025)], 36, LINE)
    # the floor with nine sides and the loggia above
    for k in range(SIDES):
        f, L = side(k, 6.5)
        with lit_parts(m, WARM, glow) as q:
            rect(q, "x", f, 0, L, 53.1, 58.4, 0, LIGHT)
            rect(q, "x", f, 0, L, 59.25, 60.05, .02, LIGHT)
        box(m, "stone", f, -.05, L + .05, 58.35, 58.75, 0, .22, RED_, "ftd")
        box(m, "stone", f, -.08, L + .08, 58.95, 59.25, 0, .3, RED_, "ftd")
        rect(m, "stone", f, 0, L, 58.75, 58.95, .02, RED2)
        # loggia: wall with two arches
        O = [arch(1.28, 60.2, 63.1, L / 2 - s * .82, 4 if far else 8) for s in (1, -1)]
        with lit_parts(m, WARM, .45) as q:
            fill(q, "x", f, [np.array([(0, 60.05), (L, 60.05), (L, 63.5), (0, 63.5)])] + ([] if far else O), 0, RED_)
        for o in O:
            g = f.at(0, 0, .03 if far else -.32)
            mid = o.mean(0)
            T = np.array([[mid, p, r] for p, r in zip(o, np.roll(o, -1, 0))]).reshape(-1, 2)
            m.add("glass", g(T[:, 0], T[:, 1], 0), GLASS_, uv=lit(len(T), WARM, -.75))
            if not far:
                for p, r in zip(o, np.roll(o, -1, 0)):
                    quad(m, "stone", f, (*p, 0), (*r, 0), (*r, -.32), (*p, -.32), RED2)
                for y in (61.1, 62.0):
                    rect(m, "trim", f, mid[0] - .64, mid[0] + .64, y, y + .07, -.28, SLATE)
                rect(m, "trim", f, mid[0] - .035, mid[0] + .035, 60.2, 63.05, -.27, SLATE)
        if not far:
            post(m, *f(L / 2, 0, .12)[[0, 2]], 60.2, 62.4, .24, RED2, 6)
            for t in np.arange(.55, L - .3, .72):  # small consoles below the frieze
                box(m, "stone", f, t - .1, t + .1, 58.05, 58.4, 0, .18, RED_, "flrd")
        rect(m, "render", f, 0, L, 63.75, 64.35, .02, LIGHT)
        box(m, "stone", f, -.05, L + .05, 63.5, 63.75, 0, .15, RED_, "ftd")
        box(m, "stone", f, -.12, L + .12, 64.35, 64.75, 0, .42, RED2, "ftd")
        p = at(90 + 40 * k, 6.52)
        if not far:
            with lit_parts(m, WARM, glow) as q:
                post(q, *p, 53.2, 58.2, .5, LIGHT, 8)
        post(m, *p, 60.05, 64.35, .5, RED_, 4 if far else 8)
        # roof
        a, b = at(130 + 40 * k, 7.25), at(90 + 40 * k, 7.25)
        m.add("slate", [(a[0], 64.75, a[1]), (b[0], 64.75, b[1]), (C[0], 68.75, C[1])], SLATE)
        a2, b2 = at(130 + 40 * k, 6.5), at(90 + 40 * k, 6.5)
        m.add("trim", [(b[0], 64.74, b[1]), (a[0], 64.74, a[1]), (a2[0], 64.6, a2[1]), (b[0], 64.74, b[1]), (a2[0], 64.6, a2[1]), (b2[0], 64.6, b2[1])], RED2)
    if not far:
        # windows of the round floors: towards the Rhine, upstream and the old town
        for i, y in enumerate((42.9, 48.4, 54.2)):
            for j, a in enumerate((-145, -65, 170)):
                if i == 2:
                    k = int(round((a - 110) / 40)) % 9
                    f, L = side(k, 6.5)
                    cross_window(m, f, L / 2, y, 1.35, 2.6, j == 0)
                else:
                    e = 10
                    f, L = Frame.edge(at(a + e, 6.72), at(a - e, 6.72), 0)
                    cross_window(m, f, L / 2, y, 1.45, 2.7, (i + j) % 3 == 0)
        for a, y in ((20, 45.0), (35, 50.6), (130, 45.4), (120, 50.0), (-20, 39.2), (150, 38.8), (-110, 38.8)):
            f, L = Frame.edge(at(a + 4, 6.78), at(a - 4, 6.78), 0)
            box(m, "stone", f, L / 2 - .34, L / 2 + .34, y, y + .85, -.3, .08, RED_, "flrtd")
            rect(m, "stone", f, L / 2 - .2, L / 2 + .2, y + .14, y + .71, .1, lin("#22262A"))
    # porch
    f, L = Frame.edge(at(90 + 22, 6.4), at(90 - 22, 6.4), 0)
    box(m, "stone", f, .1, L - .1, BASE, 35.75, 0, 3.0, RED2, "flrt")
    box(m, "stone", f, 0, L, 40.1, 41.4, 0, 2.95, RED_, "flrtd")
    box(m, "stone", f, -.15, L + .15, 41.15, 41.45, 0, 3.1, RED2, "flrt")
    for t in (.4, 1.35, L - 1.35, L - .4):
        x = f(t, 0, 2.55)
        post(m, x[0], x[2], 35.75, 40.1, .55, RED_, 4 if far else 10)
    with lit_parts(m, WARM, .5) as q:
        rect(q, "x", f, L / 2 - .95, L / 2 + .95, 35.75, 39.2, .75, lin("#3B2A22"))
    if not far:
        for t in np.linspace(.1, L - .1, 15):
            box(m, "stone", f, t - .09, t + .09, 41.45, 42.15, 2.7, 2.9, RED_, "flrb")
        box(m, "stone", f, 0, L, 42.15, 42.35, 2.62, 2.98, RED2, "flrbt")
        cross_window(m, f.at(0, 0, .62), L / 2, 42.6, 1.7, 3.1, True)
        # weather vane: a figure blowing a trumpet
        tube(m, "trim", [(C[0], 68.6, C[1]), (C[0], 70.6, C[1])], .06, lin("#3A4A44"), 5)
        v = Frame((C[0], 70.4, C[1]), (.8, 0, -.6))
        for path, r in (([(0, 0), (.1, .55), (.05, 1.0)], .16), ([(0, .05), (-.45, -.25), (-.8, 0)], .1), ([(.05, .95), (.55, .85), (1.35, 1.15)], .06), ([(.1, .1), (.5, -.2)], .09)):
            tube(m, "trim", [v(a, b, 0) for a, b in path], r, lin("#3A4A44"), 5)
        ball(m, v(.05, 1.25, 0), .18, lin("#3A4A44"), None, 0, 6, 4)
    cx.solid(Point(C).buffer(6.9, 6), BASE, 64.7)
    cx.solid(Polygon([f(a, 0, b)[[0, 2]] for a, b in ((.1, 0), (L - .1, 0), (L - .1, 2.95), (.1, 2.95))]), BASE, 41.4)
    cx.replaced += ["DENW20AL00009Syi"]
    return cx


NOTES = {"farDistance": 260, "skyline": True}
CREDITS = """Schlossturm, state of 2005. Own model, built in code (tools/bake/landmarks/schlossturm.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/schlossturm/CREDITS.txt); no photo is part of the model.
"""
