# Region content

How to add or change what happens in a region: places, people, shops, races, jobs, lines, phone messages, markets, boats. The town itself (streets, houses): [extending-the-world.md](extending-the-world.md). A new town: [new-region.md](new-region.md).

All paths without another start are in `regions/de-0211-duesseldorf/content/`.

Marks: **run during development of 0211** · **read from code, not run by me** · **untried**.

**Contents:** [Rules for everything](#rules-for-everything) · [Positions](#positions) · [Which file holds what](#which-file-holds-what) · [Places](#places) · [People and shops](#people-and-shops) · [Pick-ups](#pick-ups) · [Barriers](#barriers) · [Districts](#districts) · [Races](#races) · [Job data](#job-data) · [Bus and tram lines](#bus-and-tram-lines) · [Phone and career](#phone-and-career) · [Boats, aircraft, markets](#boats-aircraft-markets) · [Before the pull request](#before-the-pull-request)

## Rules for everything

1. **Ids are permanent.** Saves, prizes, best times and other files refer to them. Never rename or reuse one, also not after deleting it. File name = id + `.json`.
2. **Nothing stands inside a building, on a road or in water.** `pnpm check:places` finds buildings for places and pick-ups; for the rest you look.
3. **Keep the interact key free.** Whatever stands at the same spot steals it. Stay 15 m from where the car starts and away from people, garages and race starts.
4. **Names.** Streets, districts, stops and landmarks keep their real names. Invented are: private persons, businesses the game makes up, and every business in a bad role (stolen from, selling shady things, victim of a crime). Such a business gets **no real name in the data at all**. A real business in a neutral role gets an invented name beside the real one; players see the invented one ([src/core/names.ts](../src/core/names.ts)). No logos.
5. **Text for players is German**, short, as people talk there. Code, comments, notes and commits are English. (`note` fields in old files are partly German.)
6. **Hand changes in generated files get lost** when the tool runs again. The table below says which files are generated. Change the tool's input, or say in the pull request that the file now holds a hand change.
7. Map data stays under ODbL 1.0: keep the `credit` field. If you add a file or a source, add it to the region's `CREDITS.md` and `LICENSE-ODbL.md`.

## Positions

Two kinds are in use:

- `[lat, lon]` in places and pick-ups
- `x, z` in metres everywhere else: x = easting − 351000, z = −(northing − 5669000). **North is −z.**

**Read a position in the game:** drive or walk there and type `window.__game.state().player.position` in the browser's console.

**World metres to latitude and longitude:**

```sh
uv run --with pyproj python -c '
import sys
from pyproj import Transformer
x, z = map(float, sys.argv[1:])
lon, lat = Transformer.from_crs(25832, 4326, always_xy=True).transform(351000 + x, 5669000 - z)
print(f"[{lat:.6f}, {lon:.6f}]")' 341.5 -862.3
```

prints `[51.160862, 6.873977]`.

**Directions** come in two forms: compass degrees (0 north, 90 east, clockwise) for `facing`, `bow`, `nose` and `to`; and `h` in `jobs/lines.json` in radians, `atan2(−dx, −dz)` of the direction of travel (0 = north, positive = towards west).

## Which file holds what

| File | Holds | Made by | Checked when the game starts |
|---|---|---|---|
| `game.json`, `barriers.json`, `places/`, `people/`, `shops/`, `pickups/` | start, invisible barriers, places … | hand | yes, by [src/core/content.ts](../src/core/content.ts) |
| `districts.json` | outlines and names of districts | `tools/districts/bake.py` | no |
| `races/candidates.json`, `races/carriageway.json` | race courses, free width along them | `tools/races/make.mjs` | no |
| `races/hand.json` | five races laid out by hand | hand | no |
| `races/motorway.json` | races on motorways, switched off | `tools/races/motorway.mjs` | no |
| `jobs/places.json`, `jobs/avoid.json`, `jobs/lines.json` | kitchens, taxi ranks, hospitals, goals; spots to avoid; bus turns for the job | `tools/jobs/*.py` | no |
| `traffic/lines.json`, `traffic/city-lines.json`, `traffic/tram-lines.json`, `traffic/rails/` | buses and trams of the traffic | `tools/traffic/` | no |
| `phone.json` | contacts and messages | hand | no |
| `history/boards/`, `history/awards.json` | history boards with text and sources, titles for reading them ([history.md](dev/history.md)) | hand | no |
| `air/stands.json`, `air/winch.json`, `water/moorings.json`, `market/places.json` | helicopters and planes, containers for the winch, boats, Christmas markets | hand | no |
| `camp/sites.json`, `camp/campers.json`, `waterside/fish.json`, `waterside/waters.json` | camp sites, the fish of river and lake, the names of the waters | hand | no |

"Checked: yes" means the game does not start and lists every fault with file and field; unknown fields are refused, except `note`. "No" means a fault shows as a crash or as nothing at all, so the unit tests matter more there. Items (`content/items/`), money (`content/balance.json`) and career numbers (`content/career.json`) hold for every region and lie in the repository's own `content/`.

Unit tests by path, always with one worker:

```sh
pnpm exec vitest run tests/unit/content.test.ts --maxWorkers=1
```

Many tests skip themselves without a world; see [setup.md](setup.md#unit-tests).

## Places

`places/<id>.json`. **Run during development of 0211.** Fields and their meaning: [contracts/content.md](contracts/content.md).

| Field | The loader wants |
|---|---|
| `id`, `name` | text |
| `label`, `spawn` | `[latitude, longitude]` |
| `facing` | number, compass degrees |
| `prop` | optional: `bakery` |

### Example: add a place

A real file, `places/allee-auffahrt.json`, the slip road from the gravel square to the avenue:

```json
{
  "id": "allee-auffahrt",
  "name": "Auffahrt zur Allee",
  "label": [51.160842, 6.874042],
  "spawn": [51.160842, 6.874042],
  "facing": 90
}
```

1. Stand where a person or the car shall stand, read x and z, and turn them into latitude and longitude (above).
2. Write `places/<id>.json`. `label` may lie inside a building, `spawn` must not.
3. `pnpm check:places`. It needs `uv` and the world that `node tools/paths.mjs` shows as `GAME_WORLD`. It prints one line per place:
   - `ok at world (…)`: fine
   - `INSIDE building …`: move it; the command fails
   - `WARNING … ground class`: water or railway ballast; look there
   - `outside the baked area … skipped`: **not checked**. `GAME_WORLD` is only the four centre tiles by default. For a place elsewhere: `GAME_WORLD=<absolute path of the full city> pnpm check:places`
4. Roads are not checked. Look at the spot in the game.
5. `pnpm exec vitest run tests/unit/content.test.ts --maxWorkers=1`

A place alone does nothing. It is used by a person, by a vehicle in `game.json`, as `startPlace`, or by code that names its id. **Do not delete or rename** places the code names: `siedlung-haustuer`, `lackiererei`, `polizeiwache`, `polizei-einfahrt-…`, `sperre-…`, `versteck-…`, `abschlepp-stellplatz`, `waschanlage`. Search first: `grep -rn "<id>" src tests regions`.

## People and shops

**Run during development of 0211.**

**Person**, `people/<id>.json`: `id`, `name`, `place` (id of a place); optional `model`, `color`, `smalltalk` (list of sentences). `schedule`, `group` and `talkByLevel` are accepted but nothing uses them.

**Shop**, `shops/<id>.json`: `id`, `name`, `keeper` (id of a person; one shop per person), `sells` (at least one `{ "item": …, "price"?: … }`); optional `greeting`, `buys`, `hours`.

- `price` may be left out if the item has one. Money is in euros, at most two decimals.
- `buys` lists item ids, or `kind:<kind>`; an item needs a `sellPrice`.
- `sellPrice` may be at most 60 % of the cheapest price in any shop. The loader refuses more, because it would print money.

To add a shop: place, then person, then shop. If it sells something new, first `content/items/<id>.json` (fields: contracts/content.md). Then `pnpm check:places` and

```sh
pnpm exec vitest run tests/unit/content.test.ts tests/unit/economy.test.ts --maxWorkers=1
```

Car dealers, the tuner and the garage are not shops of this kind. They stand in code: `DEALERS`, `TUNER`, `GARAGE` in `src/game/street/catalogue.ts`.

## Pick-ups

`pickups/<id>.json`, things that lie around and come back. **Run during development of 0211.**

`id`, `item`, `spots` (list of `[lat, lon]`), `maxActive` (whole number, how many lie there at once), `refillSeconds`, `refillDistance` (metres the player must be away); optional `model`.

Check: `pnpm check:places` covers the spots too. `tests/unit/economy.test.ts` expects 24 spots with 12 filled in `pfand-schlossviertel.json`; if you change that file, change the test.

## Barriers

`barriers.json`: walls only the **car** feels, for places it could fall into and not leave. Entries `{ "id", "note", "points": [[x, z], …] }`, at least two points; first = last closes the loop. Write a `note` that says why.

Check: `pnpm exec vitest run tests/unit/barriers.test.ts --maxWorkers=1`. It drives a car against them.

This is not how a street is closed. Visible concrete barriers that route finding knows belong to the world: [extending-the-world.md](extending-the-world.md#c3-correct-something-by-hand).

## Districts

`districts.json`: outlines and names for the map and the plate that shows where one is. **Run during development of 0211.** Generated; corrections go into the tables `NOT_HERE`, `RENAME`, `SKIP` of the tool.

```sh
eval "$(node tools/paths.mjs --sh)"
uv run tools/districts/bake.py --pbf <duesseldorf-regbez-latest.osm.pbf> --list      # all names, writes nothing
uv run tools/districts/bake.py --pbf <duesseldorf-regbez-latest.osm.pbf> \
  --out regions/de-0211-duesseldorf/content/districts.json --cache <scratch file>
pnpm exec vitest run regions/de-0211-duesseldorf/tests/unit/district.test.ts --maxWorkers=1
```

The map file is a download from Geofabrik. The tool shows the districts as of 2005.

## Races

**Run during development of 0211.** Courses are found and checked by a tool, not drawn by hand. Of eleven races laid out by hand, six had to go again because of kerbs, steps, a bollard and parked cars on the line.

- `races/candidates.json`: the courses. Kinds: `sprint`, `duel`, `speedtrap`, `circuit`, `checkpoint`, `drift`. Fields: [race-candidates.md](../regions/de-0211-duesseldorf/docs/race-candidates.md).
- Name, class, prize and number of rivals are **not** in the list. `src/game/street/races/courses.ts` works them out; the career level comes from `src/game/street/career/rules.ts`. In the game the id is `kurs-<id>`.
- `races/hand.json`: older races with all fields (`RaceDef` in `src/game/street/races/rules.ts`). Do not add to it unless the search cannot find what you need.

What the search reads, all in `regions/de-0211-duesseldorf/tools/races/`:

| File, key | For |
|---|---|
| `places.json`, `tours` | runs over named places: the way to ask for a certain race |
| `places.json`, `granted` | courses allowed although they miss one rule, with the reason |
| `places.json`, `wanted` | streets that should get a race |
| `places.json`, `featured` | The featured streets. The search prefers `streets` while no course runs along them; those in `must` until they have two. A course with at least 100 m on one gets `star` in `candidates.json`: a ★ before its name, first in the lists. `make.mjs … --featured-only` searches only for these |
| `places.json`, `avoid` | spots no course may touch: `x`, `z`, `r`, `why` |
| `places.json`, `titles` | course id → name, where the street does not say it |
| `retired.json` | ids that are gone and never come back |
| `motorway.json` | races on motorways (switched off) |

You need the full city as a world folder (`<world>` below; the installed `worlds/de-0211-duesseldorf/world-full` should do, untried) and an empty work folder outside the repository (`<work>`), always as absolute paths.

### Example: add a race

The race "Bergische Landstraße" came from this entry in `tours`:

```json
{"name": "bergische-landstrasse", "kinds": ["sprint", "checkpoint"], "street": "Bergische Landstraße", "metres": 5000,
 "gates": [[-1400, -9815, 700], [4100, -11400, 800]]}
```

It means: start near the first gate, end near the last (`x, z, radius`), at least 5000 m of it on that street, take the first kind that passes, try both directions. The sprint did not pass, so the course became `checkpoint-bergische-landstrasse`, 6957 m long.

1. Add your entry. `name` in small letters with hyphens; it becomes the id `<kind>-<name>`. Look that the id is neither in `candidates.json` nor in `retired.json`. For a circuit the last gate leads back to the first.
2. Add `"<kind>-<name>": "<title>"` to `titles` if the street's name is not what players should read.
3. Plan what stands in the streets. Long the first time, later only changed tiles; time not measured:

   ```sh
   node tools/races/solids.mjs <world> <work>
   ```

4. Search only for your entry and leave all others alone:

   ```sh
   node tools/races/make.mjs <world> <work> --keep --add-only --tours --only <name>
   ```

   The line `tour <name>: …` says what it found, or why nothing passed. Typical cures: larger radius, less `metres`, another kind.
5. `git diff --stat`. Expect your course in `candidates.json` and in `carriageway.json`. The tool also checks the old courses again and may write reasons into `misses`; if many old lines changed, your world differs from the one the list was made with. Then take the change back (`git restore` the two files), copy the old list to `<work>/try.json`, run step 4 with `--out <work>/try.json` added, and copy only your course over: its line from `try.json` and its entry from `<work>/sides-try.json`. Say so in the pull request.
6. Look at it: `uv run --python 3.12 tools/races/picture.py <work>/report.json <work>/courses.png`
7. Prizes and levels follow from the whole list, so look at the economy: `node tools/career/economy.mjs <work> <world>`. It prints per level which cars win, what an hour earns and what cars cost. There is no pass or fail; compare with the output before your change.
8. Update the figures: `python3 tools/races/report.py <work>/report.json`
9. Types and tests:

   ```sh
   pnpm typecheck
   pnpm exec vitest run tests/unit/street/street.test.ts tests/unit/street/career.test.ts tests/unit/race-passing.test.ts regions/de-0211-duesseldorf/tests/unit/market.test.ts --maxWorkers=1
   ```

10. Drive it. With the career on only races of your level are offered; `/?off=career` offers all.

**Many new races** (for a new part of the world): `tools/races/steps.sh <world> <work> 4 --wide 60 --add-only`. If the world is not published yet, add `--needs <its name>`; when it is, `make.mjs <world> <work> --settle` takes that mark away. `RESUME=1` in front goes on after a stop. Lists of closed ways go in with `--closed a.tsv,b.tsv`.

**A race has a fault:** cure the road, or add the spot to `avoid` and run step 4 without `--tours --only`. Never edit `via` and keep the old `length`: the tool takes a course without `length` as moved by hand and measures it anew.

## Job data

**Run during development of 0211**, but the inputs are not published. You make them from the map first:

```sh
eval "$(node tools/paths.mjs --sh)"
AREA_HOME=$GAME_DATA/city uv run tools/bake/full_area/map.py --city --no-preview      # writes $GAME_DATA/city/map/pois.json
```

It needs `osm/area.osm.pbf`, `tiles.json` and `boundaries/city.json` in that home ([extending-the-world.md](extending-the-world.md#c2-add-squares)).

| Wish | Change | Then run |
|---|---|---|
| kitchens for deliveries (`kitchens`), with an invented name each | word lists in `tools/jobs/places.py`; missing in reality → OpenStreetMap | `uv run tools/jobs/places.py --pbf $GAME_DATA/city/osm/area.osm.pbf --pois $GAME_DATA/city/map/pois.json --out regions/de-0211-duesseldorf/content/jobs/places.json` |
| a hospital (`hospitals`) | `HOSPITALS` in the same tool: map id → plain name, invented name; `BAYS` if the ambulance shall stand elsewhere | same |
| taxi ranks (`ranks`), taxi goals (`goals`) | from the map; leave-out lists `NOT_THERE` and others in the tool | same |
| places the special delivery must never lead to (`avoid.json`): schools, day nurseries, playgrounds, youth centres | from the map | `uv run --script tools/jobs/avoid.py --pois $GAME_DATA/city/map/pois.json --out regions/de-0211-duesseldorf/content/jobs/avoid.json` |

Without the inputs a small correction by hand is possible; say so in the pull request, and change the tool's table as well where there is one. Fields of a kitchen: `id` (map id), `type`, `ware` (`pizza doener asia burger essen`), `name`, `invented`, `special`, `district`, `street`, `x`, `z`. With `"special": true` there must be **no** `name`. `x, z` is the house; the game finds the kerb itself.

Check: `pnpm exec vitest run tests/unit/street/jobs.test.ts --maxWorkers=1`, then take the job in the game.

Known goals of taxi rides that are written in code: `LANDMARKS` in `src/game/street/jobs/trips.ts`.

## Bus and tram lines

The lines are those of 2005 in the south and today's in the north; how they were found: [transit-2005.md](../regions/de-0211-duesseldorf/docs/transit-2005.md). One line lies in up to three files:

| File | Used by | Form |
|---|---|---|
| `jobs/lines.json`, `turns` | the job at a marked first stop | `ref`, `to`, `ring`, `stops` `{name, x, z, h, s}`, `line` `[x, z, x, z, …]` in metres |
| `traffic/city-lines.json`, `lines` | buses in the traffic, and the job when one takes over a bus on its way | `ref`, `mode`, `to`, `stops` `{name, s, side}`, `steps`: decimetres from point to point |
| `traffic/lines.json`, `lines` | the four centre tiles, buses with a timetable | as before with `line`, cut at the edge of the tiles |

`s` = metres along the line; stops are sorted by it. **`s` differs between the files**, because their lines begin at different points. `h` = direction of travel.

What the job drops: a stop farther than 12 m from a road for cars, and stops outside the loaded world. A turn with fewer than 4 stops left is not offered.

### Example: add a bus line stop

Line 730 towards Freiligrathplatz has `{"name":"Börchemstraße","s":3807,"side":"right"}` and then `{"name":"Forststraße","s":4271,"side":"right"}` in `city-lines.json`. This adds a stop "Beispielhalt" between them at x 247.9, z −1588.3. The script was run on a copy of the files; the result was not driven.

1. Stand at the kerb where the bus shall stop, on the right side in the direction of travel, and read x and z. A 12 m bus must stand straight there.
2. Save as `stop.py` outside the repository:

   ```python
   import json, math, sys
   from pathlib import Path

   content = Path("regions/de-0211-duesseldorf/content")
   ref, to, name, x, z = *sys.argv[1:4], float(sys.argv[4]), float(sys.argv[5])
   write = "--write" in sys.argv

   def along(p):
       """Metres along the line, metres off it, heading there."""
       s, best = 0.0, (1e9, 0, 0)
       for (ax, az), (bx, bz) in zip(p, p[1:]):
           dx, dz = bx - ax, bz - az
           n = math.hypot(dx, dz)
           if n:
               k = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / n / n))
               best = min(best, (math.hypot(ax + dx * k - x, az + dz * k - z), s + k * n, math.atan2(-dx, -dz)))
           s += n
       return best[1], best[0], best[2]

   def points(line):
       if "steps" not in line:
           return list(zip(line["line"][::2], line["line"][1::2]))
       out, px, pz = [], 0, 0
       for dx, dz in zip(line["steps"][::2], line["steps"][1::2]):
           px, pz = px + dx, pz + dz
           out.append((px / 10, pz / 10))
       return out

   short = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
   for file, key in (("jobs/lines.json", "turns"), ("traffic/city-lines.json", "lines"), ("traffic/lines.json", "lines")):
       f = content / file
       d = json.loads(f.read_text(encoding="utf8"))
       for line in d[key]:
           if (line["ref"], line["to"]) != (ref, to):
               continue
           s, off, h = along(points(line))
           if off > 5:
               print(f"{file}: left out, {off:.0f} m off the line")
               continue
           stop = {"name": name, "x": x, "z": z, "h": round(h, 2), "s": round(s)} if key == "turns" else {"name": name, "s": round(s), "side": "right"}
           line["stops"] = sorted([*line["stops"], stop], key=lambda q: q["s"])
           i = line["stops"].index(stop)
           print(f"{file}: {s:.0f} m along, between", [q["name"] for q in line["stops"][max(0, i - 1):i + 2]])
       if write:
           text = short(d) if key == "lines" else '{"credit": ' + short(d["credit"]) + ', "turns": [\n' + ",\n".join(map(short, d["turns"])) + "\n]}\n"
           f.write_text(text, encoding="utf8")
   ```

3. In the repository's top folder, first without `--write`:

   ```sh
   python3 stop.py 730 Freiligrathplatz Beispielhalt 247.9 -1588.3
   ```

   ```
   jobs/lines.json: 4039 m along, between ['Börchemstraße', 'Beispielhalt', 'Forststraße']
   traffic/city-lines.json: 4044 m along, between ['Börchemstraße', 'Beispielhalt', 'Forststraße']
   traffic/lines.json: left out, 600 m off the line
   ```

   "Left out" for `traffic/lines.json` is right for every stop outside the four centre tiles. If the neighbours are wrong, the line passes twice; correct `s` by hand.
4. Again with `--write`. `git diff --stat` must show one changed line per file.
5. The other direction is a line of its own with its own `to`: repeat it with a position on the other side of the street.
6. Tests:

   ```sh
   pnpm exec vitest run tests/unit/street/line.test.ts tests/unit/roam.test.ts tests/unit/race-passing.test.ts regions/de-0211-duesseldorf/tests/unit/market.test.ts --maxWorkers=1
   ```

7. Drive the line in the game.

**Your stop is lost when the lines are made anew**, because the tools can move stops but not add any. A table of added stops in `tools/traffic/stop_places.py` would end that.

**Other changes to lines**

- *Move a stop:* `PLACES` in `tools/traffic/stop_places.py` ((line, destination, stop) → x, z). *End a line earlier:* `ENDS` there. Then `python3 tools/traffic/stop_places.py --write`. This changes `city-lines.json` only.
- *A road was moved by hand:* `python3 tools/traffic/moved_lanes.py --write`.
- *Make all anew* (run during development of 0211; needs the regional map file, see the first lines of each script): `tools/bake/transit.py` → `tools/bake/transit_2005.py` → for the job `tools/jobs/lines.py`; for the traffic `tools/traffic/lines.py`, and `city_lines.py` → `north_lines.py` → `moved_lanes.py --write` → `stop_places.py --write`, in this order.
- *Trams and trains:* `tools/traffic/rails.py` writes `traffic/rails/lines.json` and `traffic/tram-lines.json`, then `tools/traffic/rail_ends.mjs` the turning loops in `traffic/rails/ends.json`. A railway line over the whole built area: `tools/bake/transit.py --area=<x0,z0,x1,z1> --rails-only` with a folder of its own as `--out`, then `RAILWAYS=S6 tools/traffic/rails.py <that folder> <joined world> regions/<id>/content/traffic/rails/lines.json <joined world>/bridges`: it replaces that line and leaves the others. Then the platforms of its stations: `uv run tools/traffic/stations.py <that folder> <joined world> <lines.json> regions/<id>/content/traffic/rails/stations.json`; what stands on them is laid out in that tool, and `SKIP` there names stations that stay flat. Heights are in the lines, so run them again after the ground or a bridge changed. Tests: `tests/unit/rails.test.ts`, `tests/unit/tram-ends.test.ts`, `tests/unit/cab.test.ts`, and the region's `tram-lines.test.ts`.

What the job wants from a vehicle: [dev/line-job-interface.md](dev/line-job-interface.md).

## Phone and career

**Run during development of 0211.** `phone.json` has `contacts` (id → name) and `messages`. The numbers of the career (races per level, cars, prizes) are in `content/career.json` for all regions, its rules in `src/game/street/career/`.

A message:

```json
{"id": "karte", "from": "pascalito", "when": {"minutes": 5}, "until": {"level": 2},
 "text": "Fahr rum, die Stadt geht erst beim Fahren auf. Benrath, Urdenbach, Hassels, Garath: Überall steht wer am Start. Hat ja keiner was vor. Drück M."}
```

| Field | Meaning |
|---|---|
| `id`, `from`, `text` | required; `from` is a contact |
| `when` | what must be true. All conditions at once; `any: [ … ]` = one of them is enough |
| `until` | once this is true, the message has missed its moment |
| `now` | does not wait for its turn |
| `shift` | comes also while the player drives a bus on duty |
| `again` | comes again each time |
| `car` | kind of car that `{wagen}` stands for |

Conditions: `level`, `wins`, `on: [level, n]`, `lost`, `raced`, `minutes`, `chased`, `tuned`, `euros`, `affords`, `owns`, `job`, `after` (id of another message), `ready`, `champion`, `stevie`, `camp`, `any`. Their meaning: `When` in `src/game/street/career/story.ts`. In the text `{rennen}` becomes the nearest open race, `{finale}` the last race, `{wagen}` the car.

Rules, checked by `tests/unit/street/story.test.ts`:

- at most 160 characters **after** the marks are filled in
- 25 to 50 messages altogether; there are 49 now, so whoever adds two changes the test or drops one
- `after` names a message that stands earlier in the file
- the first message keeps its words

Tie messages to progress, not to the calendar. Then:

```sh
pnpm exec vitest run tests/unit/street/story.test.ts tests/unit/street/career.test.ts --maxWorkers=1
```

If you change prizes or levels in `content/career.json`, run the economy tool as for races (step 7).

## Boats, aircraft, markets

**Run during development of 0211.** All written by hand and imported directly: a missing field does not stop the start.

| File | Entry | Check |
|---|---|---|
| `water/moorings.json` | `{id, name, x, z, bow?}`. `bow` = compass degrees of the nose at a jetty; without it the boat lies along the bank | `tests/unit/water.test.ts`: every mooring in the world floats and can be reached |
| `camp/sites.json` | `{id, name, x, z, water}`. `x`, `z` = the fire; `water` = compass degrees from there to the water. Flat, dry ground that a car can reach | `tests/play/camping.spec.ts` drives to every site |
| `camp/campers.json` | `lettering`: plain capitals on the side of the camping estate's roof tent, the same in every build. `stands`: `{id, name, x, z, nose, tent?}`, where one stands ready; `nose` = compass degrees, `tent: "brown"` = the brown shell | `tests/unit/vehicles/camper.test.ts` reads it; look at each place in the game |
| `camp/residents.json` | The long-term campers: per camp site its name (`name` invented, `real` for private builds), `board`, `kiosk`, `wash` as `[x, z, compass]`, `flags` as `[x, z]`, `strollers` = people on its lanes; `text` = lettering. `camp/pitches.json` beside it is **written by** the region's `tools/camp/pitches.py` | `tests/unit/campers.test.ts` |
| `hall/cars.json` | `stands`: `{id, kind, x, z, nose}`, the special cars that stand locked in one place; `kind` = id in `src/vehicles/kinds.ts`, `nose` = compass degrees | `tests/unit/street/hall.test.ts`; look at the places in the game |
| `waterside/fish.json` | `{id, name, kg: [small, largest], in: ["river", "lake"], when?: "night" or "day", often, pull, shape: {slim, back, belly, fins}, word}`. `often` = against the others, `pull` = 1 for a perch, `word` = what is said when it is caught | `tests/unit/street/waterside.test.ts` |
| `air/stands.json` | `{id, kind: "helicopter" or "plane", name, x, z, nose}` | no test for the places; look. A plane needs a free runway ahead |
| `air/winch.json` | `containers`: `{id, x, z, nose}`, light containers the helicopter can carry; `zones`: `{id, x, z, r}`, places that `winch.set_down` names when a load comes to rest there | no test for the places; look |
| `market/places.json`, `season`, `markets` | `season`: first and last day of the year, `["11-22", "12-30"]`; each market `{id, name, style, tree?: {x, z, h}, pyramid?: {x, z, h}, carousel?: {x, z, r}, wheel?: {x, z, r, to}, huts: [{x, z, to, w, kind, name?, style?}], tables: [x, z, …], lanes?: [{at: [x, z, …], w}], lanterns?: [[x, z], …], arch?: {x, z, to, w}, fronts?: [[x, z, x, z, height], …], strings: [[from, to], …]}`. `style` is one of `Style` in `plan.ts`, where every field is explained; `lanes` = where people stroll; `fronts` = house walls that get warm light, the square on the right hand going along. `to` = compass degrees the counter faces, `w` = width; `kind` is a key of `KINDS` in `src/world/market/plan.ts`; a string of lights ends at `"tree"`, at a hut (`"h0"`) or at a free post (`"p0"`) | the region's `market.test.ts`: nothing stands in a house, a tree, a road, a bus stop or a race |

Copy an entry nearby and change it. Moorings and stands show up only within about 300 m, so go there.

## Before the pull request

- [ ] `pnpm check:places` for places and pick-ups, on a world that contains them
- [ ] the unit tests named above, by path
- [ ] `pnpm typecheck`
- [ ] seen in the game: found on the map, reached by car, the interact key does what it should
- [ ] no private person's name, no logo, no real business in a bad role
- [ ] generated file changed by hand? Say so
- [ ] what you did not check, say that too
