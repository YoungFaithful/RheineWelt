# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2"]
# ///
"""Where the railways and trams of a finished world do not fit it: measured from its files, nothing is written into the world.

  uv run tools/traffic/rail_levels.py <joined world> <region folder> <out.json> [x z]

Two rides. The first goes along every line a train of the game runs on (content/traffic, content/underground), metre by metre:
does its height climb evenly, does the ground, a street, a kerb, a deck or a wall stand in its way, is there anything under it, are
rails drawn where it runs. The second goes along the mapped tracks that are a tunnel, a bridge or on a layer of their own, trains or
not: are rails drawn, do they meet those of the next track, is the ground open where a tunnel ends, does a road that should pass
above or below lie on the rails. Neighbouring places of one kind are one finding. With x z it prints what it measures around there.
"""
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from world_at import drawn, ground, hits, in_tube, look_into, mouth, name, solid, soup_at, tops

world, region, out, *spot = sys.argv[1:]
world, region = Path(world), Path(region)
AROUND = [float(v) for v in spot]
# half the width of a train that has to be free, its height, the steepest slope over 20 m, the sharpest bend up or down (1/m)
ROOM = {"tram": (1.1, 3.4), "sbahn": (1.25, 4.1)}
STEEP = {"tram": 0.07, "sbahn": 0.04}
STEP = 1.0


look_into(world, region)


# ------------------------------------------------------------------ findings
FOUND = []


def note(kind, x, y, z, size, who, more=""):
    FOUND.append({"kind": kind, "x": round(float(x), 1), "y": round(float(y), 2), "z": round(float(z), 1), "size": round(float(size), 2), "who": who, "more": more})


def look(q, *v):
    if AROUND and math.hypot(q[0] - AROUND[0], q[2] - AROUND[1]) < 25:
        print(*v)


SEEN = set()
RIDDEN = Counter()


def ride(ref, kind, P):
    """Along the way of a train: P = points x, y, z."""
    half, high = ROOM[kind]
    s = np.concatenate(([0], np.cumsum(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 2])))))
    at = np.arange(0, s[-1], STEP)
    x, y, z = (np.interp(at, s, P[:, i]) for i in range(3))
    for i in range(len(at) - 1):
        if AROUND and math.hypot(x[i] - AROUND[0], z[i] - AROUND[1]) > 30:
            continue
        key = (int(x[i] // 1.5), int(z[i] // 1.5), int(y[i] // 1), kind)
        if key in SEEN:
            continue
        SEEN.add(key)
        g = ground(x[i], z[i])
        if g is None:
            continue
        RIDDEN[kind] += STEP
        q = (x[i], y[i], z[i])
        dx, dz = x[i + 1] - x[i], z[i + 1] - z[i]
        n = math.hypot(dx, dz) or 1
        dx, dz = dx / n, dz / n
        j, k = max(0, i - 10), min(len(at) - 1, i + 10)
        slope = (y[k] - y[j]) / (at[k] - at[j])
        if abs(slope) > STEEP[kind]:
            note("slope", *q, abs(slope) * 100, ref)
        if 4 <= i < len(at) - 4:
            bend = abs((y[i + 4] - y[i]) - (y[i] - y[i - 4])) / 16
            if bend > 0.012:
                note("kink", *q, bend * 100, ref)
        if in_tube(*q):
            RIDDEN["in tubes"] += STEP
            continue
        near = mouth(q[0], q[2])
        side = [(-dz * w, dx * w) for w in (-half + 0.15, 0, half - 0.15)]
        got = tops(solid, x[i], z[i], y[i], side, 14, 14)
        floor = max([g] + [h for _, h, _ in got if h < y[i] + 0.3])
        look(q, f"{ref} s={at[i]:.0f} x={x[i]:.1f} z={z[i]:.1f} rail {y[i]:.2f} ground {g:.2f} floor {floor:.2f}", sorted({(round(h, 2), w) for _, h, w in got}))
        if g > y[i] + 0.12:
            note("ground over the rail", *q, g - y[i], ref, "mouth" if near < 60 else "")
        sunk = [h for _, h, w in got if w == "solid" and y[i] + 0.12 < h < y[i] + 1.3]
        if sunk and g < y[i] - 1:
            note("train sunk into its bridge", *q, max(sunk) - y[i], ref)
        elif y[i] - floor > 0.45:
            note("nothing under the rail", *q, y[i] - floor, ref)
        for _, h, w in got:
            if w == "pavement" and 0.08 < h - y[i] < 1:
                note("solid pavement over the rail", *q, h - y[i], ref)
                break
        # what a train would run into: rays along the track, and across it
        tri, what = soup_at(solid, x[i], z[i], half + STEP + 0.1)
        if len(tri):
            o = [[x[i] - dz * w, y[i] + up, z[i] + dx * w] for w in (-half, 0, half) for up in (1.25, high / 2 + 0.6, high)]
            d = [[dx * STEP * 1.05, y[i + 1] - y[i], dz * STEP * 1.05]] * len(o)
            for up in (1.25, high / 2 + 0.6, high):
                o.append([x[i] + dz * half, y[i] + up, z[i] - dx * half])
                d.append([-dz * 2 * half, 0, dx * 2 * half])
            o += [[x[i] - dz * w, y[i] + 1.25, z[i] + dx * w] for w in (-half, 0, half)]
            d += [[0, high - 1.25, 0]] * 3
            t = hits(tri, np.array(o), np.array(d, float))
            if not np.isnan(t).all():
                hit = [o[a][1] + d[a][1] * t[a, b] - y[i] for a, b in zip(*np.nonzero(~np.isnan(t)))]
                low = min(hit)
                note("deck too low" if low > 2.4 else "solid in the way", *q, high - low, ref, f"from {low:.1f} m over the rail")
        if i % 3 == 0:
            for way in (-1, 1):
                far = [ground(x[i] - dz * w * way, z[i] + dx * w * way) for w in (2, 4, 6, 8)]
                if None in far:
                    continue
                rise = [b - a for a, b in zip([min(g, y[i])] + far, far)]
                if max(rise) > 2 and far[0] - y[i] < 1:
                    o, d = np.array([[x[i], y[i] + 0.9, z[i]]]), np.array([[-dz * 8 * way, 0, dx * 8 * way]])
                    if all(np.isnan(hits(soup_at(k, x[i], z[i], 8)[0], o, d)).all() for k in (solid, drawn)):
                        note("steep bank without a wall", *q, max(rise), ref, "mouth" if near < 60 else "")
            rays = [(-dz * w, dx * w) for w in np.concatenate((np.arange(-0.86, -0.62, 0.03), np.arange(0.65, 0.87, 0.03)))] + [(0.0, 0.0)]
            seen = tops(drawn, x[i], z[i], y[i], rays, 1.6, 2.5)
            rail = [h for _, h, w in seen if w.endswith("rail") and "steel" not in w]
            top = [(h, w) for k, h, w in seen if k == len(rays) - 1 and not w.endswith("rail")]
            look(q, "   drawn", sorted({(round(h, 2), w) for _, h, w in seen}))
            if not rail and not (world / "roads" / name(x[i], z[i]) / "roads.glb").exists():
                note("square without drawn streets and rails", *q, 1, ref)
            elif not rail:
                note("no rails drawn", *q, 1, ref, "mouth" if near < 60 else "")
            else:
                best = min(rail, key=lambda h: abs(h - y[i]))
                if abs(best - y[i]) > 0.12:
                    note("train beside the height of its rails", *q, best - y[i], ref)
            over = [(h, w) for h, w in top if h > y[i] + (0.02 if re.search("grass|kerb", w) else 0.06) and h < y[i] + 1.5]
            if over:
                h, w = max(over)
                note(f"{'ballast or bed' if re.search('ballast|sleeper|bed', w) else 'grass' if 'grass' in w else 'kerb or paving' if re.search('kerb|pave|bank|path|concrete', w) else 'street'} drawn over the rail", *q, h - y[i], ref, w)


FILES = [("tram", "content/traffic/tram-lines.json"), ("", "content/traffic/rails/lines.json"), ("tram", "content/underground/lines.json")]
LINES = [(l["ref"], l["kind"], np.array(l["line"]).reshape(-1, 3)) for _, f in FILES for l in json.load(open(region / f))["lines"]]
for ref, kind, P in LINES:
    ride(ref, kind, P)
    print(ref, "ridden", dict(RIDDEN), len(FOUND), file=sys.stderr, flush=True)

# ------------------------------------------------------------------ the mapped tracks with a level of their own
RAIL = ("rail", "tram", "light_rail", "subway")
CARS = ("motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "living_street", "service")
TILES = [t["id"] for t in json.load(open(world / "manifest.json"))["tiles"]]
tracks, roads = {}, defaultdict(dict)
for t in TILES:
    f = world / "tiles" / t / "data.json"
    if not f.exists():
        continue
    d = json.load(open(f))
    for r in d.get("rails", []):
        if r["class"] in RAIL and len(r["line"]) >= 4:
            tracks[r["id"], tuple(r["line"][:4])] = r
    for r in d["roads"]:
        if len(r["line"]) >= 4:
            roads[t][r["id"], tuple(r["line"][:4])] = r
TRAINS = defaultdict(list)
for ref, kind, P in LINES:
    for a, b in zip(P, P[1:]):
        n = max(1, math.ceil(math.hypot(b[0] - a[0], b[2] - a[2]) / 2))
        for k in range(n):
            c = a + (b - a) * k / n
            TRAINS[int(c[0] // 4), int(c[2] // 4)].append((c, ref))


def train_at(x, z, reach=1.6):
    best = None
    for i in range(-1, 2):
        for j in range(-1, 2):
            for c, ref in TRAINS.get((int(x // 4) + i, int(z // 4) + j), ()):
                d = math.hypot(c[0] - x, c[2] - z)
                if d < reach:
                    best, reach = (float(c[1]), ref), d
    return best


def points(line, step):
    p = np.array(line).reshape(-1, 2)
    s = np.concatenate(([0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))))
    a = np.append(np.arange(0, s[-1], step), s[-1])
    return np.stack([np.interp(a, s, p[:, 0]), np.interp(a, s, p[:, 1])], 1)


def level(r):
    return r.get("layer", 1 if r.get("bridge") else -1 if r.get("tunnel") else 0)


def rail_height(x, z, dx, dz, about):
    """Height of the rails drawn at a place of a mapped track, the one nearest to `about`; none = None."""
    rays = [(-dz * w, dx * w) for w in np.concatenate((np.arange(-0.98, -0.5, 0.04), np.arange(0.52, 0.99, 0.04)))]
    got = [h for _, h, w in tops(drawn, x, z, about, rays, 14, 14) if w.endswith("rail") and "steel" not in w]
    return min(got, key=lambda h: abs(h - about)) if got else None


COUNT = Counter()
ENDS = defaultdict(list)
for r in tracks.values():
    for x, z, k in ((*r["line"][:2], 0), (*r["line"][-2:], -1)):
        ENDS[round(x), round(z)].append((r, k))
for r in tracks.values():
    here = level(r)
    if not (r.get("tunnel") or r.get("bridge") or here):
        continue
    COUNT[r["class"], "tunnel" if r.get("tunnel") else "bridge" if r.get("bridge") else "layer", here] += 1
    p = points(r["line"], 4)
    if len(p) < 2:
        continue
    what = f"{r['class']} {r['id']} layer {here}" + (" siding" if r.get("service") else "")
    missing, last = [], None
    for i, (x, z) in enumerate(p):
        if AROUND and math.hypot(x - AROUND[0], z - AROUND[1]) > 30:
            continue
        a, b = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]
        dx, dz = (b - a) / (np.hypot(*(b - a)) or 1)
        g = ground(x, z)
        if g is None:
            continue
        t = train_at(x, z)
        about = t[0] if t else g
        if r.get("tunnel") and (in_tube(x, about, z) or any(in_tube(x, q, z, 2.5) for q in np.arange(g - 24, g, 2))):
            COUNT["metres of tunnel with a tube"] += 4
            last = None
            continue
        h = rail_height(x, z, dx, dz, about)
        look((x, 0, z), what, f"x={x:.1f} z={z:.1f} ground {g:.2f} rails {h} train {t}")
        if h is None:
            missing.append((x, g, z))
        elif last is not None and abs(h - last) > 0.4:
            note("rails jump", x, h, z, abs(h - last), what)
        last = h
        if h is not None and r.get("tunnel") and g > h + 0.3:
            note("tunnel full of ground", x, h, z, g - h, what)
    if missing:
        x, g, z = missing[len(missing) // 2]
        note("mapped tunnel without a tube (unseen while its ends are closed)" if r.get("tunnel") else "bridge without rails", x, g, z, 4 * len(missing), what, "trains run here" if any(train_at(a, c) for a, _, c in missing) else "no train of the game")


# where a mapped tunnel meets the open track
for r in tracks.values():
    if not r.get("tunnel"):
        continue
    p = points(r["line"], 1)
    for q in (p, p[::-1]):
        x, z = q[0]
        if AROUND and math.hypot(x - AROUND[0], z - AROUND[1]) > 60 or len(q) < 4:
            continue
        open_ = [(e, k) for i in (-1, 0, 1) for j in (-1, 0, 1) for e, k in ENDS.get((round(x) + i, round(z) + j), []) if not e.get("tunnel") and math.hypot(e["line"][0 if k == 0 else -2] - x, e["line"][1 if k == 0 else -1] - z) < 0.6]
        if not open_:
            continue
        COUNT["tunnel ends in the open"] += 1
        e, k = open_[0]
        o = points(e["line"], 1)
        o = o[::-1] if k else o
        a, b = o[min(3, len(o) - 1)], o[min(5, len(o) - 1)]
        d = (b - a) / (np.hypot(*(b - a)) or 1)
        g = ground(*a)
        if g is None:
            continue
        t = train_at(*a)
        h = t[0] if t else rail_height(*a, *d, g)
        h = g if h is None else h
        deep = max(max([ground(*c) or -99] + [v for _, v, w in tops(solid, *c, h, [(0.02, 0.01)], 14, 14) if w == "solid"]) for c in (q[min(n, len(q) - 1)] for n in (4, 8, 14, 20))) - h
        floor = ground(*q[min(8, len(q) - 1)]) or 0
        who = f"{r['class']} {r['id']} level {level(r)}" + (" siding" if r.get("service") else "")
        trains = "trains run here" if t or train_at(*q[min(6, len(q) - 1)]) else "no train of the game"
        look((x, 0, z), "tunnel end", who, f"x={x:.1f} z={z:.1f} rail outside {h:.2f} surface over the tunnel {deep:+.2f} ground inside {floor - h:+.2f} game's mouth {mouth(x, z):.0f} m")
        if mouth(x, z) < 25:
            COUNT["tunnel ends with a mouth of the game"] += 1
        elif deep < 3:
            note("track stops at street level where its tunnel begins", x, h, z, 3 - deep, who, trains)
        elif floor > h + 1:
            note("track runs into the bank, no opening", x, h, z, floor - h, who, trains)
        else:
            COUNT["tunnel ends that are open"] += 1

# a running line that stops before a wall
for r in tracks.values():
    if r.get("service") or r.get("tunnel"):
        continue
    for k in (0, -1):
        x, z = r["line"][:2] if k == 0 else r["line"][-2:]
        if AROUND and math.hypot(x - AROUND[0], z - AROUND[1]) > 60 or sum(len(ENDS.get((round(x) + i, round(z) + j), [])) for i in (-1, 0, 1) for j in (-1, 0, 1)) > 1:
            continue
        p = points(r["line"], 2)
        a, b = (p[0], p[1]) if k == 0 else (p[-1], p[-2])
        g = ground(x, z)
        if g is None or any(abs(v % 500 - 250) > 248 for v in (x, z)):
            continue
        COUNT["loose ends of running lines"] += 1
        d = (a - b) / (np.hypot(*(a - b)) or 1)
        if not np.isnan(hits(soup_at(solid, x, z, 5)[0], np.array([[x, g + 1.4, z]]), np.array([[d[0] * 4, 0, d[1] * 4]]))).all():
            note("track ends at a wall", x, g, z, 1, f"{r['class']} {r['id']}", "trains run here" if train_at(x, z) else "no train of the game")


def cross(a, b, c, d):
    u, v = b - a, d - c
    det = u[0] * v[1] - u[1] * v[0]
    if abs(det) < 1e-9:
        return None
    w = c - a
    s, t = (w[0] * v[1] - w[1] * v[0]) / det, (w[0] * u[1] - w[1] * u[0]) / det
    return (a + u * s, u / np.hypot(*u)) if 0 <= s <= 1 and 0 <= t <= 1 else None


# roads and tracks that the map lays on different levels
done = set()
for r in tracks.values():
    q = np.array(r["line"]).reshape(-1, 2)
    for t in {name(x, z) for x, z in points(r["line"], 50)}:
        for w in roads.get(t, {}).values():
            if level(w) == level(r):
                continue
            c = np.array(w["line"]).reshape(-1, 2)
            if c[:, 0].max() < q[:, 0].min() or c[:, 0].min() > q[:, 0].max() or c[:, 1].max() < q[:, 1].min() or c[:, 1].min() > q[:, 1].max():
                continue
            for a, b in zip(q, q[1:]):
                for d, e in zip(c, c[1:]):
                    hit = cross(a, b, d, e)
                    if hit is None:
                        continue
                    (x, z), (dx, dz) = hit
                    key = (w["id"], round(x / 3), round(z / 3))
                    g = ground(x, z)
                    if key in done or g is None:
                        continue
                    done.add(key)
                    car = w["class"] in CARS
                    who = f"{w.get('name') or w['class']} ({w['class']}, {w['id']}, level {level(w)}) / {r['class']} {r['id']} level {level(r)}"
                    tr = train_at(x, z)
                    if in_tube(x, tr[0] if tr else g, z) or (r.get("tunnel") and any(in_tube(x, v, z, 2.5) for v in np.arange(g - 24, g, 2))):
                        COUNT["crossings over a tube"] += 1
                        continue
                    COUNT["crossings on two levels"] += 1
                    y = tr[0] if tr else rail_height(x, z, dx, dz, g)
                    faces = sorted({round(float(h), 2) for _, h, k in tops(solid, x, z, g, [(0.02, 0.01)], 25, 25) if k == "solid"} | {round(float(g), 2)})
                    look((x, 0, z), "crossing", who, "rail", y, "ground", round(g, 2), "solid", faces)
                    if y is None:
                        continue
                    if level(w) > level(r):
                        over = [h for h in faces if h > y + 2]
                        if not over:
                            note("road over the track is missing" if car else "path over the track is missing", x, y, z, 1, who, f"rail {y:.2f}, surfaces {faces}")
                    else:
                        under = [h for h in faces if h < y - 1.8]
                        # no train tells which height is meant: a bridge right above is the track's own
                        if not under and not (tr is None and any(y + 3 < h < y + 9 for h in faces)):
                            note("road under the track lies on it" if car else "path under the track lies on it", x, y, z, 1, who, f"rail {y:.2f}, surfaces {faces}")

# ------------------------------------------------------------------ neighbouring places are one
JOIN = 30.0
groups = []
for kind in sorted({f["kind"] for f in FOUND}):
    rest = defaultdict(list)
    for f in (f for f in FOUND if f["kind"] == kind):
        rest[int(f["x"] // JOIN), int(f["z"] // JOIN)].append(f)
    while rest:
        k = next(iter(rest))
        todo, got = [k], []
        while todo:
            c = todo.pop()
            if c in rest:
                got += rest.pop(c)
                todo += [(c[0] + i, c[1] + j) for i in range(-1, 2) for j in range(-1, 2)]
        worst = max(got, key=lambda f: abs(f["size"]))
        groups.append({"kind": kind, "x": worst["x"], "z": worst["z"], "y": worst["y"], "worst": worst["size"], "places": len(got), "metres": round(len({(int(f["x"] // 3), int(f["z"] // 3)) for f in got}) * 3.0),
                       "from": [min(f["x"] for f in got), min(f["z"] for f in got)], "to": [max(f["x"] for f in got), max(f["z"] for f in got)],
                       "who": sorted({f["who"] for f in got})[:8], "more": [m for m, _ in Counter(f["more"] for f in got if f["more"]).most_common(3)]})
groups.sort(key=lambda g: (g["kind"], -abs(g["worst"]) * math.sqrt(g["places"])))
json.dump({"ridden": {str(k): v for k, v in RIDDEN.items()}, "counts": {str(k): v for k, v in COUNT.items()}, "groups": groups}, open(out, "w"), ensure_ascii=False, indent=1)
for kind, n in Counter(g["kind"] for g in groups).most_common():
    print(f"{n:5d}  {kind}")
print(dict(RIDDEN), dict(COUNT))
