#!/bin/sh
# The motorway races anew after a bake: solids round the motorways, then the list. sh tools/races/motorway.sh <joined world> <work folder> [options of motorway.mjs]
W=$1; K=$2; shift 2; i=0; mkdir -p "$K"
while :; do
  node --max-old-space-size=5000 tools/races/solids.mjs "$W" "$K" 100000 motorway | tail -2
  node --max-old-space-size=5000 tools/races/solids.mjs "$W" "$K" 0 motorway > "$K/left.txt"
  grep -q "solids: 0 of" "$K/left.txt" && break
  i=$((i + 1)); [ "$i" -ge 6 ] && echo "solids: still not done after 6 rounds" && exit 2
done
exec node --max-old-space-size=5000 tools/races/motorway.mjs "$W" "$K" "$@"
