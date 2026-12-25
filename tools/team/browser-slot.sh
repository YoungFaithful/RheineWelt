#!/usr/bin/env bash
# Runs a command that opens a headless browser (a play test, a look, a perf run) when a slot is free.
# At most 3 at a time on this machine, first come, first served, at the lowest priority.
#
#   tools/team/browser-slot.sh <command> [args...]
#   tools/team/browser-slot.sh env PORT=5201 pnpm exec playwright test tests/play/hud.spec.ts
#   tools/team/browser-slot.sh --exclusive <command...>   takes all slots: for measuring, or a whole suite
#
# RHEINEWELT_SLOT_DIR        folder of queues and locks (default: ${TMPDIR:-/tmp}/rheinewelt-slots-<user id>)
# RHEINEWELT_BROWSER_SLOTS   commands at a time (default 3)
# RHEINEWELT_BROWSER_LOCKS   names of the lock files instead of a number, one slot each ("a b c")
# RHEINEWELT_BROWSER_WAIT    longest wait in seconds (default 10800)
#
# Result: that of the command; 75 with a message when no slot came free (the command was then not run).
set -euo pipefail
NAME=browser-slot
. "$(dirname "$0")/slots.sh"
case "${1:-}" in -h | --help) usage; exit ;; esac
kind=n
if [ "${1:-}" = --exclusive ]; then kind=x; shift; fi
slots=${RHEINEWELT_BROWSER_SLOTS:-3}
whole RHEINEWELT_BROWSER_SLOTS "$slots"
take_slot browser-queue "${RHEINEWELT_BROWSER_LOCKS:-$(lock_names browser "$slots")}" "${RHEINEWELT_BROWSER_WAIT:-10800}" 2 19 "$kind" "$@"
