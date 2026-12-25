# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = []
# ///
"""Where the special delivery never leads: schools, day nurseries, playgrounds, youth and community centres.

    uv run --script tools/jobs/avoid.py --pois $GAME_DATA/city/map/pois.json --out regions/de-0211-duesseldorf/content/jobs/avoid.json
"""
import argparse
import json
from pathlib import Path

CATEGORIES = {"school", "kindergarten", "playground"}
TYPES = {"community_centre", "social_centre", "library", "ice_rink"}
WORDS = ("schul", "gymnasium", "jugend", "kinder", "kita", "spielplatz")

a = argparse.ArgumentParser()
a.add_argument("--pois", required=True)
a.add_argument("--out", required=True)
o = a.parse_args()
data = json.loads(Path(o.pois).read_text())
pois = data if isinstance(data, list) else data["pois"]
those = [p for p in pois if p["category"] in CATEGORIES or p["type"] in TYPES or any(w in (p.get("name") or "").lower() for w in WORDS)]
flat = [round(v) for p in those for v in (p["x"], p["z"])]
Path(o.out).write_text(json.dumps({"credit": "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)", "xz": flat}, ensure_ascii=False, separators=(",", ":")) + "\n")
print(len(those), "places")
