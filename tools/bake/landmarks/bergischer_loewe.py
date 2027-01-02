"""Bergischer Löwe at the south end of the Königsallee moat: a lion on a block of red granite, looking south to the Graf-Adolf-Straße.

The lion follows the one that Johannes Knubel (1877-1949) carved in wood for this place in 1915: level back, straight legs side by side, open
mouth, a mane of pointed locks, the tail down to the ground with its end curled up. Proportions from the photo of the finished figure by
Julius Söhn in "Rhein und Düssel" no. 1, 1 January 1916 (public domain, Wikimedia Commons). It is on purpose NOT a likeness of the bronze that
stands there today (Philipp Harth, 1963, a striding lion; in copyright until the end of 2038).

Three things are today's and not Knubel's: the plain block (3 x 0.92 x 1.35 m, as the city's collection gives it), about the size of the figure, and
the look of green bronze. Left out: the block with an inscription that stood between the legs, and the nails. The far side, the front and the
back are assumed, because the photo shows one side only."""
import numpy as np
from geom import Clay, Frame, box, lin, shade
from schloss import Ctx
from scipy.interpolate import CubicSpline
from shapely.geometry import box as sbox

ANCHOR = (-6120.4, 0.0, -7623.3)  # middle of the block, from the state's building model
F = Frame(ANCHOR, (1, 0, 0))  # t to the east, n to the south: the way the lion looks
GRANITE, FOOTING = lin("#5E3F37"), lin("#8E6C64")
BRONZE, SOOT = lin("#62786F"), lin("#333D3A")
LONG, WIDE, HIGH = 3.0, .92, 1.35
SLAB = .05
SHIFT = .12  # puts the figure in the middle of the block


P = lambda s, y, f: np.array([s, y, f], float)  # noqa: E731  s to the side, y up from the bronze slab, f forward


def body():
    """About 1.85 m to the top of the head, 2.6 m from the nose to the tail."""
    c = Clay(.03)
    c.limb(P(0, .98, .6), P(0, .965, 0), .285, .262).limb(P(0, .965, 0), P(0, .95, -.6), .262, .275)
    c.ball(P(0, 1.02, .67), (.25, .39, .26)).limb(P(0, 1.1, .62), P(0, 1.5, .73), .285, .2)  # chest, neck
    for s in (-1, 1):
        c.ball(P(s * .19, .98, .62), (.13, .27, .19)).limb(P(s * .19, .8, .63), P(s * .18, .42, .67), .125, .088).limb(P(s * .18, .42, .67), P(s * .18, .1, .65), .088, .078)
        c.ball(P(s * .17, .84, -.6), (.14, .31, .25)).limb(P(s * .19, .68, -.66), P(s * .2, .43, -.98), .15, .078).limb(P(s * .2, .43, -.98), P(s * .2, .1, -1.0), .075, .068)
        c.ball(P(s * .2, .45, -1.02), (.05, .06, .05))  # heel
        for (x, f) in ((.18, .71), (.2, -.92)):  # paws with four toes
            c.ball(P(s * x, .07, f), (.1, .07, .13))
            for t in (-.07, -.024, .024, .07):
                c.ball(P(s * x + t, .045, f + .115 - 4 * t * t), (.028, .042, .05))
    way = CubicSpline(range(9), [(1.1, -.78), (1.0, -.92), (.8, -1.04), (.5, -1.13), (.26, -1.19), (.12, -1.28), (.1, -1.37), (.18, -1.43), (.28, -1.4)])(np.linspace(0, 8, 25))
    for (y0, f0), (y1, f1) in zip(way, way[1:]):
        c.limb(P(0, y0, f0), P(0, y1, f1), .034, .034)
    c.limb(P(0, .28, -1.4), P(0, .33, -1.33), .055, .02)
    ribs = [[skin(c, P(0, y, f - .1 * (y - .95)), P(s, 0, 0)) - P(s * .002, 0, 0) for y in (1.04, .95, .86)] for s in (-1, 1) for f in np.linspace(.12, -.3, 6)]
    for a, b, d in ribs:
        c.limb(a, b, .006, .012).limb(b, d, .012, .006)
    return c


def skin(c, o, e):
    """The point where a ray from o along e leaves the soft surface of c (the field of Clay.mesh)."""
    q = o + np.linspace(0, .8, 400)[:, None] * e
    acc = np.zeros(len(q))
    for a, b, r0, r1, _ in c.parts:
        if b is None:
            d = (np.linalg.norm((q - a) / r0, axis=1) - 1) * r0.min()
        else:
            t = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
            d = np.linalg.norm(q - a - t[:, None] * (b - a), axis=1) - (r0 + (r1 - r0) * t)
        acc += np.exp(-np.clip(d / c.k, -30, 30))
    return q[np.nonzero(acc > 1)[0][-1]]


def mane(trunk):
    """Single pointed locks from the ears to the shoulders; the throat stays smooth, as on the photo."""
    c = Clay(.005)
    neck = Clay(trunk.k)
    neck.parts = [*trunk.parts, *Clay().ball(P(0, 1.67, .8), (.14, .15, .17)).parts]  # with the back of the head
    axis = lambda y: P(0, y, np.interp(y, (1.0, 1.1, 1.5, 1.75), (.6, .62, .73, .78)))  # noqa: E731
    at = lambda y, a: skin(neck, axis(y), P(np.sin(a), 0, np.cos(a)))  # noqa: E731
    for row, y in enumerate(np.arange(1.76, 1.05, -.088)):
        first = 112 if y > 1.66 else 74 - 3 * row
        n = round(np.radians(180 - first) * np.interp(y, (1.1, 1.7), (.33, .17)) / .063)
        for i in range(n + 1):
            a = np.radians(first + (180 - first) * (i + .5 * (row % 2)) / n)
            for s in (-1, 1):
                if a > np.pi + .01 or s > 0 and a > np.pi - .01:
                    continue
                p = at(y, s * a)
                if p[2] < np.interp(y, (.95, 1.22, 1.3), (.45, .27, .2)):
                    continue  # behind the withers the back is smooth
                q, r = at(y - .08, s * (a + .07)), at(y - .165, s * (a + .02))
                if np.linalg.norm(q - p) > .15 or np.linalg.norm(r - q) > .17:
                    r = p + .9 * (q - p) * min(1, .1 / np.linalg.norm(q - p))  # where neck and back meet: a short one
                    q = (p + r) / 2
                c.limb(p, q, .014, .027).limb(q, r, .027, .005)
    for s in (-1, 1):  # two thin strands frame the shoulder
        for f0, f1, y1 in ((.84, .78, .68), (.46, .42, .74)):
            for k in np.linspace(0, 1, 10)[:-1]:
                y = 1.06 + (y1 - 1.06) * k
                x = skin(trunk, P(0, y, f0 + (f1 - f0) * k), P(s, 0, 0))
                c.limb(x, x + P(0, -.08, -.012), .019, .008)
    for f in np.linspace(.4, -.28, 15):
        x = skin(trunk, P(0, .95, f), P(0, -1, 0))
        c.limb(x + P(0, .005, 0), x + P(0, -.02, -.055), .024, .008)
    return c


def head():
    c = Clay(.011)
    c.ball(P(0, 1.67, .8), (.15, .16, .18)).limb(P(0, 1.7, .9), P(0, 1.625, 1.09), .105, .062)  # skull, long straight nose
    c.ball(P(0, 1.625, 1.155), (.05, .032, .026)).ball(P(0, 1.48, .84), (.13, .13, .12))  # nose, throat
    c.limb(P(0, 1.47, .9), P(0, 1.425, 1.05), .07, .046).ball(P(0, 1.4, 1.085), (.038, .034, .034))  # lower jaw, tuft of the chin
    for s in (-1, 1):
        c.ball(P(s * .042, 1.583, 1.08), (.052, .04, .075)).ball(P(s * .085, 1.58, .9), (.06, .1, .09))  # upper lip, cheek
        c.limb(P(s * .075, 1.56, 1.02), P(s * .09, 1.52, .955), .022, .024).limb(P(s * .09, 1.52, .955), P(s * .05, 1.46, 1.06), .024, .016)  # lip round the corner
        c.limb(P(s * .035, 1.545, 1.12), P(s * .035, 1.505, 1.12), .013, .005).limb(P(s * .03, 1.455, 1.08), P(s * .03, 1.49, 1.085), .012, .005)  # fangs
        c.limb(P(s * .05, 1.755, .97), P(s * .12, 1.755, .89), .022, .022).ball(P(s * .082, 1.713, .985), (.018, .016, .02))  # brow, eye
        k = np.linspace(-.6, 4.6, 9)  # round ear: a rim round a hollow
        rim = [P(s * (.155 + .012 * np.sin(t)), 1.745 + .055 * np.sin(t), .735 + .045 * np.cos(t)) for t in k]
        for a, b in zip(rim, rim[1:]):
            c.limb(a, b, .018, .018)
        c.ball(P(s * .135, 1.745, .735), (.02, .05, .04))
    for x in (-.07, 0, .07):  # first locks between the ears
        c.limb(P(x, 1.82, .8), P(x * 1.3, 1.8, .7), .03, .03)
    return c


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    y0 = min(float(cx.ground(ANCHOR[0] + a, ANCHOR[2] + b)) for a in (-.7, .7) for b in (-1.7, 1.7))
    top = y0 + HIGH
    m.group, m.base, m.eave = "bergischer_loewe", y0, y0 + 3.2
    a, b = WIDE / 2, LONG / 2
    box(m, "stone", F, -a - .2, a + .2, y0 - .4, y0 + .05, -b - .2, b + .2, FOOTING, "flrbt")
    box(m, "stone", F, -a, a, y0 + .05, top, -b, b, GRANITE, "flrbt")
    box(m, "trim", F, -.4, .4, top, top + SLAB, -1.4, 1.1, shade(BRONZE, .8), "flrbt")
    trunk = body()
    for part, fine, rough in ((trunk, .036, .085), (mane(trunk), .0155, .05), (head(), .0155, .055)):
        Q, V, soft = part.mesh(rough if far else fine)
        # rain washes the upper sides green and leaves dark runs below
        run = .5 + .5 * np.sin(Q[..., 0] * 31 + 2 * np.sin(Q[..., 2] * 27)) * np.cos(Q[..., 2] * 23 + Q[..., 1] * 3)
        dirt = np.clip(.4 * run + .2 - .4 * V[..., 1], 0, .7)
        col = np.array(BRONZE) * (1 - dirt[..., None]) + np.array(SOOT) * dirt[..., None]
        if part.k < .006:  # the hollows between the locks are dark
            col = col * np.clip(.35 + 1.3 * soft - .55, .4, 1)[..., None]
        throat = (abs(Q[..., 0]) < .085) & (Q[..., 1] > 1.45) & (Q[..., 1] < 1.565) & (Q[..., 2] < 1.03) & (Q[..., 2] > .88)
        col = np.where(throat[..., None], .006, col)
        m.add("trim", F(Q[..., 0], top + SLAB - .005 + Q[..., 1], Q[..., 2] + SHIFT), col * soft[..., None] ** 1.6, N=V)
    plan = lambda u, v, n=0.0: sbox(ANCHOR[0] - u, ANCHOR[2] + n - v, ANCHOR[0] + u, ANCHOR[2] + n + v)  # noqa: E731
    cx.solid(plan(a + .2, b + .2), y0 - .4, y0 + .05)
    cx.solid(plan(a, b), y0, top)
    cx.solid(plan(.33, 1.0, -.02), top, top + 1.28)
    cx.solid(plan(.24, .34, .9), top + 1.28, top + 1.88)
    cx.replaced += ["DENW20AL0001hrSt"]  # the block as the state's model has it
    return cx


NOTES = {"farDistance": 90}
CREDITS = """Bergischer Löwe at the south end of the Königsallee moat. Own model, built in code (tools/bake/landmarks/bergischer_loewe.py).
The lion follows the wooden one by Johannes Knubel (1877-1949) of 1915, after a photo by Julius Söhn in "Rhein und Düssel" no. 1, 1 January 1916
(public domain, from Wikimedia Commons, looked at only). It is no likeness of the statue of 1963 that stands there today.
Position: building model LoD2 and terrain model DGM1 of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Size of the block: Landeshauptstadt Düsseldorf, d:kult online (facts only).
"""
