# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "pillow", "mapbox-earcut"]
# ///
"""Motorway roadside: guard rails, delineator posts, kilometre boards, beacons, blue and brown signs, gantries, noise walls.

    uv run tools/bake/motorway/roadside/roadside.py <stretch folder> --strip <strip.pkl> --km <km.json> [--out <folder>]

Built from alignment.json and the finished terrain only (docs/dev/motorway.md). Writes into the stretch (or `--out`):
parts/<square>/roadside.npz (rails, walls, gantries: drawn and solid), roadside/<square>.json (what repeats: posts and
signs, for src/world/motorway/roadside.ts), roadside/signs-<stretch>-<n>.webp (all faces) and layers/roadside.json.
Then: merge.py <stretch folder>. Checks its own work at the end and prints it.
"""
import argparse
import json
import pickle
import re
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely

ROOT = Path(__file__).resolve().parents[4]
sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1]), str(ROOT / "tools")]
import faces as fa  # noqa: E402
import rails as ra  # noqa: E402
import screens  # noqa: E402
import traffic as tr  # noqa: E402
import space  # noqa: E402
import works  # noqa: E402
from mesh import Soup  # noqa: E402
from region import region_dir  # noqa: E402
from way import T, Ways, even  # noqa: E402

CREDITS = ["© OpenStreetMap contributors, ODbL 1.0", "Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0"]
# where a motorway leads when the map does not say: by the way it runs (towards east/west or north/south)
CITIES = {"A 46": ("Wuppertal", "Neuss"), "A 57": ("Krefeld", "Köln"), "A 3": ("Oberhausen", "Köln"), "A 59": ("Düsseldorf", "Leverkusen"), "A 44": ("Velbert", "Mönchengladbach"),
          "A 535": ("Velbert", "Wuppertal"), "A 1": ("Dortmund", "Köln"), "A 52": ("Essen", "Mönchengladbach")}
EAST = {"A 46", "A 44"}
OVER = 5.0  # metres of room under a board over the road
turn = lambda d: float(np.arctan2(d[0], d[1]))  # a face that looks against the traffic
parts_of = lambda v: [t.strip() for t in re.split(r"[;,]", v or "") if t.strip() and t.strip() != "none"]
SITES = region_dir(ROOT) / "tools/motorway/roadside"  # what is set by hand for the region: brown.json, works.json
refs_of = lambda v: [r for r in dict.fromkeys(parts_of(v)) if re.fullmatch(r"[AB] \d+", r)]


class Roadside:
    def __init__(self, a):
        self.w, self.folder = Ways(a.stretch), a.stretch
        self.strip = pickle.load(open(a.strip, "rb"))
        self.km = {k: np.array(v) for k, v in json.loads(a.km.read_text()).items() if v}
        self.soup = Soup(self.w.squares)
        self.atlas = fa.Atlas()
        self.signs, self.posts, self.need, self.notes = [], [], defaultdict(list), []
        self.taken = []
        self.legs, self.screens, self.works = [], [], []  # gantry legs; noise walls; roadworks
        self.frames = []  # (line, metres) of the gantries
        self.shows, self.arrows, self.extra = [], [], []  # electronic signs, lit arrows, barriers of roadworks
        self.exits = self.find_exits()

    # ------------------------------------------------------------------ where roads part
    def find_exits(self):
        names = {j["id"]: j for j in self.w.a["junctions"]}
        out = []
        for m in self.w.a["meets"]:
            at = {l["line"]: l["at"] for l in m["lines"] if l["line"] in self.w.lines}
            L = [(self.w.lines[i], s) for i, s in at.items()]
            off = [(l, s) for l, s in L if l.kind == "link" and s < 1]
            on = [(l, s) for l, s in L if l.fast and s > 25]
            if not off or not on:
                continue
            j = names.get(f"n{m['node']}", {})
            main = min(on, key=lambda v: (v[0].kind != "main", v[0].id))
            goes = main[1] < main[0].L - 5
            out.append({"line": main[0], "at": main[1], "off": [l for l, _ in off], "goes": goes, "name": re.split("[;/]", j.get("name") or "")[0], "num": (j.get("ref") or "").split(";")[0]})
        return out

    def start_of_exit(self, x):
        """Where the lane that leads out begins: the last place before the fork where a lane is added."""
        l = x["line"]
        k = int(x["at"] / l.step)
        n = l.val["lanes"]
        for i in range(k - 1, max(1, k - int(600 / l.step)), -1):
            if n[i] > n[i - 1]:
                return i * l.step
        return max(0.0, x["at"] - 220)

    def leads(self, l):
        """(numbers, places) a link leads to."""
        for w in l.d["ways"]:
            t = w["tags"]
            r, p = refs_of(t.get("destination:ref")), parts_of(t.get("destination"))
            if r or p:
                return r, list(dict.fromkeys(p))
        return [], []

    def onward(self, l, s):
        """(numbers, places) of the road that goes on."""
        ref = (refs_of(l.ref) or [""])[0]
        if ref not in CITIES:
            return ([ref] if ref else []), []
        d = l.dir(s)
        first = d[0] > 0 if ref in EAST else d[1] < 0
        return [ref], [CITIES[ref][0 if first else 1]]

    # ------------------------------------------------------------------ putting up a board
    def stands(self, l, s, q, high=OVER + 3):
        """Which points beside line `l` at `s` can carry something from the ground to `high` over the road: none that reaches into another road's space."""
        q, y = np.atleast_2d(q), float(l.v("y", s))
        g = self.w.ground(q)
        return ~self.w.taken(q, np.where(np.isnan(g), y, np.fmin(g, y)) - 0.5, y + high)

    def free_spot(self, l, s, w, tries=(0, -15, 15, -30, 30, -50, -70), more=0.0):
        """A place beside the road on the right for a board `w` wide: clear of other roads, bridges and boards."""
        for t in tries:
            q = s + t
            if not 4 < q < l.L - 2 or any(abs(q - at) < 18 for at, *_ in l.under) or l.span("bridge", q, 6) or l.span("tunnel", q, 30):
                continue
            off = float(even(l.v("right", np.arange(q - 30, q + 31.0)), 1.0)[30]) + 1.25 + more + w / 2
            c = l.at(np.array([q, q, q]), np.array([off - w / 2, off, off + w / 2]))
            y = np.full(3, l.v("y", q))
            if (self.w.room(c, y, (l.id,), 5.0) < 0.8).any() or not self.stands(l, q, c).all():
                continue
            if any(np.hypot(*(c[1] - p)) < r + w / 2 + 1 for p, r in self.taken):
                continue
            return q, c[1], off
        return None

    def board(self, l, s, key, make, what, foot=1.7, light=False, more=0.0, tries=(0, -15, 15, -30, 30, -50, -70), rail=True):
        p = make()
        got = self.free_spot(l, s, p.w, tries, more)
        if not got:
            self.notes.append(f"no place: {what} on line {l.id} at {s:.0f} m")
            return None
        q, c, off = got
        self.atlas.add(key, lambda: p)
        g = self.w.ground(c[None])[0]
        road = float(l.v("y", q))
        y = road - 0.1 if np.isnan(g) else float(g)
        low = max(y + foot * 0.6, road + foot)
        d = l.dir(q)
        posts = [[0.0, low + p.h - y - 0.05, 0.035]] if light else [[v * p.w * 0.32, low + p.h - y - 0.1, 0.07 if p.w < 4 else 0.09] for v in (-1, 1)]
        self.signs.append({"at": c, "y": y, "r": turn(d) - (0 if light else 0.05), "light": light, "posts": posts, "key": key, "low": low - y, "what": what, "line": l.id, "s": q})
        self.taken.append((c, p.w / 2))
        if not light and rail:
            self.need[l.id, 1].append((q - 65, q + 14))
        return q

    # ------------------------------------------------------------------ blue
    def blue(self):
        for x in self.exits:
            if "deponie" in (x["name"] or "").lower():  # a yard's own gate is not signed
                continue
            l, at = x["line"], x["at"]
            begin = self.start_of_exit(x)
            name = x["name"]
            refs, places = [], []
            for o in x["off"]:
                r, p = self.leads(o)
                refs += [v for v in r if v not in refs]
                places += [v for v in p if v not in places]
            on = self.onward(l, at) if x["goes"] else ([], [])
            out_rows, on_rows = fa.rows_of(refs, places), fa.rows_of(*on)
            big = l.kind == "main" and self.grand(x)
            for ahead in (1000, 500) if l.kind == "main" else ():
                if begin - ahead < 15 or not (name or out_rows):
                    self.notes.append(f"{ahead} m before {name} lies before line {l.id} begins")
                    continue
                if big and self.gantry_ahead(x, begin - ahead, ahead, refs, places):
                    continue
                if ahead == 1000 and name:
                    self.board(l, begin - 1000, f"announce {name} {x['num']}", lambda: fa.announce(name, x["num"], 1000), f"1000 m {name}")
                elif ahead == 500 and out_rows and x["goes"]:
                    self.board(l, begin - 500, f"ahead {out_rows} {on_rows}", lambda: fa.ahead(out_rows, on_rows, 500), f"500 m {name}")
            if l.kind == "main":
                for n in (3, 2, 1):
                    self.board(l, begin - 100 * n, f"beacon {n}", lambda n=n: fa.beacon(n), f"beacon {n}00 m", foot=0.35, light=True, tries=(0, -6, 6, -12, 12))
            if out_rows and x["goes"]:
                self.board(l, begin + 12, f"exit {out_rows}", lambda: fa.exit_board(out_rows), f"exit board {name}")
            if big:
                self.gantry(x)
            self.gore(x)

    def gore(self, x):
        """The small arrow board in the nose between the road and the slip road."""
        l = x["line"] if x["goes"] else x["off"][0]
        for o in x["off"] if x["goes"] else x["off"][1:]:
            a, b = (o, l) if x["goes"] or o.at(40)[0] is None else (o, l)
            for s in np.arange(20, min(a.L, 260), 4.0):
                q = a.at(s, -float(a.v("left", s)))
                i, sb = b.inside(q[None])
                if -i[0] < 3.4:
                    continue
                side = b.at(sb[0], float(np.sign(b.local(q[None])[1][0]) * b.v("right" if b.local(q[None])[1][0] > 0 else "left", sb[0])))
                c = (q + side) / 2 + a.dir(s) * 5
                y = self.w.ground(c[None])[0]
                y = float(a.v("y", s)) if np.isnan(y) else y
                if self.w.room(c[None], np.array([a.v("y", s)]))[0] < 0.6 or not self.stands(a, s, c, 3.0)[0]:
                    break
                word = l.kind == "main" and fa.sort_of(x["name"]) == "exit" and bool(x["name"])
                p = fa.nose(word)
                self.atlas.add(f"nose {word}", lambda: p)
                self.signs.append({"at": c, "y": float(y), "r": turn(a.dir(s)), "light": True, "posts": [[0.0, 1.0 + p.h, 0.04]], "key": f"nose {word}", "low": 1.0, "what": "nose", "line": a.id, "s": float(s)})
                break

    def grand(self, x):
        """Signs over the road: where motorways meet, where the exit has two lanes and where the road loses a lane to it."""
        l, n = x["line"], x["line"].val["lanes"]
        k = int(x["at"] / l.step)
        drop = x["goes"] and n[min(len(n) - 1, max(0, k - 3))] > n[min(len(n) - 1, k + 6)]
        return not x["goes"] or fa.sort_of(x["name"]) != "exit" or max(o.val["lanes"][0] for o in x["off"]) > 1 or bool(drop)

    def free_over(self, l, tries):
        """The first of `tries` where a gantry can stand: no bridge, no tunnel, no other road under its leg."""
        for t in tries:
            if not 12 < t < l.L - 5 or any(i == l.id and abs(t - at) < 110 for i, at in self.frames) or any(abs(t - at) < 45 for at, *_ in l.under) or l.span("bridge", t, 12) or l.span("tunnel", t, 60):
                continue
            leg = l.at(t, float(l.v("right", t)) + 1.0)
            if self.w.room(leg[None], np.array([l.v("y", t)]))[0] < 0.6 or not self.stands(l, t, leg)[0]:
                continue
            across = l.at(np.full(12, t), np.linspace(-float(l.v("left", t)), float(l.v("right", t)), 12))
            if self.w.taken(across, l.v("y", t) + OVER, l.v("y", t) + OVER + 3).any():  # the beam, in a road that crosses above
                continue
            if any(np.hypot(*(leg - p)) < r + 2 for p, r in self.taken):
                continue
            return float(t)
        return None

    def gantry_ahead(self, x, at, metres, refs, places):
        """1000 and 500 m before: what goes on over the left lanes, the junction over the right ones."""
        l = x["line"]
        s = self.free_over(l, [at + d for d in (0, -20, 20, -45, 45, -80, 80, -120, 120)])
        if s is None:
            self.notes.append(f"no place: gantry {metres} m before {x['name']} on line {l.id}")
            return False
        n = max(1, int(round(l.v("lanes", s))))
        out, panels = 1 if n < 4 else 2, []
        if x["goes"] and n > 1:
            panels.append((0, n - out, self.onward(l, s), None, False))
        panels.append((n - out if panels else 0, n, (refs, places), (x["name"], x["num"], metres), False))
        self.frame(l, s, panels)
        return True

    def gantry(self, x):
        """At the split itself."""
        l = x["line"]
        s = self.free_over(l, [x["at"] - d for d in (45, 80, 120, 20, 160)])
        if s is None:
            self.notes.append(f"no place: gantry at the split of {x['name']} on line {l.id}")
            return
        n = max(1, int(round(l.v("lanes", s))))
        if x["goes"]:
            o = max(x["off"], key=lambda o: o.val["lanes"][0])
            out = max(1, min(n - 1, int(o.val["lanes"][0]))) if n > 1 else 1
            panels = [(0, n - out, self.onward(l, s), None, False), (n - out, n, self.leads(o), None, True)]
        else:  # all of it parts: from left to right
            off = sorted(x["off"], key=lambda o: l.local(o.at(np.array([min(60.0, o.L)])))[1][0])
            total, k, panels = sum(int(o.val["lanes"][0]) for o in off), 0, []
            for i, o in enumerate(off):
                to = k + int(o.val["lanes"][0]) * n / total
                panels.append((k, to, self.leads(o), None, i == len(off) - 1 and len(off) > 1))
                k = to
        self.frame(l, s, [p for p in panels if p[1] > p[0]])

    def frame(self, l, s, panels):
        """A gantry over one carriageway: legs outside its paving and in the middle, a lattice beam, a board over each group of lanes."""
        d, yr, lw = l.dir(s), float(l.v("y", s)), float(l.v("laneWidth", s))
        first = -float(np.ravel(l.lane(s))[0])
        made = []
        for a, b, lead, junction, to_right in panels:
            rows = fa.rows_of(*lead)
            if not rows and not junction:
                continue
            lanes = max(1, int(round(b - a)))
            key = f"over {rows} {junction} {lanes} {lw:.2f} {to_right}"
            p = fa.overhead(rows, lanes, lw, to_right, junction)
            self.atlas.add(key, lambda p=p: p)
            made.append(((a + b) / 2 * lw + first, p, key, rows, junction))
        if not made:
            return
        for i in range(1, len(made)):  # boards do not touch one another
            (m0, p0, *_), (m1, p1, *rest) = made[i - 1], made[i]
            made[i] = (max(m1, m0 + (p0.w + p1.w) / 2 + 0.15), p1, *rest)
        right = max(float(l.v("right", s)) + 1.0, made[-1][0] + made[-1][1].w / 2 + 0.2)
        if not self.stands(l, s, l.at(s, right))[0]:
            self.notes.append(f"no place: the leg of a gantry on line {l.id} at {s:.0f} m would stand in another road")
            return
        self.frames.append((l.id, s))
        tall = max(p.h for _, p, *_ in made)
        beam0 = OVER + max(0.25, tall / 2 - 0.6)
        beam1 = beam0 + 1.2
        for m, p, key, rows, junction in made:
            self.signs.append({"at": l.at(s, m) - d * 0.42, "y": yr, "r": turn(d), "light": False, "posts": [], "key": key, "low": max(OVER, (beam0 + beam1) / 2 - p.h / 2),
                               "what": f"overhead {rows} {junction or ''}", "line": l.id, "s": s, "over": True})
        self.portal(l, s, made[0][0] - made[0][1].w / 2, right, beam0, beam1)

    def portal(self, l, s, left, right, beam0, beam1):
        """The steel: legs outside the paving and in the middle, a lattice beam from `left` to `right` (metres to the right of the line)."""
        d, yr = l.dir(s), float(l.v("y", s))
        gap = float(ra.median(self.w, l, np.array([s]))[0][0]) if l.kind == "main" else 99.0
        legs = [(right, 0.2)]
        if gap > 0.55:  # a second leg in the middle, else the beam only reaches out from the right
            legs.append((-float(l.v("left", s)) - (1.1 if gap > 2.4 else gap / 2), 0.2 if gap > 2.4 else 0.07))
        end = min(legs[-1][0] if len(legs) > 1 else left + 0.0, left)
        for v, half in legs:
            q = l.at(s, v)
            if v < 0 and self.w.room(q[None], np.array([yr]))[0] < half + (0.1 if l.kind != "main" else 0.0):
                continue  # another road there: the beam only reaches out
            if v < 0 and not self.stands(l, s, q)[0]:
                continue
            g = self.w.ground(q[None])[0]
            foot = yr - 0.6 if np.isnan(g) else float(g)
            self.legs.append([q[0], foot, q[1]])
            # in a narrow middle the rails stand before it and are the only solid
            self.soup.box("galvanised", q, d, (0.2, half), foot - 0.5, yr + beam1 + 0.1, solid=half > 0.1)
        mid, half = (right + end) / 2, abs(right - end) / 2
        for y in (beam0, beam1):
            for e in (-0.28, 0.28):
                self.soup.box("galvanised", l.at(s, mid) + d * e, d, (0.07, half), yr + y - 0.07, yr + y + 0.07, solid=False)
        n = max(4, int(round(2 * half / 1.3)))  # the lattice: slanting bars between the chords
        at = np.linspace(end, right, n + 1)
        for i in range(n):
            a, b = l.at(s, float(at[i])) - d * 0.28, l.at(s, float(at[i + 1])) - d * 0.28
            y0, y1 = (beam0, beam1) if i % 2 else (beam1, beam0)
            A, B, t = np.array([a[0], yr + y0, a[1]]), np.array([b[0], yr + y1, b[1]]), np.array([0, 0.045, 0])
            f = np.array([(A - t, B - t, A + t), (A + t, B - t, B + t)])
            self.soup.add("galvanised", np.concatenate([f, f[:, ::-1]]), solid=False)
        self.need[l.id, 1].append((s - 70, s + 14))
        self.taken.append((l.at(s, right), 1.5))
        if len(legs) > 1:
            self.need[l.id, -1].append((s - 70, s + 14))

    # ------------------------------------------------------------------ kilometres
    def kilometres(self):
        table, invented = {}, set()
        for l in self.w.paved:
            ref = (refs_of(l.ref) or [""])[0]
            if l.kind != "main" or ref not in self.km:
                continue
            K = self.km[ref]
            s = np.arange(0, l.L, 1.0)
            tree = shapely.STRtree(shapely.points(K[:, :2]))
            q = l.at(s[::25])
            i = tree.query_nearest(shapely.points(q), all_matches=False)[1]
            d = np.hypot(*(K[i, :2] - q).T)
            along = K[i, 2]
            good = d < 90
            if good.sum() < 3:
                self.notes.append(f"no kilometres for line {l.id} ({ref})")
                continue
            sign = 1 if np.polyfit(s[::25][good], along[good], 1)[0] > 0 else -1
            base = float(np.median(along[good] - sign * s[::25][good] / 1000))
            if K[i[good], 3].min() > 5000:
                invented.add(ref)
            a, b = sorted((base, base + sign * l.L / 1000))
            table.setdefault(ref, []).append((l.id, round(base, 2), round(base + sign * l.L / 1000, 2)))
            for km in np.arange(np.ceil(a * 2) / 2, b, 0.5):
                at = (km - base) * 1000 * sign
                self.board(l, at, f"km {ref} {km:.1f}", lambda: fa.station(ref, km), f"km {ref} {km:.1f}", foot=0.95, light=True, more=-0.35, tries=(0, -4, 4, -8, 8, -14, 14))
        return table, invented

    def brown(self):
        for b in json.loads((SITES / "brown.json").read_text())["boards"]:
            l = s = None
            mains = [l for l in self.w.paved if l.kind == "main" and b["ref"] in refs_of(l.ref)]
            if "at" in b:
                near = [(float(l.geom.distance(shapely.Point(b["at"]))), l) for l in mains]
                near = [v for v in near if v[0] < 60 and v[1].local(np.array([b["at"]], float))[2][0] < 3]
                if near:
                    # it stands on the right of its own carriageway
                    l = min(near, key=lambda v: v[0])[1]
                    s = float(l.local(np.array([b["at"]], float))[0][0])
            else:
                a = np.radians(b["towards"])
                for x in self.exits:
                    if x["num"] == b["exit"] and x["line"] in mains and np.dot(x["line"].dir(x["at"]), (np.sin(a), -np.cos(a))) > 0.3 and x["at"] - b["before"] > 5:
                        l, s = x["line"], x["at"] - b["before"]
            if l is not None:
                self.board(l, s, f"brown {b['name']} {b['shape']}", lambda: fa.tourist(b["name"], b["shape"]), f"BROWN {' '.join(b['name'])} ({b['sure']})", tries=(0, -15, 15, -40, 40, -70, 70, -110, 110))
        rhine = [shapely.LineString(w[2]) for w in self.strip["ways"] if w[1].get("waterway") == "river" and w[1].get("name") == "Rhein"]
        for l in self.w.paved:
            for g in rhine if l.kind == "main" else []:
                for q in shapely.get_parts(l.geom.intersection(g)):
                    if q.is_empty:
                        continue
                    s = float(l.local(np.array(q.coords)[:1])[0][0])
                    sp = next((sp for sp in l.spans if sp["kind"] == "bridge" and sp["from"] - 5 <= s <= sp["to"] + 5), None)
                    if sp:
                        self.board(l, sp["from"] - 60, "brown Rhein", lambda: fa.tourist(["Rhein"], "ship"), "BROWN Rhein (likely)")

    # ------------------------------------------------------------------ delineator posts
    def delineators(self, runs):
        behind = ra.covers(runs)
        out = []
        for l in self.w.paved:
            if not l.fast:
                continue
            s, at = 6.0, []
            while s < l.L - 2:
                at.append(s)
                k = float(np.abs(l.bend[np.abs(l.s - s) < 26]).max()) if len(l.bend) else 0
                s += 12.5 if k > 1 / 90 else 25 if k > 1 / 260 else 50
            s = np.array(at)
            if not len(s):
                continue
            for sign, side in ((-1, "left"), (1, "right")):
                gap, lanes, others = ra.median(self.w, l, s) if sign < 0 and l.kind == "main" else (np.full(len(s), 99.0), np.full(len(s), 99.0), set())
                off = np.where(gap < 1.5, l.lane(s) + lanes / 2, l.v("rail" + side.title(), s) + 0.32 if "railLeft" in l.val else l.v(side, s) + 0.68)
                q = l.at(s, sign * off)
                road = l.v("y", s)
                ok = (self.w.room(q, road, (l.id, *others)) > 0.45) & ~l.span("tunnel", s)
                g = self.w.ground(q)
                y = np.where(l.span("bridge", s, 3) | np.isnan(g), road, np.maximum(g, road - 0.5))
                y = np.where(gap < 1.5, road, y)
                ok &= ~self.w.taken(q, y - 0.3, y + 1.1, 0.1)
                hid = behind(q) < 0.62
                for i in np.flatnonzero(ok & (lanes >= 0.35)):
                    if any(np.hypot(*(q[i] - p)) < 1.2 for p, r in self.taken if r < 0.6) or self.w.square(q[i]) is None:
                        continue
                    out.append((q[i], float(y[i]), turn(l.dir(s[i])), int(sign > 0), int(not hid[i] and gap[i] > 1.5)))
        return out

    def run(self, out):
        works.find(self, refs_of, SITES / "works.json")
        self.blue()
        self.brown()
        km, invented = self.kilometres()
        tr.slip_roads(self)
        works.build(self)
        tr.limits(self)
        tr.displays(self, km, refs_of, OVER)
        tr.lane_ends(self)
        tr.lorries(self)
        tr.distances(self, EAST, refs_of)
        tr.phones(self, km)
        wall = screens.build(self)
        jersey = shapely.STRtree([shapely.LineString(p) for _, t, p, _ in self.strip["ways"] if t.get("barrier") == "jersey_barrier" and len(p) > 1])

        def need(l, sign, s):
            m = np.zeros(len(s), bool)
            for a, b in self.need.get((l.id, sign), ()):
                m |= (s > a) & (s < b)
            return m | self.beside(l, sign, s, jersey, 3.0)

        def concrete(l, sign, s, q):
            m = self.beside(l, sign, s, jersey, 3.0)
            if l.kind == "main":
                for sp in l.spans:
                    if sp["kind"] == "bridge" and sp["to"] - sp["from"] >= 60:
                        m |= (s > sp["from"] - 4) & (s < sp["to"] + 4)
            return m

        runs = ra.build(self.w, need, concrete, np.array([[p[0], p[2]] for p in self.legs + [p for e in self.screens for p in e["points"]]], float).reshape(-1, 2))
        runs += self.extra
        self.runs = runs
        posts, steel, stone, solids = ra.draw(self.soup, runs)
        delin = self.delineators(runs)
        spots, files = {}, []
        folder = out / "roadside"
        folder.mkdir(parents=True, exist_ok=True)
        for f in folder.glob("*"):
            f.unlink()
        if self.atlas.faces:
            spots, files = self.atlas.pack(folder, self.w.stretch)
        self.save(out, folder, posts, delin, spots, files, solids)
        report(self, runs, solids, steel, stone, posts, delin, wall, km, invented, files, out)

    def beside(self, l, sign, s, tree, reach):
        """Where one of these lines runs along this edge of the road."""
        m = np.zeros(len(s), bool)
        if len(tree) and len(tree.query(l.geom.buffer(25))):
            i = tree.query(shapely.points(l.at(s, sign * l.v("right" if sign > 0 else "left", s))), "dwithin", distance=reach)[0]
            m[np.unique(i)] = True
        return m

    def tunnels(self):
        """Every tunnel: its line, from and to, the middle of the road and the road's half widths, for whoever must leave it bare."""
        out = []
        for l in self.w.paved:
            for sp in l.spans:
                if sp["kind"] == "tunnel":
                    a, b = max(0.0, sp["from"]), min(l.L, sp["to"])
                    s = np.linspace(a, b, max(2, int((b - a) / 5) + 1))
                    q = l.at(s)
                    out.append({"line": l.id, "from": round(a, 1), "to": round(b, 1), "left": round(float(l.v("left", s).max()), 2), "right": round(float(l.v("right", s).max()), 2),
                                "points": np.round(np.stack([q[:, 0], l.v("y", s), q[:, 1]], 1), 2).tolist()})
        return out

    def share(self, out):
        """roadside-lines.json: where things stand, for whoever puts weeds under them or paint on them (docs/dev/motorway-roadside.md)."""
        P = lambda *a: np.round(np.stack(a, 1), 2).tolist()
        rails = []
        for r in self.runs:
            k = ra.thin(r.p, r.y, r.sink, r.concrete * 9.0)
            c = r.concrete[k]
            for kind, m in (("concrete", c[:-1] & c[1:]), ("steel", ~(c[:-1] & c[1:]))):
                for u, v in ra.runs_of(m):
                    i = k[u:v + 1]
                    rails.append({"line": r.line.id, "side": "right" if r.sign > 0 else "left", "kind": kind, "points": P(r.p[i, 0], r.y[i] - r.sink[i], r.p[i, 1])})
        feet = [[*p, 0.2, 7.0] for p in self.legs]
        for s in self.signs:
            c, d = np.cos(s["r"]), np.sin(s["r"])
            feet += [[s["at"][0] + c * x, s["y"], s["at"][1] - d * x, r, h] for x, h, r in s["posts"]]
        (out / "roadside-lines.json").write_text(json.dumps({"version": 1, "stretch": self.w.stretch, "rails": rails, "walls": self.screens, "feet": [[round(float(v), 3) for v in f] for f in feet], "works": self.works, "tunnels": self.tunnels()}, separators=(",", ":")))

    def save(self, out, folder, posts, delin, spots, files, solids):
        T_ = lambda q: self.w.square(np.asarray(q))
        sq = {t: {"v": 1, "faces": files, "guard": [], "rail": [], "delin": [], "signs": [], "displays": [], "arrows": []} for t in self.w.squares}
        r2, r3 = lambda v: round(float(v), 2), lambda v: round(float(v), 3)
        for x, y, z, r in posts:
            t = T_((x, z))
            if t:
                sq[t]["rail"] += [r2(x), r2(y), r2(z), r2(r)]
        for r, f, n in solids:  # a piece belongs to the square its middle lies in
            own = [T_(m) for m in (f[1:, [0, 2]] + f[:-1, [0, 2]]) / 2]
            a = 0
            for i in range(1, len(own) + 1):
                if i == len(own) or own[i] != own[a]:
                    if own[a]:
                        sq[own[a]]["guard"].append([int(a == 0), int(i == len(own))] + [v for p, m in zip((f - n * ra.FACE)[a:i + 1], n[a:i + 1]) for v in (r2(p[0]), r2(p[1]), r2(p[2]), r3(m[0]), r3(m[2]))])
                    a = i
        for q, y, r, side, free in delin:
            sq[T_(q)]["delin"] += [r2(q[0]), r2(y), r2(q[1]), r2(r), side, free]
        for s in self.signs:
            page, w, h, uv = spots[s["key"]]
            t = T_(s["at"])
            if t:
                sq[t]["signs"].append({"x": r2(s["at"][0]), "y": r2(s["y"]), "z": r2(s["at"][1]), "r": r3(s["r"]), **({"light": 1} if s["light"] else {}),
                                       "posts": [[r2(v) for v in p[:2]] + [r3(p[2])] for p in s["posts"]], "face": [page, r2(s["low"] + h / 2), r3(w), r3(h), *uv]})
        for g in self.shows:
            t = T_(g["board"][::2])
            if t:
                sq[t]["displays"].append({k: v for k, v in g.items() if k not in ("sure", "what")})
        for g in self.arrows:
            sq[T_(g[:3:2])]["arrows"].append(g)
        self.share(out)
        for t, d in sq.items():
            self.soup.save(out / "parts" / t / "roadside.npz", t)
            d["faces"] = [files[k] for k in range(len(files))]
            f = folder / f"{t}.json"
            f.write_text(json.dumps(d, separators=(",", ":")))
        size = sum(f.stat().st_size for f in folder.iterdir())
        (out / "layers").mkdir(exist_ok=True)
        (out / "layers" / "roadside.json").write_text(json.dumps({"roadside": {"path": "roadside", "tiles": list(sq), "bytes": size}, "credits": CREDITS}, ensure_ascii=False))
        self.squares = sq


def report(R, runs, solids, steel, stone, posts, delin, wall, km, invented, files, out):
    """Measures the finished files, not the plan."""
    W = R.w
    print(f"{len(runs)} runs: {steel / 1000:.2f} km steel, {stone / 1000:.2f} km concrete; {len(posts)} rail posts, {len(delin)} delineators, noise walls: {wall[0] / 1000:.2f} km mapped, {wall[1] / 1000:.2f} km generated")
    fast = sum(l.L for l in W.paved if l.kind == "main")
    print(f"carriageways {fast / 1000:.2f} km, links {sum(l.L for l in W.paved if l.kind == 'link') / 1000:.2f} km")
    # 1. no solid strip in a paving, measured on the triangles themselves
    worst, bad = 9.0, []
    for t in W.squares:
        for tri in R.soup.col.get(t, []):
            mid = tri.reshape(-1, 3)
            q = np.concatenate([mid, tri.mean(1)])
            room = W.room(q[:, [0, 2]], q[:, 1] - 0.3, (), 1.2, lanes=True)
            i = int(room.argmin())
            worst = min(worst, float(room[i]))
            bad += [q[k].round(1).tolist() for k in np.flatnonzero(room < 0.0)]
    for t, c in R.squares.items():  # the rails, as the game reads them
        for g in c["guard"]:
            g = np.array(g[2:]).reshape(-1, 5)
            q = g[:, [0, 2]] + g[:, 3:] * ra.FACE
            m = np.linspace(0, len(q) - 1, 4 * len(q))
            q, y = np.stack([np.interp(m, np.arange(len(q)), q[:, a]) for a in (0, 1)], 1), np.interp(m, np.arange(len(q)), g[:, 1])
            room = W.room(q, y, (), 1.2, lanes=True)
            worst = min(worst, float(room.min()))
            bad += [q[k].round(1).tolist() for k in np.flatnonzero(room < -0.06)]
    shut = [(W.lines[w["line"]], w["taperFrom"], w["openAt"]) for w in R.works]

    def on_site(q):  # machines of the roadworks stand on closed ground on purpose
        for l, a, b in shut:
            s, lat, _ = l.local(np.array([[q[0], q[-1]]], float))
            if a - 5 < s[0] < b + 5 and 0 < lat[0] < l.v("right", s)[0] + 2:
                return True
        return False

    bad = [q for q in bad if not on_site(q)]
    print(f"solids: least distance to any lane (inner side) or paving {worst:.2f} m (rails stand on the paving's edge), points more than 6 cm inside {len(bad)}", bad[:6])
    # 2. rails continuous: corners between the pieces of a strip, and steps in height
    turnmax, step, where = 0.0, 0.0, None
    corners = []
    for r, f, _ in solids:
        d = np.diff(f, axis=0)
        a = np.unwrap(np.arctan2(d[:, 2], d[:, 0]))
        inside = slice(1, -1) if len(a) > 4 else slice(0, 0)
        if len(a[inside]) > 1:
            v = np.degrees(np.abs(np.diff(a[inside])))
            corners += [(round(float(v[k])), *f[1:-1][k + 1].round(0)[[0, 2]].astype(int).tolist(), r.line.id) for k in np.flatnonzero(v > 25)]
            if v.max() > turnmax:
                turnmax, where = float(v.max()), f[1:-1][int(v.argmax()) + 1].round(0).tolist()
        v = np.abs(d[:, 1]) / np.maximum(np.hypot(d[:, 0], d[:, 2]), 0.3)
        if v.max() > step:
            step, steep = float(v.max()), (f[int(v.argmax())].round(0).tolist(), r.line.id, r.free)
    print(f"strips: sharpest corner {turnmax:.1f} deg at {where}, steepest piece {step * 100:.0f} % at {steep}")
    print(f"  corners over 25 deg (degrees, x, z, line): {len(corners)}", corners[:12])
    over = [g["low"] for g in R.signs if g.get("over")]
    print(f"gantries: {len({(g['line'], g['s']) for g in R.signs if g.get('over')})} with {len(over)} boards, least room under a board {min(over, default=0):.2f} m")
    front = [(r, shapely.LineString(f[:, [0, 2]])) for r, f, _ in solids if len(f) > 1]
    for t in W.squares:  # nothing solid may stand between a rail's front and the road
        for q in np.concatenate([a.reshape(-1, 3) for a in R.soup.col.get(t, [])] or [np.zeros((0, 3))]):
            if on_site(q):
                continue
            for r, g in front:
                if g.distance(shapely.Point(q[0], q[2])) < 1.5 and r.y.min() - 1 < q[1] < r.y.max() + 1.2:
                    c = np.array(g.interpolate(g.project(shapely.Point(q[0], q[2]))).coords[0])
                    k = int(np.hypot(*(r.p - c).T).argmin())
                    if (q[[0, 2]] - c) @ r.n[k] > 0.02 and np.hypot(*(r.p[[0, -1]] - c).T).min() > 1:
                        print(f"  BEFORE THE RAIL of line {r.line.id}: solid {(q[[0, 2]] - c) @ r.n[k]:.2f} m in front at {q.round(1).tolist()}")
    # a car pressed to the edge of the paving meets no rail at a steep angle, and no beginning of one
    steep, blunt, flares = {"own": [], "other": []}, [], 0
    for r in runs:
        if r in R.extra or len(r.p) < 6:
            continue
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(r.p, axis=0).T))])
        g = np.arange(0, s[-1], 1.0)
        q, y = np.stack([np.interp(g, s, r.p[:, c]) for c in (0, 1)], 1), np.interp(g, s, r.y)
        flares += r.free[0] + r.free[1]
        rest = tuple(l.id for l in W.paved if l is not r.line)
        for whose, room in (("own", W.room(q, y, rest)), ("other", W.room(q, y, (r.line.id,)))):
            slope = np.degrees(np.arctan((room[:-4] - room[4:]) / 4))  # closing in, the way the traffic goes
            for u, v in ra.runs_of((slope > 3.3) & (room[4:] < 1.0)):
                k = u + int(slope[u:v].argmax())
                if 6 < r.line.local(q[k + 2:k + 3])[0][0] < r.line.L - 6:
                    steep[whose].append((round(float(slope[k]), 1), *q[k + 2].round().astype(int).tolist(), r.line.id, int(k + 2)))
            if room[0] < 1.0 and (r.free[0] or r.open[0]) and W.square(r.p[0]):
                blunt.append((round(float(room[0]), 2), *r.p[0].round().astype(int).tolist(), r.line.id, whose, "free" if r.free[0] else "at a paving", len(r.p)))
    print(f"rails: {flares} free ends; closing in on their own paving at more than 3.3 deg in {len(steep['own'])} places (degrees, x, z, line, metres from its start)", sorted(steep["own"], reverse=True)[:14])
    print(f"  noses where another road comes in or leaves at more than that: {len(steep['other'])}")
    print(f"  beginning less than 1 m beside a paving: {len(blunt)} (metres, x, z, line, whose paving, why, length)", sorted(blunt)[:14])
    table = R.folder / "structures.json"
    for t in json.loads(table.read_text())["tunnels"] if table.exists() else []:
        l = W.lines[t["line"]]
        for g in t["portals"] if l.fast else []:  # the road before a portal has a rail on both sides
            s = np.arange(g["at"] - 60, g["at"], 1.0) if g["at"] < (t["from"] + t["to"]) / 2 else np.arange(g["at"] + 1, g["at"] + 61, 1.0)
            s = s[(s > 0) & (s < l.L)]
            for sign, side in ((-1, "left"), (1, "right")):
                bare = np.ones(len(s), bool)
                for r in runs:
                    if r.line is l and r.sign == sign:
                        bare &= ~((s >= r.s.min() - 1) & (s <= r.s.max() + 1))
                if bare.any():
                    print(f"  BEFORE A PORTAL of line {l.id} at {g['at']:.0f} m, {side}: {bare.sum()} of {len(s)} m without a rail")
    for p in R.legs:
        k = W.room(np.array([[p[0], p[2]]]), np.array([p[1]]))[0]
        if k < 0.2:
            print(f"  LEG {k:.2f} m from a paving at {[round(p[0], 1), round(p[2], 1)]}")
    # 3. the middle is shut wherever two carriageways lie side by side
    for l in W.paved:
        if l.kind != "main":
            continue
        s = np.arange(5, l.L - 5, 1.0)
        gap, lanes, _ = ra.median(W, l, s)
        g = gap < 25
        have = np.zeros(len(s), bool)
        for r in runs:
            if r.line is l and r.sign < 0:
                have |= (s >= r.s.min() - 2) & (s <= r.s.max() + 2)
        open_ = ra.runs_of(g & ~have)
        right = sum(np.ptp(r.s) for r in runs if r.line is l and r.sign > 0) / l.L
        print(f"  line {l.id} {l.ref}: middle shut on {100 * (g & have).sum() / max(1, g.sum()):.0f} % of {g.sum()} m, open {[(int(s[a]), int(s[b - 1])) for a, b in open_][:6]}; rail on the right {100 * right:.0f} %")
        for a, b in ra.runs_of(g & (lanes < 0.3)):
            print(f"    THE LANES of both carriageways overlap or touch from {s[a]:.0f} to {s[b - 1]:.0f} m, by {-lanes[a:b].min():.1f} m at the worst: no room for a rail")
    print("kilometres:", {k: v for k, v in km.items()}, "| start value invented:", sorted(invented) or "none")
    for s in R.signs:
        if s["what"].startswith(("roadw", "over", "nose", "BROWN", "exit", "1000", "500", "dist", "lane")):
            print(f"  {s['what']}: line {s['line']} at {s['s']:.0f} m, x {s['at'][0]:.0f} z {s['at'][1]:.0f}")
    kinds = defaultdict(int)
    for s in R.signs:
        if W.square(s["at"]):
            kinds[re.sub(r"^(km|beacon|works beacon|exit board|overhead|distances|limit(?= \d)|lane ends|1000 m|500 m|BROWN|nose).*", r"\1", s["what"].replace(" (middle)", ""))] += 1
    print("signs inside the squares:", dict(kinds))
    for w in R.works:
        print(f"  ROADWORKS {w}")
    for g in R.shows:
        if W.square(g["board"][::2]):
            print(f"  display {g['id']} ({g['sure']}): {len(g['lanes'])} lanes, shows {g['limit']}, line {g['line']} {g['from']:.0f} to {g['to']:.0f} m, x {g['board'][0]:.0f} z {g['board'][2]:.0f}")
    print("boards:", sum(s["what"].startswith("km") for s in R.signs), "km,", sum(s["what"].startswith("beacon") for s in R.signs), "beacons;", *R.notes, sep="\n  ")
    print("pictures:", files, "| square: drawn / solid triangles, rail posts, delineators, signs, json bytes")
    for t in W.squares:
        c = R.squares[t]
        print(f"  {t}: {sum(R.soup.triangles(t).values())} / {sum(len(a) for a in R.soup.col.get(t, [])) + sum(6 * (len(g) // 5 - 1) + 4 for g in c['guard'])}, {len(c['rail']) // 4}, {len(c['delin']) // 6}, {len(c['signs'])}, {(out / 'roadside' / (t + '.json')).stat().st_size}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("stretch", type=Path)
    ap.add_argument("--strip", type=Path, required=True)
    ap.add_argument("--km", type=Path, required=True)
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()
    R = Roadside(a)
    R.run(a.out or a.stretch)
    space.main(a.stretch, a.out or a.stretch)
