#!/usr/bin/env python3
"""The tracks the tram 701 and the S-Bahn S6 run on, for the moving rail traffic.

Writes regions/de-0211-duesseldorf/content/traffic/rails/lines.json: per line and direction the whole way that the open data gives
(the railway only as far as there is ground, the tram all of it), as [x, y, z, …] in world metres with y = top of the rail, the
fastest speed at each point in km/h, and the stops as metres along the way of the MIDDLE of the train.
Heights: the game's own ground; across bridges the built deck, or a straight line where none is built.
Outside the built area the last height goes on: nothing is drawn there.
Usage: rails.py <transit folder> <full world> <out.json> <bridge folder> [<bridge folder> …]
       REFS=704,705,… rails.py …   today's trams of the city instead, from that folder's lines.json
       (tools/bake/transit.py for the whole city), into regions/de-0211-duesseldorf/content/traffic/tram-lines.json
       SHORT=705,707,709 …   these lines end at the last stop that has ground; `to` stays what the tram has on its sign
       RAILWAYS=S6 rails.py …      these railway lines over the whole built area, from the folder of
       `tools/bake/transit.py --area … --rails-only`; in <out.json> they take the place of the same lines, the others stay
"""
import json
import math
import os
import sys
from pathlib import Path

import numpy as np

WANTED = {"701": "tram", "S6": "sbahn"}
REFS = os.environ.get("REFS", "")
if REFS:
    WANTED = {r: "tram" for r in REFS.split(",")}
RAILWAYS = [r for r in os.environ.get("RAILWAYS", "").split(",") if r]
if RAILWAYS:
    WANTED = {r: "sbahn" for r in RAILWAYS}
# where the line went in 2005, by its end today
ENDS_2005 = {"S6": {"Köln Worringen": "Köln", "Essen Hbf": "Essen", "Essen Hbf.": "Essen"}}
BESIDE = 2.7  # a platform is looked for so many metres from the middle of the track
NO_GROUND = 600.0  # a railway goes on over a hole in the built ground up to so many metres
SHORT = os.environ.get("SHORT", "").split(",")
RAIL = {"tram": 0.03, "sbahn": 0.20}  # top of the rail over the ground (tools/bake/roads_geom.py)
DECK = {"tram": 0.03, "sbahn": 0.17}  # over the ballast on a bridge (tools/bake/bridges.py)
TOP = {"tram": 50, "sbahn": 120}  # km/h
SIDEWAYS = {"tram": 0.7, "sbahn": 0.8}  # m/s² in a bend
SLOWEST = {"tram": 12, "sbahn": 60}
STEP = 4.0
MISSING = 500.0  # so many metres of a tram line without ground: it ends before them
HOLE = 2.0  # what a metre without ground or deck costs a track, against metres up and down

transit, world, out, *decks = sys.argv[1:]


def pts(line):
    return [(line[i], line[i + 1]) for i in range(0, len(line), 2)]


def near(p, line):
    best, s = (1e9, 0.0), 0.0
    for a, b in zip(line, line[1:]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        n = math.hypot(dx, dz)
        if n == 0:
            continue
        t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / n**2))
        best = min(best, (math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz), s + t * n))
        s += n
    return best


HEIGHTS, SOLIDS = {}, {}


def ground(x, z):
    """As src/world/heightgrid.ts does it: each 2 m cell split from (i+1, j) to (i, j+1)."""
    ix, iz = math.floor(x / 500), math.floor(z / 500)
    if (ix, iz) not in HEIGHTS:
        f = Path(world) / "tiles" / f"{ix}_{iz}" / "height.bin"
        HEIGHTS[ix, iz] = np.fromfile(f, "<f4").reshape(251, 251) if f.exists() else None
    h = HEIGHTS[ix, iz]
    if h is None:
        return None
    gx, gz = (x - ix * 500) / 2, (z - iz * 500) / 2
    i, j = min(int(gx), 249), min(int(gz), 249)
    fx, fz = gx - i, gz - j
    a, b, c, d = (float(h[q]) for q in ((j, i), (j, i + 1), (j + 1, i), (j + 1, i + 1)))
    return a + fx * (b - a) + fz * (c - a) if fx + fz <= 1 else d + (1 - fx) * (c - d) + (1 - fz) * (b - d)


def deck(x, z, about):
    """Top of a built bridge here, within a metre of the expected height."""
    key = (math.floor(x / 500), math.floor(z / 500))
    if key not in SOLIDS:
        tris = []
        for d in decks:
            f = Path(d) / f"{key[0]}_{key[1]}" / "collision.bin"
            if f.exists() and f.stat().st_size > 8:
                raw = f.read_bytes()
                nv, nt = np.frombuffer(raw, "<u4", 2)
                v = np.frombuffer(raw, "<f4", nv * 3, 8).reshape(-1, 3)
                tris.append(v[np.frombuffer(raw, "<u4", nt * 3, 8 + int(nv) * 12).reshape(-1, 3)])
                break
        SOLIDS[key] = np.concatenate(tris) if tris else np.zeros((0, 3, 3))
    t = SOLIDS[key]
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    n = (b[:, 0] - a[:, 0]) * (c[:, 2] - a[:, 2]) - (c[:, 0] - a[:, 0]) * (b[:, 2] - a[:, 2])
    ok = np.abs(n) > 1e-6
    a, b, c, n = a[ok], b[ok], c[ok], n[ok]
    u = ((x - a[:, 0]) * (c[:, 2] - a[:, 2]) - (c[:, 0] - a[:, 0]) * (z - a[:, 2])) / n
    w = ((b[:, 0] - a[:, 0]) * (z - a[:, 2]) - (x - a[:, 0]) * (b[:, 2] - a[:, 2])) / n
    hit = (u >= 0) & (w >= 0) & (u + w <= 1)
    y = (a[:, 1] + u * (b[:, 1] - a[:, 1]) + w * (c[:, 1] - a[:, 1]))[hit]
    y = y[np.abs(y - about) < 1]
    return float(y.max()) if len(y) else None


DRAWN = {}
LAID = ("drive_", "road_", "path_", "pave_", "ballast", "concrete", "verge_", "cobble", "sett")


def surfaces(x, z):
    """Heights of all built decks over this point, from the drawn bridges."""
    key = (math.floor(x / 500), math.floor(z / 500))
    if key not in DRAWN:
        tris = [np.zeros((0, 3, 3), "f4")]
        for d in decks:
            f = Path(d) / f"{key[0]}_{key[1]}" / "bridges.glb"
            if not f.exists():
                continue
            raw = f.read_bytes()
            n = int(np.frombuffer(raw, "<u4", 1, 12)[0])
            j, base = json.loads(raw[20 : 20 + n]), 28 + n
            for node in j["nodes"]:
                if "mesh" not in node or not node["name"].startswith(LAID):
                    continue
                for q in j["meshes"][node["mesh"]]["primitives"]:
                    a, k = j["accessors"][q["attributes"]["POSITION"]], j["accessors"][q["indices"]]
                    va, vk = j["bufferViews"][a["bufferView"]], j["bufferViews"][k["bufferView"]]
                    assert a["componentType"] == 5126
                    step = va.get("byteStride", 12)
                    v = np.ndarray((a["count"], 3), "<f4", raw, base + va.get("byteOffset", 0) + a.get("byteOffset", 0), (step, 4))
                    ix = np.frombuffer(raw, {5123: "<u2", 5125: "<u4"}[k["componentType"]], k["count"], base + vk.get("byteOffset", 0) + k.get("byteOffset", 0))
                    tris.append(v[ix.reshape(-1, 3)])
        t = np.concatenate(tris).astype(float)
        e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
        up = np.cross(e1, e2)
        t = t[np.abs(up[:, 1]) > 0.8 * np.linalg.norm(up, axis=1) + 1e-9]
        DRAWN[key] = t, t[:, :, [0, 2]].min(1), t[:, :, [0, 2]].max(1)
    t, lo, hi = DRAWN[key]
    t = t[(lo[:, 0] <= x) & (hi[:, 0] >= x) & (lo[:, 1] <= z) & (hi[:, 1] >= z)]
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    n = (b[:, 0] - a[:, 0]) * (c[:, 2] - a[:, 2]) - (c[:, 0] - a[:, 0]) * (b[:, 2] - a[:, 2])
    u = ((x - a[:, 0]) * (c[:, 2] - a[:, 2]) - (c[:, 0] - a[:, 0]) * (z - a[:, 2])) / n
    w = ((b[:, 0] - a[:, 0]) * (z - a[:, 2]) - (x - a[:, 0]) * (b[:, 2] - a[:, 2])) / n
    on = (u >= 0) & (w >= 0) & (u + w <= 1)
    return sorted({round(float(v), 2) for v in (a[:, 1] + u * (b[:, 1] - a[:, 1]) + w * (c[:, 1] - a[:, 1]))[on]})


def laid(ss, x, z):
    """The heights along a track where ground and decks lie over each other: the way through them with the least up and down."""
    best = None
    decks_at = [surfaces(*q) for q in zip(x, z)]
    built = ss[[i for i, h in enumerate(decks_at) if h]]
    for i, q in enumerate(zip(x, z)):
        g = ground(*q)
        here = ([] if g is None else [g]) + decks_at[i]
        if not here:
            here = [math.nan]
        if best is None or math.isnan(here[0]) or math.isnan(best[0][0]):
            best = [(h, (min((b[1] for b in best), default=0) if best else 0), (min(best, key=lambda b: b[1]) if best else None)) for h in here]
            continue
        d = ss[i] - ss[i - 1]
        new = []
        for h in here:
            cost, b = min(((b[1] + abs(h - b[0]) + 20 * max(0, abs(h - b[0]) - 0.07 * d - 0.05), b) for b in best), key=lambda c: c[0])
            new.append((h, cost, b))
        # between the edge of the ground and the first slab of a deck there can be a few metres of neither: straight on
        if len(built) and np.abs(built - ss[i]).min() < 8:
            new += [(b[0], b[1] + HOLE * d, b) for b in best if min(abs(h - b[0]) for h in here) > 0.07 * d + 0.3]
        best = new
    at, out = min(best, key=lambda b: b[1]), []
    while at:
        out.append(at[0])
        at = at[2]
    return np.array(out[::-1])


def spot(line, s):
    for a, b in zip(line, line[1:]):
        n = math.dist(a, b)
        if s <= n and n:
            return a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n
        s -= n
    return line[-1]


def built(line, margin=400):
    """From where to where a railway line is kept: the part with ground, and enough beyond it for a train to
    leave the world without braking for the end of its line."""
    n = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(line, line[1:])])])
    s = np.arange(0, n[-1], 5.0)
    p = np.array(line)
    on = [v for v, x, z in zip(s, np.interp(s, n, p[:, 0]), np.interp(s, n, p[:, 1])) if ground(x, z) is not None]
    if RAILWAYS:
        # the world has long arms along the motorways: only the longest stretch in one piece counts
        cuts = [0, *(i + 1 for i in range(len(on) - 1) if on[i + 1] - on[i] > NO_GROUND), len(on)]
        on = max((on[i:j] for i, j in zip(cuts, cuts[1:])), key=len)
    a, b = max(0, on[0] - margin), min(n[-1], on[-1] + margin)
    inside = [q for q, v in zip(line, n) if a < v < b]
    at = lambda v: (float(np.interp(v, n, p[:, 0])), float(np.interp(v, n, p[:, 1])))
    return [at(a), *inside, at(b)], a, (on[0], on[-1])


def way(line, kind, tracks):
    p = [q for i, q in enumerate(line) if not i or math.dist(q, line[i - 1]) > 0.05]
    s = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(p, p[1:])])])
    p = np.array(p)
    # every map point stays, long straights get points in between for the heights
    ss = sorted(set(np.round(np.concatenate([np.linspace(a, b, max(2, math.ceil((b - a) / STEP) + 1)) for a, b in zip(s, s[1:])]), 3)))
    x, z = np.interp(ss, s, p[:, 0]), np.interp(ss, s, p[:, 1])
    ss = np.array(ss)
    y = np.array([g if (g := ground(*q)) is not None else np.nan for q in zip(x, z)]) + RAIL[kind]
    if REFS or RAILWAYS:
        y = laid(ss, x, z) + RAIL[kind]
    known = np.flatnonzero(~np.isnan(y))
    y = np.interp(ss, ss[known], y[known])
    if REFS:
        # no tram climbs like that: a cutting beside the track or a house's cellar is in the ground there
        grade = np.abs(np.diff(y)) / np.maximum(np.diff(ss), 0.5)
        good = np.ones(len(ss), bool)
        for i in np.flatnonzero(grade > 0.12):
            good &= np.abs(ss - ss[i]) > 6
        middle = np.array([np.median(y[np.abs(ss - v) < 120]) for v in ss])
        for i in np.flatnonzero(np.diff(good.astype(int)) == -1):
            j = i + 1 + int(np.argmax(np.r_[good[i + 1 :], True]))
            print(f"    ground is not the track at {ss[i + 1]:.0f}–{ss[min(j, len(ss)) - 1]:.0f} m ({x[i + 1]:.0f}, {z[i + 1]:.0f}): {(y[i + 1 : j] - middle[i + 1 : j]).min():+.1f} to {(y[i + 1 : j] - middle[i + 1 : j]).max():+.1f} m")
        y = np.interp(ss, ss[good], y[good])
    if kind == "sbahn":
        # a railway lies level: where the ground dips under a bridge or a road embankment lies over the
        # track, the ground model is not the track
        middle = np.array([np.median(y[np.abs(ss - v) < 200]) for v in ss])
        good = np.abs(y - middle) < 0.3
        for i in np.flatnonzero(np.diff(good.astype(int)) == -1):
            j = i + 1 + int(np.argmax(np.r_[good[i + 1 :], True]))
            q = y[i + 1 : j]
            w = np.abs(q - middle[i + 1 : j]).argmax()
            print(f"    ground is not the track at {ss[i + 1]:.0f}–{ss[j - 1]:.0f} m ({x[i + 1 + w]:.0f}, {z[i + 1 + w]:.0f}): {q[w] - middle[i + 1 + w]:+.1f} m")
        y = np.interp(ss, ss[good], y[good])
    spans = []
    limit = np.full(len(ss), float(TOP[kind]))
    for t in tracks:
        a, b = near(t["pts"][0], line), near(t["pts"][-1], line)
        if max(a[0], b[0]) > 0.3 or abs(abs(a[1] - b[1]) - t["len"]) > 2:
            continue
        lo, hi = sorted((a[1], b[1]))
        on = (ss >= lo) & (ss <= hi)
        if str(t.get("maxspeed", "")).isdigit():
            limit[on] = np.minimum(limit[on], int(t["maxspeed"]))
        if t.get("bridge") and not REFS and not RAILWAYS:
            spans.append((lo, hi))
    for lo, hi in sorted(spans):
        # the 2 m grid of the ground already dips a little before the bridge begins
        a, b = np.interp([lo - 6, hi + 6], ss, y)
        on = np.flatnonzero((ss > lo - 6) & (ss < hi + 6))
        built = 0
        for i in on:
            straight = a + (b - a) * (ss[i] - lo + 6) / (hi - lo + 12)
            d = deck(x[i], z[i], straight - RAIL[kind])
            built += d is not None
            y[i] = straight if d is None else d + DECK[kind]
        print(f"    bridge {lo:.0f}–{hi:.0f}: {built} of {len(on)} points on a built deck, y {y[on].min():.2f}–{y[on].max():.2f}")
    # no steps: a train does not hop
    even = np.arange(0, ss[-1] + 1, 1.0)
    wide = 9 if kind == "sbahn" else 4
    ye = np.interp(even, ss, y)
    pad = np.pad(ye, wide, mode="edge")
    y = np.interp(ss, even, np.convolve(pad, np.ones(2 * wide + 1) / (2 * wide + 1), "valid"))
    # bends: radius over 12 m of tram track, 40 m of railway
    r = 6 if kind == "tram" else 20
    at = lambda v: np.stack([np.interp(v, ss, x), np.interp(v, ss, z)], 1)
    a, b = at(np.clip(ss - r, 0, ss[-1])), at(np.clip(ss + r, 0, ss[-1]))
    m = np.stack([x, z], 1)
    d1, d2 = m - a, b - m
    turn = np.abs(np.arctan2(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0], (d1 * d2).sum(1)))
    radius = r / np.maximum(turn, 1e-4)
    limit = np.minimum(limit, np.maximum(SLOWEST[kind], np.sqrt(SIDEWAYS[kind] * radius) * 3.6))
    grade = np.abs(np.diff(y) / np.maximum(np.diff(ss), 0.5))
    print(f"    {ss[-1]:.0f} m, {len(ss)} points, y {y.min():.1f}–{y.max():.1f}, steepest {grade.max() * 100:.1f} % at {ss[grade.argmax()]:.0f} m, slowest {limit.min():.0f} km/h")
    # leave out what a straight line gives anyway
    keep = [0]
    for i in range(1, len(ss) - 1):
        k = keep[-1]
        q = np.arange(k + 1, i + 1)
        f = (ss[q] - ss[k]) / (ss[i + 1] - ss[k])
        off = max(np.abs(v[q] - (v[k] + (v[i + 1] - v[k]) * f)).max() for v in (x, z))
        if off > 0.01 or np.abs(y[q] - (y[k] + (y[i + 1] - y[k]) * f)).max() > 0.02 or limit[i + 1] != limit[k]:
            keep.append(i)
    keep.append(len(ss) - 1)
    return [round(float(v), 2) for i in keep for v in (x[i], y[i], z[i])], [round(float(limit[i])) for i in keep]


def on_ground(line):
    """The part of a tram line that has ground: it begins and ends at the last stops there. As `built`."""
    n = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(line, line[1:])])])
    s = np.arange(0, n[-1], 1.0)
    p = np.array(line)
    on = [v for v, x, z in zip(s, np.interp(s, n, p[:, 0]), np.interp(s, n, p[:, 1])) if ground(x, z) is not None]
    # a stop just outside keeps its place: the last height goes on there
    a, b = 0 if on[0] < MISSING else on[0] + 4, n[-1] if on[-1] > n[-1] - MISSING else on[-1] - 4
    if a == 0 and b == n[-1]:
        return line, 0, (0, math.inf)
    at = lambda v: (float(np.interp(v, n, p[:, 0])), float(np.interp(v, n, p[:, 1])))
    return [at(a), *(q for q, v in zip(line, n) if a < v < b), at(b)], a, (a + 10 if a else 0, b - 40 if b < n[-1] else math.inf)


def mapped_platforms():
    """Outlines of the mapped platforms, with their boxes."""
    found = {}
    for t in json.load(open(f"{world}/manifest.json"))["tiles"]:
        file = Path(f"{world}/tiles/{t['id']}/data.json")
        for a in json.load(open(file)).get("areas", []) if file.exists() else []:
            if a["kind"] == "platform":
                ring = pts(a["rings"][0])
                found[t["id"], a["id"]] = ring
    # the world leaves some out, the list of stops has them
    for q in platforms.values():
        if len(q.get("outline") or []) >= 6:
            found[q["id"]] = pts(q["outline"])
    return [(r, min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r)) for r in found.values()]


def inside(x, z, ring):
    c = False
    for (a, b), (e, f) in zip(ring, ring[-1:] + ring[:-1]):
        if (b > z) != (f > z) and x < (e - a) * (z - b) / (f - b) + a:
            c = not c
    return c


def platform_side(line, s):
    """'left' or 'right' of a train whose middle stands at s: where most of a mapped platform lies; None where the map has none."""
    count = {"right": 0, "left": 0}
    for d in range(-60, 61, 5):
        (ax, az), (bx, bz) = spot(line, max(0, s + d - 1)), spot(line, max(0, s + d + 1))
        n = math.dist((ax, az), (bx, bz))
        if not n:
            continue
        for side, k in (("right", 1), ("left", -1)):
            x, z = (ax + bx) / 2 - (bz - az) / n * BESIDE * k, (az + bz) / 2 + (bx - ax) / n * BESIDE * k
            count[side] += any(x0 <= x <= x1 and z0 <= z <= z1 and inside(x, z, ring) for ring, x0, z0, x1, z1 in PLATFORMS)
    best = max(count, key=count.get)
    return best if count[best] >= 5 and count[best] > 2 * min(count.values()) else None


data = json.load(open(f"{transit}/{'lines' if REFS or RAILWAYS else 'lines-2005'}.json"))
tracks = [{**t, "pts": pts(t["line"])} for t in json.load(open(f"{transit}/tracks.json"))["tracks"] if len(t["line"]) >= 4]
for t in tracks:
    t["len"] = sum(math.dist(a, b) for a, b in zip(t["pts"], t["pts"][1:]))
platforms = {q["id"]: q for st in json.load(open(f"{transit}/stops.json"))["stops"] for q in st["platforms"]}
PLATFORMS = mapped_platforms() if RAILWAYS else []
lines = []
for l in data["lines"]:
    kind = WANTED.get(l["ref"])
    ways = l["directions"] if kind else []
    if RAILWAYS:
        ways = [d for d in ways if d["main"]]
        for d in ways:
            # it may leave the area and come back: the piece with the most of it
            run = max(range(len(d["runs"])), key=lambda i: d["runs"][i]["length"])
            d["runs"], d["stops"] = [d["runs"][run]], [s for s in d["stops"] if s["run"] == run]
            d["to"] = ENDS_2005.get(l["ref"], {}).get(d["to"], d["to"])
    if REFS and ways:
        # the longest there and the longest back; the others only drive a part of them
        ways = sorted(ways, key=lambda d: -d["runs"][0]["length"])
        back = next(d for d in ways if math.dist(d["runs"][0]["line"][:2], ways[0]["runs"][0]["line"][:2]) > 2000)
        ways = [ways[0], back]
    for d in ways:
        print(l["ref"], d["to"])
        assert len(d["runs"]) == 1
        line = pts(d["runs"][0]["line"])
        cut, (first, last) = 0, (0, math.inf)
        if kind == "sbahn":
            line, cut, (first, last) = built(line)
            print(f"    ground from {first:.0f} to {last:.0f} m; kept from {cut:.0f} m")
        elif l["ref"] in SHORT:
            line, cut, (first, last) = on_ground(line)
        xyz, speed = way(line, kind, tracks)
        stops = []
        for st in d["stops"]:
            s = st["s"]
            if kind == "tram":
                ring = platforms.get(st.get("platform"), {}).get("outline")
                along = [near(q, line)[1] + cut for q in pts(ring)] if ring else []
                # beside a long platform the tram stands in its middle; else the map's point is where its front stands
                s = (min(along) + max(along)) / 2 if along and max(along) - min(along) > 35 else s - 18
            if not first < s < last or (RAILWAYS and ground(*spot(line, s - cut)) is None):
                print("    left out, no ground there:", st["name"])
                continue
            stops.append({"name": st.get("name2005", st["name"]), "s": round(s - cut, 1)})
            side = platform_side(line, s - cut) if RAILWAYS else None
            if side:
                stops[-1]["side"] = side
        lines.append({"ref": l["ref"], "kind": kind, "to": d["to"].removeprefix("Düsseldorf "), "stops": stops, "line": xyz, "speed": speed})
if RAILWAYS:
    old = json.load(open(out))["lines"]
    order = [(l["ref"], l["to"]) for l in old]
    lines = [l for l in old if l["ref"] not in RAILWAYS] + lines
    lines.sort(key=lambda l: order.index((l["ref"], l["to"])) if (l["ref"], l["to"]) in order else len(order))
json.dump({"credit": data["credit"] + "; heights: Geobasis NRW, dl-de/zero-2-0", "lines": lines}, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
