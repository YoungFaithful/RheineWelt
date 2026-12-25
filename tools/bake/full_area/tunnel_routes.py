# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""All ways a vehicle can take through the road tunnels of a world: from the open road before a mouth to the open road behind the next one.

Writes [{name, ways, line: [[x, z], ...], mouths: [[x, z], [x, z]]}]: enough of them that every tube is driven, in every direction it allows.

  uv run tools/bake/full_area/tunnel_routes.py --world DIR --out FILE [--box x0 z0 x1 z1]
"""
import argparse, json, math
from collections import defaultdict
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True); ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--box", type=float, nargs=4, default=[-1e9, -1e9, 1e9, 1e9]); ap.add_argument("--open", type=float, default=70)
a = ap.parse_args()
tubes = {t["way"] for t in json.loads((a.world / "bridges/crossings.json").read_text())["tubes"]}
CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street")
goes = defaultdict(list)  # point -> (way, line leading away)
for f in sorted((a.world / "tiles").glob("*/data.json")):
    for r in json.loads(f.read_text())["roads"]:
        if r["class"].replace("_link", "") not in CAR or r.get("access") == "private":
            continue
        c = [tuple(r["line"][i:i + 2]) for i in range(0, len(r["line"]), 2)]
        one = r.get("oneway")
        if one in (True, None, False, "yes", "no", 1) or one == -1:
            if one != -1:
                goes[c[0]].append((r["id"], c, r.get("name")))
            if not one or one == -1 or one == "no":
                goes[c[-1]].append((r["id"], c[::-1], r.get("name")))
comes = defaultdict(list)
for l in goes.values():
    for w, c, n in l:
        comes[c[-1]].append((w, c, n))
unit = lambda p, q: ((q[0] - p[0]) / max(math.dist(p, q), 1e-6), (q[1] - p[1]) / max(math.dist(p, q), 1e-6))
dot = lambda u, v: u[0] * v[0] + u[1] * v[1]
size = lambda c: sum(math.dist(p, q) for p, q in zip(c, c[1:]))


def on(c, choices, seen):
    d = unit(c[-2], c[-1])
    return sorted(((dot(d, unit(q[0], q[1])), w, q, n) for w, q, n in choices if (w, q[0]) not in seen and dot(d, unit(q[0], q[1])) > -0.35), key=lambda v: -v[0])


def outside(c, table, back):
    """The open road from an end on, the straightest way."""
    line, done = list(c), 0
    while done < a.open:
        q = [(w, l[::-1] if back else l, n) for w, l, n in table[line[-1]]]
        q = [v for v in on(line, q, set()) if v[1] not in tubes]
        if not q:
            break
        line += q[0][2][1:]; done += size(q[0][2])
    return line[len(c) - 1:]


out = []
for l in list(goes.values()):
    for w, c, n in l:
        if w not in tubes or not (a.box[0] < c[0][0] < a.box[2] and a.box[1] < c[0][1] < a.box[3]):
            continue
        if comes[c[0]] and not any(v not in tubes and dot(unit(q[-2], q[-1]), unit(c[0], c[1])) > -0.35 for v, q, _ in comes[c[0]]):
            continue
        todo = [([w], c, {(w, c[0])}, n)]
        while todo and len(out) < 4000:
            ways, line, seen, name = todo.pop()
            nxt = on(line, goes[line[-1]], seen)
            if not nxt or nxt[0][1] not in tubes or any(v[1] not in tubes for v in nxt):
                before, after = outside(c[:2][::-1], comes, True)[::-1], outside(line[-2:], goes, False)
                out.append({"name": name, "ways": ways, "line": [*before[:-1], *line, *after[1:]], "mouths": [c[0], line[-1]]})
            for _, v, q, m in nxt:
                if v in tubes and len(ways) < 40:
                    todo.append((ways + [v], line + q[1:], seen | {(v, q[0])}, name or m))
left = {(w, i) for r in out for i in [0] for w in r["ways"]}
pick = []
rest = sorted(out, key=lambda r: -len(r["ways"]))
mouths = {(tuple(m), k) for r in out for k, m in enumerate(r["mouths"])}
while left or mouths:
    best = max(rest, key=lambda r: len({(w, 0) for w in r["ways"]} & left) + 3 * len({(tuple(m), k) for k, m in enumerate(r["mouths"])} & mouths), default=None)
    gain = len({(w, 0) for w in best["ways"]} & left) + len({(tuple(m), k) for k, m in enumerate(best["mouths"])} & mouths) if best else 0
    if not gain:
        break
    pick.append(best); left -= {(w, 0) for w in best["ways"]}; mouths -= {(tuple(m), k) for k, m in enumerate(best["mouths"])}
a.out.write_text(json.dumps(pick, ensure_ascii=False))
print(len(out), "ways through,", len(pick), "chosen; tubes never on one:", sorted(tubes - {w for r in out for w in r["ways"]}))
for i, r in enumerate(pick):
    print(i, r["name"], round(size(r["line"])), "m", r["mouths"], len(r["ways"]))
