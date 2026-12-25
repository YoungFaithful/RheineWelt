#!/usr/bin/env python3
"""All bus lines of 2005 with their whole way, for the buses that drive wherever the player is (src/traffic/roam.ts).

Writes per line and direction every connected piece as [x, z, x, z, …] in decimetres of the world, each point as the
step from the one before, with the stops as metres along the piece. A shorter variant that only drives a part of
another one of the same line is left out. No bounds: what the world does not have is cut off while playing.
Usage: city_lines.py <lines-2005.json> <out.json>
"""
import json
import math
import sys


def length(p):
    return sum(math.dist(a, b) for a, b in zip(p, p[1:]))


def within(short, long, reach=12.0):
    """Does the short one run along the long one, the same way?"""
    at, hits = 0, 0
    for x, z in short:
        k = next((i for i in range(at, len(long)) if math.dist((x, z), long[i]) < reach), None)
        if k is not None:
            at, hits = k, hits + 1
    return hits > 0.85 * len(short)


def fine(p, step=8.0):
    out = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, math.ceil(math.dist(a, b) / step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


def main():
    src, target = sys.argv[1:]
    data = json.load(open(src))
    runs = []
    for l in data["lines"]:
        if l["mode"] != "bus":
            continue
        for d in l["directions"]:
            for k, run in enumerate(d["runs"]):
                line = run["line"]
                pts = list(zip(line[::2], line[1::2]))
                stops = [{"name": s.get("name2005", s["name"]), "s": round(s["s"]), "side": s["side"]} for s in d["stops"] if s["run"] == k]
                runs.append({"ref": l["ref"], "to": d["to"], "stops": stops, "pts": pts})
    runs.sort(key=lambda r: -length(r["pts"]))
    kept = []
    for r in runs:
        if length(r["pts"]) > 400 and not any(q["ref"] == r["ref"] and within(fine(r["pts"]), fine(q["pts"])) for q in kept):
            kept.append(r)
    kept.sort(key=lambda r: (r["ref"], r["to"]))
    lines = []
    for r in kept:
        last, steps = (0, 0), []
        for x, z in r["pts"]:
            p = (round(x * 10), round(z * 10))
            steps += [p[0] - last[0], p[1] - last[1]]
            last = p
        lines.append({"ref": r["ref"], "mode": "bus", "to": r["to"], "stops": r["stops"], "steps": steps})
        print(r["ref"], r["to"], round(length(r["pts"])), "m", len(r["stops"]), "stops")
    json.dump({"credit": data["credit"], "lines": lines}, open(target, "w"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
