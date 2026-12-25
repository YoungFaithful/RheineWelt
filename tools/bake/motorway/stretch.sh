#!/bin/sh
# One stretch with all layers: ground and carriageways, structures, roadside, merged and checked.
#   stretch.sh <folder with strip.pkl, km.json> <joined world> <out> <corridor.py arguments …>
set -eu
D=$1; W=$2; O=$3; shift 3; M=$(cd "$(dirname "$0")" && pwd)
uv run -q "$M/corridor.py" --strip "$D/strip.pkl" --world "$W" --out "$O" --without structures,roadside "$@"
uv run -q "$M/structures/build.py" "$O" "$D/strip.pkl" > "$O/structures.log" 2>&1 || { echo "STRUCTURES FAILED"; tail -3 "$O/structures.log"; }
python3 -c "import json,sys; print(json.dumps(sorted({t['id'] for f in sys.argv[1:] for t in json.load(open(f + '/manifest.json'))['tiles']})))" "$O" > "$O/squares.json"
uv run -q "$M/structures/power.py" "$D/power.pkl" "$D/strip.pkl" "$O/squares.json" "$D/power_ground.json" "$O" > "$O/power.log" 2>&1 || { echo "POWER FAILED"; tail -3 "$O/power.log"; }
uv run -q "$M/roadside/roadside.py" "$O" --strip "$D/strip.pkl" --km "$D/km.json" > "$O/roadside.log" 2>&1 || { echo "ROADSIDE FAILED"; tail -3 "$O/roadside.log"; }
uv run -q "$M/weeds/weeds.py" "$O" > "$O/weeds.log" 2>&1 || { echo "WEEDS FAILED"; tail -3 "$O/weeds.log"; }
uv run -q "$M/weeds/graffiti.py" "$O" "$D/strip.pkl" > "$O/graffiti.log" 2>&1 || { echo "GRAFFITI FAILED"; tail -3 "$O/graffiti.log"; }
uv run -q "$M/merge.py" "$O"
uv run -q "$M/check.py" "$O" "$W"
