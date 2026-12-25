#!/usr/bin/env bash
# A lane of its own for short checks: a type check, or one or two unit test files; under about three minutes.
# At most 2 at a time on this machine, first come, first served, at low priority. Vitest is held to one worker.
# Bakes, builds and whole suites go through heavy-slot.sh.
#
#   tools/team/quick-slot.sh <command> [args...]
#   tools/team/quick-slot.sh pnpm typecheck
#   tools/team/quick-slot.sh pnpm exec vitest run tests/unit/pad.test.ts
#
# RHEINEWELT_SLOT_DIR      folder of queues and locks (default: ${TMPDIR:-/tmp}/rheinewelt-slots-<user id>)
# RHEINEWELT_QUICK_SLOTS   commands at a time (default 2)
# RHEINEWELT_QUICK_WAIT    longest wait in seconds (default 3600)
#
# Result: that of the command; 75 with a message when no slot came free (the command was then not run).
set -euo pipefail
NAME=quick-slot
. "$(dirname "$0")/slots.sh"
case "${1:-}" in -h | --help) usage; exit ;; esac
export VITEST_MAX_WORKERS=1 VITEST_MAX_THREADS=1 VITEST_MAX_FORKS=1 VITEST_MIN_WORKERS=1
slots=${RHEINEWELT_QUICK_SLOTS:-2}
whole RHEINEWELT_QUICK_SLOTS "$slots"
take_slot quick-queue "$(lock_names quick "$slots")" "${RHEINEWELT_QUICK_WAIT:-3600}" 2 10 n "$@"
