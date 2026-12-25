"""GAP 15 at the Graf-Adolf-Platz (2005): glass tower of 90 m on a plan of two shifted lens halves, the old white office house of the
1920s beside it, and the steel louvre roof that spans both and the lane between them."""
import numpy as np
from city import WARM, WHITE, lit, panes, post
from geom import Frame, box, fill, flat, lin, rect, rings_of, shade, skirt
from schloss import Ctx
from shapely.geometry import Point, Polygon

ANCHOR = (-6296.0, 0.0, -7580.0)
TOWER = [(-6327.7, -7558.4), (-6328.0, -7557.1), (-6328.0, -7555.8), (-6327.6, -7554.5), (-6326.8, -7553.3), (-6325.5, -7552.2), (-6323.5, -7551.1), (-6318.3, -7549.7),
         (-6310.7, -7549.0), (-6301.5, -7549.1), (-6292.7, -7550.0), (-6285.3, -7551.5), (-6279.1, -7553.2), (-6272.6, -7555.5), (-6274.7, -7561.0), (-6277.2, -7560.0),
         (-6277.7, -7561.5), (-6270.3, -7564.4), (-6266.7, -7566.4), (-6264.1, -7568.2), (-6262.5, -7569.8), (-6261.0, -7572.0), (-6260.6, -7573.3), (-6260.7, -7574.8),
         (-6261.1, -7576.0), (-6261.8, -7577.1), (-6264.8, -7579.1), (-6269.1, -7580.5), (-6274.4, -7581.3), (-6284.1, -7581.5), (-6290.6, -7581.1), (-6297.0, -7580.2),
         (-6304.2, -7578.7), (-6310.2, -7577.0), (-6316.1, -7574.9), (-6314.0, -7569.4), (-6311.5, -7570.4), (-6311.0, -7568.9), (-6317.8, -7566.3), (-6321.5, -7564.3), (-6325.6, -7561.3)]
NOTCH = [(-6276.0, -7560.6), (-6312.4, -7569.6)]  # stairs behind glass, lit at night
HOUSE = [(-6332.5, -7592.7), (-6261.7, -7589.3), (-6261.0, -7606.4), (-6331.7, -7609.8)]
ROOF = [(-6338.9, -7576.3), (-6337.4, -7613.5), (-6255.2, -7609.8), (-6256.9, -7572.6)]
BASE, TOP, ROW = 36.2, 126.7, 3.6
STEEL, FRAME, PLASTER, PLASTER2, PANE, DARK = lin("#C9CFD0"), lin("#A9B6B9"), lin("#D9D6CC"), lin("#BDBAB0"), lin("#3A4850"), lin("#23282B")
TINTS = [lin(c) for c in ("#566D78", "#4E6570", "#5E7580", "#4A606B", "#677E88")]


def curtain(m, ring, y0, y1, row, wide, rng, tints, frame, far, on=.3, power=(.3, 1.0), bar=.22, notch=()):
    """Curtain wall round a closed ring of plan points (facets), one row of panes a floor, with light floor bands and thin uprights."""
    n = int(round((y1 - y0) / row))
    Y = np.linspace(y0, y1, n + 1)
    for a, b in zip(ring, np.roll(ring, -1, 0)):
        f, L = Frame.edge(a, b, 0)
        if L < .05:
            continue
        c = (np.array(a) + b) / 2
        stair = any(np.hypot(*(c - q)) < 2.2 for q in notch)
        k = max(1, int(round(L / wide)))
        for i in range(n):
            panes(m, a, b, Y[i], Y[i + 1], 0, 4.5 if far else wide, rng, tints, .9 if stair else on, (.8, 1.3) if stair else power, WARM if stair else WHITE)
            if not far:
                rect(m, "trim", f, 0, L, Y[i] - bar / 2, Y[i] + bar / 2, .06, frame)
        if not far:
            for t in np.linspace(0, L, k + 1)[:-1]:
                rect(m, "trim", f, t - .035, t + .035, y0, y1, .05, frame)


def house(m, rng, far):
    """Plastered house: arched ground floor, tall windows with pediments, third floor, ledge and attic floor."""
    p = Polygon(HOUSE)
    for r in rings_of(p):
        for a, b in zip(r, np.roll(r, -1, 0)):
            f, L = Frame.edge(a, b, 0)
            rect(m, "render", f, 0, L, BASE, 53.0, 0, PLASTER)
            k = int(round(L / 3.0))
            for i in range(k):
                t = L * (i + .5) / k
                for y0, y1, w in ((37.6, 40.4, 1.5), (42.6, 45.0, 1.2), (46.6, 48.7, 1.2), (50.7, 52.0, 1.1)):
                    if not far:
                        rect(m, "trim", f, t - w / 2 - .16, t + w / 2 + .16, y0 - .16, y1 + .16, .03, shade(PLASTER, 1.07))
                    e = rng.uniform(.4, 1.0) if rng.random() < .3 else .03
                    x = (t - w / 2, t + w / 2)
                    m.add("glass", f([x[0], x[1], x[1], x[0], x[1], x[0]], [y0, y0, y1, y0, y1, y1], .05), PANE, uv=lit(6, WARM, -e))
                    if not far:
                        rect(m, "trim", f, t - .04, t + .04, y0, y1, .08, shade(PLASTER, 1.07))
                        rect(m, "trim", f, x[0], x[1], y1 - .75, y1 - .68, .08, shade(PLASTER, 1.07))
                if not far:
                    fill(m, "trim", f, [np.array([(t - .95, 45.35), (t + .95, 45.35), (t, 46.0)])], .1, shade(PLASTER, 1.05))
            for y, h, d in ((41.3, .35, .18), (49.4, .45, .4), (52.7, .5, .5)):
                box(m, "render", f, -d, L + d, y, y + h, 0, d, PLASTER2, "ftd")
    flat(m, "slate", p, 53.05, lin("#8C8F8E"))
    q = p.buffer(-1.8, join_style=2)
    r = rings_of(q)[0]
    curtain(m, r, 53.0, 56.6, 3.6, 2.4, rng, TINTS, STEEL, far, .4)
    flat(m, "slate", q, 56.6, lin("#8C8F8E"))


def canopy(m, far):
    """Louvres on slim beams, open to the sky, cut out round the tower."""
    P, T = np.array(ROOF), Polygon(TOWER).buffer(.6)
    f, L = Frame.edge(P[1], P[2], 0)  # along the north edge, n points south
    f = Frame(f.o, f.t)
    s = 1.0 if f.n[2] > 0 else -1.0
    W = 37.2
    at = lambda t, w: Point(f(t, 0, s * w)[[0, 2]])  # noqa: E731

    def bars(ts, u0, u1, along, y0, y1, w):
        from shapely.geometry import LineString
        for v in ts:
            line = LineString([at(u0, v), at(u1, v)] if along else [at(v, u0), at(v, u1)]).difference(T)
            for g in getattr(line, "geoms", [line]):
                if g.length < 1:
                    continue
                a, b = np.array(g.coords)[[0, -1]]
                fr, l = Frame.edge(a, b, 0)
                box(m, "trim", fr, 0, l, y0, y1, -w / 2, w / 2, STEEL, "fb" if far else "fbtdlr")
    if far:
        flat(m, "trim", Polygon(ROOF).difference(T), 60.6, shade(STEEL, .8))
        flat(m, "trim", Polygon(ROOF).difference(T), 60.3, shade(STEEL, .5), up=False)
        return
    bars(np.arange(.6, W, 1.15), 0, L, True, 60.4, 60.75, .1)
    bars(np.linspace(.15, L - .15, 11), 0, W, False, 59.9, 60.5, .2)
    bars((.1, W - .1), 0, L, True, 60.2, 60.9, .22)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "gap", 130, 37.0
    rng = np.random.default_rng(2005)
    tower = Polygon(TOWER)
    ring = rings_of(tower)[0]
    curtain(m, ring, BASE + .4, TOP, ROW, 1.35, rng, TINTS, FRAME, far, notch=NOTCH)
    flat(m, "slate", tower, 125.6 if not far else TOP, lin("#6F7477"))
    if not far:
        skirt(m, "trim", tower.buffer(-.25), TOP, 125.6, shade(FRAME, .7))
        core = Polygon([(-6308, -7570.5), (-6286.6, -7574.6), (-6280.8, -7560), (-6301.5, -7556.8)])
        skirt(m, "trim", core, 125.6, 128.4, shade(FRAME, .8))
        flat(m, "slate", core, 128.4, lin("#777C7E"))
        flat(m, "trim", tower.buffer(.05).difference(tower.buffer(-.25)), TOP, FRAME)
    house(m, rng, far)
    canopy(m, far)
    # glazed bridge from the house to the tower, first and second floor
    f, L = Frame.edge((-6283.8, -7589.9), (-6283.9, -7581.2), 0)
    n = 5.4 if f.n[0] > 0 else -5.4
    for a, b in (((-6283.8, -7590.3), (-6283.9, -7581.3)), ((-6278.5, -7581.3), (-6278.3, -7590.2))):
        for p, q in ((a, b), (b, a)):
            panes(m, p, q, 41.5, 46.4, 0, 1.8, rng, TINTS, .7, (.4, .9))
    deck = Polygon([(-6283.9, -7590.2), (-6283.95, -7581.2), (-6278.45, -7581.2), (-6278.3, -7590.1)])
    flat(m, "trim", deck, 46.45, STEEL)
    flat(m, "trim", deck, 41.4, shade(STEEL, .6), up=False)
    _ = f, L, n
    if not far:
        for x, z in ((-6258.0, -7608.6), (-6258.8, -7589.0), (-6259.4, -7583.6), (-6274.0, -7585.4), (-6296.0, -7586.2), (-6316.0, -7586.6), (-6336.0, -7587.6), (-6336.6, -7578.0)):
            post(m, x, z, BASE, 60.0, .5, STEEL, 8)
            cx.solid(Point(x, z).buffer(.25, 1), BASE, 60, top=False)
    cx.solid(tower, BASE, TOP)
    cx.solid(Polygon(HOUSE), BASE, 56.6)
    cx.replaced += ["DENW20AL00009TeB", "DENW20AL00009TeD", "DENW20AL0000xazr"]
    return cx


_ = DARK
NOTES = {"farDistance": 300, "skyline": True}
CREDITS = """Office tower GAP 15 with the old office house, state of 2005. Own model, built in code (tools/bake/landmarks/gap15.py).
Plan and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/gap15/CREDITS.txt); no photo is part of the model. Company signs are left out.
"""
