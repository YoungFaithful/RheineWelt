# RheineWelt

Browser game engine (TypeScript, three.js, Rapier, Vite) for open worlds made from open map data.
The first region, "0211", is Düsseldorf: `regions/de-0211-duesseldorf/`.
The baked 3D world is downloaded, not stored in git.

## Commands

```sh
pnpm install
pnpm world:get                      # start set into worlds/, links into public/; no release yet: --from <folder> or --manifest <url|file>
PORT=<own port> pnpm dev            # default port 5174, strict
pnpm typecheck
pnpm exec vitest run tests/unit/coords.test.ts --maxWorkers=1
PORT=<own port> pnpm exec playwright test tests/play/essential.spec.ts
node tools/paths.mjs                # which data folders the bake tools use
```

Use `pnpm` only. Run Python tools that need packages with `uv run <script>`; versions and packages are in each script's header.

## Layout

- `src/`: engine and game code. `src/main.ts` puts the parts together; shared types, events and switches are in `src/core/`
- `content/`: rules and numbers for every region
- `regions/<id>/`: all that belongs to one town (`region.json`, `content/`, `docs/`, `tests/`); `@region/…` in code
- `worlds/`, `public/{world,world-full,overview,audio/world}`: downloaded world and links to it, ignored by git
- `public/`: models, textures, radio music
- `tools/`: bake (`tools/bake/`), world packs (`tools/world/`), races, traffic, performance
- `tests/unit/` (node), `tests/play/` (browser)
- `docs/contracts/`: file formats and interfaces; `docs/dev/`: one page per part. Where they differ from the code, the code is right

## Before you start

Work is claimed in GitHub issues, so that two agents do not edit the same files. Run `gh issue list --label "in progress"` and read the **Touches** lines. Then label your issue `in progress` and comment with your branch and what you touch. Steps: `CONTRIBUTING.md`.

## World and code

- Frame: metres, x = easting − 351000, z = −(northing − 5669000), y = height above sea level. North is −z. Give positions as (x, z). `teleport` and `placeCar` of the debug hook take compass degrees; headings inside the code are radians, positive to the left.
- A published world folder is read-only, because others link to it. A change is a new folder: copy, lay the changed files over it, check, switch the link.
- What belongs to one town goes to `regions/<id>/`, never into `src/`.
- Ids in content files stay for good: saved games refer to them.
- A new part gets its own folder and a switch in `src/core/switches.ts`: value `PLAYER` (on for players, off in tests), `false` only for tools and parts nobody has approved yet. Add one bullet to `docs/dev/switches.md`. In shared files add only the lines that register it.
- Performance: only `src/world/look.ts` makes lights, fog and render targets. Keep the number of shader programs constant and never dispose and recreate materials while playing; each new program stops the picture. Every costly system gets a `perf.watch(…)` line in `src/main.ts`.
- After changing `tools/bake/roads_overrides.json`, run `python3 tools/traffic/moved_lanes.py --write` and commit the result, or buses lose their lanes.
- After changing race courses, run `node tools/career/economy.mjs <cache folder> <world folder>` and then `tests/unit/street`: prizes and levels follow from the courses.

## Language, sources, names

- Code, comments, docs and commits: plain English. Everything a player of region 0211 reads: German.
- Every asset, library and data source gets a line in `CREDITS.md` with source and licence before it is used.
- No Google imagery or tiles, no commercial music, nothing copied from other games.
- No logos or badges. Company and car names only as plain lettering, through `src/core/names.ts`, each with an invented name: that is what the default build shows (`VITE_NAMES=real` is for private builds only). Private persons and victims of crimes are always invented.
- Requests to open-data servers: generic client name, no personal data, one at a time, honour `Retry-After`.

## Running and checking

- Browsers always headless: a visible one takes the user's mouse and keyboard.
- Take a port of your own with `PORT=` for server and play tests alike. Playwright reuses whatever answers on the port, so check that it is your server.
- In a worktree under `.claude/`, restart the dev server after every edit: Vite does not watch there and serves old code.
- Unit tests by path with one worker. No option directly before the path: it can swallow the path and run everything.
- Do not edit `src/` while a test or bake is running on it.
- Play tests: import from `@playwright/test`, one worker, steer through `window.__game` (`docs/contracts/runtime.md`, "Debug hook").
- Test browsers start with nearly all parts off. Turn on what you test with `?on=<switch>`, and look once with `?as=player`, which is what players get.
- Before you call something a fault, run that file alone and suspect the test driver first. A timeout on a loaded machine is no result.
- Counters (draw calls, triangles) are valid under load, frame times only on a quiet machine.
- Open every picture you report. Say for each claim whether it was seen in the game, measured from files, only read in the code, or not run.
- If an action is refused, report it; do not work around it.
- macOS shell: quote globs, there is no `timeout`, `sed` is the BSD one. Use bash with `set -euo pipefail` for more than one step.

## Git

- Own branch or worktree from current `main`; commit early, in small pieces.
- Commit message: one plain sentence saying what changed. Commits by an agent end with a `Co-Authored-By:` line.
- Add files by path, never `git add -A`: it has picked up links, worktrees and caches.

## Gates

Before every hand-over, merge `main` in and run on the merged tree (a clean git merge can still fail to compile):

```sh
pnpm typecheck
pnpm test
```

Known red: `dressing.test.ts` (mapped posts, bins and benches); under load also `ground-plants.test.ts` and `water.test.ts` (timeouts). Anything else red is yours to explain.

## More

- Set-up and troubleshooting: `docs/setup.md`. How the parts meet: `docs/architecture.md`
- Region content: `docs/region-content.md`. World data: `docs/extending-the-world.md`. Another town: `docs/new-region.md`
- Several agents on one machine: `docs/working-with-agents.md`
- Step-by-step skills: see `.claude/skills/`
