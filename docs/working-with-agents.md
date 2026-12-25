# Working with several coding agents

For whoever directs agents on this project. The game was built in a few days by one session that briefed many agents, each in its own git worktree, and merged what they handed over. This page holds what made that work and what went wrong. All of it comes from one Mac, one integrator and one maintainer; pull requests, a second reviewer, Linux and Windows were not part of it.

What every contributor needs, with or without agents, is in [CONTRIBUTING.md](../CONTRIBUTING.md). The rules an agent reads by itself are in [CLAUDE.md](../CLAUDE.md).

## The model

| Role | Does | Does not |
|---|---|---|
| **Maintainer** | says what is wanted, plays, judges looks | |
| **Integrator**, one per line of development | writes briefs, decides who owns which files, merges, checks the merged state, tags versions | build large pieces itself: it then loses sight of the others |
| **Agent**, one per piece of work | builds in its own worktree and branch, hands over a commit and a short report | write to `main`, or edit another agent's files |

- **One integrator**, because only one place may know what is being merged at the moment. Two of them on one branch would undo each other's decisions.
- **One worktree and one branch per piece**, so that a half-finished state never disturbs anybody, and work can be parked or dropped as a whole.
- **Interface first, then in parallel.** If several agents need the same new thing (a kit, an event, a file format), let one build and hand over the smallest version before the others start. Seven agents once invented the same kit side by side; most of it was thrown away.
- **Hand over small.** The first hand-over is one example that works end to end, not the whole list half done.
- **A clean git merge is no proof.** Two agents added a field of the same name with different meanings; git merged without a conflict and the result did not compile. After every merge run `pnpm typecheck` on the merged tree, then the unit tests of the parts that met.

A new worktree:

```sh
git worktree add ../rheinewelt-<topic> -b <topic> main
cd ../rheinewelt-<topic>
pnpm install --offline --frozen-lockfile     # its own node_modules, not a link to another checkout's
```

The world is not in git, so a new worktree has none until its links in `public/` exist ([tools/world/README.md](../tools/world/README.md)). Remove finished worktrees with `git worktree remove`; dozens of forgotten ones filled the disk.

## Claiming work

The list of who does what is the list of GitHub issues, because agents of different people cannot see each other's worktrees. The body of every issue starts with three lines:

```markdown
**Who:** <GitHub name and, if it helps, which agent>
**Branch:** <branch, or "none yet">
**Touches:** `src/people/`, one line in `src/main.ts`; no world files
```

**The Touches line is what prevents collisions.** Before an agent starts, it (or you) compares its own list with the Touches lines of everything in progress:

- No overlap: start.
- Overlap in a shared file where both only register a part (`src/main.ts`, `src/core/switches.ts`, `docs/dev/switches.md`): start, keep it to those lines.
- Any other overlap: one of the two owns the file. The other sends the lines it needs as a comment on the issue, or waits.

If the work grows into other files, change the line first and look at the list again. A list that is wrong is worse than none.

```sh
gh issue list --label "in progress"                                  # what is running; then: gh issue view <number>
gh issue list --label ready                                          # what is free
gh issue edit <number> --add-label "in progress" --remove-label ready
gh issue comment <number> --body "Started. Branch: <branch>. Touches: <files>."
gh issue comment <number> --body "Handed over in <commit>. …"        # the report, see below
gh issue edit <number> --add-label parked --remove-label "in progress"   # stopped before the end: say what is left
```

Labels: `ready`, `in progress`, `parked`, `area: engine`, `area: world`, `area: region 0211`, `area: docs`, `release`. Issues are public: no names of private persons, no addresses, no paths or hosts of your machines.

## The brief

An agent knows nothing of your conversation. It knows the brief, the files the brief names, and `CLAUDE.md`. The template below is what the briefs converged on; nearly every line stands for a time when it was missing.

```markdown
# <What the agent builds, in one line>

You build <X> in RheineWelt, an open-world driving game in the browser (TypeScript, three.js, Rapier, Vite).
You work in the worktree <path> on the branch <name>. Commit there. Do not push.
Issue: #<number>.

## What is wanted
<The wish in the words of whoever has it. Then: "I read this as …">

## Read first
<Files by path, in order, each with what to look for>

## What exists
<Files, functions, events, formats and measured numbers that matter. Known traps.>

## Who owns what
Yours: <folders>. Shared, only the registering lines: <files>.
Not yours: <files and who has them>. If you need something there, send me the lines.

## Build, in order of worth
1. <One example that works from end to end. Hand this over before you go on.>
2. <…>

## Numbers
<Budgets, sizes, distances, limits. Name of the switch.>

## Limits
<Sources, names, tone, look. What must not change. Port, queues, scratch folder, disk floor.>

## Check
<The exact commands. Which pictures, from where. What NOT to run.>

## Hand over
<Commit with main merged in and type-checked, and the report in the format of docs/working-with-agents.md.>
```

| Section | Why it is there |
|---|---|
| Role, worktree, branch | Without a path, agents ran git in the main checkout. |
| What is wanted | The original words let the agent notice that your reading of them is wrong. |
| Read first | Otherwise it invents a second way of doing what the code already does. |
| What exists | Saves the hour in which it finds out what you know. State which commit or world folder your numbers come from, or it compares with another. |
| Who owns what | Two agents cured one fault in two ways that did not go together. |
| Build, in order of worth | Work stops at some point. Then the best part is done, and in use. |
| Numbers | "Cheap" and "not too big" are read differently by everybody. |
| Limits | What is forbidden must be said before, not found in the review. |
| Check | Without it an agent tests nothing, or everything for an hour. |
| Hand over | A report without a fixed form leaves out what was not checked. |

### An example

A made-up feature; the files, events and switches it names exist, `hornGlance` and `src/people/horn.ts` do not.

```markdown
# Passers-by turn their heads when the player sounds the horn

You build a small reaction of the walkers in RheineWelt, an open-world driving game in the browser
(TypeScript, three.js, Rapier, Vite). You work in the worktree ../rheinewelt-horn-glance on the branch
horn-glance. Commit there. Do not push. Issue: #<number>.

## What is wanted
"When I honk, nobody cares." I read this as: people near the car look at it for a moment. They do not
stop, run or complain.

## Read first
- CLAUDE.md, docs/dev/switches.md
- docs/contracts/runtime.md: "The people pack and the walkers", "Events", "Debug hook"
- src/people/walkers.ts (who is where), src/people/figure.ts (`lookAt`), src/people/manner.ts (how the
  named people look at the player: follow this pattern)

## What exists
- The event `player.horn` is raised in src/player/player.ts. It carries no position; take
  `player.getPosition()`.
- Figures far from the camera use a simpler model. Check whether it has a head that turns; if not,
  leave those people out.
- Trap: test browsers start with nearly all parts off. Without `?on=walkers,figures` the street is empty.

## Who owns what
Yours: src/people/horn.ts (new), tests/unit/horn.test.ts (new).
Shared, only the registering lines: src/people/walkers.ts, src/main.ts, src/core/switches.ts,
docs/dev/switches.md.
Not yours: src/player/, src/traffic/. If you need something there, send me the lines.

## Build, in order of worth
1. People within reach turn their head to the car and back. Hand this over.
2. They do so one after the other, not all in the same frame, and not on every horn when the player
   holds a concert.

## Numbers
- Reach 25 m, at most 8 people per horn, 1 to 2 s, delay 0.1 to 0.5 s, not again within 5 s per person.
- Nothing measurable per frame while no horn sounds. No new material, light or model.
- Switch: `hornGlance`, value `PLAYER`.

## Limits
- Nobody leaves his way or stops: the traffic relies on where walkers are going.
- Port 5207. Browsers headless, through tools/team/browser-slot.sh; type check and unit files through
  tools/team/quick-slot.sh. Scratch files in a folder of your own named horn-glance.
- Stop and report if less than 7 GB of disk are free.

## Check
- tools/team/quick-slot.sh pnpm exec vitest run tests/unit/horn.test.ts --maxWorkers=1
  (reach, number, delay, no second look within 5 s)
- One headless look with ?on=walkers,figures,hornGlance: two pictures of the same people, before the
  horn and 0.7 s after it. Open both and say what you see.
- Not the whole suite, no perf run.

## Hand over
Merge main in, run tools/team/quick-slot.sh pnpm typecheck on the merged tree, commit. Report in the
format of docs/working-with-agents.md, as a comment on the issue.
```

## The hand-over report

The integrator decides from the report what to merge and what to look at himself. So it must separate what is known from what is believed:

```markdown
**<What a player notices, one sentence.>**
Branch <name> at <commit>, main <commit> merged in, type check clean on the merged tree.

**Changed:** <own files> · shared: <file: which lines> · switch: <name, default>
**Seen in the running game:** <what, where (x, z), with which address, on foot or in which car>
**Measured from files:** <counts, distances, sizes, and the command>
**Read in the code only:** <what should hold but nobody has seen>
**Not run:** <and why>
**Known gaps:** <faults you know of, cases left out>
**Cost:** <draw calls, triangles, memory; frame times only from a quiet machine>
**To try by hand:**
- <place and address · what to do · what should happen>
```

- "Works" without one of the four kinds of evidence is not a statement. Several all-clears had to be taken back because they rested on reading alone.
- Whoever reports a picture has opened it.
- The last block becomes the **manual test list**: what no agent has seen in the version that players get. Keep it in one place (an issue labelled `release` will do), one line each, and go through it before a release.

## House rules on a shared machine

Put these into every brief, or refer to this section.

1. **Heavy things go through the queues** in [tools/team](../tools/team/README.md): browsers, bakes, builds and suites, short checks. "Wait until the load is below 12" was tried first; the load never fell and everybody waited for two hours.
2. **Look at the free disk before every build, bake or copy** (`df -h .`), and stop below 5 to 7 GB. A full disk ends everybody's work, not only yours. Swap, old worktrees and package caches take space while you are not looking.
3. **Scratch files go into a folder of your own**, named after your topic. Two agents each wrote a `cmp.sh` into a shared folder, and one ran the other's.
4. **Your own port.** Playwright and people both take whatever answers. Make sure your own server started, and look for something in the page that only your build has.
5. **End only processes you started, by process id.** Ending them by name takes the servers and browsers of all others. Stop your server when you are done.
6. **Headless only.** A visible browser takes the mouse and keyboard away from whoever sits there.
7. **Long steps can be resumed.** Write each finished part to disk and keep a small status file. Laptops go to sleep and sessions end.
8. **An interrupted run is no result**, nor is a run that hit a time limit on a loaded machine. Run that one file again, alone, before you judge.
9. **A refused action is reported, not worked around.** The refusal may be the only protection of something you cannot see.
10. **A tool call that was skipped has to be repeated.** When a message arrives in the middle, some tools drop the call that was about to run. Read the result, run it again, and check that the edit is in the file. This was by far the most frequent slip: 484 calls in four days.
11. **Shared data is read-only**: published world folders, downloads, other worktrees. Changes go into a new folder.
12. **Commit early.** Uncommitted work of several hours cannot be merged, parked or saved by anybody else.

For the integrator: a stop order reaches an agent only at its next step, so check the process before you tell anybody that it has stopped. After a gap (sleep, lost connection), ask every agent for its state; those that hang do not say so.

## Mistakes that kept coming back

To recognise in a report, and to rule out in a brief.

| What you see | What is behind it | Rule |
|---|---|---|
| Commits or changes appear in the wrong checkout, or git is refused | git was run outside the agent's own worktree | Name the worktree in the brief. Read other branches with `git show <branch>:<file>` from your own. |
| "The test fails", another time it passes | a time limit under load was taken for a fault | Repeat the file alone. Only then look for a cause. |
| A car drives into a wall, a place is empty, "the game is broken" | the test script is wrong: north and south swapped, degrees and radians mixed, a look before the tile was loaded, a car set on the ground under a bridge | Suspect the driver first. Look at a picture, and check with a case that is known to work. |
| "Fixed", then "it was something else after all" | a guess was reported as a cause, or the look was too short (a car fell through a bridge after 15 s, the check ended after 4) | Say how it is known. Show the fault first, then its absence under the same conditions. |
| Results that fit nothing, or belong to somebody else | shared scratch files with general names, or another agent's server on the port | Own folder, own port. |
| The change has no effect | the worktree lies under `.claude/`, which Vite does not watch: the old code is served | Restart the server after each edit and check that the new code is in the page. |
| The merge is clean and the build is broken | two changes that fit as text, not in meaning; doubled imports; leftover conflict markers | Type-check the merged tree and run the tests of both parts. |
| `no matches found`, and the whole line did not run | zsh stops at an unquoted pattern without a match, such as `--include=*.ts` | Quote patterns: `'--include=*.ts'`. More than one step: a bash script with `set -euo pipefail`. |
| One test file was asked for, the whole suite runs | an option before the path swallowed the path | Path first, options after it. |
| Frame times jump, a "gain" disappears | measured while others were computing | Counters (draw calls, triangles) hold under load, times do not. |
| Links, caches or a whole worktree in a commit | `git add -A` | Add files by path. |
| Unit tests are green, the feature cannot be played | it was never started in the game | One run with real inputs and one look with `?as=player`, before the first hand-over. |

## Choices, not rules

These were decisions of the first maintainer, under a deadline and with one laptop. Decide them anew.

- **No test runs before a playable version.** To save time, versions were tagged after a type check and a start check only; the maintainer found faults by playing. That worked for one player who knew the risk. With several contributors, `pnpm test` before a merge is the better default, as `CONTRIBUTING.md` asks.
- **One browser look per piece of work**, instead of a play test for each change. It followed from the memory of the machine.
- **New parts are on for players at once.** The alternative is a switch that stays `false` until somebody has approved the part.
- **How many agents at a time.** The limit was the memory and disk of one laptop. If jobs mostly wait in the queues, or reports wait to be read, start fewer.
- **Setting and tone** of the first region (the year 2005, rough but never lethal) belong to that region.
