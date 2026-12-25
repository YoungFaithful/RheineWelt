# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy>=2", "shapely>=2", "scipy"]
# ///
"""Which faults of drive_check and ride_check can a car still reach, and barriers for those that it should not.

The streets of the finished world make a network; the lines of closed.json cut it. A fault that is not joined to the large rest
is behind a closure and counts apart. --add walks from every fault that is still open outwards along all branches and proposes a
barrier on the ground (never on a bridge or in a tunnel), at most 10 m away where the street allows it.

  uv run tools/bake/full_area/close_faults.py --world DIR --drive drive.json --ride ride.json [--step 0.25] [--add OUT.json] [--skip w1,w2]
"""
import argparse, json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import LineString, Point

CAR = ("motorway", "trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service")
ap = argparse.ArgumentParser()
for k in ("world", "drive", "ride"):
    ap.add_argument(f"--{k}", type=Path, required=True)
ap.add_argument("--step", type=float, default=0.25)
ap.add_argument("--add", type=Path)
ap.add_argument("--skip", default="", help="ways whose faults stay open: named in the hand-over")
ap.add_argument("--service", action="store_true", help="propose barriers for service roads as well")
ap.add_argument("--lists", type=Path, help="folder for steps.tsv, left-open.tsv and closed.tsv")
ap.add_argument("--closed", type=Path, default=Path(__file__).parent / "closed.json")
a = ap.parse_args()

pieces = []
for f in sorted((a.world / "tiles").glob("*/data.json")):
    for r in json.loads(f.read_text())["roads"]:
        l = LineString(np.reshape(r["line"], (-1, 2))) if len(r["line"]) >= 4 else None
        if l is not None and l.length > 0.05 and r["class"].startswith(CAR):
            pieces.append((r, l))
lines = [l for _, l in pieces]
tree = shapely.STRtree(lines)
cuts = [{0.0, l.length} | set(np.arange(1.0, l.length, 1.0)) for l in lines]
joins = []
for n, l in enumerate(lines):
    for e in (l.coords[0], l.coords[-1]):
        for k in tree.query(Point(e).buffer(0.3), "intersects"):
            if k != n:
                s = lines[k].project(Point(e))
                s = 0.0 if s < 0.3 else lines[k].length if s > lines[k].length - 0.3 else s
                cuts[k].add(s)
                joins.append((n, 0.0 if e == l.coords[0] else l.length, int(k), s))
S, first, P = [], [], []
for l, c in zip(lines, cuts):
    s = np.array(sorted(c))
    first.append(sum(len(v) for v in S))
    S.append(s)
    P.append(shapely.get_coordinates(shapely.line_interpolate_point(l, s)))
P, own = np.concatenate(P), np.repeat(np.arange(len(S)), [len(s) for s in S])
at = lambda n, s: first[n] + int(np.argmin(np.abs(S[n] - s)))
N = len(P)
A = np.concatenate([np.arange(f, f + len(s) - 1) for f, s in zip(first, S)])
B = A + 1
J = np.array([(at(n, s), at(k, q)) for n, s, k, q in joins])
_, node = connected_components(coo_matrix((np.ones(len(J)), (J[:, 0], J[:, 1])), (N, N)), directed=False)  # points that are one place
edges = shapely.linestrings(np.stack([P[A], P[B]], 1))
etree = shapely.STRtree(edges)
closed = json.loads(a.closed.read_text())["lines"]


def network(barriers):
    """Part of the network of every place, and which part is the large one."""
    shut = np.zeros(len(A), bool)
    for b in barriers:
        hit = etree.query(LineString([b["line"][:2], b["line"][2:]]), "intersects")
        if "on" in b:  # bridges and tunnels that it crosses besides stay open
            hit = [i for i in hit if (r := pieces[own[A[i]]][0])["id"] == b["on"] or not (r.get("bridge") or r.get("tunnel"))]
        shut[hit] = True
    _, part = connected_components(coo_matrix((np.ones((~shut).sum()), (node[A[~shut]], node[B[~shut]])), (node.max() + 1,) * 2), directed=False)
    return part, np.bincount(part[node[A]], shapely.length(edges)).argmax(), shut


faults = defaultdict(lambda: {"at": [], "what": []})
for kind, v in json.loads(a.drive.read_text()).items():
    for f in v if kind in ("under", "over", "through") else ():
        if not f["ok"] and f["class"].startswith(CAR):
            faults[f["way"]]["at"].append(f["at"])
            faults[f["way"]]["what"].append(kind)
for f in json.loads(a.ride.read_text()):
    if f["kind"] in ("wall", "slope") or f["kind"] == "step" and abs(f["worst"]) > a.step:
        faults[f["way"]]["at"] += f.get("all") or [f["at"]]
        faults[f["way"]]["what"].append(f"{f['kind']} {f['worst'] or ''}".strip())
ways = defaultdict(list)
for n, (r, _) in enumerate(pieces):
    ways[r["id"]].append(n)
for w, f in faults.items():
    r = pieces[ways[w][0]][0] if w in ways else {}
    f |= {"class": r.get("class", "?"), "name": r.get("name") or r.get("ref"), "points": sorted({min((lines[n].distance(Point(p)), at(n, lines[n].project(Point(p)))) for n in ways[w])[1] for p in f["at"]}) if w in ways else []}


def report(barriers, title):
    part, big, _ = network(barriers)
    n = {k: Counter() for k in ("open", "behind closures")}
    rest = []
    for w, f in faults.items():
        o = any(part[node[p]] == big for p in f["points"])
        kinds = {q.split()[0] for q in f["what"]}
        n["open" if o else "behind closures"].update({k + (" (service)" if f["class"] == "service" else ""): 1 for k in kinds})
        if o:
            rest.append((w, f))
    km = shapely.length(edges)
    off = part[node[A]] != big
    print(f"== {title}: {len(barriers)} barriers, network {km.sum() / 1000:.0f} km, cut off or apart {km[off].sum() / 1000:.1f} km")
    for k, c in n.items():
        print("  ", k, dict(sorted(c.items())))
    return rest


report([], "without closures")
rest = report(closed, "closures as they are")
if a.add:
    skip = set(a.skip.split(",")) - {""}
    near = defaultdict(list)
    for i, (p, q) in enumerate(zip(A, B)):
        near[node[p]].append((p, q, i))
        near[node[q]].append((q, p, i))
    size = shapely.length(edges)
    _, _, shut = network(closed)
    soft = np.array([bool(r.get("bridge") or r.get("tunnel")) for r, _ in pieces])[own]
    new = []
    for w, f in sorted(rest, key=lambda v: v[0]):
        if w in skip or f["class"] == "service" and not a.service:
            continue
        far, todo, seen, here = 10.0, [(node[p], 0.0) for p in f["points"]], {node[p] for p in f["points"]}, set()
        while todo:
            u, d = todo.pop(0)
            for p, q, i in near[u]:
                v = node[q]
                if shut[i] or v in seen:
                    continue
                e = d + size[i]
                ahead, x, p_, back = 0.0, v, i, u  # room to the next junction
                while len(near[x]) == 2 and ahead < 14:
                    m = next(z for z in near[x] if z[2] != p_)
                    ahead, p_, x = ahead + size[m[2]], m[2], node[m[1]]
                last = len(near[x]) > 2 and ahead < 2.5
                if e >= 3 and not soft[p] and not soft[q] and size[i] > 0.05 and (e >= far or last):
                    here.add((i, p, q))
                    continue
                seen.add(v)
                todo.append((v, 0.0 if len(near[v]) > 2 else e))
        for i, p, q in here:
            r = pieces[own[p]][0]
            t = (P[q] - P[p]) / size[i]
            h, m = (r.get("width") or 5) / 2 + 1, (P[p] + P[q]) / 2
            new.append({"why": f"closed: fault at {f['name'] or f['class']} {w}: {', '.join(sorted(set(f['what'])))[:80]}", "for": w, "on": r["id"], "class": r["class"],
                        "line": [round(float(v), 1) for v in (m[0] - t[1] * h, m[1] + t[0] * h, m[0] + t[1] * h, m[1] - t[0] * h)]})
    keep = []
    for b in new:  # one barrier for two faults
        c = np.reshape(b["line"], (2, 2)).mean(0)
        if not any(o["on"] == b["on"] and np.hypot(*(np.reshape(o["line"], (2, 2)).mean(0) - c)) < 4 for o in keep):
            keep.append(b)
    a.add.write_text(json.dumps(keep, ensure_ascii=False, indent=1))
    for b in keep:
        print("  new", b["for"], "on", b["on"], b["class"], b["line"], b["why"][8:])
    rest = report(closed + keep, "with the new barriers")
for w, f in sorted(rest, key=lambda v: v[1]["class"] == "service"):
    print("  still open", w, f["class"], f["name"], f["at"][0], ", ".join(f["what"]))
if a.lists:
    a.lists.mkdir(parents=True, exist_ok=True)
    part, big, _ = network(closed)
    small, seen = [], {w for w, _ in rest}
    for f in json.loads(a.ride.read_text()):
        if f["kind"] == "step" and f["way"] not in seen and f["way"] in ways:
            n = min(ways[f["way"]], key=lambda n: lines[n].distance(Point(f["at"])))
            if part[node[at(n, lines[n].project(Point(f["at"])))]] == big:
                small.append((f["way"], f["class"], f["name"] or "", *f["at"], round(abs(f["worst"]) * 100)))
    tsv = lambda name, head, rows: (a.lists / name).write_text("\n".join("\t".join(map(str, q)) for q in [head, *rows]) + "\n")
    tsv("steps.tsv", ("way", "class", "name", "x", "z", "step_cm"), sorted(small, key=lambda q: -q[5]))
    tsv("left-open.tsv", ("way", "class", "name", "x", "z", "what"), [(w, f["class"], f["name"] or "", *f["at"][0], ", ".join(f["what"])) for w, f in rest])
    rows = []
    for b in closed:
        l = LineString([b["line"][:2], b["line"][2:]])
        for w in sorted({pieces[own[A[i]]][0]["id"] for i in etree.query(l, "intersects")}):
            q = pieces[ways[w][0]][0]
            if b.get("on", w) == w or not (q.get("bridge") or q.get("tunnel")):
                rows.append((w, q["class"], q.get("name") or q.get("ref") or "", *(round(float(v), 1) for v in np.reshape(b["line"], (2, 2)).mean(0)), b["why"]))
    tsv("closed.tsv", ("way", "class", "name", "x", "z", "why"), sorted(rows))
    print(len(small), "streets with a step of 12 cm or more,", len(rest), "left open,", len(rows), "barriers on ways,", len({q[0] for q in rows}), "ways")
