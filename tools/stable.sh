#!/bin/sh
# The maintainers' build: one tagged state with the world as it is baked right now, into .stable/dist, which a
# preview server on port 5173 serves. Work in progress never reaches that port.
#   FULL_WORLD=<folder> CITY_WORLD=<folder> tools/stable.sh <tag>      (the server: tools/stable.sh serve)
# It is not for publishing: VITE_NAMES=real shows real shop and car names as plain lettering. A build meant for
# PUBLISHING leaves it out (the default is invented names) and has no live radio.
#
# World folders, each from the environment or else from a line in ~/.config/rheinewelt/paths.env. Without them nothing is built:
#   FULL_WORLD   the larger world around the centre public/world leads to; none = the centre alone
#   CITY_WORLD   the rest of the city around that; none = leave it out. FULL_WORLD=none leaves it out too
# Optional, from the environment only:
#   STABLE_DIR     where to build (default .stable): a copy to try beside the usual one, served on a port of its own
#   SIGNS_PBF      map cut for the road signs (default $GAME_DATA/city/osm/area.osm.pbf; GAME_DATA: node tools/paths.mjs)
#   MOTORWAY_PART  the motorway part that was joined into CITY_WORLD (default $GAME_DATA/motorways/pilot-package)
#   FAR=make       makes the survey for loading by distance anew
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
S=${STABLE_DIR:-$ROOT/.stable}
if [ "$1" = serve ]; then
  # from the repository root: .stable/src is replaced with every build
  cd "$ROOT" && exec node_modules/.bin/vite preview --outDir "$S/dist" --host 127.0.0.1 --port 5173 --strictPort
fi
TAG=${1:?tag}
PATHS_ENV=$HOME/.config/rheinewelt/paths.env
world_setting() { # what $1 is set to: in the environment, else in paths.env
  eval "v=\${$1:-}"
  [ -n "$v" ] || [ ! -f "$PATHS_ENV" ] || v=$(. "$PATHS_ENV" >/dev/null 2>&1; eval "echo \"\${$1:-}\"") || v=
  echo "$v"
}
FULL=$(world_setting FULL_WORLD)
CITY=$(world_setting CITY_WORLD)
check_world() { # name, value: stops before anything is removed or built
  [ -n "$2" ] || { echo "$1 is not set: nothing built. Give the folder of that world in the environment or in $PATHS_ENV, or $1=none to leave it out" >&2; exit 1; }
  [ "$2" = none ] || [ -f "$2/manifest.json" ] || { echo "$1=$2 has no manifest.json: nothing built" >&2; exit 1; }
}
check_world FULL_WORLD "$FULL"
check_world CITY_WORLD "$CITY"
eval "$(cd "$ROOT" && node tools/paths.mjs --sh 2>/dev/null | grep '^GAME_DATA=')"
GAME_DATA=${GAME_DATA:-$ROOT/data}
rm -rf "$S/src.new" "$S/dist.new"
mkdir -p "$S/src.new"
git -C "$ROOT" archive "$TAG" | tar -x -C "$S/src.new"
ln -s "$ROOT/node_modules" "$S/src.new/node_modules"
# the world as files, not as a link: the copy must not change when the world is baked anew
rsync -aL "$ROOT/public/world/" "$S/src.new/public/world/"
# the far view as files: a link inside that folder which points back at the folder sends the
# build round in circles; rsync leaves such a link out
if [ -L "$S/src.new/public/overview" ]; then
  O=$(readlink "$S/src.new/public/overview"); rm "$S/src.new/public/overview"
  rsync -aL "$O/" "$S/src.new/public/overview/" 2>/dev/null
fi
# far view and sounds are no longer links in git: they come from this checkout's own links, as files. A tag from
# before that still brings its links and keeps them (copying over a link would write into the folder behind it)
[ -e "$S/src.new/public/overview" ] || [ ! -d "$ROOT/public/overview" ] || rsync -aL "$ROOT/public/overview/" "$S/src.new/public/overview/"
[ -e "$S/src.new/public/overview" ] || echo "WARNING: no public/overview in this checkout - this build has no far view of the city"
mkdir -p "$S/src.new/public/audio"
[ -e "$S/src.new/public/audio/world" ] || [ ! -d "$ROOT/public/audio/world" ] || rsync -aL "$ROOT/public/audio/world/" "$S/src.new/public/audio/world/"
[ -e "$S/src.new/public/audio/world" ] || echo "WARNING: no public/audio/world in this checkout - this build has no sounds of the world"
(cd "$S/src.new" && VITE_NAMES=real VITE_PRIVATE_RADIO=1 node_modules/.bin/vite build --outDir "$S/dist.new" --emptyOutDir >"$S/build.log" 2>&1) || { tail -20 "$S/build.log"; exit 1; }
# the larger world behind the switch fullWorld: frozen folders that never change, so links are enough
# each build joins into a folder of its own: the copy being served keeps its world until the swap below
J="$S/joined/$(date '+%Y%m%d-%H%M%S')"
if [ -f "$FULL/manifest.json" ] && [ -f "$CITY/manifest.json" ]; then
  python3 "$ROOT/tools/mix_world.py" --centre "$FULL" --around "$CITY" --out "$J/around"
  FULL="$J/around"
fi
# its centre tiles, bridges and landmarks are those of this build's own world (tools/mix_world.py)
if [ -f "$FULL/manifest.json" ]; then
  python3 "$ROOT/tools/mix_world.py" --centre "$S/dist.new/world" --link-as "$S/dist/world" --around "$FULL" --out "$J/full"
  # what loading by distance reads first: road facts, a coarse ground, the map of the whole city (tools/far.mjs).
  # The join above links its centre to where this build will stand after the swap, so the survey reads a
  # second join that links to where it stands now. A world without far/ works and starts slower: a failure
  # here does not stop the build.
  if [ -f "$S/src.new/tools/far.mjs" ]; then
    python3 "$ROOT/tools/mix_world.py" --centre "$S/dist.new/world" --around "$FULL" --out "$J/survey" >/dev/null
    # The survey takes minutes (twenty on a busy machine), so its result is kept under a sum over everything it
    # reads (tools/far_key.py: the joined tiles' files and the survey's own code) and reused while that sum stays
    # the same. FAR=make makes it anew whatever the sum says. The line printed says "far made" or "far reused".
    KEEP="$S/far-keep"
    KEY=$(python3 "$ROOT/tools/far_key.py" --src "$S/src.new" --world "$J/survey" 2>/dev/null | head -1)
    reuse_far() {
      [ "${FAR:-}" != make ] && [ -n "$KEY" ] && [ -f "$KEEP/$KEY/far.json" ] && [ -d "$KEEP/$KEY/far" ] || return 1
      cp -c -R "$KEEP/$KEY/far" "$J/full/far" && python3 -c 'import json,sys; m=json.load(open(sys.argv[1],encoding="utf8")); m["far"]=json.load(open(sys.argv[2],encoding="utf8")); open(sys.argv[1],"w",encoding="utf8").write(json.dumps(m,separators=(",",":"),ensure_ascii=False))' "$J/full/manifest.json" "$KEEP/$KEY/far.json" && return 0
      rm -rf "$J/full/far"; return 1
    }
    if ! cmp -s "$J/survey/manifest.json" "$J/full/manifest.json"; then
      echo "far data not written: the two joins differ"
    elif reuse_far; then
      echo "far reused (sum $KEY): $(cat "$KEEP/$KEY/line.txt" 2>/dev/null)"
    elif (cd "$S/src.new" && node tools/far.mjs --world "$J/survey" --out "$J/full" >"$S/far.log" 2>&1); then
      echo "far made (sum ${KEY:-none}): $(tail -1 "$S/far.log")"
      if [ -n "$KEY" ]; then
        rm -rf "$KEEP"; mkdir -p "$KEEP/$KEY"
        cp -c -R "$J/full/far" "$KEEP/$KEY/far" && python3 -c 'import json,sys; json.dump(json.load(open(sys.argv[1],encoding="utf8"))["far"],open(sys.argv[2],"w",encoding="utf8"),ensure_ascii=False)' "$J/full/manifest.json" "$KEEP/$KEY/far.json" && echo "$(tail -1 "$S/far.log"), made $(date '+%Y-%m-%d %H:%M')" > "$KEEP/$KEY/line.txt" || rm -rf "$KEEP"
      fi
    else
      echo "far data not written:"; tail -5 "$S/far.log" 2>/dev/null; rm -rf "$J/full/far"
    fi
    rm -rf "$J/survey"
  fi
  # what the open map knows about road signs, for every joined tile (tools/signs/facts.py); without it the game
  # knows the signs of the southern 48 tiles only. A failure here does not stop the build.
  PBF=${SIGNS_PBF:-$GAME_DATA/city/osm/area.osm.pbf}
  [ -f "$PBF" ] || echo "WARNING: no map cut at $PBF (SIGNS_PBF=<file>) - signs of the southern 48 tiles only"
  if [ -f "$PBF" ] && [ -f "$S/src.new/tools/signs/facts.py" ] && command -v uv >/dev/null; then
    if (cd "$S/src.new" && uv run tools/signs/facts.py --pbf "$PBF" --tiles "$J/full/manifest.json" --out "$J/full/signs" >"$S/signs.log" 2>&1); then
      echo "sign facts: $(du -sh "$J/full/signs" | cut -f1)"
    else
      echo "sign facts not written:"; tail -3 "$S/signs.log"; rm -rf "$J/full/signs"
    fi
  fi
  # a city world with motorway squares: the lanes for their traffic and the bake's commit (tools/bake/motorway/finish.sh).
  # MOTORWAY_PART=<folder> is the motorway part that was joined into it; the default lies in the tools' data folder
  if grep -q '"motorwayBuild"' "$CITY/manifest.json" 2>/dev/null; then
    PART=${MOTORWAY_PART:-$GAME_DATA/motorways/pilot-package}
    if [ -f "$PART/alignment.json" ] && [ -f "$S/src.new/tools/bake/motorway/finish.sh" ] && sh "$S/src.new/tools/bake/motorway/finish.sh" "$J/full" "$PART" >"$S/motorway.log" 2>&1; then
      echo "motorway lanes: $(tail -1 "$S/motorway.log")"
    else
      echo "WARNING: the city world has motorway squares, but their traffic lanes were not written (MOTORWAY_PART=$PART):"; tail -3 "$S/motorway.log" 2>/dev/null
    fi
  fi
  ln -s "$J/full" "$S/dist.new/world-full"
fi
echo "$TAG $(git -C "$ROOT" rev-parse --short "$TAG") built $(date '+%Y-%m-%d %H:%M')" > "$S/dist.new/stable.txt"
# the switch: the build served until now (dist, src) and, further down, its joined world are DELETED, not kept; the way back is to build the older tag again
rm -rf "$S/dist.old" "$S/src.old"
[ -d "$S/dist" ] && mv "$S/dist" "$S/dist.old"
mv "$S/dist.new" "$S/dist"
[ -d "$S/src" ] && mv "$S/src" "$S/src.old"
mv "$S/src.new" "$S/src"
rm -rf "$S/dist.old" "$S/src.old"
# the joins of earlier builds go; world-full and world-around stay as names for the newest
for d in "$S"/joined/*; do [ "$d" = "$J" ] || rm -rf "$d"; done
for n in full around; do rm -rf "$S/world-$n"; [ -d "$J/$n" ] && ln -s "$J/$n" "$S/world-$n"; done
cat "$S/dist/stable.txt"; du -sh "$S/dist" | cut -f1
