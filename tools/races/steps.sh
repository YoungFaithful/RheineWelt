#!/bin/sh
# Courses on wide main roads for a joined world, in steps of a few minutes, so that other work gets its turn between them:
#   tools/races/steps.sh <joined world> <work folder> <parts> <options for make.mjs …>
# e.g. … 6 --wide 90 --add-only --needs city-2d --closed a.tsv,b.tsv [--out file]
set -e
cd "$(dirname "$0")/../.."
WORLD=$1 WORK=$2 N=$3; shift 3
eval "$(node tools/paths.mjs --sh)"
SLOT=$GAME_DATA/tools/heavy-slot.sh; [ -x "$SLOT" ] || SLOT=
step() { echo "== $1"; date +%T; shift; $SLOT /usr/bin/time -p "$@"; }
[ -n "$RESUME" ] || rm -f "$WORK"/part-*.json # RESUME=1: goes on after the parts that are there
again() { while :; do rc=0; step "$@" || rc=$?; [ $rc = 3 ] && continue; [ $rc = 0 ] || exit $rc; break; done; } # a step that stops with code 3 has more to do
export LOOK_SECONDS=230
again planning node tools/races/solids.mjs "$WORLD" "$WORK" 290
i=0; while [ $i -lt "$N" ]; do [ -e "$WORK/part-$i-$N.json" ] || again "search $i of $N" node tools/races/make.mjs "$WORLD" "$WORK" "$@" --part $i/"$N"; i=$((i + 1)); done
again links node tools/races/make.mjs "$WORLD" "$WORK" "$@" --part links
again choice node tools/races/make.mjs "$WORLD" "$WORK" "$@" --parts
