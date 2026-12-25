# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""Marks ramps that stand on a structure of their own as `bridge`, layer 1, so that the game's road network drives on them and not under them.

Without the mark the network keeps the road on the ground and takes the ramp's surface for a wall across. Writes only the changed files,
a manifest and FILES.txt to --out.

  uv run tools/bake/full_area/mark_ramps.py --world DIR --out NEWDIR
"""
import argparse, hashlib, json
from pathlib import Path

RAMPS = [("-14_-15", "w145475955"),  # onto the Rheinkniebruecke from Kavalleriestrasse
         ("-14_-23", "w38354328")]  # onto the Theodor-Heuss-Bruecke from the east
ap = argparse.ArgumentParser()
ap.add_argument("--world", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
a = ap.parse_args()
dump = lambda d: json.dumps(d, ensure_ascii=False, separators=(",", ":"))
man = json.loads((a.world / "manifest.json").read_text())
new = {}
for t, way in RAMPS:
    f = f"tiles/{t}/data.json"
    raw = (a.world / f).read_text()
    doc = json.loads(raw)
    assert dump(doc) == raw, "other spelling of the file"
    r, = [r for r in doc["roads"] if r["id"] == way]
    r["bridge"], r["layer"] = True, 1
    new[f] = dump(doc).encode()
    e = next(x for x in man["tiles"] if x["id"] == t)["files"]
    print(f"tile {t} data.json: {e['data.json']} -> {len(new[f])}, before in the file {len(raw.encode())}")
    e["data.json"] = len(new[f])
new["manifest.json"] = dump(man).encode()
md = lambda b: hashlib.md5(b).hexdigest()
for f, b in new.items():
    (a.out / f).parent.mkdir(parents=True, exist_ok=True)
    (a.out / f).write_bytes(b)
(a.out / "FILES.txt").write_text("file\tbytes\tmd5\tmd5 of the file it replaces\n" + "".join(f"{f}\t{len(b)}\t{md(b)}\t{md((a.world / f).read_bytes())}\n" for f, b in sorted(new.items())))
