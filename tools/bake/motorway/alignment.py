"""Motorway corridors: `alignment.json`, the one file the roadside and the structures are built from (docs/dev/motorway.md)."""
import json

import numpy as np

import chains as ch

RAIL, VERGE, CREST, SLOPE = 0.5, 1.5, 3.4, 0.62  # as in corridor.py

VERSION = 1


def runs(flag):
    e = np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(flag).astype(int), [0]])))
    return list(zip(e[::2].tolist(), (e[1::2] - 1).tolist()))


def limits(c):
    """[{from, to, limit}]: km/h, "none" = the map says that there is no limit, null = the map says nothing."""
    out = []
    for _, t, k0, k1 in c.ways:
        v = t.get("maxspeed")
        v = int(ch.num(v)) if ch.num(v) else v
        a, b = round(float(c.raw_s[k0]), 1), round(float(c.raw_s[k1]), 1)
        if out and out[-1]["limit"] == v:
            out[-1]["to"] = b
        else:
            out.append({"from": a, "to": b, "limit": v})
    return out


def changes(c):
    """Every change of the lane count: which side the lane begins or ends on, and what says so."""
    out = []
    for (_, t, _, k), (_, u, _, _) in zip(c.ways[:-1], c.ways[1:]):
        n, m = ch.section(t)[0], ch.section(u)[0]
        if n == m:
            continue
        s = float(c.raw_s[k])
        near = [e for e in c.meets if "side" in e and abs(next((float(c.raw_s[j]) for j, v in enumerate(c.nodes) if v == e["node"]), 1e9) - s) < 60]
        turn = t.get("turn:lanes", "").split("|")
        if m < n and turn[0] == "merge_to_right":
            side, source = "left", "turn:lanes"
        elif m < n and turn[-1] == "merge_to_left":
            side, source = "right", "turn:lanes"
        elif near:
            side, source = near[0]["side"], "slip road"
        else:
            side, source = "right", "assumed"
        out.append({"at": round(s, 1), "from": n, "to": m, "side": side, "what": "begins" if m > n else "ends", "source": source})
    return out


def write(path, corridor, name):
    C, live, r = corridor.chains, corridor.live, lambda a, n=2: np.round(np.asarray(a, float), n).tolist()
    node = {}
    for c in live:
        for k, n in enumerate(c.nodes):
            if n is not None:
                node.setdefault(n, []).append((c.i, round(float(c.raw_s[k]), 1)))
    over = {}
    for u, i, l, s in corridor.over:
        over.setdefault((u, l), []).append((float(C[u].s[i]), float(s)))
    lines = []
    for c in live:
        ground = c.g
        spans = []
        for a, b in runs(c.bridge):
            sp = {"kind": "bridge", "from": round(float(c.s[a]), 1), "to": round(float(c.s[b]), 1), "layer": int(c.layer[a]), "thick": ch.THICK[c.kind], "over": []}
            for (u, l), hits in over.items():
                if u == c.i and any(c.s[a] - 6 <= h[0] <= c.s[b] + 6 for h in hits):
                    h = hits[len(hits) // 2]
                    o = C[l]
                    sp["over"].append({"line": l, "at": round(h[0], 1), "atOther": round(h[1], 1), "clearance": round(float(np.interp(h[0], c.s, c.h) - ch.THICK[c.kind] - np.interp(h[1], o.s, o.h)), 2)})
            spans.append(sp)
        spans += [{"kind": "tunnel", "from": round(float(c.s[a]), 1), "to": round(float(c.s[b]), 1), "layer": int(c.layer[a])} for a, b in runs(c.tunnel)]
        free = ~(c.bridge | c.tunnel)
        for kind, m in (("fill", free & (c.h - ground > 0.8)), ("cut", free & (ground - c.h > 0.8))):
            spans += [{"kind": kind, "from": round(float(c.s[a]), 1), "to": round(float(c.s[b]), 1)} for a, b in runs(m) if b > a]
        ways = [{"id": f"w{w}", "from": round(float(c.raw_s[k0]), 1), "to": round(float(c.raw_s[k1]), 1), "reversed": bool(t.get("_flipped")),
                 "tags": {k: v for k, v in t.items() if k in ("highway", "railway", "name", "ref", "lanes", "maxspeed", "oneway", "surface", "bridge", "bridge:name", "tunnel", "tunnel:name", "layer", "destination", "destination:ref", "destination:symbol", "destination:lanes",
                                                              "destination:ref:lanes", "destination:symbol:lanes", "destination:colour", "destination:ref:to", "turn:lanes", "placement", "shoulder", "junction:ref", "bridge:structure", "motorroad", "lit")}} for w, t, k0, k1 in c.ways]
        lines.append({"id": c.i, "kind": c.kind, "class": c.cls, "ref": c.ways[0][1].get("ref"), "oneway": c.kind in ("main", "link") or c.ways[0][1].get("oneway") in ("yes", "1", "true"),
                      "length": round(float(c.L), 1), "step": round(float(c.ds), 4), "x": r(c.p[:, 0]), "z": r(c.p[:, 1]), "y": r(c.h, 3), "ground": r(ground), "left": r(c.wl), "right": r(c.wr), "lanes": c.lanes.tolist(), "laneLeft": r(c.la),
                      "railLeft": r(c.wl + corridor.rail_at(c, -1)), "railRight": r(c.wr + corridor.rail_at(c, 1)), "median": [None if np.isnan(v) else round(float(v), 2) for v in c.median],
                      "laneWidth": r(c.lw), "laneChanges": changes(c), "limits": limits(c), "spans": spans, "ways": ways, "endsAtOldSquare": [bool(c.cut[0]), bool(c.cut[1])]})
    names = {i: (t, x, z) for i, t, x, z in corridor.nodes if t.get("highway") == "motorway_junction"}
    junctions = [{"id": f"n{n}", "name": names[n][0].get("name"), "ref": names[n][0].get("ref"), "x": round(names[n][1], 1), "z": round(names[n][2], 1), "lines": [{"line": i, "at": s} for i, s in at]} for n, at in node.items() if n in names]
    known = {c.i for c in live}
    fast = [{**e, "node": str(e["node"]), "at": next((s for i, s in node.get(e["node"], ()) if i == e["trunk"]), None)} for c in live if c.kind in ("main", "link") for e in c.meets if e["branch"] in known]
    meets = [{"node": str(n), "lines": [{"line": i, "at": s} for i, s in at]} for n, at in node.items() if len({i for i, _ in at}) > 1]
    path.write_text(json.dumps({"version": VERSION, "stretch": name, "credit": "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW DGM1 (dl-de/zero-2-0)", "squares": corridor.tiles, "lines": lines, "junctions": junctions, "meets": meets, "laneJoins": fast,
                                "profile": {"rail": RAIL, "gravelTo": VERGE, "slopeFrom": CREST, "slope": SLOPE, "ditchMiddle": VERGE + 1.8, "treesFrom": 5}}, ensure_ascii=False, separators=(",", ":")))
