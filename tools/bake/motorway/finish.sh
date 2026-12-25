#!/bin/sh
# After the joining: the lanes for the traffic and which commit baked the motorways. finish.sh <joined world> <motorway part>
set -eu
python3 "$(dirname "$0")/../../traffic/motorway_lanes.py" "$2/alignment.json" --out "$1/motorway-lanes.json"
python3 - "$1/manifest.json" "$2" <<'EOF'
import json, sys
m = json.load(open(sys.argv[1]))
m["motorwayBuild"] = json.load(open(sys.argv[2] + "/manifest.json")).get("motorwayBuild")
m["motorwayLanes"] = "motorway-lanes.json"
json.dump(m, open(sys.argv[1], "w"), ensure_ascii=False, separators=(",", ":"))
EOF
