# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2"]
# ///
"""Motorway corridors: high-voltage lines and wind turbines along the motorways, as one small list for the whole region.

    uv run tools/bake/motorway/structures/power.py <power.pkl> <strip.pkl> <squares.json> <power_ground.json> <out folder>

`squares.json`: ids of all squares the joined world will have. `power_ground.json`: ground height by map node, from the
carriageway layer. Writes <out>/structures/power.json, drawn by src/world/power.ts:

    {credit, towers: [[x, z, foot, type, height, turn], …], spans: [[tower, tower], …], turbines: [[x, z, foot, hub, rotor radius], …]}

metres; `turn` = compass radians of the way the line runs; types = TYPES. And layers/structures.json for merge.py.
"""
import json
import pickle
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import chains as ch  # noqa: E402

REACH, WIND, OUT = 1000, 2000, 400  # metres to a carriageway; metres outside the squares
TYPES = ["donau", "tonne", "one_level", "donau_low_arm"]
T = 500


def kind(tags, volt, cables):
    """Shape and height by the mapped design, else by voltage."""
    d = tags.get("design", "")
    big = volt >= 220000
    if d.startswith("donau;") or (big and cables >= 9):
        return 3, 58 if volt >= 380000 else 50
    if d.startswith("donau"):
        return 0, 50 if big else 31
    if d.startswith("three"):
        return 1, 46 if big else 33
    if d.startswith("one") or d.startswith("two"):
        return 2, 38 if big else 25
    return (0, 50 if volt >= 380000 else 44) if big else (1, 31) if cables >= 6 else (0, 29)


def main():
    power, strip, squares, heights, out = sys.argv[1:]
    out = Path(out)
    P = pickle.load(open(power, "rb"))
    ways_ = [w for w in pickle.load(open(strip, "rb"))["ways"] if len(w[2]) > 1 and ch.kind_of(w[1]) in ("main", "link", "road")]
    fast = shapely.STRtree([shapely.LineString(w[2]) for w in ways_ if w[1]["highway"] == "motorway"])
    ids = json.load(open(squares))
    land = shapely.union_all([shapely.box(i * T, j * T, i * T + T, j * T + T) for i, j in (map(int, t.split("_")) for t in ids)])
    shapely.prepare(land)
    ground = json.load(open(heights))
    foot = lambda n: ground.get(str(n))  # noqa: E731

    def near(x, z, reach):
        p = shapely.Point(x, z)
        return len(fast.query(p, "dwithin", distance=reach)) > 0 and shapely.dwithin(land, p, OUT)

    nodes = {n[0]: n for n in P["nodes"]}
    volt, cables, runs = defaultdict(int), defaultdict(int), set()
    for _, t, _, nd in P["ways"]:
        if t.get("power") != "line" or t.get("location") == "underground":
            continue
        v = max((int(x) for x in t.get("voltage", "110000").split(";") if x.strip().isdigit()), default=110000)
        c = sum(int(x) for x in t.get("cables", "3").split(";") if x.strip().isdigit())
        seq = [n for n in nd if n in nodes and nodes[n][1].get("power") == "tower"]
        for n in seq:
            volt[n] = max(volt[n], v)
            cables[n] += c
        for a, b in zip(seq[:-1], seq[1:]):
            if 5 < np.hypot(nodes[a][2] - nodes[b][2], nodes[a][3] - nodes[b][3]) < 900:
                runs.add((min(a, b), max(a, b)))
    ends = defaultdict(list)
    for a, b in runs:
        d = np.array(nodes[b][2:4]) - nodes[a][2:4]
        ends[a].append(d)
        ends[b].append(d)
    place, towers, lost = {}, [], Counter()
    for n, ds in sorted(ends.items()):
        _, t, x, z = nodes[n]
        if not near(x, z, REACH):
            continue
        y = foot(n)
        if y is None:
            lost["no terrain"] += 1
            continue
        k, h = kind(t, volt[n], cables[n])
        a = np.array([np.arctan2(d[0], -d[1]) for d in ds])
        turn = np.arctan2(np.sin(2 * a).sum(), np.cos(2 * a).sum()) / 2  # the middle of its lines, whichever way they run
        place[n] = len(towers)
        towers.append([round(x, 1), round(z, 1), y, k, round(float(ch.num(t.get("height"), h)), 1), round(float(turn), 3)])
    spans = sorted((place[a], place[b]) for a, b in runs if a in place and b in place)
    wind = []
    for n, t, x, z in P["nodes"]:
        if t.get("generator:source") != "wind" or not near(x, z, WIND):
            continue
        y, total, rotor = foot(n), ch.num(t.get("height")), ch.num(t.get("rotor:diameter"))
        rotor = rotor / 2 if rotor else (total * 0.3 if total else 33)
        h = ch.num(t.get("height:hub")) or (total - rotor if total else 72)
        if y is None:
            lost["turbine, no terrain"] += 1
        elif h > 25:
            wind.append([round(x, 1), round(z, 1), y, round(h, 1), round(rotor, 1)])
    (out / "structures").mkdir(parents=True, exist_ok=True)
    (out / "layers").mkdir(exist_ok=True)
    text = json.dumps({"credit": "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW DGM1 (dl-de/zero-2-0)", "towers": towers, "spans": spans, "turbines": wind}, ensure_ascii=False, separators=(",", ":"))
    (out / "structures" / "power.json").write_text(text)
    tiles = sorted(f.stem for f in (out / "structures").glob("*_*.json"))
    (out / "layers" / "structures.json").write_text(json.dumps({"structures": {"path": "structures", "tiles": tiles, "bytes": sum(f.stat().st_size for f in (out / "structures").iterdir())}, "credits": ["© OpenStreetMap contributors, ODbL 1.0"]}, ensure_ascii=False))
    inside = sum(land.contains(shapely.Point(t[0], t[1])) for t in towers)
    crossing = sum(len(fast.query(shapely.LineString([towers[a][:2], towers[b][:2]]), "intersects")) > 0 for a, b in spans)
    hard = [w for w in ways_ if w[1].get("tunnel") in (None, "no")]
    lines = [shapely.LineString(w[2]) for w in hard]
    tree, on = shapely.STRtree(lines), []
    for t in towers:  # feet on a paving
        p = shapely.Point(t[0], t[1])
        for k in tree.query(p, "dwithin", distance=20):
            l, r = ch.section(hard[k][1])[2:4]
            if lines[k].distance(p) < max(l, r) + t[4] * 0.07:
                on.append((t[0], t[1], round(float(lines[k].distance(p)), 1), hard[k][1]["highway"]))
    print(len(towers), "towers", dict(Counter(TYPES[t[3]] for t in towers)), inside, "on squares,", len(spans), "spans,", crossing, "cross a motorway,", len(wind), "turbines,", dict(lost), len(text), "bytes")
    print("feet on a paving:", on)


main()
