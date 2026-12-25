#!/usr/bin/env python3
"""Which roads are closed to cars by something mapped on them: adds `blocked` to the road entries of a world's tiles/*/data.json.

    python3 tools/bake/full_area/blocked.py --world <folder> [--dry]

"blocked": [{"x": -4203.1, "z": -1642.4, "by": "bollard"}, ...]   by: bollard, gate, lift_gate, block, cycle_barrier, log, turnstile
Streets closed for now with concrete barriers (closed.json) get by "block" and "why": "closed: ..."; take the line out of
closed.json, build the barriers again and run this again, and the street is open.
Only on roads a car could take; absent = nothing mapped. The road is cut AT these points, not over its whole length.
Whether a gate stands open is not in the map: `by` lets the game decide. Running it again gives the same result.
Never run it on a joined world (its tiles are links into the frozen copies): the script stops there.
"""
import argparse
import json
import math
from collections import Counter
from pathlib import Path

BY = {"bollard", "gate", "lift_gate", "block", "cycle_barrier", "log", "turnstile"}
NO_CAR = {"footway", "cycleway", "path", "steps", "bridleway", "construction"}
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--dry", action="store_true")
a = ap.parse_args()


def off(p, line):
    best = 1e9
    for x0, z0, x1, z1 in zip(line[::2], line[1::2], line[2::2], line[3::2]):
        dx, dz = x1 - x0, z1 - z0
        t = max(0, min(1, ((p["x"] - x0) * dx + (p["z"] - z0) * dz) / ((dx * dx + dz * dz) or 1)))
        best = min(best, math.hypot(x0 + t * dx - p["x"], z0 + t * dz - p["z"]))
    return best


def crossing(p, q, line):
    """Where the barrier p-q crosses the road, or None."""
    for x0, z0, x1, z1 in zip(line[::2], line[1::2], line[2::2], line[3::2]):
        a, b, c, d = x1 - x0, z1 - z0, q[0] - p[0], q[1] - p[1]
        det = a * d - b * c
        if abs(det) < 1e-9:
            continue
        t, u = ((p[0] - x0) * d - (p[1] - z0) * c) / det, ((p[0] - x0) * b - (p[1] - z0) * a) / det
        if 0 <= t <= 1 and 0 <= u <= 1:
            return round(x0 + t * a, 1), round(z0 + t * b, 1)


LIST = json.loads((Path(__file__).parent / "closed.json").read_text())
CLOSED, OPEN = LIST["lines"], {o["id"] for o in LIST["open"]}  # open: mapped gates a car may pass
used = Counter()
n, ways = Counter(), set()
for d in sorted((a.world / "tiles").iterdir()):
    if d.is_symlink():
        raise SystemExit(f"{d} is a link: run this on the copy it points to, before that copy is frozen")
    f = d / "data.json"
    doc = json.loads(f.read_text())
    pts = [p for p in doc["points"] if p["kind"] in BY and p.get("id") not in OPEN]
    for r in doc["roads"]:
        r.pop("blocked", None)
        if r["class"] in NO_CAR:
            continue
        hit = [{"x": p["x"], "z": p["z"], "by": p["kind"]} for p in pts if off(p, r["line"]) < 0.3]
        for k, c in enumerate(CLOSED):
            if c.get("on", r["id"]) != r["id"] and (r.get("bridge") or r.get("tunnel")):  # another street above or below the closed one
                continue
            at = crossing(c["line"][:2], c["line"][2:], r["line"])
            if at:
                hit.append({"x": at[0], "z": at[1], "by": "block", "why": c["why"]})
                used[k] += 1
                print("  closed", r["id"], r["class"], r.get("name"), at, c["why"])
        if hit:
            r["blocked"] = hit
            ways.add(r["id"])
            n.update((h["by"], r["class"]) for h in hit)
    if not a.dry:
        f.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
print(f"{len(ways)} ways blocked at {sum(n.values())} points")
for k, c in enumerate(CLOSED):
    if not used[k]:
        print("  no road crosses the barrier", c)
for (by, cls), k in n.most_common():
    print(f"  {k:5d} {by} on {cls}")
