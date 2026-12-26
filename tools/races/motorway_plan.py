"""The long motorway races, planned from the alignments alone: way, length, time, start, finish, gates, level and prize.

    uv run --no-project --python 3.12 tools/races/motorway_plan.py <folder with */alignment.json> <joined world of the city> [--json f] [--runs f]

A race is a chain of junction names (tools/races/motorway.json of the region, `long`), never of line numbers: they change with every solution of the lines.
Through the squares the city already has the way runs on the city's own motorways. Nothing here was driven; ground is not looked at.
--runs writes the sprints and speed traps the way motorway.mjs reads them (its option --runs), to be checked there on the solids.
"""
import heapq
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from region import region_dir  # noqa: E402

LINES, WORLD = Path(sys.argv[1]), Path(sys.argv[2])
spec = json.loads((region_dir(ROOT) / "tools/races/motorway.json").read_text())
career = json.loads((ROOT / "content/career.json").read_text())

# ---- one net: the lines of all stretches, cut at every meeting, and the motorways of the squares that are there already
lines, cuts, named = {}, {}, {}
for f in sorted(LINES.glob("*/alignment.json")):
    a = json.loads(f.read_text())
    for l in a["lines"]:
        if l["kind"] in ("main", "link"):
            lines[l["id"]] = l
    for m in a["meets"]:
        for e in m["lines"]:
            cuts.setdefault(e["line"], {})[round(e["at"], 1)] = "n" + m["node"]
    for j in a["junctions"]:
        for e in j["lines"]:
            if j["name"] and e["line"] in lines and lines[e["line"]]["kind"] == "main":
                cuts.setdefault(e["line"], {})[round(e["at"], 1)] = j["id"]
                for name in j["name"].split(";"):
                    named.setdefault((lines[e["line"]]["ref"], name), set()).add(j["id"])
edges, place = {}, {}


def edge(a, b, pts, ref, kind, solid):
    n = sum(math.dist(p[:2], q[:2]) for p, q in zip(pts, pts[1:]))
    edges.setdefault(a, []).append((b, n, pts, ref, kind, solid))


for i, l in lines.items():
    n, at = len(l["x"]), sorted({0.0: f"s{i}", round(l["length"], 1): f"e{i}", **cuts.get(i, {})}.items())
    shut = [s for s in l["spans"] if s["kind"] in ("tunnel", "bridge")]
    for (p, a), (q, b) in zip(at, at[1:]):
        k0, k1 = min(n - 1, round(p / l["step"])), min(n - 1, round(q / l["step"]))
        pts = [(l["x"][k], l["z"][k], next((s["kind"] for s in shut if s["from"] <= k * l["step"] <= s["to"]), "")) for k in range(k0, max(k1, k0 + 1) + 1) if k < n]
        for node, pt in ((a, pts[0]), (b, pts[-1])):
            place.setdefault(node, pt[:2])
        edge(a, b, pts, l["ref"], l["kind"], "new")
cell = {}
for f in WORLD.glob("tiles/*/data.json"):
    for r in json.loads(f.read_text())["roads"]:
        if r["class"].startswith("motorway") and r.get("oneway"):
            v, k = r["line"], "tunnel" if r.get("tunnel") else "bridge" if r.get("bridge") else ""
            pts = [(v[i], v[i + 1], k) for i in range(0, len(v), 2)]
            a, b = (f"c{round(p[0] * 2)},{round(p[1] * 2)}" for p in (pts[0], pts[-1]))
            place[a], place[b] = pts[0][:2], pts[-1][:2]
            edge(a, b, pts, r.get("ref"), "main" if r["class"] == "motorway" else "link", "city")
city = [n for n in place if n[0] == "c"]
def near(n, reach):
    return sorted((math.dist(place[n], place[c]), c) for c in city if c != n and math.dist(place[n], place[c]) < reach)[:4]


def ahead(i, end, goals, reach):
    """The nearest of the places that lie straight on behind the end of a line (or before its start)."""
    l, k = lines[i], (-1, -4) if end else (0, 3)
    (x, z), (bx, bz) = ((l["x"][q], l["z"][q]) for q in k)
    n = math.dist((x, z), (bx, bz)) or 1
    ux, uz = (x - bx) / n, (z - bz) / n
    on = [(d, g) for g in goals if g in place and 0.05 < (d := math.dist(place[g], (x, z))) < max(reach, 140) and abs((place[g][0] - x) * -uz + (place[g][1] - z) * ux) < 7 and (place[g][0] - x) * ux + (place[g][1] - z) * uz > -140]  # the two may overlap by some metres
    return min(on, default=None)


gaps = []
for i, l in lines.items():  # where a line ends at an old square the city's own road goes on; a few lines of one motorway miss each other by some metres
    if l["kind"] != "main":
        continue
    a, b = cuts.get(i, {}).get(0.0, f"s{i}"), cuts.get(i, {}).get(round(l["length"], 1), f"e{i}")
    if l["endsAtOldSquare"][0] and (o := ahead(i, False, city, 100)):
        edge(o[1], a, [(*place[o[1]], ""), (*place[a], "")], l["ref"], "seam", "new")
    if l["endsAtOldSquare"][1] and (o := ahead(i, True, city, 100)):
        edge(b, o[1], [(*place[b], ""), (*place[o[1]], "")], l["ref"], "seam", "new")
    if not l["endsAtOldSquare"][1] and not any(e[4] == "main" for e in edges.get(b, [])):
        starts = [cuts.get(q, {}).get(0.0, f"s{q}") for q, m in lines.items() if q != i and m["ref"] == l["ref"] and m["kind"] == "main" and not m["endsAtOldSquare"][0]]
        if o := ahead(i, True, starts, 120):
            edge(b, o[1], [(*place[b], ""), (*place[o[1]], "")], l["ref"], "seam", "new")
            gaps.append(f"{l['ref']}: {o[0]:.0f} m missing between {tuple(map(round, place[b]))} and {tuple(map(round, place[o[1]]))}")
for a in spec.get("assume", []):  # links that are missing in the lines and have to come before the race can be driven
    n, o = (min(place, key=lambda q: math.dist(place[q], p)) for p in (a["from"], a["to"]))
    edge(n, o, [(*place[n], ""), (*place[o], "")], None, "link", "new")
    gaps.append(f"assumed: {a['why']}, {math.dist(place[n], place[o]):.0f} m")
for c in city:  # pieces of one road at the border of two squares
    for d, o in near(c, 1.5): edge(c, o, [(*place[c], ""), (*place[o], "")], None, "seam", "city")


def reach(src):
    best, back, heap = {src: 0.0}, {}, [(0.0, src)]
    while heap:
        d, n = heapq.heappop(heap)
        if d > best[n]:
            continue
        for e in edges.get(n, []):
            w = d + e[1] * (1 if e[4] == "main" else 1.05) + (0.01 if e[4] == "seam" else 0)
            if w < best.get(e[0], 1e18):
                best[e[0]], back[e[0]] = w, (n, e)
                heapq.heappush(heap, (w, e[0]))
    return best, back


def nodes_of(p):
    if len(p) == 2:
        return sorted(named.get(tuple(p), ()))
    ref, x, z = p  # a place on the city's own motorway
    return [n for n in {e[0] for v in edges.values() for e in v if e[3] == ref and e[4] == "main"} if math.dist(place[n], (x, z)) < 60]


def way(chain, lap):
    first = nodes_of(chain[0])
    found = None
    for start in first:
        states = {start: (0.0, [])}
        for p in chain[1:] + ([[start]] if lap else []):
            goal, nxt = ([start] if lap and p == [start] else nodes_of(p)), {}
            for n, (d, es) in states.items():
                best, back = reach(n)
                for g in goal:
                    if g in best and g != n and (g not in nxt or d + best[g] < nxt[g][0]):
                        path, k = [], g
                        while k != n: path.append(back[k][1]); k = back[k][0]
                        nxt[g] = (d + best[g], es + path[::-1])
            states = nxt
        for d, es in states.values():
            if found is None or d < found[0]: found = (d, es)
    return found and found[1]


def even(es, step=15.0):
    """The way as points `step` metres apart: x, z, what it runs on, ref, new or city."""
    out, carry = [], 0.0
    for _, _, pts, ref, kind, solid in es:
        for (ax, az, s), (bx, bz, _) in zip(pts, pts[1:]):
            n = math.dist((ax, az), (bx, bz))
            d = carry
            while d < n:
                out.append((ax + (bx - ax) * d / n, az + (bz - az) * d / n, s, ref, kind, solid)); d += step
            carry = d - n
    return out


def smooth(p):
    xy = [q[:2] for q in p]
    for _ in range(6):
        xy = [xy[0]] + [((a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4) for a, b, c in zip(xy, xy[1:], xy[2:])] + [xy[-1]]
    return xy


def radii(xy):
    r = [1e9] * len(xy)
    for i in range(3, len(xy) - 3):
        a, b, c = xy[i - 3], xy[i], xy[i + 3]
        area = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
        r[i] = math.dist(a, b) * math.dist(b, c) * math.dist(a, c) / (2 * area) if area > 1e-6 else 1e9
    return r


def seconds(r, top, step=15.0):
    v = [min(top / 3.6, math.sqrt(9 * x)) for x in r]  # 9 m/s² across, 8 on the brakes, 6 at best on the throttle and 330 W/kg
    for i in range(len(v) - 2, -1, -1): v[i] = min(v[i], math.sqrt(v[i + 1] ** 2 + 2 * 8 * step))
    v[0] = 1.0
    for i in range(1, len(v)): v[i] = min(v[i], math.sqrt(v[i - 1] ** 2 + 2 * min(6, 330 / max(v[i - 1], 1)) * step))
    return sum(2 * step / (a + b) for a, b in zip(v, v[1:]))


def spot(p, r, ks, need=14):
    """A place to stand or to finish: 200 m straight on open ground of a carriageway, no bridge, no tunnel, no slip road."""
    for k in ks:
        if 0 <= k and k + need < len(p) and all(p[i][4] == "main" and not p[i][2] and r[i] > 900 for i in range(k, k + need)):
            return k


print("\n".join(gaps))
score, prize, levels = career["score"], career["prize"], career["levels"]
out, runs = [], []
for race in spec["long"]:
    es = way(race["through"], race["kind"] == "circuit")
    if not es:
        print(f"{race['id']}: NO WAY through {race['through']}, known: {[(len(nodes_of(q))) for q in race['through']]}"); continue
    p = even(es); r = radii(smooth(p)); n = len(p)
    a = spot(p, r, range(20, min(n, 260)))  # from 300 m past the junction
    b = n - 1 if race["kind"] == "circuit" else spot(p, r, range(n - 45, max(0, n - 300), -1))  # 700 m and more before the last junction: room to brake
    if a is None or b is None: print(race["id"], "no place for start or finish", a, b); continue
    if race["kind"] == "circuit": p, r = p[a:] + p[:a], r[a:] + r[:a]; q, rr = p, r
    else: q, rr = p[a:b], r[a:b]
    length = len(q) * 15.0
    t = [seconds(rr, v) for v in (250, 300)]
    every = 750 if length < 15000 else 1500 if length < 50000 else 2500
    asks = score["kind"][race["kind"]] + score["perKm"] * length / 1000 + score["class"].get("motorway", 0) + score["size"]["wide"]
    level = 1 + sum(asks >= f for f in score["from"])
    euros = round(levels[level - 1]["prize"] * prize["kind"][race["kind"]] * (max(600, length) / 1200) ** prize["perLength"] / 50) * 50
    refs = []
    for s in q:
        if s[3] and s[4] == "main" and (not refs or refs[-1] != s[3]): refs.append(s[3])
    share = lambda f: round(sum(map(f, q)) * 15)
    tight = min(range(len(rr)), key=lambda i: rr[i])
    row = {"id": race["id"], "kind": race["kind"], "title": race["title"], "roads": refs, "length": round(length), "s250": round(t[0]), "s300": round(t[1]), "start": [round(v) for v in q[0][:2]], "finish": [round(v) for v in q[-1][:2]],
           "gates": max(1, round(length / every)), "every": every, "tunnel": share(lambda s: s[2] == "tunnel"), "bridge": share(lambda s: s[2] == "bridge"), "city": share(lambda s: s[5] == "city"), "bend": round(rr[tight]), "bendAt": [round(v) for v in q[tight][:2]], "asks": round(asks, 1), "level": level, "prize": euros}
    out.append(row)
    if race["kind"] != "circuit":
        def wish(i):  # a point on a carriageway, found again by place, number and direction
            (x0, z0), (x1, z1) = q[max(0, i - 1)][:2], q[min(len(q) - 1, i + 1)][:2]
            return {"x": round(q[i][0], 1), "z": round(q[i][1], 1), "ref": q[i][3], "deg": round(math.degrees(math.atan2(x1 - x0, z0 - z1)) % 360)}
        over = [next((j for j in range(k, min(k + 60, len(q) - 60)) if q[j][4] == "main" and q[j][3] and not q[j][2]), None) for k in range(200, len(q) - 100, 200)]  # one in 3 km
        runs.append({"id": race["id"], "kind": race["kind"], "title": race["title"], "rivals": 3, "traffic": "off", "gateEvery": every, "gateLeast": round(every * 2 / 3),
                     "start": wish(0) | {"lane": "right"}, "over": [wish(j) for j in over if j is not None], "finish": wish(len(q) - 1), "runout": 450})
    print(json.dumps(row, ensure_ascii=False))
if "--json" in sys.argv:
    Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps(out, ensure_ascii=False, indent=1))
if "--runs" in sys.argv:
    Path(sys.argv[sys.argv.index("--runs") + 1]).write_text(json.dumps(runs, ensure_ascii=False, indent=1))
