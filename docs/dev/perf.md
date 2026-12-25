# Measuring what the switches cost

- `?on=perf` in the game: read-out at the left (pictures a second, draw calls, triangles, milliseconds by system). Off, it costs nothing.
- `pnpm perf -- --all` or `--on=traffic,barriers`: each switch alone and all together at fixed places, a drive, the pictures a second at every quality. `--quality=`, `--rounds=`, `--spots=`, `--alone=no`, `--drive=no`.
- `pnpm perf:ride -- --all --speeds=100,180,250`: fast through the larger world: long pictures and their cause (`--profile`), metres of road that are ready ahead, memory after every ride. `--drop=signs,traffic` repeats it without each of them.
- `pnpm perf:ride -- … --fresh`: every shader is made anew, as on a machine that has never run the game (it changes one constant in all of them).
- `node tools/perf/jumps.mjs --on=…`: jumps between far places, round after round: is everything drawn let go? `node tools/perf/steady.mjs`: the automatic quality in a browser.
- `node tools/perf/programs.mjs --steps=low,medium` or `--steps=dusk,night,day`: how many shader programs each step builds. A change of quality or time of day must build next to none; also finds lit materials without the shadow set-up.
- `pnpm perf:load`: what is fetched and held at the start for 12, 24, 48 tiles, by load distance, and after driving away and back.
- `pnpm perf:together`: starts everything, looks for vehicles in solids and in each other, one picture per place.
- Results: `test-results/perf/*.json`, `*.png`. Any new switch in `src/core/switches.ts` is known at once; a new system gets one line `perf.watch(...)` in `src/main.ts` to be timed.
- The server takes port 5181 (`PORT=`); `--no-build` uses the build that is there. `PERF_DIST=` names another folder for the build; it must lie below `dist/`, because it is deleted before each build. Never two at a time. On a shared machine `SLOTS="$PWD/tools/team" pnpm perf …` sends the build through `heavy-slot.sh` and the browser through `browser-slot.sh` ([tools/team](../../tools/team/README.md)).
- Counters do not depend on how busy the machine is; times do. `run.mjs` compares in turns and waits for the graphics chip after every picture, so its milliseconds are higher than in play: only the differences count. "live" and the rides are what a player gets (60 a second at most).
- The first use of a shader is slow only once per machine: macOS keeps translated shaders between runs. Use `--fresh` to see what a new player sees.

## What earlier measurements taught

Found with these tools on one Mac; the reasons hold elsewhere, the sizes may not.

- **Fewer different shaders beat preparing them.** Building all of them at the title only moved the wait there and made it longer. Vehicle paint had split into eight shaders by accident (different sets of maps, coloured per car or not, a weather kind guessed from roughness); one common set brought it down to two.
- **A change of quality must only change values.** A different number of shadow bands per level renamed every lit shader, so each change built all of them anew, at the very moment the game was already slow.
- **Rapier's `World.step()` in the JavaScript wrapper walked all solids, twice.** It looks for torn soft bodies, which the game does not have; with 40,000 solids that cost 9 ms a step. `src/player/physics.ts` switches the search off (`mapNewSoftBodies`).
- **One measurement at the start cannot choose the quality:** the same machine gave twice the time under load. The choice is corrected while playing instead.
