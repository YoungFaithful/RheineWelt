# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2"]
# ///
"""Paint on what stands along the motorways: abutments, wings, piers, portals, noise walls (mostly their backs), legs of gantries,
backs of signs, and what roadworks leave standing. All from our own atlas (atlas.py).

    uv run tools/bake/motorway/weeds/graffiti.py <stretch folder> [strip.pkl]

After roadside and structures, before merge.py. With the map data (strip.pkl) there is more of it near where people live.
Writes graffiti/<square>.json (format: docs/dev/motorway-weeds.md, src/world/motorway/graffiti.ts) and layers/graffiti.json.
"""
import json
import pickle
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

import common as co
from common import T

#: pieces of paint in one square at most
MOST = 160
OFF = 0.02  # metres before the wall
#: heights in metres, how high a hand reaches
SIZE = {"piece": (1.5, 2.3), "throw": (0.9, 1.6), "tag": (0.35, 0.8), "scrawl": (0.35, 0.7), "patch": (0.9, 1.5)}
REACH = 2.7
#: numbers of colour sets in src/world/motorway/graffiti.ts
FILLED, LINES, ROLLERS = range(0, 8), range(8, 13), range(13, 16)


class Paint:
    def __init__(self, folder, strip=None):
        self.folder, self.w = folder, co.Ways(folder)
        atlas = json.loads((Path(__file__).resolve().parents[4] / "public/textures/graffiti/graffiti.json").read_text())
        self.cells = {}
        for i, c in enumerate(atlas["cells"]):
            self.cells.setdefault(c["kind"], []).append((i, c["at"][2] / c["at"][3]))
        self.homes = None
        if strip:
            p = [w[2] for w in pickle.load(open(strip, "rb"))["ways"] if w[1].get("highway") in ("residential", "living_street", "pedestrian")]
            self.homes = cKDTree(np.concatenate(p)) if p else None
        self.out, self.count = [], Counter()

    def town(self, x, z):
        """0.3 in open country to 1 where streets of houses are near."""
        return 0.6 if self.homes is None else 0.3 + 0.7 * min(1.0, len(self.homes.query_ball_point([x, z], 450)) / 120)

    # ------------------------------------------------------------------
    def fill(self, length, height, share, r):
        """Lays paint along a surface: → [(from, foot, wide, high, cell, colours, age)]. `share`: of the places that get something."""
        x, out = r.uniform(0.1, 1.5), []
        while x < length - 0.5:
            room = length - x - 0.1
            if r.random() > share:
                x += r.uniform(0.8, 3.5)
                continue
            u = r.random()
            kind = "piece" if u < 0.18 and room > 4 and height > 1.8 else "throw" if u < 0.46 and room > 2 and height > 1.2 else "scrawl" if u > 0.9 else "tag"
            i, aspect = self.cells[kind][r.integers(len(self.cells[kind]))]
            h = min(r.uniform(*SIZE[kind]), height, room / aspect)
            if h < 0.25:
                break
            w, age = h * aspect, r.beta(1.3, 1.6)
            y = r.uniform(0, max(0, min(REACH, height) - h)) * (0.4 if kind in ("piece", "throw") else 1)
            colours = int(r.choice(FILLED if kind in ("piece", "throw") else LINES))
            out.append((x, y, w, h, i, colours, age))
            if age > 0.55 and r.random() < 0.55:  # half of it rolled over by the cleaners, and somebody was there again
                j, _ = self.cells["patch"][r.integers(2)]
                ph, pw = min(h * r.uniform(0.7, 1.05), height), w * r.uniform(0.45, 0.8)
                px = x + r.uniform(0, w - pw)
                out.append((px, min(y + r.uniform(-0.05, 0.15), height - ph) if height > ph else 0, pw, ph, j, int(r.choice(ROLLERS)), r.uniform(0, 0.3)))
                if r.random() < 0.4:
                    i, aspect = self.cells["tag"][r.integers(len(self.cells["tag"]))]
                    th = min(0.5, ph * 0.6, pw / aspect)
                    out.append((px + 0.1 * pw, y + 0.2, th * aspect, th, i, int(r.choice(LINES)), r.uniform(0, 0.4)))
            x += w * r.uniform(0.75, 1.0) + r.exponential(0.8)
        return out

    def put(self, name, spot, at, foot):
        """`at(metres)` → (x, z) on the surface; bent at the metres `at.bends`."""
        x, y, w, h, cell, colours, age = spot
        s = np.unique(np.concatenate([[x, x + w], [b for b in at.bends if x + 0.02 < b < x + w - 0.02]]))
        p = np.array([at(v) for v in s])
        y0 = foot + y
        self.out.append((p.mean(0), [cell, colours, round(float(age), 2), round(float(y0), 2), round(float(y0 + h), 2)] + [round(float(v), 3) for q, u in zip(p, (s - x) / w) for v in (*q, u)], cell))
        self.count[name] += 1

    def flat(self, name, corner, u, v, n, share, r):
        """A rectangle whose foot may lie under the ground: paint starts above it."""
        L = float(np.linalg.norm(u))
        d = u / L
        g = self.w.ground(np.array([(corner + d * s + n * 0.5)[[0, 2]] for s in np.linspace(0, L, max(2, int(L)))]))
        g = np.where(np.isnan(g), corner[1], g)
        # along sloping ground in pieces of about the same height
        for a, b in pieces(g, L):
            foot = max(corner[1], g[a:b].max()) + 0.12
            top = corner[1] + v[1] - 0.15
            s0, s1 = L * a / len(g), L * b / len(g)
            if top - foot < 0.6 or s1 - s0 < 0.8:
                continue
            at = lambda s, s0=s0: (corner + d * (s0 + s) + n * OFF)[[0, 2]]  # noqa: E731
            at.bends = ()
            for spot in self.fill(s1 - s0, min(top - foot, 3.2), share, r):
                self.put(name, spot, at, foot)

    def round(self, name, x, z, radius, foot, top, share, r):
        """Something small round a pillar."""
        if r.random() > share or top - foot < 1.2:
            return
        turn, R = r.uniform(0, 2 * np.pi), radius + OFF
        kind = "tag" if r.random() < 0.75 else "scrawl"
        i, aspect = self.cells[kind][r.integers(len(self.cells[kind]))]
        w = min(R * 2.6, 0.7 * aspect)
        # an eight-sided drum: the paint bends where its corners are
        side = 2 * np.pi / 8
        first = np.ceil(turn / side) * side
        at = lambda s: (x + corner(R, turn - s / R) * np.cos(turn - s / R), z + corner(R, turn - s / R) * np.sin(turn - s / R))  # noqa: E731
        at.bends = [(turn - a) * R for a in first - side * np.arange(1, 9)]
        self.put(name, (0, r.uniform(0.5, 1.4), w, w / aspect, i, int(r.choice(LINES)), r.beta(1.3, 1.6)), at, foot)

    # ------------------------------------------------------------------
    def bridges(self):
        faces, piers = co.faces(self.folder, self.w)
        for c, u, v, n in faces:
            m = c + u / 2
            r = co.rng("paint face", *np.round(m))
            self.flat("bridge", c, u, v, n, (0.4 + 0.5 * self.town(m[0], m[2])) * r.uniform(0.6, 1.15), r)
        for x, z, rad, top in piers:
            g = self.w.ground(np.array([[x, z]]))[0]
            if not np.isnan(g):
                self.round("pier", x, z, rad, g, top, 0.35 + 0.5 * self.town(x, z), co.rng("paint pier", round(x), round(z)))
        self.found = (len(faces), len(piers))

    def walls(self, lines):
        for e in lines["walls"]:
            p = np.array(e["points"], float)
            q, s_ = p[:, [0, 2]], co.along(p)
            face = e.get("face")
            for back in (False, True):
                d = q[-1] - q[0]
                n = np.array([-d[1], d[0]])
                # n = right of the line; the road lies there or on the other side
                if face:
                    road = np.asarray(face, float) @ n > 0
                else:
                    road = self.nearer(q, n)
                right = road != back
                P = q if right else q[::-1]
                Y = p[:, 1] if right else p[::-1, 1]
                S = s_ if right else s_[-1] - s_[::-1]
                t = np.gradient(P, axis=0)
                t /= np.hypot(*t.T)[:, None] + 1e-9
                P = P + np.stack([-t[:, 1], t[:, 0]], 1) * (0.075 + OFF)
                r = co.rng("paint wall", *np.round(P[0]), back)
                at = lambda s, P=P, S=S: (np.interp(s, S, P[:, 0]), np.interp(s, S, P[:, 1]))  # noqa: E731
                at.bends = S
                x = 0.0
                while x < S[-1] - 4:  # in groups, with long clean stretches
                    m = at(x)
                    near = self.town(*m)
                    x += r.exponential((45 if back else 13) / near)
                    long = min(r.uniform(5, 22), S[-1] - x)
                    if long < 2 or self.w.square(at(x)) is None:
                        continue
                    y = np.interp(np.linspace(x, x + long, 9), S, Y).max()
                    for a, *spot in self.fill(long, min(e["height"] - 0.3, 3), 0.75 if back else 0.68, r):
                        self.put("wall back" if back else "wall front", (x + a, *spot), at, y + 0.2)

    def nearer(self, q, n):
        """Is the nearest motorway to the right of this wall?"""
        m = q[len(q) // 2]
        best = min((l for l in self.w.paved if l.fast), key=lambda l: l.geom.distance(co.shapely.Point(m)))
        s, _, _ = best.local(m[None])
        return bool((best.at(s)[0] - m) @ n > 0)

    def small(self, lines):
        for x, y, z, rad, h in (f[:5] for f in lines["feet"]):
            if h > 6 and rad >= 0.15:
                self.round("gantry leg", x, z, rad + 0.04, y, y + h, 0.4 * self.town(x, z), co.rng("paint leg", round(x), round(z)))
        for e in lines["works"]:
            for f in filter(None, map(co.rectangle, e.get("faces", []))):
                r = co.rng("paint works", *np.round(f[0]))
                self.flat("works", *f, 0.4, r)
        for t in self.w.squares:
            f = self.folder / "roadside" / f"{t}.json"
            for s in json.loads(f.read_text())["signs"] if f.exists() else []:
                _, middle, w, h = s["face"][:4]
                r = co.rng("paint sign", round(s["x"]), round(s["z"]))
                if w < 1.4 or r.random() > 0.45 * self.town(s["x"], s["z"]):
                    continue
                c, d = np.cos(s["r"]), np.sin(s["r"])
                i, aspect = self.cells["tag"][r.integers(len(self.cells["tag"]))]
                th = min(r.uniform(0.35, 0.7), h * 0.6, w * 0.8 / aspect)
                x0 = r.uniform(-w / 2, w / 2 - th * aspect)
                behind = 0.03 - (s["posts"][0][2] if s["posts"] else 0)
                at = lambda v: (s["x"] + c * (x0 + v) + d * behind, s["z"] - d * (x0 + v) + c * behind)  # noqa: B023,E731
                at.bends = ()
                self.put("sign back", (0, r.uniform(0, 0.3) * h, th * aspect, th, i, int(r.choice(LINES)), r.beta(1.3, 1.6)), at, s["y"] + middle - h / 2 + 0.1)

    def run(self):
        lines = co.read_lines(self.folder)
        self.bridges()
        self.walls(lines)
        self.small(lines)
        out = self.folder / "graffiti"
        out.mkdir(exist_ok=True)
        for f in out.glob("*"):
            f.unlink()
        tiles, size = [], 0
        for t in self.w.squares:
            mine = [d for q, d, _ in self.out if f"{int(q[0] // T)}_{int(q[1] // T)}" == t]
            if not mine:
                continue
            text = json.dumps({"v": 1, "paint": mine[:MOST]}, separators=(",", ":"))
            (out / f"{t}.json").write_text(text)
            tiles.append(t)
            size += len(text)
            print(f"  {t}: {len(mine)} pieces of paint, {max(0, len(mine) - MOST)} over the budget, {sum(2 * ((len(d) - 5) // 3 - 1) for d in mine)} triangles, {len(text)} bytes")
        (self.folder / "layers").mkdir(exist_ok=True)
        (self.folder / "layers" / "graffiti.json").write_text(json.dumps({"graffiti": {"path": "graffiti", "tiles": tiles, "bytes": size}}))
        print(f"{self.w.stretch}: {dict(self.count)} on {self.found[0]} faces, {self.found[1]} round piers, {len(lines['walls'])} walls; {size / 1e3:.0f} kB")


def corner(R, a):
    """Metres from the middle of an eight-sided drum (corners at multiples of 45°) to its face, corners at R."""
    side = np.pi / 4
    return R * np.cos(side / 2) / np.cos((a % side) - side / 2) + OFF


def pieces(g, length):
    a = 0
    for b in range(1, len(g) + 1):
        if b == len(g) or np.ptp(g[a:b + 1]) > 0.5:
            yield a, b
            a = b


if __name__ == "__main__":
    Paint(Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else None).run()
