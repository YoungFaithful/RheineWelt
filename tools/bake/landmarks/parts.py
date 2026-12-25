"""Palace parts: tall windows, arched doors, oval dormers, pediments, sculpture. Numbers are metres,
read off the reference photos (see README in docs/research/assets/landmarks)."""
import functools

import numpy as np
from geom import (Clay, Frame, Op, Relief, band, box, fill, flat, glazing, glow, lathe, lin, louvre, oval, place, quad,
                  rect, reveal, rustic, shade, tube, wall)

PINK, STONE, WHITE = lin("#E2A7A2"), lin("#CBC6BA"), lin("#ECEAE3")
SLATE, LEAD, ZINC = lin("#686B70"), lin("#8B9096"), lin("#9AA0A5")
SLATE2 = lin("#4C4E54")
GREEN, GOLD, BLACK = lin("#5E9A83"), lin("#D9A93A"), lin("#15161A")
SCULPT, STEP, OCHRE = lin("#D3CEC2"), lin("#84827F"), lin("#E3A84E")


# ------------------------------------------------------------------ carved templates
@functools.cache
def carved(name):
    c = 0.065
    if name == "hood":  # cartouche over the tall windows
        r = Relief(-1.0, 1.0, -0.25, 1.05, c)
        r.lump(0, 0.42, 0.2, 0.3, 0.17).lump(0, 0.44, 0.12, 0.2, 0.21).leaf(0, 0.62, np.pi / 2, 0.38, 0.22, 0.13)
        r.stroke([(0.14, 0.62), (0.42, 0.52), (0.62, 0.28), (0.94, 0.12)], 0.085, 0.05, 0.11)
        r.stroke([(0.18, 0.28), (0.45, 0.32), (0.7, 0.14)], 0.06, 0.035, 0.08)
        r.scroll(0.9, 0.06, 0.09, 0.035, 0.09).leaf(0.35, 0.55, 0.7, 0.28, 0.16, 0.09).leaf(0.62, 0.3, 0.4, 0.24, 0.14, 0.08)
        return r.mesh(True)
    if name == "hoodbig":  # shell and garlands over the arched garden doors
        r = Relief(-1.9, 1.9, -1.7, 1.1, 0.065)
        for a in np.linspace(0.25, np.pi - 0.25, 9):
            r.stroke([(0, 0.2), (0.62 * np.cos(a), 0.2 + 0.66 * np.sin(a))], 0.05, 0.1, 0.17, 10)
        r.lump(0, 0.16, 0.24, 0.24, 0.24)
        for i in range(11):
            a = 0.35 + i * 0.125
            r.lump(1.36 * np.sin(a) + 0.05, 1.36 * np.cos(a) - 1.13, 0.17 - 0.004 * i, 0.15, 0.16 + 0.03 * (i % 2), i)
            r.lump(1.36 * np.sin(a) + 0.16, 1.36 * np.cos(a) - 1.05, 0.08, 0.08, 0.13)
        r.stroke([(1.4, -1.0), (1.46, -1.3), (1.36, -1.62)], 0.1, 0.05, 0.1)
        return r.mesh(True)
    if name == "garland":  # mask with festoons over the entrance doors
        r = Relief(-1.35, 1.35, -0.75, 0.75, c)
        r.lump(0, 0.05, 0.17, 0.24, 0.24).lump(0, 0.3, 0.26, 0.16, 0.2).stroke([(0, -0.1), (0.05, -0.4), (0, -0.68)], 0.12, 0.05, 0.15)
        for i in range(9):
            x = 0.24 + i * 0.105
            r.lump(x, 0.34 - 0.24 * np.sin((x - 0.24) / 0.9 * np.pi) ** 1.0, 0.09, 0.085, 0.14 + 0.03 * (i % 2))
        r.lump(1.17, 0.38, 0.14, 0.13, 0.17)
        for i in range(6):
            r.lump(1.17 + 0.03 * (-1) ** i, 0.2 - 0.13 * i, 0.1 - 0.008 * i, 0.09, 0.13)
        r.scroll(0.35, 0.08, 0.09, 0.035, 0.1)
        return r.mesh(True)
    if name in ("tymp", "tympside"):  # arms with lions and children in the pediment
        big = name == "tymp"
        hw, h = (4.9, 1.95) if big else (2.7, 1.1)
        r = Relief(-hw, hw, 0, h, 0.065 if big else 0.06)
        q = h / 1.95
        r.lump(0, 0.85 * q, 0.42 * q, 0.58 * q, 0.24).lump(0, 0.85 * q, 0.3 * q, 0.42 * q, 0.3)
        r.lump(0, 1.55 * q, 0.3 * q, 0.13 * q, 0.26).lump(0, 1.68 * q, 0.16 * q, 0.12 * q, 0.24)
        r.lump(0.95 * q, 0.55 * q, 0.34 * q, 0.28 * q, 0.26).lump(0.82 * q, 0.85 * q, 0.2 * q, 0.21 * q, 0.3)
        r.stroke([(0.5 * q, 1.2 * q), (0.8 * q, 1.28 * q), (1.1 * q, 1.05 * q)], 0.12 * q, 0.06 * q, 0.18)
        r.putto(1.55 * q, 0.72 * q, 0.95 * q, 0.22, 0.2).putto(2.2 * q, 0.5 * q, 0.8 * q, 0.2, -0.5)
        for i in range(8 if big else 5):
            x = 2.5 * q + i * 0.27
            t = 1 - x / hw
            if t > 0.05:
                r.leaf(x, 0.05, 1.0 + 0.5 * (i % 3), h * t * 0.95, 0.16 * t + 0.06, 0.15)
                r.lump(x + 0.12, h * t * 0.32, 0.12 * t + 0.04, 0.1 * t + 0.03, 0.17)
        P, N, C = r.mesh(True)
        keep = (np.abs(P[..., 0]) / (hw + 0.1) + P[..., 1] / (h + 0.06) < 1).all(1)
        return P[keep], N[keep], C[keep]
    if name == "ovalcrest":  # frame carving of an oval dormer, for an oval of 0.62 x 0.92
        r = Relief(-1.1, 1.1, -1.35, 1.6, c)
        for a in np.linspace(-np.pi / 2, np.pi / 2, 17):
            r.lump(0.83 * np.cos(a), 1.13 * np.sin(a), 0.13, 0.13, 0.13)
        r.lump(0, 1.32, 0.17, 0.2, 0.2).leaf(0.1, 1.24, 0.25, 0.4, 0.2, 0.14).scroll(0.56, 1.05, 0.15, 0.05, 0.13)
        r.scroll(0.88, 0.42, 0.13, 0.05, 0.13, -1).scroll(0.86, -0.72, 0.17, 0.055, 0.13).lump(0, -1.18, 0.22, 0.12, 0.15)
        H = r.H
        H[(r.X / 0.66) ** 2 + (r.Y / 0.95) ** 2 < 1] = -0.03
        return r.mesh(True)
    if name == "lionmask":
        r = Relief(-0.24, 0.24, -0.26, 0.28, 0.05)
        r.lump(0, 0, 0.21, 0.23, 0.12).lump(0, -0.04, 0.12, 0.14, 0.19).lump(0.09, 0.07, 0.05, 0.04, 0.17).lump(0, -0.12, 0.09, 0.06, 0.2)
        return r.mesh(True)
    if name == "bust":  # bust on a console beside the side doors
        r = Relief(-0.5, 0.5, -1.7, 1.0, 0.05)
        r.lump(0, 0.62, 0.17, 0.23, 0.3).lump(0, 0.18, 0.34, 0.24, 0.26).stroke([(0, 0.2), (0, 0.5)], 0.1, 0.09, 0.22, 6)
        r.lump(0, -0.12, 0.42, 0.1, 0.3).lump(0, -0.3, 0.28, 0.16, 0.24).scroll(0.22, -0.5, 0.13, 0.05, 0.2)
        r.stroke([(0, -0.35), (0, -0.9), (0, -1.6)], 0.22, 0.06, 0.2)
        return r.mesh(True)
    if name == "seg":  # small keystone with leaves (wing doors)
        r = Relief(-0.7, 0.7, -0.2, 0.5, c)
        r.lump(0, 0.1, 0.14, 0.22, 0.14).leaf(0.1, 0.12, 0.2, 0.45, 0.2, 0.1)
        return r.mesh(True)
    raise KeyError(name)


# ------------------------------------------------------------------ sculpture (x right, y up, z front)
@functools.cache
def clay(name):
    if name == "lion":  # lying, looks along +x
        c = Clay(0.055)
        c.limb((-0.7, 0.33, 0), (0.35, 0.42, 0), 0.25, 0.27).ball((-0.72, 0.34, 0.12), (0.3, 0.3, 0.2)).ball((-0.72, 0.34, -0.12), (0.3, 0.3, 0.2))
        c.ball((0.42, 0.72, 0), (0.3, 0.36, 0.31)).ball((0.6, 0.9, 0), (0.22, 0.2, 0.19)).limb((0.66, 0.84, 0), (0.82, 0.81, 0), 0.12, 0.1)
        for s in (-1, 1):
            c.limb((0.35, 0.34, 0.2 * s), (0.92, 0.09, 0.2 * s), 0.12, 0.08).limb((-0.75, 0.2, 0.3 * s), (-0.25, 0.09, 0.32 * s), 0.13, 0.08)
            c.ball((0.52, 1.06, 0.14 * s), 0.055).ball((0.3, 0.66, 0.2 * s), (0.2, 0.3, 0.14))
        c.limb((-0.95, 0.2, 0.1), (-0.8, 0.08, 0.42), 0.05).limb((-0.8, 0.08, 0.42), (-0.4, 0.07, 0.47), 0.05, 0.07)
        c.fold(0.05, (26, 9, 24), lambda q: (q[..., 0] > 0.12) & (q[..., 0] < 0.62) & (q[..., 1] > 0.42))  # mane
        return c.mesh(0.068)
    if name in ("figure0", "figure1"):  # seated garden figure with drapery, about 1.9 m
        s = 1 if name.endswith("0") else -1
        c = Clay(0.05)
        c.ball((0, 0.35, -0.15), (0.45, 0.4, 0.38)).limb((0, 0.75, -0.08), (0.03 * s, 1.25, -0.02), 0.2, 0.17).ball((0.03 * s, 1.36, -0.02), (0.25, 0.14, 0.15))
        c.limb((0.03 * s, 1.45, 0), (0.05 * s, 1.58, 0.02), 0.075).ball((0.06 * s, 1.72, 0.03), (0.12, 0.15, 0.135)).ball((0.06 * s, 1.78, -0.04), (0.15, 0.13, 0.15))
        c.limb((-0.13, 0.72, 0), (-0.18, 0.72, 0.42), 0.14, 0.11).limb((-0.18, 0.72, 0.42), (-0.2, 0.12, 0.44), 0.1, 0.07).limb((-0.2, 0.08, 0.44), (-0.2, 0.06, 0.62), 0.06)
        c.limb((0.14, 0.74, 0), (0.24, 0.92, 0.36), 0.14, 0.11).limb((0.24, 0.92, 0.36), (0.2, 0.36, 0.42), 0.1, 0.07).limb((0.2, 0.3, 0.42), (0.2, 0.28, 0.58), 0.06)
        c.limb((0.26 * s, 1.36, 0), (0.42 * s, 1.1, 0.1), 0.075, 0.06).limb((0.42 * s, 1.1, 0.1), (0.28 * s, 1.0, 0.36), 0.06, 0.05)
        c.limb((-0.22 * s, 1.36, 0), (-0.38 * s, 1.12, -0.05), 0.075, 0.06).limb((-0.38 * s, 1.12, -0.05), (-0.36 * s, 0.78, 0.05), 0.06, 0.05)
        c.limb((-0.36 * s, 0.85, -0.1), (0.3 * s, 0.6, 0.28), 0.1, 0.1).limb((0.3 * s, 0.6, 0.28), (0.36 * s, 0.1, 0.2), 0.12, 0.16).limb((-0.4 * s, 0.7, -0.1), (-0.42 * s, 0.1, 0.0), 0.1, 0.17)
        c.fold(0.035, (24, 5, 20), lambda q: q[..., 1] < 0.95)  # folds of the drapery
        return c.mesh(0.086)
    if name == "urn":  # flower vase between two children, end of the pediment
        c = Clay(0.045)
        c.ball((0, 0.55, 0), (0.33, 0.32, 0.3)).limb((0, 0.1, 0), (0, 0.3, 0), 0.2, 0.1).ball((0, 0.95, 0), (0.24, 0.2, 0.22)).ball((0.1, 1.15, 0.03), 0.13).ball((-0.1, 1.12, 0.05), 0.12)
        for s in (-1, 1):
            x = 0.68 * s
            c.ball((x, 0.45, 0), (0.17, 0.27, 0.16)).ball((x - 0.02 * s, 0.86, 0.03), 0.145).limb((x, 0.6, 0.08), (0.34 * s, 0.75, 0.15), 0.065, 0.05)
            c.limb((x, 0.3, 0.08), (x + 0.05 * s, 0.28, 0.35), 0.1, 0.07).limb((x + 0.05 * s, 0.28, 0.35), (x + 0.08 * s, 0.03, 0.38), 0.065, 0.05).limb((x, 0.3, 0), (x + 0.25 * s, 0.1, 0.12), 0.1, 0.06)
            c.limb((x + 0.12 * s, 0.6, 0), (x + 0.26 * s, 0.34, 0.05), 0.06, 0.05)
        return c.mesh(0.068)
    if name == "clock":  # drapery, a child on top, two at the foot; the dial is added separately
        c = Clay(0.06)
        c.ball((0, 1.55, -0.05), (0.92, 1.0, 0.3)).ball((0, 0.6, -0.05), (0.6, 0.75, 0.3))
        for s in (-1, 1):
            c.limb((0.75 * s, 2.15, 0.05), (1.0 * s, 1.2, 0.1), 0.16, 0.13).limb((1.0 * s, 1.2, 0.1), (0.95 * s, 0.2, 0.12), 0.14, 0.2)
            c.limb((0.55 * s, 2.35, 0.1), (0.8 * s, 1.6, 0.18), 0.1, 0.08).limb((0.4 * s, 0.6, 0.2), (0.85 * s, 0.1, 0.2), 0.16, 0.13)
            c.ball((0.72 * s, 0.5, 0.3), (0.18, 0.26, 0.17)).ball((0.7 * s, 0.9, 0.34), 0.14).limb((0.72 * s, 0.35, 0.35), (1.02 * s, 0.12, 0.45), 0.09, 0.06)
            c.limb((0.1 * s, 2.85, 0), (0.45 * s, 3.0, -0.08), 0.07, 0.05).limb((0.15 * s, 2.75, 0.05), (0.5 * s, 2.55, 0.12), 0.07, 0.05)
        c.ball((0, 2.68, 0.0), (0.2, 0.27, 0.17)).ball((0.02, 3.08, 0.04), 0.16)
        c.fold(0.05, (17, 3, 12), lambda q: q[..., 1] < 2.4)
        return c.mesh(0.075)
    if name == "glory":  # Diana and children on clouds over the garden front, 8.4 x 4.2 m
        c = Clay(0.09)
        rng = np.random.default_rng(5)
        for x in np.linspace(-3.9, 3.9, 21):
            e = 1 - (abs(x) / 4.2) ** 2
            c.ball((x, 0.55 + 0.35 * e + 0.12 * np.sin(x * 5), 0.0), (0.4, 0.34 + 0.25 * e, 0.3))
            if abs(x) < 2.9:
                c.ball((x, 1.25 + 0.7 * e, -0.12 + 0.1 * rng.random()), (0.36, 0.42, 0.28))
            if abs(x) < 1.6:
                c.ball((x, 2.4 + 0.75 * e, -0.2), (0.42, 0.5, 0.26))

        def person(x, y, s, lean, sg):
            R = lambda u, v, w=0.0: (x + s * (sg * u * np.cos(lean) - v * np.sin(lean)), y + s * (sg * u * np.sin(lean) + v * np.cos(lean)), 0.3 + s * w)  # noqa: E731
            c.limb(R(0, 0), R(0.02, 0.5), 0.19 * s, 0.17 * s).ball(R(0.05, 0.84, 0.06), 0.15 * s)
            c.limb(R(0.18, 0.5), R(0.5, 0.62, 0.12), 0.08 * s, 0.06 * s).limb(R(0.5, 0.62, 0.12), R(0.66, 0.95, 0.1), 0.06 * s, 0.05 * s)
            c.limb(R(-0.16, 0.5), R(-0.42, 0.22, 0.12), 0.08 * s, 0.06 * s)
            c.limb(R(0.06, -0.05), R(0.6, 0.02, 0.18), 0.14 * s, 0.11 * s).limb(R(0.6, 0.02, 0.18), R(0.95, -0.4, 0.14), 0.1 * s, 0.06 * s)
            c.limb(R(-0.05, -0.08), R(0.42, -0.3, 0.1), 0.14 * s, 0.1 * s).limb(R(0.42, -0.3, 0.1), R(0.7, -0.75, 0.08), 0.09 * s, 0.06 * s)
        person(0.1, 2.55, 1.35, 0.12, 1)
        person(-1.35, 2.05, 1.05, -0.3, -1)
        person(1.9, 1.75, 0.95, -0.35, 1)
        person(-2.7, 1.3, 0.85, 0.5, -1)
        person(3.05, 1.15, 0.8, -0.6, 1)
        person(0.35, 1.25, 0.8, 0.2, -1)
        for sg in (-1, 1):  # palms, ribbons and scrolls that run down to the ends
            c.limb((sg * 1.2, 3.2, 0.2), (sg * 2.5, 2.7, 0.25), 0.09, 0.07).limb((sg * 2.5, 2.7, 0.25), (sg * 3.4, 1.9, 0.2), 0.09, 0.07)
            c.limb((sg * 3.2, 1.0, 0.25), (sg * 4.15, 0.45, 0.2), 0.2, 0.15).ball((sg * 4.05, 0.95, 0.12), 0.2)
            c.limb((sg * 3.4, 1.9, 0.2), (sg * 4.0, 2.05, 0.1), 0.08, 0.05)
        for a in np.linspace(-1.15, 1.15, 9):  # shell in the middle, garland below
            c.limb((0, 0.35, 0.34), (0.75 * np.sin(a), 0.35 + 0.8 * np.cos(a), 0.42), 0.05, 0.12)
        for x in np.linspace(-3.6, 3.6, 25):
            c.ball((x, 0.28 + 0.2 * abs(np.sin(x * 1.3)), 0.3), 0.14)
        c.fold(0.085, (8, 5, 6), lambda q: q[..., 2] < 0.26)
        return c.mesh(0.105)
    raise KeyError(name)


def statue(m, name, o, heading, s=1.0, col=WHITE, mirror=False, mat="stone"):
    """Sculpture at o; its +z front turned to compass heading in degrees (0 = north, 90 = east)."""
    if m.far:
        return
    P, N, C = clay(name)
    if mirror:
        P, N, C = P[:, ::-1] * [-1, 1, 1], N[:, ::-1] * [-1, 1, 1], C[:, ::-1]
    a = np.radians(180 - heading)
    R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    m.add(mat, (P * s) @ R.T + np.asarray(o), C[..., None] * np.asarray(col), N=N @ R.T)


def pedestal(m, fr, w, d, y0, y1, col=STONE):
    """Block with foot and cap, centred on the frame origin."""
    box(m, "stone", fr, -w / 2, w / 2, y0, y1, -d / 2, d / 2, col, "flrbt")
    for a, b, g in ((y0, y0 + 0.28, 0.07), (y1 - 0.14, y1, 0.07), (y1 - 0.2, y1 - 0.14, 0.035)):
        box(m, "stone", fr, -w / 2 - g, w / 2 + g, a, b, -d / 2 - g, d / 2 + g, col, "flrbtd")


# ------------------------------------------------------------------ openings of the palace
def surround(m, fr, op, w=0.2, proud=0.07, col=STONE, down=0.0):
    if m.far:
        return rect(m, "stone", fr, op.t - op.w / 2 - w, op.t + op.w / 2 + w, op.y0, op.y1 + w, 0.03, col)
    band(m, "stone", fr, op.ring(), op.grow(w, down).ring(), 0, proud, col, skip_first=down == 0)


def tall_window(m, fr, t, state="open", w=1.5, crest="hood"):
    """Segment-arched window: louvred shutters stay closed above, open or closed below."""
    op = Op(t, w, 0.95, 5.55, 0.26)
    mid = 3.85
    if m.far:
        surround(m, fr, op, 0.24, 0.06, shade(WHITE, 0.93))
        rect(m, "trim", fr, t - w / 2, t + w / 2, 0.95 if state == "closed" else mid, 5.4, 0.05, shade(WHITE, 0.8))
        if state != "closed":
            glazing(m, fr, Op(t, w, 0.95, mid), 0, WHITE)
            for x in (t - w - 0.05, t + w / 2 + 0.05):
                rect(m, "trim", fr, x, x + w / 2, 0.97, mid, 0.06, shade(WHITE, 0.8))
        return op
    surround(m, fr, op, 0.24, 0.06, shade(WHITE, 0.93))
    band(m, "stone", fr, op.grow(0.17, 0).ring(), op.grow(0.24, 0).ring(), 0.06, 0.1, STONE, skip_first=True)
    box(m, "stone", fr, t - w / 2 - 0.3, t + w / 2 + 0.3, 0.83, 0.95, 0, 0.16, STONE)
    reveal(m, "stone", fr, op.ring(), 0.22, shade(WHITE, 0.8))
    low = Op(t, w, 0.95, mid)
    if state == "closed":
        rect(m, "trim", fr, t - w / 2, t + w / 2, 0.95, mid, -0.12, shade(WHITE, 0.35))
        for a, b in ((-w / 2, -0.01), (0.01, w / 2)):
            louvre(m, fr, t + a, t + b, 0.98, 2.38, -0.06, WHITE)
            louvre(m, fr, t + a, t + b, 2.40, mid - 0.03, -0.06, WHITE)
    else:
        glazing(m, fr, low, 0.22, WHITE, (4, 5))
        lw = w / 2 + 0.02
        for x in (t - w / 2 - lw - 0.03, t + w / 2 + 0.03):
            louvre(m, fr, x, x + lw, 0.97, 2.38, 0.11, WHITE)
            louvre(m, fr, x, x + lw, 2.40, mid, 0.11, WHITE)
    box(m, "trim", fr, t - w / 2, t + w / 2, mid - 0.02, mid + 0.12, -0.2, -0.03, WHITE)
    up = Op(t, w, mid + 0.12, 5.55, 0.26)
    fill(m, "trim", fr, [up.ring()], -0.1, shade(WHITE, 0.9))
    for a, b in ((-w / 2 + 0.03, -0.02), (0.02, w / 2 - 0.03)):
        louvre(m, fr, t + a, t + b, mid + 0.14, 5.24, -0.09, WHITE)
    if crest:
        place(m, fr.at(t, 5.55, 0.02), carved(crest), SCULPT, s=0.98)
    return op


def fan(m, fr, op, spring, col=WHITE, n=7, depth=0.2):
    """Radial bars in the round head of a door."""
    if m.far:
        return
    r = op.w / 2 - 0.05
    f = fr.at(op.t, spring)
    for q, w in ((r * 0.42, 0.03), (r * 0.97, 0.05)):
        a = np.linspace(0, np.pi, 13)
        ri, ro = np.column_stack([(q - w) * np.cos(a), (q - w) * np.sin(a)]), np.column_stack([q * np.cos(a), q * np.sin(a)])
        i = np.arange(12)
        F = lambda p, k: f(p[k, 0], p[k, 1], -depth + 0.05)  # noqa: E731
        m.add("trim", np.stack([F(ri, i), F(ro, i), F(ro, i + 1), F(ri, i), F(ro, i + 1), F(ri, i + 1)], 1).reshape(-1, 3, 3), col)
    for a in np.linspace(0, np.pi, n + 1)[1:-1]:
        d, s = np.array([np.cos(a), np.sin(a)]), np.array([-np.sin(a), np.cos(a)]) * 0.016
        p = [d * r * 0.4 - s, d * r - s, d * r + s, d * r * 0.4 + s]
        quad(m, "trim", f, *[(v[0], v[1], -depth + 0.05) for v in p], col)


def leaf_panels(m, fr, t0, t1, y0, y1, n, col, rows):
    """Panelled door leaf."""
    rect(m, "trim", fr, t0, t1, y0, y1, n, col)
    if m.far:
        return
    for a, b in rows:
        box(m, "trim", fr, t0 + 0.12, t1 - 0.12, y0 + (y1 - y0) * a, y0 + (y1 - y0) * b, n, n + 0.028, shade(col, 0.95), "flrtd")
        box(m, "trim", fr, t0 + 0.19, t1 - 0.19, y0 + (y1 - y0) * a + 0.07, y0 + (y1 - y0) * b - 0.07, n, n + 0.045, col, "flrtd")


def arch_door(m, fr, t, w, top, solid=True, shutters=True, imp=True, crest=None, surr=0.26, d=0.3, bars=(4, 6)):
    """Round-arched door with fan light; solid panelled leaves (entrance) or glazed with shutters (garden)."""
    op = Op(t, w, 0.02, top, w / 2 - 0.001, 6 if m.far else 14)
    spring = top - w / 2
    if m.far:
        fill(m, "stone", fr, [op.grow(surr, 0).ring()], 0.03, STONE)
        if solid:
            fill(m, "trim", fr, [op.ring()], 0.05, WHITE)
        else:
            glazing(m, fr, Op(t, w, 0.5, spring), 0, WHITE)
            for x in (t - w - 0.05, t + w / 2 + 0.05):
                rect(m, "trim", fr, x, x + w / 2, 0.04, spring, 0.06, shade(WHITE, 0.8))
        return op
    surround(m, fr, op, surr, 0.07)
    if not m.far:
        band(m, "stone", fr, op.grow(surr - 0.09, 0).ring(), op.grow(surr, 0).ring(), 0.07, 0.11, STONE, skip_first=True)
    reveal(m, "stone", fr, op.ring(), d, shade(STONE, 0.9))
    head = Op(t, w, spring, top, w / 2 - 0.001, 14)
    if shutters:
        fill(m, "trim", fr, [head.ring()], -d + 0.12, shade(WHITE, 0.9))
        if not m.far:
            for i in range(9):
                y = spring + 0.05 + i * (w / 2 - 0.1) / 9
                h = np.sqrt(max((w / 2 - 0.08) ** 2 - (y - spring + 0.08) ** 2, 0.001))
                box(m, "trim", fr, t - h, t + h, y, y + 0.05, -d + 0.12, -d + 0.16, WHITE, "ftd")
    else:
        fill(m, "glass", fr, [head.ring()], -d, glow(), (t - w / 2, t + w / 2, spring, top))
        fan(m, fr, op, spring, depth=d)
    box(m, "trim", fr, t - w / 2, t + w / 2, spring - 0.13, spring + 0.03, -d, -d + 0.14, WHITE)
    if solid:
        for a, b in ((-w / 2, -0.008), (0.008, w / 2)):
            leaf_panels(m, fr, t + a, t + b, 0.02, spring - 0.13, -d + 0.04, WHITE, ((0.02, 0.17), (0.2, 0.55), (0.58, 0.97)))
        box(m, "trim", fr, t - 0.04, t + 0.04, 0.02, spring - 0.13, -d + 0.04, -d + 0.1, WHITE, "flr")
        box(m, "trim", fr, t + 0.09, t + 0.12, 1.0, 1.25, -d + 0.05, -d + 0.13, GOLD)
    else:
        glazing(m, fr, Op(t, w, 0.55, spring - 0.13), d, WHITE, bars)
        rect(m, "trim", fr, t - w / 2, t + w / 2, 0.02, 0.55, -d + 0.05, WHITE)
        lw = w / 2
        if shutters:
            for x in (t - w / 2 - lw - 0.04, t + w / 2 + 0.04):
                rect(m, "trim", fr, x, x + lw, 0.04, 0.58, 0.15, WHITE)
                box(m, "trim", fr, x, x + lw, 0.04, 0.58, 0.11, 0.15, WHITE, "lrt")
                louvre(m, fr, x, x + lw, 0.58, (spring + 0.4) / 2, 0.11, WHITE)
                louvre(m, fr, x, x + lw, (spring + 0.4) / 2, spring - 0.13, 0.11, WHITE)
    if imp:
        for s in (-1, 1):
            x = t + s * (w / 2 + surr / 2)
            box(m, "stone", fr, x - surr / 2 - 0.03, x + surr / 2 + 0.03, spring - 0.14, spring + 0.06, 0, 0.15, STONE)
    if crest:
        place(m, fr.at(t, top + (0.18 if crest == "hoodbig" else 0.42), 0.05), carved(crest), SCULPT)
    return op


def oval_dormer(m, fr, t, y, state="open", wide=False, deep=2.2, s=1.0):
    """Oval window in a stone frame on the curved roof; the drum behind it runs back into the slates."""
    a, b = (0.92 * s, 0.62 * s) if wide else (0.62 * s, 0.92 * s)
    f = fr.at(t, y)
    seg = 8 if m.far else 20
    ri, ro = oval(0, 0, a, b, seg), oval(0, 0, a + 0.24, b + 0.24, seg)
    if m.far:
        fill(m, "stone", f, [ro], 0, STONE)
        return fill(m, "trim", f, [ri], 0.03, WHITE if state == "closed" or wide else lin("#30343A"))
    band(m, "stone", f, ri, ro, -0.25, 0.0, STONE, outer=False)
    if not m.far:
        band(m, "stone", f, ri, oval(0, 0, a + 0.09, b + 0.09, seg), 0, 0.05, shade(WHITE, 0.95))
    i = np.arange(seg)
    j = (i + 1) % seg
    P = [f(ro[i, 0], ro[i, 1], 0), f(ro[i, 0], ro[i, 1], -deep), f(ro[j, 0], ro[j, 1], -deep), f(ro[j, 0], ro[j, 1], 0)]
    m.add("trim", np.stack([P[0], P[1], P[2], P[0], P[2], P[3]], 1).reshape(-1, 3, 3), LEAD, crease=50)
    if wide:
        if not m.far:
            V, N, C = carved("ovalcrest")
            V = np.stack([V[..., 0] * 1.35, V[..., 1] * 0.74, V[..., 2]], -1)
            place(m, f, (V, N, C), SCULPT)
    else:
        place(m, f, carved("ovalcrest"), SCULPT, s=s)
    if state == "closed" or wide:
        fill(m, "trim", f, [ri], -0.1, WHITE)
        if not m.far:
            for q in np.linspace(-b * 0.75, b * 0.7, 6 if wide else 11):
                h = a * np.sqrt(1 - (q / b) ** 2) * 0.86 - 0.03
                for x0, x1 in ((-h, -0.05), (0.05, h)):
                    quad(m, "trim", f, (x0, q, -0.07), (x1, q, -0.07), (x1, q + 0.09, -0.098), (x0, q + 0.09, -0.098), shade(WHITE, 0.8))
                    quad(m, "trim", f, (x0, q, -0.098), (x1, q, -0.098), (x1, q, -0.07), (x0, q, -0.07), shade(WHITE, 0.2))
    else:
        fill(m, "glass", f, [ri], -0.2, glow(), (-a, a, -b, b))
        if not m.far:
            band(m, "trim", f, oval(0, 0, a - 0.08, b - 0.08, seg), ri, -0.2, -0.14, WHITE, outer=False)
            for x in (-a * 0.4, 0, a * 0.4):
                h = b * np.sqrt(1 - (x / a) ** 2) - 0.03
                box(m, "trim", f, x - 0.018, x + 0.018, -h, h, -0.2, -0.15, WHITE, "flr")
            for y1 in np.linspace(-b * 0.6, b * 0.6, 4):
                h = a * np.sqrt(1 - (y1 / b) ** 2) - 0.03
                box(m, "trim", f, -h, h, y1 - 0.014, y1 + 0.014, -0.2, -0.155, WHITE, "ftd")


def pediment(m, fr, hw, y, rise, depth, relief, n=0.12, back=3.0):
    """Triangular gable: tympanum with carving, raking cornices, small lead roof behind."""
    tri = np.array([(-hw + 0.3, y), (hw - 0.3, y), (0, y + rise - 0.12)])
    fill(m, "stone", fr, [tri], n, STONE)
    if relief:
        place(m, fr.at(0, y + 0.06, n), carved(relief), SCULPT)
    L = np.hypot(hw, rise)
    c, s = hw / L, rise / L
    for sg in (-1, 1):
        for w0, w1, d in ((-0.30, -0.16, depth * 0.35), (-0.16, 0.06, depth * 0.75), (0.06, 0.2, depth)):
            P = [(sg * -hw + sg * -s * w0 * 0, y + w0 / c, d), (0, y + rise + w0 / c, d), (0, y + rise + w1 / c, d), (sg * -hw, y + w1 / c, d)]
            Q = [(p[0], p[1], n - 0.02) for p in P]
            if sg < 0:
                P, Q = [P[1], P[0], P[3], P[2]], [Q[1], Q[0], Q[3], Q[2]]
            quad(m, "stone", fr, *P, STONE)
            quad(m, "stone", fr, Q[0], Q[1], P[1], P[0], shade(STONE, 0.75))
            quad(m, "stone", fr, P[3], P[2], Q[2], Q[3], STONE)
        top = [(sg * -hw, y + 0.2 / c, depth), (0, y + rise + 0.2 / c, depth), (0, y + rise + 0.2 / c, -back), (sg * -hw, y + 0.2 / c, -back)]
        quad(m, "trim", fr, *(top if sg > 0 else [top[1], top[0], top[3], top[2]]), LEAD)


def spike(m, p, h, r=0.03, col=GREEN, ball=0.09):
    tube(m, "trim", [(p[0], p[1], p[2]), (p[0], p[1] + h * 0.5, p[2]), (p[0], p[1] + h, p[2])], [r, r * 0.8, r * 0.25], col, 5)
    if ball and not m.far:
        lathe(m, "trim", (p[0], p[1] + h * 0.18, p[2]), [(r, 0), (ball, ball), (r, 2 * ball)], col, 6)


__all__ = [k for k in globals() if not k.startswith("_")]
_ = Frame, flat, rustic, wall
