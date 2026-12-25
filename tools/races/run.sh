#!/bin/sh
# Race-course candidates for the whole built area, one command:
#   tools/races/run.sh <work folder> <world> <world> [...]     worlds from the inside out: centre, south, ring 1, ring 2 ...
# Joins them with links (tools/mix_world.py, outer pair first), plans what stands in the streets, finds and checks the
# courses, writes content/races/candidates.json of the region and <work>/courses.png, and says what changed against the list before.
set -e
WORK=$1; shift
cd "$(dirname "$0")/../.."
eval "$(node tools/paths.mjs --sh)"
SLOT=$GAME_DATA/tools/heavy-slot.sh; [ -x "$SLOT" ] || SLOT=
mkdir -p "$WORK"
IN=""; OUTER=""
for w in "$@"; do IN="$w $IN"; done   # outermost first
n=0
for w in $IN; do
  if [ -z "$OUTER" ]; then OUTER=$w; continue; fi
  n=$((n + 1))
  uv run -q --python 3.12 tools/mix_world.py --centre "$w" --around "$OUTER" --out "$WORK/join$n"
  OUTER="$WORK/join$n"
done
$SLOT node tools/races/solids.mjs "$OUTER" "$WORK"
$SLOT node tools/races/make.mjs "$OUTER" "$WORK"
uv run -q --python 3.12 tools/races/picture.py "$WORK/report.json" "$WORK/courses.png"
