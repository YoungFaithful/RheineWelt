# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely>=2", "resvg-py", "pillow", "fonttools", "scipy"]
# ///
"""What the open map knows about road signs, for any set of tiles, and the boards with words on them.

    uv run tools/signs/facts.py --pbf $GAME_DATA/city/osm/area.osm.pbf \
        --tiles <world>/manifest.json --out $GAME_DATA/signs/south

Writes signs.json (read by src/world/dressing/sign-facts.ts) and words.webp: town signs at the real
borders of the Stadtteile, direction signs from `destination`, plates of the stops. The placement itself
is done by src/world/dressing/place-signs.ts, together with everything else in the street. Map data
(c) OpenStreetMap contributors, ODbL 1.0. x = E - 351000, z = 5669000 - N.
"""
import argparse, collections, io, json, math, pathlib, re, sys
import numpy as np
import osmium
import resvg_py
import shapely
from fontTools.ttLib import TTFont
from PIL import Image
from pyproj import Transformer
from shapely.geometry import LineString, Point, shape

sys.path.append(str(pathlib.Path(__file__).resolve().parents[1]))
from game_paths import GAME_DATA  # noqa: E402

HERE = pathlib.Path(__file__).parent
FACES = json.loads((HERE / "faces.json").read_text())
ap = argparse.ArgumentParser()
ap.add_argument("--pbf", type=pathlib.Path, required=True)
ap.add_argument("--tiles", type=pathlib.Path, required=True, help="a world's manifest.json")
ap.add_argument("--transit", type=pathlib.Path, default=GAME_DATA / "transit")
ap.add_argument("--out", type=pathlib.Path, required=True)
a = ap.parse_args()
manifest = json.loads(a.tiles.read_text())
SIZE = manifest["tileSize"]
TILES = {t["id"] for t in manifest["tiles"]}
inside = lambda x, z: f"{math.floor(x / SIZE)}_{math.floor(z / SIZE)}" in TILES
tr = Transformer.from_crs(4326, 25832, always_xy=True)
CAR = re.compile(r"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)")


# ---------------------------------------------------------------- sign numbers
RENAMED = {"325.1": "325", "325.2": "326", "330.1": "330", "330.2": "334", "242.1": "242", "242.2": "243", "244.1": "244",
           "209": "209-20", "211": "211-20", "214": "214-20", "220": "220-20", "222": "222-20", "103": "103-20", "625": "625-20",
           "350.1": None, "270.1": None, "270.2": None, "give_way": "205", "stop": "206"}


def key(code):
    """'DE:274[30]' or '274-53' -> name in the atlas; None for what 2005 did not have or the game cannot show."""
    m = re.fullmatch(r"\s*(?:DE:?|de:?|De:?)?\s*([\w.]+(?:-\d+)?)(?:\[([\d.,]+)\]|:(\d+))?.*", code)
    if not m:
        return None
    n, v = m[1], m[2] or m[3]
    if n in RENAMED:
        return RENAMED[n]
    base, _, sub = n.partition("-")
    if base in ("274", "278") and n not in ("274.1", "274.2"):
        v = v or {"53": "30", "55": "50", "56": "60", "57": "70", "58": "80"}.get(sub, sub)
        return f"{base}-{v}" if f"{base}-{v}" in FACES else None
    if n in ("274.1", "274.2"):
        return n if (v or "30") == "30" else None
    return n if n in FACES else base if base in FACES else RENAMED.get(base)


def codes(value):
    return [k for k in (key(c) for c in re.split(r"[;,+]", re.sub(r'"[^"]*"', "", value))) if k]


# ---------------------------------------------------------------- reading
ways, nodes, turns, districts, paths = {}, [], [], [], {}
wkb = osmium.geom.WKBFactory()
to_world = lambda g: shapely.transform(g, lambda c: np.column_stack([np.array(tr.transform(c[:, 0], c[:, 1])[0]) - 351000, 5669000 - np.array(tr.transform(c[:, 0], c[:, 1])[1])]))
restrictions = []
for o in osmium.FileProcessor(str(a.pbf)).with_locations().with_areas(osmium.filter.KeyFilter("boundary")):
    if o.is_node():
        if "traffic_sign" in o.tags:
            e, n = tr.transform(o.lon, o.lat)
            nodes.append((o.id, e - 351000, 5669000 - n, dict(o.tags)))
    elif o.is_way() and "highway" in o.tags:
        t = dict(o.tags)
        car = CAR.match(t["highway"])
        if not car and "traffic_sign" not in t:
            continue
        ll = [(p.lon, p.lat) for p in o.nodes if p.location.valid()]
        if len(ll) < 2:
            continue
        e, n = tr.transform([p[0] for p in ll], [p[1] for p in ll])
        c = np.column_stack([np.array(e) - 351000, 5669000 - np.array(n)])
        w = {"id": f"w{o.id}", "t": t, "c": c, "n": [p.ref for p in o.nodes], "one": t.get("oneway") in ("yes", "1", "true") or t.get("junction") == "roundabout" or t["highway"].startswith("motorway")}
        if t.get("oneway") == "-1":
            w.update(one=True, c=c[::-1], n=w["n"][::-1])
        (ways if car else paths)[w["id"]] = w
    elif o.is_relation() and o.tags.get("type") == "restriction" and o.tags.get("restriction", "").startswith("only_"):
        m = {r.role: (r.type, r.ref) for r in o.members}
        if m.get("via", ("",))[0] == "n" and "from" in m:
            restrictions.append((o.tags["restriction"], f"w{m['from'][1]}", m["via"][1]))
    elif o.is_area() and o.tags.get("boundary") == "administrative" and o.tags.get("admin_level") in ("8", "10"):
        try:
            districts.append((o.tags["admin_level"], o.tags.get("name"), to_world(shapely.from_wkb(wkb.create_multipolygon(o)))))
        except RuntimeError:
            pass
starts, ends = collections.defaultdict(list), collections.defaultdict(list)
for w in ways.values():
    starts[w["n"][0]].append((w, 1)); ends[w["n"][-1]].append((w, 1))
    if not w["one"]:
        starts[w["n"][-1]].append((w, -1)); ends[w["n"][0]].append((w, -1))


def heading(w, k, at_end, reach=12.0):
    """Unit vector of travel over the first or last `reach` metres; k = -1 runs against the line."""
    line = LineString(w["c"] if k > 0 else w["c"][::-1])
    p, q = (line.interpolate(max(0, line.length - reach)), line.interpolate(line.length)) if at_end else (line.interpolate(0), line.interpolate(min(reach, line.length)))
    d = np.array([q.x - p.x, q.y - p.y])
    return d / (np.hypot(*d) or 1)


r1 = lambda v: round(float(v), 1)
r3 = lambda v: round(float(v), 3)
out_nodes = []
index = shapely.STRtree([LineString(w["c"]) for w in ways.values()])
way_list = list(ways.values())
for i, x, z, t in nodes:
    s = codes(t["traffic_sign"])
    if "maxspeed" in t["traffic_sign"] and f"274-{t.get('maxspeed')}" in FACES:
        s.append(f"274-{t['maxspeed']}")
    s = list(dict.fromkeys(s))[:3]
    if not s or not inside(x, z):
        continue
    d, side = None, t.get("traffic_sign:direction") or t.get("direction", "")
    if re.fullmatch(r"\d+(\.\d+)?", side):  # the way the face looks, as a compass bearing
        b = math.radians(float(side)); d = [-math.sin(b), math.cos(b)]
    else:
        w = way_list[int(index.nearest(Point(x, z)))]
        line = LineString(w["c"])
        if line.distance(Point(x, z)) < 14:
            at = line.project(Point(x, z)); p, q = line.interpolate(max(0, at - 3)), line.interpolate(min(line.length, at + 3))
            k = -1 if side == "backward" else 1
            l = math.hypot(q.x - p.x, q.y - p.y) or 1
            d = [k * (q.x - p.x) / l, k * (q.y - p.y) / l]
    if d:
        out_nodes.append({"id": f"n{i}", "x": r1(x), "z": r1(z), "go": [r3(d[0]), r3(d[1])], "signs": s})
ONLY = {"only_right_turn": "209-20", "only_left_turn": "209-10", "only_straight_on": "209-30"}
for kind, frm, via in restrictions:
    w = ways.get(frm)
    if kind not in ONLY or not w or via not in (w["n"][0], w["n"][-1]):
        continue
    k = 1 if w["n"][-1] == via else -1
    if k < 0 and w["one"]:
        continue
    d, p = heading(w, k, True), w["c"][-1 if k > 0 else 0]
    if inside(*p):
        turns.append({"x": r1(p[0]), "z": r1(p[1]), "go": [r3(d[0]), r3(d[1])], "sign": ONLY[kind]})

# ---------------------------------------------------------------- boards with words
FONT = [str(HERE / "fonts" / f) for f in ("D-DIN-Bold.ttf", "D-DINCondensed-Bold.ttf")]
YELLOW, BLUE, WHITE, BLACK, RED = "#f6c100", "#0b4f93", "#f4f4ef", "#16161a", "#bb1a20"
measure = [TTFont(f) for f in FONT]


def width(text, size, narrow):
    f = measure[1 if narrow else 0]
    cmap, hmtx = f.getBestCmap(), f["hmtx"]
    return sum(hmtx[cmap.get(ord(c), ".notdef")][0] for c in text) * size / f["head"].unitsPerEm


def text(x, y, s, t, fill, anchor="start", narrow=True, room=None):
    k = min(1, room / width(t, s, narrow)) if room else 1
    esc = t.replace("&", "&amp;").replace("<", "&lt;")
    fam = "D-DIN Condensed" if narrow else "D-DIN"
    return f'<g transform="translate({x:.1f} {y:.1f}) scale({k:.3f} 1)"><text font-family="{fam}" font-weight="700" font-size="{s}" fill="{fill}" text-anchor="{anchor}">{esc}</text></g>'


cells = {}  # name -> (svg in units of 5 mm, width m, height m)
PX = 200  # units per metre


def cell(name, w, h, body):
    if name not in cells:
        cells[name] = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * PX:.0f}" height="{h * PX:.0f}" viewBox="0 0 {w * PX:.0f} {h * PX:.0f}">{body}</svg>', w, h)
    return name


def plate(w, h, fill, ink, r=9):
    W, H = w * PX, h * PX
    return f'<rect width="{W}" height="{H}" rx="{r + 4}" fill="{fill}"/><rect x="4" y="4" width="{W - 8}" height="{H - 8}" rx="{r}" fill="none" stroke="{ink}" stroke-width="3.2"/>'


def town(city, part):
    lines = text(100, 62 if part else 74, 44, city, BLACK, "middle", False, 176)
    if part:
        lines += text(100, 102, 26, f"Stadtteil {part}", BLACK, "middle", False, 176)
    return cell(f"310:{city}/{part or ''}", 1.0, 0.65, plate(1.0, 0.65, YELLOW, BLACK, 8) + lines)


def town_end(city, next_town):
    b = plate(1.0, 0.65, YELLOW, BLACK, 8) + f'<path d="M4 63H196" stroke="{BLACK}" stroke-width="3"/>' + text(100, 46, 36, next_town, BLACK, "middle", False, 172)
    b += text(100, 109, 36, city, BLACK, "middle", False, 172) + f'<path d="M12 122L188 70" stroke="{RED}" stroke-width="7"/>'
    return cell(f"311:{city}/{next_town}", 1.0, 0.65, b)


ARROW = "M0 -26L17 -3H6V26H-6V-3H-17Z"


def shield(ref, x, y, ink):
    m = re.match(r"([AB]) ?(\d+)", ref)
    if not m:
        return "", 0
    if m[1] == "A":
        w = width(m[2], 26, False) + 22
        return f'<path d="M{x} {y - 9}L{x + 8} {y - 17}H{x + w - 8}L{x + w} {y - 9}V{y + 9}L{x + w - 8} {y + 17}H{x + 8}L{x} {y + 9}Z" fill="{BLUE}" stroke="{WHITE}" stroke-width="2.4"/>' + text(x + w / 2, y + 9, 26, m[2], WHITE, "middle", False), w
    w = width(m[2], 25, False) + 20
    return f'<rect x="{x}" y="{y - 16}" width="{w}" height="32" rx="3" fill="{YELLOW}" stroke="{BLACK}" stroke-width="2.6"/>' + text(x + w / 2, y + 9, 25, m[2], BLACK, "middle", False), w


def colours(t, refs):
    c = (t.get("destination:colour") or "").split(";")[0].lower()
    if t["highway"].startswith("motorway") or any(r.startswith("A") for r in refs) or c in ("blue", "#003399"):
        return BLUE, WHITE
    return (WHITE, BLACK) if c in ("white", "#ffffff") else (YELLOW, BLACK)


def goals(w):
    """Names (at most three) and road numbers a way leads to."""
    t = w["t"]
    names = [re.sub(r"^Düsseldorf-(?=[A-ZÄÖÜ])", "D-", s.strip()) for s in t.get("destination", "").split(";")]
    refs = [r.strip() for r in t.get("destination:ref", "").split(";") if re.match(r"[AB] ?\d+", r.strip())]
    return [n for n in dict.fromkeys(names) if n and n != "none" and len(n) < 30][:3], refs[:2]


def arrow_board(w, side):
    """Pointed board (signs 415, 418, 430, 432); side = -1 left, 1 right."""
    names, refs = goals(w)
    names = names[:2]
    fill, ink = colours(w["t"], refs)
    h = 0.35 if len(names) < 2 else 0.55
    H = h * PX
    marks, x = "", 16
    for r in refs:
        s, d = shield(r, x, H / 2, ink); marks += s; x += d + 7 if d else 0
    length = max([width(n, 38, True) for n in names] or [0])
    W = min(500, x + length + 46)
    pts = f"M4 12Q4 4 12 4H{W - 34}L{W - 4} {H / 2}L{W - 34} {H - 4}H12Q4 {H - 4} 4 {H - 12}Z"
    flip = f'transform="translate({W} 0) scale(-1 1)"' if side < 0 else ""
    b = f'<g {flip}><path d="M0 10Q0 0 10 0H{W - 32}L{W} {H / 2}L{W - 32} {H}H10Q0 {H} 0 {H - 10}Z" fill="{fill}"/><path d="{pts}" fill="none" stroke="{ink}" stroke-width="3"/></g>'
    b += f'<g transform="translate({28 if side < 0 else 0} 0)">{marks}' + "".join(text(x, H / 2 + 13 + (i - (len(names) - 1) / 2) * 44, 38, n, ink, "start", True, W - x - 40) for i, n in enumerate(names)) + "</g>"
    return cell(f"{'430' if fill == BLUE else '432' if fill == WHITE else '418'}:{side}:{'/'.join(refs + names)}", W / PX, h, b)


def table_board(rows, motorway):
    """Advance sign (438, 449): one row per way out, with its arrow. rows = [(angle, way)]."""
    fill, ink = (BLUE, WHITE) if motorway else (YELLOW, BLACK)
    y, body, W = 14.0, "", 0
    label = []
    for ang, w in rows:
        names, refs = goals(w)
        f, i = colours(w["t"], refs)
        n = max(1, len(names)); H = n * 42 + 16
        x, mark = 72, ""
        for r in refs:
            s, d = shield(r, x, y + H / 2, i); mark += s; x += d + 7 if d else 0
        W = max(W, x + max([width(s, 40, True) for s in names] or [0]) + 24)
        body += (f'<rect x="10" y="{y}" width="@W" height="{H}" rx="7" fill="{f}"/>' if f != fill else "") + f'<path transform="translate(38 {y + H / 2}) rotate({ang}) scale(1.05)" d="{ARROW}" fill="{i}"/>' + mark
        body += "".join(text(x, y + 38 + q * 42, 40, s, i, "start", True, 470 - x) for q, s in enumerate(names))
        y += H + 6
        label.append(f"{ang}{'/'.join(refs + names)}")
    W = min(500, max(240, W))
    return cell(f"{'449' if motorway else '438'}:{'|'.join(label)}", W / PX, (y + 8) / PX, plate(W / PX, (y + 8) / PX, fill, ink) + body.replace("@W", f"{W - 20:.0f}"))


boards = []


def board(kind, name, p, d, **more):
    if inside(*p):
        boards.append({"id": f"{kind}:{round(p[0])}_{round(p[1])}_{len(boards)}", "kind": kind, "cell": name, "x": r1(p[0]), "z": r1(p[1]), "go": [r3(d[0]), r3(d[1])], **more})


# direction signs: at each point where ways with goals begin
for n, outs in starts.items():
    outs = [(w, k) for w, k in outs if (k > 0 and "destination" in w["t"] or "destination:ref" in w["t"]) and any(goals(w))]
    ins = [(w, k) for w, k in ends[n] if not any(w is o for o, _ in outs) or w["n"][0] == w["n"][-1]]
    if not outs or not ins:
        continue
    for w, k in ins:
        go = heading(w, k, True)
        rows = []
        for o, ok in outs:
            v = heading(o, ok, False, 30)
            turn = math.degrees(math.atan2(go[0] * v[1] - go[1] * v[0], float(go @ v)))  # positive = to the right (z points south)
            if abs(turn) < 140:
                rows.append((turn, o))
        rows.sort(key=lambda r: abs(r[0]))
        if not rows:
            continue
        straight = [r for r in rows if len(starts[n]) == 1]
        if straight:
            continue  # the same road goes on: its sign stood at the fork before
        p = w["c"][-1 if k > 0 else 0]
        two = len({tuple(goals(o)[0]) for _, o in rows}) > 1
        if two:
            # the table stands before the fork, as far back as this way reaches
            line = LineString(w["c"] if k > 0 else w["c"][::-1])
            at = max(line.length * 0.35, line.length - 90)
            q, q2 = line.interpolate(at), line.interpolate(min(line.length, at + 5))
            l = math.hypot(q2.x - q.x, q2.y - q.y) or 1
            if line.length > 25:
                lanes = int(w["t"].get("lanes", "1").split(";")[0]) if w["t"].get("lanes", "1").split(";")[0].isdigit() else 1
                name = table_board([(0 if abs(t) < 18 else 45 if 0 < t < 50 else -45 if -50 < t < 0 else 90 if t > 0 else -90, o) for t, o in rows[:4]], w["t"]["highway"].startswith("motorway"))
                board("table", name, (q.x, q.y), ((q2.x - q.x) / l, (q2.y - q.y) / l), **({"over": True} if lanes // (1 if w["one"] else 2) >= 2 else {}))
        for turn, o in rows:
            if abs(turn) >= 12:
                v = heading(o, 1, False, 30)
                board("arrow", arrow_board(o, 1 if turn > 0 else -1), p, go, turn=r1(turn))

# town signs: where a road passes from one Stadtteil or town into another
city = next(g for lv, n, g in districts if lv == "8" and n == "Düsseldorf") if any(n == "Düsseldorf" and lv == "8" for lv, n, _ in districts) else None
if city is None:
    raw = json.loads((a.pbf.parent.parent / "boundaries" / "city.json").read_text())["city"]
    city = shapely.transform(shape(raw), lambda c: np.column_stack([c[:, 0] - 351000, 5669000 - c[:, 1]]))
parts = [(n, g) for lv, n, g in districts if lv == "10" and g.representative_point().within(city)]
towns = [(n, g) for lv, n, g in districts if lv == "8" and n != "Düsseldorf"]
shapely.prepare([g for _, g in parts + towns]); shapely.prepare(city)
tree = shapely.STRtree([g for _, g in parts + towns])


def place_of(p):
    for i in tree.query(Point(p)):
        n, g = (parts + towns)[int(i)]
        if g.contains(Point(p)):
            return ("Düsseldorf", n) if int(i) < len(parts) else (n, None)
    return ("Düsseldorf", None) if city.contains(Point(p)) else (None, None)


groups = collections.defaultdict(list)
for w in ways.values():
    if re.match(r"^(primary|secondary|tertiary|unclassified|residential)$", w["t"]["highway"]) and w["t"].get("name"):
        if any(inside(*p) for p in w["c"]):
            groups[w["t"]["name"], w["one"]].append(LineString(w["c"]))
seen = []
for (name, one), lines in groups.items():
    merged = shapely.line_merge(shapely.MultiLineString(lines), directed=one)
    for line in getattr(merged, "geoms", [merged]):
        if line.length < 60:
            continue
        at = np.arange(0, line.length, 5.0)
        where = [place_of(line.interpolate(s).coords[0]) for s in at]
        runs = []
        for i, q in enumerate(where):
            if runs and runs[-1][0] == q:
                runs[-1][2] = i
            else:
                runs.append([q, i, i])
        # a border that follows a road for a while makes short runs: they do not count
        runs = [r for r in runs if (r[2] - r[1] + 1) * 5 >= 60 or r[1] == 0 and r[2] >= 4 or r[2] == len(at) - 1 and r[2] - r[1] >= 4]
        for u, v in zip(runs, runs[1:]):
            s = (at[u[2]] + at[v[1]]) / 2
            p, q = line.interpolate(max(0, s - 4)), line.interpolate(min(line.length, s + 4))
            l = math.hypot(q.x - p.x, q.y - p.y) or 1
            d = ((q.x - p.x) / l, (q.y - p.y) / l)
            for frm, to, sg in ((u[0], v[0], 1), (v[0], u[0], -1))[: 1 if one else 2]:
                if to[0] is None or to == frm or (to[0] == frm[0] and to[1] is None):
                    continue
                g = (d[0] * sg, d[1] * sg)
                m = line.interpolate(s + 6 * sg)
                if any(math.hypot(m.x - x, m.y - z) < 90 and t == to and g[0] * gx + g[1] * gz > 0.3 for x, z, t, gx, gz in seen):
                    continue
                seen.append((m.x, m.y, to, *g))
                more = {"back": town_end(to[0], frm[0])} if frm[0] and frm[0] != to[0] else {}
                board("town", town(*to), (m.x, m.y), g, **more)

# stops: name and the lines of 2005
stops = []
if (a.transit / "stops.json").exists():
    served = collections.defaultdict(set)
    for line in json.loads((a.transit / "lines-2005.json").read_text())["lines"]:
        if line["mode"] in ("bus", "tram"):
            for d in line["directions"]:
                for s in d.get("stops", []):
                    served[s["stop"]].add(line["ref"])
    for s in json.loads((a.transit / "stops.json").read_text())["stops"]:
        refs = sorted(served.get(s["id"], ()))
        if not refs:
            continue
        rows = [refs[i:i + 5] for i in range(0, len(refs), 5)]
        h = 0.16 + 0.08 * len(rows)
        name = cell(f"stop:{s['name']}", 0.6, h, plate(0.6, h, WHITE, BLACK, 4) + text(60, 21, 17, s["name"], BLACK, "middle", True, 106)
                    + "".join(text(60, 40 + 16 * i, 15, "  ".join(r), BLACK, "middle", False, 106) for i, r in enumerate(rows)))
        for p in s["platforms"] or s["stopPositions"]:
            if inside(p["x"], p["z"]):
                stops.append({"x": r1(p["x"]), "z": r1(p["z"]), "cell": name})

# ---------------------------------------------------------------- what the ways say
tag = lambda w, *ks: next((w["t"][k] for k in ks if k in w["t"]), "")
near = lambda w: any(inside(*p) for p in w["c"])
here = [w for w in ways.values() if near(w)]
halt = []
for w in here:
    for side in ("left", "right"):
        v = tag(w, f"parking:{side}:restriction", "parking:both:restriction", f"parking:condition:{side}")
        if v in ("no_stopping", "no_parking"):
            halt.append({"way": w["id"], "side": side, "sign": "283" if v == "no_stopping" else "286"})
signed = {}
for w in [*here, *(p for p in paths.values() if near(p))]:
    s = codes(w["t"].get("traffic_sign", ""))
    s = [c for c in dict.fromkeys(s) if not re.match(r"^(20[56]|27[48]|274\.|30[167]|31|33|35|22[04]|626)", c)][:3]
    if s and not s[0].startswith("10"):
        c = w["c"]
        signed[w["id"]] = {"signs": s, "line": [r1(v) for p in (c[0], c[min(1, len(c) - 1)], c[-2], c[-1]) for v in p], "length": r1(LineString(c).length), "path": w["id"] in paths}
facts = {
    "version": 1, "credit": "© OpenStreetMap contributors, ODbL 1.0", "picture": "words.webp",
    "zone30": [w["id"] for w in here if re.search(r"zone:?30|^(DE:)?30$", tag(w, "maxspeed:type", "source:maxspeed", "zone:maxspeed"))],
    "roundabout": [w["id"] for w in here if w["t"].get("junction") == "roundabout"],
    "bikeBothWays": [w["id"] for w in here if w["t"].get("oneway:bicycle") == "no"],
    "overtaking": [w["id"] for w in here if w["t"].get("overtaking") == "no"],
    "nodes": out_nodes, "turns": turns, "halt": halt, "signed": signed, "boards": boards, "stops": stops,
}

# ---------------------------------------------------------------- the picture: rows filled from the left
PAD = 6
used = {c for b in boards for c in (b["cell"], b.get("back"))} | {s["cell"] for s in stops}
cells = {n: c for n, c in cells.items() if n in used}
scale = 0.75 if sum((w * PX + 12) * (h * PX + 12) for _, w, h in cells.values()) < 2048 * 2048 * 1.4 else 0.45
sized = sorted(((n, svg, w, h, max(8, round(w * PX * scale)), max(8, round(h * PX * scale))) for n, (svg, w, h) in cells.items()), key=lambda c: -c[5])
W, x, y, row, spots = 2048, 0, 0, 0, []
for c in sized:
    if x + c[4] + 2 * PAD > W:
        x, y, row = 0, y + row, 0
    spots.append((c, x + PAD, y + PAD)); x += c[4] + 2 * PAD; row = max(row, c[5] + 2 * PAD)
H = 2 ** math.ceil(math.log2(max(4, y + row)))
sheet = np.zeros((H, W, 4), np.uint8)
for (n, svg, w, h, pw, ph), px, py in spots:
    im = np.array(Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=svg, width=pw * 2, font_files=FONT)))).convert("RGBA").resize((pw, ph), Image.LANCZOS))
    rgb = im[..., :3].copy(); solid = im[..., 3] > 200
    if not solid.all():  # colour runs on under the clear corners, so that smaller levels do not turn dark
        from scipy import ndimage as nd
        idx = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True); rgb = rgb[idx[0], idx[1]]
    pad = lambda q, m: np.pad(q, ((PAD, PAD), (PAD, PAD)) + ((0, 0),) * (q.ndim - 2), mode=m)
    sheet[py - PAD:py + ph + PAD, px - PAD:px + pw + PAD, :3] = pad(rgb, "edge")
    sheet[py - PAD:py + ph + PAD, px - PAD:px + pw + PAD, 3] = pad(im[..., 3], "edge")
facts["cells"] = {n: [r3(w), r3(h), *(round(v, 5) for v in (px / W, py / H, (px + pw) / W, (py + ph) / H))] for (n, _, w, h, pw, ph), px, py in spots}
a.out.mkdir(parents=True, exist_ok=True)
Image.fromarray(sheet).save(a.out / "words.webp", quality=88, exact=True)
(a.out / "signs.json").write_text(json.dumps(facts, ensure_ascii=False, separators=(",", ":")))
print({k: len(v) for k, v in facts.items() if isinstance(v, (list, dict))}, collections.Counter(b["kind"] for b in boards), f"{W} x {H} at {scale}")
