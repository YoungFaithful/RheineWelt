#!/bin/sh
# After the joining: the lanes for the traffic, which commit baked the motorways, and the motorways of the part open for the route finder:
# the survey (tools/far.mjs) takes the wall under a bridge's first metre, or the rail of the bridge above, for one across the road; check.py
# has driven every lane of the part and found no wall and no low place. finish.sh <joined world> <motorway part>
set -eu
python3 - "$1/manifest.json" "$2" <<'EOF'
import json, os, sys
f = sys.argv[1].rsplit("/", 1)[0] + "/far/facts.json"
if os.path.exists(f):
    facts, n = json.load(open(f)), 0
    for t in json.load(open(sys.argv[2] + "/manifest.json"))["tiles"]:
        roads = json.load(open(f"{sys.argv[1].rsplit('/', 1)[0]}/tiles/{t['id']}/data.json"))["roads"]
        for q in facts.get(t["id"], []):
            if roads[q[0]]["class"].startswith("motorway") and (q[2] or (q[3] is not None and q[3] < 4.5)):
                q[2], q[3], n = 0, None, n + 1
    if n:
        json.dump(facts, open(f + ".new", "w"), separators=(",", ":"))
        os.replace(f + ".new", f)
    print(n, "pieces of motorway opened for the route finder")
m = json.load(open(sys.argv[1]))
m["motorwayBuild"] = json.load(open(sys.argv[2] + "/manifest.json")).get("motorwayBuild")
m["motorwayLanes"] = "motorway-lanes.json"
json.dump(m, open(sys.argv[1], "w"), ensure_ascii=False, separators=(",", ":"))
EOF
python3 "$(dirname "$0")/../../traffic/motorway_lanes.py" "$2/alignment.json" --out "$1/motorway-lanes.json"
