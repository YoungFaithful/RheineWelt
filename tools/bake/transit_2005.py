# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.1.3", "shapely==2.0.6"]
# ///
"""The line set of 2005, cut out of today's lines.

Reads lines.json (written by transit.py) and writes lines-2005.json beside it: paths and stops of 2005 with the
departures. The facts in the table below come from the timetables named in regions/de-0211-duesseldorf/docs/transit-2005.md; that file
also explains the fields. Every piece is a stretch of one of today's OpenStreetMap routes, from one stop to another;
the script stops with an error when a stop of the table does not exist on that route, and prints how well pieces join.

  uv run -q tools/bake/transit_2005.py --dir $GAME_DATA/transit
"""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point

BAKED = ["0_-2", "1_-2", "0_-1", "1_-1"]
# stops that today's routes have but the line plans of 2005 do not show
NOT_IN_2005 = {"Regerstraße", "Adolf-Klarenbach-Straße"}
# name today -> name on the plans of 2005
OLD_NAME = {"Josef-Kürten-Platz": "Südallee", "Erich-Ollenhauer-Straße": "Oberstufenschule West"}
S, B = "Benrath S", "Düsseldorf-Benrath"

# Per direction: pieces (relation, from stop, to stop; None = the end of the path in the area), the stop the times
# belong to, and the departures there: [first, last, every so many minutes] or [single time].
# "alt" is the other way of the same line. Hours above 24 belong to the night after the day.
NIGHTS = "nights to Sat, Sun and holidays"
LINES = [
    dict(ref="701", mode="tram", service="day and evening", directions=[
        dict(to="D-Rath", pieces=[(5756146, None, None)], at=S, departures=dict(
            weekday=[["4:46", "5:46", 20], ["5:56", "17:56", 10], ["18:06", "18:46", 10], ["18:51"], ["19:02", "20:02", 10], ["20:22", "20:42", 10], ["21:02", "23:02", 20], ["23:26"], ["24:06"], ["24:26"]],
            saturday=[["5:12", "8:12", 20], ["8:27", "9:57", 15], ["10:07", "15:57", 10], ["16:12", "18:42", 15], ["19:02", "23:02", 20], ["23:26", "24:26", 20]],
            sunday=[["4:54", "8:24", 30], ["8:52", "12:52", 20], ["13:12", "18:42", 15], ["19:02", "23:02", 20], ["23:26", "24:26", 20]])),
        dict(to="Benrath Betriebshof", pieces=[(5756145, None, None)], loop=[354702137, 343455692], at=S, rounded=True, departures=dict(
            weekday=[["5:22", "19:42", 10], ["19:55", "24:15", 20]],
            saturday=[["6:00", "8:20", 20], ["8:35", "10:05", 15], ["10:15", "15:55", 10], ["16:10", "19:25", 15], ["19:55", "24:15", 20]],
            sunday=[["6:00", "8:30", 30], ["9:12", "13:32", 20], ["13:52", "19:37", 15], ["19:55", "24:15", 20]]))]),
    dict(ref="S6", mode="train", service="day and night", directions=[
        dict(to="Köln", pieces=[(1988335, None, None)], at=B, departures=dict(
            weekday=[["4:24", "20:24", 20], ["6:54", "9:54", 20], ["15:34", "19:14", 20], ["20:44", "24:44", 30]],
            saturday=[["5:14", "24:44", 30]], sunday=[["5:14", "24:44", 30]], night=[["1:46", "4:46", 60]])),
        dict(to="Essen", pieces=[(1988313, None, None)], at=B, departures=dict(
            weekday=[["3:55"], ["4:56", "20:16", 20], ["7:26", "9:46", 20], ["15:46", "19:06", 20], ["20:46", "24:46", 30]],
            saturday=[["3:55"], ["5:16", "24:16", 30]], sunday=[["3:55"], ["5:46", "24:16", 30]], night=[["1:16", "3:16", 60]]))]),
    dict(ref="RE1", mode="train", service="day and night", directions=[
        dict(to="Hamm", pieces=[(1988246, None, None)], at=B, departures=dict(
            weekday=[["5:14", "24:14", 60], ["18:05"], ["19:09"], ["20:05"]], saturday=[["5:14", "24:14", 60]], sunday=[["5:14", "24:14", 60]], night=[["1:14", "4:14", 60]])),
        dict(to="Aachen", pieces=[(1988243, None, None)], at=B, departures=dict(
            weekday=[["4:46", "24:46", 60], ["8:39"], ["9:39"], ["10:39"]], saturday=[["4:46", "24:46", 60]], sunday=[["4:46", "24:46", 60]]))]),
    dict(ref="RE5", mode="train", service="day and evening", directions=[
        dict(to="Emmerich", pieces=[(1988249, None, None)], at=B, departures=dict(
            weekday=[["5:55", "21:55", 60]], saturday=[["6:55", "21:55", 60]], sunday=[["6:55", "21:55", 60]])),
        dict(to="Koblenz", pieces=[(1988250, None, None)], at=B, departures=dict(
            weekday=[["5:05", "21:05", 60]], saturday=[["6:05", "21:05", 60]], sunday=[["6:05", "21:05", 60]]))]),
    dict(ref="730", mode="bus", service="day and evening", directions=[
        dict(to="Südallee", pieces=[(1342749, None, None)], at=S, rounded=True, note="Monday to Friday daytime only", departures=dict(
            weekday=[["5:46", "6:26", 20], ["6:36"], ["6:57", "18:57", 20], ["19:06"], ["19:16"]])),
        dict(to="Benrath S", pieces=[(1342749, None, S)], at=S, rounded=True, note="ends at Benrath S", departures=dict(
            weekday=[["6:46", "18:46", 20], ["19:26", "20:16", 10], ["20:34", "24:54", 20]],
            saturday=[["5:41", "7:21", 20], ["7:45", "20:00", 15], ["20:34", "24:54", 20]],
            sunday=[["6:12", "9:42", 30], ["9:58", "12:58", 20], ["13:15", "19:30", 15], ["19:54", "24:54", 20]])),
        dict(to="Freiligrathplatz", pieces=[(1342750, None, None)], at=S, rounded=True, note="from Südallee, Monday to Friday daytime only", departures=dict(
            weekday=[["4:48"], ["5:08"], ["5:29"], ["5:49"], ["6:09", "9:09", 20], ["9:29", "13:49", 20], ["14:09", "18:09", 20], ["18:29", "19:29", 20]])),
        dict(to="Freiligrathplatz", pieces=[(1342750, S, None)], at=S, rounded=True, note="starts at Benrath S", departures=dict(
            weekday=[["4:28"], ["5:19"], ["5:39", "18:59", 20], ["19:48", "23:08", 20], ["23:22"], ["23:42"], ["23:56"], ["24:16"]],
            saturday=[["4:54", "6:54", 20], ["7:14", "18:14", 15], ["18:27", "23:07", 20], ["23:22"], ["23:42"], ["23:56"], ["24:16"]],
            sunday=[["5:17", "8:47", 30], ["9:07", "12:27", 20], ["12:47", "18:17", 15], ["18:28", "23:08", 20], ["23:22"], ["23:42"], ["23:56"], ["24:16"]]))]),
    dict(ref="784", mode="bus", service="day and evening", directions=[
        dict(to="Wuppertal-Vohwinkel", pieces=[(6421366, None, None)], at=S, note="starts at Benrath S", departures=dict(
            weekday=[["4:19"], ["4:49"], ["5:09", "19:29", 20]])),
        dict(to="Wuppertal-Vohwinkel", pieces=[(1342750, None, S), (6421366, S, None)], at=S, note="from Südallee in the evening and at weekends", departures=dict(
            weekday=[["19:48", "21:28", 20], ["21:58", "24:28", 30]], saturday=[["4:58", "24:28", 30]], sunday=[["6:28", "24:28", 30]])),
        dict(to="Benrath S", pieces=[(6421367, None, None)], at=S, note="ends at Benrath S", departures=dict(
            weekday=[["5:12", "19:12", 20]])),
        dict(to="Südallee", pieces=[(6421367, None, S), (32059, S, "Orangerie"), (1342749, "Orangerie", None)], at=S, note="to Südallee in the evening and at weekends", departures=dict(
            weekday=[["19:32"], ["19:52"], ["20:12"], ["20:25"], ["20:47"], ["21:05"], ["21:26", "24:56", 30]], saturday=[["5:27", "6:27", 30], ["7:02", "15:02", 30], ["15:27", "24:57", 30]], sunday=[["6:27", "24:27", 30]]))]),
    dict(ref="778", mode="bus", service="day and evening", ring=True, directions=[
        dict(to="Garath S Ostseite, Westseite, Benrath S", pieces=[(32057, None, None)], at=S, rounded=True, departures=dict(
            weekday=[["4:49"], ["5:09"], ["5:29", "19:09", 10], ["19:29", "20:49", 20], ["20:55", "23:25", 30], ["24:08"]],
            saturday=[["5:24", "6:54", 30], ["7:24", "14:54", 15], ["15:25", "23:25", 30], ["24:08"]], sunday=[["5:55", "23:25", 30], ["24:08"]]))]),
    dict(ref="779", mode="bus", service="day and evening", ring=True, directions=[
        dict(to="Garath S Westseite, Ostseite, Benrath S", pieces=[(32059, None, None)], at=S, departures=dict(
            weekday=[["4:47", "5:47", 20], ["5:57", "8:37", 10], ["8:57", "12:37", 20], ["12:47", "19:17", 10], ["19:37", "21:17", 20], ["21:47", "23:47", 30], ["24:47"]],
            saturday=[["4:49", "7:19", 30], ["7:46", "14:46", 15], ["15:19", "23:49", 30], ["24:49"]], sunday=[["5:49", "23:49", 30], ["24:49"]]))]),
    dict(ref="788", mode="bus", service="day", directions=[
        dict(to="Monheim", pieces=[(1401178, None, None)], at=S, departures=dict(
            weekday=[["4:22"], ["4:52"], ["5:33", "7:53", 20], ["8:20", "12:50", 30], ["13:13", "16:53", 20], ["17:20", "20:20", 30], ["21:25"]],
            saturday=[["5:52", "18:52", 30]], sunday=[["11:22", "18:52", 30]])),
        dict(to="Paulsmühlenstraße", pieces=[(1401177, None, None)], at=S, rounded=True, note="Saturday and Sunday not read off, set like the other direction", departures=dict(
            weekday=[["5:06"], ["5:36"], ["6:06"], ["6:29", "9:09", 20], ["9:36", "14:06", 30], ["14:29", "18:09", 20], ["18:36", "20:06", 30]],
            saturday=[["6:06", "19:06", 30]], sunday=[["11:36", "19:06", 30]]))]),
    dict(ref="789", mode="bus", service="day and evening", directions=[
        dict(to="Monheim", pieces=[(1721545, None, None)], at=S, note="from Holthausen", departures=dict(
            weekday=[["4:23", "5:23", 20], ["5:40", "19:00", 20], ["19:22", "20:42", 20], ["20:52"], ["21:12", "24:12", 30], ["24:42"]],
            saturday=[["4:40", "7:10", 30], ["7:25"], ["7:40", "14:40", 30], ["15:10"], ["15:42", "17:12", 30], ["17:43", "19:43", 30], ["20:12", "24:12", 30], ["24:42"]],
            sunday=[["4:41"], ["5:41"], ["6:42", "24:12", 30], ["24:42"]])),
        dict(to="Holthausen", pieces=[(1721549, None, None)], at=S, note="one trip an hour of the daytime goes on to Am Falder; the extra trips of the rush hour from Garath are left out", departures=dict(
            weekday=[["4:56", "6:16", 20], ["6:39", "19:39", 20], ["19:56", "20:36", 20], ["20:46"], ["21:16", "24:16", 30], ["25:16"]],
            saturday=[["5:19", "15:19", 30], ["15:46", "24:46", 30]], sunday=[["5:46", "24:46", 30]]))]),
    dict(ref="785", mode="bus", service="day and evening", directions=[
        dict(to="Langenfeld", pieces=[(1235899, None, None)], at="Reisholz S", rounded=True, departures=dict(
            weekday=[["4:27", "6:07", 20], ["6:18", "6:58", 20], ["7:16", "11:56", 20], ["12:15", "15:55", 20], ["16:10", "16:55", 15], ["17:07", "18:37", 10], ["18:52", "20:37", 15], ["20:54", "24:54", 30]],
            saturday=[["5:20", "8:20", 30], ["8:45", "10:05", 20], ["10:26", "16:46", 20], ["17:16", "18:46", 30], ["19:23", "24:53", 30]], sunday=[["6:53", "10:53", 30], ["11:21", "19:21", 30], ["19:53", "24:23", 30]])),
        dict(to="Jan-Wellem-Platz", pieces=[(1235903, None, None)], at="Reisholz S", rounded=True, departures=dict(
            weekday=[["5:14"], ["5:38"], ["5:58", "8:43", 15], ["9:04", "13:24", 20], ["13:44", "16:44", 20], ["16:59", "20:44", 15], ["21:11", "22:11", 30], ["22:39", "23:39", 30], ["24:13"], ["24:43"]],
            saturday=[["5:39", "7:09", 30], ["7:43", "15:43", 20], ["16:13", "19:43", 30], ["20:05"], ["20:35"], ["21:11", "24:41", 30]], sunday=[["7:11", "24:41", 30]]))]),
    dict(ref="835", mode="bus", service="day", directions=[
        dict(to="In der Steele", pieces=[(32010, None, None)], at="In der Steele", arrivals=True, departures=dict(
            weekday=[["5:41"], ["6:16"], ["6:36"], ["6:54", "9:34", 20], ["9:54", "18:54", 20], ["19:14"], ["19:34"]])),
        dict(to="Bilk", pieces=[(1396178, None, None)], at="In der Steele", departures=dict(
            weekday=[["4:21"], ["6:07"], ["6:27", "19:27", 20], ["19:39"]]))]),
    dict(ref="815", mode="bus", service="night", directions=[
        dict(to="Benrath Betriebshof", pieces=[(2421612, None, None)], at=S, departures=dict(
            weekday=[["4:25"], ["25:06"], ["26:25"]], saturday=[["5:27"], ["25:06"]], sunday=[["4:45"], ["5:47"], ["25:06"], ["26:25"]])),
        dict(to="Lierenfeld", pieces=[(2421611, None, None)], at=S, departures=dict(
            weekday=[["3:27"], ["24:13"], ["25:30"]], saturday=[["4:36"], ["24:13"], ["25:30"]], sunday=[["3:47"], ["4:56"], ["24:13"], ["25:30"]]))]),
    dict(ref="817", mode="bus", service="night", directions=[
        dict(to="Benrath Betriebshof", pieces=[(2639986, None, None)], at=S, note="the trips after 2 o'clock went on through Garath and back to Benrath; that loop is not in the path", departures=dict(
            weekday=[["4:23"], ["25:24"], ["26:18"], ["26:28"]], saturday=[["4:23"], ["5:39"], ["25:24"], ["26:18"]], sunday=[["4:43"], ["5:59"], ["25:24"], ["26:28"]])),
        dict(to="Heinrich-Heine-Allee", pieces=[(2639985, None, None)], at=S, note="the first trip came from Garath; that part is not in the path", departures=dict(
            weekday=[["3:29"], ["4:49"], ["24:16"], ["25:16"]], saturday=[["3:29"], ["4:50"], ["24:16"], ["25:16"]], sunday=[["3:49"], ["5:10"], ["24:16"], ["25:16"]]))]),
]


def minutes(t):
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def nearest_pair(ra, rb, name, end=None):
    """Which call at a stop to change routes at: some routes stop twice at Benrath S (arrival and departure bay)."""
    at = lambda r, q: LineString(np.array(r["runs"][q["run"]]["line"]).reshape(-1, 2)).interpolate(q["s"])
    pairs = [(at(ra, p).distance(at(rb, q)), i, j) for i, p in enumerate(ra["stops"]) if p["name"] == name for j, q in enumerate(rb["stops"][:end]) if q["name"] == name]
    return min(pairs)[1:]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", type=Path, required=True)
    a = ap.parse_args()
    src = json.loads((a.dir / "lines.json").read_text())
    routes = {d["relation"]: d for ln in src["lines"] for d in ln["directions"]}
    ways = {t["way"]: t["line"] for t in json.loads((a.dir / "tracks.json").read_text())["tracks"]}
    out, bad = [], []
    for ln in LINES:
        dirs = []
        for d in ln["directions"]:
            stops, runs, used, base = [], [], [], 0.0
            for n_piece, (rel, frm, to) in enumerate(d["pieces"]):
                r = routes[rel]
                names = [q["name"] for q in r["stops"]]
                for n in (frm, to):
                    if n and n not in names:
                        raise SystemExit(f"{ln['ref']}: no stop {n} on relation {rel}: {names}")
                i = names.index(frm) if frm else 0
                j = len(names) - 1 - names[::-1].index(to) if to else len(names) - 1
                if to and to != S:
                    j = names.index(to)
                if frm and n_piece:
                    i = nearest_pair(routes[d["pieces"][n_piece - 1][0]], r, frm, j)[1]
                if to and n_piece + 1 < len(d["pieces"]):
                    j = nearest_pair(r, routes[d["pieces"][n_piece + 1][0]], to,
                                     [q["name"] for q in routes[d["pieces"][n_piece + 1][0]]["stops"]].index(d["pieces"][n_piece + 1][2]) if d["pieces"][n_piece + 1][2] else None)[0]
                for k, run in enumerate(r["runs"]):
                    g = LineString(np.array(run["line"]).reshape(-1, 2))
                    a0 = r["stops"][i]["s"] if frm and r["stops"][i]["run"] == k else 0.0
                    a1 = r["stops"][j]["s"] if to and r["stops"][j]["run"] == k else g.length
                    keep = [(a0, g.interpolate(a0))] + [(q, Point(c)) for q, c in zip(np.concatenate([[0], np.cumsum(np.hypot(*np.diff(np.array(g.coords), axis=0).T))]), g.coords) if a0 < q < a1] + [(a1, g.interpolate(a1))]
                    line = [(round(p.x, 1), round(p.y, 1)) for _, p in keep]
                    join = math.dist(runs[-1][-1], line[0]) if runs and k == 0 and frm else None
                    if join is not None:
                        if join > 30:
                            bad.append(f"{ln['ref']} to {d['to']}: pieces are {join:.0f} m apart at {frm}")
                        off = LineString(runs[-1]).length + join
                        runs[-1] += line
                        n = len(runs) - 1
                    else:
                        off, n = 0.0, len(runs)
                        runs.append(line)
                    for q in r["stops"][i:j + 1]:
                        if q["run"] != k or q["name"] in NOT_IN_2005 or (stops and stops[-1]["name"] == q["name"] and join is not None):
                            continue
                        stops.append({"stop": q["stop"], "name": q["name"], **({"name2005": OLD_NAME[q["name"]]} if q["name"] in OLD_NAME else {}),
                                      "run": n, "s": round(q["s"] - a0 + off, 1), "side": q.get("side"), "platform": q.get("platform")})
                used.append({"relation": rel, "from": frm, "to": to})
            if d["at"] not in [q["name"] for q in stops]:
                raise SystemExit(f"{ln['ref']}: times are for {d['at']}, which is not a stop of the path")
            for day, w in d["departures"].items():
                for x in w:
                    if len(x) == 3 and (minutes(x[1]) - minutes(x[0])) % x[2]:
                        bad.append(f"{ln['ref']} to {d['to']}, {day}: {x} does not come out even")
            for k, run in enumerate(runs):
                pos = [q["s"] for q in stops if q["run"] == k]
                if any(q < p - 0.5 for p, q in zip(pos, pos[1:])):
                    bad.append(f"{ln['ref']} to {d['to']}: stops out of order")
            tiles = sorted({t for run in runs for t in BAKED if LineString(run).intersects(Point((int(t.split('_')[0]) + .5) * 500, (int(t.split('_')[1]) + .5) * 500).buffer(250, cap_style="square"))})
            # the turning loop after the last stop: from the end of this path to the start of the way back
            loop = []
            for w in d.get("loop", []):
                pts = list(zip(ways[w][::2], ways[w][1::2]))
                if math.dist(loop[-1] if loop else runs[-1][-1], pts[0]) > 20:
                    bad.append(f"{ln['ref']}: way {w} of the loop does not follow on")
                loop += pts
            dirs.append({"to": d["to"], **({"loop": [c for p in loop for c in p]} if loop else {}), **({"note": d["note"]} if "note" in d else {}), "timesAt": d["at"], "timesAre": "arrivals" if d.get("arrivals") else "departures",
                         "timesRounded": bool(d.get("rounded")), "departures": d["departures"], "bakedTiles": tiles, "stops": stops,
                         "runs": [{"length": round(LineString(run).length, 1), "line": [c for p in run for c in p]} for run in runs], "fromRelations": used})
        out.append({"ref": ln["ref"], "mode": ln["mode"], "service": ln["service"], "ring": ln.get("ring", False), "directions": dirs})
    head = {k: src[k] for k in ("credit", "frame") if k in src}
    (a.dir / "lines-2005.json").write_text(json.dumps({**head, "note": "Paths are today's streets and tracks. 'night' is " + NIGHTS + ". Hours above 24 are after midnight.", "lines": out}, ensure_ascii=False, separators=(",", ":")))
    for ln in out:
        for d in ln["directions"]:
            print(f"{ln['ref']:>4} to {d['to'][:40]:40} {len(d['stops']):3} stops {sum(r['length'] for r in d['runs']) / 1000:5.1f} km  {' '.join(d['bakedTiles'])}")
    print("problems:", bad or "none")


if __name__ == "__main__":
    main()
