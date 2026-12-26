#!/bin/sh
# The whole world with the motorways: a folder of links, built beside the old one and then put in its place.
#   CITY=… SOUTH=… CENTRE=… tools/bake/motorway/join.sh <motorway part> <out folder> [city copy]
# CITY (or the third argument), SOUTH, CENTRE: the folders of the base worlds. CODE: the commit of this code where it lies without git.
set -eu
[ $# -ge 2 ] || { echo "usage: join.sh <motorway part> <out folder> [city copy]" >&2; exit 2; }
P=$1; O=$2; C=${3:-${CITY:?the folder of the city copy, here or as third argument}}; : "${SOUTH:?the folder of the southern districts}" "${CENTRE:?the folder of the four centre tiles}"
for w in "$P" "$C" "$SOUTH" "$CENTRE"; do [ ! "$O" -ef "$w" ] || { echo "$O is an input too: nothing written or removed" >&2; exit 1; }; done
for d in "$O" "$O.new" "$O.a" "$O.b" "$O.old"; do  # all of them are deleted below: only what mix_world.py made
  [ ! -e "$d" ] || [ -f "$d/.made-by-mix_world" ] || { echo "$d exists and carries no mark of mix_world.py: nothing written or removed. Name another folder, or remove it by hand first" >&2; exit 1; }
done
b=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('motorwayBuild') or '')" "$P/manifest.json")
[ -n "$b" ] && if [ -n "${CODE:-}" ]; then [ "$b" = "$CODE" ]; else git merge-base --is-ancestor "$b" HEAD; fi || { echo "part was baked by '${b:-unknown}', which this code does not contain: not joined"; exit 1; }
free=$(df -Pk "$(dirname "$O")" | awk 'NR==2 {print int($4 / 1048576)}')
[ "$free" -ge 7 ] || { echo "only $free GB free: not joined"; exit 1; }
rm -rf "$O.new" "$O.a" "$O.b"
trap 'rm -rf "$O.new" "$O.a" "$O.b"' EXIT  # nothing stays behind, also after a fault
python3 tools/mix_world.py --centre "$C" --around "$P" --out "$O.a"
python3 tools/mix_world.py --centre "$SOUTH" --around "$O.a" --out "$O.b"
python3 tools/mix_world.py --centre "$CENTRE" --around "$O.b" --out "$O.new"
if [ -L "$O.new/overview" ]; then d=$(readlink "$O.new/overview"); case $d in */"$(basename "$O")".[ab]/overview) rm "$O.new/overview"; mv "$d" "$O.new/overview" ;; esac; fi  # out of the folder that goes away, never out of an input
node tools/far.mjs --world "$O.new"
sh "$(dirname "$0")/finish.sh" "$O.new" "$P"
[ -z "$(find -L "$O.new" -type l)" ] || { echo "dead links in $O.new"; exit 1; }
rm -rf "$O.a" "$O.b" "$O.old"
[ ! -e "$O" ] || mv "$O" "$O.old"
mv "$O.new" "$O"; rm -rf "$O.old"
