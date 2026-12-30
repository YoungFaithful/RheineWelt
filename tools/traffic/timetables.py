#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium>=4", "pyproj", "numpy", "shapely"]
# ///
"""Departures for the timetable board of every bus and tram stop (src/world/stops/board.ts).

Reads the open timetable data of the transport association (GTFS, monthly, CC BY; see CREDITS.md) and the poles and lines
of stop-signs.json, and writes content/traffic/timetables.json. Only what the sign names gets a timetable;
a pole whose sign names no line gets today's plain-numbered lines of its own platform:

  1. The line still calls at this stop today and goes the same way on: today's departures ("now").
  2. It does not, but it is a line of 2005 whose times were researched (transit_2005.py): that timetable, moved by the driving
     time from the stop it was read at ("2005"). Approximate, and marked so in the file.
  3. Neither: the line gets no times. No other line's times are ever put in its place.

A pole finds its platform by the national stop id of the map (`ref:IFOPT`), else by name and distance. Which way a line goes
is told by the names of the next stops, never by the name of the destination: ends of lines were renamed since 2005.
Times are those of four real days, so that the file can be checked against the source to the minute.
Usage: uv run --script tools/traffic/timetables.py <region folder> <google_transit.zip> <osm.pbf> [--days 20270113,20270115,20270116,20270117]
"""
import argparse
import csv
import io
import json
import math
import re
import sys
import zipfile
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bake"))

STOP_AREA = 250.0  # metres round a pole within which a platform of the same name belongs to its stop
OWN = 60.0  # and within which it can be the pole's own
NEXT = 30.0  # metres to the platform where the sign names no line and the map no id
MOST = 8  # lines on one sheet, as in stop_signs.py
AHEAD = 6  # stops ahead that are compared
METRES_PER_MINUTE = 330.0  # a bus with its halts, 20 km/h; only for the lines of 2005
DAYS = "20270113,20270115,20270116,20270117"  # Wednesday, Friday, Saturday, Sunday of a school week
WEEK = "monday tuesday wednesday thursday friday saturday sunday".split()
OLD_NAMES = {"südallee": "josefkürtenplatz", "oberstufenschulewest": "erichollenhauerstraße"}


def flat(name):
    """One spelling for the names of map and timetable."""
    n = re.sub(r"\s+(Bstg|Bussteig|Steig|Gleis|Gl\.)\b.*$", "", name)
    n = re.sub(r"^(D|HIL|ME|NE|E|RTG|SG|LEV|KR|DU)-\s?", "", n).lower().replace("ß", "ss")
    n = n.replace("g'heim", "gerresheim").replace("btf", "betriebshof")
    n = re.sub(r"str\b\.?", "strasse", n).replace("pl.", "platz").replace("strasse", "straße")
    n = re.sub(r"[^a-z0-9äöü ß/]", " ", n)
    n = re.sub(r"\b(u|s|bf|bahnhof|hbf|hauptbahnhof)\b", lambda m: "hbf" if m[1] in ("hbf", "hauptbahnhof") else "", n)
    n = re.sub(r"[^a-z0-9äöüß]", "", n)
    return OLD_NAMES.get(n, n)


def shown(name):
    """A stop's name as the board letters it."""
    n = re.sub(r"\s+(Bstg|Bussteig|Steig|Gleis|Gl\.)\b.*$", "", name)
    for short, long in (("D-", ""), ("ME-", "Mettmann, "), ("W-", "Wuppertal-"), ("G'heim, ", "Gerresheim, ")):
        n = re.sub(rf"^{short}\s?", long, n)
    n = re.sub(r"\s+", " ", n.replace("Btf", "Betriebshof").replace("(Rhein)", "").replace("(Rheinl)", "").replace(" ,", ",")).strip()
    return re.sub(r"^(\w+),? (?=\1\b)", "", n)


def pack(times):
    """(Minute of the day, mark) to text: hours with the same minutes in one row, `5-8:12,32,52a;9:12`. Hours run on after 24."""
    by = defaultdict(list)
    for t, mark in sorted(set(times)):
        by[t // 60].append(f"{t % 60:02d}{mark}")
    rows = []
    for h, m in sorted(by.items()):
        if rows and rows[-1][1] == h - 1 and rows[-1][2] == m:
            rows[-1][1] = h
        else:
            rows.append([h, h, m])
    return ";".join(f"{a}{f'-{b}' if b > a else ''}:{','.join(m)}" for a, b, m in rows)


def unpack(text):
    out = []
    for row in filter(None, text.split(";")):
        hours, minutes = row.split(":")
        a, _, b = hours.partition("-")
        out += [(h * 60 + int(m[:2]), m[2:]) for h in range(int(a), int(b or a) + 1) for m in minutes.split(",")]
    return out


def clock(t):
    h, m = t.split(":")[:2]
    return int(h) * 60 + int(m)


class Feed:
    """Trips of the four days that touch the area of the poles."""

    def __init__(self, path, days, box, to_world):
        z = zipfile.ZipFile(path)
        read = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))
        self.version = next(read("feed_info.txt"))["feed_version"]
        self.stops = {}
        for r in read("stops.txt"):
            x, y = to_world(float(r["stop_lon"]), float(r["stop_lat"]))
            self.stops[r["stop_id"]] = (r["stop_name"], x, y)
        inside = {i for i, (_, x, y) in self.stops.items() if box[0] < x < box[2] and box[1] < y < box[3]}
        on = defaultdict(set)
        for r in read("calendar.txt"):
            for i, d in enumerate(days):
                if r[WEEK[weekday(d)]] == "1" and r["start_date"] <= d <= r["end_date"]:
                    on[r["service_id"]].add(i)
        for r in read("calendar_dates.txt"):
            if r["date"] in days:
                (on[r["service_id"]].add if r["exception_type"] == "1" else on[r["service_id"]].discard)(days.index(r["date"]))
        line = {r["route_id"]: r["route_short_name"] for r in read("routes.txt") if r["route_type"] in ("0", "1", "3")}
        wanted = {r["trip_id"]: (line[r["route_id"]], on[r["service_id"]]) for r in read("trips.txt") if r["route_id"] in line and on.get(r["service_id"])}
        self.trips, calls, last = [], [], None

        def close():
            if last is not None and any(c[0] in inside for c in calls):
                calls.sort(key=lambda c: c[2])
                self.trips.append((*wanted[last], [c[:2] + c[3:] for c in calls]))

        with z.open("stop_times.txt") as f:
            rows = csv.reader(io.TextIOWrapper(f, "utf-8-sig"))
            head = next(rows)
            trip, dep, stop, seq, pick = (head.index(k) for k in ("trip_id", "departure_time", "stop_id", "stop_sequence", "pickup_type"))
            for r in rows:
                if r[trip] not in wanted:
                    continue
                if r[trip] != last:
                    close()
                    calls, last = [], r[trip]
                calls.append((r[stop], clock(r[dep]), int(r[seq]), r[pick] != "1"))
            close()
        # line -> flat name of the stop -> calls: (platform, minute, days, names ahead, last platform, comes back to where it began)
        self.calls = defaultdict(lambda: defaultdict(list))
        for ref, d, c in self.trips:
            names = [flat(self.stops[s][0]) for s, _, _ in c]
            for i, (s, t, pick) in enumerate(c[:-1]):
                if pick and s in inside and any(n != names[i] for n in names[i + 1:]):  # not the last bay of the stop where it ends
                    self.calls[ref][names[i]].append((s, t, d, names[i + 1:], c[-1][0], names[0] == names[-1]))


def weekday(d):
    import datetime
    return datetime.date(int(d[:4]), int(d[4:6]), int(d[6:])).weekday()


def map_poles(pbf, ids):
    """Place (lon, lat) and national stop id of the map's poles."""
    import osmium
    out = {}
    for n in osmium.FileProcessor(str(pbf), osmium.osm.NODE).with_filter(osmium.filter.KeyFilter("highway", "railway", "public_transport")):
        if f"n{n.id}" in ids:
            out[f"n{n.id}"] = (n.location.lon, n.location.lat, n.tags.get("ref:IFOPT", ""))
    return out


def halts(region):
    """(name, x, z, ref, to, names ahead, metres since each earlier halt) for every halt of the game's lines."""
    for f in ("city-lines", "tram-lines", "rails/lines"):
        for l in json.loads((region / f"content/traffic/{f}.json").read_text())["lines"]:
            if "steps" in l:
                p, x, z = [], 0, 0
                for a, b in zip(l["steps"][::2], l["steps"][1::2]):
                    x, z = x + a, z + b
                    p.append((x / 10, z / 10))
            else:
                p = list(zip(l["line"][::3], l["line"][2::3]))
            for k, s in enumerate(l["stops"]):
                left = s["s"]
                for a, b in zip(p, p[1:]):
                    d = math.dist(a, b)
                    if d > 0 and (left <= d or b is p[-1]):
                        yield {"name": s["name"], "x": a[0] + (b[0] - a[0]) / d * left, "z": a[1] + (b[1] - a[1]) / d * left, "ref": l["ref"], "to": l["to"],
                               "ahead": [flat(q["name"]) for q in l["stops"][k + 1:]], "behind": [flat(q["name"]) for q in l["stops"][:k]], "way": [(q["name"], s["s"] - q["s"]) for q in l["stops"]], "last": k == len(l["stops"]) - 1}
                        break
                    left -= d


def of_2005(ref, to, way):
    """The researched timetable of a line at another stop, moved by the driving time; four days or None."""
    from transit_2005 import LINES, minutes
    out = [set(), set(), set(), set()]
    for line in LINES:
        for d in line["directions"] if line["ref"] == ref else []:
            off = next((m for n, m in way if n == d["at"]), None)
            if d["to"] != to or off is None:
                continue
            if off < 0 and d.get("note", "").startswith("starts at"):
                continue  # these trips begin further on and never pass here
            for i, day in enumerate(("weekday", "weekday", "saturday", "sunday")):
                for row in d["departures"].get(day, []):
                    a, b, step = (minutes(row[0]), minutes(row[-2]), row[-1]) if len(row) == 3 else (minutes(row[0]),) * 2 + (1,)
                    out[i] |= {round(t + off / METRES_PER_MINUTE) for t in range(int(a), int(b) + 1, int(step))}
    return out if any(out) else None


def main():
    a = argparse.ArgumentParser()
    a.add_argument("region", type=Path)
    a.add_argument("feed", type=Path)
    a.add_argument("map", type=Path)
    a.add_argument("--days", default=DAYS)
    a.add_argument("--report", type=Path, help="write one row per pole and line here")
    a = a.parse_args()
    from pyproj import Transformer
    utm = Transformer.from_crs(4326, 25832, always_xy=True)

    def to_world(lon, lat):
        e, n = utm.transform(lon, lat)
        return e - 351000, 5669000 - n

    signs = json.loads((a.region / "content/traffic/stop-signs.json").read_text())["stops"]
    poles = {i: (*to_world(lon, lat), ifopt) for i, (lon, lat, ifopt) in map_poles(a.map, set(signs)).items()}
    for i in signs:
        if i.startswith("stop:"):
            poles[i] = (*map(float, i[5:].split("_")), "")
    xs, zs = [p[0] for p in poles.values()], [p[1] for p in poles.values()]
    feed = Feed(a.feed, a.days.split(","), (min(xs) - 500, min(zs) - 500, max(xs) + 500, max(zs) + 500), to_world)

    at = defaultdict(list)
    for h in halts(a.region):
        at[flat(h["name"]), h["ref"]].append(h)
    platforms = defaultdict(list)
    for s, (name, x, z) in feed.stops.items():
        platforms[flat(name)].append((s, x, z))

    def own_platform(name, x, z, serving):
        near = [(math.hypot(px - x, pz - z), s) for s, px, pz in platforms[name] if s in serving]
        return min(near, default=(1e9, ""))

    def name_in_feed(name, x, z, ifopt):
        """The map misspells a few: the platform with the pole's id, or a very similar name close by, says how the feed writes it."""
        if ifopt in feed.stops:
            return flat(feed.stops[ifopt][0])
        if platforms[flat(name)]:
            return flat(name)
        near = [(SequenceMatcher(None, n, flat(name)).ratio(), n) for n, ps in platforms.items() if any(math.hypot(px - x, pz - z) < OWN for _, px, pz in ps)]
        best = max(near, default=(0, ""))
        return best[1] if best[0] > 0.8 else flat(name)

    times, index, packed, report = [], {}, {}, []
    agree = Counter()
    for i, sign in signs.items():
        if i not in poles:
            report.append((i, sign[0], "", "pole not in the map", ""))
            continue
        x, z, ifopt = poles[i]
        name, called, rows = sign[0], name_in_feed(sign[0], x, z, ifopt), []
        named = list(zip(sign[3::2], sign[4::2]))
        if not named:  # the map says nothing about lines here: today's at the pole's own platform, only plain numbers, as on the signs
            near = min(((math.hypot(px - x, pz - z), s) for s, px, pz in platforms[called]), default=(1e9, ""))
            own = ifopt if ifopt in feed.stops else near[1] if near[0] < NEXT else ""
            named = [(r, "") for r in sorted(feed.calls) if re.fullmatch(r"\d{3}", r) and any(c[0] == own for c in feed.calls[r][called])][:MOST]
        for ref, to in named:
            calls = [c for c in feed.calls[ref][called] if math.hypot(feed.stops[c[0]][1] - x, feed.stops[c[0]][2] - z) < STOP_AREA]
            serving = {c[0] for c in calls}
            d, near = own_platform(called, x, z, serving)
            if ifopt in serving:
                agree["same" if near == ifopt else "other"] += 1
            own = ifopt if ifopt in serving else near if d < OWN else ""
            here = [h for h in at[flat(name), ref] if h["to"] == to and math.hypot(h["x"] - x, h["z"] - z) < STOP_AREA] if to else []
            ahead = {n for h in here for n in h["ahead"][:AHEAD]}
            if ahead:  # the way on decides, whichever bay the line uses today
                good = [c for c in calls if ahead & set(c[3][:AHEAD])]
                if any(c[0] == own for c in good):
                    # at its own platform also what branches off or ends sooner, but not what goes back where the line came from
                    back = {n for h in here for n in h["behind"][-AHEAD:]} - ahead
                    good = [c for c in calls if c[0] == own and (ahead & set(c[3][:AHEAD]) or not back & set(c[3][:AHEAD]))]
            else:
                good = [c for c in calls if c[0] == own]
            if good:
                # trips that end elsewhere carry a letter, explained after the destination: `Holthausen|Am Falder` = "a" to Am Falder
                ends = Counter(shown(feed.stops[c[4]][0]) for c in good)
                order = [e for e, _ in ends.most_common()]
                end = order[0]
                mark = {e: "" if k == 0 else chr(96 + k) for k, e in enumerate(order)}
                day = [pack((c[1], mark[shown(feed.stops[c[4]][0])]) for c in good if k in c[2]) for k in range(4)]
                ring = to and sum(c[5] for c in good) * 2 > len(good)  # a ring says where it goes round, as on the sign
                rows.append((ref, "|".join([to if ring else end, *order[1:]]), "now", day))
                report.append((i, name, ref, "now", f"{end} {sum(ends.values()) - ends[end]}/{sum(ends.values())}"))
                continue
            old = next(filter(None, (of_2005(ref, to, h["way"]) for h in here if not h["last"])), None)
            if old:
                rows.append((ref, to, "2005", [pack((m, "") for m in t) for t in old]))
                report.append((i, name, ref, "2005", to))
            else:
                why = "ends here" if here and all(h["last"] for h in here) else "line calls, but goes another way" if calls else "line does not call here today"
                report.append((i, name, ref, why, to))
        out = []
        for ref, end, kind, day in rows:
            key = tuple(day)
            if key not in index:
                index[key] = len(times)
                times.append(day[:1] + ["=" if day[1] == day[0] else day[1]] + day[2:])
            out += [ref, end, index[key]] if kind == "now" else [ref, end, -1 - index[key]]
        if out:
            packed[i] = out
    head = {"credit": "Timetable data: Verkehrsverbund Rhein-Ruhr AöR, https://www.opendata-oepnv.de, CC BY, shortened and joined to the stops of the map; stops: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
            "feed": feed.version, "days": a.days.split(","),
            "about": "times: Wednesday, Friday ('=' as Wednesday), Saturday, Sunday; `hours:minutes`, hours run on after 24, a letter = ends elsewhere. stops: id of the pole: line, destination and after `|` those of the letters a, b, …, number in times by turns; a negative number n stands for -1-n and is a timetable of 2005 moved by driving time, approximate (tools/traffic/timetables.py)"}
    dump = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    f = a.region / "content/traffic/timetables.json"
    f.write_text(dump(head)[:-1] + ',\n"times":[\n' + ",\n".join(map(dump, times)) + '],\n"stops":{\n' + ",\n".join(f"{dump(k)}:{dump(v)}" for k, v in packed.items()) + "\n}}\n")
    if a.report:
        a.report.write_text("\n".join("\t".join(r) for r in report) + "\n")
    print(Counter(r[3] for r in report), f"{len(packed)} of {len(signs)} poles, {len(times)} timetables, {f.stat().st_size} bytes; platform by distance against the map's id: {dict(agree)}")


if __name__ == "__main__":
    main()
