# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely", "mapbox-earcut"]
# ///
"""A church with the body the city's building model has for it (switch `cityBodies`, docs/dev/house-models.md): tower, nave, aisles, apse.

    uv run tools/assets/house-models/city_body.py --read <folder of read squares> [--place herz-jesu]

<folder> has <square>.npz with `tri` (n, 3, 3: x, y, z of the game), `house` (index into `ids`) and `kind` (3 = underside), read from the
city's 3D Tiles. Writes <place>.glb (far) and <place>-near.glb to public/models/house-models/. The far level is also what is solid.
Source of the bodies: Landeshauptstadt Duesseldorf, Vermessungs- und Katasteramt, 3D-Stadtmodell, dl-de/zero-2-0. Its pictures are not in the
files: windows, bands and clocks below are drawn by hand at places measured on them.
"""
import argparse
import sys
from collections import Counter
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools/bake/landmarks"))
from geom import Frame, Mesh, Op, band, box, fill, lin, oval, write_glb  # noqa: E402

BRICK, SLATE, FLAT = lin("#9A6F64"), lin("#6E757A"), lin("#77736D")
STONE, DARK, LOUVRE, DOOR = lin("#DDD5C8"), lin("#26282B"), lin("#5A5650"), lin("#5B2E25")
NIGHT = (.10, .07, .035)  # light behind the windows


def closed(tri):
    """The body must have no open edge, or one sees into it."""
    key = np.unique(np.round(tri.reshape(-1, 3), 2), axis=0, return_inverse=True)[1].reshape(-1, 3)
    edges = Counter(tuple(sorted(e)) for t in key for e in (t[[0, 1]], t[[1, 2]], t[[2, 0]]) if e[0] != e[1])
    return not any(n % 2 for n in edges.values())


def body(m, tri, kind, ground):
    """Walls of brick, slopes of slate, level roofs of felt; what lies below the ground is left out."""
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    up = n[:, 1] / np.maximum(np.linalg.norm(n, axis=1), 1e-9)
    floor = (kind == 3) & (tri[:, :, 1].max(1) < ground)
    roof = up > .17
    flat = up > .995
    m.group = "body"
    for mat, those, col in (("brick", ~roof & ~floor, BRICK), ("slate", roof & ~flat, SLATE), ("bitumen", flat, FLAT)):
        m.add(mat, tri[those], col)


class Wall:
    """A wall by the place of its left lower corner as seen from outside and the way it looks."""

    def __init__(self, m, x, z, look):
        self.m = m
        self.fr = Frame((x, 0, z), (look[1], 0, -look[0]))

    def opening(self, t, w, y0, y1, mat="glass", rise=None, frame=.16):
        """A window with a round head, before the wall by a hand's breadth; near also its frame of brick, bars or louvres."""
        m, fr = self.m, self.fr
        op = Op(t, w, y0, y1, w / 2 if rise is None else rise, 4 if m.far else 10)
        ring = op.ring()
        if mat == "glass":
            # the middle of the pane only: the material draws curtains towards its sides
            uv = (t - 5 * w, t + 5 * w, y0 - 20 * (y1 - y0), y1 + .2 * (y1 - y0))
            fill(m, "glass", fr, [ring], .03, NIGHT, uvbox=uv)
        else:
            fill(m, "trim", fr, [ring], .03, DOOR if mat == "door" else DARK)
        if m.far:
            return
        band(m, "brick" if mat != "door" else "trim", fr, ring, op.grow(frame, 0).ring(), 0, .1, BRICK if mat != "door" else STONE, skip_first=True)
        if mat == "louvre":
            for y in np.arange(y0 + .2, y1 - w * .4, .32):
                box(m, "trim", fr, t - w / 2, t + w / 2, y, y + .1, .03, .09, LOUVRE, "ftd")
        elif mat == "glass":
            for y in np.arange(y0 + .5, y1 - .2, .55):
                half = w / 2 if y < y1 - w / 2 else 0
                if half:
                    box(m, "trim", fr, t - half, t + half, y, y + .035, .03, .055, DARK, "f")
            box(m, "trim", fr, t - .02, t + .02, y0, y1 - .05, .03, .055, DARK, "f")
        else:
            box(m, "trim", fr, t - .025, t + .025, y0, y1 - .05, .03, .06, DARK, "flr")
        if mat == "glass":
            box(m, "trim", fr, t - w / 2 - .15, t + w / 2 + .15, y0 - .16, y0, 0, .16, STONE, "flrtd")

    def stripe(self, t0, t1, y0, y1, out=.12):
        box(self.m, "trim", self.fr, t0 - out, t1 + out, y0, y1, 0, out, STONE, "ft" + ("" if self.m.far else "lrd"))

    def panel(self, t, w, y0, y1):
        box(self.m, "trim", self.fr, t - w / 2, t + w / 2, y0, y1, 0, .05, STONE, "f" + ("" if self.m.far else "lrt"))

    def clock(self, t, y, r):
        """A white face with a dark rim; hands at ten past ten."""
        m, fr, seg = self.m, self.fr, 12 if self.m.far else 32
        fill(m, "trim", fr, [oval(t, y, r, r, seg)], .06, STONE)
        if m.far:
            return
        band(m, "trim", fr, oval(t, y, r, r, seg), oval(t, y, r + .09, r + .09, seg), 0, .12, DARK)
        for k in range(12):
            a = np.radians(30 * k)
            tick(m, fr, t, y, a, r * .8, r * .93, .035)
        tick(m, fr, t, y, np.radians(-55), -.1, r * .55, .05)
        tick(m, fr, t, y, np.radians(60), -.1, r * .8, .035)


def tick(m, fr, t, y, a, r0, r1, half):
    """A bar on a clock face, `a` clockwise from the top."""
    d, s = np.array([np.sin(a), np.cos(a)]), np.array([np.cos(a), -np.sin(a)])
    c = np.array([t, y])
    fill(m, "trim", fr, [np.array([c + d * r0 - s * half, c + d * r0 + s * half, c + d * r1 + s * half, c + d * r1 - s * half])], .08, DARK)


S, N, W, E = (-.269, .963), (.269, -.963), (-.963, -.269), (.963, .269)


def herz_jesu(m):
    """Brick church with a tower under a rhombic roof (Urdenbach). Heights above the sea."""
    m.group = "looks"
    south, north = Wall(m, -103.56, 350.5, S), Wall(m, -94.38, 345.19, N)
    west, east = Wall(m, -101.53, 343.2, W), Wall(m, -96.42, 352.49, E)
    for wall, long in ((south, 7.42), (north, 7.42), (west, 7.58), (east, 7.58)):
        mid = long / 2
        wall.clock(mid, 70.7, .92)
        wall.stripe(0, long, 68.65, 69.05)
        wall.stripe(0, long, 61.3, 61.7)
        for t in (mid - 1.35, mid + 1.35):
            wall.opening(t, 1.35, 64.8, 67.4, "louvre")
            wall.panel(t, 1.6, 61.9, 64.6)
    west.stripe(0, 7.58, 54.0, 54.4)
    north.stripe(0, 7.42, 54.0, 54.4)
    west.opening(3.8, 1.5, 56.1, 59.0, "louvre")
    north.opening(3.7, 1.0, 56.2, 59.4, "louvre")
    west.opening(3.8, 2.0, 40.5, 44.6, "door")
    aisle = 32.24
    for wall, turned in ((Wall(m, -99.17, 358.76, S), False), (Wall(m, -62.44, 347.06, N), True)):
        for t in (4.25, 10.25, 22.3, 28.4):
            wall.opening(aisle - t if turned else t, 1.25, 44.3, 47.2)
    nave = 32.47
    for wall, turned in ((Wall(m, -97.85, 354.01, S), False), (Wall(m, -63.54, 351.87, N), True)):
        for t in (4.3, 10.3, 16.2, 22.3, 28.4):
            for k in (-1.2, -.4, .4, 1.2):
                wall.opening((nave - t if turned else t) + k, .5, 51.45, 52.7, frame=.08)
    Wall(m, -86.04, 363.97, S).opening(2.16, 1.7, 40.5, 44.6, "door")
    sacristy = Wall(m, -70.46, 372.78, S)
    for t in (2.95, 4.15, 5.35, 6.55):
        sacristy.opening(t, 1.0, 43.1, 44.9, rise=0)


PLACES = {"herz-jesu": dict(square="-1_0", ids=("DENW20AL00008NJe", "DENW20AL00008Nwa"), at=(-80, 40.9, 355), looks=herz_jesu)}
MATERIALS = {k: {"rough": .9} for k in ("brick", "slate", "bitumen", "trim", "glass")}


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--read", type=Path, required=True)
    p.add_argument("--place", choices=PLACES, default="herz-jesu")
    a = p.parse_args()
    place = PLACES[a.place]
    data = np.load(a.read / f"{place['square']}.npz")
    ids = [str(i) for i in data["ids"]]
    mine = np.isin(data["house"], [ids.index(i) for i in place["ids"]])
    tri, kind, at = data["tri"][mine].astype(float), data["kind"][mine], np.array(place["at"], float)
    if not closed(tri):
        sys.exit(f"{a.place}: the city's body has open edges; look at it before it is used")
    print(a.place, len(tri), "triangles read, closed, foot", round(tri[:, :, 1].min(), 2), "top", round(tri[:, :, 1].max(), 2))
    out = ROOT / "public/models/house-models"
    for far, name in ((True, f"{a.place}.glb"), (False, f"{a.place}-near.glb")):
        m = Mesh(far)
        m.base = at[1]
        body(m, tri, kind, at[1])
        place["looks"](m)
        used = {k[1] for k in m.b}
        got = write_glb(out / name, m, at, {k: v for k, v in MATERIALS.items() if k in used}, "house-models")
        print(name, got, (out / name).stat().st_size, "bytes")


if __name__ == "__main__":
    main()
