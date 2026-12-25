"""Motorway roadside: the official kilometre along each motorway, from the kilometre stones of OpenStreetMap (highway=milestone, distance=…).

    uv run tools/bake/motorway/roadside/km.py <strip.pkl> <out.json>

Writes for every motorway points every 50 m: {ref: [[x, z, km, metres to the nearest stone], …]}; both carriageways.
"""
import json
import pickle
import re
import sys
from collections import defaultdict

import numpy as np
import shapely


# motorways without a single stone in the map: a sensible start, NOT the official value (x, z, km there, the way it counts up as (dx, dz))
STARTS = {"A 59": (330, -3710, 45.0, (0, 1)), "A 535": (12679, -21592, 0.0, (0, 1))}


def chains(ways):
    """Carriageways of one motorway: ways that follow one another, joined."""
    start, ends = defaultdict(list), defaultdict(int)
    for w in ways:
        start[w[3][0]].append(w)
        ends[w[3][-1]] += 1
    left = {w[0] for w in ways}
    out = []
    for w in sorted(ways, key=lambda w: ends[w[3][0]] > 0):
        if w[0] not in left:
            continue
        line = [w[2]]
        left.discard(w[0])
        while True:
            on = [o for o in start[w[3][-1]] if o[0] in left]
            if not on:
                break
            d = w[2][-1] - w[2][-2]
            w = max(on, key=lambda o: float(np.dot(d, o[2][1] - o[2][0]) / (np.hypot(*d) * np.hypot(*(o[2][1] - o[2][0])) + 1e-9)))
            left.discard(w[0])
            line.append(w[2][1:])
        p = np.concatenate(line)
        out.append(p[np.concatenate([[True], np.hypot(*np.diff(p, axis=0).T) > 0.01])])
    return out


def main(src, dst):
    strip = pickle.load(open(src, "rb"))
    by = defaultdict(list)
    for w in strip["ways"]:
        if w[1].get("highway") == "motorway" and w[1].get("oneway") != "-1":
            for r in re.findall(r"A \d+", w[1].get("ref", "")):
                by[r].append(w)
    stones = []
    for _, t, x, z in strip["nodes"]:
        if t.get("highway") == "milestone":
            m = re.match(r"\s*(\d+(?:[.,]\d+)?)", t.get("distance", ""))
            if m:
                stones.append((x, z, float(m[1].replace(",", "."))))
    S = np.array(stones)
    out = {}
    for ref, ways in sorted(by.items()):
        parts = []
        for p in chains(ways):
            g = shapely.LineString(p)
            d = shapely.distance(g, shapely.points(S[:, :2]))
            k = np.flatnonzero(d < 30)
            parts.append((g, shapely.line_locate_point(g, shapely.points(S[k, :2])), S[k, 2], d[k]))
        # which way it counts: neighbours on one carriageway tell (stones of a crossing motorway do not fit their neighbours)
        rows, good = [], 0
        for g, s, km, d in parts:
            fit = lambda sign, i: sum(abs(km[j] - km[i] - sign * (s[j] - s[i]) / 1000) < 0.12 + abs(s[j] - s[i]) * 2e-5 for j in range(len(s)) if j != i and abs(s[j] - s[i]) < 8000)
            if not len(s):
                continue
            votes = {sign: [fit(sign, i) for i in range(len(s))] for sign in (1, -1)}
            sign = 1 if sum(votes[1]) >= sum(votes[-1]) else -1
            ok = np.array([n > 0 for n in votes[sign]])
            if not ok.any():
                continue
            good += int(ok.sum())
            a = np.arange(0, g.length, 50.0)
            j = np.abs(a[:, None] - s[ok][None]).argmin(1)
            km_a = km[ok][j] + sign * (a - s[ok][j]) / 1000
            q = shapely.get_coordinates(shapely.line_interpolate_point(g, a))
            rows += [[round(float(x), 1), round(float(z), 1), round(float(v), 3), round(float(abs(m)))] for (x, z), v, m in zip(q, km_a, a - s[ok][j])]
        if not rows and ref in STARTS:
            x, z, km0, up = STARTS[ref]
            for g, *_ in parts:
                a = np.arange(0, g.length, 50.0)
                q = shapely.get_coordinates(shapely.line_interpolate_point(g, a))
                sign = 1 if np.dot(q[-1] - q[0], up) > 0 else -1
                s0 = shapely.line_locate_point(g, shapely.Point(x, z))
                rows += [[round(float(p[0]), 1), round(float(p[1]), 1), round(float(max(0.0, km0 + sign * (v - s0) / 1000)), 3), 99999] for p, v in zip(q, a)]
        out[ref] = rows
        v = [r[2] for r in rows]
        print(ref, len(parts), "carriageways,", good, "stones,", f"km {min(v):.1f} to {max(v):.1f}" if v else "no stones", flush=True)
    json.dump(out, open(dst, "w"), separators=(",", ":"))


if __name__ == "__main__":
    main(*sys.argv[1:])
