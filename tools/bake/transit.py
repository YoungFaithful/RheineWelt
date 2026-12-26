# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "matplotlib"]
# ///
"""Trains, tram and buses of the four districts as they run today, from OpenStreetMap.

    uv run tools/bake/transit.py --pbf $GAME_DATA/osm/duesseldorf-regbez-latest.osm.pbf \
        --layers $GAME_DATA/layers --boundaries $GAME_DATA/boundaries \
        --out $GAME_DATA/transit --cache <scratch folder>

Works from the regional file that the map layer already uses: nothing is fetched.
Writes lines.json, stops.json, tracks.json, checks.json, overview.png, CREDITS.txt.
Field meanings: regions/de-0211-duesseldorf/docs/transit-2005.md, "The data files".
Data (c) OpenStreetMap contributors, ODbL 1.0.
"""
import argparse
import collections
import json
import math
import pickle
import time
from pathlib import Path

import numpy as np
import osmium
from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, box, shape
from shapely.ops import linemerge, unary_union

E0, N0 = 351000.0, 5669000.0
AREA = (-3700, -4800, 5000, 4700)       # x0, z0, x1, z1 in world metres: the districts and one stop beyond
LOAD = 1500                             # ways are read this far beyond AREA so that joins at the edge are sound
TILE = 500
BAKED = ["0_-2", "1_-2", "0_-1", "1_-1"]
MODES = {"train": "train", "light_rail": "light_rail", "subway": "light_rail", "tram": "tram", "bus": "bus"}
RAIL = {"rail", "light_rail", "tram", "subway"}
WAY_KEYS = ("highway", "railway", "name", "ref", "maxspeed", "bridge", "tunnel", "layer", "service", "usage",
            "electrified", "railway:preferred_direction", "oneway", "junction", "lanes", "busway", "embedded")
RAIL_NODES = {"signal", "switch", "level_crossing", "crossing", "tram_level_crossing", "tram_crossing", "buffer_stop",
              "stop", "halt", "station", "tram_stop", "railway_crossing", "milestone"}


def read(pbf, cache):
    """One pass per object kind over the regional file; the answer is kept in the cache folder."""
    f = cache / f"transit-{Path(pbf).stat().st_size}-{'_'.join(map(str, AREA))}-{len(MODES)}.pickle"
    if f.exists():
        return pickle.loads(f.read_bytes())
    to_ll = Transformer.from_crs(25832, 4326, always_xy=True)
    to_utm = Transformer.from_crs(4326, 25832, always_xy=True)
    x0, z0, x1, z1 = AREA[0] - LOAD, AREA[1] - LOAD, AREA[2] + LOAD, AREA[3] + LOAD
    w, s, e, n = to_ll.transform_bounds(E0 + x0, N0 - z1, E0 + x1, N0 - z0)
    N, W, R = osmium.osm.NODE, osmium.osm.WAY, osmium.osm.RELATION

    rels, areas, want_w, want_n = {}, {}, set(), set()
    for o in osmium.FileProcessor(pbf, R):
        t = dict(o.tags)
        if t.get("type") == "route" and t.get("route") in MODES:
            rels[o.id] = {"tags": t, "version": o.version, "members": [(m.type, m.ref, m.role) for m in o.members]}
        elif t.get("type") == "public_transport":
            areas[o.id] = {"tags": t, "members": [(m.type, m.ref, m.role) for m in o.members]}
        elif t.get("type") == "multipolygon" and (t.get("public_transport") == "platform" or t.get("railway") == "platform"):
            rels[o.id] = {"tags": t, "platform": True, "members": [(m.type, m.ref, m.role) for m in o.members]}
    for r in rels.values():
        for ty, ref, _ in r["members"]:
            (want_w if ty == "w" else want_n if ty == "n" else set()).add(ref)

    nodes = {}
    for o in osmium.FileProcessor(pbf, N):
        if not o.location.valid():
            continue
        inside = w <= o.lon <= e and s <= o.lat <= n
        if inside:
            nodes[o.id] = [o.lon, o.lat, dict(o.tags) if len(o.tags) else None]
    ways = {}
    for o in osmium.FileProcessor(pbf, W):
        t = o.tags
        platform = t.get("public_transport") == "platform" or t.get("railway") == "platform"
        if o.id in want_w or t.get("railway") in RAIL | {"platform"} or platform or t.get("landuse") == "depot":
            nd = [r.ref for r in o.nodes]
            if any(i in nodes for i in nd):
                ways[o.id] = {"tags": dict(t), "nodes": nd}
    need = {i for v in ways.values() for i in v["nodes"]} - nodes.keys()
    for o in osmium.FileProcessor(pbf, N):
        if o.id in need:
            nodes[o.id] = [o.lon, o.lat, None]
    ids = list(nodes)
    ex, ny = to_utm.transform([nodes[i][0] for i in ids], [nodes[i][1] for i in ids])
    used = {i for v in ways.values() for i in v["nodes"]} | want_n
    keep = {i: (float(a - E0), float(-(b - N0)), nodes[i][2]) for i, a, b in zip(ids, ex, ny)
            if i in used or (nodes[i][2] and any(k in nodes[i][2] for k in ("public_transport", "railway")))}
    doc = {"rels": rels, "areas": areas, "ways": ways, "nodes": keep}
    f.write_bytes(pickle.dumps(doc))
    return doc


def chain(way_ids, ways, nodes):
    """Join ways in member order into runs of nodes. Returns runs [(node ids, [(way, first index, reversed)])] and repairs."""
    runs, repairs = [], []
    cur, spans = [], []

    def close():
        nonlocal cur, spans
        if len(cur) > 1:
            runs.append((cur, spans))
        cur, spans = [], []

    def push(nd, wid, rev):
        nonlocal cur
        spans.append((wid, max(0, len(cur) - 1), rev))
        cur += nd[1:] if cur else nd

    k = 0
    while k < len(way_ids):
        wid = way_ids[k]
        wy = ways.get(wid)
        if wy is None:                      # outside the loaded box
            close()
            k += 1
            continue
        nd = wy["nodes"]
        after = next((ways[j]["nodes"] for j in way_ids[k + 1:k + 2] if j in ways), None)
        if nd[0] == nd[-1] and len(nd) > 3:  # a roundabout: only the part between the way in and the way out
            ring = nd[:-1]
            a = cur[-1] if cur and cur[-1] in ring else ring[0]
            b = None
            if after:
                b = next((i for i in (after[0], after[-1]) if i in ring), None) or next((i for i in after if i in ring), None)
            i = ring.index(a)
            turn = ring[i:] + ring[:i]
            nd = turn[:turn.index(b) + 1] if b is not None and b != a else turn + [a]
            if len(nd) > 1:
                push(nd, wid, False)
            k += 1
            continue
        if not cur:
            rev = bool(after and nd[0] in (after[0], after[-1]) and nd[-1] not in (after[0], after[-1]))
            if after and after[0] == after[-1] and nd[0] in after:
                rev = True
            push(nd[::-1] if rev else nd, wid, rev)
        elif nd[0] == cur[-1] or nd[-1] == cur[-1]:
            push(nd if nd[0] == cur[-1] else nd[::-1], wid, nd[0] != cur[-1])
        elif cur[-1] in nd or nd[0] in cur[-60:] or nd[-1] in cur[-60:]:
            # the joint is in the middle of one of the two ways: cut the overhanging part off
            if cur[-1] in nd:
                i = nd.index(cur[-1])
                ahead = nd[i:]
                back = nd[:i + 1][::-1]
                pick, rev = (ahead, False)
                if after and (back[-1] in after) and not (ahead[-1] in after):
                    pick, rev = back, True
                push(pick, wid, rev)
            else:
                j = nd[0] if nd[0] in cur[-60:] else nd[-1]
                i = len(cur) - 1 - cur[::-1].index(j)
                cur = cur[:i + 1]
                while spans and spans[-1][1] >= len(cur) - 1:
                    spans.pop()
                push(nd if nd[0] == j else nd[::-1], wid, nd[0] != j)
            repairs.append({"kind": "trimmed", "way": wid, "x": round(nodes[cur[-1]][0], 1), "z": round(nodes[cur[-1]][1], 1)})
        else:                               # a gap: straight bridge if short, else a new run
            p = nodes[cur[-1]]
            da, db = (math.dist(p[:2], nodes[i][:2]) for i in (nd[0], nd[-1]))
            rev = db < da
            gap = min(da, db)
            if gap <= 60:
                nd = nd[::-1] if rev else nd
                spans.append((wid, len(cur) - 1, rev))
                cur += nd
                repairs.append({"kind": "gap bridged", "way": wid, "metres": round(gap, 1), "x": round(p[0], 1), "z": round(p[1], 1)})
            else:
                repairs.append({"kind": "gap open", "way": wid, "metres": round(gap, 1), "x": round(p[0], 1), "z": round(p[1], 1)})
                close()
                rev = bool(after and nd[0] in (after[0], after[-1]))
                push(nd[::-1] if rev else nd, wid, rev)
        k += 1
    close()
    return runs, repairs


def cumulative(xy):
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])


def place_stops(pts, xy, s, limit):
    """Give every stop a distance along the path so that they come in order (best sum of side distances)."""
    a, b = xy[:-1], xy[1:]
    d = b - a
    ll = np.maximum((d ** 2).sum(1), 1e-9)
    options = []
    for p in pts:
        t = np.clip(((p - a) * d).sum(1) / ll, 0, 1)
        q = a + d * t[:, None]
        dist = np.hypot(*(q - p).T)
        at = s[:-1] + t * np.sqrt(ll)
        near = [i for i in np.where(dist <= max(limit, dist.min() + 15))[0]
                if (i == 0 or dist[i] <= dist[i - 1] + 1e-9) and (i == len(dist) - 1 or dist[i] <= dist[i + 1] + 1e-9)]
        options.append([(float(at[i]), float(dist[i]), int(i)) for i in near] or [(float(at[dist.argmin()]), float(dist.min()), int(dist.argmin()))])
    INF = 1e18
    cost = [[o[1] for o in options[0]]]
    back = [[-1] * len(options[0])]
    for i in range(1, len(options)):
        row, bk = [], []
        for o in options[i]:
            best, bj = INF, -1
            for j, q in enumerate(options[i - 1]):
                c = cost[-1][j] + (0 if o[0] >= q[0] - 0.5 else 2000)
                if c < best:
                    best, bj = c, j
            row.append(best + o[1])
            bk.append(bj)
        cost.append(row)
        back.append(bk)
    j = int(np.argmin(cost[-1]))
    out = []
    for i in range(len(options) - 1, -1, -1):
        out.append(options[i][j])
        j = back[i][j]
    return out[::-1]


def member_xy(ty, ref, D):
    if ty == "n":
        n = D["nodes"].get(ref)
        return None if n is None else (n[0], n[1])
    if ty == "w" and ref in D["ways"]:
        c = [D["nodes"][i][:2] for i in D["ways"][ref]["nodes"]]
        g = LineString(c)
        if c[0] == c[-1] and len(c) > 3:
            p = shape({"type": "Polygon", "coordinates": [c]}).centroid
            return p.x, p.y
        p = g.interpolate(0.5, normalized=True)
        return p.x, p.y
    if ty == "r" and ref in D["rels"]:
        ps = [member_xy(t, r, D) for t, r, _ in D["rels"][ref]["members"]]
        ps = [p for p in ps if p]
        return tuple(np.mean(ps, axis=0)) if ps else None
    return None


def member_tags(ty, ref, D):
    if ty == "n":
        n = D["nodes"].get(ref)
        return (n and n[2]) or {}
    o = D["ways"].get(ref) if ty == "w" else D["rels"].get(ref)
    return o["tags"] if o else {}


def r1(v):
    v = round(float(v), 1)
    return int(v) if v == int(v) else v


def inside(p):
    return AREA[0] <= p[0] <= AREA[2] and AREA[1] <= p[1] <= AREA[3]


def bare(name):
    """Stop names carry the town as a prefix in some places; one spelling for matching."""
    for a in ("Düsseldorf-", "Düsseldorf ", "D-", "Hilden, ", "Monheim, ", "Langenfeld, "):
        if name.startswith(a):
            name = name[len(a):]
    return name.replace("Str.", "Straße").replace("str.", "straße").strip()


def main():
    ap = argparse.ArgumentParser()
    for k in ("pbf", "layers", "boundaries", "out", "cache"):
        ap.add_argument("--" + k, required=True, type=Path)
    ap.add_argument("--area", type=lambda v: tuple(int(q) for q in v.split(",")), help="x0,z0,x1,z1 in world metres instead of the four districts")
    ap.add_argument("--rails-only", action="store_true", help="no buses: much faster over a large area")
    a = ap.parse_args()
    global AREA, MODES
    AREA = a.area or AREA
    if a.rails_only:
        MODES = {k: v for k, v in MODES.items() if v != "bus"}
    t0 = time.time()
    a.cache.mkdir(parents=True, exist_ok=True)
    a.out.mkdir(parents=True, exist_ok=True)
    D = read(str(a.pbf), a.cache)
    ways, nodes = D["ways"], D["nodes"]
    print(f"read: {len(D['rels'])} relations, {len(ways)} ways, {len(nodes)} nodes ({time.time() - t0:.0f}s)")

    to_utm = Transformer.from_crs(4326, 25832, always_xy=True)
    districts = {}
    for f in sorted(a.boundaries.glob("nom_*.json")):
        g = shape(json.loads(f.read_text())[0]["geojson"])
        from shapely.ops import transform
        districts[f.stem[4:]] = transform(lambda x, y: ((lambda q: (np.asarray(q[0]) - E0, N0 - np.asarray(q[1])))(to_utm.transform(x, y))), g)
    home = unary_union(list(districts.values()))
    tiles = {f"{i}_{j}": box(i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE)
             for i in range(AREA[0] // TILE, AREA[2] // TILE + 1) for j in range(AREA[1] // TILE, AREA[3] // TILE + 1)}

    # ---- the routes -------------------------------------------------------------------------------------
    stop_reg = {}       # (name, mode) -> list of clusters; built below from every mention
    routes, problems = [], []
    for rid, r in sorted(D["rels"].items()):
        t = r["tags"]
        if t.get("type") != "route" or "flixbus" in (t.get("network", "") + t.get("name", "") + t.get("operator", "")).lower():
            continue
        path_ways = [ref for ty, ref, role in r["members"] if ty == "w" and not role.startswith(("platform", "stop"))
                     and D["ways"].get(ref, {}).get("tags", {}).get("public_transport") != "platform"
                     and D["ways"].get(ref, {}).get("tags", {}).get("railway") != "platform"]
        runs, repairs = chain(path_ways, ways, nodes)
        # cut every run to the area
        pieces = []
        for ids, spans in runs:
            ok = [inside(nodes[i]) for i in ids]
            i = 0
            while i < len(ids):
                if not ok[i]:
                    i += 1
                    continue
                j = i
                while j + 1 < len(ids) and ok[j + 1]:
                    j += 1
                lo, hi = max(0, i - 1), min(len(ids) - 1, j + 1)
                if hi - lo >= 1:
                    sp = []
                    for q, (wid, st, rev) in enumerate(spans):
                        en = spans[q + 1][1] if q + 1 < len(spans) else len(ids) - 1
                        if en > lo and st < hi:
                            sp.append((wid, max(st, lo) - lo, min(en, hi) - lo, rev))
                    pieces.append((ids[lo:hi + 1], sp))
                i = j + 1
        if not pieces:
            continue
        repairs = [q for q in repairs if inside((q["x"], q["z"]))]
        length = [cumulative(np.array([nodes[i][:2] for i in p[0]]))[-1] for p in pieces]
        # the stops, from the member order: stop position and platform of one stop follow each other
        raw = []
        for ty, ref, role in r["members"]:
            tg = member_tags(ty, ref, D)
            is_stop = role.startswith("stop") or (role == "" and ty == "n")
            is_plat = role.startswith("platform") or tg.get("public_transport") == "platform" or tg.get("railway") == "platform"
            if not (is_stop or is_plat):
                continue
            p = member_xy(ty, ref, D)
            if p is None or not inside(p):
                continue
            name = tg.get("name") or ""
            raw.append({"name": name, "kind": "platform" if is_plat else "stop", "p": p, "id": ty + str(ref), "tags": tg, "role": role})
        order = [q for q in raw if q["kind"] == "stop"]
        plats = [q for q in raw if q["kind"] == "platform"]
        merged = [dict(name=q["name"], stop=q, platform=None, role=q["role"]) for q in order]
        for k, q in enumerate(raw):
            if q["kind"] != "platform":
                continue
            best = None
            for m in merged:
                if m["stop"] and m["platform"] is None:
                    dd = math.dist(m["stop"]["p"], q["p"])
                    same = bare(m["name"]) == bare(q["name"]) and q["name"]
                    if (dd < 130 and same) or (dd < 45 and (not q["name"] or not m["name"])) or dd < 20:
                        if best is None or dd < best[0]:
                            best = (dd, m)
            if best:
                best[1]["platform"] = q
                best[1]["name"] = best[1]["name"] or q["name"]
            else:
                q["alone"] = True
        if any(q.get("alone") for q in plats):
            # put the platforms without a stop position back at their place in the member order
            seq = []
            for q in raw:
                if q["kind"] == "stop":
                    seq.append(next(m for m in merged if m["stop"] is q))
                elif q.get("alone"):
                    seq.append(dict(name=q["name"], stop=None, platform=q, role=q["role"]))
                else:
                    seq.append(next(m for m in merged if m["platform"] is q))
            merged, seen = [], set()
            for m in seq:
                if id(m) not in seen:
                    seen.add(id(m))
                    merged.append(m)
        if len(pieces) > 1:
            big = [i for i, ll in enumerate(length) if ll > 40]
            pieces, length = [pieces[i] for i in big], [length[i] for i in big]
        routes.append({"rid": rid, "r": r, "pieces": pieces, "length": length, "repairs": repairs, "stops": merged})

    # ---- which lines belong to the game area ------------------------------------------------------------
    near_home = home.buffer(150)
    def pt(m):
        return (m["stop"] or m["platform"])["p"]
    by_line = collections.defaultdict(list)
    for q in routes:
        t = q["r"]["tags"]
        by_line[(MODES[t["route"]], t.get("ref", "?"))].append(q)
    # name in the tags that shows the operator across the Rhine: these never come into the districts
    lines, left_out = [], []
    clusters = []       # stops: {"name","pts":[],"modes":set,"lines":set,...}

    def cluster(name, p, mode):
        b = bare(name)
        for c in clusters:
            if c["key"] == b and min(math.dist(p, q) for q in c["pts"]) < 260 and (c["rail"] == (mode == "train")):
                c["pts"].append(p)
                return c
        c = {"key": b, "name": name, "pts": [p], "rail": mode == "train", "modes": set(), "lines": set(), "pos": {}, "plat": {}, "names": collections.Counter()}
        clusters.append(c)
        return c

    named = [(x, z, t["name"]) for x, z, t in nodes.values() if t and t.get("railway") in ("station", "halt") and t.get("name") and t.get("station") not in ("subway", "light_rail")]

    def station_near(p):
        d, name = min((math.dist(p, q[:2]), q[2]) for q in named)
        return name if d < 300 else None

    all_checks = []
    for (mode, ref), group in sorted(by_line.items(), key=lambda kv: (["train", "light_rail", "tram", "bus"].index(kv[0][0]), kv[0][1])):
        touches = any(home.intersects(LineString([nodes[i][:2] for i in p[0]])) for q in group for p in q["pieces"])
        stops_home = any(near_home.contains(Point(pt(m))) for q in group for m in q["stops"])
        n_stops = max(len(q["stops"]) for q in group)
        if not touches and not a.area and not (n_stops and ref in ("M3", "727", "731", "835", "U76", "U74")):
            left_out.append({"mode": mode, "ref": ref, "names": sorted({q["r"]["tags"].get("name", "") for q in group})})
            continue
        long = mode == "train" and not ref.startswith(("RE", "RB", "S"))
        t = group[0]["r"]["tags"]
        line = {"id": f"{mode}-{ref.replace(' ', '').replace('(', '').replace(')', '')}", "mode": mode, "ref": ref,
                "colour": next((q["r"]["tags"].get("colour") for q in group if q["r"]["tags"].get("colour")), None),
                "operator": t.get("operator"), "service": "long_distance" if long else "local",
                "stopsInDistricts": stops_home, "directions": []}
        for q in group:
            t = q["r"]["tags"]
            name = f"{mode} {ref} relation {q['rid']}"
            if not q["pieces"]:
                continue
            segs = []
            for (ids, spans), ll in zip(q["pieces"], q["length"]):
                xy = np.array([nodes[i][:2] for i in ids])
                segs.append({"xy": xy, "s": cumulative(xy), "ids": ids, "spans": spans})
            # assign each stop to the run it lies on, in order
            placed = []
            merged = q["stops"]
            if merged:
                if len(segs) == 1:
                    at = place_stops(np.array([pt(m) for m in merged]), segs[0]["xy"], segs[0]["s"], 40)
                    placed = [(0, *x) for x in at]
                else:
                    for g_i in range(len(segs)):
                        pass
                    own = []
                    for m in merged:
                        p = Point(pt(m))
                        own.append(min(range(len(segs)), key=lambda i: LineString(segs[i]["xy"]).distance(p)))
                    placed = [None] * len(merged)
                    for i in range(len(segs)):
                        idx = [k for k, o in enumerate(own) if o == i]
                        if idx:
                            for k, x in zip(idx, place_stops(np.array([pt(merged[k]) for k in idx]), segs[i]["xy"], segs[i]["s"], 40)):
                                placed[k] = (i, *x)
            stops_out, flags = [], []
            for k, (m, (gi, s, off, seg_i)) in enumerate(zip(merged, placed)):
                p = pt(m)
                # a platform without a name of its own: that of the station it belongs to
                nm = m["name"] or (station_near(p) if mode == "train" else None) or "(no name)"
                c = cluster(nm, p, mode)
                c["modes"].add(mode)
                c["lines"].add(ref) if not long else c.setdefault("long", set()).add(ref)
                c["names"][nm] += 1
                e = {"stop": c, "name": nm, "run": gi, "s": r1(s), "offset": r1(off)}
                if m["role"] in ("stop_exit_only", "stop_entry_only", "platform_exit_only", "platform_entry_only"):
                    e["only"] = "exit" if "exit" in m["role"] else "entry"
                if m["stop"]:
                    e["stopPosition"] = m["stop"]["id"]
                    c["pos"][m["stop"]["id"]] = m["stop"]
                if m["platform"]:
                    pf = m["platform"]
                    e["platform"] = pf["id"]
                    c["plat"][pf["id"]] = pf
                    xy = segs[gi]["xy"]
                    d = xy[seg_i + 1] - xy[seg_i]
                    v = np.array(pf["p"]) - xy[seg_i]
                    cr = d[0] * v[1] - d[1] * v[0]      # z grows to the south, so positive = right of travel
                    e["side"] = "right" if cr > 0 else "left"
                stops_out.append(e)
                if off > 40:
                    flags.append(f"{nm} lies {off:.0f} m off the path")
                if k and placed[k - 1][0] == gi and s < placed[k - 1][1] - 1:
                    flags.append(f"{nm} comes before {stops_out[-2]['name']} on the path")
                if k and placed[k - 1][0] == gi and mode != "train":
                    dd = s - placed[k - 1][1]
                    if dd < 90 or dd > 2500:
                        flags.append(f"{stops_out[-2]['name']} to {nm}: {dd:.0f} m")
            if len(segs) > 1:
                flags.append(f"path is in {len(segs)} runs")
            runs_out = []
            for sg in segs:
                kinds = []
                for wid, i0, i1, rev in sg["spans"]:
                    tg = ways[wid]["tags"]
                    kinds.append({"way": wid, "from": i0, "to": i1, **({"reversed": True} if rev else {}),
                                  **{k2: tg[k2] for k2 in ("highway", "railway", "name", "maxspeed", "bridge", "tunnel", "layer", "junction") if k2 in tg}})
                runs_out.append({"length": r1(sg["s"][-1]), "line": [r1(v) for p in sg["xy"] for v in p], "ways": kinds})
            geo = [LineString(sg["xy"]) for sg in segs]
            crossed = [tid for tid, b in tiles.items() if any(b.intersects(g) for g in geo)]
            line["directions"].append({
                "relation": q["rid"], "name": t.get("name"), "from": t.get("from"), "to": t.get("to"), "via": t.get("via"),
                "length": r1(sum(sg["s"][-1] for sg in segs)), "stops": stops_out, "runs": runs_out,
                "bakedTiles": [i for i in crossed if i in BAKED], "tiles": crossed,
                "repairs": q["repairs"], "flags": flags})
            all_checks.append({"route": name, "from": t.get("from"), "to": t.get("to"), "runs": len(segs), "repairs": len(q["repairs"]), "flags": flags})
        # main variant per terminal direction: most stops, then longest
        seen = {}
        for d in sorted(line["directions"], key=lambda d: (-len(d["stops"]), -d["length"])):
            if not d["runs"]:
                continue
            u = np.array(d["runs"][0]["line"][:2])
            v = np.array(d["runs"][-1]["line"][-2:])
            loop = math.dist(u, v) < 400
            key = "loop" if loop else next((k2 for k2, (p1, p2) in seen.items() if k2 != "loop" and (v - u) @ (p2 - p1) > 0), None)
            if key is None or key not in seen:
                key = key or f"d{len(seen)}"
                seen[key] = (u, v)
                d["main"] = True
            else:
                d["main"] = False
        line["bakedTiles"] = sorted({i for d in line["directions"] for i in d["bakedTiles"]})
        line["endPoints"] = sorted({x for d in line["directions"] for x in (d["from"], d["to"]) if x})
        lines.append(line)

    # ---- the stops ---------------------------------------------------------------------------------------
    ids_used, stops = collections.Counter(), []
    pole = {i: v for i, v in nodes.items() if v[2] and (v[2].get("highway") == "bus_stop" or v[2].get("public_transport") in ("platform", "stop_position", "station") or v[2].get("railway") in ("tram_stop", "halt", "station"))}
    for c in clusters:
        pts = np.array(c["pts"])
        base = "".join(ch if ch.isalnum() else "-" for ch in c["key"].lower()).strip("-") + ("-rail" if c["rail"] else "")
        ids_used[base] += 1
        c["id"] = base if ids_used[base] == 1 else f"{base}-{ids_used[base]}"
        near = [v for v in pole.values() if min(math.dist(v[:2], p) for p in c["pts"]) < 60 and bare(v[2].get("name", "")) == c["key"]]
        x, z = pts.mean(0)
        inb = next((t for t in BAKED if tiles[t].contains(Point(x, z))), None)
        plats = []
        for pid, pf in sorted(c["plat"].items()):
            e = {"id": pid, "x": r1(pf["p"][0]), "z": r1(pf["p"][1])}
            for k in ("ref", "local_ref", "shelter", "bench", "height", "tactile_paving"):
                if pf["tags"].get(k):
                    e[k] = pf["tags"][k]
            if pid[0] == "w":
                e["outline"] = [r1(v) for i in ways[int(pid[1:])]["nodes"] for v in nodes[i][:2]]
            plats.append(e)
        stops.append({"id": c["id"], "name": c["names"].most_common(1)[0][0], "modes": sorted(c["modes"]),
                      "x": r1(x), "z": r1(z), "bakedTile": inb,
                      "district": next((n for n, g in districts.items() if g.contains(Point(x, z))), None),
                      "lines": sorted(c["lines"]), **({"longDistance": sorted(c["long"])} if c.get("long") else {}),
                      "shelter": any(v[2].get("shelter") == "yes" for v in near) or any(p["tags"].get("shelter") == "yes" for p in c["plat"].values()),
                      "stopPositions": [{"id": i, "x": r1(q["p"][0]), "z": r1(q["p"][1])} for i, q in sorted(c["pos"].items())],
                      "platforms": plats})
    for ln in lines:
        for d in ln["directions"]:
            for e in d["stops"]:
                e["stop"] = e["stop"]["id"]
    stops.sort(key=lambda s: s["name"])

    # ---- tracks and what stands on them ------------------------------------------------------------------
    tr, special = [], []
    on_track = collections.defaultdict(list)
    for wid, w in sorted(ways.items()):
        t = w["tags"]
        if t.get("railway") not in RAIL or not any(inside(nodes[i]) for i in w["nodes"]):
            continue
        for i in w["nodes"]:
            on_track[i].append(t["railway"])
        tr.append({"way": wid, "class": t["railway"], "nodes": w["nodes"], "line": [r1(v) for i in w["nodes"] for v in nodes[i][:2]],
                   **{k: t[k] for k in ("ref", "name", "maxspeed", "usage", "service", "bridge", "tunnel", "layer", "gauge", "electrified", "railway:preferred_direction", "railway:track_ref") if k in t}})
    for i, (x, z, t) in nodes.items():
        if t and inside((x, z)) and i in on_track:
            kind = t.get("railway") or t.get("public_transport")
            if kind in RAIL_NODES or t.get("public_transport") == "stop_position":
                special.append({"id": f"n{i}", "kind": kind, "track": on_track[i][0], "x": r1(x), "z": r1(z),
                                **{k: t[k] for k in ("name", "ref", "crossing", "crossing:barrier", "crossing:light", "railway:signal:direction", "railway:signal:main", "railway:signal:combined", "railway:signal:distant") if k in t}})

    credit = "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)"
    head = {"version": 1, "credit": credit, "frame": "x = E - 351000, z = -(N - 5669000), EPSG:25832, metres", "area": dict(zip(("x0", "z0", "x1", "z1"), AREA))}
    dump = lambda n, d: (a.out / n).write_text(json.dumps({**head, **d}, ensure_ascii=False, separators=(",", ":")))
    dump("lines.json", {"lines": lines, "leftOut": left_out})
    dump("stops.json", {"stops": stops})
    dump("tracks.json", {"tracks": tr, "points": special})
    (a.out / "CREDITS.txt").write_text(credit + "\nLines, stops and tracks in this folder are derived from OpenStreetMap data and stay under the Open Database License.\n")

    # ---- against the baked map layer ---------------------------------------------------------------------
    base = {}
    rails, poles = [], []
    for tid in BAKED:
        o = json.loads((a.layers / tid / "osm.json").read_text())
        rails += [LineString(np.array(r["line"]).reshape(-1, 2)) for r in o["rails"] if r["class"] in RAIL]
        poles += [p for p in o["points"] if p["kind"] in ("bus_stop", "tram_stop")]
        for r in o["roads"]:
            if len(r["line"]) >= 4:
                base[len(base)] = LineString(np.array(r["line"]).reshape(-1, 2))
    rail_tree, road_tree = STRtree(rails), STRtree(list(base.values()))
    square = box(0, -1000, 1000, 0)
    fit = []
    for ln in lines:
        for d in ln["directions"]:
            for run in d["runs"]:
                g = LineString(np.array(run["line"]).reshape(-1, 2)).intersection(square.buffer(-3))
                if g.is_empty:
                    continue
                tree = road_tree if ln["mode"] == "bus" else rail_tree
                worst, at, off = 0.0, None, 0
                for part in getattr(g, "geoms", [g]):
                    for q in np.arange(0, part.length, 5):
                        p = part.interpolate(q)
                        dist = p.distance(tree.geometries[tree.nearest(p)])
                        off += 5 if dist > 1 else 0
                        if dist > worst:
                            worst, at = dist, [r1(p.x), r1(p.y)]
                fit.append({"line": ln["id"], "relation": d["relation"], "metresInTiles": r1(g.length), "worstDistance": round(worst, 2),
                            "worstAt": at, "metresOffLayer": off})
    unmatched = [{"name": p.get("name"), "x": p["x"], "z": p["z"], "kind": p["kind"]} for p in poles
                 if not any(min(math.dist((p["x"], p["z"]), (q["x"], q["z"])) for q in s["platforms"] + s["stopPositions"] or [s]) < 12 for s in stops)]
    (a.out / "checks.json").write_text(json.dumps({"routes": all_checks, "fitToBakedLayer": fit, "layerStopsWithoutLine": unmatched}, ensure_ascii=False, indent=1))

    print(collections.Counter((ln["mode"], ln["service"]) for ln in lines), len(stops), "stops,", len(tr), "track ways,", collections.Counter(s["kind"] for s in special))
    print("left out:", ", ".join(f"{q['mode']} {q['ref']}" for q in left_out))
    for c in all_checks:
        if c["flags"] or c["repairs"]:
            print(c)
    for f in fit:
        if f["worstDistance"] > 1:
            print("fit", f)
    print("layer stops without a line:", unmatched)
    picture(a.out / "overview.png", lines, stops, tr, districts)
    print(f"done in {time.time() - t0:.0f}s")


def picture(path, lines, stops, tracks, districts):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import patheffects
    halo = [patheffects.withStroke(linewidth=2.5, foreground="white")]
    fig, ax = plt.subplots(figsize=(24, 26), dpi=110)
    for g in districts.values():
        for p in getattr(g, "geoms", [g]):
            ax.fill(*p.exterior.xy, color="#efe9dc", zorder=0)
            ax.plot(*p.exterior.xy, color="#c9bfa8", lw=1, zorder=1)
    for n, g in districts.items():
        c = g.representative_point()
        ax.text(c.x, c.y, n.upper(), color="#b3a78a", fontsize=22, ha="center", zorder=1)
    for t in tracks:
        c = np.array(t["line"]).reshape(-1, 2)
        ax.plot(c[:, 0], c[:, 1], color="#bbbbbb", lw=0.6, zorder=2)
    cmap = plt.get_cmap("tab20")
    k = 0
    seen_label = []
    for ln in lines:
        if ln["service"] == "long_distance":
            continue
        col = {"train": "#2b7a3d", "light_rail": "#c4161c", "tram": "#c4161c"}.get(ln["mode"])
        if ln["mode"] == "train":
            col = {"S6": "#1b7f3b", "S68": "#5fae3f", "S1": "#0f5c5c"}.get(ln["ref"], "#22303c")
        if col is None:
            col = cmap(k % 20)
            k += 1
        off = 0 if ln["mode"] != "bus" else ((k % 7) - 3) * 9
        for d in ln["directions"]:
            for run in d["runs"]:
                c = np.array(run["line"]).reshape(-1, 2)
                ax.plot(c[:, 0] + off, c[:, 1] + off, color=col, lw=2.6 if ln["mode"] != "bus" else 1.7, zorder=4 if ln["mode"] == "bus" else 5, alpha=0.9)
    # one label for all lines that share a street or track: the names of every line that passes there
    shapes = [(ln["mode"] == "bus", ln["ref"], unary_union([LineString(np.array(r["line"]).reshape(-1, 2)) for d in ln["directions"] if d["main"] for r in d["runs"]]))
              for ln in lines if ln["service"] != "long_distance"]
    for bus, ref, g in sorted(shapes, key=lambda q: q[0]):
        for part in getattr(linemerge(g) if g.geom_type != "LineString" else g, "geoms", [g]):
            for q in np.arange(250, part.length, 450):
                p = part.interpolate(q)
                if any(math.dist((p.x, p.y), o) < (420 if bus else 900) for o in seen_label) or not (AREA[0] < p.x < AREA[2] and AREA[1] < p.y < AREA[3]):
                    continue
                here = sorted({r for b, r, h in shapes if b == bus and h.distance(p) < (14 if bus else 25)})
                seen_label.append((p.x, p.y))
                ax.text(p.x, p.y, " ".join(here), fontsize=7 if bus else 10, color="white", ha="center", va="center", zorder=10,
                        bbox=dict(boxstyle="round,pad=0.25", fc="#3b3b6d" if bus else "#1b5e34", ec="white", lw=0.6))
    for s in stops:
        rail = "bus" not in s["modes"]
        ax.plot(s["x"], s["z"], "s" if "train" in s["modes"] else "o", ms=7 if rail else 3.5, mfc="white", mec="black", mew=1, zorder=7)
        ax.text(s["x"] + 28, s["z"] - 22, s["name"], fontsize=9.5 if rail else 5.6, weight="bold" if rail else "normal", zorder=8, path_effects=halo)
    for t in BAKED:
        i, j = map(int, t.split("_"))
        ax.plot([i * TILE, (i + 1) * TILE, (i + 1) * TILE, i * TILE, i * TILE], [j * TILE, j * TILE, (j + 1) * TILE, (j + 1) * TILE, j * TILE], color="#d400d4", lw=2.2, zorder=6)
        ax.text(i * TILE + 12, j * TILE + 40, t, color="#d400d4", fontsize=8, zorder=8)
    ax.set_xlim(AREA[0], AREA[2])
    ax.set_ylim(AREA[3], AREA[1])
    ax.set_aspect("equal")
    ax.set_title("Lines of today over the game area (north is up; x and z in world metres). © OpenStreetMap contributors, ODbL 1.0", fontsize=14)
    ax.grid(color="#eeeeee", zorder=0)
    fig.tight_layout()
    fig.savefig(path)


if __name__ == "__main__":
    main()
