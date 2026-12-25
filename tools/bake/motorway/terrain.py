# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""The state's 1 m terrain (Geobasis NRW, dl-de/zero-2-0) for all squares of a list, km² by km².

    uv run tools/bake/motorway/terrain.py <{name: [squares]}.json> <dgm1_tiff.json listing> <folder>
"""
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

squares, listing, out = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), Path(sys.argv[3])
files = {tuple(map(int, f["name"].split("_")[2:4])): f for d in listing["datasets"] for f in d["files"] if f["name"].endswith(".tif")}
km = set()
for t in {t for v in squares.values() for t in v}:
    i, j = map(int, t.split("_"))
    for x in (i * 500 - 110, i * 500 + 610):
        for z in (j * 500 - 110, j * 500 + 610):
            km.add((int((x + 351000) // 1000), int((5669000 - z) // 1000)))


def get(k):
    f = files.get(k)
    if not f:
        return "none"
    p = out / f["name"]
    if p.exists() and p.stat().st_size == int(f["size"]):
        return "here"
    for turn in range(4):
        try:
            q = urllib.request.Request("https://www.opengeodata.nrw.de/produkte/geobasis/hm/dgm1_tiff/dgm1_tiff/" + f["name"], headers={"User-Agent": "open-data-client/1.0"})
            b = urllib.request.urlopen(q, timeout=90).read()
            if len(b) == int(f["size"]):
                p.with_suffix(".part").write_bytes(b)
                p.with_suffix(".part").rename(p)
                time.sleep(0.3)
                return "new"
        except OSError:
            time.sleep(5 * (turn + 1))
    return "failed"


with ThreadPoolExecutor(3) as pool:
    done = list(pool.map(get, sorted(km)))
print({k: done.count(k) for k in set(done)}, "of", len(km), "km²;", round(sum(f.stat().st_size for f in out.glob("*.tif")) / 1e6), "MB in", out)
if "failed" in done:
    sys.exit(1)
