# Contract: the baked world

Written by `tools/bake/bake.py`, read by the game. Changing anything here means
changing both sides in the same commit, through the integrator.

## World frame

- Metres. Origin at ETRS89 / UTM 32N (EPSG:25832) E 351 000, N 5 669 000: `crs` and `origin` in the region's `region.json`
  for the game, still written into the bake tools as numbers ([new-region.md](../new-region.md#the-origin)).
- `x = E − 351000` (east is +x), `z = −(N − 5669000)` (north is −z),
  `y` = height above sea level (the area lies at about 37–47 m).
- Right-handed, y up: the three.js default.
- All positions in baked files are **world coordinates**, not tile-local.
- Latitude/longitude → world: project to EPSG:25832, then apply the two
  formulas. The bake does this in `latlon_to_world` (pyproj); the game needs
  the same function in `src/core/`. Test points (from pyproj):

  | Place | lat | lon | must give x | must give z |
  |---|---|---|---|---|
  | Schloss Benrath (label) | 51.1610 | 6.8705 | 98.857 | −884.706 |
  | Benrath station (label) | 51.1622 | 6.8787 | 676.019 | −1001.562 |
  | Rheinfähre Zons–Urdenbach | 51.1299 | 6.8543 | −1134.680 | 2540.374 |
  | Bezirkssportanlage Hassels | 51.1749 | 6.8821 | 954.409 | −2406.832 |

  The game's `latLonToWorld` (`src/core/coords.ts`, UTM zone 32 on GRS80,
  Krüger series) matches these to better than 2 mm
  (`tests/unit/coords.test.ts`).

## Where the world lives

Not in Git. A published world is a pack that `pnpm world:get` unpacks into `worlds/<region id>/`
([tools/world/README.md](../../tools/world/README.md)); the game reaches it through links:

| Address in the game | Link | What |
|---|---|---|
| `/world/…` | `public/world` | the four centre tiles |
| `/world-full/…` | `public/world-full` | the whole city; used when its `manifest.json` is there and the switch `fullWorld` is on |
| `/overview/…` | `public/overview` | the far view |
| `/audio/world/…` | `public/audio/world` | sounds |

The bake tools read and write other folders, shown by `node tools/paths.mjs`: `GAME_WORLD` (the centre), `GAME_AREA_WORLD`
(the larger world), `GAME_RAW` and `GAME_DATA` ([setup.md](../setup.md#folders-for-baking)). The commands below use them after
`eval "$(node tools/paths.mjs --sh)"`. How to bake, join and check: [extending-the-world.md](../extending-the-world.md).

Headless tests read the full world through `public/world`. Without that link, or with `pnpm test:fixture`, they read the
committed fixture `tests/fixtures/world/`: the real neighbouring tiles `0_-2` and `1_-2` (x 0 to 1000, z −1000 to −500) with
`height.bin`, `buildings_col.bin`, `data.json`, `trees.bin`, `shrubs.bin` and `furniture.json` only. After a new bake re-create
it with `node tools/fixture/make.mjs [folder]` (default: `GAME_WORLD`).

## `manifest.json`

```json
{
  "version": 3,
  "origin": {"epsg": 25832, "e": 351000.0, "n": 5669000.0},
  "tileSize": 500, "step": 2, "samples": 251,
  "bounds": {"x0": 0, "x1": 1000, "z0": -1000, "z1": 0},
  "tiles": [
    {"id": "0_-1", "ix": 0, "iz": -1, "x0": 0, "z0": -500,
     "minY": 38.53, "maxY": 44.06, "buildings": 600, "tris": 13520,
     "files": {"height.bin": 252004, "ground.webp": 800600, "trees.bin": 22452, "…": 0},
     "treeSpecies": [{"name": "Castanea sativa", "de": "Esskastanie"}, {"name": "Ginkgo biloba", "de": "Ginkgo"}],
     "counts": {"roads": 98, "water": 7, "barriers": 5, "rails": 0, "areas": 33, "points": 135, "pois": 6,
                "entrances": 0, "names": 14, "trees": 1403, "shrubs": 2551, "furniture": 32, "raised": 0}}
  ],
  "surfaceClasses": [{"value": 0, "name": "unknown", "debugColour": [255, 0, 255]}, {"value": 1, "name": "asphalt", "debugColour": [70, 70, 78]}],
  "credits": ["Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0", "© OpenStreetMap contributors, ODbL 1.0"]
}
```

(`surfaceClasses` is shortened here; it has 12 entries.)

**Which files a tile has:** a file exists exactly when its name is a key of
`files` (value = size in bytes). Always there: `height.bin`, `ground.webp`,
`ground_far.webp`, `data.json`. Only if the tile has buildings:
`buildings.glb`, `buildings_col.bin`. Only if the bake ran with `--layers`:
`trees.bin`, `shrubs.bin`, `surface.png`, `furniture.json`, always all four
together. The loader must work without them.

| Key | Present | Meaning |
|---|---|---|
| `version` | always | bake version. **3 = COLOR_0 is linear light; 2 = COLOR_0 is sRGB.** One world never mixes versions |
| `tiles[].treeSpecies` | with the four layer files | species of this tile, see `trees.bin` |
| `tiles[].counts` | with the four layer files | entries per list of `data.json` and per file; `raised` = blocks from map outlines |
| `surfaceClasses` | if any tile has `surface.png` | class table: `value`, `name`, `debugColour` (sRGB 0–255, for a debug view only) |
| `credits` | if any tile has layer files | must be visible in the game |

`ix = floor(x / 500)`, `iz = floor(z / 500)`. A tile covers
`x0 ≤ x ≤ x0 + 500`, `z0 ≤ z ≤ z0 + 500`; `(x0, z0)` is its **north-west**
corner. Folder: `tiles/{ix}_{iz}/`.

## Tile files

### `height.bin` — the one source for the ground

- 251 × 251 little-endian 32-bit floats, no header (252 004 bytes).
- Sample `(i, j)` is at `x = x0 + 2·i`, `z = z0 + 2·j`; index `j·251 + i`
  (row `j` runs south, column `i` runs east).
- Edge samples are shared with the neighbouring tile (same position, same
  value, as long as the neighbour's terrain file was present at bake time).
- Each cell is split along the diagonal from `(i+1, j)` to `(i, j+1)` into
  the triangles `(i,j) (i,j+1) (i+1,j)` and `(i+1,j) (i,j+1) (i+1,j+1)`.
  **The visible ground, the physics ground and `groundAt` must all use this
  same diagonal.** This is how Rapier 0.21 splits its heightfield cells
  (checked in S1 with `tests/unit/ground.test.ts`; the first draft of this
  contract said the other diagonal). Rapier stores the heights column-major
  with columns along +x and rows along +z, so the game transposes `height.bin`
  when it builds the heightfield.
- `groundAt(x, z)` interpolates inside the triangle; it never casts physics
  rays.

### `ground.webp`, `ground_far.webp`

Aerial photo of the tile, 2048 px and 512 px. Image top is north (−z), left is
west. Texture coordinates for a point: `u = (x − x0) / 500`,
`v = 1 − (z − z0) / 500` (three.js textures with the default `flipY`).

### `buildings.glb`

glTF 2.0 binary, no materials, no transforms, two meshes:

| Mesh | Attributes | Meaning |
|---|---|---|
| `roofs` | POSITION, NORMAL, TEXCOORD_0 | TEXCOORD_0 is the ground-photo coordinate of the tile (formula above), so a roof shows its own picture when given the tile's `ground.webp`. Values outside 0–1 occur where a building crosses the tile edge. |
| `walls` | POSITION, NORMAL, TEXCOORD_0, COLOR_0 | TEXCOORD_0 = (metres along the wall, metres above the building's base); for anything that is not a house (garages, sheds, walls, monuments, bridges, anything lower than 3.2 m) the second value is **−1**, meaning "draw no windows". COLOR_0 = wall colour, three 32-bit floats 0–1 in **linear light** (converted from sRGB with the exact sRGB function), as glTF and three.js expect: use it as it is, do **not** convert again. It can differ from wall to wall of one building. The lowest wall edge is pushed 1 m into the ground. |

Triangles are wound to face outward; draw double-sided anyway (source data is
not perfect). A building belongs to the tile that contains the centre of its
points; a block raised from a map outline belongs to the tile whose
`data.json` lists it.

**Where a wall colour comes from**, first match wins (`wallFrom` in `data.json`):

1. `override`: set by hand in `tools/bake/colour_overrides.json` (building id →
   `wall`, optional `roof`, `note`; sRGB). The palace is pink because of this.
2. `measured`: read from the state's 3D mesh, one colour per wall polygon
   (`--facades`, entry with `ok: true`; see `tools/bake/facades.py`).
3. `neighbours`: too few usable pixels (`ok: false`); the colour is an estimate
   from nearby houses, mixed with the few pixels there are. Not used for
   function codes `5…` (walls, monuments, bridges, towers) and
   `31001_3031` (palace), which take rule 4 instead.
4. `rule`: colour by function code (palace pink, walls and monuments stone,
   bridges concrete), otherwise a palette colour picked by the building id.

### `buildings_col.bin` — building collision

`uint32 vertexCount`, `uint32 triangleCount`, then `float32[vertexCount·3]`
positions, then `uint32[triangleCount·3]` indices. Little-endian. Same
triangles as the visible buildings.

### `data.json`

One object, UTF-8. All positions are **world metres** (x east, z south), never
tile-local, rounded to 0.1. There are no heights above sea level in this file:
use `groundAt`.

```json
{
  "buildings": [], "roads": [], "rails": [], "water": [], "barriers": [],
  "areas": [], "points": [], "pois": [], "entrances": [], "names": [],
  "trees": 1246,
  "credit": "© OpenStreetMap contributors, ODbL 1.0"
}
```

`buildings`, `roads`, `water`, `barriers` and `trees` are always there. The
other keys are there only when the tile has the layer files; without them
`roads`, `water`, `barriers` are empty and `trees` is 0. `trees` is the number
of trees in `trees.bin`.

Everything except `buildings` comes from OpenStreetMap and is **real** (mapped,
not invented). Rules for these lists:

- **Absent field = unknown or false.** Where a value is a default and not
  mapped, a `…From` field says so. Texts such as `lit`, `access`, `backrest`
  are the mapped values (`"yes"`, `"no"`, …).
- `id` = OpenStreetMap id with `n`/`w`/`r` for node/way/relation.
- **Lines and areas are cut at the tile border.** The parts have the same `id`
  in both tiles and share the cut points, so they join without a gap.
  `cut: true` = continues in another tile or beyond the baked world. Several
  parts of one `id` inside one tile carry `piece` 0, 1, …
- **Points belong to exactly one tile.**
- `line` = `[x, z, x, z, …]`. `rings` = `[[x, z, …], [x, z, …]]`: first the
  outline, then holes; not closed (first point not repeated), either direction.
- `layer`: 1 or more above ground, −1 or less below, absent = on the ground.
  **It is a level, not a height; there is no bridge deck height.**

#### `buildings`

`{"id":"DENW20AL00000kip","fn":"31001_2000","h":9.7,"ring":[397.3,-762.4,375.0,-763.0,375.4,-776.4,397.8,-775.8],"wall":[0.86,0.853,0.81],"wallFrom":"measured","roof":[0.573,0.545,0.533]}`

Footprints for the map and for spawn checks. A building with several ground
surfaces has several entries with the same `id`.

| Field | Type | Meaning |
|---|---|---|
| `id` | string | id in the state building file, or OpenStreetMap id for `source: "outline"` |
| `fn` | string | function code of the state data, e.g. `31001_1000`; `osm:` + OpenStreetMap type for outlines, e.g. `osm:sports_hall` |
| `h` | number | height in metres, lowest to highest point |
| `ring` | number[] | outline, `[x, z, …]` in world metres |
| `wall` | [r, g, b] | main wall colour, **sRGB** 0–1 (single walls can differ, see COLOR_0) |
| `wallFrom` | string | `override`, `measured`, `neighbours`, `rule` (see `buildings.glb`) |
| `roof` | [r, g, b] | mean roof colour from the aerial photo, **sRGB** 0–1; absent = unknown. The near roofs show the photo instead |
| `source` | string | `"outline"`: not in the state data; a plain block with a flat roof raised from the map outline. Absent = state data |

Outline blocks are normal parts of `buildings.glb` and `buildings_col.bin`.
Their base is the lowest ground under the outline. Heights and exceptions are
in `tools/bake/outline_overrides.json` (OpenStreetMap id → `height`, or
`skip: true`, or `stateTile`: raise only while that state tile, which has the
real building, is not part of the same bake; `note`).

#### `roads` (car roads, paths, cycleways, steps)

`{"id":"w5498687","class":"secondary","name":"Hildener Straße","surface":"asphalt","surfaceTagged":true,"width":7,"widthFrom":"lanes","lanes":2,"oneway":true,"lit":"yes","maxspeed":50,"sidewalk":{"left":"no","right":"separate"},"parking":{"both":"no"},"bicycle":"use_sidepath","foot":"use_sidepath","line":[359.3,-854.6,369.1,-863.3,374,-866.9,380.9,-869.3,386.5,-870.7]}`

| Field | Type | Meaning |
|---|---|---|
| `id`, `line`, `cut`, `piece`, `layer` | | see the rules above |
| `class` | string | always. `motorway trunk primary secondary tertiary` (each also with `_link`), `unclassified residential living_street service pedestrian track cycleway footway path bridleway steps construction road` |
| `surface` | string | always. `asphalt concrete paving_stones sett gravel compacted grass grass_paver dirt sand woodchips wood metal tartan clay artificial_turf` |
| `surfaceTagged` | true | mapped; absent = default for the class |
| `width` | number | always. metres, whole road, centred on `line`; it can reach over the tile border |
| `widthFrom` | string | `tag` (mapped), `lanes` (computed), `default` (by class) |
| `name`, `ref` | string | street name, road number (`B 228`) |
| `lanes`, `maxspeed` | number | lanes in total; km/h |
| `walkSpeed` | true | walking speed |
| `oneway`, `onewayReversed` | true | one-way along / against the direction of `line` |
| `bridge`, `tunnel` | true | |
| `lit`, `access`, `bicycle`, `foot`, `smoothness` | string | as mapped |
| `sidewalk` | object | keys `any`, `both`, `left`, `right`; `separate` = drawn as a footway of its own |
| `parking` | object | keys `both`, `left`, `right`; `no`, `lane`, `street_side`, `separate`, … |
| `footway` | string | `sidewalk`, `crossing`, `link`, `traffic_island` |
| `service` | string | `driveway`, `parking_aisle`, `alley`, `emergency_access` |
| `stepCount` | number | steps of a stair |
| `tramOnRoad` | true | rails lie in this road |

#### `rails` (one line per track; abandoned tracks are left out)

`{"id":"w343455680","class":"light_rail","gauge":1435,"electrified":"contact_line","width":3.0,"cut":true,"line":[500,-995.6,472.1,-996.3,461.5,-996.5]}`

| Field | Type | Meaning |
|---|---|---|
| `class` | string | always. `rail`, `light_rail` (U72), `tram`, `subway`, `disused` |
| `gauge` | number | always. millimetres |
| `width` | number | always. metres of the track bed, a default by class |
| `electrified` | string | `contact_line`, `no`, … |
| `ref`, `name`, `usage`, `service` | string | line number, name, `main`, `yard`, … |
| `maxspeed` | number | km/h |
| `surface` | string | what the track lies in, values as for roads |
| `embedded`, `bridge`, `tunnel` | true | |
| `id`, `line`, `cut`, `piece`, `layer` | | see the rules above |

#### `water` (lines **or** areas)

`{"id":"w23821065","kind":"river","name":"Itter","width":4,"widthFrom":"tag","tunnel":true,"layer":-1,"line":[342.1,-842.1,341.5,-821.1]}`
`{"id":"w1435672152","kind":"water","water":"river","area":405.2,"rings":[[442.8,-836.4,443,-842,373.9,-843.9,373.5,-837.8]]}`

An entry with `line` is a watercourse, one with `rings` a water surface. A broad
river has both: draw the surface, and the line only where no surface covers it.

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | with `line`: `river stream canal ditch drain`; with `rings`: `water pool` |
| `width`, `widthFrom` | number, string | lines only, metres; `tag` or `default` |
| `area` | number | surfaces only, m² inside this tile |
| `water` | string | `river pond reflecting_pool stream …` |
| `tunnel` | true | underground, do not draw |
| `name`, `sport`, `access` | string | |
| `id`, `line`, `rings`, `cut`, `piece`, `layer` | | see the rules above |

There is no water level, no depth and no bed: the terrain is the water's surface. The game works a depth out from the
kind of water and the way to the bank (`src/water/depth.ts`). The line named `Rhein` is drawn downstream and gives the
direction of the current; its `width` is not to be trusted (303 in the south, the default 10 in the city bake).
The basin east of the palace is water here but was
dry on the photo of April 2025.

#### `barriers` (hedges, fences, walls)

`{"id":"w475385730","kind":"hedge","height":3.0,"heightFrom":"tag","line":[211.7,-651.9,213.2,-685.6]}`

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | always. `hedge fence wall retaining_wall guard_rail handrail bollard_row billboard` |
| `height`, `heightFrom` | number, string | metres above ground; `tag` or `default` |
| `width` | number | metres |
| `type`, `material`, `colour` | string | as mapped: `railing`, `noise_barrier`, `stone`, … |
| `id`, `line`, `cut`, `piece` | | see the rules above |

Mapped hedges are here as lines, and in `areas` as `hedge_area` when they have a
mapped thickness (palace gardens). Low green that is not mapped is in
`shrubs.bin`. Rows of trees are in `trees.bin`.

#### `areas`

`{"id":"w113807077","kind":"grass","area":331.3,"rings":[[70.1,-838.7,90.5,-838.2,90.8,-854.5,70.5,-855]]}`

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | always. `fountain wetland sports_track pitch sand playground road_area platform parking bicycle_parking square flowerbed forest scrub meadow hedge_area orchard grass allotments cemetery farmland farmyard gravel construction railway_land garden park sports_ground nature_reserve school_ground residential industrial` |
| `area` | number | always. m² inside this tile |
| `rings` | number[][] | always |
| `height` | number | metres |
| `name`, `class`, `surface`, `colour`, `sport`, `type`, `access` | string | as mapped; `surface` values as for roads |
| `leaf` | string | `broadleaved`, `needleleaved`, `mixed` |
| `lines` | object[] | platforms: stopping lines, as for points |
| `id`, `cut`, `piece`, `layer` | | see the rules above |

Areas overlap (a lawn inside a park inside a nature reserve). To know what the
ground is at one spot, use `surface.png`.

#### `points` (real street furniture and signs)

`{"id":"n1037904885","kind":"bench","x":182.3,"z":-682.6,"dir":45.0,"backrest":"no","material":"concrete","colour":"gray","seats":3.0}`

`x`, `z` are ready to use: objects mapped on a car lane are already moved to the
nearest spot beside it. **Trees are not in this list**, they are in `trees.bin`.

| Field | Type | Meaning |
|---|---|---|
| `kind` | string | always. Present today: `advertising_column artwork bench bicycle_parking billboard bin bollard boulder buffer_stop bus_stop charging_station clock crossing cycle_barrier fire_hydrant fitness_station flagpole fountain gate give_way_sign grit_bin info_board lamp lift_gate log memorial parking_entrance picnic_table post_box rail_milestone rail_signal recycling shelter shrub small_pitch station station_entrance stop_sign street_cabinet taxi_stand ticket_validator toilets tower traffic_signal tram_crossing tram_stop turning_circle turnstile vending_machine waste_container weir`. Other areas bring more: ignore unknown kinds |
| `x`, `z` | number | always. world metres |
| `dir` | number | **degrees clockwise from north**, the way the object faces (a person on the bench looks that way). As `rotation` for instanced objects: `−dir · π / 180` |
| `axis`, `length` | number | bench mapped as a line: direction of the seat in degrees, metres; which side is the front is unknown |
| `type` | string | lamp: `gaslight …`; info board, artwork, bicycle parking, shelter: as mapped |
| `mount` | string | lamp: `straight_mast`, `bent_mast`, `cast steel mast`, `bent twin mast` |
| `height` | number | metres |
| `lines` | object[] | stops: `[{"mode": "bus", "ref": "779"}]`; `linesFrom` = copied from the platform beside it |
| `shelter`, `bench`, `bin` | string | stops: `yes` / `no` |
| `crossing`, `island`, `markings`, `lowered` | string | pedestrian crossings |
| `side` | string | signals and signs: `forward` / `backward` along the road |
| `underground` | true | not at street level: do not draw |
| `level` | string | storey |
| `area` | number | m², if mapped as an outline; `x`, `z` is a point inside |
| `name ref operator material colour backrest covered sport vending waste towards species speciesDe leaf cycle` | string | as mapped |
| `seats`, `capacity` | number | |

#### `pois`, `entrances`, `names`

`{"id":"n252654622","x":378.1,"z":-922.9,"group":"amenity","type":"post_office","name":"GK Post und Schreibwaren","street":"Urdenbacher Allee","number":"5"}`
`{"id":"n260243970","x":201.1,"z":-630.6,"type":"yes"}`
`{"id":"street:Brucknerstraße","kind":"street","name":"Brucknerstraße","x":440.3,"z":-516.8,"length":119.5,"ways":["w142234941"]}`

- `pois`: named places. Always `id`, `x`, `z`, `group` (`shop amenity office
  craft tourism leisure historic healthcare`), `type`; optional `name`, `brand`,
  `cuisine`, `level`, `street`, `number` (all strings), `isBuilding` (true).
  These are names of **real businesses**: see `src/core/names.ts` before
  showing them.
- `entrances`: building doors. Always `id`, `x`, `z`, `type` (`main yes service
  emergency exit`); optional `number`, `street`.
- `names`: label points for the map. Always `id`, `kind` (`street building area
  place junction`), `name`, `x`, `z`; optional `type`. Streets also have
  `length` (metres in this tile) and `ways` (ids in `roads`). A street that
  crosses a tile border has one entry per tile.

### `trees.bin` — trees

Little-endian, no padding. `uint32 count`, then `count` records of 16 bytes;
record `n` starts at byte `4 + 16·n`. File size = `4 + 16·count`.

| Offset | Type | Field | Unit and frame |
|---|---|---|---|
| 0 | uint16 | `x` | centimetres east of the tile's `x0` (**tile-local**): world x = `x0 + x / 100` |
| 2 | uint16 | `z` | centimetres south of the tile's `z0` (**tile-local**): world z = `z0 + z / 100` |
| 4 | float32 | `y` | ground at the trunk, metres above sea level (**world**); equals `groundAt` |
| 8 | uint16 | `h` | tree height above the ground, centimetres |
| 10 | uint16 | `r` | crown radius, centimetres |
| 12 | uint8 | `kind` | 0 broadleaf, 1 conifer, 2 unknown (draw as broadleaf) |
| 13 | uint8 | `species` | 0 = unknown, otherwise entry `species − 1` of the tile's `treeSpecies` in the manifest |
| 14 | uint8 | `flags` | bit 0 (1): part of a planted row; bit 1 (2): guess, a young tree with an assumed height of 4 m; bits 2–7: distance from the middle of the trunk to the nearest carriageway in steps of 0.2 m, rounded down (0 = more than 12.6 m or unknown) |
| 15 | uint8 | `seed` | fixed number 0–255 per tree, for variety that stays the same after every bake |

Example, tile `0_-2` (x0 = 0, z0 = −1000), first 20 bytes:
`de 04 00 00 | a6 ae | 00 00 | 79 49 2a 42 | 40 01 | 5a 00 | 00 | 00 | 00 | c8`
= 1246 trees; the first stands at world x 447.10, z −1000.00, ground 42.57 m, is
3.2 m high with a crown radius of 0.9 m, broadleaf, species unknown, seed 200.

Real: measured from the state's height model of 2023 and mapped single trees.

**No tree stands in a street.** With `--roads`, `bake.py` tests every trunk against the streets as they are drawn
(`tools/bake/tree_clearance.py`, the only place of this rule, so every new tile gets it): bark at least 0.6 m from
the carriageway, 0.5 m from a tram's outline, outside service lanes, cycle tracks, paths and bridges, 1.5 m left
free on a pavement. An offending tree moves the short way out, at most 4 m, a planted row as a whole; only without
a place is it left out. `trees-moved.json` beside the manifest lists per tile what was moved and left out
(`n` = index in the input). Low green and hedges are cut out of carriageways. The game prunes crowns that reach over
a carriageway up to 4.3 m (`pruneForStreet` in `pick-tree.ts`, from the distance in `flags`).
`check_world.py` and `tests/unit/tree-clearance.test.ts` fail with a list of places when a trunk or hedge is in the way.

### `shrubs.bin` — low green

Little-endian, no padding. `uint32 count`, then `count` records of 8 bytes from
byte `4 + 8·n`. Each record is the centre of a 1.5 × 1.5 m cell with green up to
about 3 m. No ground height: use `groundAt`.

| Offset | Type | Field | Unit and frame |
|---|---|---|---|
| 0 | uint16 | `x` | centimetres east of `x0` (**tile-local**) |
| 2 | uint16 | `z` | centimetres south of `z0` (**tile-local**) |
| 4 | uint16 | `h` | height above the ground, centimetres |
| 6 | uint8 | `hedge` | 1 = part of a long narrow strip, 0 = single or patch |
| 7 | uint8 | `seed` | fixed number 0–255 |

Example, tile `0_-2`, first 12 bytes: `7e 04 00 00 | dc b9 | 74 09 | 8c 00 | 01 | 23`
= 1150 cells; the first at world x 475.80, z −975.80, 1.4 m high, hedge, seed 35.

### `surface.png` — what the ground is made of

1024 × 1024 pixels, 8-bit greyscale, no colour profile; the grey value **is** the
class. **Read the nearest pixel, never interpolate, no mipmaps, no colour
conversion** (three.js: `NearestFilter`, `generateMipmaps = false`,
`NoColorSpace`).

- Pixel (0, 0) is the **north-west** corner of the tile, its outer corner lies
  exactly on `(x0, z0)`. Columns run east, rows run **south** (top row = north).
- World to pixel: `column = floor((x − x0) · 1024 / 500)`,
  `row = floor((z − z0) · 1024 / 500)`, both limited to 0–1023.
- One pixel is 0.48828125 m; its centre is at `x0 + (column + 0.5) · 500 / 1024`.
- As a texture it has the same coordinates as `ground.webp`:
  `u = (x − x0) / 500`, `v = 1 − (z − z0) / 500` with three.js' default `flipY`.

| Value | Name | | Value | Name |
|---|---|---|---|---|
| 0 | `unknown` | | 6 | `forest_floor` |
| 1 | `asphalt` | | 7 | `soil` (also flower beds, sand, building sites) |
| 2 | `paved` | | 8 | `water` |
| 3 | `gravel` | | 9 | `sports` |
| 4 | `lawn` | | 10 | `ballast` |
| 5 | `meadow` | | 11 | `building` |

The same table is in the manifest as `surfaceClasses`. The picture shows the
ground as seen through tree crowns; bridges count as what lies on top. It is
derived from the aerial photo, building outlines and the map (real, but
estimated).

### `furniture.json` — INVENTED street furniture

Placed by rule where the map has nothing, **not observed**. Kept in its own file
so it can be switched off; never mix it with `points`.

```json
{
  "invented": true,
  "points": [
    {"id": "g-lamp-3740_-8617", "kind": "lamp", "x": 374.0, "z": -861.7, "dir": 324,
     "rule": "lit street, one per 33 m", "near": "Hildener Straße"}
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `g-` + kind + position |
| `kind` | string | `lamp`, `bin`, `bench` |
| `x`, `z` | number | world metres; no height, use `groundAt` |
| `dir` | number | degrees clockwise from north, the way the object faces (lamps and benches at stops: the road) |
| `rule` | string | why it stands there |
| `near` | string | street, stop or OpenStreetMap id it belongs to |

### Real or invented

| Real (surveyed or mapped) | Estimated | Invented |
|---|---|---|
| terrain, buildings, photos, `roads`, `rails`, `water`, `barriers`, `areas`, `points`, `pois`, `entrances`, `names`, positions and heights of trees and shrubs | wall colours `measured` and `neighbours`, fields whose `…From` is `default` or `lanes`, tree `kind`, trees with the guess flag, `surface.png`, heights of `outline` blocks | `furniture.json`, wall colours `rule` without a function code, `seed` |

## Instanced objects (trees, bins, benches, lamps, parked cars …)

Optional. If `manifest.json` has a key `"props": "props.json"`, the game reads
that file (next to the manifest) and draws every entry as an instance of a
model (`src/world/props.ts`, one draw call per mesh of a model). The bake does
not write it (trees and street furniture are in the tile files above); the list is empty today.

```json
[
  {"model": "tree-lime", "x": 212.4, "z": -871.0, "rotation": 1.3, "scale": 1.2},
  {"model": "bin", "x": 131.0, "y": 41.6, "z": -925.5}
]
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `model` | string | yes | id in `public/models/manifest.json`, section `props` (see `runtime.md`) |
| `x`, `z` | number | yes | world coordinates |
| `y` | number | no | height above sea level; default: on the ground (`groundAt`) |
| `rotation` | number | no | heading in radians (0 = model's −z looks north, positive turns left); default 0 |
| `scale` | number | no | size factor; default 1 |

Entries of `props.json` have no collision. Everything the game places from the tile files has:

## What the game makes of the tile layers

All optional: a world without these files loads and shows ground and buildings only.

| Layer | Drawn as | In the way of walker and car |
|---|---|---|
| `trees.bin` | model by the rules in `public/vegetation/manifest.json` (`src/world/vegetation/pick-tree.ts`), scaled to the real height | trunk as a post up to 4 m |
| `shrubs.bin`, not hedge | shrub models, at the real height (0.7–3.2 m) | nothing, one can push through |
| `shrubs.bin` hedge cells, `barriers` `hedge`, `areas` `hedge_area` | hedge pieces of about 2 m, gaps where a way crosses (`vegetation/hedges.ts`); an area without height is 1.2 m high | box per piece |
| `points`, `barriers` `bollard_row`, `fence`, low `wall` | street furniture (`src/world/dressing/`; without `roads/` the simple shapes of `src/world/furniture.ts`) | one body per piece, found by its id |
| `furniture.json` | the same shapes, flag `invented: true` | the same |
| `roads/{tile}/edges.json` `parking`, `areas` `parking` | parked cars | a box per car |
| shelter `points` on a building with function 51009_1610 | bus shelter; that building is left out | back wall only |
| `surface.png` | grass, flowers, ferns and litter near the camera on lawn, meadow and forest floor | nothing |

Not drawn, but counted in `World.stats`: trees and points inside a building outline
(`treesInBuildings`, `insideBuildings`) and kinds without a shape (`furniture.notDrawn`).
Fences, walls and gates of `barriers` are drawn from `barriers/{tile}.json` (next section), with the switch
`barriers`; without it only fences and low walls are drawn, by the street kit (`streetKit`).
Code asks `World.surfaceAt(x, z)` for the ground class (0 = unknown). The map has what lies under a bridge: with the height of the
feet or wheels as a third value, `surfaceAt(x, z, y)`, a deck and a tunnel are asphalt.

## Fences, walls, guard rails, gates: `barriers/` (optional)

`bake.py` makes these at its end from the finished world (`tools/bake/barriers.py`; `--no-barriers` leaves them out)
and names them in the manifest: `"barriers": { "path": "barriers", "tiles": [ids], "bytes": n }`. On a world that
is already baked the same is done, in seconds and without touching anything else, by

```
uv run tools/bake/barriers.py --world <baked world>
```

`barriers/{tile}.json`: `{ version, credit, runs, pieces, hedges }`

| List | Fields | Meaning |
|---|---|---|
| `runs` | `t h from why id? c? retain? line` | a line of one sort `t`: `brick render concrete stone noise jaeger picket rail low_rail tube weld chain guard guard2 palace pond`; `h` metres high; `c` paint; **the street or the traffic lies on the right** of the direction; `retain` = holds back ground |
| `pieces` | `t x z u w h? c?` | `gate gate_wide gate_palace hoop lift`; `u` = direction of the x axis, `w` = width |
| `hedges` | `h line` | hedges by rule; the vegetation draws them like mapped ones |

- `from`: `map` = shown by the map, `rule` = invented by a rule; `why` names the rule (`front garden`, `railway`,
  `central reserve`, `embankment, ramp or noise barrier`, `drop or water beside a path`, `steps`, `playground` ...).
- Everything is cut free of the drawn surfaces of streets, pavements, driveways and paths, of the room of trams and
  trains, of the ground before doors and garages and of the start places in the region's `content/places`. Enclosed ground gets an
  opening. `check_world.py` fails with a list of places if a piece breaks this. One exception: `central reserve`
  lies between two carriageways that the street bake may draw as one; it is checked against the middle lines.
- In the game (`src/world/barriers/`): panels as instances per 80 m cell up to 40 m from the cell, simple bands up
  to 150 m, nothing beyond. All of it is solid for walker and car (one box per straight piece); gates stand open.
- `tools/bake/palace_fences.json` holds what really stands on the grounds of Schloss Benrath, by map id and with its
  source: `palace` = green iron fence on a low stone wall, `pond` = posts and two thin rails. There the rules `steps` and `drop or water beside a path` do not count.
- Bridges bring their own railings and guard rails (`bridges/`); nothing is added on a deck. Bollards stay with the
  street furniture.

## Running the bake

Bake into a new folder, never into one that is served or was downloaded: the bake replaces files in place.

```
uv run tools/bake/bake.py --raw $GAME_RAW --out <new world folder> --layers $GAME_DATA/layers --facades $GAME_DATA/facades
uv run tools/bake/bake.py --raw $GAME_RAW --out <new world folder> --check-only --places regions/de-0211-duesseldorf/content/places
uv run tools/bake/check_world.py --world <new world folder> --layers $GAME_DATA/layers
```

The second form checks that every place's `spawn` point lies outside all
buildings and fails loudly if not; it warns if the ground class there is water
or ballast. The third reads a baked world as this contract describes it and
compares it with the layer inputs.

`--layers` and `--facades` are optional. The layer files are made by the tools
`osm_layer.py`, `trees.py`, `surface.py` and `fill_gaps.py` in `tools/bake/`, the wall colours by
`mesh_fetch.py` and `facades.py`. A bake removes the files of an earlier bake
from the tiles it writes, and refuses to run if it would leave tiles of another
bake version beside them.

Source files expected in `$GAME_RAW` per state tile `{E}_{N}` (km, south-west
corner): `dgm1_32_{E}_{N}_1_nw_*.tif`, `dop10rgbi_32_{E}_{N}_1_nw_*.jp2`,
`LoD2_32_{E}_{N}_1_NW.gml`. File names and sizes for every product are listed
at `<product folder>/index.json` on opengeodata.nrw.de.

## Detailed houses (optional)

`bake.py --houses <output folder of tools/bake/facade_gen.py>` copies the generated houses to
`houses/` next to the manifest and records `"houses": { "path": "houses", "tiles": [...], "bytes": n }`.
The runtime (`src/world/houses.ts`) then draws these instead of `buildings.glb`; a world without
the key (the test fixture) shows the plain shapes as before.

- `houses/{tile}/index.json`, `near.glb`, `far.glb`, `instances.bin`; `houses/kit/kit.glb`,
  `kit.json`, `signs.webp`. Layouts: written by `tools/bake/facade_gen.py` and
  `facade_kit.py`, read by `src/world/houses.ts`; there is no separate description.
  16 chunks of 125 m per tile; a chunk shows its near level (walls with real openings plus
  instanced windows, doors, gutters ...) within `World.detailRange` of the eye, else its far level.
- `facade_gen.py --shapes shapes.json` builds the listed houses on other surfaces than the state's:
  `{ id: { roofs: [[rings, normal]], walls: [[rings, normal]], foot: [ring] } }`, corners in world metres,
  outer ring first. `--observed` gives their storeys. `bake.py` does not know these shapes yet: outlines,
  collision and the far view's blocks stay the old ones.
- A colour file (`--facades`) may have `roofs`, one colour or `null` for each roof face, beside `roof`.
  Such houses are named under `real` in `index.json`; the game leaves their colours alone with the
  switch `realHouseColours`.
- Vertex colours are linear light. The vertex-colour alpha is "metres below the eaves / 20"
  (rain streaks), not opacity.
- Wall and roof textures are in the repository: `public/textures/buildings/` (CC0).
- Collision stays `buildings_col.bin`. With `--houses`, open canopies on posts (function codes
  `51009_1610`, `51009_1611`) are left out of it — one can walk and drive under a carport — and
  the sheds listed in the generator's `lowered.json` are lowered to 2.7 m in both the plain
  meshes and the collision. `buildings.glb` keeps the canopies as solid shapes.
- Night: `World.setNight(1)` lights about half of the windows.

## Landmark models (optional)

`bake.py --landmarks <folder> [...]` takes hand-built models from `tools/bake/landmarks/build.py`
(today: Schloss Benrath from `landmarks/schloss-next`, its Orangerie, the school `annette` with
its yard, the station `bahnhof`) and records them in the manifest as
`"landmarks": [{ name, path, anchor, farDistance, near: [files], far: [files], bytes }]`.
Files are copied to `landmarks/<name>/` (models, `manifest.json`, `CREDITS.txt`).

- World position = file position + `anchor`. The simple level loads with the world; the detailed
  one (16 MB for the Schloss) is fetched after the game has started and shows within `farDistance`.
- The buildings listed under `replaces` in the landmark's own manifest are left out of
  `buildings.glb`, of the collision and — when the detailed houses are generated with
  `facade_gen.py --landmarks <folder>` — of the houses. Their outlines stay in `data.json`
  with `"source": "landmark"`.
- `"skyline": true` in the landmark's own manifest: the far form is always drawn, also when its square is not loaded (towers, pylons).
  Its blocks must then be out of the far view (`overview/<tile>.bin`); `landmarks/into_world.py` does that.
- Lit surfaces: material `glass` with a first texture coordinate of 4 (white), 5 (blue), 6 (red) or 7 (warm) shows the vertex colour by
  day like a plain wall and glows at night; the second coordinate is the strength (up to 7.9), negative = shiny tinted panes. No light, no
  further shader program.
- `paving` of the landmark (area, holes, kind of street surface, scallops) is laid into `roads/<tile>/roads.glb` and
  `terrain_hide.bin` by `landmarks/into_world.py` (`paving.py`); the game reads it as any street. A new bake of that tile's streets needs it again.
- `terrain.points` of the landmark lower single samples of `height.bin`, so drawn ground,
  heightfield collider and `groundAt` agree.
- The landmark's `*collision.bin` (same layout as `buildings_col.bin`, relative to the anchor)
  is appended to `buildings_col.bin` of the tile that holds the anchor. Stairs are ramps.
- Materials: the shared house textures by name; window glass glows at night by its vertex colour.
- Where a landmark and the bridges both set a ground sample (the passage at the school), the
  bridges' value is set first and the landmark's own floor counts.
- Mapped barriers listed under `mapBarriersModelled` in a landmark's manifest are left out of
  `data.json` (the model brings these walls itself); `landmarks/into_world.py` takes them out of `barriers/` too.
- `clears` of a landmark names what else goes when it comes, read by `landmarks/into_world.py` only: `points` (map ids),
  `barriers` (an area without rule-made railings) and `trees` ([x, z] of edges of the building that were measured as trees).
- Not used by the game yet: `placements` (street kit objects of the school yard), `lights`,
  `hooks` and `cellar` (places one can stand at; `tests/play/landmarks.spec.ts` walks them).
- Every file must carry correct mesh boxes: `build.py` checks them since 22 December 2026, and the
  loader measures again (`measureBounds`). The station files in `$GAME_DATA/landmarks/bahnhof`
  are older than that check: re-export with `build.py bahnhof --out <folder>` and bake from there.

The bake command of the first four tiles before the bridges (houses generated into a scratch folder first; larger areas: `full_area/chain.py`):

```
uv run tools/bake/facade_gen.py --raw $GAME_RAW --out <houses> --landmarks $GAME_DATA/landmarks/schloss
uv run tools/bake/bake.py --raw $GAME_RAW --out <new world folder> --layers $GAME_DATA/layers \
  --facades $GAME_DATA/facades --houses <houses> --landmarks $GAME_DATA/landmarks/schloss \
  --roads $GAME_DATA/roads --places regions/de-0211-duesseldorf/content/places
```

## Real streets (optional)

Symbols in `markings.glb` (arrows, bicycle, 30) have their uv from the left foot (0, 0) to the right head (1, 1) in the direction of
travel; the game turns v over, because the pictures begin at their upper edge (`MARK_UV` in `src/world/streets.ts`). An arrow for
straight on and left is `mark_arrow_straightright` with u running from 1 to 0. `tools/bake/lane_arrows.py` lays the arrows by the map's
turn lanes over a finished world.

`bake.py --roads <output folder of tools/bake/roads_geom.py>` copies, per tile, `roads.glb`,
`markings.glb`, `collision.bin`, `edges.json` and `terrain_hide.bin` to `roads/{tile}/` next to
the manifest and records `"roads": { "path": "roads", "tiles": [...], "bytes": n }`. File layouts:
written by `tools/bake/roads_files.py`, read by `src/world/streets.ts`; there is no separate description. A world without the key loads and looks as before.

- `surface_patch.png` of the input is laid over the tile's `surface.png` (0 = keep the old class),
  so grass, grip and materials follow the real streets. It is not copied. `check_world.py --roads
  <folder>` compares the result with both inputs.
- `height.bin` is unchanged: physics and `groundAt` keep the full terrain. The triangles marked in
  `terrain_hide.bin` are only left out of the picture, and only where the street is drawn.
- `collision.bin` holds the raised surfaces only (pavements, kerbs, islands); a carriageway is the
  terrain itself and is drawn 1 to 4 cm above it.
- Bridges, flyovers and underpasses (`leftOut` in the input's `report.json`) have no street
  geometry; the old ground shows there.
- `edges.json`: kerb lines (pavement or bank to the RIGHT of the line direction) and parking rows,
  offered as `WorldApi.streetEdges`.

```
uv run tools/bake/check_world.py --world <new world folder> --layers $GAME_DATA/layers --roads $GAME_DATA/roads
```

## Bridges, flyover, underpasses and passages (optional)

`bake.py --bridges <output folder of tools/bake/bridges.py>` does, per tile (outside the
first four tiles `full_area/decks.py` writes the same layout; both use `bridges_lib.py`):

- the solids of the state building file listed in the folder's `manifest.json` (`replaces`) get
  neither picture, collision nor outline — the house generator needs the same list:
  `facade_gen.py --landmarks <landmark folders> <bridges folder>`;
- `terrain_edit.json` `points` set the height grid (the bake stops when the ground they expect is
  not the ground it has: then the bridges must be baked again);
- `collision.bin` (decks, walls, piers, railings, stairs) is added to the tile's
  `buildings_col.bin`; the walls of houses inside the boxes of `carve.json` are cut out of it
  (clipped, not dropped), so passages are open;
- `roads_collision.bin` replaces the streets' `collision.bin` (pavements on the edited ground), and
  ground triangles below streets with an edited corner are taken out of `terrain_hide.bin` again;
- `bridges.glb` is copied to `bridges/{tile}/`, together with `edit.json`:
  `{ carve: [boxes], hideRoads: [polygons], settle: { minDrop, radius, keep, drops: [[x, z, metres]] } }`
  — what the game changes when drawing houses and streets; `crossings.json` (which way runs on
  which level, height lines of the upper ones) lies beside them;
- the manifest records `"bridges": { "path": "bridges", "tiles": [{ "id", "model" }], "bytes", "credit" }`.
- A joined world may also have `bridges/edits.json`, `{ "version": 1, "tiles": { "<id>": <its edit.json> or null } }`,
  named by `"edits": "edits.json"` in that entry. The game then asks for this one file instead of one per tile; a tile
  that is not in it is still asked for by itself. Only `tools/mix_world.py --bridge-edits` writes it (`tools/stable.sh`
  does, for the world it serves). Whoever changes an `edit.json` in such a world runs the join again or removes the entry.

`groundAt` stays the lower level everywhere. Walker and car are carried by the collision of the
decks; the road network finds deck heights from the collision by itself (`RoadNetwork.readStructures`).
`check_world.py` leaves trees on ground edited for bridges out of its height comparison.

The full bake of the first four tiles, in this order (houses first, they are an input of the world; `L` =
`$GAME_DATA/landmarks`, `<bahnhof>` = the re-exported station folder):

```
uv run tools/bake/facade_gen.py --raw $GAME_RAW --out <houses> --landmarks $L/schloss-next $L/orangerie $L/annette <bahnhof> $GAME_DATA/bridges
uv run tools/bake/bake.py --raw $GAME_RAW --out <new world folder> --layers $GAME_DATA/layers --facades $GAME_DATA/facades --houses <houses> --landmarks $L/schloss-next $L/orangerie $L/annette <bahnhof> --roads $GAME_DATA/roads --bridges $GAME_DATA/bridges --places regions/de-0211-duesseldorf/content/places
uv run tools/bake/check_world.py --world <new world folder> --layers $GAME_DATA/layers --roads $GAME_DATA/roads
```

## Bundles (optional)

A world may repeat many of its small files in a few: `"bundles"` in the manifest, written by
`tools/world/bundle.py` into a freshly joined folder (`tools/stable.sh` does it last).

```json
{ "path": "bundle", "holds": ["tiles/height.bin", "barriers.json", "…"], "tiles": { "-14_-17": "-14_-17.<sum>" }, "start": "start.<sum>" }
```

- A bundle is gzip of: header length (uint32, little end first), the header `{"files": {"<path>": [from, length]}}`,
  the files one after the other. Paths are relative to the world folder, `from` counts from the end of the header.
- A tile's bundle holds its files of the kinds in `holds` (`tiles/height.bin` = `tiles/<id>/height.bin`,
  `barriers.json` = `barriers/<id>.json`): what says what is there and what holds a wheel. Pictures and models
  stay single files.
- The start pack holds what the start needs of the nine tiles round it, the landmarks and the house kit, up to a **limit of
  28 MB packed** (`START_LIMIT`, `--start-limit=<MB>`): Google App Engine, which serves the game online, refuses every answer
  above 32 MB, so a larger pack never arrives. In this order: the tile of the start; the simple form of every landmark and the
  house kit; the other tiles from near to far; the detailed form of the landmarks within 1200 m, from near to far. What does not fit is left
  out, and a smaller file further down may still go in. The small files of a tile (`holds`) go in all together or not at all.
  Never in it: `ground_far.webp` and `buildings.glb` of a tile with detailed houses, which the game does not read there.
  The tool prints what it left out.
- The game answers a request from a bundle and asks for the file itself when the bundle does not hold it, is
  missing or cannot be read. The single files stay in the world: older builds and reads that cannot wait use them.
- After a change to a file of the world, run the tool again, or the game keeps reading the old one from the bundle.
- A pack of the world needs the `bundle/` folder and this manifest entry to start fast; without them it works as before.

**Hosting.** The name of a bundle carries a sum of its content, so `bundle/*` can be served with
`Cache-Control: public, max-age=31536000, immutable` and `Content-Type: application/octet-stream`, and must be
served **without** `Content-Encoding: gzip` (the game unpacks it itself). `manifest.json` stays `no-cache`. The other
files of a world keep `no-cache` with an `ETag`, unless each new world is served under a new folder name, which
then can be `immutable` as a whole.

## Baked ground plans (optional)

The ground plan of a tile (its class picture put in order and the drives of its garages) depends only on the map. `tools/plan.mjs` works it out at join time with the game's own code
(`src/world/tiles/plan.ts`) and `tools/stable.sh` runs it before the bundles are written. Manifest entry:

```json
"baked": { "path": "plan", "version": 1, "tiles": { "-14_-17": "-14_-17.<sum>" } }
```

- A file is packed like a bundle (below): gzip of header length, header and parts. Parts:
  `plan.json` `{ "version", "drives": [Drive] }`; `classes`, `drawn`, `angle`, `distance` (1024 × 1024 bytes each, row 0
  north; `drawn` only where it differs from what the ground is). The streets with mended pavements are not in the file
  (they would be ten times its size): the picture worker makes them when the streets of the tile are built.
- The game uses it when `version` is `BAKED_VERSION` (`src/world/tiles/baked.ts`, goes up whenever the same map would
  give another plan) and its switches are a player's (`realPavements`, `cleanGround`, `garageDrives` on). Otherwise,
  or when a file is missing or unreadable, the picture worker plans the tile itself as before.
- A plan is as old as the files and code it was made from: run the tool again after either changes. With `--keep
  <folder>` only tiles whose inputs or code changed are worked out again.
- Names carry a sum, like bundles; the same hosting rules hold.

## Motorway layers (optional)

A world with motorways has further entries in the manifest: `roadside`, `structures`, `weeds` and `graffiti`
(`{ path, tiles, bytes }`, one file per tile), `motorwayLanes` (file with lanes, limits and joins for the traffic) and
`motorwayBuild` (the commit whose code the part needs). `tools/mix_world.py` carries the four layers into a joined world,
`tools/bake/motorway/finish.sh` adds the other two. Formats: [dev/motorway.md](../dev/motorway.md).
