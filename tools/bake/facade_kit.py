"""The kit of repeated house parts used by facade_gen.py, and a small quantised GLB writer.

A kit vertex is placed as  offset + anchor * (W, H, D)  with the instance's own W, H, D, so a
window frame keeps its thickness whatever the window size. anchor.w pulls y down by p * H
(roller blinds). kind: 0 own colour, 1 wall tint, 2 part tint, 3 glass, 4 blind, 5 dirt
(drawn transparent), 6 shop sign (part tint with a word from signs.webp).
Everything here is modelled in code: original work, no outside assets.
"""
import json
import struct

import numpy as np

K_OWN, K_WALL, K_PART, K_GLASS, K_BLIND, K_DIRT, K_SIGN = range(7)
ZINC, DARK, STONE = (0.52, 0.54, 0.55), (0.10, 0.10, 0.11), (0.62, 0.61, 0.58)
L, R, B, T = -0.5, 0.5, 0.0, 1.0
G3 = lambda v: (v, v, v)  # noqa: E731


def Z(o):
    return (0.0, o)


class Part:
    def __init__(self):
        self.pos, self.nrm, self.anc, self.col, self.kind, self.idx = [], [], [], [], [], []

    def quad(self, corners, normal, kind, col):
        """corners: 4 x (ax, ox, ay, oy, az, oz, ap), counter-clockwise seen from `normal`."""
        n = len(self.pos)
        for ax, ox, ay, oy, az, oz, ap in corners:
            self.pos.append((ox, oy, oz))
            self.anc.append((ax, ay, az, ap))
            self.nrm.append(normal)
            self.col.append(col)
            self.kind.append(kind)
        self.idx += [(n, n + 1, n + 2), (n, n + 2, n + 3)]

    def box(self, x0, x1, y0, y1, z0, z1, faces="flrtd", kind=K_PART, col=(1, 1, 1)):
        """Each bound is (anchor, offset). x anchor -0.5..0.5, y and z 0..1. y may carry a blind weight."""
        def c(x, y, z):
            return (x[0], x[1], y[0], y[1], z[0], z[1], y[2] if len(y) > 2 else 0.0)
        F = {
            "f": ([c(x0, y0, z1), c(x1, y0, z1), c(x1, y1, z1), c(x0, y1, z1)], (0, 0, 1)),
            "b": ([c(x1, y0, z0), c(x0, y0, z0), c(x0, y1, z0), c(x1, y1, z0)], (0, 0, -1)),
            "l": ([c(x0, y0, z0), c(x0, y0, z1), c(x0, y1, z1), c(x0, y1, z0)], (-1, 0, 0)),
            "r": ([c(x1, y0, z1), c(x1, y0, z0), c(x1, y1, z0), c(x1, y1, z1)], (1, 0, 0)),
            "t": ([c(x0, y1, z1), c(x1, y1, z1), c(x1, y1, z0), c(x0, y1, z0)], (0, 1, 0)),
            "d": ([c(x0, y0, z0), c(x1, y0, z0), c(x1, y0, z1), c(x0, y0, z1)], (0, -1, 0)),
        }
        for f in faces:
            self.quad(*F[f], kind, col)


def blob(p, c, r, col, kind=K_OWN, seg=6, anchor=(0, 0, 0)):
    """Small rounded lump (leaves, blossom): two rings and two caps."""
    ax, ay, az = anchor
    lat = ((-1.0, 0.35), (-0.25, 1.0), (0.45, 0.85), (1.0, 0.2))
    for i in range(seg):
        a0, a1 = 2 * np.pi * i / seg, 2 * np.pi * (i + 1) / seg
        for (y0, r0), (y1, r1) in zip(lat, lat[1:]):
            q = [(np.cos(a), y, rr) for a, y, rr in ((a1, y0, r0), (a0, y0, r0), (a0, y1, r1), (a1, y1, r1))]
            s_ = [np.sin(a) for a in (a1, a0, a0, a1)]
            am, ym = (a0 + a1) / 2, (y0 + y1) / 2
            n = np.array([np.cos(am), ym * 1.1 + 0.25, np.sin(am)])
            shade = 0.72 + 0.28 * (ym + 1) / 2
            p.quad([(ax, c[0] + r[0] * cs * rr, ay, c[1] + r[1] * y, az, c[2] + r[2] * sn * rr, 0) for (cs, y, rr), sn in zip(q, s_)],
                   tuple(n / np.linalg.norm(n)), kind, tuple(v * shade for v in col))


def reveal(p, depth, bottom=False):
    """Sides of the wall opening in the wall colour, from the wall face back to the frame."""
    p.box((L, -1), (L, 0), (B, 0), (T, 0), Z(-depth), Z(0), "r", K_WALL, G3(0.8))
    p.box((R, 0), (R, 1), (B, 0), (T, 0), Z(-depth), Z(0), "l", K_WALL, G3(0.8))
    p.box((L, 0), (R, 0), (T, 0), (T, 1), Z(-depth), Z(0), "d", K_WALL, G3(0.62))
    if bottom:
        p.box((L, 0), (R, 0), (B, -1), (B, 0), Z(-depth), Z(0), "t", K_WALL, G3(0.8))


def ring(p, x0, x1, y0, y1, w, z_glass, z_front, glass=K_GLASS, kind=K_PART):
    """Rectangular frame of width w, with a pane in it."""
    xi0, xi1 = (x0[0], x0[1] + w), (x1[0], x1[1] - w)
    yi0, yi1 = (y0[0], y0[1] + w), (y1[0], y1[1] - w)
    f, g = Z(z_front), Z(z_glass)
    p.box(x0, xi0, y0, y1, g, f, "fr", kind)
    p.box(xi1, x1, y0, y1, g, f, "fl", kind)
    p.box(xi0, xi1, y0, yi0, g, f, "ft", kind)
    p.box(xi0, xi1, yi1, y1, g, f, "fd", kind)
    if glass is not None:
        p.box(xi0, xi1, yi0, yi1, g, g, "f", glass)


def window(sashes=1, transom=None, bars=False, blind=True, depth=0.13):
    p = Part()
    reveal(p, depth)
    zf, zg = -depth + 0.03, -depth
    ring(p, (L, 0), (R, 0), (B, 0), (T, 0), 0.095, zg, zf)
    for i in range(1, sashes):
        a = i / sashes - 0.5
        p.box((a, -0.065), (a, 0.065), (B, 0.09), (T, -0.09), Z(zg), Z(zf), "flr")
    if transom:
        p.box((L, 0.09), (R, -0.09), (transom, -0.05), (transom, 0.05), Z(zg), Z(zf + 0.015), "ftd")
    if bars:
        for i in range(sashes):
            m = (i + 0.5) / sashes - 0.5
            p.box((m, -0.014), (m, 0.014), (B, 0.09), (T, -0.09), Z(zg), Z(zg + 0.015), "flr")
        for v in (0.36, 0.66):
            p.box((L, 0.09), (R, -0.09), (v, -0.014), (v, 0.014), Z(zg), Z(zg + 0.014), "ftd")
    p.box((L, -0.04), (R, 0.04), (B, -0.035), (B, 0.0), Z(-depth), Z(0.045), "ftdlr", K_OWN, STONE)
    if blind:
        p.box((L, 0.03), (R, -0.03), (T, 0.0, 1.0), (T, 0.0, 0.0), Z(-0.05), Z(-0.05), "f", K_BLIND, (0.80, 0.80, 0.77))
    return p


def _door(depth=0.16):
    p = Part()
    reveal(p, depth, True)
    return p


def build_kit():
    k = {}
    k["win1"] = window(1)
    k["win2"] = window(2)
    k["win3"] = window(3)
    k["win2t"] = window(2, transom=0.70, blind=False)
    k["win2x"] = window(2, bars=True, blind=False)
    k["strip"] = window(4, blind=False)

    p = k["surround"] = Part()  # painted or stone band around an opening, 2 cm proud
    w, f = 0.11, Z(0.022)
    p.box((L, -w), (L, 0), (B, 0), (T, w), Z(0), f, "fl")
    p.box((R, 0), (R, w), (B, 0), (T, w), Z(0), f, "fr")
    p.box((L, 0), (R, 0), (T, 0), (T, w), Z(0), f, "ftd")

    p = k["shutter"] = Part()  # pair of hinged shutters folded back against the wall
    for x0, x1 in (((L, -0.53), (L, -0.05)), ((R, 0.05), (R, 0.53))):
        p.box(x0, x1, (B, 0.0), (T, 0.0), Z(0.01), Z(0.045))
        for i in range(6):
            p.box((x0[0], x0[1] + 0.06), (x1[0], x1[1] - 0.06), (i / 6, 0.04), ((i + 1) / 6, -0.03), Z(0.05), Z(0.05), "f", K_PART, G3(0.72))

    # --- doors: origin at the threshold
    p = k["door1"] = _door()  # solid leaf with a tall glass strip
    ring(p, (L, 0), (R, 0), (B, 0), (T, 0), 0.08, -0.16, -0.12, None)
    p.box((L, 0.08), (R, -0.08), (B, 0.08), (T, -0.08), Z(-0.14), Z(-0.14), "f", K_PART, G3(0.92))
    p.box((0.12, 0), (0.12, 0.17), (B, 0.35), (T, -0.3), Z(-0.13), Z(-0.13), "f", K_GLASS)
    p.box((-0.32, 0), (-0.32, 0.035), (B, 0.75), (B, 1.35), Z(-0.14), Z(-0.08), "flrtd", K_OWN, ZINC)

    p = k["door2"] = _door()  # panelled leaf with three small panes
    ring(p, (L, 0), (R, 0), (B, 0), (T, 0), 0.08, -0.16, -0.12, None)
    p.box((L, 0.08), (R, -0.08), (B, 0.08), (T, -0.08), Z(-0.14), Z(-0.14), "f")
    for y0, y1 in ((0.10, 0.34), (0.40, 0.62)):
        for x0, x1 in ((-0.36, -0.03), (0.03, 0.36)):
            p.box((x0, 0), (x1, 0), (y0, 0), (y1, 0), Z(-0.14), Z(-0.128), "flrtd", K_PART, G3(0.86))
    for i in range(3):
        p.box((-0.36 + i * 0.26, 0), (-0.16 + i * 0.26, 0), (0.70, 0), (0.88, 0), Z(-0.13), Z(-0.13), "f", K_GLASS)
    p.box((-0.40, 0), (-0.40, 0.03), (B, 0.95), (B, 1.12), Z(-0.14), Z(-0.08), "flrtd", K_OWN, ZINC)

    p = k["door3"] = _door()  # leaf with a glazed side light
    ring(p, (L, 0), (0.22, 0), (B, 0), (T, 0), 0.08, -0.16, -0.12, None)
    p.box((L, 0.08), (0.22, -0.08), (B, 0.08), (T, -0.08), Z(-0.14), Z(-0.14), "f")
    p.box((-0.30, 0), (0.02, 0), (0.42, 0), (0.88, 0), Z(-0.13), Z(-0.13), "f", K_GLASS)
    ring(p, (0.22, 0), (R, 0), (B, 0), (T, 0), 0.06, -0.15, -0.12)
    p.box((L, 0.13), (L, 0.16), (B, 0.9), (B, 1.3), Z(-0.14), Z(-0.08), "flrtd", K_OWN, ZINC)

    p = k["door4"] = _door(0.22)  # old two-leaf town house door with a light above
    ring(p, (L, 0), (R, 0), (B, 0), (0.78, 0), 0.07, -0.22, -0.17, None)
    ring(p, (L, 0), (R, 0), (0.78, 0), (T, 0), 0.07, -0.20, -0.17)
    p.box((L, 0.07), (R, -0.07), (B, 0.07), (0.78, -0.07), Z(-0.20), Z(-0.20), "f", K_PART, G3(0.9))
    p.box((0, -0.04), (0, 0.04), (B, 0.0), (0.78, 0), Z(-0.20), Z(-0.155), "flr")
    for x0, x1 in ((-0.41, -0.09), (0.09, 0.41)):
        p.box((x0, 0), (x1, 0), (0.06, 0), (0.28, 0), Z(-0.2), Z(-0.18), "flrtd", K_PART, G3(0.8))
        p.box((x0, 0), (x1, 0), (0.34, 0), (0.72, 0), Z(-0.19), Z(-0.19), "f", K_GLASS)

    p = k["door5"] = _door(0.18)  # block entrance: glazed aluminium, side panel with letter boxes
    ring(p, (L, 0), (0.10, 0), (B, 0), (T, 0), 0.09, -0.18, -0.14)
    p.box((L, 0.09), (0.10, -0.09), (B, 0.09), (B, 0.42), Z(-0.17), Z(-0.15), "ft")
    ring(p, (0.10, 0), (R, 0), (B, 0), (T, 0), 0.06, -0.17, -0.14)
    p.box((0.10, 0.10), (R, -0.10), (B, 0.55), (B, 1.55), Z(-0.17), Z(-0.12), "flrtd", K_OWN, (0.68, 0.69, 0.70))
    for i in range(1, 5):
        p.box((0.10, 0.10), (R, -0.10), (B, 0.55 + i * 0.2), (B, 0.565 + i * 0.2), Z(-0.119), Z(-0.119), "f", K_OWN, DARK)
    p.box((0.04, 0), (0.04, 0.03), (B, 0.7), (B, 1.5), Z(-0.14), Z(-0.08), "flrtd", K_OWN, ZINC)

    # --- garage doors
    p = k["garage1"] = Part()
    reveal(p, 0.10)
    for i in range(5):  # sectional door, grooves between the panels
        p.box((L, 0), (R, 0), (i / 5, 0.012), ((i + 1) / 5, -0.012), Z(-0.10), Z(-0.075), "ftd")
    p.box((L, 0), (R, 0), (B, 0), (T, 0), Z(-0.10), Z(-0.10), "f", K_PART, G3(0.45))
    p.box((0, -0.07), (0, 0.07), (B, 0.78), (B, 0.81), Z(-0.075), Z(-0.05), "ftd", K_OWN, DARK)
    p = k["garage2"] = Part()
    reveal(p, 0.12)
    n = 16
    for i in range(n):  # up-and-over door with vertical ribs
        p.box((i / n - 0.5, 0), ((i + 1) / n - 0.5, 0), (B, 0.02), (T, -0.05), Z(-0.12), Z(-0.12), "f", K_PART, G3(1.0 if i % 2 else 0.86))
    p.box((L, 0), (R, 0), (T, -0.05), (T, 0), Z(-0.12), Z(-0.09), "fd", K_PART, G3(0.9))
    p.box((L, 0), (L, 0.05), (B, 0), (T, -0.05), Z(-0.12), Z(-0.09), "fr", K_PART, G3(0.9))
    p.box((R, -0.05), (R, 0), (B, 0), (T, -0.05), Z(-0.12), Z(-0.09), "fl", K_PART, G3(0.9))
    p.box((0, -0.06), (0, 0.06), (B, 0.85), (B, 0.88), Z(-0.12), Z(-0.08), "ftd", K_OWN, DARK)

    p = k["shop"] = Part()  # shop front: panes and a fascia board for the sign
    reveal(p, 0.12, True)
    ring(p, (L, 0), (R, 0), (B, 0.0), (T, -0.5), 0.07, -0.12, -0.07)
    for a in (-0.18, 0.18):
        p.box((a, -0.035), (a, 0.035), (B, 0.07), (T, -0.57), Z(-0.12), Z(-0.07), "flr")
    p.box((L, 0), (R, 0), (B, 0), (B, 0.32), Z(-0.12), Z(-0.06), "ft")
    p.box((L, -0.06), (R, 0.06), (T, -0.5), (T, 0.02), Z(-0.10), Z(0.07), "lrtd")
    p.box((L, -0.06), (R, 0.06), (T, -0.5), (T, 0.02), Z(0.07), Z(0.07), "f", K_SIGN)
    p = k["awning"] = Part()  # cloth awning: origin above the shop window
    p.quad([(L, 0, B, -0.55, 1, 0, 0), (R, 0, B, -0.55, 1, 0, 0), (R, 0, B, 0, 0, 0.03, 0), (L, 0, B, 0, 0, 0.03, 0)], (0, 0.88, 0.47), K_PART, G3(1))
    p.quad([(R, 0, B, -0.56, 1, 0, 0), (L, 0, B, -0.56, 1, 0, 0), (L, 0, B, -0.01, 0, 0.03, 0), (R, 0, B, -0.01, 0, 0.03, 0)], (0, -0.88, -0.47), K_PART, G3(0.55))
    p.box((L, 0), (R, 0), (B, -0.75), (B, -0.55), (1, 0), (1, 0), "fb", K_PART, G3(0.9))
    p.box((L, 0), (R, 0), (B, -0.03), (B, 0.09), Z(0), Z(0.12), "flrtd", K_OWN, ZINC)
    p = k["signarm"] = Part()  # projecting sign
    p.box((0, -0.05), (0, 0.05), (B, 0), (T, 0), Z(0.12), (1, 0), "flrtdb")
    p.box((0, -0.055), (0, 0.055), (0.2, 0), (0.8, 0), Z(0.2), (1, -0.08), "lr", K_OWN, (0.93, 0.93, 0.9))
    p.box((0, -0.015), (0, 0.015), (T, -0.08), (T, -0.05), Z(0), Z(0.12), "lrtd", K_OWN, ZINC)

    # --- balconies: origin at the top of the slab on the wall
    def slab(p):
        p.box((L, 0), (R, 0), (B, -0.17), (B, 0), Z(-0.02), (1, 0), "flrtd", K_OWN, (0.72, 0.71, 0.68))

    p = k["balcony_rail"] = Part()
    slab(p)
    z1 = (1, -0.04)
    for y0, y1 in (((T, -0.05), (T, 0)), ((B, 0.06), (B, 0.09))):
        p.box((L, 0.03), (R, -0.03), y0, y1, (1, -0.07), z1, "fbtd")
        p.box((L, 0.03), (L, 0.06), y0, y1, Z(0), z1, "lrtd")
        p.box((R, -0.06), (R, -0.03), y0, y1, Z(0), z1, "lrtd")
    for i in range(27):
        a = i / 26
        o = 0.045 - 0.09 * a
        p.box((a - 0.5, o - 0.008), (a - 0.5, o + 0.008), (B, 0.07), (T, -0.03), (1, -0.055), (1, -0.055), "fb")
    for i in range(1, 9):
        for x in ((L, 0.045), (R, -0.045)):
            p.box(x, x, (B, 0.07), (T, -0.03), (i / 9, -0.012), (i / 9, 0.004), "lr")

    p = k["balcony_solid"] = Part()
    slab(p)
    p.box((L, 0), (R, 0), (B, -0.17), (T, -0.05), (1, -0.08), (1, 0.01), "fbt")
    p.box((L, -0.01), (L, 0.07), (B, -0.17), (T, -0.05), Z(0), (1, 0.01), "lrt")
    p.box((R, -0.07), (R, 0.01), (B, -0.17), (T, -0.05), Z(0), (1, 0.01), "lrt")
    p.box((L, 0), (R, 0), (T, 0.0), (T, 0.04), (1, -0.05), (1, -0.01), "fbtd", K_OWN, ZINC)

    p = k["balcony_panel"] = Part()  # steel frame with coloured panels
    slab(p)
    p.box((L, 0.06), (R, -0.06), (B, 0.12), (T, -0.10), (1, -0.05), (1, -0.03), "fb")
    for x in ((L, 0.04), (R, -0.06)):
        p.box(x, (x[0], x[1] + 0.02), (B, 0.12), (T, -0.10), Z(0.06), (1, -0.06), "lr")
    p.box((L, 0), (R, 0), (T, -0.05), (T, 0), (1, -0.07), (1, -0.02), "fbtd", K_OWN, ZINC)
    for a, o0, o1 in ((L, 0.0, 0.05), (R, -0.05, 0.0)):
        p.box((a, o0), (a, o1), (B, 0), (T, 0), (1, -0.07), (1, -0.02), "fblr", K_OWN, ZINC)
        p.box((a, o0), (a, o1), (T, -0.05), (T, 0), Z(0), (1, -0.05), "lrtd", K_OWN, ZINC)

    # --- roof parts
    p = k["gutter"] = Part()  # origin on the roof edge; half box open to the top
    g = 0.115
    p.box((L, 0), (R, 0), (B, -0.10), (B, -0.02), Z(g), Z(g), "f")
    p.box((L, 0), (R, 0), (B, -0.10), (B, -0.02), Z(g - 0.004), Z(g), "b", K_PART, G3(0.45))
    p.quad([(L, 0, B, -0.13, 0, 0.055, 0), (R, 0, B, -0.13, 0, 0.055, 0), (R, 0, B, -0.10, 0, g, 0), (L, 0, B, -0.10, 0, g, 0)], (0, -0.8, 0.6), K_PART, G3(1))
    p.quad([(L, 0, B, -0.10, 0, 0, 0), (R, 0, B, -0.10, 0, 0, 0), (R, 0, B, -0.13, 0, 0.055, 0), (L, 0, B, -0.13, 0, 0.055, 0)], (0, -0.9, -0.4), K_PART, G3(1))
    p.box((L, 0), (R, 0), (B, -0.09), (B, -0.09), Z(0), Z(g), "t", K_PART, G3(0.3))
    p.box((L, 0), (R, 0), (B, -0.10), (B, -0.02), Z(0), Z(g), "lr")

    p = k["downpipe"] = Part()  # H to the gutter, D = distance of the gutter from the wall
    a, z = 0.045, 0.10

    def P(x, ay, oy, az, oz):
        return (0, x, ay, oy, az, oz, 0)
    for x0, z0, x1, z2, nn in ((-a, z, 0, z + a, (-0.7, 0, 0.7)), (0, z + a, a, z, (0.7, 0, 0.7)), (a, z, 0, z - a, (0.7, 0, -0.7)), (0, z - a, -a, z, (-0.7, 0, -0.7))):
        p.quad([P(x0, 0, 0, 0, z0), P(x1, 0, 0, 0, z2), P(x1, 1, -0.55, 0, z2), P(x0, 1, -0.55, 0, z0)], nn, K_PART, G3(1))
        p.quad([P(x0, 1, -0.55, 0, z0), P(x1, 1, -0.55, 0, z2), P(x1, 1, -0.08, 1, z2 - 0.05), P(x0, 1, -0.08, 1, z0 - 0.05)], nn, K_PART, G3(1))

    p = k["chimney"] = Part()
    p.box((L, 0), (R, 0), (B, 0), (T, -0.08), (0, 0), (1, 0), "fblr")
    p.box((L, -0.05), (R, 0.05), (T, -0.08), (T, 0), (0, -0.05), (1, 0.05), "fblrtd", K_OWN, (0.50, 0.49, 0.47))
    p.box((0, -0.09), (0, 0.09), (T, 0), (T, 0.22), (0.5, -0.09), (0.5, 0.09), "fblrt", K_OWN, (0.42, 0.26, 0.20))

    p = k["roofwin"] = Part()  # lies in the roof plane
    p.box((L, -0.07), (R, 0.07), (B, -0.10), (T, 0.10), Z(0.0), Z(0.05), "flrtd", K_PART, G3(0.8))
    p.box((L, 0), (R, 0), (B, 0), (T, 0), Z(0.05), Z(0.09))
    p.box((L, 0.07), (R, -0.07), (B, 0.09), (T, -0.07), Z(0.093), Z(0.093), "f", K_GLASS)

    p = k["solar"] = Part()
    p.box((L, 0.01), (R, -0.01), (B, 0.01), (T, -0.01), Z(0.05), Z(0.11), "flrtd", K_OWN, (0.35, 0.36, 0.38))
    p.box((L, 0.03), (R, -0.03), (B, 0.03), (T, -0.03), Z(0.112), Z(0.112), "f", K_OWN, (0.10, 0.12, 0.19))

    # --- entrance parts
    p = k["canopy"] = Part()
    p.box((L, 0), (R, 0), (B, 0), (B, 0.09), Z(0), (1, 0))
    p.box((L, 0.02), (R, -0.02), (B, 0.09), (B, 0.10), Z(0), (1, -0.02), "t", K_OWN, G3(0.3))
    p = k["canopy_glass"] = Part()
    p.box((L, 0), (R, 0), (B, 0), (B, 0.02), Z(0), (1, 0), "flrtd", K_OWN, (0.55, 0.62, 0.62))
    for x in ((L, 0.12), (R, -0.14)):
        p.box(x, (x[0], x[1] + 0.03), (B, -0.05), (B, 0), Z(0), (1, -0.05), "flrd", K_OWN, ZINC)
    step = (0.60, 0.59, 0.56)
    p = k["step1"] = Part()
    p.box((L, 0), (R, 0), (B, -0.3), (T, 0), Z(0), (1, 0), "flrt", K_OWN, step)
    p = k["step3"] = Part()
    for i in range(3):
        p.box((L, 0), (R, 0), (B, -0.3) if i == 0 else (i / 3, 0), ((i + 1) / 3, 0), Z(0), ((3 - i) / 3, 0), "flrt", K_OWN, step)
    p = k["doorplate"] = Part()  # bell plate, house number, lamp
    p.box((L, 0), (R, 0), (B, 0), (T, 0), Z(0), Z(0.02), "flrtd", K_OWN, ZINC)
    p.box((0, -0.06), (0, 0.06), (T, 0.35), (T, 0.55), Z(0), Z(0.14), "flrtd", K_OWN, (0.92, 0.9, 0.82))
    p.box((0, -0.11), (0, 0.11), (T, 0.05), (T, 0.24), Z(0), Z(0.015), "flrtd", K_OWN, (0.12, 0.18, 0.42))
    p = k["mailbox"] = Part()
    p.box((L, 0), (R, 0), (B, 0), (T, 0), Z(0), (1, 0))
    p.box((L, 0.03), (R, -0.03), (T, -0.10), (T, -0.07), (1, 0.002), (1, 0.002), "f", K_OWN, DARK)
    # --- signs of life
    p = k["bin"] = Part()  # wheeled refuse bin
    p.box((0, -0.25), (0, 0.25), (B, 0.05), (B, 0.95), Z(0.12), Z(0.66), "flr", K_OWN, (0.24, 0.25, 0.26))
    p.box((0, -0.29), (0, 0.29), (B, 0.95), (B, 1.05), Z(0.08), Z(0.74), "flrt")
    p.box((0, -0.28), (0, 0.28), (B, 0.0), (B, 0.2), Z(0.12), Z(0.28), "lr", K_OWN, DARK)
    p = k["flowerbox"] = Part()  # on a window sill
    p.box((L, 0.05), (R, -0.05), (B, 0.0), (B, 0.14), Z(-0.06), Z(0.10), "flrt", K_OWN, (0.36, 0.22, 0.16))
    for i in range(4):
        blob(p, (0, 0.20, 0.03), (0.17, 0.10, 0.10), (0.24, 0.38, 0.15), anchor=((i + 0.5) / 4 - 0.5, 0, 0), seg=5)
        blob(p, (0.03, 0.27, 0.06), (0.09, 0.06, 0.07), (1, 1, 1), K_PART, anchor=((i + 0.5) / 4 - 0.5, 0, 0), seg=5)
    p = k["planter"] = Part()  # tub with a clipped shrub
    p.box((0, -0.19), (0, 0.19), (B, 0), (B, 0.36), Z(0.06), Z(0.44), "flrt", K_PART)
    blob(p, (0, 0.62, 0.25), (0.27, 0.34, 0.27), (0.20, 0.33, 0.14), seg=7)
    p = k["balcony_set"] = Part()  # table, two chairs, a plant
    wood = (0.50, 0.36, 0.24)
    p.box((0, -0.28), (0, 0.28), (B, 0.69), (B, 0.72), (0.5, -0.22), (0.5, 0.22), "flrtdb", K_OWN, wood)
    p.box((0, -0.03), (0, 0.03), (B, 0), (B, 0.69), (0.5, -0.03), (0.5, 0.03), "flrb", K_OWN, DARK)
    for sg in (-1, 1):
        xs = sorted((sg * 0.42, sg * 0.82))
        p.box((0, xs[0]), (0, xs[1]), (B, 0.42), (B, 0.46), (0.5, -0.2), (0.5, 0.2), "flrtdb")
        back = sorted((sg * 0.79, sg * 0.83))
        p.box((0, back[0]), (0, back[1]), (B, 0.46), (B, 0.92), (0.5, -0.2), (0.5, 0.2), "flrtb")
        for z in (-0.18, 0.16):
            for x in (xs[0] + 0.01, xs[1] - 0.03):
                p.box((0, x), (0, x + 0.025), (B, 0), (B, 0.42), (0.5, z), (0.5, z + 0.025), "fr", K_OWN, DARK)
    p.box((R, -0.42), (R, -0.14), (B, 0), (B, 0.3), (1, -0.42), (1, -0.14), "flrtb", K_OWN, (0.52, 0.30, 0.22))
    blob(p, (-0.28, 0.75, -0.28), (0.24, 0.48, 0.24), (0.22, 0.36, 0.15), anchor=(R, 0, 1))
    p = k["laundry"] = Part()  # clothes horse with washing
    for i, (z, h0, c) in enumerate(((-0.22, 0.42, (0.86, 0.86, 0.88)), (0.0, 0.30, (0.30, 0.42, 0.60)), (0.22, 0.38, (0.75, 0.38, 0.34)))):
        for x0, x1 in ((-0.70, -0.24), (-0.18, 0.16), (0.24, 0.68)):
            sh = 0.85 + 0.3 * ((i * 3 + x0) % 1)
            p.box((0, x0), (0, x1), (B, h0), (B, 0.98), (0.5, z), (0.5, z), "fb", K_OWN, tuple(min(1, v * sh) for v in c))
    for z in (-0.25, 0.25):
        p.box((0, -0.75), (0, 0.75), (B, 0.98), (B, 1.0), (0.5, z - 0.01), (0.5, z + 0.01), "fbt", K_OWN, ZINC)
    p = k["stain"] = Part()  # rain streaks below a sill: origin at the sill, H downwards
    p.quad([(L, -0.05, -1, 0, 0, 0.004, 0), (R, 0.05, -1, 0, 0, 0.004, 0), (R, 0.05, 0, -0.03, 0, 0.004, 0), (L, -0.05, 0, -0.03, 0, 0.004, 0)], (0, 0, 1), K_DIRT, G3(1))

    p = k["post"] = Part()
    p.box((L, 0), (R, 0), (B, -0.5), (T, 0), (0, 0), (1, 0), "fblr")
    return k


# ================================================================== GLB
def write_glb(path, nodes, generator="facade_gen"):
    """nodes: (name, material, {attribute: (array, componentType, type, normalized)}, triangles, translation, scale)"""
    chunks, views, accs, meshes, gl_nodes, mats = [], [], [], [], [], []
    offset = 0
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}

    def add(arr, target, ctype, typ, norm=False, bounds=False):
        nonlocal offset
        arr = np.ascontiguousarray(arr)
        data = arr.tobytes()
        v = {"buffer": 0, "byteOffset": offset, "byteLength": len(data), "target": target}
        if target == 34962:
            v["byteStride"] = arr.dtype.itemsize * arr.shape[1]
        views.append(v)
        pad = (-len(data)) % 4
        chunks.append(data + b"\0" * pad)
        offset += len(data) + pad
        a = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(arr), "type": typ}
        if norm:
            a["normalized"] = True
        if bounds:
            a["min"] = [float(x) for x in arr[:, :ncomp[typ]].min(0)]
            a["max"] = [float(x) for x in arr[:, :ncomp[typ]].max(0)]
        accs.append(a)
        return len(accs) - 1

    for name, mat, attrs, idx, tr, sc in nodes:
        if mat not in mats:
            mats.append(mat)
        small = len(next(iter(attrs.values()))[0]) < 65536
        prim = {"mode": 4, "material": mats.index(mat), "attributes": {
            k: add(a, 34962, ct, ty, nm, k == "POSITION") for k, (a, ct, ty, nm) in attrs.items()}}
        prim["indices"] = add(np.asarray(idx).astype("<u2" if small else "<u4").reshape(-1), 34963, 5123 if small else 5125, "SCALAR")
        meshes.append({"name": name, "primitives": [prim]})
        nd = {"name": name, "mesh": len(meshes) - 1}
        if tr is not None:
            nd["translation"], nd["scale"] = [float(v) for v in tr], [float(sc)] * 3
        gl_nodes.append(nd)
    doc = {
        "asset": {"version": "2.0", "generator": generator},
        "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0, "scenes": [{"nodes": list(range(len(gl_nodes)))}], "nodes": gl_nodes, "meshes": meshes,
        "materials": [{"name": m, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.9}} for m in mats],
        "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": offset}],
    }
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    body = b"".join(chunks)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(body)))
        f.write(struct.pack("<I4s", len(js), b"JSON") + js)
        f.write(struct.pack("<I4s", len(body), b"BIN\0") + body)
