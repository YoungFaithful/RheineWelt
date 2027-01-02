# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2"]
# ///
"""Works out the heights of all lines of the trains anew, so that they ride on the rails and decks that a finished world has.

  uv run tools/traffic/rail_heights.py <joined world> <region folder> [--write] [--cache <folder>] [--profiles <out.json>]

Where a line runs, its stops and speeds stay. Every 2 m the heights it could have are looked up: the rails drawn there, the decks, the
ground, a line already done on the same track, and the height it has now. Of these the way is chosen that climbs no steeper than
a train of its kind does and leaves out as few of the drawn rails as it can. So a train follows a ramp or a flying junction, but not the
rails that a culvert or a bank under a bridge pulls down, nor those that lie on a motorway. Outside the world the height at its edge goes
on. In the tubes of the light rail and along the platforms of the S-Bahn (rails/stations.json has its heights from the lines) the
height stays as it is.
rail_held.json lists the places that wait for the bake. With "hold" the lines keep their old height there, as the right one would hide the train
in ground not dug yet; without it they take the new one all the same. Anywhere else the old height stays too where the new one would lie
deeper in the ground. Once a new bake has dug a place, take it off the list and run this again on the heights of before.
With --write also writes tests/fixtures/rail-decks.json: the decks of the bridges each line rides on, for the unit test.
"""
import json
import math
import pickle
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

from world_at import drawn, ground, in_tube, look_into, solid, tops

args = sys.argv[1:]


def option(name):
    return args[args.index(name) + 1] if name in args else None


world, region = Path(args[0]), Path(args[1])
look_into(world, region)
STEP = 2.0
# Steepest climb over 20 m. Railway: 4 % is the most the German railway rules (EBO § 7) allow a branch line, and the ramps of the flying
# junctions here are that steep; half a percent more for the ground, which is known every 2 m only. A tram climbs more: 7 % leaves the
# steepest ramps of the lines (6 % at the tunnel mouths) a margin. The same two numbers are in tests/unit/rail-heights.test.ts.
STEEP = {"tram": 0.07, "sbahn": 0.045}
OVER_GROUND = {"tram": 0.03, "sbahn": 0.20}  # rails.py
OVER_DECK = {"tram": 0.03, "sbahn": 0.17}
# What a place costs by where its height comes from, a place left out, and a metre up or down
COST = {"kept": 0.0, "done": -0.2, "rail": 0.0, "deck": 0.6, "ground": 0.8, "dip": 0.3, "now": 1.2}
LEFT_OUT, CLIMB = 1.5, 0.3
# Under a bridge a railway needs room: a height with a deck so near over it (metres) costs more than to go straight on. Not for trams:
# a footway's ramp hangs lower than that over the U79 at (-7889, -13205)
ROOM, NO_ROOM = (0.5, 4.2), 3.0
BACK = 60  # places
WIDE = {"tram": 5, "sbahn": 20}  # metres each side over which it is evened
GAUGE = np.concatenate((np.arange(0.66, 0.87, 0.04),))
FILES = [("tram", "content/traffic/tram-lines.json"), ("", "content/traffic/rails/lines.json"), ("tram", "content/underground/lines.json")]
HELD = json.load(open(Path(__file__).with_name("rail_held.json")))
# Where the new height is deeper in the ground than this and deeper than the old one, the old one stays, and so much to each side (metres)
BURIED, DEEPER, ASIDE, LIFTED = 0.3, 0.05, 10, 60
PLATFORMS = [p for s in json.load(open(region / "content/traffic/rails/stations.json"))["stations"] for p in s["platforms"]]


def along(P):
    return np.concatenate(([0], np.cumsum(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 2])))))


def at_platform(x, z):
    for p in PLATFORMS:
        t = (x - p["x"]) * p["dx"] + (z - p["z"]) * p["dz"]
        if -5 < t < p["step"] * (len(p["y"]) - 1) + 5 and abs(-(x - p["x"]) * p["dz"] + (z - p["z"]) * p["dx"]) < 14:
            return True
    return False


def together(hs, near=0.12):
    """Heights nearer to each other than `near` as one."""
    out = []
    for h in sorted(hs):
        if out and h - out[-1][-1] < near:
            out[-1].append(h)
        else:
            out.append([h])
    return [sum(g) / len(g) for g in out]


def looked_up(kind, x, y, z):
    """Per place: (rails, decks, ground or None, stays as it is)."""
    got = []
    for i in range(len(x)):
        g = ground(x[i], z[i])
        if g is None:
            got.append(([], [], None, False))  # outside the world: straight on from its edge
            continue
        if in_tube(x[i], y[i], z[i]) or (kind == "sbahn" and at_platform(x[i], z[i])):
            got.append(([], [], None, True))
            continue
        a, b = max(0, i - 1), min(len(x) - 1, i + 1)
        n = math.hypot(x[b] - x[a], z[b] - z[a]) or 1
        dx, dz = (x[b] - x[a]) / n, (z[b] - z[a]) / n
        rays = [(-dz * w * s, dx * w * s) for s in (-1, 1) for w in GAUGE]
        left, right = [], []
        for k, h, w in tops(drawn, x[i], z[i], y[i], rays, 9, 9):
            if w.endswith("rail") and "steel" not in w:
                (left if k < len(GAUGE) else right).append(h)
        rails = [(p + q) / 2 for p in together(left) for q in together(right) if abs(p - q) < 0.25]
        decks = [h for h in together([h for _, h, w in tops(solid, x[i], z[i], y[i], [(0.02, 0.01)], 9, 9) if w == "solid"]) if h > g + 0.6]
        got.append((rails, decks, g, False))
    return got


def pulled(s, h, steep, reach=70):
    """Places where the drawn rails are pulled down into a hole or up onto something: no train could follow them from both sides."""
    out = np.zeros(len(s), bool)
    ok = ~np.isnan(h)
    for i in np.flatnonzero(ok):
        for sign in (1, -1):
            a = ok & (s < s[i]) & (s > s[i] - reach)
            b = ok & (s > s[i]) & (s < s[i] + reach)
            if a.any() and b.any():
                need = min((sign * h[a] - steep * (s[i] - s[a])).max(), (sign * h[b] - steep * (s[b] - s[i])).max())
                out[i] |= need > sign * h[i] + 0.25
    return out


def through_dips(s, g, steep, most=0.9):
    """Heights a tram can follow through a dip or over a hump whose edges are steeper than it climbs: half a little over the ground, half a
    little in it. NaN where that would be more than `most` metres off the ground."""
    out = np.full(len(s), np.nan)
    ok = np.flatnonzero(~np.isnan(g))
    # single points of the ground that stick out count for nothing
    g = np.array([np.median(g[max(0, i - 2):i + 3]) for i in range(len(g))])
    ok = ok[~np.isnan(g[ok])]
    for i in ok:
        near = ok[np.abs(s[ok] - s[i]) < 60]
        cone = steep * np.abs(s[near] - s[i])
        h = ((g[near] - cone).max() + (g[near] + cone).min()) / 2
        if abs(h - g[i]) < most:
            out[i] = h
    return out


DONE = defaultdict(list)


def done_here(x, z, dx, dz):
    got = []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for a, b, h in DONE.get((int(x // 2) + i, int(z // 2) + j), ()):
                if abs(-(a - x) * dz + (b - z) * dx) < 0.45 and abs((a - x) * dx + (b - z) * dz) <= 1.05:
                    got.append(h)
    return together(got, 0.05)


def held(name, x, z, hold):
    """The places of this line on the list of what waits for the bake."""
    out = np.zeros(len(x), bool)
    for p in HELD:
        if p["hold"] != hold or not name.startswith(tuple(p["lines"])):
            continue
        a, b = (np.hypot(x - q[0], z - q[1]) for q in (p["from"], p["to"]))
        if max(a.min(), b.min()) < 25:
            i, j = sorted((int(a.argmin()), int(b.argmin())))
            out[i:j + 1] = True
    return out


def work(ref, to, kind, P, seen):
    """The new heights; a second time with the old ones kept where the first ones lie deeper in the ground."""
    at, x, y, _, z = placed = sampled(P)
    keep, free = (held(f"{ref} {to}", x, z, h) for h in (True, False))
    for _ in range(4):
        v = chosen(kind, placed, [(r, d, g, st or bool(k)) for (r, d, g, st), k in zip(seen, keep)])
        deep = np.array([g is not None and v[i] < g + OVER_GROUND[kind] - BURIED and v[i] < y[i] - DEEPER and not any(abs(h - v[i]) < 0.2 for h in r) for i, (r, _, g, _) in enumerate(seen)])
        deep &= ~free & ~keep
        if not deep.any():
            break
        for i in np.flatnonzero(deep):
            keep |= np.abs(at - at[i]) <= ASIDE
    # an old height that climbs more than a train can: its foot is lifted, so that nothing sinks deeper
    for i in np.flatnonzero(keep):
        near = np.abs(at - at[i]) <= LIFTED
        v[near] = np.maximum(v[near], v[i] - STEEP[kind] * 0.95 * np.abs(at[near] - at[i]))
    return finished(ref, placed, v, keep)


def sampled(P):
    s = along(P)
    at = np.append(np.arange(0, s[-1], STEP), s[-1])
    x, y, z = (np.interp(at, s, P[:, i]) for i in range(3))
    return at, x, y, None, z


def chosen(kind, placed, seen):
    at, x, y, _, z = placed
    steep = STEEP[kind] * 0.95
    first = np.array([min(r, key=lambda h: abs(h - v)) if r else np.nan for (r, _, _, _), v in zip(seen, y)])
    bad = pulled(at, first, STEEP[kind])
    dips = through_dips(at, np.array([np.nan if g is None else g for _, _, g, _ in seen]), steep) if kind == "tram" else None
    nodes, where = [], []
    for i, (rails, decks, g, stays) in enumerate(seen):
        if g is None and not stays:
            continue
        where.append(at[i])
        if stays:
            nodes.append((np.array([y[i]]), np.array([COST["kept"]])))
            continue
        a, b = max(0, i - 1), min(len(x) - 1, i + 1)
        n = math.hypot(x[b] - x[a], z[b] - z[a]) or 1
        c = [(h, COST["done"]) for h in done_here(x[i], z[i], (x[b] - x[a]) / n, (z[b] - z[a]) / n)]
        c += [(h, COST["rail"]) for h in rails if not (bad[i] and h == first[i])]
        c += [(h + OVER_DECK[kind], COST["deck"]) for h in decks] + [(g + OVER_GROUND[kind], COST["ground"]), (y[i], COST["now"])]
        # not near a bridge or a tunnel: there the way has to meet the deck or the tube, not the cutting beside it
        if dips is not None and abs(dips[i] - g) > 0.05 and not any(q[1] or q[3] for q in seen[max(0, i - 60):i + 61]):
            c.append((dips[i] + OVER_GROUND[kind], COST["dip"]))
        c = [(h, k + NO_ROOM * (kind == "sbahn" and k > 0 and any(h + ROOM[0] < d < h + ROOM[1] for d in decks))) for h, k in c]
        nodes.append((np.array([h for h, _ in c]), np.array([k for _, k in c])))
    # the cheapest way through
    best, back = [], []
    for i, (h, c) in enumerate(nodes):
        cost, prev = c + LEFT_OUT * i, [None] * len(h)
        lo = max(0, i - BACK)
        if i:
            hs = np.concatenate([nodes[j][0] for j in range(lo, i)])
            cs = np.concatenate([best[j] + LEFT_OUT * (i - j - 1) for j in range(lo, i)])
            ds = np.concatenate([np.full(len(nodes[j][0]), where[i] - where[j]) for j in range(lo, i)])
            who = [(j, k) for j in range(lo, i) for k in range(len(nodes[j][0]))]
            for k in range(len(h)):
                up = np.abs(h[k] - hs)
                way = cs + CLIMB * up + 200 * np.maximum(0, up - steep * ds - 0.006)
                q = int(way.argmin())
                if way[q] + c[k] < cost[k]:
                    cost[k], prev[k] = way[q] + c[k], who[q]
        best.append(cost)
        back.append(prev)
    i = min(range(max(0, len(nodes) - BACK), len(nodes)), key=lambda j: best[j].min() + LEFT_OUT * (len(nodes) - 1 - j))
    node, way = (i, int(best[i].argmin())), []
    while node:
        way.append((where[node[0]], nodes[node[0]][0][node[1]]))
        node = back[node[0]][node[1]]
    way = np.array(way[::-1])
    new = np.interp(at, way[:, 0], way[:, 1])
    # evened, as a train does not hop; where the height stays the old one comes back within the same width
    stays = np.array([q[3] for q in seen])
    even = np.arange(0, at[-1] + 0.5, 0.5)
    v = np.interp(even, at, new)
    n = WIDE[kind]
    for _ in range(2):
        v = np.convolve(np.pad(v, n, mode="edge"), np.ones(2 * n + 1) / (2 * n + 1), "valid")
    v = np.interp(at, even, v)
    far = np.full(len(at), np.inf)
    if stays.any():
        far = np.abs(at[:, None] - at[stays][None]).min(1) if stays.sum() < 6000 else far
    w = np.clip(far / (2 * WIDE[kind]), 0, 1)
    w = w * w * (3 - 2 * w)
    return y * (1 - w) + v * w


def finished(ref, placed, v, keep):
    at, x, y, _, z = placed
    for a, b, h in zip(x, z, v):
        DONE[int(a // 2), int(b // 2)].append((a, b, h))
    grade = np.array([(np.interp(q + 10, at, v) - np.interp(q - 10, at, v)) / 20 for q in at[(at > 10) & (at < at[-1] - 10)]])
    worst = int(np.abs(grade).argmax())
    k = int(np.searchsorted(at, at[at > 10][0] + 0)) + worst
    print(f"{ref:5s} {len(at) * STEP / 1000:5.1f} km, moved by more than 10 cm on {(np.abs(v - y) > 0.1).sum() * STEP:6.0f} m, most {np.abs(v - y).max():5.2f} m, steepest {np.abs(grade).max() * 100:4.1f} % at ({x[k]:.0f}, {z[k]:.0f}), kept for the bake {keep.sum() * STEP:4.0f} m", flush=True)
    return at, x, y, v, z


def written(P, speed, at, v):
    """The points of the line with their new heights, and new points where a straight line between them would be off by more than 2 cm."""
    s = along(P)
    keep = {round(float(q), 3): i for i, q in enumerate(s)}
    marks = sorted(keep)
    more = []

    def split(a, b):
        inside = at[(at > a + 0.6) & (at < b - 0.6)]
        if not len(inside):
            return
        va, vb = np.interp([a, b], at, v)
        off = np.abs(np.interp(inside, at, v) - (va + (vb - va) * (inside - a) / (b - a)))
        if off.max() > 0.02:
            m = float(inside[off.argmax()])
            more.append(m)
            split(a, m)
            split(m, b)

    for a, b in zip(marks, marks[1:]):
        split(a, b)
    line, fast = [], []
    for q in sorted([(float(q), i) for i, q in enumerate(s)] + [(m, None) for m in more], key=lambda q: q[0]):
        i = q[1]
        xz = (P[i, 0], P[i, 2]) if i is not None else (np.interp(q[0], s, P[:, 0]), np.interp(q[0], s, P[:, 2]))
        line += [round(float(xz[0]), 2), round(float(np.interp(q[0], at, v)), 2), round(float(xz[1]), 2)]
        fast.append(speed[i] if i is not None else fast[-1])
    return line, fast


def main():
    cache = Path(option("--cache")) if option("--cache") else None
    only = option("--only")
    profiles, decks = {}, {}
    docs = {f: json.load(open(region / f)) for _, f in FILES}
    for _, f in FILES:
        for n, l in enumerate(docs[f]["lines"]):
            if only and f"{l['ref']}" not in only.split(","):
                continue
            kind, P = l["kind"], np.array(l["line"]).reshape(-1, 3)
            s = along(P)
            at = np.append(np.arange(0, s[-1], STEP), s[-1])
            keep = cache and cache / f"{Path(f).parent.name}-{Path(f).stem}-{n}.pickle"
            if keep and keep.exists():
                seen = pickle.load(open(keep, "rb"))
            else:
                seen = looked_up(kind, *(np.interp(at, s, P[:, i]) for i in range(3)))
                if keep:
                    pickle.dump(seen, open(keep, "wb"))
            if "--look" in args:
                continue
            at, x, y, v, z = work(l["ref"], l["to"], kind, P, seen)
            profiles[f"{l['ref']} {l['to']}"] = [[round(float(q), 2) for q in row] for row in zip(at, x, z, y, v)], [[[round(h, 2) for h in r], [round(h, 2) for h in d], g and round(g, 2)] for r, d, g, _ in seen]
            for i in range(0, len(at), 5):
                _, ds, g, stays = seen[i]
                on = [h for h in ds if abs(h + OVER_DECK[kind] - v[i]) < 0.6 and h > g + 1.2]
                if on and not stays:
                    h = min(on, key=lambda h: abs(h - v[i]))
                    decks.setdefault(f"{l['ref']} {l['to']}", []).append([round(float(x[i]), 1), round(float(z[i]), 1), round(h, 2)])
            l["line"], l["speed"] = written(P, l["speed"], at, v)
    if option("--profiles"):
        json.dump(profiles, open(option("--profiles"), "w"))
    if "--write" in args:
        for f, d in docs.items():
            json.dump(d, open(region / f, "w"), ensure_ascii=False, separators=(",", ":"))
        json.dump({"credit": "heights of decks in the finished world, from Geobasis NRW, dl-de/zero-2-0, and OpenStreetMap, ODbL 1.0", "decks": decks}, open("tests/fixtures/rail-decks.json", "w"), separators=(",", ":"))


main()
