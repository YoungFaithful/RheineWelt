# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""The bus lines of 2005 for the job "bus line": name of each stop and the way, one turn per direction.

    uv run --script tools/jobs/lines.py --lines $GAME_DATA/transit/lines-2005.json --out regions/de-0211-duesseldorf/content/jobs/lines.json
"""
import argparse
import json
import math
from pathlib import Path


def simplify(p: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Douglas-Peucker."""
    keep = {0, len(p) - 1}
    todo = [(0, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        (ax, az), (bx, bz) = p[a], p[b]
        length = math.hypot(bx - ax, bz - az)
        far, at = 0.0, -1
        for i in range(a + 1, b):
            x, z = p[i]
            if length:
                k = max(0.0, min(1.0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length**2))
                d = math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k)
            else:
                d = math.hypot(x - ax, z - az)
            if d > far:
                far, at = d, i
        if far > tolerance:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [p[i] for i in sorted(keep)]


def along(p: list[tuple[float, float]], s: float) -> tuple[float, float]:
    for (ax, az), (bx, bz) in zip(p, p[1:]):
        length = math.hypot(bx - ax, bz - az)
        if s <= length and length:
            return ax + (bx - ax) * s / length, az + (bz - az) * s / length
        s -= length
    return p[-1]


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument("--lines", required=True)
    a.add_argument("--out", required=True)
    o = a.parse_args()
    data = json.loads(Path(o.lines).read_text())
    turns = []
    for line in data["lines"]:
        if line["mode"] != "bus":
            continue
        for d in line["directions"]:
            # a line that leaves the map in between: the longer piece
            run = max(range(len(d["runs"])), key=lambda i: sum(s["run"] == i for s in d["stops"]))
            flat = d["runs"][run]["line"]
            way = list(zip(flat[::2], flat[1::2]))
            stops = []
            for s in sorted((s for s in d["stops"] if s["run"] == run), key=lambda s: s["s"]):
                x, z = along(way, s["s"])
                # the direction there, over a few metres: the way itself may have a kink at the stop
                (ax, az), (bx, bz) = along(way, max(0.0, s["s"] - 8)), along(way, s["s"] + 1)
                stops.append({"name": s["name"], "x": round(x, 1), "z": round(z, 1), "h": round(math.atan2(-(bx - ax), -(bz - az)), 2), "s": round(s["s"])})
            thin = simplify(way, 1.5)
            turns.append({"ref": line["ref"], "to": d["to"], "ring": line["ring"], "stops": stops, "line": [round(v) for q in thin for v in q]})
    # a short working is only a piece of the long one
    names = lambda t: "|" + "|".join(s["name"] for s in t["stops"]) + "|"
    turns = [t for t in turns if not any(u is not t and u["ref"] == t["ref"] and len(u["stops"]) > len(t["stops"]) and names(t) in names(u) for u in turns)]
    for t in turns:
        print(t["ref"], "->", t["to"], len(t["stops"]), "stops,", len(t["line"]) // 2, "points")
    body = ",\n".join(json.dumps(t, ensure_ascii=False, separators=(",", ":")) for t in turns)
    Path(o.out).write_text('{"credit": ' + json.dumps(data["credit"], ensure_ascii=False) + ', "turns": [\n' + body + "\n]}\n")


main()
