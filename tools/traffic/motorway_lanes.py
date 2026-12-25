#!/usr/bin/env python3
"""The lanes of the motorways for the traffic (src/traffic/motorway/), from the alignment files of the bake (docs/dev/motorway.md).

  python3 tools/traffic/motorway_lanes.py <stretch>/alignment.json … --out <file.json>

Several stretches of one solution may be given; a line that is in more than one counts once. Never edit the result: line ids change
with every new solution.

Lanes carry one number along the whole of a line: 0 is the left lane at its beginning, a lane that comes in on the left is −1.
`lanes: [[at, lo, hi, limit], …]` = from `at` metres on there are lanes lo … hi − 1; limit in km/h, 0 = none, −1 = not mapped.
`ways: [[line, at, lane, line, at, lane], …]` = that lane goes on there. A lane that ends without one has to be left before.
"""
import argparse
import bisect
import json
import math
from pathlib import Path

FAST = ("main", "link")
# a change of the lanes this near to a junction belongs to it, metres
SAME = 12
# metres over which the lanes swing where one comes in on the left (sigma)
SWING = 12


def number(v):
    if v == "none":
        return 0
    try:
        return int(v)
    except (TypeError, ValueError):
        return -1  # not mapped, or shown on displays


def pack(v, f=100):
    r = [round(a * f) for a in v]
    return r[:1] + [b - a for a, b in zip(r, r[1:])]


def soft(v, step):
    """Evens out a list along the line; the ends keep their value."""
    n = max(1, round(3 * SWING / step))
    w = [math.exp(-0.5 * (k * step / SWING) ** 2) for k in range(-n, n + 1)]
    last = len(v) - 1
    return [sum(a * v[min(last, max(0, i + k))] for a, k in zip(w, range(-n, n + 1))) / sum(w) for i in range(len(v))]


def condense(paths):
    lines, joins, meets, works = {}, {}, {}, {}
    for path in paths:
        a = json.loads(Path(path).read_text())
        for l in a["lines"]:
            if l["kind"] in FAST:
                if l["id"] in lines and abs(lines[l["id"]]["length"] - l["length"]) > 0.2:
                    raise SystemExit(f"line {l['id']} differs in {path}: the stretches are not of one solution")
                lines[l["id"]] = l
        beside = Path(path).parent / "roadside-lines.json"  # roadworks close the right lane (tools/bake/motorway/roadside/works.py)
        for w in json.loads(beside.read_text()).get("works", []) if beside.exists() else []:
            works[w["line"], w["from"]] = w
        for j in a["laneJoins"]:
            joins[j["node"], j["what"], j["trunk"], j["branch"]] = j
        for m in a["meets"]:
            meets.setdefault(m["node"], {}).update({(e["line"], e["at"] > 1): e["at"] for e in m["lines"]})
    joins = [j for j in joins.values() if j["trunk"] in lines and j["branch"] in lines]
    # a slip road that simply goes on as another line, which the alignment does not call a junction
    named = {(j["trunk"], j["branch"]) for j in joins} | {(j["branch"], j["trunk"]) for j in joins}
    follows = []
    for m in meets.values():
        here = [(i, at) for (i, _), at in m.items() if i in lines]
        inn = [i for i, at in here if at >= lines[i]["length"] - 1]
        out = [i for i, at in here if at <= 1]
        follows += [(i, j) for i in inn for j in out if i != j and len(inn) == len(out) == 1 and (i, j) not in named]
    # what does not hang together with a motorway is left out: slip roads of streets
    reach = {i for i, l in lines.items() if l["kind"] == "main"}
    grown = True
    while grown:
        more = {q for j in joins for p, q in ((j["trunk"], j["branch"]), (j["branch"], j["trunk"])) if p in reach} | {q for f in follows for p, q in (f, f[::-1]) if p in reach}
        more -= reach
        grown = bool(more)
        reach |= more
    ids = {i: k for k, i in enumerate(sorted(reach))}

    table = {}
    for i in ids:
        l = lines[i]
        marks = [j["at"] for j in joins if j["trunk"] == i]
        lo, rows = 0, [[0.0, 0, l["lanes"][0]]]
        hi = l["lanes"][0]
        for c in sorted(l["laneChanges"], key=lambda c: c["at"]):
            d = c["to"] - c["from"]
            if c["side"] == "left":
                lo -= d
            else:
                hi += d
            at = min(marks, key=lambda m: abs(m - c["at"]), default=c["at"])
            at = at if abs(at - c["at"]) < SAME else c["at"]
            if at == rows[-1][0]:
                rows[-1][1:] = [lo, hi]
            else:
                rows.append([at, lo, hi])
        for w in works.values():
            if w["line"] != i:
                continue
            a, b = w["taperFrom"] + 30, w["openAt"]
            before = [r for r in rows if r[0] <= a][-1]
            last = [r for r in rows if r[0] <= b][-1]
            inside = [[r[0], r[1], r[2] - 1] for r in rows if a < r[0] < b]
            rows = [r for r in rows if r[0] <= a] + [[a, before[1], before[2] - 1], *inside, [b, *last[1:]]] + [r for r in rows if r[0] > b]
        table[i] = rows

    def section(i, at):
        rows = table[i]
        return rows[bisect.bisect_right([r[0] for r in rows], at) - 1]

    ways = []
    for j in joins:
        if j["trunk"] not in ids:
            continue
        t, b, at, L = j["trunk"], j["branch"], j["at"], lines[j["branch"]]["length"]
        out = j["what"] in ("leaves", "split")
        trunk = section(t, at - 0.5 if out else at + 0.05)
        branch = table[b][0] if out else table[b][-1]
        first, n = j["trunkLanes"][0], min(j["trunkLanes"][1] - j["trunkLanes"][0], j["branchLanes"][1] - j["branchLanes"][0]) + 1
        for k in range(n):
            q, p = trunk[1] + first - 1 + k, branch[1] + j["branchLanes"][0] - 1 + k
            if not (trunk[1] <= q < trunk[2] and branch[1] <= p < branch[2]):
                print(f"  {j['what']} of {b} at {t}/{at}: lane {first + k} is not there")
                continue
            ways.append([ids[t], round(at, 1), q, ids[b], 0, p] if out else [ids[b], round(L, 1), p, ids[t], round(at, 1), q])

    for i, j in follows:
        if i in ids:
            a, b = table[i][-1], table[j][0]
            ways += [[ids[i], round(lines[i]["length"], 1), a[1] + k, ids[j], 0, b[1] + k] for k in range(min(a[2] - a[1], b[2] - b[1]))]
    ends = {(w[0], w[1]) for w in ways}
    for i in ids:
        if not any(a == ids[i] and at >= lines[i]["length"] - 1 for a, at in ends) and not lines[i]["endsAtOldSquare"][1]:
            print(f"  {lines[i]['kind']} {i} ({lines[i]['ref']}) ends in the open at {lines[i]['x'][-1]:.0f}, {lines[i]['z'][-1]:.0f}: its traffic ends there")

    out = []
    for i in ids:
        l = lines[i]
        step, n = l["step"], len(l["x"])
        # lane 0's middle, from the drawn left edge; evened out, for the edge swings where the count of lanes jumps
        rows, limits = table[i], l["limits"]
        zero = soft([-l["laneLeft"][k] + (0.5 - section(i, k * step)[1]) * l["laneWidth"][k] for k in range(n)], step)
        width = soft(l["laneWidth"], step)
        cuts = []
        sites = [w for w in works.values() if w["line"] == i]
        for at in sorted({r[0] for r in rows} | {round(q["from"], 1) for q in limits} | {max(0.0, w[k]) for w in sites for k in ("limitFrom", "limitTo")}):
            if at >= l["length"] - 1 and at > 0:
                continue
            r = section(i, at)
            q = [q["limit"] for q in limits if q["from"] <= at + 0.06] or [None]
            own = [w["limit"] for w in sites if w["limitFrom"] <= at + 0.06 < w["limitTo"]]
            row = [round(at, 1), r[1], r[2], own[-1] if own else number(q[-1])]
            if not cuts or cuts[-1][1:] != row[1:]:
                cuts.append(row)
        # carriageways bend gently: every second point is enough
        every = 2 if l["kind"] == "main" else 1
        keep = list(range(0, n, every))
        cut = (n - 1) % every
        # the last piece is as long as the others, so the points are spread anew when it does not come out even
        if cut:
            m = len(keep)
            pos = [k * (n - 1) / (m - 1) for k in range(m)] if m > 1 else [0, n - 1]
        else:
            pos = keep
        def pick(v):
            r = []
            for u in pos:
                a = min(int(u), n - 2)
                r.append(v[a] + (v[a + 1] - v[a]) * (u - a))
            return r
        out.append({"kind": l["kind"], "ref": l["ref"], "length": l["length"], "step": round(l["length"] / (len(pos) - 1), 5),
                    **{k: pack(pick(v)) for k, v in (("x", l["x"]), ("z", l["z"]), ("y", l["y"]), ("zero", zero), ("width", width))},
                    "lanes": cuts, "open": l["endsAtOldSquare"]})
    return {"version": 2, "credit": "© OpenStreetMap contributors, ODbL 1.0", "of": list(ids), "lines": out, "ways": ways}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("alignment", nargs="+")
    p.add_argument("--out", required=True)
    p.add_argument("--list", action="store_true")
    o = p.parse_args()
    net = condense(o.alignment)
    Path(o.out).write_text(json.dumps(net, ensure_ascii=False, separators=(",", ":")))
    if o.list:
        for i, l in enumerate(net["lines"]):
            print(i, l["kind"], l["ref"], round(l["length"]), l["lanes"])
        print("ways", *net["ways"], sep="\n  ")
    print(f"{len(net['lines'])} lines, {sum(l['length'] for l in net['lines']) / 1000:.0f} km, {len(net['ways'])} lanes that go on, {Path(o.out).stat().st_size / 1000:.0f} kB")
