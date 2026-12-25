#!/bin/sh
# Lays a freshly baked part over a joined world that already holds an older bake of the same squares (for a test, on the rig).
#   over.sh <part> <joined world> <out folder>
set -eu
P=$1; W=$2; O=$3
if [ ! -e "$P/houses/kit" ]; then rm -f "$P/houses/kit"; ln -s "$(cd "$W/houses/kit" && pwd -P)" "$P/houses/kit"; fi
python3 tools/mix_world.py --centre "$P" --around "$W" --out "$O"
node tools/far.mjs --world "$O"
python3 tools/traffic/motorway_lanes.py "$P/alignment.json" --out "$O/motorway-lanes.json"
python3 - "$O/manifest.json" "$P/manifest.json" <<'EOF'
import json, sys
m = json.load(open(sys.argv[1]))
m |= {"motorwayLanes": "motorway-lanes.json", "motorwayBuild": json.load(open(sys.argv[2])).get("motorwayBuild")}
json.dump(m, open(sys.argv[1], "w"), ensure_ascii=False, separators=(",", ":"))
EOF
