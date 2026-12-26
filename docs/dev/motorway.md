# Motorways around Düsseldorf: how the parts fit together

World frame, formats of a square: `docs/contracts/world.md`. This page is the agreement between the three
builders. Owner of this page, of the alignment and of the carriageways: `tools/bake/motorway/*.py`.

| Layer | Folder | Makes |
|---|---|---|
| carriageway | `tools/bake/motorway/` | ribbons (drawn and solid), lines on the road, terrain, ground pictures, plants of the woods, map data, manifest |
| roadside | `tools/bake/motorway/roadside/` | posts, guard rails and concrete barriers, boards, signs, gantries, noise walls, tree rows |
| structures | `tools/bake/motorway/structures/` | everything of a bridge but its driving surface, tunnels' walls and portals, pylons with cables, wind turbines |

## Where things lie

`$GAME_DATA/motorways/` (`node tools/paths.mjs` shows `GAME_DATA`)

- `osm/strip.pkl`: everything OpenStreetMap has within 700 m of any motorway of the region, all stretches (nobody downloads it again).
  Pickle of `{ways: [(id, tags, points[n,2] world metres, node ids)], areas: [(id, tags, shapely polygon)], nodes: [(id, tags, x, z)]}`;
  area ids are osmium's (way id · 2, relation id · 2 + 1). Made by `read_osm.py`. `osm/power.pkl`: same form, power lines, towers and wind
  turbines (3 km each side).
- `dgm1/`: the state's 1 m terrain, GeoTIFF per km².
- `osm/power_ground.json`: `{node id: metres above sea level}` of the pylons and turbines within 1.2 km of a motorway.
- `stretches.json`: `{name: [squares]}` of the twelve stretches 1a … 4c.
- `lines/<stretch>/alignment.json`: the lines of a stretch before its bake is finished. All twelve come from one solution, so a line
  has the same `id`, the same metres and the same heights in every stretch it touches; it is written there in full length, so
  **make things only in the squares of `squares`**. Ids and heights change with the next solution: remember OSM way ids, not line ids.
- `<stretch>/`: one baked stretch, a small world part. The pilot is `pilot/` (its own solution, its own ids).
- `world/`: the whole joined world with the newest bake that is fit to drive, read-only for everybody.

```
<stretch>/alignment.json                      the file roadside and structures are built from
<stretch>/tiles/<square>/height.bin …         finished terrain (cut and filled) and the other files of the contract
<stretch>/parts/<square>/carriageway.npz      triangles of the carriageway layer
<stretch>/parts/<square>/<layer>.npz          triangles of the other layers: `roadside.npz`, `structures.npz`
<stretch>/layers/<layer>.json                 manifest entry of a layer with files of its own (optional)
<stretch>/<layer>/<square>.bin …              those files (optional)
<stretch>/bridges/<square>/bridges.glb        written by merge.py from all parts
<stretch>/tiles/<square>/buildings_col.bin    written by merge.py from all parts
```

A new bake of the carriageway replaces the whole folder; the layers are run again after it. `corridor.py` replaces only a folder it made itself (mark `.made-by-corridor`) and none that is an input or overlaps one; a stretch
baked before the marks existed has to be moved away by hand. `square` = `{ix}_{iz}`, 500 m.
`parts/`, `layers/`, `alignment.json` and `chains.pkl` are not shipped with the world.

## alignment.json

```
{version: 1, stretch, credit, squares: [ids],
 lines: [{id, kind, class, ref, oneway, length, step,
          x[], z[], y[], ground[], left[], right[], lanes[], laneWidth[], laneLeft[], railLeft[], railRight[], median[],
          laneChanges: [{at, from, to, side, what, source}], limits: [{from, to, limit}],
          spans: [{kind, from, to, layer?, thick?, over?: [{line, at, atOther, clearance}]}],
          ways: [{id, from, to, reversed, tags}], endsAtOldSquare: [bool, bool]}],
 junctions: [{id, name, ref, x, z, lines: [{line, at}]}],
 meets: [{node, lines: [{line, at}]}],
 laneJoins: [{what, trunk, branch, at, side?, branchLanes: [first, last], trunkLanes: [first, last]}],
 profile: {rail, gravelTo, slopeFrom, slope, ditchMiddle, treesFrom}}
```

- One line = one carriageway of a motorway (`main`), one slip road or link (`link`), one other street (`road`), a foot or farm bridge
  (`path`) or a railway (`rail`). The order is the order of precedence: where two share ground, the earlier one is drawn and gives the height.
- Points stand every `step` metres (about 5): point k is at `k · step` metres along the line. **All distances (`from`, `to`, `at`) are
  metres along the line from its first point in this stretch**, not the motorway's official kilometre. `x, z` = the map's line, smoothed;
  for `oneway` lines it runs with the traffic; right of it is `(−dz, dx)` for a unit direction `(dx, dz)`.
- `y` = finished surface, level across. `ground` = the terrain before cutting and filling. The finished terrain beside the road is in `height.bin`.
- `left`, `right`: metres from the line to the edge of the paving, hard shoulder included.
- **`laneLeft`: metres from the line to the left edge of lane 1**, to the left; it can be negative. Middle of lane k = `−laneLeft + (k − 0.5) · laneWidth`
  metres to the right of the line. Never take the lanes as centred: the map's line may run anywhere on the carriageway (`placement`).
- `railLeft`, `railRight`: metres from the line to the guard rail's line: 0.5 outside the paving, in the middle of a narrow median.
  `median`: metres between the paving of this and the opposite carriageway, null where there is none within 25 m.
- `profile`, the cross section outside the paving, metres from its edge: gravel strip to `gravelTo`, round shoulder to `slopeFrom`, then the slope down
  `slope` : 1; beside higher ground a ditch 0.4 m deep with its middle at `ditchMiddle`, then the same slope up. Trees from `treesFrom`.
  Noise walls and gantry legs: between the rail and `slopeFrom`.
- `laneChanges`: the lane that `begins` or `ends`, on which `side`; `source` = `turn:lanes`, `slip road` or `assumed`.
- `limits`: km/h, `"none"` = the map says there is no limit, `null` = the map says nothing.
- `laneJoins`: `joins`/`leaves` = a slip road (`branch`) runs into or out of `trunk` on `side`; `runTogether`/`split` = the trunk begins or ends there and the
  branches' lanes are its lanes. Lanes counted from the left, 1 = leftmost.
- `spans` kinds: `bridge` (`thick` = room kept for the deck, `clearance` = metres from its underside to the surface of the line below;
  `at` along this line, `atOther` along the other), `tunnel`, `fill` and `cut` (more than 0.8 m above or below the terrain). A span ends where
  the map ends it; real openings are often a few metres longer.
- `ways.tags`: the tags that matter (lanes, maxspeed, destination…, bridge:name, tunnel:name, placement). `reversed`: the way was turned round, so
  `:forward`/`:lanes` tags read the other way.
- Need another field? It gets added here. Do not read the meshes or `chains.pkl`.

## Triangles of a layer

`parts/<square>/<layer>.npz`, arrays:

- `draw:<kind>` float32 `(n, 3, 10)`: per corner position (3), normal (3), uv in metres (2), dirt 0–1, opacity 0–1. Corners turn anticlockwise
  seen from the front. `kind` = a name of `PARTS` in `src/world/bridges.ts` (concrete, concrete_light, soffit, noise_wall, galvanised, steel_rail,
  steel_dark, rail_white, tunnel_lamp …) or of `LOOKS` in `src/world/streets.ts`, or `mark_line`, `mark_area`, `mark_arrow_…`.
- `solid` float64 `(n, 3, 3)`: what stops cars and carries wheels. Not drawn. Both sides count.

A triangle belongs to the square its middle lies in. `mesh.Soup` collects, sorts by square and writes: `Soup(squares)`, `.add(kind, pos, uv, mask, solid=, draw=)`,
`.quads`, `.box`, `.drum`, `.save(path, square)`. `uv run tools/bake/motorway/merge.py <stretch folder>` then writes the two files of the game and the manifest.

Things that repeat (posts, boards, pylons) should be instances with files and code of their own: put `<stretch>/<layer>/<square>.bin` beside
the squares and write `layers/<layer>.json` = `{"roadside": {"path": "roadside", "tiles": [ids], "bytes": n}, "credits": ["…"]}`.
merge.py copies it into the manifest; `tools/mix_world.py` carries `roadside` and `structures` over into the joined world.

## Who draws what at a bridge

- The ribbon runs over every bridge, solid, 3 cm steps at most, `y` of the line. **No other layer puts a solid or drawn surface into the space from
  `y − 0.05` to `y + 4.6` over the paving** (`left`/`right`), except overhead signs above 4.7 m.
- Structures adds slab, edge beams, parapets, piers, abutments, pylons, cables: the slab's top at most at `y − 0.05`, edges outside the paving, nothing of it or of its
  piers in the paving or the 4.6 m above any other line (`over` names those below; look at all lines near a pier).
- The guard rail on a bridge belongs to roadside, 0.5 m outside the paving. The parapet stands 0.9 m outside it (link 0.8, road 1.2).
- Until a layer exists, corridor.py draws a simple version itself. `--without roadside,structures` leaves them out.
- Deck heights or spans that are wrong or missing: send corrections (line's way id, metres, height), they are baked into the alignment. The same for a
  change of the terrain (portals, valleys): `height.bin` is written by the carriageway only.

## Tunnels

A tunnel is a trench in `height.bin` with the hill closed over it as grass (`corridor.lids`, solid) from one mapped end to the other, no further.
Kept for the structures layer, which draws walls, ceiling, portals and lamps: the trench is at least 1.2 m wider than the paving on both sides, the
underside of the lid is at least 5.5 m above the road (walls 0.9 m outside the paving, ceiling at 4.85 m).

## Structures: what others may read

`structures.json` of a stretch (build.py): `bridges` (line, way, from, to, headroom, longest span, `parapets` [side −1 left / 1 right, from, to]), `beside` (footpath
bridges that belong to a road's bridge and are not built: [way of the path, way of the road]), `tunnels` (line, way, from, to, name, limit, `portals` with place, height and
direction into the tunnel), `faces` (upright rectangles for paint: foot corner `at`, `along`, `up`, normal `out`), `open` (what could not be solved).
Parapets and tunnel walls are not in `buildings_col.bin`: `structures/<square>.json` holds their runs in the guard rails' format, and the game makes one smooth body of each
(`src/world/motorway/guard.ts`). `structures/power.json` (power.py) is one list of pylons, cables and turbines for the whole region.

## Many stretches

`corridor.py --stretches s.json --net net.pkl --solve` finds lines and heights of all at once (about 2 min), `--align <folder>` writes the alignments,
`--stretch 1a --out <folder>` bakes one. Order for one stretch: corridor.py `--without structures,roadside`, structures/build.py, roadside, merge.py, check.py.

`stretch.sh` does it with all layers, weeds and graffiti included. `stretches.json` is the only list of the squares.

## Joining and handing over

`tools/bake/motorway/join.sh <part> <out>`: three runs of `tools/mix_world.py` (city copy, south, centre: settings `CITY`, `SOUTH`, `CENTRE`), `tools/far.mjs`, then the
lanes for the traffic (`tools/traffic/motorway_lanes.py`). The part has the ordinary squares, `houses` and `roads` with empty lists. Squares that are there already are never
changed: a road comes out of them at their ground's height, also where its paving only brushes one. `<out>` is replaced only if
`mix_world.py` made it (mark `.made-by-mix_world`). `over.sh <part> <joined world> <out>` lays a newer part over a joined world.

In a build of `tools/stable.sh` (the package counts as part of the city copy; `$CITY` is a copy without motorway squares, a larger package replaces the smaller one):

```sh
python3 tools/mix_world.py --centre "$CITY" --around <package> --out <folder that stays>
FULL_WORLD=<south copy> CITY_WORLD=<that folder> MOTORWAY_PART=<package> tools/stable.sh <tag>   # both worlds are needed; writes the traffic lanes by itself (finish.sh)
```

`finish.sh` also opens the motorways of the part for the route finder where the survey (`tools/far.mjs`) takes the wall under a bridge's first metre, or the rail of a
bridge above, for one across the road.

Several stretches that are delivered together are baked as one: `stretches.json` gets an entry with the squares of all of them (signs, traffic lanes and power lines are one
file per part). Solve with the plain list, bake with `--stretch <that entry>`. 208 squares take about 30 minutes, 428 take 37.

`tools/bake/motorway/pack.sh <part> <out> <base world> …` makes the package: only what the game reads, `FILES.txt` (sha256), `BASE.txt` (the files of the neighbour squares the
part was fitted to; they must be the same where it is joined). An `<out>` that exists is replaced only if it is such a package. The manifest names the commit of the bake (`motorwayBuild`): serve a part only with code that contains it.

| In the manifest | What |
|---|---|
| `motorwayBuild` | commit that baked the part |
| `motorwayLanes` | `motorway-lanes.json`: lanes, limits, joins for the traffic |
| `roadside`, `structures`, `weeds`, `graffiti` | `{path, tiles, bytes}`: folders with a file per square |

Smooth solids: `roadside/<square>.json` `guard` = runs `[1 = begins here, 1 = ends here, then x, y of the road, z, direction to the road x, z, …]`; `structures/<square>.json`
`slide` = `[{low, high, line: run}]` for parapets and tunnel walls. `tools/far.mjs` does not read them: they are no walls across a road.

`tools/bake/motorway/blocked.py <joined world>` lists every piece of motorway the route finder takes for closed.

The street kind `road_motorway` (`src/world/streets.ts`): u = metres from the left lane's edge scaled to lanes of 3.75 m, opacity of the mask = lanes / 255. Yellow lines of
roadworks: mark `line_yellow`.
