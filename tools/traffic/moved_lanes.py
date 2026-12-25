"""Bus lines follow lanes that were set by hand.

`tools/bake/roads_overrides.json` replaces the mapped middle line of some ways. The bus lines keep the map's course and
then lie beside the lane: the bus finds no way. This puts the new course into the lines, stops included.

    python3 tools/traffic/moved_lanes.py [--write]

The hand-set lanes have the map's points one for one, each moved by a few metres: that is how they are found.

Run it again after an override changed and after lines.py or city_lines.py made the lines anew.
"""
import json, math, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NEAR = 4.5  # metres


def lengths(p):
    s = [0.0]
    for a, b in zip(p, p[1:]):
        s.append(s[-1] + math.dist(a, b))
    return s


def along(p, s):
    t = lengths(p)
    for i in range(1, len(p)):
        if s <= t[i] or i == len(p) - 1:
            k = (s - t[i - 1]) / ((t[i] - t[i - 1]) or 1)
            return p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k


def nearest(p, q, a, b):
    """Metres along p, between a and b, nearest to q."""
    n = max(1, int((b - a) / 0.1))
    return min((a + (b - a) * i / n for i in range(n + 1)), key=lambda s: math.dist(along(p, s), q))


def moved(p, stops, ways):
    """The course with every old lane replaced, and the stops' new metres."""
    changed = 0
    for new in ways:
        n = len(new)
        for i in range(len(p) - n + 1):
            if all(math.dist(p[i + k], new[k]) < NEAR for k in range(n)) and p[i:i + n] != new:
                before = lengths(p)
                q = p[:i] + new + p[i + n:]
                after = lengths(q)
                a, b = before[i], before[i + n - 1]
                a2, b2 = after[i], after[i + len(new) - 1]
                for s in stops:
                    if s["s"] >= b:
                        s["s"] = round(s["s"] + b2 - b, 1)
                    elif s["s"] > a:
                        s["s"] = round(nearest(q, along(p, s["s"]), a2, b2), 1)
                p, changed = q, changed + 1
                break
    return p, changed


def main():
    write = "--write" in sys.argv
    pairs = lambda l: [(l[i], l[i + 1]) for i in range(0, len(l), 2)]
    ways = [pairs(v["line"]) for v in json.loads((ROOT / "tools/bake/roads_overrides.json").read_text()).values() if isinstance(v, dict) and "line" in v]

    f = ROOT / "regions/de-0211-duesseldorf/content/traffic/lines.json"
    d = json.loads(f.read_text())
    for l in d["lines"]:
        p, n = moved(pairs(l["line"]), l["stops"], ways)
        if n:
            l["line"], l["length"] = [round(c, 1) for q in p for c in q], round(lengths(p)[-1], 1)
            print(f"  {l['ref']} {l['to']}: {n} lanes")
    if write:
        f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))

    f = ROOT / "regions/de-0211-duesseldorf/content/traffic/city-lines.json"
    d = json.loads(f.read_text())
    for l in d["lines"]:
        x = z = 0
        p = []
        for i in range(0, len(l["steps"]), 2):
            x, z = x + l["steps"][i], z + l["steps"][i + 1]
            p.append((x / 10, z / 10))
        p, n = moved(p, l["stops"], ways)
        if n:
            c = [(round(a * 10), round(b * 10)) for a, b in p]
            l["steps"] = [v for (a, b), (u, w) in zip(c, [(0, 0)] + c) for v in (a - u, b - w)]
            print(f"  city {l['ref']} {l['to']}: {n} lanes")
    if write:
        f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))


main()
