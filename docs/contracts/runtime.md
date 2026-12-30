# Contract: how the parts work together at run time

Describes what is built. The types are in `src/core/`; this file says who owns what. A change
here touches several parts at once: name it in the **Touches** line of your issue.

## Parts and what they may touch

| Part | Folder | Owns | Gets from `main.ts` |
|---|---|---|---|
| Core | `src/core/` | coordinates, event list, **action names and `prompt()`** (`actions.ts`), money format, save service, content loader, shared types, **models by file** (`models.ts`) and placeholder figures | — |
| World | `src/world/` | loading, visible ground and buildings, instanced objects (`props.ts`), **the look** (`look.ts`), `groundAt`, **the road network** (`roads.ts`) | scene, events, renderer, models |
| Player | `src/player/` | **the physics world**, walker, car, camera, keyboard and mouse | scene, camera, canvas, events, save, content, `groundAt`, models |
| Game | `src/game/` | people, dialogue flow, money and things, shops, list menus, pick-ups, shop fronts, beacon, the way to the goal (`route.ts`), progress | scene, events, `WorldApi`, `PlayerApi`, save, content, models |
| Interface | `src/ui/` | everything drawn as HTML over the picture | `#ui` element, events, save (read only), `WorldApi` (read only, for the map) |

As a rule parts import from `src/core/` and from their own folder. They talk through
the events below and through `WorldApi` / `PlayerApi` (`src/core/types.ts`).
`src/main.ts`, `package.json` and `src/core/` are shared by all: add only the lines that register your part.

## Coordinates and headings

- World frame as in `world.md`: metres, x east, z south, y up (height above sea level).
- A **heading** is in radians: 0 looks north (−z), positive turns left (towards
  west). It equals three.js `rotation.y` of a model that faces −z.
  `headingToDir(h) = (−sin h, −cos h)`.
- Content files give `facing` as a **compass bearing in degrees** (0 north,
  90 east). `compassToHeading(deg) = −deg·π/180`. The content loader converts.

## Physics

- One Rapier world, owned by Player (`src/player/physics.ts`), fixed step
  **1/60 s**. Only `main.ts` calls `player.fixedUpdate(dt)`; nobody else steps
  physics or adds bodies.
- World hands collision to Player through `addTile(TileCollision)`,
  `removeTile(id)`, `setRoads(roads, railBarriers)` and `setBounds(bounds, minY, maxY)`, in this order. The player is spawned
  only after `area.ready`, so nothing moves before the collision exists.
- The ground is one Rapier heightfield per tile, buildings one triangle mesh
  per tile. Verified facts (tests in `tests/unit/`):
  - heightfield: columns run along +x, rows along +z, storage is
    column-major, each cell is split along the diagonal from `(i+1, j)` to
    `(i, j+1)`; `groundAt` and the visible ground use the same split
    (`groundAt` differs from off-grid physics rays by less than 0.1 mm);
  - **never cast rays to find the ground**: 43 % of rays aimed exactly at grid
    points miss. Use `groundAt`.
  - vehicle controller: up axis y; axle `+x`; a positive engine force drives
    towards local −z; a positive steering angle turns left;
    `currentVehicleSpeed()` is not used (its sign depends on a setting).
- The walker is a capsule with Rapier's character controller; gravity is added
  by Player. An invisible wall stands 1.5 m inside the edge of the loaded area.
- Drawing interpolates between the last two physics steps.
- Safety nets: walker and car are put back when they are below `groundAt`; the
  car rights itself after 1.2 s on its side or roof (or wedged and not moving).
- **R** puts the car upright on the centre line of the nearest car road within 60 m, heading
  along it the way it was roughly facing; on foot the same with roads and paths. The spot must
  be level (`isLevelGround`), clear of buildings and barriers and have open sky above; otherwise
  the next spot along the roads is tried. Pressed again without having moved, it takes a spot at
  least 8 m further on. Without a road in reach it goes back to the last safe positions, one per press.

Car-only barriers: `setBounds` also builds the invisible barriers from `regions/de-0211-duesseldorf/content/barriers.json`
and those along the railway tracks (`Physics.setBarriers`), so World must call it after all tiles are loaded. They are in
collision group `G_BARRIER`, which only the car's body collides with; the walker, the camera
and the wheel rays ignore them. A saved car position inside a closed barrier loop is replaced
by the car's parking place.

Objects: `TileCollision` optionally carries `posts` (upright cylinders: trunks, lamps, bollards),
`boxes` (benches, shelters, hedges) and `keepOut` (crowns and hedges for the camera). Posts and
boxes are in collision group `G_OBJECT`: they stop the walker and the car's body; wheel rays and
the camera ignore them. `keepOut` is not physics: `Physics.foliage.clear()` (`src/player/foliage.ts`)
shortens the follow camera to stay out of leaves, but never below 60 % of its distance; a crown
that still contains the camera thins out in the picture.

Real streets: `TileCollision.streetVertices/streetIndices` (raised pavements, kerbs, islands) are
triangle meshes in the collision groups `G_KERB` (what one drives and walks on) and `G_KERB_FACE`
(faces steeper than 25°). Walker, car body and the follow camera meet both; wheel rays ignore the
faces, because a single ray on a 45° face pushes the whole car sideways: a kerb is a step to a wheel. Height questions have two answers: `groundAt` is the bare terrain, `standAt`
is what one stands on (terrain or raised pavement). Put figures, furniture and plants on
`standAt`; Player gets it as its `groundAt`. A carriageway is drawn slightly above the terrain:
add `roadLiftAt` when **drawing** soles or tyres, never in physics.

Cars: what differs from car to car is one record in `src/player/profiles.ts` (`estate`, `hatch`, `sport`, `offroad`): wheels, weight, pull,
power, top speed, grip, brakes, driven axle, slide behaviour, lean, full scale of the speed dial, seat and bonnet view.
There is one vehicle the player drove last (`player.car`) and up to nine parked ones (`src/player/fleet.ts`, `player.addCar(kind, spot)`,
`player.cars()`): getting in takes the nearest and makes it "the" car. `player.swapCar(kind, spot?)` replaces that one (model, profile, physics body) and the
save remembers the kind (`vehicles[id].profile`). `Car` moves by physics except for three helpers that keep it forgiving:
the tail is held at `slideLimit` without the handbrake, the front wheels turn a little into a slide (`catchSlide`), and
handbrake + gas + lock below 9 m/s turns the car on the spot (`donutRate`). There is no speed cap: `Car` works out the air drag that leaves a car at `maxSpeed` with `power`, so a car may pass 300 km/h. The handbrake locks an axle (`AxleLock` in `tyres.ts`, also meant for two-wheelers): grip goes within 0.05 s and returns over 0.3 s. A car at rest with its brakes on, or with nothing pressed, is tied to its spot. `Car.lean` is for drawing only: the model's
`body` leans, wheels and the painted shadow stay on the ground. The body uses continuous collision detection.

Grip: `gripAt(x, z, y)` (`y` = height of the wheel, so that a bridge over water is a road) gives `SURFACE_LOOK[class].grip` under each wheel; the tyre friction is
multiplied with the profile's grip and by `grip ^ CAR.gripPower` (front 1, rear 2.5, so that the tail goes first on gravel and
grass). Asphalt has grip 1 and drives as before. Rain and snow come on top through `Car.weatherAt(x, z)` (`weather.gripAt`),
weighted with `CAR.weatherGrip`: the same share off both axles, the pedal brake and the lock the driver gets, so the tail stays in line.

Other vehicles (`src/vehicles/`): `kinds.ts` is the plain list of every kind, cars included: id, German name, maker (invented),
doors, ways out, camera distances, dial scale, real height, sounds, controller layout, `make()` and `view()`. Ids: `bicycle`, `bmx`,
`moped`, `moped_tuned`, `motorbike`, `van`, `lorry`, `tipper`, `bus`, `rowboat`, `motorboat`, `helicopter`. All of them are `Car`s with
other numbers (`profiles.ts` there) and, where needed, a subclass: `TwoWheeler` (balance, lean, legs, hop, wheelie, falling off:
`player.thrown`, never hurt), `Tipper`, `ArticulatedBus` (second body on a joint), `Boat` (only on the map's water, moored when
empty, river current, no brakes on the motor boat), `Helicopter` (setting `hardFlight`, on the controls page, takes its helpers away). To Player they are what a car is: mode
`car`, `vehicleGauge()`, `player.entered_vehicle` (now with `kind`, and `radio: false` where there is none), `player.left_vehicle`.
`exitVehicle()` says false in the air and on an edge; in the middle of a lake it lets the player into the water (with `swimming` off: false). `sprint` held = sprint, wheelie, tipper bed; tapped = hop.
Drawing: `draw.ts` puts any vehicle's picture onto its body; `VehicleView.rider` sets the figure's hands and feet on bars, pedals and oars.

Flying (`src/vehicles/air/`, asked by Player through `player.air`; switch `fliegen`): helicopters and planes stand ready at the
places of `regions/de-0211-duesseldorf/content/air/stands.json`; `Player.flying` is true off the ground, `Player.inAircraft` whenever one sits in one. High up nothing is
made solid in a hurry (`Aircraft.high`). Where squares are missing the helicopter stops and the plane turns back.

Water (`src/water/`, asked by Player through `player.wet`; switches `swimming`, `motorBoats`, `current`): the walker and
the wheels go along the water's surface as on land, and everything about the depth is worked out and drawn.
`Swimmer` takes the place of `walker.fixedUpdate`: wading below 1.3 m, swimming from there on (1.3 m/s, sprint 2.0),
strength, `jump` at a quay wall climbs its rungs. Without strength, or carried to the edge of the world, he is put on the
bank downstream. `Afloat`: a car in more than 0.9 m floats, drifts, sinks and stands on the bank again after 11 s.
Both raise `player.washed_ashore { what, x, z }`; `src/water/bill.ts` takes the money. `Moorings` (`regions/de-0211-duesseldorf/content/water/moorings.json`) puts a
motor boat at its place while the player is within 260 m, as a `guest` of the fleet: not saved, not counted, until he
takes it. `Water.current(x, z)` is the one answer to how the water moves (`stream.ts`: the Rhine), `Water.depth(x, z)` to how deep it is.
The ground class (`firmAt`) keeps jetties dry.

**R** prefers a spot where no wheel stands on a kerb or pavement, and takes any other valid spot
only if there is none.

Railway barriers are made from `rails` by `railBarriers` (`src/world/roads.ts`): a closed loop
around each stretch of track, 1.6 m to both sides, narrower beside a lane so that 0.5 m next to
the road stay free, and open where a car road of the same level crosses or carries the track.
Tracks marked `embedded`, bridges and tunnels get none.

## Roads (`src/world/roads.ts`, offered through `WorldApi`)

A graph of all `roads`: every corner of a line is a node, found by its position, which joins
junctions and the pieces cut at tile borders. `use` is `'car'` or `'foot'`. Cars are kept off
footways, paths, steps, cycleways and pedestrian areas; tracks are allowed but expensive.

| Call | Gives |
|---|---|
| `nearestRoad(x, z, { for, maxDistance? })` | point on the centre line, `heading` along the road (as drawn; the other way is + π), `class`, `name`, `width`, `distance`; or null. Bridges, tunnels, closed and private roads are left out, because nobody can be put there |
| `roadSpots(x, z, { for, maxDistance })` | the same for points every 3 m along all roads in reach, nearest first |
| `route(from, to, { for })` | always a way, never null. `for`: `walk` (`foot`), `bicycle`, `car`, `heavy` (lorry, bus), `boat`, `fly` — one row each in `src/world/routing/profiles.ts`. `parts` in order: `{ profile, across, points, length }`; `across` = over open ground, round what stands there; what a vehicle cannot reach is a last part with profile `walk`. `points` `{x, z, y}` = the part along the roads (`y` = height of the bridge deck, null = use `groundAt`), `length` = the whole way, and the gaps between start / goal and the road with "nothing in between". `from.y` starts on the bridge one stands on |
| `addSolids({ boxes, posts, bounds })` | the Player tells the network about hedges, bollards and the end of the world before the first route |

- One-way streets are **not closed** against their direction, only four times as expensive.
  Traffic rules (turn restrictions, U-turns) are not known.
- `readStructures` compares the roads with the solid buildings. Where a wall stands across a road
  (bridges in the building data have solid walls and piers), a route goes there only if there is no other way.

## The far view and loading by distance (`src/world/overview/`, `src/world/tiles/`)

Three switches (`src/core/switches.ts`); a player has `overview` and `fullWorld`, tests have none of them:

- `overview`: simple tiles of the whole area (`public/overview`, a link) stand round the detailed ones. A tile is
  drawn from one source only, but for a tile whose detailed ground is laid ahead (switch `groundFirst`): the far
  houses stand on it until the whole tile shows, the far trees until its detailed trees do (they are planted and drawn
  ahead of the houses). `farParts` in `rules.ts` says which parts show, and
  `TileStream.tellFar` alone tells the far view. In the air far trees stand up to the end of the far view, on the
  ground up to `trees` of the quality level. `rules.ts` holds distances and the limits per quality level. Display only, no collision.
- `tileLoading`: `TileStream` loads and drops detailed tiles by distance; brings the far view along.
- `fullWorld`: reads `public/world-full` instead of `public/world`, always with loading by distance. Without
  it the game falls back to the four tiles. `pnpm world:get` makes these links (`tools/world/README.md`).

With loading by distance:

- Heights, solid triangles, street map and ground classes of ALL tiles are in memory from the start. `groundAt`,
  `standAt`, `surfaceAt` and `route` answer for the whole world, loaded or not. `World.isLoaded(x, z)` says whether
  the tile there is drawn and solid.
- A tile in the picture is **light** or **full** (switch `lightTiles`, `src/world/tiles/level.ts`). Light: baked streets, simple
  houses, plants, fences and all their solids; no kerbstones, street kit, parked cars or fronts of houses. `isLoaded` and
  `solidIn` are true for both, and the far view steps back for both. `World.isFull(x, z)` says whether the details are there:
  ask it before reading `houses.chunks` for windows and doors. When a light tile is raised, `onSolid` is called again,
  because parked cars and posts came. `stats().light` lists the light ones, `coming` also names a tile being raised.
- The terrain is solid everywhere. Walls, decks, kerbs, posts and trees come with the tile.
  `World.secure(x, z)` makes them at once where they are missing; Player calls it in every physics step and before
  he puts anybody anywhere. Whoever moves a body of his own far from the player calls it too.
- The order (`tiles/rules.ts`): up to 90 km/h by distance and the next 8 s. Faster, the course counts: the tiles he
  drives through in the order he gets there, those beside it after them; from 130 km/h only a strip of 150 m to
  each side is built. A tile he has mostly crossed before it could stand waits for the next one; its ground comes all the
  same, 6 s before he gets there, unless he leaves the tile before the ground could lie. In the air the course is the straight line ahead.
- What he has passed is given up (switch `giveUp`; `givenUp` and `passed` in `tiles/rules.ts`). Every try to bring in a tile has an
  `AbortSignal` with the reason `LEFT_BEHIND` (`src/world/give-up.ts`). A loader that works for one tile hands the signal to `fetch` and
  `readModel`, pauses with `resting(breathe, signal)` and leaves the cleaning to `TileStream.clear`. It is no failure: no warning, no longer
  wait before the next try. A worker job is ended by its ticket (`Cancel` in `src/world/files.ts`) and answers all the same.
- A step of more than 750 m is a jump (`jumped` in `tiles/rules.ts`; switch `giveUp`). Until the tile he came down on is in the picture, or waits for
  nothing but the plan of its street kit, it is built alone: of the rest only what it needs of its eight neighbours is read. What was begun elsewhere is given up, however little is left. The old tiles leave
  the picture at once and are taken apart later; if he comes back before that, they are shown again.
- What he has left standing (his car) wants tiles only while he is within 1000 m, and they go when he is farther than 1500 m (`LEFT`). The
  tile it stands on stays as it is, and solid.
- A picture gives 5 ms to loading, 12 ms when somebody fast reaches a tile within 9 s that is not whole, 18 ms when he
  reaches one without ground within 4 s. Taking dropped tiles apart has 0.5 ms of its own (`await tidy()`), more when several wait.
- Loaders called while the game runs pause with `await breathe()` (`tiles/pace.ts`) between steps. Without
  streaming it does nothing.
  Long pure work is a generator that yields every few milliseconds (`Steps`): `await paced(steps)` runs it with
  pauses, `atOnce(steps)` in one go, with the same result.
- Materials made for one tile carry `userData.perTile = true`: they are freed with it.
- **Street kit, traffic signs and parked cars** (`streetKit`, `signs`, `parkedCars`): `DressingPlanner` has a worker
  (`dressing/worker.ts`) plan one tile at a time, the tiles near the player first and always ahead of the loader;
  a tile waits for its own plan only. A plan depends on nothing but the tile and its eight neighbours
  (`dressing/tile-plan.ts`: the rules run over the tile and 120 m round it, what lies outside is thrown away). So
  a rule there must not count things in the whole world, number them, or follow a street further than about
  350 m; `tests/unit/tile-plan.test.ts` compares with everything planned at once.
  Solids (`Physics.addThings`), copies (`Dressing.bring`, `reveal`, `drop`) and lamp light belong to a tile. What was
  knocked over goes with its tile (`Knocks.dropped`) and stands again when it is back. `Dressing.inPicture()` counts.

## What Game may ask of World and Player

Besides position, view and vehicle calls (`src/core/types.ts`):

| Call | Meaning |
|---|---|
| `setRunFactor(f)` | multiplies walking and running speed (shoes, coffee) |
| `setInputMode('normal' \| 'arcade')` | in `arcade` nobody walks, drives or recovers; look and fire arrive as `input.aim` once per frame (used while the player hides from the police) |
| `vehicleGauge()` | `{ kmh, reversing, handbrake, scaleKmh }` of the vehicle in use, null on foot; real horizontal speed of the body |
| `setCamera(pose \| null)` | fixed camera (`x, y, z, heading, pitch, fov?`), or back to the player |

## Models: swappable by file

Rules for every model: metres, y up, the model faces −z, origin at the feet
(people) or on the ground between the wheels (vehicles), glTF binary (`.glb`).

Nothing in the game builds a figure itself. Player, Game and World ask
`Models` (`src/core/models.ts`) for a model **by id**. `Models` reads
`public/models/manifest.json`; if the id has a file, the GLB is loaded and
swapped in, otherwise — or when the file is missing or broken — the placeholder
shape from `src/core/placeholders.ts` stays. To replace a placeholder, put the
file under `public/models/` and add one entry; no code changes.

```json
{
  "people": {
    "player":          { "file": "people/player.glb", "scale": 1, "clips": { "idle": "Idle", "walk": "Walk", "run": "Run" } },
    "frau-sommerfeld": { "file": "people/woman-01.glb" },
    "default":         { "file": "people/man-01.glb" }
  },
  "vehicles": {
    "auto-1":  { "file": "vehicles/hatchback.glb", "scale": 1, "wheels": ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"] }
  },
  "props": {
    "tree-lime": { "file": "props/tree-lime.glb", "scale": 1 }
  }
}
```

| Section | Id looked up | Fields | Notes |
|---|---|---|---|
| `people` | `player` for the player; for a person the `model` field of its content file, else the person's id; then `default` | `file`, `scale` (default 1), `clips` (clip names for `idle`, `walk`, `run`, `sprint`; default: those names), `clipsFile` (clips come from this shared file), `far` + `farAt` (simpler copy on the same joints from that distance, default 18 m), `speeds` (m/s each moving clip covers at normal speed) | skinned models are cloned per person; the player shows idle, walk (< 2.4 m/s), run (< 4.9 m/s) or sprint, each clip sped up or slowed to the real pace; people stand in `idle` |
| `vehicles` | the `model` field of the vehicle in `regions/de-0211-duesseldorf/content/game.json`, else the vehicle's id; then `default` | `file`, `scale`, `wheels` (node names: front left, front right, rear left, rear right) | each wheel node: origin in the middle of the wheel, axle along x. The game takes the four nodes out of the file's tree and places, steers and spins them from the physics. Without `wheels` the whole file is the body. **The physics size of the car does not come from the file** (`profiles.ts`: wheel positions and radius per car; `CAR` in `car.ts`: body box 1.8 × 4.0 m). A node `contact_shadow` stays flat when the body leans. |
| `props` | the `model` field of an entry in the props list | `file`, `scale`, `to` (metres up to which `file` shows, default 90), `levels` (cheaper files for farther away: `[{"file", "to", "shadow"}]`) | see `world.md`, "Instanced objects". Ids of the street furniture: `lamp-gas lamp-gas-bent lamp-gas-twin lamp-modern bench bin bollard bicycle-stand shelter post-box advertising-column info-board picnic-table traffic-signal bus-stop boulder recycling-container street-cabinet`; without a file the shape built in `src/world/shapes/` shows. Any other id without a file is a grey post. The size that stops the player is `BODY` in `src/world/furniture.ts`, not the file. |

Props are drawn per cell of 80 m; a cell changes its detail level as a whole (`src/world/cells.ts`).

### The people pack and the walkers (`src/people/`, switches `figures` and `walkers`)

- Off: everything as in the table above. `figures` on: the player and the named people come from
  `public/models/people/` (`cast.ts`: who is which figure). `main.ts` calls
  `models.figures.beforeDraw(scene, camera)` before each picture; only there are joints moved, and
  only of figures in the picture. Near and far model by distance, `DETAIL.people` scales it.
- `walkers` on: people on pavements and paths (`mix.ts`: who, where, at what hour, how many per
  quality). For other parts, on the object `createWalkers` returns: `near(x, z, radius)` gives
  positions, radii and speeds (m/s, x and z); `setBoxes(boxes)` takes everything that drives (position
  of the middle, heading, speed along it, half width, half length). The list is kept, not copied:
  change its values each step or hand over a new list. The player's own vehicles are included already.
- `setDay` on walkers and cyclists, each step from `main.ts`: the hour of the game's clock (`src/people/hour.ts`: day or
  night asked for by a cheat overrules it, a race holds it), and what `weather.people()` wishes: pace on foot, share of cyclists.
- `setOthers(people)`: people with rules of their own (riders off their bicycles, officers). `setLights(walk)`:
  with the switch `signals`, `SignalPlan.walkAcross`: people start to cross at green only, and finish what they began.
- Vehicles out of the street (`src/traffic/taken.ts`, on the traffic object): `takeable(x, z, r)` lists cars, vans, buses
  and bicycles that stand or crawl, and patrol cars and the police motorbike that stand, each with its `type`; `take(id)`
  gives a `TakenCar` (`src/player/parked.ts`) or null, removes it at once and lets its driver out as a walker (an officer
  stays with the police, `Session.take`). `id` = `traffic <n>`, n = `Vehicle.id`, or `patrol <id of the unit>`; `crash.adopt`
  takes both, a patrol car is always sound. Its place stays taken for a second, or until a player's vehicle stands there:
  put that one there in the same step. A bus line gets a new bus at its start, out of sight. `seen(x, z)` / `seenBy(x, z)`
  tell whether anybody looks. `take` raises `street.taken` with `by: 'driver'`, for the police `'officer'`.
- Patrol cars reach walkers and traffic through `stepStreet`. They get the outlines of the traffic near them as people
  (`radius: 0`) through `patrol.setPeople` and brake for them; after 45 s of standing (15 s in a chase) they take no notice for 4 s.
  They brake for the rivals of a race (`setRivals`) the same way; for rivals `traffic.obstacles` has the traffic and the police.
  `traffic.setCourse(() => points)` while a race runs: the course from the leader on; no new car or bus is put within 4.5 m of it
  (who is there already drives on; trams keep to their timetable). `null` ends it.
- Nobody in the traffic stands for good. One rule for going backwards (`TrafficSim.backUp`): of vehicles that wait for
  each other, face to face or at a junction, the youngest car with room backs up as far as 6 m after 8 s (reasons `back`,
  `lets`), not twice within 20 s nor three times
  within two minutes, never a bus on its line, a tram, a train or a bicycle. One whose way has no continuation
  turns round, or is gone after 6 s once nobody looks. Where two lanes become one, whose nose is further back holds (`zip`).
- At the start and after a jump of the player the buses of the lines are already spread along their way. `takeable` lists the
  nearest vehicle first.
- Cyclists jump aside for rivals as for the player; `krach` is only the player's.
- `walkers` and `traffic` move only through `stepStreet` (`src/traffic/street.ts`), in the frame loop and
  in `__game.advance` alike: walkers see the cars, then the cars see the walkers. Whoever adds something
  that drives or walks hands it in there. No vehicle of the simulation rolls into a `Person`, whatever its brakes
  say (`Vehicle.roll`); no walker steps into a box. `y` (optional, on both) keeps bridge and road apart.
- A walker is never run over: he jumps aside; where he cannot, or while he lies on the ground, a
  solid box stops the car. Never put `near()` people into physics yourself.
- Ways come from `RoadApi.route` for walkers, moved onto the raised pavement (`ways.ts`).

## Plants

`src/world/vegetation/` draws the files in `public/vegetation/` (made by
`tools/assets/vegetation-viewer`); if they are missing the game runs without plants.
- Three mesh levels and a far card per tree, chosen by distance and tree height (`LEVELS` in
  `forest.ts`); grass within 26, 40 or 60 m by quality (`GRASS` in `grass.ts`, `DETAIL` in `main.ts`). It keeps off the
  streets as they are drawn (`src/world/street-cover.ts`) and gets lower towards every border.
- Cars, parked and driving, keep their full model down to 40 drawn pixels of height (`src/world/near-cars.ts`).
- World hangs an object marked `isLOD` into the scene (`ViewDriven` in `world.ts`); three.js calls
  its `update(camera)` once per picture. Nobody else has to call the plants or the props.
- Shadows: plants near the camera cast through extra light meshes that exist only in the shadow
  pass; far trees and grass are `userData.shadow = 'receive'`.
- The strength of the sun behind leaves is `SUN_LIGHT` in `world.ts` and must follow look.ts.
  `World.setNight()` switches it. Grass takes its colour from `SURFACE_LOOK` (`groundTone` in
  `ground-info.ts` repeats the formula of `surfaces.ts`: change both together).

## Landmark models and street furniture rules

- `src/world/landmarks.ts` draws the manifest's `landmarks` (format: `world.md`). The simple level
  loads with the world; the detailed one is fetched 0.8 s after `area.ready` and shown within
  `farDistance`. Detailed meshes are on `LAYER_DETAIL` (shadows in the nearest band only); the
  simple level throws the far shadows through stand-ins on `LAYER_SHADOW_FAR`.
  `World.landmarks[i].detailed` tells whether the detailed level is in (pictures wait for it).
- Window glass glows with `World.setNight()`. The floodlight positions in the landmark's own
  manifest are not used yet.
- `furniture.ts` leaves rule-invented objects (`furniture.json`) out of mapped parks, gardens
  and nature reserves: there only mapped objects stand.
- **Sizes of loaded models.** Files with packed (quantised) point positions come out of the
  loader with a stored size of zero and are then dropped from the picture whenever their centre
  leaves it. Every loader of such files (landmarks, later bridges, school, station) calls
  `measureBounds(root)` from `src/core/bounds.ts` after loading. `tests/play/visible.spec.ts`
  walks 72 views and fails when anything inside the picture is not drawn.
- **Bridges** (`src/world/bridges.ts`): draws `bridges/{tile}/bridges.glb` of the manifest's `bridges`.
  Kinds the streets know (asphalt, kerbs, paving, rails, lines) are drawn through
  `Streets.structure()` with the streets' materials, at every distance; the rest (concrete, brick,
  steel, railings) has its own weathered materials. `Passages` (src/world/passages.ts) cuts the passages of
  `edit.json` out of all house materials; `Streets.loadTile(…, edit)` drops street triangles
  under structures and lowers pavements with the edited ground. `World.stats.bridgeTriangles`.
  Known gap: `R` (recover) and every placing by `groundAt` put a car on the ground below a deck.
- Signals and lamps mapped inside a carriageway are set beside all streets there and behind the kerb (`furniture.ts`,
  `stats.movedOffRoad`) while the street kit is switched off.
- **Street furniture and parked cars** (`src/world/dressing/`): `place-kit.ts` and `place-cars.ts`
  decide what stands where (pure, the same on every visit, checked against the exact lanes in
  `tests/unit/dressing.test.ts`); `layer.ts` draws it, one instanced mesh per model, level and part,
  refilled when the camera moves. In the game only with the switches
  `streetKit` and `parkedCars` (`src/core/switches.ts`, or `?on=streetKit,parkedCars`); off, `furniture.ts`
  draws its simple shapes. Finer switches: `dressing/switches.ts`. Models and their data
  (`knock`, `mass`, `breakSpeed`, collision, distances) come from `tools/assets/street/publish.mjs`.
  Each object has an id and a body of its own (`TileCollision.objects`; pivot at its foot):
  `Physics.object(id)`, `Physics.removeObject(id)`, `World.dressing.show(id, visible)`,
  `InstanceLayer.move(id, matrix)`. `World.keepFree`, set before `load`, keeps start places clear.
  A missing model file leaves the simple shapes of `furniture.ts`.
- **Graves** (`dressing/place-graves.ts`, `dressing/grave-look.ts`; `DressingPlan.graves`): invented rows along the mapped
  ways of every area of kind `cemetery`, planned per tile with the rest of the street kit. Plain stones without names or
  inscriptions; Jewish cemeteries and war graves have stones only. Upright stones are solid and stand fast, beds are not.
  Switch `graves` (needs `streetKit`): `?off=graves` leaves out the drawn graves and their solid stones.
- **Knocking over** (`src/player/knock.ts`, hung into `Physics.onStep` by `main.ts`): objects flagged
  `light` (bins, bicycles, small signs; list `LIGHT` in `dressing/index.ts`) are fixed bodies until a
  car would reach them above their speed; then they become loose bodies of their weight, at most 30
  moving at once. Not saved: after a reload everything stands again. `__game.knocks()`.
- Each landmark part (name = part + material) changes between its far and near level on its own:
  near within `farDistance x share` of the part's box, `share` from the quality table below.

## The look: one module

Everything about how the picture is lit and finished lives in `src/world/look.ts`: renderer
set-up, colour management, tone mapping (AgX) and exposure, the sun, the sky with clouds, sky
light (an environment map made from that sky), haze, cascaded sun shadows, ambient occlusion,
bloom, anti-aliasing and the quality settings. `src/world/surfaces.ts` holds the materials of
ground, roofs and walls.

- `main.ts` calls `createLook(renderer, scene)` once, `look.resize()` on window changes and
  `look.render(scene, camera)` once per frame. **Nobody else creates lights, fog, render
  targets or post-processing**, and nobody sets `scene.environment` or `scene.background`.
- **Units:** linear light; a white matt surface facing the full sun is about 1.0 before tone
  mapping (sun intensity 3). Use physically based materials (`MeshStandardMaterial`) with
  plausible surface colours — asphalt about 0.1, grass 0.1–0.15, white plaster 0.6–0.7 in
  linear light. Vertex colours and material colours are linear; colour textures are tagged sRGB.
- **Sun:** compass bearing 230°, 47° above the horizon (`SUN_BEARING_DEG`, `SUN_ELEVATION_DEG`),
  measured from the aerial photo's own shadows, so real-time shadows fall on the photo's.
  `look.sunDirection` is the unit vector towards the sun.
- **Shadows are automatic.** Any mesh with a lit material that is added to the scene is found
  before the next picture and casts and receives sun shadows. Opt out with
  `mesh.userData.shadow = 'receive' | 'cast' | 'none'` (set it before adding). The look hooks
  into each lit material's `onBeforeCompile` (yours is kept and called first) — set your own
  hook before the mesh enters the scene and do not replace it afterwards.
- **Cut-out materials** (leaves, fences): use `alphaTest`, not `transparent`, so they write
  depth and cast shadows with holes.
- **Haze** replaces three.js's fog for every material that has `fog: true` (the default):
  exponential with distance, coloured like the sky at the horizon in the viewing direction.
- **Cheap far shadows:** the sun's shadow bands beyond the nearest are redrawn only every 2nd /
  4th picture (at once when the view turns away). Costly detail stays out of them: meshes on
  `LAYER_DETAIL` (4) only are drawn in the picture and the nearest band; a simple stand-in on
  `LAYER_SHADOW_FAR` (2) only is drawn in the far bands and never in the picture (the houses do
  this; trees should too). Layer 0 = everything else, as before.
- **Night:** `look.setPreset('night' | 'day')` (moonlight from the sun's side, dark sky and
  haze, higher exposure). Game asks for it with the event `look.preset`; `main.ts` passes it on. Lamps are
  `PointLight`s without shadows added by whoever owns the lamp.
- **Deeper night:** event `look.night` with `who` and `level` (1 = the usual night, 0.35 = hardly more than the
  lamps), `level: null` when done. The lowest level asked for counts; moon, sky and haze go back, lamps stay.
- **Light of something far away** (fireworks, a burning roof, lightning): `burstLight.set(x, y, z, r, g, b)` in
  `src/world/night/fire-light.ts`: direction towards it and colour with strength, black = out. One for the whole game, no
  lamp of three.js, no shadow; keep it weak.
- **Light of a fire and of blue lamps** (same file): `fireLight.set(x, y, z, strength, reach?)`, warm, at a place, 16 m unless `reach`
  says more; `fireLight.blue(x, y, z, angle, strength, reach?)`, two beams that turn with `angle`. Strength 0 = off. One of each for the
  whole game, no lamp of three.js, no shadow. Off costs one comparison per pixel each.
- **Dusk:** `look.setPreset('dusk')` (sun just gone, windows half lit); also as `look.preset` event.
- **Weather** (`src/world/weather/`, switch `weather`): hooks in through
  `look.extend()`, the only extension point. It adds one block to every lit material's shader, so a
  new material needs nothing; `material.userData.weather = 'none'` leaves one out. Others read
  `weather.getWeather()`, `gripAt`, `sight`, `people`, `sound` and the events `weather.changed` and
  `weather.thunder`; code fixes the sky with `setWeather(state, { now: true })` … `release()`.
- **Ground near the camera** (`surfaces.ts`): within 26–46 m the ground is drawn from tiling
  materials chosen by the tile's ground-class picture `surface.png` and tinted by the photo;
  the photo alone further away. `SURFACE_LOOK` holds colour, relief, shine and `grip` per class.
- **Streets** (`streets.ts`): one merged mesh per part (surfaces, soft edges, markings) and 125 m
  chunk, shown within `World.detailRange` (110 / 170 / 220 m by quality) and faded into the photo
  before that; beyond it the left-out terrain triangles are drawn again. `LOOKS` maps every kind
  of the street files to a texture layer of `public/textures/ground/`. Depth offsets: surfaces −1
  to −3, markings −4. A gravel strip along the shores of ponds uses the same path.
- **Quality:** `low | medium | high` change resolution scale, anti-aliasing samples, shadow
  distance (90 / 180 / 250 m) and map size, ambient occlusion (off / half resolution)
  and bloom. At start `look.chooseQuality()` draws a few pictures per setting, measures the
  real cost (independent of the screen's refresh rate and of power saving) and keeps the best
  setting under 9.5 ms; the pause menu can fix a setting (`quality.set` / `quality.changed`
  events, stored under `suedwaerts.settings.v1`, outside the save game).
  Levels (`SPECS` in `look.ts`): low 1.0 / 2 samples, medium 1.3 / 2, high 1.75 / 4.
- **World detail per quality** (`DETAIL` in `main.ts`, applied each picture to `World.detailRange`
  and `World.detail`): reach of detailed houses and streets (90 / 140 / 220 m), share of tree
  detail and shadow-throwing trees (0.55 / 0.65 / 1), share and reach of grass blades
  (0.4 / 0.65 / 1; 20 / 26 / 30 m), share of the landmarks' near distance (0.35 / 0.5 / 1).
- **Ground in pieces** (`chunkGround` in `ground.ts`): each tile's ground is 16 meshes that share
  one list of points, so ground outside the picture is skipped; the group keeps the name `ground`.
- **Solid props of Game**: `PlayerApi.addObstacles(id, boxes)` makes boxes solid for walker and
  car (kiosk, bakery stand); calling it again with the same id replaces them.
- **Photos** (`src/photo/`, [photo-mode.md](../dev/photo-mode.md)): `look.still(plan, camera)` gives the targets and shadows of one
  photo and takes them away again with `end()`. Events `photo.begin` and `photo.end` let a part show more meanwhile; debug hook
  `photo({width, height, frames, …})`.

## Keys and who reads them

Everything is bound to **named actions** (`src/core/actions.ts`). The one table `ACTIONS` in
`src/player/input.ts` says which key raises which action and in which context it counts: `world`,
`arcade`, or `menu` (dialogue or list open). Names of the keys on screen: `KEY_LABELS` in `actions.ts`.
The controller raises the same actions from its own table (see "Controller").

- `input.onAction(name, handler)` calls on every press, `input.actionDown(name)` tells whether it is held.
- Texts name keys only through `prompt('interact')`, which gives the mark `{interact}`; content files write the
  same mark. Interface draws the key's name or the controller's symbol there (`Prompts.write`, `Prompts.nodes`).
- Lists work with `menuUp`, `menuDown`, `menuConfirm` and `menuBack` alone. A list with `MenuSpec.esc` (the large timetable) also closes with Esc; over any other list Esc opens the pause menu.
- Aiming is `input.aim` in radians, whatever the device; `assist` in it is the controller's aim help (0 with the mouse).

| Action | Key | Counts in | Effect |
|---|---|---|---|
| `move`, `accelerate`, `brake`, `steer` | W A S D / arrows | world | walk / drive |
| `look` | mouse | all | look around, aim (captured on click; dragging works without capture) |
| `sprint` | Shift | world | run |
| `jump`, `handbrake` | Space | world | |
| `interact` | **E** | world | raises `interact`; **Game decides what it means** (order below) |
| `decline` | **Q** | world, arcade | raises `input.decline`: later, close, duck |
| `menuUp`, `menuDown` | W S / arrows | menu | raise `input.menu` |
| `menuConfirm` | E, Enter | menu | raises `interact` with `frozen: true` |
| `menuBack` | Q | menu | raises `input.decline` |
| `bag` | **Tab** | all | raises `input.bag`: open / close the bag |
| `fire` | left mouse button, Space | arcade | `primary` in `input.aim` |
| `holdBreath` | Shift | arcade | `hold` in `input.aim` |
| `map` | **M** | world | raises `map.toggle`. While the map is open it reads all keys itself (W A S D or arrows move, + / − zoom, Space or Enter sets / clears the way-point at the crosshair, Backspace clears it, Tab goes through the legend, Q / E jump to the previous / next symbol, M or Esc closes) |
| `phone` | X | world, menu | career: takes the phone out or puts it away |
| `again` | G | world, menu | switch `stuntJumps`: back before the last jump, at the speed the car had there; with the switch `againKey` also before a missed drift, and from a race's plate or in its first 20 s to its start, later in a race when pressed twice (`src/game/street/stunts/`, `Street.again`) |
| `recover` | R | world | see "Physics" |
| `camera` | V | world | on foot: from behind / through the eyes; in the car: behind, closer, over the bonnet, from the driver's seat, kept per kind of vehicle (switch `insideViews`; off = three distances, then the bonnet) |
| `lookLeft`, `lookRight` | , and . (hold) | world | from the driver's seat: turns the head |
| `lookBehind` | C (hold) | world | the picture shows what is behind |
| `horn` | H | world | |
| `photo` | K | world | switch `photo`: takes out the camera. While it is out it reads all keys itself ([photo-mode.md](../dev/photo-mode.md)) |
| `pause` | Esc, P | all | read by Interface: pause menu (also opens when the mouse capture is lost) |
| `aim` | right mouse button | world, arcade | bound, no effect yet |
| `vehicle`, `toolNext`, `toolPrev`, `menuLeft`, `menuRight` | none or A D | | names are fixed, no effect yet |

**What E does**, first match wins: continue or accept the dialogue → choose the selected row of a list →
(input mode `arcade`: nothing) → get out of the car → talk to a person in reach → pick up a bottle → get into the car in reach.
Parts can add their own (`game.moreActions`, for example ordering in a pub): asked after the police and before the doorbells.

**What talking does:** a person with a shop opens the list, anybody else says a line of small talk.

- **Input freeze:** Game emits `input.freeze { frozen: true }` when dialogue or a list
  opens and `{ frozen: false }` when it closes. While frozen Player ignores
  movement, getting in and out, and R, and brakes the car. `interact` and
  `input.decline` are still raised, with `frozen: true`, so the dialogue can be
  continued with E.
- **Dialogue:** Game owns the text and the flow and emits `dialogue.show` /
  `dialogue.hide`; Interface only draws the box.
- **Pause:** Interface emits `game.paused`. `main.ts` stops the simulation,
  Player releases the mouse and saves the position.
- **Maps:** `src/ui/map/`. `state.ts` listens to the events and holds player, symbols, goal, way-point and routes;
  `index.ts` is the screen, `radar.ts` the corner radar (turns with `player.moved.view`; hidden in dialogue, lists, pause, arcade).
  The screen stops the game with `game.paused` and does not open during dialogue or pause. Both draw one `MapData`
  (`data.ts`); today `fromTiles(WorldApi.mapTiles)` makes it. Another source needs one more such function, nothing else.
  A worker paints the ground of both in squares ahead of time ([../dev/map.md](../dev/map.md)); `__game.map().ground` tells how many are missing.
- **Names:** a business name reaches the player only through `businessName` in `src/core/names.ts`: the name the content
  invents, else the kind in German. A build made with `VITE_NAMES=real` (for private use, never published) shows the real
  name from the map data first, as plain lettering, never a logo; a practice, a parlour, schools and homes never show a real
  name even there, and `keep: true` does the same for one caller. `vehicleName` works the same way with
  `src/vehicles/real-names.private.ts`, a file the game also runs without: the public repository does not have it. `placeName` lets public places through, with real names on also clubs and companies.
  `usePrivateNames` is the hook for a private copy and goes first.
- **Way-point:** Interface owns it and raises `waypoint.changed`. The arrows of Game lead there. It clears itself on arrival and is not saved.
- **Save:** one service (`src/core/save.ts`, localStorage key
  `suedwaerts.save.v1`). Only Game writes section `game`, only Player writes
  section `player`. On `game.start { fresh: true }` `main.ts` clears the save
  **before** Game and Interface see the event; Game reads its progress on
  `game.start`, not earlier.

## Controller

Everything the pad does goes through named actions. **One table** says which button raises which
action: `PAD_BINDINGS` in `src/core/controller.ts`, per situation (`foot`, `car`, `arcade`, `dialogue` = dialogue
or list, `menu`). Logic without the browser: `src/player/pad.ts` (dead zones, curves, repeat, remap,
rumble rules). Reading the browser's gamepads: `src/player/gamepad.ts`. `main.ts` calls
`player.updateInput(dt)` once per frame, also on the start screen and in the pause menu.

| Control | On foot | In the car | Menus / dialogue |
|---|---|---|---|
| Left stick | move (analogue: 4 m/s at full push) | steer (`steer`; 75 % of the lock at top speed) | move the selection (repeats after 0.4 s); map: move |
| Right stick | camera | camera; swings back behind the car after 1.5 s; from the driver's seat it turns the head as far as the stick is pushed | scroll the page; map: move |
| Cross | `sprint` (hold) | `sprint` (hold): nitro, on two wheels the sprint | `menuConfirm` / dialogue: `interact` |
| Square | `jump` | `handbrake` | — |
| **Triangle** | **`interact`: everything — talk, pick up, get in** | tap `interact` = get out, held 0.45 s `again` | dialogue: `interact` |
| Circle | `decline` | `bag` | `menuBack` / dialogue: `decline` |
| L2 / R2 | `aim` / `fire` | `brake` and reverse / `accelerate`, analogue | map: zoom out / in |
| L1 / R1 | `toolNext` (on letting go) / `toolPrev` | `horn` / `handbrake` (second button) | `tabPrev` / `tabNext`: next tab, or next entry of the list |
| R3 | `lookBehind` | `lookBehind` | — |
| L3 | tap `phone` (career), held 0.4 s `camera` (change view) | same | — |
| D-pad | up `bag`, down `mapSize` | right `radioNext`, left `radioPrev` (tracks, on letting go); held 0.5 s: right `radioTape`, left `radioPower`; up / down `volumeUp` / `volumeDown` (repeat) | selection; on a slider left / right change it |
| Cross, d-pad **on the map** | — | — | set / clear the way-point at the crosshair; up / down legend, left / right previous / next symbol |
| Touchpad or Share | tap `map`, held 0.8 s `recover` | same | closes the map |
| Options | `pause` | same | same |

- In input mode `arcade`: right stick aims, L2 `holdBreath`, R2 or Cross `fire`, Circle `decline`, d-pad up `bag`.
- Additions to the fixed action names: `horn`, `mapSize`, `radioTape`, `radioPower`, `volumeUp`, `volumeDown`.
- Pad navigation in a `.screen` reaches every `button`, `input` and `summary`. Give a slider a row of its own:
  left and right move it, up and down leave it.
- Raised today without effect until their parts exist: `aim`, `toolNext`, `toolPrev`,
  `mapSize`. Use `input.onAction` or the event `input.action`.
- A button still held when the situation changes does nothing until it is let go (except L2 / R2).
- **Device in use** = used last (`input.device`): a key, a click or more than 20 px of mouse travel;
  a pad button or a stick newly pushed beyond 0.3 (what is merely held does not take the hints back). Prompts (`src/ui/prompts.ts`, symbols in `src/ui/symbols.ts`)
  follow it; a hint written for `foot` shows the vehicle's buttons while the player sits in one. The camera has its own rule: whichever of mouse and stick moved last.
- **Unplugged while playing with the pad:** the game pauses.
- **Unknown layout** (`mapping !== 'standard'`): any button in a menu opens the remap screen.
- `player.input.aimAssist()`: 0 with keyboard and mouse, the setting (0.35) with the pad.
- Pedals are analogue in `car.ts`: the brake force follows the pedal. Keys always mean the full pedal.
- Rumble (`crashShake`, `landingShake`, `engineShake`) only while the pad is the device in use.

**Settings** (`src/core/settings.ts`): one localStorage entry `suedwaerts.settings.v1`, outside the
save game. Write only through `writeSettings(patch)`, which keeps the other keys. `quality`:
`low | medium | high`, missing = automatic. `controller`: `sensitivity` (factor), `invertY`,
`rumble`, `labels` (`playstation | letters`), `aimAssist` (0..1), `mappings` (by the pad's name).

## Events (`src/core/events.ts`)

| Event | Raised by | Payload | Meaning |
|---|---|---|---|
| `load.progress` | World | `loaded`, `total` (bytes), `label` | loading bar |
| `load.error` | main | `message` | loading failed |
| `area.ready` | World | `bounds` | everything loaded, collision in place |
| `load.shaders` | main.ts | `share` 0 to 1 | the last part of loading: shaders are built (switch `warmUp`) |
| `game.ready` | main.ts | nothing | the start screen opens; `__game.isReady()` is true from here on |
| `game.start` | Interface | `fresh` | Play pressed; `fresh` = new game |
| `game.paused` | Interface | `paused` | pause menu opened / closed |
| `interact` | Player | `x, y, z, mode, frozen` | the E key |
| `input.decline` | Player | — | the Q key |
| `input.freeze` | Game | `frozen`, `reason` | stop / allow movement |
| `input.pointer_lock` | Player | `locked` | mouse captured / released |
| `input.action` | Player | `action` | an action raised by the pad (also `interact`, `pause`, menu directions) |
| `input.device` | Player | `device` | `keyboard` or `pad` is now the device in use |
| `input.pad` | Player | `connected, id, usable, standard` | a pad appeared, went away or got a layout |
| `input.menu_sticks` | Player | `left, right, triggers, dt` | sticks and triggers in a menu or on the map, once per frame while used |
| `controller.changed` | Interface | `settings` | new controller settings, already stored |
| `controller.capture` / `controller.captured` | Interface / Player | `active, taken` / `binding` | remap screen waits for a control / one was used |
| `controller.unknown` | Player | `id` | button on a pad with an unknown layout, in a menu |
| `player.moved` | Player | `x, y, z, heading, view, speed, mode, car` | once per drawn frame; `view` = heading the camera looks along, `car` = `x, z, heading` of the car |
| `vehicle.gauge` | Player | `gauge` or null | once per drawn frame while in a vehicle, null once on leaving; feeds the speed dial (`src/ui/dial.ts`). A new kind of vehicle only has to report itself this way, full scale included |
| `player.entered_vehicle` / `player.left_vehicle` | Player | `vehicle` | |
| `phone.message` | Career | `from`, `text`, `unread` | a message has come to the phone |
| `phone.read` | Career | `unread` | one was read, or a save was loaded |
| `player.recovered` | Player | `mode`, `automatic`, `rule` | R used or car righted itself; `rule` = `road`, `trail` (earlier safe position) or `righted` |
| `hint.show` | Game | `text` or null | what E would do now |
| `dialogue.show` | Game | `speaker, text, index, count, options` | draw this line |
| `dialogue.hide` | Game | — | close the box |
| `route.changed` | Navigation | `id` (`goal` of a job or race, `way` = way-point of the map), `route`, `track`, `use` | the only source for radar, map and ground arrows (`src/world/routing/navigation.ts`). A new way, or null for none; planned again on getting in or out, on leaving it (`offRoute` of the profile), and when the goal moves; at most one search in 0.1 s |
| `map.marks` | Game | `marks` (`id, kind, name, type, x, z`) | people, shops and what stands in the world, for the maps |
| `waypoint.changed` | Interface | `target` or null | way-point set, cleared or reached |
| `map.toggle` | Player | — | the M key: open or close the map |
| `money.changed` | Game | `balance`, `delta`, `label` (cents) | `delta` 0 only tells the balance |
| `items.changed` | Game | `items` (`id, name, count`) | the bag |
| `effect.changed` | Game | `name`, `seconds` or null | running effect, once per second |
| `menu.show` / `menu.hide` | Game | `id, title, note, balance, rows, selected, keys` | draw this list / close it. Game owns rows and selection |
| `arcade.start` / `arcade.state` / `arcade.close` | Game | see `events.ts` | the panel of a race or job: name and keys / per frame: countdown, bars, note / away |
| `arcade.gauge` | Game | `gauge` as in `vehicle.gauge`, or null | the speed dial shows this number instead of the vehicle's |
| `look.preset` | Game | `preset` = `day`, `night` | asks for the look |
| `input.menu` | Player | `dir` −1, 1 | up / down in a list |
| `input.menu_pick` | Interface | `index` | a row was clicked |
| `input.bag` | Player | — | the Tab key |
| `input.aim` | Player | `dx, dy, primary, primaryHeld, hold, assist, move, drive` | once per frame in input mode `arcade`; radians, right and down positive |
| `toast` | anyone | `text`, `seconds` | short message |

## Debug hook

`window.__game` (set in `main.ts`) lets tests run the game without the mouse:
`isReady()`, `isStarted()`, `start(fresh)`, `state()`, `setInput({forward,
right, run, jump, handbrake} | null)`, `press(action)` (any named action, also outside its context),
`hold(action, down)`, `nearestRoad` and `route` (as in `WorldApi`), `teleport(x, z, compassDeg)`, `placeCar(x, z, compassDeg)`,
`setCamera({compassDeg, pitch, distance, firstPerson})`, `advance(seconds)`
(runs the simulation at once, independent of drawing speed), `holdTime(on)` (stops the real-time
simulation so that only `advance` moves game time: play-throughs then do not depend on machine load),
`pad({axes, buttons, id, mapping} | null)` (a simulated controller in the standard layout, read by
the same code as a real one; `buttons` is a list or `{number: value}`; null unplugs it),
`device()` (`'keyboard' | 'pad'`, the one used last),
`vehicle()` (`{ kind, indicators }` of the vehicle in use, null on foot; `indicators` is the side lit at this moment,
`'left' | 'right' | null`: it blinks, so ask several times) and
`freeCamera(pos, lookAt)`, `setFog(on)`, `setPixelRatio(r)`,
`measureFrames(seconds)` and `benchRender(n)`; for measuring only: `scene`, `camera`, `detail` (the table of world detail per quality) and `trySpec(part)` (single values of the quality level in use until the next `setQuality`). `state().game` has money, items, menu
and the filled pick-up spots.

## Car radio and sound (`src/audio/`)

`createRadio(events, uiRoot)` in `main.ts`, after `createUi` (it adds a section to `#pause .card`
and its display to `#ui`). It only listens to events: `game.start`, `game.paused`,
`player.entered_vehicle`, `player.left_vehicle`, `player.moved`, `dialogue.show`, `dialogue.hide`,
`input.action`, `input.device`. It raises none.

- **Keys, only while driving:** B next tape, N next track, T on / off, + and − volume. The radio reads them itself.
- **Controller, only while driving:** `input.action` with `radioNext`, `radioPrev`, `radioTape`, `radioPower`, `volumeUp`, `volumeDown`.
- **From code:** `radio.start()`, `stop()`, `nextStation()`, `nextTrack()`, `previousTrack()`, `setVolume(0..1)`,
  `setCarSound(on)`, `state()`; `window.__game.radio` in tests.
- **Mixing desk for later sounds:** `radio.desk` has `ctx` and the buses `music`, `effects`,
  `voice`. It is null until the click on "Play", because browsers forbid sound before that.
- **Memory:** localStorage key `suedwaerts.radio.v1` (on, volume, car sound, tape, and track and
  second per tape); the folder of the own tape is a handle in IndexedDB `suedwaerts.radio`. The save game is not touched.
- **Tapes:** `public/radio/playlist.json`, written by `tools/radio/encode.mjs`. The host must answer
  HTTP range requests, otherwise a tape restarts its track instead of resuming.
- **Private tape:** files in `public/radio/private/`, then `node tools/radio/private-tape.mjs` and a restart of `pnpm dev`. Ignored by Git
  and removed from every build unless `VITE_PRIVATE_RADIO=1` is set. Never publish such a build.

## Ports

- Port **5173** is kept for a built copy of a tagged state, for playing while others work: `tools/stable.sh <tag>`
  builds it into `.stable/`, `tools/stable.sh serve` serves it (a build needs the world folders `FULL_WORLD` and `CITY_WORLD`, explained in the script's head). Nobody develops, tests or measures against it.
- Development and tests use **5174** (`vite.config.ts`, `playwright.config.ts`, `tools/shots`);
  every further worktree takes a port of its own with `PORT=`.

