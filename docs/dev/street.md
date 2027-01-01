# The free-roam game (switch `street`)

Roam freely, earn money, buy vehicles at dealers, keep them in a
garage that gives every wreck back as new, run from the police (stars), and race. Races stand in the
world and start where one drives up to them. This is the game a player gets.

Code: `src/game/street/`. Tests: `tests/unit/street/`, `tests/play/street.spec.ts`.

## The switch

`street` is on for players. It is off in node (unit tests) and in a driven browser
(`navigator.webdriver`), so tests of the world, walking, shops, bottles and police run without races and career;
a test of this
part asks with `?on=street`. While it is on, `blaulicht`, `traffic`, `fullWorld` and `weather` are on
too unless the address turns one off (`?off=weather`).

## What there is

| Part | File | Notes |
|---|---|---|
| Prices, dealers, garage, start money | `catalogue.ts` | The player's garage is a real one (a building of the world with function 31001_2460); its mark and the vehicles one fetches stand on the drive before its door, which is kept free. Dealers are places from the open map data, named after their street. A dealer outside the loaded world does not appear. A car without a price is priced by its engine. `NEEDS` ties a car to a level of the career or to the won finale (the three racing cars); until then its row is grey and says why. |
| Wear | `damage.ts` | Health per vehicle id from sudden losses of speed. Below 50 % white smoke, below 22 % black smoke and less pull (`Car.power`), at 0 the engine is dead. |
| Race line | `races/line.ts` | The way along the roads as points every 3 m with the bend's radius; measures the player's progress. |
| Rivals | `races/rival.ts` | Kinematic: as fast as bend, brakes, engine and the road's grip allow; move aside, never ram. Shown with the player's car models, solid through `player.body.moveBox`. |
| Cutting the course | `races/rules.ts` (`gateStep`) | The points of a race count in their order only, and only when driven through (up to 22 m beside the middle of the road, on the motorway anywhere on the carriageway), from either side. Between two points, about 280 m on town streets, any way may be taken. Whoever leaves one out is told so, arrows and map lead back to it, his place stays at that point, and nothing after it counts, the finish least of all. No other penalty. Tests: `tests/unit/street/cutting.test.ts`. |
| Leading through a race | `races/line.ts` (`bendsOf`), `view.ts` (`Chevrons`), `src/game/route.ts` | The arrows on the road lie on the course itself, run on past the next point and stand closer in bends. Off the course (25 m) or after a point left out they lead back along the streets. Boards stand on the outside of tight bends (under 55 m radius) and of wide ones that have to be taken at less than 80 % of the speed one arrives with; a larger one stands where one has to brake. A low one marks the inside where a tight bend begins. None stands in the first 45 m after the start, on another part of the course, or where it hides the next one. |
| Police and races | `races/rules.ts` (`OVERLOOKED`), `index.ts` (`begin`, `showHeld`, `startAnew`) | While a race runs bumps into things and wheels on the grass bring no stars; people run into, speeding past a patrol and a blow against a police car do. In the very first race nothing counts. An arrest ends the race with a card of its own, shown when all talks are over; its restart asks the police for the towed car (`PursuitApi.freeVehicle`, greyed out while they do not offer it) |
| The rivals' cars | `races/lineup.ts`, `view.ts` (`dress`) | Which cars stand on the grid, and a plate for each that no other rival has; two of one model, and every model from a file, get a paint of their own. The dot on the map takes that paint where it can be told there |
| Rivals on the small map | `races/colours.ts`, `src/ui/map/rivals.ts` | A dot each: the paint of the car where it can be told on the map, else a colour from a list. The race sends them every frame with `race.field`. Pictures at race speed: `tests/play/race-guide.spec.ts`. |
| Rules of the six kinds | `races/rules.ts` | Sprint, Rundkurs (laps), Drift (points and medals), Blitzer (sum of speeds at the traps), Checkpoint (against the clock), Duell (two runs: hunt, then be hunted). |
| The races | `races/defs.ts` | Hand-made ones from `regions/de-0211-duesseldorf/content/races/hand.json`, the rest from the checked list beside it (`races/courses.ts`). A kind, a name, a prize and a few points on real streets; `world.route` finds the roads between them. |
| The career | `career/` | Switch `career`. Every race gets a level 1 to 4 by rule from the list of courses (`career/rules.ts`); only races up to the open level are offered (marks, maps, pause list, E key), three different races won open the next. Races on the featured streets (`star` in the list) are spread over the levels. Rivals, difficulty, prize and checkpoint pace come from the level; `guests` (racing cars in some of its races) and `last` (the one in the finale) take a place in the field. All numbers: `content/career.json`. What they mean in money and cars: `node tools/career/economy.mjs` (the head of the file says how). Jobs pay by the same levels (`jobs` in `content/career.json`, read in `jobs/pay.ts`). |
| The phone | `career/story.ts`, `src/ui/phone/` | Messages that lead through the career. Who writes what and when: `regions/de-0211-duesseldorf/content/phone.json` (condition `when`, `until` = missed its moment, `now` = does not wait; what each word means: `When` in `story.ts`). One at a time, only while no race, job, list or chase runs. Key X, L3 tapped, bag, page "Handy" of the pause menu; it uses the list menu, `src/ui/phone/style.ts` gives it its case. |
| Stevie's bus | `career/stevie.ts` | A bus of line 730 at Benrather Marktplatz, open once he has written (`stevie` in `regions/de-0211-duesseldorf/content/phone.json`); getting in carries the line on like any line bus (`jobs/carry.ts`). Three stops or the whole line are a shift: 15 % on top, once per day of the calendar. His messages are the only ones that come while a job runs (`shift`), and one comes again (`again`). His nickname is in `src/core/names.ts` (`contactName`). |
| Klingelstreich | `streich/` | Switch `klingelstreich`. On foot at a front door: E rings, at a block Q rings every bell. `homes.ts` reads doors, plates and windows off the loaded detailed houses (a home = a door with a bell plate; the 2 m door of works and schools does not count); no names, no numbers. `rules.ts`, pure: who is in by the hour, delay, what the resident sees (22 m, 17 m at night, only where he looks, line of sight), streak up to five-fold, a house's memory of five minutes, the bet. The street of the bet and what the neighbours say are in `regions/de-0211-duesseldorf/content/streich/`. Being seen emits `deed.done` `streich`, ends the streak and brings a telling-off, a short run or a call to the police (a note and some `aerger`; no patrol comes). Doors do not swing: a lit hallway is drawn over the leaf (`view.ts`). The best streak is saved, the running one is not. |
| The getaway van | `flucht/` | One more kind of job (`jobs/kind.ts`), switch `jobFlucht`. `places.ts`: the three jobs, the homes, the yards, each job with a `teaser`; one without ground stays away until its tiles are there. `getaway.ts`: the rules, pure; the biggest job, driven clean, pays about two won races of the career's level. `index.ts`: van, crew, bell, police. The robbery is never shown and nobody is hurt; victims are invented. |
| The door to vehicles, traffic and weather | `door.ts` | Made in `main.ts`; the only place that knows `Player`, `Cheats`, traffic and weather. |
| Everything together | `index.ts` | Marks in the world, the E key, lists, the race session, saving (section `street`). |
| Tuning, nitro, paint | `tuning.ts` | Stages for engine, tyres, brakes and nitro per owned kind, twelve paints, six colours for the wheels (materials named `rim`). Applied as factors on the car that exists (`Car.power`, `Car.brakeBoost`, `Car.gripAt`, own paint materials), again after every fetch. Nitro: Shift (action `sprint`) in the car. |

The tuning workshop (`TUNER` in `catalogue.ts`) has two places in order of preference; where the first is outside the
loaded world, it stands at the second.

Random races: in a car, the bag has "Zufallsrennen von hier": a way to a place 0.7 to 1.8 km off and one of the
kinds that go from A to B, rivals and prize by the car driven. No best time is kept for them.

Owned vehicles have fixed ids: `auto-1` for the Kombi one starts with, `own-<kind>` for the rest.
"Fetching" puts a new, sound one of that id in front of the garage and removes the old one wherever it is.

Stars are the stages of `blaulicht`, drawn as stars (`#pursuit.stars`). The part reports two offences to it:
`blech` for a hard crash and `auffaellig` for far too fast or racing (counts only in front of a patrol).

Weather: the player's vehicle feels it through `Car.weatherAt` (how strongly: `CAR.weatherGrip`); rivals take `door.weather(x, z).grip`
every frame, and the list at a race's start says when the road is wet.

## Known gaps

- `world.route` finds no way through some underpasses of the larger world (Hildener Straße east of
  x ≈ 1460, Schwarzer Weg between x ≈ 1050 and 1260, Forststraße / Am Schönenkamp in Hassels). The
  hand-made races avoid them. Check a new route leg by leg (way length against distance) before adding it.
- The dev server does not watch files below `.claude/`, so in a worktree there it has to be restarted after a change.
- Dealers at Sophienstraße, Urdenbach and Garath appear only when their place is inside the loaded world.

## Debug

`__game.game.street.test`: `start(id)`, `races()`, `give(kind)`, `hit(loss)` (negative mends).
`__game.state().game.street`: places, owned vehicles, health, results and the running race (with `aim`, the
point a test pilot steers at).
