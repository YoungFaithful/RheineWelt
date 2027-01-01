#!/usr/bin/env python3
"""Guard rails and concrete edges of a bridge that the barrier layer has set on the ground under it.

The map draws the rail of a bridge as a line like any other, and `barriers/` stores no height: the game sets each run on the ground below its
points. Where the line belongs to a road on a deck, that is the slope or the road under the bridge. The deck brings its own rail and edge, so
the line is left out there (src/world/barriers/on-decks.ts). A line belongs to a deck when it runs along the deck's road, not more than BESIDE
metres from its edge, the deck lies more than RISE metres over the ground, and no road on the ground runs along it nearer. A concrete wall that
does so for more than half its length is the edge of the bridge from end to end and goes as a whole.
Not touched: what a rule placed, railings (they come from content/railings.json, which counts them by tile), retaining walls, noise barriers,
garden walls and fences.

python3 deck_barriers.py WORLD --out regions/de-0211-duesseldorf/content/barriers/on-decks.json     (numpy)
"""
import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np

TILE, CELL = 500, 8
BESIDE, RISE, ALONG = 6.0, 0.7, math.cos(math.radians(15))
STEP, GAP, LEAST = 0.5, 2.0, 1.5
CAR = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link",
       "residential", "unclassified", "living_street", "service", "busway"}


class World:
    def __init__(self, folder):
        self.dir, self.heights = folder, {}
        self.sorts, self.roads, width = {}, defaultdict(set), {}
        for f in sorted((folder / "tiles").glob("*/data.json")):
            d = json.loads(f.read_text())
            self.sorts |= {b["id"]: (b["kind"], b.get("type")) for b in d["barriers"]}
            for r in d["roads"]:
                width[r["id"]] = r["width"]
                if r["class"] in CAR and not r.get("bridge") and not r.get("tunnel"):
                    for a, u, n in pieces(r["line"]):
                        for s in np.arange(0, n + 4, 4):
                            self.roads[cell(a + u * min(s, n))].add((*a, *u, n, r["width"] / 2))
        self.decks = defaultdict(list)
        for d in json.loads((folder / "bridges/crossings.json").read_text())["upperLines"]:
            p = np.array(d["line"], float)
            if len(p) < 2:
                continue
            u = np.gradient(p[:, [0, 2]], axis=0)
            u /= np.maximum(np.hypot(*u.T), 1e-9)[:, None]
            half = max(width.get(w, 4) for w in d["ways"]) / 2
            for (x, y, z), (ux, uz) in zip(p, u):
                self.decks[cell((x, z))].append((x, z, ux, uz, y, half))

    def ground(self, x, z):
        t = (math.floor(x / TILE), math.floor(z / TILE))
        if t not in self.heights:
            f = self.dir / f"tiles/{t[0]}_{t[1]}/height.bin"
            h = np.fromfile(f, "<f4") if f.exists() else None
            self.heights[t] = h if h is None else h.reshape(round(len(h) ** 0.5), -1)
        h = self.heights[t]
        if h is None:
            return math.nan
        n = len(h) - 1
        return float(h[round((z - t[1] * TILE) / TILE * n), round((x - t[0] * TILE) / TILE * n)])

    def on_deck(self, x, z, u):
        """Does a line through here, in this direction, belong to a deck over the ground?"""
        i, j = cell((x, z))
        near = [(i + a, j + b) for a in range(-2, 3) for b in range(-2, 3)]
        deck = min(((math.hypot(q[0] - x, q[1] - z) - q[5], q[4]) for k in near for q in self.decks.get(k, ()) if abs(u[0] * q[2] + u[1] * q[3]) > ALONG), default=None)
        if deck is None or deck[0] > BESIDE or not deck[1] - self.ground(x, z) > RISE:
            return False
        for k in near:
            for ax, az, ux, uz, n, half in self.roads.get(k, ()):
                if abs(u[0] * ux + u[1] * uz) > ALONG:
                    s = min(n, max(0, (x - ax) * ux + (z - az) * uz))
                    if math.hypot(ax + ux * s - x, az + uz * s - z) - half < deck[0]:
                        return False
        return True

    def may(self, run):
        kind, sort = self.sorts.get(run.get("id"), ("", None))
        if run["from"] != "map" or run.get("retain"):
            return False
        return run["t"] == "guard" or (kind == "wall" and sort == "concrete")


def cell(p):
    return math.floor(p[0] / CELL), math.floor(p[1] / CELL)


def pieces(line):
    p = np.array(line, float).reshape(-1, 2)
    for a, b in zip(p, p[1:]):
        n = float(np.hypot(*(b - a)))
        if n > 0.01:
            yield a, (b - a) / n, n


def spans(world, line):
    """What of a line belongs to a deck: [from, to], metres along it."""
    out, at = [], 0.0
    for a, u, n in pieces(line):
        k = max(1, round(n / STEP))
        for i in range(k):
            if world.on_deck(*(a + u * n * (i + 0.5) / k), u):
                f, t = at + n * i / k, at + n * (i + 1) / k
                if out and f - out[-1][1] < GAP:
                    out[-1][1] = t
                else:
                    out.append([f, t])
        at += n
    # no stump of a rail is left at an end
    return [[0 if f < LEAST else round(f, 1), round(at + 0.1, 1) if at - t < LEAST else round(t, 1)] for f, t in out if t - f >= LEAST]


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("world", type=Path)
    a.add_argument("--out", type=Path, required=True)
    a = a.parse_args()
    world, found, metres = World(a.world), defaultdict(list), defaultdict(float)
    runs = [(f.stem, r, sum(n for *_, n in pieces(r["line"]))) for f in sorted((a.world / "barriers").glob("*_*.json")) for r in json.loads(f.read_text())["runs"] if world.may(r)]
    outs = [spans(world, r["line"]) for _, r, _ in runs]
    share = defaultdict(lambda: [0.0, 0.0])
    for (_, r, n), out in zip(runs, outs):
        share[r["id"]][0] += sum(min(t, n) - s for s, t in out)
        share[r["id"]][1] += n
    for (tile, r, n), out in zip(runs, outs):
        on, whole = share[r["id"]]
        if r["t"] != "guard" and on > whole / 2:
            out = [[0, round(n + 0.1, 1)]]
        if out:
            found[tile].append([r["t"], *r["line"][:2], *r["line"][-2:], out])
            metres[r["t"]] += sum(min(t, n) - s for s, t in out)
    text = ",\n".join(f'    "{t}": [\n' + ",\n".join("      " + json.dumps(r) for r in rows) + "\n    ]" for t, rows in found.items())
    about = "Made by tools/bake/full_area/deck_barriers.py. By tile: sort, first and last point of a run, and what of it belongs to a bridge, metres along it."
    a.out.write_text(f'{{\n  "about": "{about}",\n  "tiles": {{\n{text}\n  }}\n}}\n')
    print(sum(map(len, found.values())), "runs in", len(found), "tiles;", {k: round(v) for k, v in metres.items()})


if __name__ == "__main__":
    main()
