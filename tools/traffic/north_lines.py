#!/usr/bin/env python3
"""Adds the bus lines north of the four districts to regions/de-0211-duesseldorf/content/traffic/city-lines.json.

The lines of 2005 (city_lines.py) end where that research ended, at the edge of the south. North of it the lines are
today's from the map, under today's numbers: a line of 2005 that the map still has is led on from its cut end, and
lines the south does not have come whole. Night, express, replacement and neighbouring towns' lines are left out.
Running it again changes nothing. Afterwards: moved_lanes.py --write (lanes set by hand).
Usage: north_lines.py <lines.json of tools/bake/transit.py for the whole city: AREA -13000,-14000,6000,4000> <city-lines.json>
"""
import json
import math
import sys

from city_lines import fine, length, within

# metres that count as the cut end of a line of 2005, and how far today's way may be from it there
EDGE_Z, EDGE_X, NEAR = -4500, -3690, 30
REFS = {"721", "722", "723", "725", "726", "729", "730", "733", "734", "736", "737", "738", "752", "754", "756", "758", "760", "776",
        "780", "782", "785", "805", "807", "812", "815", "817", "828", "829", "833", "834", "835", "836", "863"}


def read(l):
    x = z = 0
    pts = []
    for dx, dz in zip(l["steps"][::2], l["steps"][1::2]):
        x, z = x + dx, z + dz
        pts.append((x / 10, z / 10))
    return pts


def write(pts):
    last, steps = (0, 0), []
    for x, z in pts:
        p = (round(x * 10), round(z * 10))
        steps += [p[0] - last[0], p[1] - last[1]]
        last = p
    return steps


def nearest(pts, x, z):
    """Metres along the line and away from it."""
    s, best = 0.0, (1e9, 0.0)
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        dx, dz = bx - ax, bz - az
        n = math.hypot(dx, dz) or 1e-9
        k = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / n / n))
        best = min(best, (math.hypot(ax + dx * k - x, az + dz * k - z), s + k * n))
        s += n
    return best[1], best[0]


def cut(pts, a, b):
    """The part between two places along the line."""
    s, out = 0.0, []
    for p, q in zip(pts, pts[1:]):
        n = math.dist(p, q) or 1e-9
        for k in ((a - s) / n, (b - s) / n):
            if 0 < k < 1:
                out.append((s + k * n, (p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k)))
        if a <= s <= b:
            out.append((s, p))
        s += n
    if a <= s <= b:
        out.append((s, pts[-1]))
    return [p for _, p in sorted(out)]


def main():
    src, target = sys.argv[1:]
    old = json.load(open(target))
    old["lines"] = [l for l in old["lines"] if not l.get("north")]
    today = []
    for l in json.load(open(src))["lines"]:
        if l["mode"] != "bus" or l["ref"] not in REFS:
            continue
        for d in l["directions"]:
            for k, run in enumerate(d["runs"]):
                pts = list(zip(run["line"][::2], run["line"][1::2]))
                stops = [{"name": s["name"], "s": round(s["s"]), "side": s.get("side", "right")} for s in d["stops"] if s["run"] == k]
                today.append({"ref": l["ref"], "to": (d["to"] or d["stops"][-1]["name"]).replace("Düsseldorf ", "").replace("Hauptbahhof", "Hauptbahnhof"), "stops": stops, "pts": pts})
    today.sort(key=lambda r: -length(r["pts"]))
    for l in old["lines"]:
        for end in (True, False):
            pts = read(l)
            e, e2 = (pts[-1], pts[-2]) if end else (pts[0], pts[1])
            if e[1] > EDGE_Z and e[0] > EDGE_X:
                continue
            for t in (t for t in today if t["ref"] == l["ref"]):
                (s, off), (s2, _) = nearest(t["pts"], *e), nearest(t["pts"], *e2)
                whole = length(t["pts"])
                if off > NEAR or (s2 < s) != end:
                    continue
                if end and whole - s > 100:
                    more = cut(t["pts"], s + 1, whole)
                    base = length(pts) + math.dist(pts[-1], more[0]) - s - 1
                    l["stops"] += [{**q, "s": round(q["s"] + base)} for q in t["stops"] if q["s"] > s + 5]
                    pts += more
                    l["to"] = t["to"] or l["to"]
                elif not end and s > 100:
                    more = cut(t["pts"], 0, s - 1)
                    base = s - 1 + math.dist(more[-1], pts[0])
                    l["stops"] = [q for q in t["stops"] if q["s"] < s - 5] + [{**q, "s": round(q["s"] + base)} for q in l["stops"]]
                    pts = more + pts
                else:
                    continue
                l["steps"] = write(pts)
                print("on ", l["ref"], l["to"], round(length(pts)), "m, joined", round(off, 1), "m aside")
                break
    kept = [{"ref": l["ref"], "pts": read(l)} for l in old["lines"]]
    for t in today:
        # a line the south has: only the part beyond its edge, if that is not driven yet
        south = [k for k in kept if k["ref"] == t["ref"] and not k.get("north")]
        if south or length(t["pts"]) < 2500 or any(k["ref"] == t["ref"] and within(fine(t["pts"]), fine(k["pts"])) for k in kept):
            continue
        kept.append({"ref": t["ref"], "pts": t["pts"], "north": True})
        old["lines"].append({"ref": t["ref"], "mode": "bus", "to": t["to"], "north": True, "stops": t["stops"], "steps": write(t["pts"])})
        print("new", t["ref"], t["to"], round(length(t["pts"])), "m", len(t["stops"]), "stops")
    json.dump(old, open(target, "w"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
