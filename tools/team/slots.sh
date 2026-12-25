# Shared part of browser-slot.sh, heavy-slot.sh and quick-slot.sh; sourced, not run. Works with bash 3.2 (macOS).
#
# Every caller writes a ticket "<time>-<process id>" into the queue's folder and keeps it until its command has ended.
# Only the oldest tickets may try for a lock file. The system holds the lock for as long as the command runs, so a
# crash frees it. A ticket whose process is gone is removed by whoever looks next; nothing else in the folder is touched.

die() { echo "$NAME: $1" >&2; exit "${2:-2}"; }

# Prints the comment at the head of the calling script.
usage() { awk 'NR > 1 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "$0"; }

whole() { case "$2" in '' | *[!0-9]* | 0*) die "$1 must be a whole number above 0, not \"$2\"" ;; esac; }

# lock_names <name> <count>: "heavy 2" gives "heavy1 heavy2"
lock_names() {
  local i=1
  while [ "$i" -le "$2" ]; do echo "$1$i"; i=$((i + 1)); done
}

# tickets <folder>: the names of the tickets in it, oldest first. Files with any other name are left out.
tickets() { ls "$1" | grep -E '^[0-9]+-[0-9]+$' | sort -n || true; }

# Is the process there? "kill -0" also fails for one that belongs to somebody else or lies outside a sandbox, so "ps"
# is asked too. When "ps" may not run either, the answer is yes: better a ticket too many than a limit that does not hold.
alive() {
  kill -0 "$1" 2>/dev/null || ps -p "$1" >/dev/null 2>&1 || ! ps -p "$$" >/dev/null 2>&1
}

# slot_dir: prints the folder of queues and locks, made if need be; only a folder of the caller's own will do.
slot_dir() {
  local dir=${RHEINEWELT_SLOT_DIR:-}
  if [ -z "$dir" ]; then
    dir=${TMPDIR:-/tmp}
    dir=${dir%/}/rheinewelt-slots-$(id -u)
    # the name can be guessed, so somebody else may have put a link there
    [ ! -L "$dir" ] || die "$dir is a link" 73
  fi
  case "$dir" in /*[!/]*) ;; *) die "RHEINEWELT_SLOT_DIR must be a full path to a folder, not \"$dir\"" ;; esac
  [ -d "$dir" ] || mkdir -p -m 700 "$dir" || die "cannot make $dir" 73
  [ -O "$dir" ] || die "$dir belongs to somebody else" 73
  [ -n "${RHEINEWELT_SLOT_DIR:-}" ] || chmod 700 "$dir" || die "cannot close $dir to others" 73
  (cd "$dir" && pwd)
}

# take_slot <queue folder> <lock names> <longest wait, s> <pause between tries, s> <nice> <n|x> <command...>
# n = one slot, x = all slots at once. Ends the script with the result of the command, or with 75 when no slot came free.
take_slot() {
  local queue=$1 locks=$2 longest=$3 pause=$4 nice=$5 kind=$6
  shift 6
  [ $# -gt 0 ] || { usage >&2; exit 2; }
  whole "the longest wait" "$longest"

  local lock
  if command -v lockf >/dev/null 2>&1; then lock=(lockf -k -s -t 0) # macOS
  elif command -v flock >/dev/null 2>&1; then lock=(flock -n -o -E 75) # Linux
  else die "needs lockf (macOS) or flock (Linux, package util-linux)" 69; fi

  local state
  state=$(slot_dir) || exit
  mkdir -p "$state/$queue" || die "cannot write to $state" 73
  [ ! -L "$state/$queue" ] || die "$state/$queue is a link" 73
  local q="$state/$queue" me slots=0 name o rank ahead rc
  case "$locks" in *[!A-Za-z0-9._$' \t\n'-]*) die "names of locks may hold letters, digits and . _ - only" ;; esac
  for name in $locks; do slots=$((slots + 1)); done
  [ "$slots" -gt 0 ] || die "no lock is named"
  me="$(date +%s)-$$"
  TICKET="$q/$me"
  STARTED="$state/started-$me" # tells "all locks taken" (75) from a command that itself returned 75
  trap 'rm -f "$TICKET" "$STARTED"' EXIT
  trap 'exit 130' INT TERM HUP

  local job=(sh -c ': > "$1" || exit 73; n=$2; shift 2; exec nice -n "$n" "$@"' sh "$STARTED" "$nice" "$@")
  local every=("${job[@]}")
  for name in $locks; do every=("${lock[@]}" "$state/$name.lock" "${every[@]}"); done

  local end=$(($(date +%s) + longest))
  while :; do
    [ -e "$TICKET" ] || echo "$kind" > "$TICKET"
    for o in $(tickets "$q"); do
      alive "${o#*-}" || rm -f "$q/$o"
    done
    # my place in line (1 = oldest), and whether somebody who wants all slots stands before me
    rank=0 ahead=n
    for o in $(tickets "$q"); do
      rank=$((rank + 1))
      [ "$o" = "$me" ] && break
      if [ "$(cat "$q/$o" 2>/dev/null || true)" = x ]; then ahead=x; fi
    done

    if [ "$kind" = x ]; then
      if [ "$rank" = 1 ]; then
        rc=0; "${every[@]}" || rc=$?
        if [ "$rc" != 75 ] || [ -e "$STARTED" ]; then exit "$rc"; fi
      fi
    elif [ "$rank" -le "$slots" ] && [ "$ahead" = n ]; then
      for name in $locks; do
        rc=0; "${lock[@]}" "$state/$name.lock" "${job[@]}" || rc=$?
        if [ "$rc" != 75 ] || [ -e "$STARTED" ]; then exit "$rc"; fi
      done
    fi
    [ "$(date +%s)" -le "$end" ] || die "no free slot within $longest s, the command was not run" 75
    sleep "$pause"
  done
}
