# Architecture

How the parts fit together, read from the code on 25 December 2026. File formats and interfaces are in [contracts/](contracts/), details of single parts in [dev/](dev/).

## Three layers

```
src/ + content/        engine: code, and rules for every region       in git
regions/<id>/          one town: places, lines, races, texts          in git
worlds/<id>/           the baked 3D world of that town                downloaded, not in git

        build time (Vite)                     run time (browser)
regions/<id>/ --@region--> src/ + content/ --> page --fetch--> /world, /world-full, /overview, /audio/world
                                                               (links in public/ to worlds/<id>/)
```

Code and region content are bundled together, so one build is one region. The world is fetched while the game runs. Some of Düsseldorf is still in the engine's code: [new-region.md](new-region.md).

Every address of a file under `public/` goes through `dataUrl()` (`src/core/base.ts`): `dataUrl('/models/x.glb')`. So a build with Vite's `--base` runs in a sub-folder of a web address too. `tests/unit/base.test.ts` finds addresses that go past it.

| Folder | What |
|---|---|
| `src/core/` | types, events, switches, content loader, coordinates, saves, settings |
| `src/world/` | loading and drawing the world, look, weather, plants, street furniture, road network |
| `src/player/`, `src/vehicles/`, `src/water/` | physics, walking, driving, flying, boats, swimming |
| `src/traffic/`, `src/signals/`, `src/cyclists/`, `src/people/` | everything else that moves in the street |
| `src/game/`, `src/crash/` | rules, money, races, jobs, career, police, damage |
| `src/ui/`, `src/audio/` | interface, sound |
| `src/cheats/`, `src/perf/` | tools for testing and measuring |
| `tools/` | bake, world packs, race search, measurements; not part of the game |

## Start

`index.html` holds a canvas (`#view`), a layer for the interface (`#ui`) and loads `src/main.ts`. Its `boot()` does this in order:

1. creates the event bus and the save service, and loads and checks the content
2. creates renderer, scene, look, weather and camera
3. loads the models, creates `World` and `Player` (with the physics)
4. creates the game, the interface, radio, phone, sounds, crash and cheats
5. publishes `window.__game`, the hook for tests
6. looks for `/world-full/manifest.json`; without it the switch `fullWorld` goes off
7. calls `world.load('/world-full')` or `world.load('/world')`

When the world is there it raises `area.ready`. Traffic, traffic lights, walkers and cyclists are made then, and the start screen lets the player begin, which raises `game.start`.

Each picture runs `picture()`: input, physics in fixed steps of 1/60 s, game rules, sound, weather, everybody else in the street, then drawing.

Parts talk through events (`src/core/events.ts`) and through the interfaces in `src/core/types.ts`. Who owns what: [contracts/runtime.md](contracts/runtime.md).

## Region

The environment variable `REGION` picks the folder; the default is `de-0211-duesseldorf`. `tools/region.mjs` makes the alias `@region` from it for Vite. `src/core/region.ts` reads `region.json`: id, title, coordinate system, origin, texts of the start screen, save key and the pin of the world pack. TypeScript always checks the default region, because `paths` in `tsconfig.json` cannot follow a variable. More: [regions/README.md](../regions/README.md).

## Content

`src/core/content.ts` takes `balance.json` and `items/` from `content/`, and `game.json`, `places/`, `people/`, `shops/`, `pickups/` and `barriers.json` from the region. It checks ids, references and prices. If anything is wrong the game does not start and the page lists every fault with file and field.

Other files are imported directly by the part that uses them and do not pass this check: `content/career.json`, `content/crash.json`, and the region's races, jobs, traffic lines, phone messages, districts, moorings, aircraft and markets. Formats: [contracts/content.md](contracts/content.md).

## Coordinates

Metres, right-handed, y up. x = easting − origin e, z = −(northing − origin n), y = height above sea level. North is −z. The origin and the UTM zone come from `region.json`; Düsseldorf uses EPSG:25832 with e 351000, n 5669000. `src/core/coords.ts` turns latitude and longitude into world metres.

A heading in code is in radians: 0 looks north, positive turns left. Content files and the test hook use compass degrees; `compassToHeading` converts.

The bake tools have the same origin written into them. Changing it in `region.json` alone does not move a baked world.

## World

`src/world/world.ts` reads `manifest.json` of the world and loads its tiles of 500 m. There are two ways:

- **All at once:** the four tiles of `/world`, when `fullWorld` and `tileLoading` are off.
- **By distance:** `/world-full` through `src/world/tiles/stream.ts`. The street map of all tiles is read at the start, so routes work everywhere. Tiles come within 400 m and go beyond 750 m, less at low quality (`tiles/rules.ts`). Solids come before the picture, and work is cut into small slices (`tiles/pace.ts`).

The far view (`src/world/overview/`) shows simple tiles round the detailed ones. It is only drawn: no collision, no streets. At night its houses have lit windows, worked out in their material from the place on the wall.

Ground (`ground.ts`, `heightgrid.ts`), streets (`streets.ts`), houses (`houses.ts`; those far away have windows lit at night too, worked out in their material), bridges (`bridges.ts`) and landmarks (`landmarks.ts`) come from baked files. Trees and grass (`vegetation/`) and fences (`barriers/`) are drawn from baked lists. `roads.ts` holds the road network and `routing/` finds ways on it. Formats: [contracts/world.md](contracts/world.md).

**Dressing** (`src/world/dressing/`) puts out street furniture, signs, parked cars, graves, weeds and graffiti. A web worker plans them tile by tile from the map data; nothing of it is stored in the world pack except the map data it starts from.

**Look** (`src/world/look.ts`) owns sun, sky, shadows, haze, ambient occlusion, bloom and the three quality levels. Without a choice by the player, `src/core/steady.ts` moves between medium and low by the frame times it sees. Night is in `night/`, weather in `weather/`, leafless trees in `season.ts`.

## Switches

`src/core/switches.ts` lists every part with its default. A part asks `isOn('<name>')` once at the start. `PLAYER` in the list means: on for people, off in node and in a browser driven by a test. Most names of the free-roam game depend on `street`, which also turns on police, traffic, weather and the full world.

To add one: a line with a comment in that file, `isOn` in your part, a bullet in [dev/switches.md](dev/switches.md).

## Player, vehicles, physics

`src/player/physics.ts` owns the only physics world (Rapier). It does not know three.js, so the same code runs in unit tests. `player.ts` holds walker, current vehicle, camera and input. `car.ts` is Rapier's ray-cast vehicle; `profiles.ts` has the numbers of each car.

`src/vehicles/kinds.ts` lists every kind of vehicle. Two-wheelers, boats, helicopter, plane and lorries are cars with other numbers and, where needed, a class of their own. `src/water/` covers swimming, sinking cars, moored boats and the current.

Input is bound to named actions (`src/core/actions.ts`), with keys in `src/player/input.ts` and controller buttons in `src/core/controller.ts`.

## Traffic and people

`src/traffic/sim.ts` moves vehicles along the lanes (`lanes.ts`), without drawing or physics. `index.ts` connects it with world, player and picture. City buses are in `roam.ts`, trams and S-Bahn in `rails/`. `src/signals/` runs one clock for all traffic lights. `src/cyclists/` puts bicycles into the same simulation. `src/people/` has the figures and the walkers. `src/traffic/street.ts` steps them all in a fixed order, so that cars and people avoid each other.

## Game

`src/game/index.ts` holds people, shops, bag, money and bottles, and decides what the E key does. Inside it:

| Part | Where | What |
|---|---|---|
| Street game | `src/game/street/index.ts` | free roam: garage, dealers, tuning, wear, calendar; catalogue in `catalogue.ts` |
| Races | `street/races/` | six kinds; courses from the region's `races/candidates.json` and `hand.json` |
| Jobs | `street/jobs/`, `street/flucht/` | delivery, taxi, ambulance, bus and tram lines, getaway; each registers as a kind (`kind.ts`) |
| Career | `street/career/` | four levels of races; numbers in `content/career.json` |
| Phone | `street/career/story.ts`, `src/ui/phone/` | messages from the region's `phone.json` |
| Camping | `street/camp/` | pitches, fire, sleep |
| Police | `src/game/blaulicht/` | pursuit, hiding, paint shop; [dev/pursuit.md](dev/pursuit.md) |
| Crash | `src/crash/` | damage and what gives way; numbers in `content/crash.json`; [dev/crash.md](dev/crash.md) |

**Economy.** `wallet.ts` keeps money in whole cents; content files use euros. Repairs and fines are in `content/balance.json`, start money of the street game and vehicle prices in `catalogue.ts`, race prizes and the growth of job pay in `content/career.json`. `tools/career/economy.mjs` works out what an hour of play earns per level.

More: [dev/street.md](dev/street.md).

## Interface and sound

`src/ui/` is plain HTML over the canvas: start screen and pause menu ([dev/menu.md](dev/menu.md)), display ([dev/hud.md](dev/hud.md)), map and radar (`ui/map/`), phone. Texts name keys through `prompt()`, so that keyboard and controller each show their own.

`src/audio/mixer.ts` is the one mixing desk, `radio.ts` the car radio, `audio/world/` the recorded sounds from `/audio/world`. Sound starts after the first click, because browsers ask for that.

## Saves

Everything lies in the browser's `localStorage`:

| Key | What | Code |
|---|---|---|
| `saveKey` of the region, else `rheinewelt.save.v1.<id>`; Düsseldorf: `suedwaerts.save.v1` | the saved game, in sections | `src/core/save.ts` |
| `suedwaerts.settings.v1` | picture quality, controller | `src/core/settings.ts` |
| `suedwaerts.radio.v1` | car radio; a folder of own music is kept in IndexedDB `suedwaerts.radio` | `src/audio/` |

`suedwaerts` is an old name, kept so that nobody loses progress. Each section of the saved game has one writer; the list is in `save.ts`.

## Performance

`?on=perf` times each system and counts what it draws (`src/perf/index.ts`). A system appears there through its `perf.watch(…)` line in `src/main.ts`. Tools and how to read them: [dev/perf.md](dev/perf.md).
