---
name: building-game-features
description: Use when adding or changing game code such as a vehicle, effect, screen, job kind or traffic behaviour, or when about to call such work done, merge it or hand it over
---

# Building game features

## Before the first line

1. Read the page of your area in `docs/dev/README.md` and find the existing thing nearest to yours. Extend its pattern. Name both in your plan.
2. Compare your files with the **Touches** lines of the issues in progress (`docs/working-with-agents.md`, "Claiming work"). A file somebody else has: send him the lines you need.
3. Build, play and hand over the smallest piece that a player can use from start to end before the rest.

## The switch

In `src/core/switches.ts`, besides the default line with its comment:

- If the part cannot work without another one, add it to `NEEDS`, so that `?off=<other>` takes it away too. Parts of the free-roam game say "needs `street`" in their comment.
- Ask `isOn` once where the part is made. Off means nothing is made: no object, no listener, no work per frame.
- In a unit test: `setSwitch('<name>', true)`. In a browser: `?on=<name>` plus what it needs.

## Proof

| Need | How |
|---|---|
| the rules are right | unit test of the rules in a file without three.js |
| it can be played | one run that uses the player's own way in: `press`, `hold`, `setInput` or `pad` on `window.__game`, not a call into your module |
| players get it | one look with `?as=player`, where every other part is on as well |
| only if it works each frame or draws | `pnpm perf -- --on=<the parts it needs>`, then again with `,<name>` added: the difference in draw calls and triangles |
| only if it brings a material or shader | `node tools/perf/programs.mjs` with the same two lists: report both counts; a step of quality or time of day must build next to nothing in either |

For the runs in the browser use the skill `checking-in-the-game`.

## Hand over

In this order:

1. Commit your own files by path. Merge `main` in.
2. `git grep -nE '^(<{7}|>{7}) '` finds nothing.
3. `pnpm typecheck` on the merged tree.
4. Unit tests of your part **and** of the parts that came in with the merge and touch the same files. Then the gate in `CLAUDE.md`.
5. For every test that was red **even once** and is not known red in `CLAUDE.md`: keep the message, run the file alone five times on your branch and five times on plain `main`. Red only on yours: repair the code, not the test. Green every time: cause unknown, and the report gives the message and both counts.
6. The report from `docs/working-with-agents.md`, "The hand-over report", with every line filled.

**Every claim in the report stands under exactly one of: Seen in the running game · Measured from files · Read in the code only · Not run.** A claim that fits none of them is left out. Being short of time moves lines to "Not run"; it never removes the line and never moves a claim upwards.

| Thought | What happened |
|---|---|
| "Git merged without a conflict, so it fits" | Two branches had added the same field with different meanings: seven type errors |
| "I type-checked before the merge" | That was another tree |
| "Unit tests are green, it works" | Three mini-games were handed over like that; the stick was dead in all of them |
| "My test calls the function directly, that is the same" | The game took another path, and the fault was there |
| "The red test is probably flaky" | Several "flaky" tests were real small faults or lacked a fixed seed. One green run explains nothing: step 5 |
| "I am sure what causes it" | Causes named from reading alone had to be taken back. Show the fault, then its absence under the same conditions |

Stop when you are about to write "works", "done", "fixed" or "should be fine" without one of the four headings above it.
