#!/usr/bin/env python3
"""Stops of the city's bus lines where the map's place is no place for a bus: moved along their line to the nearest
straight piece where a 12 m bus stands free. A line that no bus can drive to its end stops before. And the stops without a name in the data, all at the main station.

    python3 tools/traffic/stop_places.py [--write]

Run it last, after city_lines.py, north_lines.py and moved_lanes.py made regions/de-0211-duesseldorf/content/traffic/city-lines.json anew; running it
again changes nothing.
"""
import json
import sys
from pathlib import Path

from north_lines import cut, nearest, read, write

FILE = Path(__file__).resolve().parents[2] / "regions/de-0211-duesseldorf/content/traffic/city-lines.json"
# line, destination, stop: where the nose belongs on the line
PLACES = {
    ("784", "Südallee", "Benrath S"): (697.4, -916.0),  # was on the planted slope of the bus station, in a bend
    ("722", "Vennhauser Allee", "Stadthalle"): (-8731.4, -11744.7),  # was between low walls
    ("834", "Theodor-Heuss-Brücke", "Engerstraße"): (-3552.1, -8984.7),  # was against the containers in the bend
}
# line, destination: the last stop a bus can reach, and why
ENDS = {
    ("726", "Maxplatz"): "Landtag / Kniebrücke",  # today's way crosses the promenade behind a low wall
}
# metres of line kept behind it
ON = 40


def main():
    d = json.loads(FILE.read_text())
    left = dict(PLACES)
    for l in d["lines"]:
        end = next((s["s"] for s in l["stops"] if s["name"] == ENDS.get((l["ref"], l["to"]))), None)
        if end is not None and l["stops"][-1]["s"] > end:
            print(f"  {l['ref']} {l['to']}: ends at {ENDS[(l['ref'], l['to'])]}")
            l["stops"] = [s for s in l["stops"] if s["s"] <= end]
            l["steps"] = write(cut(read(l), 0, end + ON))
        for s in l["stops"]:
            if s["name"] == "(no name)":
                s["name"] = "Hauptbahnhof"
                print(f"  {l['ref']} {l['to']}: a stop without a name is Hauptbahnhof")
            at = left.pop((l["ref"], l["to"], s["name"]), None)
            if not at:
                continue
            m, off = nearest(read(l), *at)
            if off > 5:
                sys.exit(f"{l['ref']} {l['to']}: {s['name']} is {off:.0f} m off the line, the line has changed")
            if abs(s["s"] - m) > 1:
                print(f"  {l['ref']} {l['to']}: {s['name']} {s['s']} -> {round(m)} m")
                s["s"] = round(m)
    if left:
        sys.exit(f"not found: {list(left)}")
    if "--write" in sys.argv:
        FILE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))


if __name__ == "__main__":
    main()
