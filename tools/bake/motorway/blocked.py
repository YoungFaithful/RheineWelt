"""Which pieces of motorway and slip road the route finder takes for closed or too low, from the survey of a joined world.

    python3 blocked.py <joined world> [<alignment.json or part> ...]   # with parts: only squares of these parts
"""
import json
import sys
from pathlib import Path

world, parts = Path(sys.argv[1]), sys.argv[2:]
only = {t["id"] for p in parts for t in json.loads((Path(p) / "manifest.json").read_text())["tiles"]}
facts = json.loads((world / "far" / "facts.json").read_text())
n = 0
for t, rows in facts.items():
    if only and t not in only:
        continue
    roads = None
    for k, nth, walled, room, *_ in rows:
        if not walled and (room is None or room >= 4.0):
            continue
        roads = roads or json.loads((world / "tiles" / t / "data.json").read_text())["roads"]
        r = roads[k]
        if not r["class"].startswith("motorway"):
            continue
        i = 2 * int(nth)
        n += 1
        print(t, r["id"], r["class"], "segment", nth, "wall across" if walled else "", f"room {room} m" if room else "", "at", r["line"][i:i + 4])
print(n, "pieces of motorway or slip road closed or too low")
