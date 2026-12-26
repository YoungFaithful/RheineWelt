"""Motorway roadside: speed limits and the other ordinary traffic signs, from the alignment (limits, lane changes, slopes, slip roads)."""
import numpy as np

import faces as fa
import rails as ra

# towns on the distance boards, world km (x, z)
TOWNS = {"Wuppertal": (20.0, -10.9), "Hagen": (42.6, -22.0), "Dortmund": (42.5, -39.1), "Bremen": (135.7, -212.1), "Köln": (5.7, 24.0), "Leverkusen": (7.6, 13.5), "Krefeld": (-20.8, -20.7), "Nimwegen": (-67.8, -79.2), "Neuss": (-12.3, -5.4), "Oberhausen": (-0.2, -35.2), "Arnheim": (-64.0, -94.9), "Frankfurt": (126.3, 118.0), "Essen": (10.9, -33.4), "Velbert": (12.7, -20.4), "Mönchengladbach": (-30.2, -5.6), "Aachen": (-56.6, 40.1), "Roermond": (-61.5, -6.7), "Düsseldorf": (-6.3, -8.2), "Remscheid": (22.5, -2.3)}
# (towards east or north, towards west or south)
FAR = {"A 46": (("Wuppertal", "Hagen"), ("Neuss", "Aachen")), "A 57": (("Krefeld", "Nimwegen"), ("Köln",)), "A 3": (("Oberhausen", "Arnheim"), ("Leverkusen", "Köln", "Frankfurt")),
       "A 59": (("Düsseldorf",), ("Leverkusen", "Köln")), "A 44": (("Velbert", "Essen"), ("Mönchengladbach", "Aachen")), "A 535": (("Velbert", "Essen"), ("Wuppertal",)),
       "A 1": (("Remscheid", "Hagen", "Dortmund", "Bremen"), ("Leverkusen", "Köln")), "A 52": (("Essen",), ("Mönchengladbach", "Roermond"))}


def put(R, l, s, key, make, what, left=True, foot=1.7, tries=(0, -5, 5, -10, 10, -18, 18)):
    """A sign on the right and, where the middle has room for a post, the same on the left."""
    q = R.board(l, s, key, make, what, foot=foot, light=True, tries=tries)
    if q is None or not left or l.kind != "main":
        return q
    gap = float(ra.median(R.w, l, np.array([q]))[0][0])
    if gap < 1.3 or l.span("bridge", q, 6) or l.span("tunnel", q, 30):
        return q
    p = make()
    c = l.at(q, -float(l.v("left", q)) - min(gap / 2, 1.3))
    if R.w.room(c[None], np.array([l.v("y", q)]), (), 5.0)[0] < 0.45 or not R.stands(l, q, c)[0] or any(np.hypot(*(c - o)) < r + 0.8 for o, r in R.taken):
        return q
    g = R.w.ground(c[None])[0]
    road = float(l.v("y", q))
    y = road - 0.1 if np.isnan(g) else float(g)
    d = l.dir(q)
    R.signs.append({"at": c, "y": y, "r": float(np.arctan2(d[0], d[1])), "light": True, "posts": [[0.0, road + foot + p.h - y - 0.05, 0.035]], "key": key, "low": road + foot - y, "what": what + " (middle)", "line": l.id, "s": q})
    R.taken.append((c, p.w / 2))
    return q


def busy(R, l, s):
    """In front of and beside roadworks other limits do not count."""
    return any(w["line"] == l.id and w["taperFrom"] - 900 < s < w["openAt"] + 120 for w in R.works)


def limits(R):
    """At every change on both sides, again after every entry, and the end."""
    joins = {}
    for j in R.w.a.get("laneJoins", []):
        if j["what"] == "joins":
            joins.setdefault(j["trunk"], []).append(j["at"])
    for l in R.w.paved:
        if not l.fast:
            continue
        was = None
        for i in l.d.get("limits", []):
            v = i["limit"]
            if isinstance(v, (int, float)):
                v = int(v)
                if v != was and not busy(R, l, i["from"]) and (l.kind == "main" or l.L > 180 and i["to"] - i["from"] > 60):
                    put(R, l, max(i["from"], 12.0), f"limit {v}", lambda v=v: fa.limit(v), f"limit {v}")
                for at in joins.get(l.id, []):
                    if l.kind == "main" and not busy(R, l, at + 130) and i["from"] + 150 < at + 130 < i["to"]:
                        put(R, l, at + 130, f"limit {v}", lambda v=v: fa.limit(v), f"limit {v} again")
            elif v == "none" and isinstance(was, int) and l.kind == "main" and not busy(R, l, i["from"]):
                put(R, l, i["from"], "limit end", fa.limit_end, "end of limits")
            if v is not None:
                was = v


# busy motorways with electronic signs, from general knowledge; where the map says maxspeed=signals they are certain
GUESSED = {"A 57", "A 3", "A 46", "A 1"}
EVERY = 2500.0


def displays(R, km, refs_of, over):
    """Gantries with a panel over every lane, every 2.5 km: certain where the map has variable limits, guessed on the other busy roads."""
    table = {i: (ref, a, b) for ref, rows in km.items() for i, a, b in rows}
    for l in R.w.paved:
        ref = (refs_of(l.ref) or [""])[0]
        if l.kind != "main" or l.id not in table:
            continue
        _, a, b = table[l.id]
        per, mine = (b - a) * 1000 / l.L, []
        signals = [(i["from"], i["to"]) for i in l.d.get("limits", []) if i["limit"] == "signals"]
        # at round official kilometres, so that both directions and all stretches agree
        first = np.ceil(min(a, b) * 1000 / EVERY) * EVERY + 300
        for k in np.arange(first, max(a, b) * 1000, EVERY):
            at = (k - a * 1000) / per
            sure = "mapped" if any(u - 200 <= at <= v for u, v in signals) else "guess"
            if sure == "guess" and ref not in GUESSED:
                continue
            tries = [at + d for d in (0, -40, 40, -90, 90, -150, 150, -250, 250, -380, 380)]
            tries = [t for t in tries if not any(g["line"] == l.id and abs(g["s"] - t) < 130 for g in R.signs if g.get("over"))]
            s = R.free_over(l, tries)
            if s is None:
                R.notes.append(f"no place: display at km {k / 1000:.1f} on line {l.id}")
                continue
            n, lw, yr, d = int(round(l.v("lanes", s))), float(l.v("laneWidth", s)), float(l.v("y", s)), l.dir(s)
            left = -float(np.ravel(l.lane(s))[0])
            P = lambda q, h: [round(float(q[0]), 2), round(yr + h, 2), round(float(q[1]), 2)]
            lanes = [P(l.at(s, left + (i + 0.5) * lw) - d * 0.5, over + 0.7) for i in range(n)]
            right = float(l.v("right", s)) + 1.0
            R.portal(l, s, left, right, over + 0.15, over + 1.3)
            limit = next((i["limit"] for i in l.d["limits"] if i["from"] <= s <= i["to"]), None)
            shows = int(limit) if isinstance(limit, (int, float)) else 120 if limit == "signals" else None
            mine.append({"id": f"{ref} {k / 1000:.1f} {'+' if per > 0 else '-'}", "line": l.id, "from": round(s, 1), "to": round(l.L, 1), "limit": shows, "sure": sure,
                         "r": round(float(np.arctan2(d[0], d[1])), 3), "lanes": lanes, "board": P(l.at(s, left + n * lw / 2) - d * 0.5, over + 1.95)})
        mine.sort(key=lambda g: g["from"])
        for g, h in zip(mine, mine[1:]):
            g["to"] = min(h["from"], g["from"] + 4000)
        R.shows += mine


def lorries(R):
    """Lorries may not overtake where a carriageway has fewer than three lanes (the traffic's own rule). A third lane under 800 m,
    as at junctions, does not end the ban on the signs."""
    for l in R.w.paved:
        if l.kind != "main":
            continue
        s = np.arange(0, l.L, 10.0)
        ban = l.v("lanes", s) < 2.5
        for a, b in ra.runs_of(~ban):
            if a > 0 and b < len(s) and (b - a) * 10 < 800:
                ban[a:b] = True
        for a, b in ra.runs_of(ban):
            if (b - a) * 10 < 300:
                continue
            for at in np.arange(max(s[a], 12.0), s[b - 1] - 200, 3000.0):  # and again every 3 km
                put(R, l, float(at), "no lorry", fa.no_lorry, "no overtaking for lorries")
            if b < len(s):
                put(R, l, float(s[b]), "no lorry end", fa.no_lorry_end, "end of no overtaking")


def lane_ends(R):
    """A lane that stops without a slip road taking it: the board with the lanes, 200 m before."""
    for l in R.w.paved:
        for c in l.d.get("laneChanges", []) if l.kind == "main" else []:
            if c["what"] != "ends" or c["source"] == "slip road" or c["at"] < 120 or not 2 <= c["from"] <= 5 or any(abs(x["at"] - c["at"]) < 260 for x in R.exits if x["line"] is l):
                continue
            n, side = int(c["from"]), c["side"]
            R.board(l, c["at"] - 200, f"lane ends {n} {side}", lambda n=n, side=side: fa.lane_ends(n, side), f"lane ends ({c['source']})")


def slip_roads(R):
    """Where a slip road leaves or enters the network of the motorway: begin, end, no entry for those who come the wrong way."""
    fast = {}
    for m in R.w.a["meets"]:
        L = [(R.w.lines[v["line"]], v["at"]) for v in m["lines"] if v["line"] in R.w.lines]
        for l, s in L:
            if l.kind == "link" and (s < 1 or s > l.L - 6):
                if any(o is not l and o.fast for o, _ in L):
                    fast[l.id, s > 1] = True
    for l in R.w.paved:
        if l.kind != "link" or l.L < 60:
            continue
        if (l.id, False) not in fast and (l.id, True) in fast:
            put(R, l, 22.0, "motorway", lambda: fa.motorway(False), "motorway begins")
        if (l.id, True) not in fast and (l.id, False) in fast:
            put(R, l, l.L - 45, "motorway end", lambda: fa.motorway(True), "motorway ends")
            # seen by those who come up the wrong way
            n = len(R.signs)
            if put(R, l, l.L - 14, "no entry", fa.no_entry, "no entry") is not None:
                R.signs[n]["r"] += np.pi


def phones(R, km):
    """Orange posts every 2 km, by the motorway's own kilometres."""
    for ref, rows in km.items():
        for i, a, b in rows:
            l = R.w.lines[i]
            for k in np.arange(np.ceil(min(a, b) / 2) * 2, max(a, b), 2.0):
                R.board(l, (k - a) / (b - a) * l.L + 30, "phone", fa.phone, "phone", foot=0.75, light=True, more=0.3, tries=(0, -12, 12, -25, 25))


def distances(R, east, refs_of):
    """600 m after every junction: how far to the towns."""
    out = [x for x in R.exits if x["goes"] and x["line"].kind == "main" and x["name"]]
    for x in out:
        l = x["line"]
        ref = (refs_of(l.ref) or [""])[0]
        s = x["at"] + 1100
        if ref not in FAR or s > l.L - 50 or any(y["line"] is l and -100 < y["at"] - s < 700 for y in out):
            continue
        d = l.dir(s)
        towns = FAR[ref][0 if (d[0] > 0 if ref in east else d[1] < 0) else 1]
        q = l.at(s)
        rows = []
        for t in towns:
            v = np.array(TOWNS[t]) * 1000 - q
            km = np.hypot(*v) / 1000
            if km > 4 and np.dot(v, d) > 0:
                rows.append((t, int(round(km * 1.15))))
        rows.sort(key=lambda r: -r[1])
        if rows:
            R.board(l, s, f"distances {rows}", lambda rows=rows: fa.distances(ref, rows), "distances " + ", ".join(f"{t} {k}" for t, k in rows))

