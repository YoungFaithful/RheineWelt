# Queues for several agents on one machine

A play test takes about 1 GB of memory and the graphics card, a bake or a full test suite takes every core. A few agents who start such things whenever they like bring a laptop to a crawl: tests then fail on their time limits and frame times mean nothing. These scripts make each kind of job wait for its turn.

| Script | For | At a time | Gives up after |
|---|---|---|---|
| `browser-slot.sh` | everything that opens a browser: play tests, looks, perf runs | 3 | 3 h |
| `heavy-slot.sh` | bakes, builds, suites of unit tests | 2 | 2 h |
| `quick-slot.sh` | a type check, one or two unit test files; under about three minutes | 2 | 1 h |

Put the script in front of the command:

```sh
tools/team/quick-slot.sh pnpm typecheck
tools/team/quick-slot.sh pnpm exec vitest run tests/unit/pad.test.ts
tools/team/heavy-slot.sh pnpm test
tools/team/browser-slot.sh env PORT=5201 pnpm exec playwright test tests/play/hud.spec.ts
tools/team/browser-slot.sh --exclusive env PORT=5201 pnpm playtest      # alone: waits for all others, and they wait for it
```

Callers are served in order of arrival. The result is that of your command. **75 with the message "no free slot" means that your command was not run**; it says nothing about your work. The commands run at low priority (`nice`), so the machine stays usable.

## Rules of use

- One step per call. A chain of ten steps in one heavy job keeps everybody else out for its whole length.
- Hold a browser slot for about ten minutes at most, and put several looks into one run. A browser that hangs keeps its slot until it is ended, so give the run a time limit.
- Do not put one slot script inside another: a job that holds one slot and waits for a second can block both queues.
- A stop signal to a slot script takes effect only when its command has ended. To stop a running job, end the command itself, by process id.
- The browser queue does not count other programs. For frame times use `--exclusive` and read `uptime` first.

## Settings

| Variable | Meaning | Default |
|---|---|---|
| `RHEINEWELT_SLOT_DIR` | folder of the queues and locks | `${TMPDIR:-/tmp}/rheinewelt-slots-<user id>` |
| `RHEINEWELT_BROWSER_SLOTS`, `RHEINEWELT_HEAVY_SLOTS`, `RHEINEWELT_QUICK_SLOTS` | commands at a time | 3, 2, 2 |
| `RHEINEWELT_BROWSER_WAIT`, `RHEINEWELT_HEAVY_WAIT`, `RHEINEWELT_QUICK_WAIT` | longest wait in seconds | 10800, 7200, 3600 |
| `RHEINEWELT_BROWSER_LOCKS` | names of the browser locks instead of a number, for a folder shared with older scripts | `browser1 browser2 browser3` |

**All callers must see the same folder and the same numbers**, otherwise there are two queues that know nothing of each other. Some agent sandboxes set a `TMPDIR` of their own: set `RHEINEWELT_SLOT_DIR` to one fixed folder then. The defaults were found on a laptop with 16 GB; memory is the limit for browsers, so change that number first.

The perf tools queue by themselves if told where the scripts are: `SLOTS="$PWD/tools/team" pnpm perf -- --on=traffic`.

## How it works, and what was tested

Each caller leaves a ticket in the queue's folder; the oldest ones try for a lock file. The system holds the lock while the command runs (`lockf` on macOS, `flock` on Linux), so a crash frees it, and tickets of processes that are gone are cleared by the next caller. The shared part is `slots.sh`. The folder must belong to you, and the default one must not be a link. To start afresh, delete the folder while nobody is waiting or running.

Tested on macOS (bash 3.2): order, limits, `--exclusive`, giving up, results of commands. The Linux branch is written from the manual of `flock` and has not been run. Windows needs WSL and is untested.
