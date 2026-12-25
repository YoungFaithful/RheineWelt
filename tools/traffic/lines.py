#!/usr/bin/env python3
"""Cuts the 2005 lines (transit/lines-2005.json) to the baked area for the moving traffic.

Writes regions/de-0211-duesseldorf/content/traffic/lines.json: per line and direction the pieces inside the bounds, as
[x, z, x, z, …] in world metres, with the stops as metres along the piece.
Usage: lines.py <lines-2005.json> <world manifest.json> <out.json>
"""
import json
import math
import sys

BUSES = ("778", "779", "730", "789")
TRAMS = ("701",)


def cut(line, b):
    """Pieces of the polyline inside the bounds: (points, metres of the whole line at the piece's start)."""
    pts = [(line[i], line[i + 1]) for i in range(0, len(line), 2)]
    out, cur, start, s = [], [], 0.0, 0.0
    inside = lambda x, z: b["x0"] <= x <= b["x1"] and b["z0"] <= z <= b["z1"]
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        length = math.hypot(bx - ax, bz - az)
        t0, t1, d = 0.0, 1.0, (bx - ax, bz - az)
        for p, q in ((-d[0], ax - b["x0"]), (d[0], b["x1"] - ax), (-d[1], az - b["z0"]), (d[1], b["z1"] - az)):
            if p == 0:
                if q < 0:
                    t0, t1 = 1.0, 0.0
            elif p < 0:
                t0 = max(t0, q / p)
            else:
                t1 = min(t1, q / p)
        if t0 < t1:
            if not cur:
                cur, start = [(ax + d[0] * t0, az + d[1] * t0)], s + length * t0
            cur.append((ax + d[0] * t1, az + d[1] * t1))
        if cur and (t0 >= t1 or t1 < 1 or not inside(bx, bz)):
            out.append((cur, start))
            cur = []
        s += length
    if cur:
        out.append((cur, start))
    return out


def main():
    src, manifest, target = sys.argv[1:]
    data = json.load(open(src))
    b = json.load(open(manifest))["bounds"]
    lines = []
    for l in data["lines"]:
        if l["ref"] not in BUSES + TRAMS:
            continue
        for d in l["directions"]:
            for k, run in enumerate(d["runs"]):
                for pts, start in cut(run["line"], b):
                    length = sum(math.dist(p, q) for p, q in zip(pts, pts[1:]))
                    stops = [{"name": st.get("name2005", st["name"]), "s": round(st["s"] - start, 1), "side": st["side"]} for st in d["stops"] if st["run"] == k and 0 <= st["s"] - start <= length]
                    if length < 150:
                        continue
                    lines.append({"ref": l["ref"], "mode": l["mode"], "to": d["to"], "note": d.get("note"), "length": round(length, 1), "stops": stops, "line": [round(v, 1) for p in pts for v in p]})
    json.dump({"credit": data["credit"], "lines": lines}, open(target, "w"), ensure_ascii=False, separators=(",", ":"))
    for l in lines:
        print(l["ref"], l["to"], l["note"] or "", l["length"], "m", [(s["name"], s["s"], s["side"]) for s in l["stops"]], l["line"][:2], l["line"][-2:])


main()
