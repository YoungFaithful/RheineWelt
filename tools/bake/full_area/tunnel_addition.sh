#!/bin/sh
# The whole tunnel addition for a finished city world: headroom (tunnel_room.py), then the plates over the steps at the Stadttor (smooth.py).
#   tools/bake/full_area/tunnel_addition.sh <world> <new folder for the addition>
# The world is only read. Plates need a whole world to measure in: a copy of links stands beside the addition while this runs.
set -e
[ $# -eq 2 ] || { echo "usage: tunnel_addition.sh <world> <new folder for the addition>" >&2; exit 2; }
B=$1 A=$2 H=$(cd "$(dirname "$0")" && pwd) T=-15_-15 W=$2.joined
run() { uv run -q --python 3.12 "$@"; }
[ ! "$W" -ef "$B" ] || { echo "$W is the world to read: nothing written or removed" >&2; exit 1; }
[ ! -e "$W" ] || [ -f "$W/.made-by-tunnel_addition" ] || { echo "$W exists and is not from this script: nothing written or removed. Name another folder for the addition, or remove it by hand first" >&2; exit 1; }
run "$H/tunnel_room.py" --world "$B" --out "$A"
rm -rf "$W" && mkdir -p "$W/bridges" "$W/tiles" && : > "$W/.made-by-tunnel_addition"
for k in $(ls "$B"); do case $k in bridges | tiles) ;; *) ln -s "$B/$k" "$W/$k" ;; esac; done
for k in bridges tiles; do for t in $(ls "$B/$k"); do
  if [ -d "$A/$k/$t" ]; then cp -Rc "$B/$k/$t" "$W/$k/$t" && cp "$A/$k/$t/"* "$W/$k/$t/"; elif [ -f "$A/$k/$t" ]; then cp "$A/$k/$t" "$W/$k/$t"; else ln -s "$B/$k/$t" "$W/$k/$t"; fi
done; done
for i in 0 1 2 3 4 5 6 7; do run "$H/smooth.py" --world "$W" --set tunnels --only $i; done
cp "$W/bridges/$T/bridges.glb" "$A/bridges/$T/" && cp "$W/tiles/$T/buildings_col.bin" "$A/tiles/$T/"
rm "$W/manifest.json"
run "$H/tunnel_room.py" --world "$B" --out "$A" --seal
cp "$A/manifest.json" "$W/manifest.json"
