"""Triton fountain at the north end of the Königsallee canal (1902), state of 2005 in winter (the water is off): the triton on his fish in
front of a rocky bank, a round balcony over it, two wall fountains with their shells in the corners, stone balustrades to the street."""
import numpy as np
from city import WARM, lit_parts, revolve
from geom import Clay, Frame, box, flat, lin, rect, shade, skirt, tube
from schloss import Ctx
from shapely.geometry import LineString, Point, Polygon, box as sbox

ANCHOR = (-6089.8, 0.0, -8234.0)
WATER, STREET = 33.6, 36.35
STONE, DARK, ROCK, IRON = lin("#978E7E"), lin("#7C7568"), lin("#77736B"), lin("#26292A")
FIGURE, WET = lin("#6A675E"), 34.15  # the group stands on the water level of the terrain model
MID = np.array([-6089.8, -8240.2])  # middle of the balcony
R = 4.4


def clay(m, f, c, y, step, col):
    P, N, soft = c.mesh(step)
    N = N[..., 0, None] * f.t + N[..., 1, None] * np.array([0, 1.0, 0]) + N[..., 2, None] * f.n
    m.add("trim", f(P[..., 0], P[..., 1] + y, P[..., 2]), soft[..., None] * np.array(col), N=N)


def rock(m, rng, x, y, z, r):
    from scipy.spatial import ConvexHull
    p = rng.normal(size=(12, 3))
    p = p / np.linalg.norm(p, axis=1)[:, None] * r * rng.uniform(.75, 1.1, (12, 1)) * (1.15, .8, 1.0)
    h = ConvexHull(p)
    t = p[h.simplices]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    s = np.einsum("ij,ij->i", n, t.mean(1)) < 0
    t[s] = t[s][:, ::-1]
    m.add("stone", t + (x, y, z), shade(ROCK, rng.uniform(.8, 1.15)))


def balustrade(m, a, b, far, solid=False):
    f, L = Frame.edge(a, b, 0)
    lo, hi = STREET, STREET + 1.0
    box(m, "stone", f, 0, L, WATER - .6, lo + .22, -.2, .2, DARK, "flrbt")
    box(m, "stone", f, 0, L, hi - .16, hi, -.24, .24, STONE, "flrbtd")
    if solid or far:
        return box(m, "stone", f, 0, L, lo + .2, hi - .16, -.15, .15, STONE, "flrb")
    n = max(2, int(L / .32))
    for i in range(n):
        x, _, z = f((i + .5) * L / n, 0, 0)
        revolve(m, "trim", (x, lo + .22, z), [(.09, 0), (.06, .08), (.11, .24), (.05, .48), (.09, .62)], 6, STONE)


def putti(m, f, y, step, side):
    c = Clay(.05)
    p = lambda x, h, z: np.array([x * side, h, z], float)  # noqa: E731
    c.limb(p(-.8, .12, 0), p(.8, .12, 0), .22, .22).ball(p(0, .15, .2), .35)
    c.limb(p(-.55, .3, 0), p(.1, .55, 0), .24, .2)  # fish
    c.limb(p(-.55, .3, 0), p(-.7, 1.0, 0), .2, .12).limb(p(-.7, 1.0, 0), p(-.35, 1.7, 0), .12, .05)
    for s in (.0, .5):
        c.limb(p(s - .1, .5, .15), p(s + .05, 1.1, .1), .17, .16).ball(p(s + .1, 1.4, .1), .15)
        c.limb(p(s + .05, 1.05, .2), p(s - .35, .75, .3), .07, .05).limb(p(s - .1, .5, .2), p(s + .25, .2, .4), .1, .06)
    clay(m, f, c, y, step, STONE)


def corner(cx, at, out, side, far):
    """Wall fountain in a corner of the basin; out: direction to the water."""
    m = cx.m
    out = np.array(out, float) / np.hypot(*out)
    f = Frame((at[0], 0, at[1]), (-out[1] * -1, 0, -out[0]))  # n points to the water
    f = Frame((at[0], 0, at[1]), np.cross([0, 1.0, 0], [out[0], 0, out[1]]))
    with lit_parts(m, WARM, .25) as q:
        box(q, "x", f, -1.15, 1.15, STREET, 38.7, -.6, .5, STONE, "flrb")
    box(m, "stone", f, -1.35, 1.35, WATER - .5, STREET + .1, -.7, .7, DARK, "flrbt")
    box(m, "stone", f, -1.4, 1.4, 38.7, 39.0, -.8, .75, STONE, "flrbtd")
    rect(m, "stone", f, -.5, .5, 36.7, 38.4, .52, shade(STONE, 1.1))
    if not far:
        clay(m, f, Clay(.06).ball((0, 38.0, .55), (.33, .38, .2)).ball((0, 37.75, .72), .13).limb((-.22, 38.1, .7), (.22, 38.1, .7), .07), 0, .08, STONE)
        for s in (-1, 1):
            tube(m, "stone", f([s * 1.2, s * 1.7, s * 2.1], [38.2, 37.5, 37.45], 0), .22, STONE, 6)
    putti(m, f, 38.95, .2 if far else .11, side)
    k = np.radians(np.linspace(0, 180, 9 if far else 19))
    for r0, r1, y0, y1, c in ((.3, 1.75, 34.9, 35.7, STONE), (.3, 1.6, 35.05, 35.75, shade(DARK, .7))):  # the shell, outside and inside
        wave = np.where(np.arange(len(k)) % 2, 1.0, .9)
        a = f(r0 * np.cos(k), y0, .5 + r0 * np.sin(k))
        b = f(r1 * wave * np.cos(k), y1 + .08 * (wave - .95), .5 + r1 * wave * np.sin(k))
        T = np.stack([a[:-1], a[1:], b[1:], a[:-1], b[1:], b[:-1]], 1).reshape(-1, 3, 3)
        m.add("trim", T if c is not STONE else T[:, ::-1], c)
    cx.solid(Polygon([f(t, 0, n)[[0, 2]] for t, n in ((-1.35, -.7), (1.35, -.7), (1.35, .7), (-1.35, .7))]), WATER - .5, 39, top=False)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "triton", 41, WATER
    rng = np.random.default_rng(1902)
    nw, ne = np.array([-6103.6, -8239.2]), np.array([-6076.0, -8237.9])
    corner(cx, nw, (1, 1), 1, far)
    corner(cx, ne, (-1, 1), -1, far)
    a, b = MID + (-4.6, .1), MID + (4.6, .35)
    walls = [((-6105.2, -8228.0), (-6105.0, -8237.4), False), ((-6102.0, -8240.5), (-6097.6, -8240.3), False), ((-6097.6, -8240.3), a, True),
             (b, (-6081.4, -8239.7), True), ((-6081.4, -8239.7), (-6077.4, -8239.4), False), ((-6074.5, -8236.4), (-6073.8, -8223.0), False)]
    for p, q, solid in walls:
        balustrade(m, p, q, far, solid)
        cx.solid(LineString([p, q]).buffer(.24, cap_style=2), WATER, STREET + 1.0, top=False)
        for x, z in (p, q):
            box(m, "stone", Frame((x, 0, z), (1, 0, 0)), -.4, .4, WATER - .5, STREET + 1.1, -.4, .4, STONE, "flrbt")
    if not far:  # stone bowls on the posts beside the corner fountains
        for x, z in ((-6097.6, -8240.3), (-6081.4, -8239.7)):
            revolve(m, "trim", (x, STREET + 1.1, z), [(.2, 0), (.16, .18), (.5, .5), (.52, .72), (.4, .72)], 10, STONE)
    disc = Point(MID).buffer(R, 8 if not far else 4).intersection(sbox(-6100, MID[1] - .2, -6080, -8230))
    skirt(m, "stone", disc, WATER - .5, STREET - .1, ROCK)
    skirt(m, "stone", disc.buffer(.15), STREET - .1, STREET + .12, STONE)
    flat(m, "stone", disc.buffer(.15), STREET + .12, STONE)
    cx.solid(disc, WATER, STREET + .12)
    k = np.radians(np.linspace(0, 180, 9 if far else 17))
    rail = MID + np.column_stack([(R - .2) * np.cos(k), (R - .2) * np.sin(k)])
    for y in ((37.3,) if far else (36.75, 37.05, 37.35)):
        tube(m, "trim", [(x, y, z) for x, z in rail], .03, IRON, 4)
    for x, z in rail[::2]:
        tube(m, "trim", [(x, STREET, z), (x, 37.45, z)], .035, IRON, 4)
    band = LineString(rail).buffer(.08)
    cx.solid(band, STREET, 37.4, top=False)
    for _ in range(20 if far else 74):  # the rocky bank below the balcony
        g = np.radians(rng.uniform(8, 172))
        d = rng.uniform(0, 1)
        rr = R + .3 + d * 3.2 * np.sin(g)
        s = rng.uniform(.45, 1.0) * (1.4 if far else 1)
        rock(m, rng, MID[0] + rr * np.cos(g), WATER + .5 + (1 - d) * rng.uniform(.3, 2.0), MID[1] + rr * np.sin(g), s)
    for x0 in (-6101.8, -6078.2):
        for _ in range(5 if far else 14):
            rock(m, rng, x0 + rng.uniform(-1.6, 1.6), WATER + rng.uniform(.4, 1.2), -8236.6 + rng.uniform(-.8, 1.6), rng.uniform(.35, .8))
    # the triton; x of the figure runs from the bank out over the water
    f = Frame((-6089.7, 0, -8231.6), (.12, 0, 1))
    c = Clay(.07)
    p = lambda x, y, z=0.0: np.array([x, y, z], float)  # noqa: E731
    c.limb(p(-3.0, 1.0), p(.5, 1.0), .75, 1.05).limb(p(.5, 1.0), p(2.6, 1.0), 1.05, 1.15).ball(p(3.0, 1.15), 1.2)
    c.limb(p(3.2, 1.75), p(4.5, 1.75), .6, .42).limb(p(3.2, .45), p(4.5, .2), .6, .4)  # jaws
    for s in (-1, 1):
        c.ball(p(3.1, 1.75, s * .95), .3).limb(p(1.7, .7, s * 1.0), p(.6, .3, s * 2.1), .3, .1)
    c.limb(p(-2.4, 1.4), p(-3.1, 2.9), .75, .5).limb(p(-3.1, 2.9), p(-2.6, 4.3), .5, .28).limb(p(-2.6, 4.3), p(-2.0, 5.5), .28, .12)  # the raised tail
    c.limb(p(-2.7, 4.2), p(-3.6, 4.6), .18, .08)
    c.limb(p(2.3, 2.1), p(2.5, 3.0), .42, .4).limb(p(2.5, 3.0), p(2.75, 3.6), .42, .5).limb(p(2.75, 3.7), p(2.95, 4.15), .19, .16).ball(p(3.05, 4.45), (.28, .34, .25))
    c.ball(p(2.88, 4.6), .27)  # hair
    for s in (-1, 1):
        c.limb(p(2.75, 3.75, s * .55), p(3.2, 2.95, s * .95), .19, .14).limb(p(3.2, 2.95, s * .95), p(3.9, 2.15, s * .4), .14, .1)
        c.limb(p(2.3, 2.2, s * .5), p(3.2, 1.9, s * 1.45), .4, .28).limb(p(3.2, 1.9, s * 1.45), p(3.9, .6, s * 1.75), .27, .18).limb(p(3.9, .6, s * 1.75), p(5.0, .45, s * 2.0), .2, .08)
    c.limb(p(-.9, 2.35, .2), p(.1, 2.3, .25), .33, .3).ball(p(.55, 2.6, .3), .3)  # the child on the fish
    c.limb(p(.1, 2.3, .5), p(.9, 1.95, .7), .13, .09).limb(p(-.9, 2.4, .3), p(-1.4, 2.9, .5), .19, .12).limb(p(-.9, 2.4, .0), p(-1.6, 2.5, -.2), .19, .1)
    clay(m, f, c, WET, .36 if far else .17, FIGURE)
    clay(m, f, Clay(.05).ball((4.15, .95, 0), (.62, .4, .5)), WET, .2, (.012, .012, .011))
    cx.solid(Polygon([f(t, 0, n)[[0, 2]] for t, n in ((-3.4, -1.3), (4.4, -1.3), (4.4, 1.3), (-3.4, 1.3))]), WATER, WET + 2.2)
    cx.replaced += ["DENW20AL00011pOm", "DENW20AL00011pNh"]  # the old balustrades as slabs
    cx.notes = {"clears": {"points": ["n679757995"], "barriers": [[-6101.0, -8242.6], [-6075.5, -8242.6], [-6075.5, -8239.0], [-6101.0, -8239.0]]}}
    return cx


NOTES = {"farDistance": 120}
CREDITS = """Triton fountain at the Königsallee, state of 2005. Own model, built in code (tools/bake/landmarks/triton.py).
Plan and heights: terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Figures and stone work after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/triton/CREDITS.txt); no photo is part of the model.
"""
