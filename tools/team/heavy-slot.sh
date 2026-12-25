#!/usr/bin/env bash
# Runs one heavy command (a bake, a build, a suite of unit tests) when a slot is free.
# At most 2 at a time on this machine, first come, first served, at the lowest priority.
# One step per call, not a chain of many, so that others get a turn. Short checks go through quick-slot.sh.
#
#   tools/team/heavy-slot.sh <command> [args...]
#   tools/team/heavy-slot.sh pnpm build
#
# RHEINEWELT_SLOT_DIR      folder of queues and locks (default: ${TMPDIR:-/tmp}/rheinewelt-slots-<user id>)
# RHEINEWELT_HEAVY_SLOTS   commands at a time (default 2)
# RHEINEWELT_HEAVY_WAIT    longest wait in seconds (default 7200)
#
# Result: that of the command; 75 with a message when no slot came free (the command was then not run).
set -euo pipefail
NAME=heavy-slot
. "$(dirname "$0")/slots.sh"
case "${1:-}" in -h | --help) usage; exit ;; esac
slots=${RHEINEWELT_HEAVY_SLOTS:-2}
whole RHEINEWELT_HEAVY_SLOTS "$slots"
take_slot heavy-queue "$(lock_names heavy "$slots")" "${RHEINEWELT_HEAVY_WAIT:-7200}" 3 19 n "$@"
