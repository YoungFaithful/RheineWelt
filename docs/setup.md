# Set-up

How to install, run, test and build RheineWelt. Commands run in the repository's top folder. Those marked **(not run)** were taken from the code and configuration, not tried, when this page was written.

## Install

You need Node (22.12 or later in the 22 line, 24, or 26 and later), pnpm 10 and `tar`.

```sh
pnpm install                              # (not run)
pnpm exec playwright install chromium     # only for play tests (not run)
```

Python 3.12 and [uv](https://docs.astral.sh/uv/) are needed only for baking world data. The scripts name their packages in their headers; `uv run <script>` fetches them.

The project is developed on macOS. Linux and Windows are untested. On Windows we recommend WSL.

## Get a world

The code does not contain the 3D world. `pnpm world:get` fetches it as a world pack:

| Set | Command | Contains | Size |
|---|---|---|---|
| start | `pnpm world:get` (not run) | four tiles of 500 m around Schloss Benrath, the distant view of the city, the sounds | 85 MB download, 131 MB on disk |
| full | `pnpm world:get --full` (not run as a whole) | the start set and the whole city, 891 tiles | 3.4 GB download in 26 parts, 7.4 GB on disk |

The start set is released: `world` in `regions/de-0211-duesseldorf/region.json` names it, and `pnpm world:get` fetches it from the releases of RheineWelt-worlds (fetched and started once in a fresh clone on macOS). The whole city is released too, as pack 2026.12.26: each of its parts was installed and compared with its source, the whole download in one go was not tried. To install a pack from somebody who has built one:

```sh
pnpm world:get --from <folder with pack.json and the parts>     # (not run)
pnpm world:get --manifest <address or path of a pack.json>      # (not run)
```

Add `--full` to either for the whole city. `node tools/world/get.mjs --help` lists the options.

The pack is unpacked into `worlds/<region id>/` and linked to where the game looks:

| Link | Leads to | Used for |
|---|---|---|
| `public/world` | `worlds/<id>/world` | the four tiles |
| `public/world-full` | `worlds/<id>/world-full` | the whole city, only with `--full` |
| `public/overview` | `worlds/<id>/overview` | the distant view |
| `public/audio/world` | `worlds/<id>/audio` | sounds |

Git ignores all of these. In `public/`, a folder of your own, or a link that leads out of `worlds/`, is left alone. If `worlds/<id>/` holds a world that `world:get` did not install, for example one you baked, it stops before it downloads or deletes anything; `--replace` has that world deleted and replaced. Run the command again after `git pull`: it fetches only parts that changed. More: [tools/world/README.md](../tools/world/README.md).

Many jobs and races lie outside the start set. How they behave without the full city has not been tested.

## Run

```sh
pnpm dev                 # http://127.0.0.1:5174/ (not run)
PORT=5180 pnpm dev       # another port (not run)
```

The port is strict: if it is taken, the server stops instead of choosing another.

`REGION=<id>` picks another folder of `regions/`; there is only one so far.

### Switches in the address

Each part of the game has a switch. In your own browser all finished parts are on. In a browser driven by a test nearly all are off.

| Address | Effect |
|---|---|
| `/?off=traffic,weather` | takes parts away |
| `/?on=perf` | adds a part; `perf` shows what each system costs |
| `/?only=traffic,streetKit` | exactly these parts |
| `/?off=fullWorld` | the four tiles, even if the whole city is there |
| `/?as=player` | in a test browser: everything a player gets |
| `/?weather=rain` | starts with this weather |
| `/?start=schloss` | a new game begins at another start of the region (`otherStarts` in its `game.json`); with the start set of four tiles this happens by itself |

The names are in [src/core/switches.ts](../src/core/switches.ts), notes in [dev/switches.md](dev/switches.md).

## Check

### Types

```sh
pnpm typecheck
```

It takes a few seconds. It checks the default region only.

### Unit tests

```sh
pnpm exec vitest run tests/unit/coords.test.ts --maxWorkers=1    # one file (not run)
pnpm test                                                        # all (not run)
pnpm test:fixture                                                # all, on the small test world: some tests fail there, see below
```

Tests look for a world in this order:

1. `WORLD=/absolute/folder`: that world
2. `WORLD=fixture`: two tiles in `tests/fixtures/world/`, which are in git
3. `public/world`, if it is there
4. otherwise the two tiles

Tests that need the downloaded world or the sounds skip themselves when these are missing and name the command that fetches them, so a run without them covers less.

Known red on 25 December 2026:

- on a loaded machine `ground-plants.test.ts` and `water.test.ts` run into time limits

`pnpm test:fixture` is not green. Run on 26 December 2026: 18 failed, 1706 passed, 166 skipped. The first three rows are normal, because the two tiles end at z = −500 and hold no built streets (`roads/`); the same files pass on the downloaded world. Any other failure is new.

| Files in `tests/unit/` | Fail | Why |
|---|---|---|
| `race-passing`, `rails`, `traffic-tiles`, `traffic-town` (one of its five) | 4 | the bus 730 finds no way through: its route leaves the two tiles |
| `routing`, `trips`, `vehicles/boats`, `cyclists/cyclists-town` | 8 | places or ways beyond the two tiles, or cut off at their edge |
| `traffic-town` (the other four), `cyclists/cyclists-tiles` | 5 | expect the whole centre with its built streets; not traced one by one |
| `ground-plants` | 1 | not the fixture: fails now and then on any world when the machine is busy |

Skipped: 112 need built streets or tiles the fixture lacks, 36 the sounds (`pnpm world:get`), 18 the whole city (`--full`). Without the distant view in `public/overview`, `overview.test.ts` skips too.

### Play tests

```sh
pnpm playtest:essential                                                       # (not run)
PORT=5180 pnpm exec playwright test tests/play/essential.spec.ts              # own port (not run)
```

They run a hidden Chromium, one test at a time, and need a world. They start the dev server, or **use the one that already answers on the port**. `playwright.config.ts` asks for the Mac's graphics interface (`--use-angle=metal`) on a Mac only; on other systems Chromium chooses, which is untested.

### Performance

`pnpm perf` and its relatives: [dev/perf.md](dev/perf.md).

## Build

```sh
pnpm build                              # type check, then dist/ (not run)
pnpm preview                            # serves dist/ on port 5174: stop pnpm dev first (not run)
```

Businesses and cars have invented names. `VITE_NAMES=real` shows the real ones; such a build is for private use, not for publishing.

The whole city is not copied into `dist/`, only linked. To put a build online, upload `worlds/<id>/world-full` beside it as `world-full`, and `world-ready` beside that.

## Folders for baking

Only for people who make world data. The bake tools keep large files in four folders:

```sh
node tools/paths.mjs      # shows the four folders and where each setting comes from
```

| Variable | Holds | Default |
|---|---|---|
| `GAME_DATA` | working data | `data` |
| `GAME_RAW` | downloaded state files | `$GAME_DATA/raw` |
| `GAME_WORLD` | the baked centre, four tiles | `worlds/<region id>/world` |
| `GAME_AREA_WORLD` | the baked larger world | `data/world-full` |

**Bake into a folder of your own, not into `worlds/`**: once `world:get` has installed a part there, the next version of the pack replaces the folder, with whatever you baked into it. To bake the centre, set `GAME_WORLD` to another folder first.

To change them, copy `paths.example.env` to `.env.local` in the repository, or to `~/.config/rheinewelt/paths.env` for all your checkouts. Each value is looked up in this order: shell environment, `.env.local`, `~/.config/rheinewelt/paths.env`, default. `GAME_PATHS_FILE=<file>` is read instead of the two files.

Do not set `AREA_HOME`, `AREA_WORLD`, `AREA_LIVE` or `BAKE_RAW` there: some tools behave differently as soon as these exist. They are given for a single run.

How to bake: [extending-the-world.md](extending-the-world.md).

## Troubleshooting

| What you see | Cause and cure |
|---|---|
| `world:get` stops with "no world is named" | No release yet. Use `--from` or `--manifest`. |
| `world:get --full` stops with "this pack has no whole city, only the start set" | The pack that your copy of the code names holds only the four tiles around Schloss Benrath, so there is no city in it to download. Your copy is older than the first pack with the whole city (2026.12.26). Sync your fork with `main`, then run `pnpm world:get --full` again. If you gave a pack with `--from` or `--manifest`, it is that pack that has no city. |
| The world does not fit the code, or `world:get` fetches an old version, in a fork | `region.json` names the pack that fits the code, so an old fork gets an old world. Sync your fork with `main`, then run `pnpm world:get` again (with `--full` if you have the whole city); only parts that changed are fetched. |
| `world:get` stops with "there is a world in this folder that world:get did not install" | You baked or copied a world there. Move the folder away and run the command again, or add `--replace` to have it deleted. |
| `world:get` says a link was "left alone" | Something of yours is at that place in `public/`, and the game uses it. Remove it and run the command again if you want the downloaded world. |
| Start screen: "Das Spiel konnte nicht geladen werden" | Usually `public/world` is missing or leads nowhere. Run `ls -L public/world`; you should see `manifest.json`. |
| The world ends after a few hundred metres; the console says "the larger world is not here, the four first tiles are used" | The whole city is not installed. This is normal with the start set. |
| A dark page listing content files and fields | A JSON file under `content/` or `regions/<id>/content/` is wrong. The list names each file and field. |
| Changes do not show up | Vite ignores everything under `.claude/`, `docs/`, `tests/`, `tools/`, `data/` and `worlds/`. In a git worktree under `.claude/`, restart the dev server after every change. |
| "Port 5174 is already in use" | Another server runs, perhaps `pnpm preview`, which uses the same port. Stop it or set `PORT=`. |
| A play test shows an old state | It used a server that was already running, maybe of another checkout. Use your own `PORT=`. |
| Tests fail with a timeout | A loaded machine is enough for that. Run the file alone before you believe it. |
| Far more tests run than you asked for | An option directly before the path swallowed it. Put the path first. |
| zsh: "no matches found" | Quote patterns: `--include='*.ts'`. |
| `timeout: command not found`, or `sed` behaves oddly | macOS has no `timeout`, and its `sed` is the BSD version. |
| Python: "No module named numpy" | Start the script with `uv run` instead of `python3`. |
