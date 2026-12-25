"""Motorway roadside: roadworks. The right lane and the hard shoulder are closed; the other lanes stay where they are."""
import json
from pathlib import Path

import numpy as np

import faces as fa
import rails as ra
import traffic as tr

TAPER, OUT = 160.0, 50.0  # metres in which the lane closes and opens again
BEFORE = 850.0  # the first sign stands so far before the taper


def find(R, refs_of):
    """Puts the sites of works.json on the lines of this stretch → R.works"""
    for w in json.loads((Path(__file__).parent / "works.json").read_text())["sites"]:
        p, t = np.array([w["at"]], float), np.array(w["towards"], float)
        best = None
        for l in R.w.paved:
            if l.kind != "main" or w["ref"] not in refs_of(l.ref):
                continue
            s, lat, off = l.local(p)
            if off[0] < 1 and abs(lat[0]) < 60 and l.dir(s[0]) @ t > 0.3 and (best is None or abs(lat[0]) < best[0]):
                best = (abs(lat[0]), l, float(s[0]))
        if not best:
            continue
        _, l, m = best
        a, b = m - w["length"] / 2, m + w["length"] / 2
        s = np.arange(a - TAPER, b + OUT, 5.0)
        n = l.v("lanes", s)
        if a - TAPER < 60 or b + OUT > l.L - 60 or n.min() < 3 or n.max() > n.min() or l.span("tunnel", s, 50).any():
            R.notes.append(f"NO ROADWORKS {w['id']}: lanes {n.min():.0f} to {n.max():.0f}, line {l.id} at {a:.0f} to {b:.0f} of {l.L:.0f} m")
            continue
        R.works.append({"id": w["id"], "line": l.id, "from": round(a, 1), "to": round(b, 1), "taperFrom": round(a - TAPER, 1), "openAt": round(b + OUT, 1), "closedLanes": [int(n[0])], "lanes": int(n[0]),
                        "limit": w["limit"], "limitFrom": round(a - TAPER - 200, 1), "limitTo": round(b + OUT + 60, 1), "x": round(float(p[0][0]), 1), "z": round(float(p[0][1]), 1), "stuff": w["stuff"]})


def covers(R, l, s, more=60.0):
    return any(w["line"] == l.id and w["taperFrom"] - BEFORE - more < s < w["openAt"] + 60 + more for w in R.works)


def edge(l, w, s):
    """Metres to the right of the line to where the closed ground begins."""
    s = np.asarray(s, float)
    lw, first = l.v("laneWidth", s), -l.lane(s)
    shut, free = first + (w["lanes"] - 1) * lw, first + w["lanes"] * lw + 0.2
    k = np.clip(np.minimum((s - w["taperFrom"]) / TAPER, (w["openAt"] - s) / OUT), 0, 1)
    return free + (shut - free) * k


def build(R):
    for w in R.works:
        l = R.w.lines[w["line"]]
        a, b, start = w["from"], w["to"], w["taperFrom"]
        near = lambda s: R.w.square(l.at(s)) is not None  # noqa: E731,B023
        limit = lambda v: (f"limit {v}", lambda: fa.limit(v))  # noqa: E731
        near_by = (0, -10, 10, -20, 20, -35, 35, -50, 50)
        f = min(1.0, (start - 40) / 800)  # closer together where the road begins just before
        put = lambda s, *more: tr.put(R, l, s, *more, tries=near_by)  # noqa: E731,B023
        put(start - 800 * f, "roadworks", fa.roadworks, "roadworks ahead")
        steps = [v for v in (100, 80, 60) if v >= w["limit"]]
        for v, d in zip(steps, (760, 480, 200)):
            at_ = put(start - d * f, *limit(v), f"limit {v} (roadworks)")
            if at_ is not None and v == w["limit"]:
                w["limitFrom"] = round(float(at_), 1)
        n = w["lanes"]
        for d in (600, 300):
            R.board(l, start - d * f, f"lane ends {n} right", lambda n=n: fa.lane_ends(n, "right"), "lane ends (roadworks)")
        # what holds behind the site
        was = next((i["limit"] for i in l.d.get("limits", []) if i["from"] <= w["limitTo"] <= i["to"]), None)
        if isinstance(was, (int, float)):
            put(w["limitTo"], *limit(int(was)), f"limit {int(was)}")
        else:
            put(w["limitTo"], "limit end", fa.limit_end, "end of limits")
        # red and white boards, close together where the lane narrows
        at = np.concatenate([np.arange(start, a, 9.0), np.arange(a, b, 18.0), np.arange(b, w["openAt"], 9.0)])
        for s in at:
            q, y, d = l.at(s, float(edge(l, w, s)) + 0.35), float(l.v("y", s)), l.dir(s)
            if near(s):
                R.atlas.add("works beacon", fa.works_beacon)
                R.signs.append({"at": q, "y": y, "r": float(np.arctan2(d[0], d[1])), "light": True, "posts": [[0.0, 0.3, 0.05]], "key": "works beacon", "low": 0.12, "what": "works beacon", "line": l.id, "s": float(s)})
        # yellow line, the concrete barrier behind it, the torn-up surface
        s = np.arange(start, w["openAt"] + 1, 4.0)
        up = np.array([0, 1.0, 0])
        P = lambda s, off, h: np.stack([l.at(s, off)[:, 0], l.v("y", s) + h, l.at(s, off)[:, 1]], 1)  # noqa: E731,B023
        e = edge(l, w, s)
        ra.strip(R.soup, "works_yellow", P(s, e - 0.3, 0.02), P(s, e - 0.12, 0.02), 0 * P(s, e, 0) + up, s)
        s = np.arange(a + 25, b - 5, 1.0)
        off = edge(l, w, s) + 1.05
        dd = l.dir(s)
        r = ra.Run(l, 1, l.at(s, off), l.v("y", s), np.stack([dd[:, 1], -dd[:, 0]], 1), np.ones(len(s), bool), (False, False), s)
        r.sink = np.clip(1 - np.minimum(s - s[0], s[-1] - s) / 8, 0, 1) * 0.85  # its ends lie down
        r.gap = np.full(len(s), 99.0)
        R.extra.append(r)
        s = np.arange(a + 70, b - 60, 4.0)
        ra.strip(R.soup, "gravel_dark", P(s, edge(l, w, s) + 1.9, 0.025), P(s, l.v("right", s) - 1.3, 0.025), 0 * dd[:len(s)].sum() + np.broadcast_to(up, (len(s), 3)), s)
        # the lit arrow on its trailer, at the beginning of the taper
        s0 = start + 30
        d, y = l.dir(s0), float(l.v("y", s0))
        c = l.at(s0, float(l.v("right", s0)) - 1.4)
        if near(s0):
            R.arrows.append([round(float(c[0]), 2), round(y + 2.05, 2), round(float(c[1]), 2), round(float(np.arctan2(d[0], d[1])), 3)])
            R.soup.box("works_yellow", c + d * 1.3, d, (1.1, 0.8), y + 0.35, y + 0.75)
            R.soup.box("bearing", c + d * 1.3, d, (0.35, 0.95), y, y + 0.55, solid=False)
            R.soup.box("galvanised", c + d * 0.3, d, (0.05, 0.05), y + 0.5, y + 1.2, solid=False)
        room = np.linspace(a + 130, b - 110, len(w["stuff"]))
        for s0, what in zip(room, w["stuff"]):
            mid = (float(edge(l, w, s0)) + 1.9 + float(l.v("right", s0)) - 0.4) / 2
            THINGS[what](R, l.at(s0, mid), l.dir(s0), float(l.v("y", s0)) + 0.02)


def roller(R, q, d, y):
    n = np.array([-d[1], d[0]])
    box = lambda k, f, along, y0, y1, solid=False: R.soup.box(k, q + d * f, d, along, y + y0, y + y1, solid=solid)  # noqa: E731
    for f in (-1.5, 1.5):  # the drums, eight sides
        for i in range(4):
            t = i * np.pi / 4
            hw, hh = 0.62 * max(abs(np.cos(t)), 0.38), 0.62 * max(abs(np.sin(t)), 0.38)
            box("steel_rail", f, (hw, 0.82), 0.62 - hh, 0.62 + hh)
    box("works_yellow", 0, (1.75, 0.72), 0.75, 1.45, True)
    box("bearing", -0.2, (0.45, 0.4), 1.45, 1.6)
    for u in (-0.9, 0.7):
        for v in (-0.62, 0.62):
            R.soup.box("steel_rail", q + d * u + n * v, d, (0.04, 0.04), y + 1.4, y + 2.6, solid=False)
    box("works_yellow", -0.1, (1.05, 0.75), 2.6, 2.7)


def excavator(R, q, d, y):
    n = np.array([-d[1], d[0]])
    for v in (-0.85, 0.85):
        R.soup.box("bearing", q + n * v, d, (1.7, 0.25), y, y + 0.75)
    R.soup.box("works_yellow", q - d * 0.5, d, (1.35, 1.1), y + 0.95, y + 2.0)
    R.soup.box("works_yellow", q + d * 0.5 - n * 0.6, d, (0.6, 0.45), y + 0.95, y + 1.5, solid=False)
    R.soup.box("fascia_blue", q + d * 0.5 - n * 0.6, d, (0.6, 0.45), y + 1.5, y + 2.65, solid=False)
    for i in range(6):  # the arm goes up and comes down to its bucket
        f, h = 1.0 + i * 0.75, [2.0, 2.8, 3.4, 3.1, 2.2, 1.1][i]
        R.soup.box("works_yellow", q + d * f + n * 0.35, d, (0.45, 0.14), y + h - 0.4, y + h + 0.25, solid=False)
    R.soup.box("bearing", q + d * 4.8 + n * 0.35, d, (0.4, 0.5), y + 0.05, y + 0.8, solid=False)


def hut(R, q, d, y):
    R.soup.box("fascia_blue", q, d, (3.0, 1.2), y + 0.15, y + 2.7)
    R.soup.box("rail_white", q, d, (3.05, 1.25), y + 2.7, y + 2.8, solid=False)
    n = np.array([-d[1], d[0]])
    R.soup.box("rail_white", q - n * 1.2 + d * 1.6, d, (0.45, 0.04), y + 0.2, y + 2.2, solid=False)
    R.soup.box("bearing", q - n * 1.2 - d * 0.9, d, (0.7, 0.04), y + 1.2, y + 2.1, solid=False)


def stack(R, q, d, y):
    """Barrier pieces that wait, two rows and one on top."""
    n = np.array([-d[1], d[0]])
    for v, h in ((-0.45, 0), (0.45, 0), (0, 0.8)):
        R.soup.box("concrete_light", q + n * v, d, (2.0, 0.24), y + h, y + h + 0.8)


THINGS = {"roller": roller, "excavator": excavator, "hut": hut, "stack": stack}
