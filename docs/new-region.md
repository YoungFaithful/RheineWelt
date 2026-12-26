# A second region

**This has never been done.** There is one region, `de-0211-duesseldorf`. Nobody has started the game with another one, and nobody has baked a world elsewhere from zero. This page collects what is known from reading the code, what is in the way, and an order in which it could go. If you try it, correct this page with what you find.

**Contents:** [What a region consists of](#what-a-region-consists-of) · [How the engine picks it](#how-the-engine-picks-it) · [What works by configuration](#what-works-by-configuration) · [Düsseldorf still in the engine](#düsseldorf-still-in-the-engine) · [What the bake still assumes](#what-the-bake-still-assumes) · [Roadmap](#roadmap) · [Your first region](#your-first-region-untried) · [Three issues to pick up first](#three-issues-to-pick-up-first)

## What a region consists of

1. A folder `regions/<id>/` in this repository: settings, content, tests, notes, credits. What lies where: [regions/README.md](../regions/README.md).
2. A baked world, not in Git: a world pack that `pnpm world:get` unpacks into `worlds/<id>/` ([tools/world/README.md](../tools/world/README.md)).

The id is the folder's name, for example `de-0221-koeln`: country, dialling code or another short key, town, in small letters.

### `region.json`

| Field | Meaning |
|---|---|
| `id` | same as the folder |
| `title` | title shown to players |
| `name` | the town |
| `country` | two letters |
| `crs` | `EPSG:258` and the UTM zone, e.g. `EPSG:25832`. The game refuses anything else |
| `origin` | `{ "e", "n" }`: easting and northing in metres of x = 0, z = 0. Take whole kilometres near the middle of the first area; the bake names tiles by whole kilometres from here. It can never change once a world is published |
| `saveKey` | optional name of the save in the browser; leave it out, a key is made from the id |
| `texts.loading`, `texts.intro` | start screen |
| `world` | pin of the published pack, or `null` |

### The smallest set of content

The list is in [regions/README.md](../regions/README.md#the-smallest-region). In short: `game.json` with a start place and a vehicle, their places, a place with the id `siedlung-haustuer`, `barriers.json`, and every JSON file the code imports, with empty lists. "Empty" means the file of Düsseldorf with its lists emptied, not `{}`: the code reads the fields.

## How the engine picks it

`REGION=<id>` in the environment, for every command; the default is `de-0211-duesseldorf`.

- Vite and the tests replace `@region/` by the folder (`tools/region.mjs`, `vite.config.ts`). Python tools ask `tools/region.py`.
- One build contains one region. There is no choice inside the game.
- `pnpm typecheck` checks the default region only. Faults in your files show when the game starts, or in tests.
- `public/world` and the other links **do not follow `REGION`**. `pnpm world:get --region <id>` sets them; run it again when you switch back. The game does not notice a world of another town: it does not compare the origin in the world's `manifest.json` with `region.json`. You would drive through Düsseldorf with your own places somewhere in a field.

## What works by configuration

From reading the code, none of it tried with a second region:

- title, start texts, save key
- the origin and the UTM zone in the game (`src/core/coords.ts`)
- everything in `content/`, including lists that are empty; races may be empty too
- folders for worlds, `world:get`, `world:pack --id`, and the default folders of the bake tools
- tests of a region: `regions/<id>/tests/unit/` runs only for that region. The other way round it does not hold: **some tests in `tests/unit/` expect Düsseldorf's content** (the phone messages, 24 bottle spots, kitchens in Benrath) and will be red

Commands that always work on Düsseldorf, whatever `REGION` says: `pnpm check:places` (its path is in `package.json`), `tools/traffic/moved_lanes.py`, `tools/traffic/stop_places.py`, `tools/traffic/rail_ends.mjs`. For places use the long form:

```sh
REGION=<id> uv run tools/bake/bake.py --check-only --places regions/<id>/content/places
```

But that converts positions with Düsseldorf's origin, so its result is wrong until issue 1 below is done.

## Düsseldorf still in the engine

Checked in the code on 25 December 2026. Search for the name; no line numbers here, because they move. Paths are in `src/` unless they begin with `public/`.

| File | What | Belongs into |
|---|---|---|
| `game/street/catalogue.ts` | `DEALERS`, `TUNER`, `GARAGE`: places of car dealers, tuner, garage. The garage is not checked against the edge of the world | content |
| `game/street/jobs/trips.ts` | `LANDMARKS`: goals of taxi rides, and what passengers say | content |
| `game/street/jobs/bus.ts` | `TIGHT`: lines 778 and 779 take the short bus | content |
| `game/street/races/courses.ts` | `HOME`, `FAR`: districts for beginners, districts beyond the river | content |
| `game/street/flucht/places.ts` | `YARDS`, `HOMES`, `HEISTS` | content |
| `game/street/career/stevie.ts` | a bus of line 730 at Benrather Marktplatz | content |
| `game/street/camp/rules.ts` | `SITES`: camp sites | content |
| `game/blaulicht/session.ts` | `PLACES`: ids of police station, driveways, hiding places, home; the player's number plate | content |
| `game/blaulicht/index.ts`, `crash/claims.ts` | `SHOP`: the paint shop `lackiererei` | content |
| `core/names.ts` | transport operator, sights that keep their name, the prefix "Düsseldorf-" of stations | content |
| `player/parked.ts`, `vehicles/models/car-parts.ts` | number plates D, ME, NE. The first is also painted in a picture | region setting and picture |
| `vehicles/models/heavy.ts` | bus display "730 BENRATH S" | region setting |
| `vehicles/water.ts`, `audio/world/places.ts` | the river by its name "Rhein" (in `water.ts` any river wider than 100 m counts too) | a mark in the map data |
| `world/dressing/place-kit.ts`, `public/models/street/street.json` (`lamps`) | gas light as the default in side streets; the model of 222 gas lamps by map id | content |
| `world/weather/forecast.ts` | `AIR`: coldest and warmest air of each month on the lower Rhine | region setting |
| `world/weather/index.ts`, `game/street/clock.ts` | `FIRST_DAY`, `FIRST_HOUR`, `FIRST`: day and hour at which a new game begins | region setting |
| `world/look.ts` | `SUN_BEARING_DEG`, `SUN_ELEVATION_DEG`: the sun as it stood in the aerial photo of Düsseldorf | the world, with its photo |
| `water/bill.ts`, `world/weather/forecast.ts` | sentences that name the Rhine | texts |
| `traffic/rails/train.ts` | train type by the destination "Köln" | content |
| `world/sun.ts` | latitude, longitude and the German clock | from the origin; time zone in `region.json` |
| `world/light-clock.ts` | clock on the Rheinturm | stays, belongs to the landmark |
| `world/dressing/quarter.ts` | streets that are kept clean | content |
| `world/dressing/place-cars.ts` | more parked cars near Benrath station | content |
| `world/dressing/sign-facts.ts` | falls back to `public/models/signs/south` | region or world |
| `ui/map/data.ts`, `cheats/extras.ts` | labels of palace, park and sights | content |
| `ui/map/index.ts`, `ui/screens.ts` | credit to Geobasis NRW. **Legally needed for this data, and wrong for others** | the world's `credits` |

Beyond names there are German habits without a table yet: German texts in the code of the interface, right-hand traffic, German signs, markings, traffic lights and plates, euros, Christmas markets.

## What the bake still assumes

The tools in `tools/bake/` were written for one city, in this order: four tiles, four districts, the whole city.

### The origin

`351000, 5669000` and `EPSG:25832` stand as numbers in 14 Python files, the motorway tools not counted:

`bake.py`, `layers_common.py`, `roads_common.py`, `bridges_lib.py`, `transit.py`, `full_area/city.py`, `decks.py`, `lids.py`, `map.py`, `tilelist.py`, `landmarks/build.py` (all in `tools/bake/`), `tools/districts/bake.py`, `tools/jobs/places.py` and `tools/signs/facts.py`.

Easy to miss: the short forms `351` and `5669` in `full_area/chain.py`, `city.py`, `decks.py`, `map.py` and `stray_walls.py`, and the EPSG number alone in `osm_cut.py`, `osm_layer.py` and `barriers.py`. The motorway tools carry it too: `corridor.py`, `read_osm.py`, `read_power.py` and `terrain.py` in `tools/bake/motorway/`. Find them with

```sh
grep -rnE '351_?000|5669_?000|\b(351|5669)\b|25832' tools --include='*.py'
```

### The list of squares

`full_area/city.py` and `full_area/tilelist.py` write `tiles.json`, which everything else reads. They name Düsseldorf's districts, and `city.py` needs the finished list of the southern area. For another town write `tiles.json` with the script in [extending-the-world.md](extending-the-world.md#c2-add-squares); its tile numbers contain the origin too.

### Inputs without a script

The state's file listings, the outline of city and districts, the regional map file, laser points. How to get them by hand: [extending-the-world.md](extending-the-world.md#what-no-script-does).

### Tools for one place only

| Tool | Tied to |
|---|---|
| `bridges.py` | the first four tiles. Everywhere else `full_area/decks.py` does the work, and that is the one you want |
| `full_area/houses.py`, `chain.py` (`AREA_LIVE`) | an existing house kit. `facade_gen.py` makes one: its output has `kit/`. Whether the chain runs with a kit made just before is untried |
| `full_area/osm_all.py` (`SKIP`, `UNDER`), `ramps_hand.json`, the `*_overrides.json` | map ids in Düsseldorf. They do nothing elsewhere |
| `full_area/closed.json` | positions in Düsseldorf: empty its `lines` before you bake another town, or its concrete barriers appear there |
| `landmarks/*.py` | one building each. The shared parts (`geom.py`, `parts.py`, `city.py`, `gothic.py`) can be used again |
| `tools/districts/bake.py`, `tools/jobs/places.py`, `tools/signs/facts.py` | names and map ids in Düsseldorf |
| `transit_2005.py` and the line tools after it | the timetables of 2005. A region that shows today's lines needs `transit.py` only, plus a step into the game's form that does not exist |
| `facade_gen.py` | house styles of the Rhineland; it runs elsewhere, and the houses will look like Düsseldorf |

### macOS-only parts

- `cp -c` (copies without using space): `full_area/tunnel_addition.sh`, `tools/stable.sh`
- the font Arial from `/System/Library`: `layers_check.py`, `full_area/map.py`, `tilelist.py`, `tools/races/picture.py`

No longer macOS-only, but tried on macOS only, never on Linux: `full_area/chain.py`, `fetch.py`, `houses.py`, `publish.py` and `motorway/join.sh`. They read the free memory from `/proc/meminfo` where `memory_pressure` is missing, and copy the ordinary way where files cannot share their space; `bake.py` does the latter too.

## Roadmap

Each step leaves the game playable in Düsseldorf. Nothing here has begun unless an issue says so: `gh issue list --label "in progress"`.

### 1. First seams

No new town yet. The origin comes from one place; the area inputs have a script; the places in the table above move into region content; the credits come from the world; the game refuses a world with another origin. **Done when** a region with four tiles of open fields and empty lists starts and can be driven through.

### 2. Another town in North Rhine-Westphalia

Same state, so the same servers, file names, formats, licence and UTM zone. **Needs on top:** a new origin, squares, district outlines, kitchens and lines of that town, landmarks if wanted, somebody who knows the town, and the texts. This is the first region to attempt; the state's data is what the tools were written for.

### 3. Other German states

**Needs on top:** a small description per state, since each has a portal, licence, file names, tile sizes and formats of its own: ground heights, building models, aerial photos. For each product: where, how named, which licence, which credit. Some eastern states deliver in UTM zone 33 (`EPSG:25833`); the game can take it, the bake cannot yet. The 3D mesh for wall colours is a service of NRW: elsewhere colours have to come from another source or be invented (`--facades` is optional in `bake.py`). The surface heights decide how good trees and bridges get.

### 4. Other countries in Europe

Where a country publishes no fine heights and building models: OpenStreetMap for outlines and streets, and coarse terrain such as Copernicus (about 30 m between points). **Needs on top:** a ground source that is smoothed under streets; building heights from the map's `height` and `building:levels`, or estimated by kind; ground pictures without an aerial photo; `crs` outside the range `EPSG:258…`; signs, markings, plates, traffic lights and speed limits per country; texts in the language of the region, and so interface texts out of the code.

### 5. The rest of the world

**Needs on top:** left-hand traffic, which touches the lanes and turns of traffic, routes, races, bus stops, signs and the driver's seat; places where the map has gaps, so invented streets and houses that are marked as invented; other alphabets on signs and in fonts; map projections far from Europe; and legal checks per country for map data and images.

## Your first region (untried)

For a town in North Rhine-Westphalia, after step 1 of the roadmap. Before that, points 1 to 4 are possible for finding faults, with Düsseldorf's world behind them.

- [ ] An issue says who does it, on which branch, and what it touches ([CONTRIBUTING.md](../CONTRIBUTING.md))
- [ ] 1. `regions/<id>/region.json` with an origin on whole kilometres and `"world": null`
- [ ] 2. The smallest set of content: copy the files listed in `regions/README.md` from Düsseldorf and empty their lists; two or three places of your own, one named `siedlung-haustuer`
- [ ] 3. `REGION=<id> pnpm exec vitest run tests/unit/content.test.ts tests/unit/coords.test.ts --maxWorkers=1`. `coords.test.ts` holds test points of Düsseldorf and will fail with another origin; add points of your own to `regions/<id>/tests/unit/`
- [ ] 4. `REGION=<id> PORT=5180 pnpm dev`: does the start screen come, which names of Düsseldorf still show? Write them down
- [ ] 5. Four tiles, one state square, with a main road and houses, without a large bridge: [extending-the-world.md, c2](extending-the-world.md#c2-add-squares), into a folder of your own outside `worlds/`; then make `public/world` a link to it
- [ ] 6. `check_world.py`, `seams.py`, `drive_check.py`, `ride_check.py` on it
- [ ] 7. Compare known points on the map with the world: a mirrored or shifted world shows here
- [ ] 8. Places checked, drive around for ten minutes, look at the console
- [ ] 9. Credits: every source in the region's `CREDITS.md`, in the world's manifest and visible in the game
- [ ] 10. The whole town in rings, then lines, jobs and races ([region-content.md](region-content.md)), landmarks last
- [ ] 11. A world pack ([tools/world/README.md](../tools/world/README.md#building-a-pack); you need `--without-private-list`), handed over through an issue with the label `area: world`

## Three issues to pick up first

1. **One origin for all bake tools.** A module, say `tools/bake/frame.py`, that reads `origin` and `crs` of the region (`tools/region.py`) and offers the conversions and tile numbers; all of these files, the short forms and the bare EPSG numbers use it. *Done when* the search above finds no number outside it, and a re-bake of one square of Düsseldorf gives the same files as before.
2. **A script for the inputs of an area.** Give it an outline or a list of squares; it fetches the listings and district outlines politely, cuts the map, and writes `tiles.json` and `boundaries/city.json`. It replaces the names in `city.py` and `tilelist.py`. *Done when* it writes the same squares and files for Düsseldorf as today's list, and any other town in NRW works by name of its outline only.
3. **Düsseldorf's places out of the engine, and a region that is empty.** Move the tables marked "content" above into the region, check them in `content.ts`, compare the world's origin with `region.json` at the start, and add a tiny test region with empty lists that has to boot. *Done when* that region starts in a test and the search `grep -rn "Benrath" src` finds comments only.
