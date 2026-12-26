# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj"]
# ///
"""Lane arrows before junctions, from the open map: which arrow lies where (src/world/lane-arrows/ paints them).

    uv run tools/traffic/lane_arrows.py <map.osm.pbf> [<out.json>]

Writes regions/de-0211-duesseldorf/content/traffic/lane-arrows.json. The rule:
1. A direction with `turn:lanes` (`:forward`, `:backward`, or `turn` on a one-way street) gets exactly the arrows of the tag, on
   every car street on the ground. `none`, an empty value and `merge_to_…` stay bare; slight, plain and sharp turns are one arrow.
   A tag whose number of values does not fit the lanes is not used.
2. Without a tag: main streets with two or more lanes in the direction, before signals. The arrows follow from the ways out that
   are open to cars there (one-way streets, bus links and turn bans count): one way out = every lane that arrow; else the
   leftmost lane takes the left turn, the kerb lane the right turn, all others go straight on, and every way out has a lane.
3. Rows lie 14 and 34 m before a stop with signals, 12 and 32 m before another junction, measured along the street through all
   its mapped pieces; a street too short for that gets one row in its middle. The game may move a row back off a stop line.
"""
import json
import math
import re
import sys
from collections import defaultdict
from pathlib import Path

LANE = {"motorway": 3.75, "trunk": 3.5, "primary": 3.25, "secondary": 3.25, "tertiary": 3.1}  # as tools/bake/osm_layer.py
WIDTH = {"motorway": 8.0, "trunk": 7.5, "primary": 7.0, "secondary": 7.0, "tertiary": 6.5, "unclassified": 6.0, "residential": 7.0, "living_street": 5.0, "service": 3.5}
MAIN = ("primary", "secondary", "tertiary")
CLOSED = {"no", "private", "psv", "bus", "permit", "emergency", "delivery"}
YES = ("yes", "1", "true")
CREDIT = "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)"
SQUARE = 500
AREA = (-16000, -25000, 8000, 6000)  # x0, z0, x1, z1: the whole city and the motorways round it
SHORT = {"left": "l", "straight": "s", "right": "r"}


def families(value):
    """`left;through` -> {"left", "straight"}; a turn back uses the left arrow, for the game has no other"""
    parts = [p.strip() for p in value.split(";") if not p.strip().startswith("merge")]
    names = {p.split("_")[-1] for p in parts} - {"none", ""}
    return frozenset({"through": "straight", "reverse": "left"}.get(n, n) for n in names) & set(SHORT)


def turned(a, b):
    return (b - a + 180) % 360 - 180


class Way:
    """A street in ONE driving direction."""

    def __init__(self, id, t, nodes, back):
        self.id, self.t, self.back = id, t, back
        self.nodes = nodes[::-1] if back else nodes
        hw = t["highway"]
        self.cls = hw.replace("_link", "")
        self.oneway = t.get("oneway") in YES or t.get("oneway") == "-1" or t.get("junction") in ("roundabout", "circular") or hw.startswith("motorway")
        num = lambda k: int(t[k]) if re.fullmatch(r"\d+", t.get(k, "")) else None
        side = "backward" if back else "forward"
        lanes = num("lanes")
        tag = t.get(f"turn:lanes:{side}")
        if tag is None and self.oneway:
            tag = t.get("turn:lanes")
            if tag is None and "turn" in t:
                tag = "|".join([t["turn"]] * (lanes or 1))
        own = lanes if self.oneway else num(f"lanes:{side}")
        self.n = own or (max(1, lanes // 2) if lanes else 1)
        self.want = None
        if tag is not None:
            v = [families(q) for q in tag.split("|")]
            if own is None or len(v) == own or len(v) == lanes:
                self.want, self.n = v, len(v)
        self.total = self.n if self.oneway else max(lanes or 0, self.n + 1)
        self.ground = t.get("bridge", "no") == "no" and t.get("tunnel", "no") == "no" and t.get("layer", "0") == "0"
        self.open = not any(t.get(k) in CLOSED for k in ("access", "vehicle", "motor_vehicle", "motorcar"))
        m = re.match(r"\d+(\.\d+)?", t.get("width", ""))
        self.width = float(m[0]) if m else lanes * LANE[self.cls] + 0.5 if lanes and self.cls in LANE else WIDTH[self.cls] * (0.65 if hw.endswith("_link") else 1)


class Net:
    def __init__(self, ways, pts, node_tags, bans):
        """ways: (id, tags, node ids); pts: node -> (x, z); node_tags: node -> tags; bans: (from way, via node) -> [(kind, to way)]"""
        self.p, self.tags, self.bans = pts, node_tags, bans
        self.ways, self.out, self.into = [], defaultdict(list), defaultdict(list)
        for id, t, nodes in ways:
            if t.get("highway", "").replace("_link", "") not in WIDTH:
                continue
            rev = t.get("oneway") == "-1"
            for back in (False, True):
                w = Way(id, t, nodes, back)
                if w.oneway and back != rev:
                    continue
                self.ways.append(w)
                for k, n in enumerate(w.nodes[:-1]):
                    self.out[n].append((w, k))
                self.into[w.nodes[-1]].append(w)

    def bearing(self, a, b):
        (ax, az), (bx, bz) = self.p[a], self.p[b]
        return math.degrees(math.atan2(bx - ax, -(bz - az)))

    def dist(self, a, b):
        return math.dist(self.p[a], self.p[b])

    def signal(self, n, way):
        t = self.tags.get(n, {})
        if t.get("traffic_signals:direction", t.get("direction")) == ("forward" if way.back else "backward"):
            return False
        return t.get("highway") == "traffic_signals" or t.get("crossing") == "traffic_signals" or t.get("crossing:signals") == "yes"

    def before(self, w):
        """the piece of the same street that leads into this one, or None"""
        c = [o for o in self.into[w.nodes[0]] if o.id != w.id and o.t.get("name") == w.t.get("name") and abs(turned(self.head(o, -1), self.head(w, 0))) < 40]
        return c[0] if len(c) == 1 else None

    def head(self, w, k):
        return self.bearing(w.nodes[0], w.nodes[1]) if k == 0 else self.bearing(w.nodes[-2], w.nodes[-1])

    def ways_out(self, w, k):
        """kinds of turn open to cars after node k of w, up to 45 m on; empty = no junction there"""
        found, junction = {}, False
        d = 0.0
        came = w.nodes[k - 1] if k else (self.before(w) or w).nodes[-2 if k == 0 and self.before(w) else 0]
        n = w.nodes[k]
        start = self.bearing(came, n) if came != n else self.head(w, 0)
        behind = w  # the way we are on
        trail = [came]
        while d < 45:
            legs = [(o, i) for o, i in self.out[n] if o.nodes[i + 1] != came]
            legs = [(o, i) for o, i in legs if not (o.id == behind.id and o.back != behind.back)]
            if not legs:
                break
            back = next((q for q in reversed(trail) if self.dist(q, n) > 8), trail[0])
            here = self.bearing(back, n) if self.p[back] != self.p[n] else start  # the way itself may bend
            straight = min(legs, key=lambda q: (not q[0].open, abs(turned(here, self.on(*q)))))
            bans = self.bans.get((behind.id, n), [])
            for o, i in legs:
                if o.cls == "service" and o.open:
                    continue  # a yard is no way out
                if (o, i) != straight:
                    junction = True
                if not o.open or any((k.startswith("no_") and to == o.id) or (k.startswith("only_") and to != o.id) for k, to in bans):
                    continue
                a = turned(here, self.on(o, i))
                if abs(a) > 150:
                    continue
                kind = "straight" if (o, i) == straight and abs(a) < 50 else "left" if a < -25 else "right" if a > 25 else "straight"
                found.setdefault(kind, o.id)
            # a street that only comes towards us makes it a junction too
            if len({x for o, i in self.out[n] for x in [o.nodes[i + 1]]} | {o.nodes[-2] for o in self.into[n]}) > 2:
                junction = True
            o, i = straight
            if not o.open or abs(turned(here, self.on(o, i))) > 50:
                break
            d += self.dist(n, o.nodes[i + 1])
            trail.append(n)
            behind, came, n = o, n, o.nodes[i + 1]
            if self.signal(n, o) and d > 25 and junction:
                break
        return set(found) if junction else set()

    def on(self, w, i, far=22):
        """direction in which one gets on along a way: seen over its next metres"""
        a, d = w.nodes[i], 0.0
        for u, v in zip(w.nodes[i:], w.nodes[i + 1:]):
            d += self.dist(u, v)
            if d > far:
                return self.bearing(a, v)
        return self.bearing(a, w.nodes[-1]) if self.p[a] != self.p[w.nodes[-1]] else self.bearing(a, w.nodes[i + 1])

    def guess(self, n, arms):
        """arrows for n lanes from the ways out"""
        if not arms or n < 1:
            return [frozenset()] * n
        if len(arms) == 1:
            return [frozenset(arms)] * n
        lanes = [{"straight"} if "straight" in arms else {"right"} for _ in range(n)]
        if "left" in arms:
            lanes[0] = {"left"}
        if "right" in arms:
            # two lanes: the kerb lane has to serve both, or going straight on would need a lane of its own
            lanes[-1] = {"right"} if n > 2 or "straight" not in arms else {"straight", "right"}
        return [frozenset(q) for q in lanes]

    def stops(self, w):
        """nodes of w with signals for this direction, the first of each group"""
        out, s, last = [], 0.0, -99.0
        for k, n in enumerate(w.nodes):
            if k:
                s += self.dist(w.nodes[k - 1], n)
            if self.signal(n, w):
                if s - last > 25:
                    out.append((k, s))
                last = s
        return out

    def arrows(self, w):
        """[(metres along w, is a signal, arrow of each lane from the left)]"""
        if not w.open and w.want is None or not w.ground:
            return []
        length = sum(self.dist(a, b) for a, b in zip(w.nodes, w.nodes[1:]))
        stops = self.stops(w)
        if w.want is not None:
            if not any(w.want):
                return []
            follow = [o for o, i in self.out[w.nodes[-1]] if i == 0 and o.want == w.want and o.t.get("name") == w.t.get("name") and o.ground]
            at = [(s, True) for k, s in stops]
            if not follow and (not at or length - at[-1][0] > 25):
                near = any(self.signal(o.nodes[1], o) and self.dist(o.nodes[0], o.nodes[1]) < 12 for o, i in self.out[w.nodes[-1]] if i == 0)
                at.append((length, near))
            return [(s, sig, w.want) for s, sig in at]
        if w.cls not in MAIN or w.n < 2:
            return []
        return [(s, True, self.guess(w.n, self.ways_out(w, k))) for k, s in stops]

    def rows(self, w):
        """[(x, z, compass degrees, arrow of each lane)]"""
        out = []
        for stop, sig, lanes in self.arrows(w):
            if not any(lanes):
                continue
            # the street back from the stop, through earlier pieces with as many lanes and no other tag
            pts, s = [self.p[w.nodes[0]]], 0.0
            for a, b in zip(w.nodes, w.nodes[1:]):
                l = self.dist(a, b)
                if s + l >= stop - 1e-6:
                    f = (stop - s) / max(l, 1e-6)
                    pts.append(tuple(self.p[a][i] + (self.p[b][i] - self.p[a][i]) * f for i in (0, 1)))
                    break
                pts.append(self.p[b])
                s += l
            if stop == 0:
                pts = pts[:1]
            o, seen = self.before(w), {w.id}
            total = lambda: sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
            while o and o.id not in seen and total() < 60 and o.ground and o.n == w.n and o.total == w.total and (o.want == w.want or o.want is None):
                pts = [self.p[n] for n in o.nodes[:-1]] + pts
                seen.add(o.id)
                o = self.before(o)
            L = total()
            backs = [q for q in ((14, 34) if sig else (12, 32)) if q <= L - 3]
            if not backs:
                if L < 6 or w.want is None and any(o.want and any(o.want) and o.t.get("name") == w.t.get("name") for o in self.into[w.nodes[0]]):
                    continue  # too short, or a stub right behind a street whose own arrows have just been passed
                backs = [min(L - 3, max(L / 2, 7.0))]
            for q in backs:
                out.append((*along(pts, L - q), lanes))
        return out


def along(pts, s):
    for a, b in zip(pts, pts[1:]):
        l = math.dist(a, b)
        if s <= l:
            break
        s -= l
    f = min(1, s / max(l, 1e-6))
    return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, math.degrees(math.atan2(b[0] - a[0], -(b[1] - a[1]))) % 360


def word(lane):
    return "".join(SHORT[k] for k in SHORT if k in lane)


def plan(net):
    """square -> rows [x, z, compass degrees, width of the street, lanes in all (0 = one-way), arrows of the lanes from the left]"""
    x0, z0, x1, z1 = AREA
    out, near = defaultdict(list), defaultdict(list)
    for w in sorted(net.ways, key=lambda w: (w.want is None, w.id, w.back)):  # the map's own arrows first
        for x, z, deg, lanes in net.rows(w):
            x, z = round(x, 1), round(z, 1)  # the square is that of the place as written
            if not (x0 <= x < x1 and z0 <= z < z1):
                continue
            # one street mapped in pieces, or two streets that part on the same asphalt: one row
            i, j = int(x // 16), int(z // 16)
            others = [q for a in (-1, 0, 1) for b in (-1, 0, 1) for q in near[i + a, j + b] if abs(turned(q[2], deg)) < 60]
            if any(math.dist(q[:2], (x, z)) < 6 or (math.dist(q[:2], (x, z)) < 13 and abs(turned(q[2], math.degrees(math.atan2(x - q[0], q[1] - z))) % 180 - 90) > 75) for q in others):
                continue
            near[i, j].append((x, z, deg))
            out[f"{math.floor(x / SQUARE)}_{math.floor(z / SQUARE)}"].append([x, z, round(deg), round(w.width, 1), 0 if w.oneway else w.total, "|".join(map(word, lanes))])
    return dict(sorted(out.items()))


def read(pbf):
    import osmium
    from pyproj import Transformer
    to = Transformer.from_crs(4326, 25832, always_xy=True)
    lon0, lat0, lon1, lat1 = Transformer.from_crs(25832, 4326, always_xy=True).transform_bounds(351000 + AREA[0] - 300, 5669000 - AREA[3] - 300, 351000 + AREA[2] + 300, 5669000 - AREA[1] + 300)
    ways, loc, tags, bans = [], {}, {}, defaultdict(list)
    for o in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.KeyFilter("highway", "crossing", "restriction")):
        if o.is_node():
            if lon0 < o.location.lon < lon1 and lat0 < o.location.lat < lat1 and ("highway" in o.tags or "crossing" in o.tags):
                tags[o.id] = dict(o.tags)
        elif o.is_way() and o.tags.get("highway", "").replace("_link", "") in WIDTH:
            if any(lon0 < n.lon < lon1 and lat0 < n.lat < lat1 for n in o.nodes if n.location.valid()):
                ways.append((o.id, dict(o.tags), [n.ref for n in o.nodes]))
                loc.update((n.ref, (n.lon, n.lat)) for n in o.nodes)
        elif o.is_relation() and "restriction" in o.tags:
            by = defaultdict(list)
            for m in o.members:
                by[m.role].append(m.ref)
            for f in by["from"]:
                for v in by["via"]:
                    for t in by["to"]:
                        bans[f, v].append((o.tags["restriction"], t))
    ids = list(loc)
    X, Z = to.transform([loc[i][0] for i in ids], [loc[i][1] for i in ids])
    return Net(ways, {i: (x - 351000, 5669000 - z) for i, x, z in zip(ids, X, Z)}, tags, bans)


if __name__ == "__main__":
    out = Path(sys.argv[2] if len(sys.argv) > 2 else "regions/de-0211-duesseldorf/content/traffic/lane-arrows.json")
    squares = plan(read(sys.argv[1]))
    lines = ",\n".join(f'"{k}":{json.dumps(v, separators=(",", ":"))}' for k, v in squares.items())
    out.write_text(f'{{"credit":{json.dumps(CREDIT, ensure_ascii=False)},"area":{json.dumps(AREA)},"squares":{{\n{lines}\n}}}}\n')
    n = [a for v in squares.values() for r in v for a in r[5].split("|") if a]
    print(len(squares), "squares,", sum(map(len, squares.values())), "rows,", len(n), "arrows,", out.stat().st_size, "bytes", {k: n.count(k) for k in sorted(set(n))})
