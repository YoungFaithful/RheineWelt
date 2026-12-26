# Extending the world

How to change, enlarge and publish the baked 3D world. File formats: [contracts/world.md](contracts/world.md). Where to put a second town: [new-region.md](new-region.md). What happens in the world (places, races, jobs): [region-content.md](region-content.md).

Every procedure carries one of these marks:

- **run during development of 0211**: the maintainers did it this way for Düsseldorf
- **read from code, not run by me**: written from the scripts; no run in this form is known
- **untried**: nobody has done it

Where only a part has been run, the text says which. Times and sizes are given only where they were measured; otherwise it says "not measured".

**Contents:** [What to do for which wish](#what-to-do-for-which-wish) · [a) The world on disk](#a-the-world-on-disk) · [b) Raw data](#b-raw-data) · [c) Baking](#c-baking) · [d) Landmarks, street furniture, signs](#d-landmarks-street-furniture-signs) · [e) Motorways](#e-motorways) · [f) Packing and publishing](#f-packing-and-publishing) · [g) What goes wrong](#g-what-goes-wrong)

## What to do for which wish

| You want to | Go to |
|---|---|
| try the tool chain on one square kilometre | [c1](#c1-one-square-kilometre-by-hand) |
| add ground around the city | [c2](#c2-add-squares), then [c4](#c4-join-worlds) |
| cure one road, one fence, one house | [c3](#c3-correct-something-by-hand) |
| put a change into a finished world | [c5](#c5-lay-an-addition-over-a-world) |
| check a world before you hand it over | [c6](#c6-check-a-world) |
| model a building people recognise | [d1](#d1-a-landmark-building) |
| give others your world | [f](#f-packing-and-publishing) |

**Before you start:** the raw data, map cuts and intermediate layers of 0211 are **not published**, only the finished world is. You fetch and bake what you need yourself. Nor can you re-bake a single tile of the published world in place: `bake.py` wants the houses, streets and bridges folders the tile was made from. The two ways open to you are new squares joined around the published world (c2 + c4) and additions made from the finished files (c5, d1).

You need macOS, Python 3.12, `uv` and Node. Several bake tools call macOS programs; the list is in [new-region.md](new-region.md#macos-only-parts). Baking on Linux is untried.

## a) The world on disk

### Frame and names

- `x` = easting − 351000, `z` = −(northing − 5669000), `y` = metres above sea level, all in EPSG:25832. **North is −z.**
- A **state square** is 1 km, named after its south-west corner in km: `351_5669`.
- A **tile** is 500 m, named `{ix}_{iz}`: `ix = floor(x / 500)`, `iz = floor(z / 500)`. A state square `E_N` holds four tiles: `ix = (E − 351)·2 + {0, 1}`, `iz = (5669 − N)·2 − 2 + {0, 1}`. So `351_5669` is `0_-2 1_-2 0_-1 1_-1`.
- Many names begin with a minus. Write `--tiles=-15_-15` with the equals sign, otherwise the value is taken for an option.

### Layers of a finished world

| In the world folder | What | Made by |
|---|---|---|
| `manifest.json` | list of tiles, files, sizes, layers, credits; the game loads nothing that is not in it | `bake.py`, `mix_world.py` |
| `tiles/{t}/height.bin`, `ground.webp`, `ground_far.webp` | ground, aerial photo | `bake.py` |
| `tiles/{t}/data.json` | map layer: roads, water, outlines, points, names | `osm_layer.py` → `bake.py` |
| `tiles/{t}/trees.bin`, `shrubs.bin` | trees, bushes | `trees.py` → `bake.py` |
| `tiles/{t}/surface.png` | ground classes (asphalt, grass, …) | `surface.py` → `bake.py` |
| `tiles/{t}/furniture.json` | invented lamps, bins, benches | `fill_gaps.py` → `bake.py` |
| `tiles/{t}/buildings.glb`, `buildings_col.bin` | plain building shapes; everything solid | `bake.py` |
| `houses/{t}/`, `houses/kit/` | house fronts with windows and doors; shared parts | `facades.py` (wall colours), `facade_gen.py` |
| `roads/{t}/` | drawn streets, markings, kerbs | `roads_measure.py`, `roads_geom.py` |
| `bridges/{t}/`, `bridges/crossings.json` | bridges, underpasses, tunnels; which way runs on which level | `full_area/decks.py`; `bridges.py` for the first four tiles only |
| `barriers/{t}.json` | fences, walls, guard rails, gates, road closures | `barriers.py` |
| `landmarks/<name>/` | hand-made buildings | `landmarks/build.py` |
| `overview/` | the far view of the whole city | `full_area/overview.py` |
| `far/` | survey the game reads first to load by distance | `tools/far.mjs` |
| `signs/` | road signs known from the map, boards with words | `tools/signs/facts.py` |
| `roadside/`, `structures/`, `weeds/`, `graffiti/`, `motorway-lanes.json` | motorways only | `motorway/`, `tools/traffic/motorway_lanes.py` |

Script names without a folder are in `tools/bake/`.

### The rule

**A world folder that has been served or published is never edited.** Every change becomes a new folder:

1. bake or copy into a new folder
2. check it (c6)
3. point the game at it
4. keep the old folder as the way back

An edit in place breaks pages that are loading at that moment, and leaves nothing to go back to. `publish.py` and `into_world.py` refuse a target that exists. `mix_world.py` deletes and makes anew an `--out` folder that it made itself, and refuses any other that is not empty. **`bake.py --out` replaces files in place**: name a folder of your own, never a downloaded one.

### Point the game at your world

The game reads `/world-full` if `public/world-full/manifest.json` exists, otherwise `/world`. To try a folder of your own, make `public/world-full` a link to it. If something is there already, move it away first and put it back later; `pnpm world:get` leaves a link that leads out of `worlds/` alone.

```sh
ln -s <your world folder> public/world-full
PORT=5180 pnpm dev
```

Open the game with `?as=player` in a test browser, or normally in your own. `/?off=fullWorld` shows the four centre tiles for comparison.

## b) Raw data

### Folders

```sh
node tools/paths.mjs                    # shows where the tools look
eval "$(node tools/paths.mjs --sh)"     # sets GAME_DATA, GAME_RAW, GAME_WORLD, GAME_AREA_WORLD in this shell
```

How to change them: [setup.md](setup.md#folders-for-baking). All commands below assume the second line was run in the repository's top folder.

### Sources

| Data | From | Used for | Licence |
|---|---|---|---|
| ground heights 1 m, `dgm1_tiff` | opengeodata.nrw.de | ground | dl-de/zero-2-0 |
| surface heights 0.5 m, `ndom50_tiff` | same | tree heights, bridge decks | dl-de/zero-2-0 |
| buildings LoD2, `lod2_gml` | same | houses | dl-de/zero-2-0 |
| aerial photo 10 cm, `dop_jp2_f10` | same | ground picture, road widths, trees | dl-de/zero-2-0 |
| 3D mesh | gis.nrw.de, scene service | average wall colours | dl-de/zero-2-0 |
| laser points | opengeodata.nrw.de | `bridges.py` only, by hand into `$GAME_DATA/raw-extra` | dl-de/zero-2-0 |
| map | OpenStreetMap through [Geofabrik](https://download.geofabrik.de/europe/germany/nordrhein-westfalen/) | roads, water, names, points, lines | ODbL 1.0: the derived data stays ODbL, and the credit must be visible |
| photos of landmarks | Wikimedia Commons | to look at while modelling, never shipped | each its own; `photos.py` writes `CREDITS.txt` |

**Not allowed as a source:** Google Maps, Street View, Earth and any other service whose terms forbid deriving data. That includes looking up positions there and tracing them.

One state square is about 50 MB of raw files (`348_5666`: 1.8 + 4.0 + 28.9 + 16.0 MB); squares differ.

### Polite fetching

`full_area/fetch.py` and `mesh_fetch.py` are built for it: one file after the other with a pause, a size check, at most three tries, resumable. Keep it that way:

- no more parallel requests than the tools use (`mesh_fetch.py --parallel` allows 1 to 4)
- a generic client name; never a person's name or e-mail address
- Wikimedia: list categories instead of searching, wait 6 to 8 s between requests when it gets strict, honour `Retry-After`

### What no script does

You do these by hand. Each is a good first issue.

| Missing | By hand |
|---|---|
| the state's file listings | see c2, step 2 |
| the regional map file | download `duesseldorf-regbez-latest.osm.pbf` from Geofabrik |
| `<home>/boundaries/city.json` (outline of the city and its districts) | from OpenStreetMap; format in c4, step 4. Only the sign tool and `city.py` need it |
| laser points | download by hand; only for the first four tiles |

## c) Baking

### c1) One square kilometre by hand

**Run during development of 0211** for the first square; the later squares went through the chain (c2). Use this to understand the steps or to debug one of them.

Time: `roads_measure.py` took 35 s for the first square; the rest not measured. Disk: about 70 MB of working data and 42 MB of finished world per km².

1. Do steps 1 to 4 of c2. Then fetch the square, and the ground of its eight neighbours, without which the borders do not fit:

   ```sh
   export AREA_HOME=$GAME_DATA/areas/<name>   # the home folder made in c2
   export BAKE_RAW=$AREA_HOME/raw-links
   K=<E_N>; L=$AREA_HOME/layers; W=$AREA_HOME/world
   uv run tools/bake/full_area/fetch.py --tiles $K
   uv run tools/bake/full_area/fetch.py --tiles <the eight neighbours, E_N,E_N,…> --only dgm1_tiff
   mkdir -p "$L" "$AREA_HOME/facades" "$AREA_HOME/roads"
   ```

2. Map layer, trees, ground classes, invented street furniture:

   ```sh
   uv run tools/bake/osm_layer.py --tiles $K --pbf $AREA_HOME/osm/area.osm.pbf --out $L
   uv run tools/bake/trees.py     --tiles $K --out $L
   uv run tools/bake/surface.py   --tiles $K --out $L
   uv run tools/bake/fill_gaps.py --tiles $K --out $L
   uv run tools/bake/layers_check.py --tile $K --layers $L --out $AREA_HOME/pictures   # pictures to look at
   ```

3. Wall colours:

   ```sh
   uv run tools/bake/mesh_fetch.py --tile $K --cache $AREA_HOME/mesh-cache --buildings $BAKE_RAW/LoD2_32_${K}_1_NW.gml
   uv run tools/bake/facades.py --tile $K --raw $BAKE_RAW --cache $AREA_HOME/mesh-cache --out $AREA_HOME/facades
   ```

4. First bake: ground and outlines, which the street tools measure.

   ```sh
   uv run tools/bake/bake.py --raw $BAKE_RAW --tiles $K --out $W --layers $L --facades $AREA_HOME/facades --parts-later
   ```

5. Streets:

   ```sh
   uv run tools/bake/roads_measure.py --km $K --photo $BAKE_RAW/dop10rgbi_32_${K}_1_nw_<year>.jp2 --out $AREA_HOME/roads --layers $L --world $W/tiles
   uv run tools/bake/roads_geom.py --note-small --km $K --out $AREA_HOME/roads --layers $L --world $W/tiles
   ```

6. Bridges, house fronts and the second bake depend on each other and on the neighbours. Let `chain.py` do them (c2). It continues from the files that are there, but not from the steps: it repeats what has no `status/<step>.ok`.
7. Look at the result: `uv run tools/bake/check_world.py --world $W --layers $L`.

`bake.py`, what to know:

- Without `--parts-later` it **deletes and rewrites** `houses/`, `roads/`, `bridges/` and `landmarks/` in `--out` from the folders you name. If one of them exists and you do not name its source, it stops before it writes anything. **Name a folder that covers one square and the others lose theirs**: no check stops that.
- With `--parts-later` those folders stay. End a row of such runs with one `bake.py --attach …`.
- It refuses to mix tiles of two bake versions.

### c2) Add squares

The chain was **run during development of 0211** for four rings (32, 62, 75 and 91 squares). Starting it for a few squares of your own with a hand-made `tiles.json`, as here, is **read from code, not run by me**, with one exception: steps 3 to 5 were run for a small box and work, and the list of step 4 had the same files as the real one for the twelve squares compared.

You make your squares in a home and a world of your own, and join them to the published world afterwards (c4). Take whole squares that touch the existing world, so that roads continue.

Needs: the installed full city (`pnpm world:get --full`) or another world for the house kit, and free disk: the chain waits below 60 GB, or below `AREA_MIN_FREE` bytes if you set it. Time per square: not measured for the chain as a whole. The slowest part is the wall colours, one polite request after the other.

1. Make a home. Git ignores only `raw/`, `cache/` and `world-full/` in the repository's `data/`, so set `GAME_DATA` to a folder outside the repository first.

   ```sh
   export AREA_HOME=$GAME_DATA/areas/<name>
   mkdir -p $AREA_HOME/listings $AREA_HOME/osm $AREA_HOME/kit
   ```

2. Fetch the state's four listings (3 to 4 MB each):

   ```sh
   B=https://www.opengeodata.nrw.de/produkte/geobasis
   curl -sSf $B/hm/dgm1_tiff/dgm1_tiff/index.json     -o $AREA_HOME/listings/dgm1_tiff.json;   sleep 2
   curl -sSf $B/3dg/lod2_gml/lod2_gml/index.json      -o $AREA_HOME/listings/lod2_gml.json;    sleep 2
   curl -sSf $B/lusat/akt/dop/dop_jp2_f10/index.json  -o $AREA_HOME/listings/dop_jp2_f10.json; sleep 2
   curl -sSf $B/hm/ndom50_tiff/ndom50_tiff/index.json -o $AREA_HOME/listings/ndom50_tiff.json
   ```

3. Cut the map. The box is `E,N,E,N` in metres (EPSG:25832), at least 2 km wider than your squares on every side:

   ```sh
   uv run tools/bake/osm_cut.py --pbf <duesseldorf-regbez-latest.osm.pbf> --out $AREA_HOME/osm/area.osm.pbf --bbox <E,N,E,N>
   ```

4. Write `$AREA_HOME/tiles.json`, the list every later step reads. Save this as a file outside the repository, for example `area.py`:

   ```python
   import json, os, re, sys
   from pathlib import Path
   home, window, squares = Path(os.environ["AREA_HOME"]), [int(v) for v in sys.argv[1].split(",")], sys.argv[2].split(",")
   base = "https://www.opengeodata.nrw.de/produkte/geobasis/"
   products = {"dgm1_tiff": ("hm/dgm1_tiff/dgm1_tiff", r"dgm1_32_{e}_{n}_1_nw_\d+\.tif"),
               "lod2_gml": ("3dg/lod2_gml/lod2_gml", r"LoD2_32_{e}_{n}_1_NW\.gml"),
               "dop_jp2_f10": ("lusat/akt/dop/dop_jp2_f10", r"dop10rgbi_32_{e}_{n}_1_nw_\d+\.jp2"),
               "ndom50_tiff": ("hm/ndom50_tiff/ndom50_tiff", r"ndom50_32{e}_{n}_1_nw_\d+\.tif")}
   lists = {p: (home / "listings" / f"{p}.json").read_text() for p in products}
   around = {f"{int(k[:3]) + i}_{int(k[4:]) + j}" for k in squares for i in (-1, 0, 1) for j in (-1, 0, 1)} - set(squares)
   raw, tiles, rings = {}, [], {"1": [], "2": []}      # ring 2 = the neighbours: fetched for the borders, not baked
   for k in [*squares, *sorted(around)]:
       e, n = k.split("_")
       files = {}
       for p, (folder, pattern) in products.items():
           hits = re.findall(r'"name":"(' + pattern.format(e=e, n=n) + r')",\s*"size":"(\d+)"', lists[p])
           if hits:
               name, size = max(hits)
               files[p] = {"name": name, "size": int(size), "url": f"{base}{folder}/{name}"}
       if len(files) < len(products):
           print(k, "left out, the state has no", sorted(set(products) - set(files)))
           continue
       ring = 1 if k in squares else 2
       raw[k] = files
       rings[str(ring)].append(k)
       for i in (0, 1):
           for j in (0, 1):
               ix, iz = (int(e) - 351) * 2 + i, (5669 - int(n)) * 2 - 2 + j
               tiles.append({"id": f"{ix}_{iz}", "ix": ix, "iz": iz, "districts": [], "share": 1.0, "stateTile": k, "ring": ring})
   (home / "tiles.json").write_text(json.dumps({"tileSize": 500, "window": window, "stateTiles": rings["1"],
       "rings": rings, "tiles": tiles, "raw": raw, "south": []}, indent=1))
   print(len(rings["1"]), "squares to bake,", len(rings["2"]), "neighbours,", round(sum(f["size"] for k in raw for f in raw[k].values()) / 1e6), "MB to fetch")
   ```

   ```sh
   python3 area.py <x0,z0,x1,z1> <E_N,E_N,…>      # first the window in world metres, then the squares
   ```

   If the window begins with a minus, that is fine here. It should be your squares plus 1 to 2 km on every side and lie inside the box of step 3. The script adds the eight neighbours of every square: their ground and map are fetched so that heights and roads fit at the border, but they are not baked. A single square therefore fetches nine squares, roughly half a gigabyte. "left out" means the state has no such file: outside North Rhine-Westphalia.

   For all of Düsseldorf `full_area/city.py` writes this file instead, with rings by district. It needs `boundaries/city.json` and the `tiles.json` of the four southern districts, which are not published.

5. Read the map once, before the chain starts, because the chain expects the result:

   ```sh
   (cd tools/bake/full_area && uv run --python 3.12 --with osmium --with pyproj --with numpy --with 'shapely>=2' --with pillow --with rasterio --with lxml --with scipy python -c 'import osm_all; osm_all.load()')
   ls $AREA_HOME/osm_all.pkl
   ```

   Never load a `.pkl` or `.pickle` cache somebody else made: loading one runs code.

6. Give the chain the house kit of the world you want to join. It must be the same kit, or the join refuses:

   ```sh
   cp -R worlds/de-0211-duesseldorf/world-full/houses/kit $AREA_HOME/kit/
   echo '[]' > $AREA_HOME/kit/lowered.json; echo '[]' > $AREA_HOME/kit/landmarks.json
   ```

7. Run **one** square to the end. Choose one with houses, a bridge and a main road; try a square of fields and one at the edge next, since empty squares have broken tools before:

   ```sh
   AREA_WORLD=$AREA_HOME/world AREA_LIVE=$AREA_HOME/kit BAKE_RAW=$AREA_HOME/raw-links \
     python3 tools/bake/full_area/chain.py --ring 1 --squares <E_N> --jobs 2
   ```

8. Then all of them. Let the trial square get the bridges of the whole ring: delete its `houses-<E_N>.ok`, `base2-<E_N>.ok` and `barriers-<E_N>.ok` in `$AREA_HOME/status/`, then run the same command without `--squares`. In ring 1 `attach1` runs again here: first remove the two folders named under "Reading the chain".

Reading the chain:

- `$AREA_HOME/status.txt` says in one look what is done, running and why it waits (disk, memory under 30 %, load over 12). Errors: `chain.log`, then `logs/<step>.log`.
- A finished step leaves `status/<step>.ok` with its seconds. Stop and start the chain as you like. To repeat a step, delete its `.ok` **and those of all steps after it**.
- **Before `attach1` runs again in ring 1**, remove the house fronts and bridges from the world you bake: `rm -rf $AREA_HOME/world/houses $AREA_HOME/world/bridges` (the folder you gave as `AREA_WORLD`, never a joined or downloaded world). In ring 1 `attach1` does not name their sources, so `bake.py` stops with "has houses, bridges, and this run would remove them", and the chain leaves out every step after it. `attach2` puts both back from `$AREA_HOME/buildings-detail` and `$AREA_HOME/bridges`. Later rings name the sources and need no such step. (Read from code.)
- A step that fails twice is given up, and everything that needs it is left out; the rest goes on. "END … failed […]" is not a finished ring.
- The order is fixed for a reason: the bridges are computed for the whole ring at once, on ground that no bridge has changed yet. Never start `decks.py` by hand without `--squares` once the second bake (`base2`) has begun: it would take changed ground for raw ground.
- A later ring: `--ring 2`. Squares of earlier rings at its border get their bridges, houses and second bake again by themselves. `--redo E_N,…` also bakes their ground and streets anew.
- Do not edit scripts in `tools/bake/` while the chain runs. Use a second checkout.

### c3) Correct something by hand

The overrides win over everything the tools find out. Each entry has a `why` or `note`; write one.

| File in `tools/bake/` | Corrects | Key |
|---|---|---|
| `roads_overrides.json` | kerb distances (`l`, `r`), strips beside the road (`left`, `right`), or the whole middle line (`line`) | way id `w…` |
| `outline_overrides.json` | height of a building, or `skip` | id in the map |
| `facade_overrides.json` | colour, material, kind, roof of a house | building id `DENW…` |
| `colour_overrides.json` | measured wall and roof colours | building id `DENW…` |
| `palace_fences.json` | fences on the grounds of Schloss Benrath | map id |
| `full_area/closed.json` | streets closed with concrete barriers (`lines`), gates left open (`open`) | position; `on` = way id |
| `full_area/ramps_hand.json` | ramps and plates where a bridge and the ground do not meet | list of way ids |

Building ids differ only in capital and small letters. Never use them as file names on a Mac disk.

**Who can use this:** the first five files act during a bake, so you need the home of that square (c2). The last two also work on a copy of a finished world.

**A road** (run during development of 0211):

1. Measure in the aerial photo and add the entry.
2. Repeat from the map layer on. In a chain home, delete these files from `status/`: `osm-E_N*`, `trees-…`, `surface-…`, `gaps-…`, `base1-…`, `measure-…`, `streets-…` of the square, and the steps of the whole ring after them (`attach1`, `decks`, `houses`, `collect`, `base2`, `attach2`, `barriers`). In ring 1 remove `houses/` and `bridges/` first (c2, "Reading the chain"). If you gave a `line`, also delete `osm_all.pkl`, or the old middle line is read from it.
3. If you gave a `line`: `python3 tools/traffic/moved_lanes.py --write`. The bus lines follow the map, and without this step the buses lose that lane. Commit the changed line files.
4. If a race uses the road, check the courses again ([region-content.md](region-content.md#races)).

**Close a street that cannot be driven** (run during development of 0211):

1. Add `{"why": "…", "line": [x, z, x, z], "on": "<way id>"}` to `lines`: a line across the street, on the ground before the fault.
2. Work on a copy: `cp -cR <world> <new world>` (`-c` only on a Mac; elsewhere `cp -R`).
3. `uv run tools/bake/barriers.py --world <new world> --tiles=<tile>`
4. `uv run tools/bake/full_area/blocked.py --world <new world>`, so that routes avoid it. Never on a joined world: it consists of links and would write into the original.
5. `close_faults.py` proposes such lines from the results of the two driving checks (c6).

**A ramp by hand** (run during development of 0211): add it to `ramps_hand.json`, then `uv run tools/bake/full_area/ramps.py --world <fresh copy> --drive drive.json --ride ride.json --hand tools/bake/full_area/ramps_hand.json` (the two lists come from c6). Never twice on the same copy.

Two tiles lose a hand cure when their bridges are baked again: `-15_-15` needs `full_area/free_ramp.py` afterwards; in `-12_-18` tunnel boxes return under the theatre, which `landmarks/on_newer_world.py` takes out.

### c4) Join worlds

**Run during development of 0211** for centre, south, city and motorway. Putting squares of your own around the *published* city is **untried**.

1. Join. The centre wins where both have a tile:

   ```sh
   CITY=worlds/de-0211-duesseldorf/world-full
   python3 tools/mix_world.py --centre $CITY --around $AREA_HOME/world --out <joined folder>
   ```

   `--out` becomes a folder of links. One that this script made before is deleted first; any other folder that is not empty stops it. Both sources must stay where they are. The script stops if version, origin, tile size, ground classes or house kit differ. Three worlds: join the outer pair first.

2. The far view is joined only if both worlds have an `overview/` folder. The chain writes yours to `$AREA_HOME/overview`; before step 1 put it into your world: `cp -cR $AREA_HOME/overview $AREA_HOME/world/overview`. (Read from code.)

3. Make the survey for loading by distance anew; the join drops it. Minutes; over 20 minutes were seen on a loaded machine. Without it the game works and starts slower.

   ```sh
   node tools/far.mjs --world <joined folder>
   ```

4. Make the signs anew; the join does not carry them. Without them the game knows only the signs of the first 48 tiles.

   ```sh
   uv run tools/signs/facts.py --pbf <home>/osm/area.osm.pbf --tiles <joined folder>/manifest.json --out <joined folder>/signs
   ```

   The map cut must cover **all** joined tiles. The tool also reads `<home>/boundaries/city.json`, found from the place of the map file: `{"city": <GeoJSON geometry>, "parts": {"<district>": <geometry>}}` in EPSG:25832. "Düsseldorf" is written into the tool.

5. Check the seam: `uv run tools/bake/full_area/seams.py --world <joined folder> --only=<your tiles at the border>`, then c6. A height difference at the seam usually means that one side was baked without its neighbour's ground file, or that the published side was lowered for a bridge there.

`tools/stable.sh <tag>` is the maintainers' build. It does steps 1, 3 and 4 for their worlds and shows real shop and car names, so do not publish what it makes.

### c5) Lay an addition over a world

An **addition** is a folder with only the changed files, a full `manifest.json` and `FILES.txt` (file, bytes, md5, md5 of the file it replaces, separated by tabs). `landmarks/into_world.py`, `landmarks/roofs.py`, `tunnel_addition.sh`, `deck_lamps.py` and `river_spans.py` write such folders. `tunnel_addition.sh` also makes `<addition>.joined` beside it, and stops if a folder of that name is there that it did not make. The maintainers laid about a dozen of them this way, but the script was never kept in the repository. The one below is new: **run on a small made-up folder only**.

1. Copy the world the addition was made from: `cp -cR <old world> <new world>` (`-c` uses no extra space on APFS; on other systems `cp -R`). Never copy a folder of links.
2. Save as `lay.py` outside the repository and run `python3 lay.py <old world> <addition> <new world>`:

   ```python
   import hashlib, shutil, sys
   from pathlib import Path

   old, addition, new = map(Path, sys.argv[1:])   # new = the copy of old
   md5 = lambda f: hashlib.md5(f.read_bytes()).hexdigest() if f.exists() else "new"
   rows = [l.split("\t") for l in (addition / "FILES.txt").read_text().splitlines() if not l.startswith("file\t")]
   if all(r[0] != "manifest.json" for r in rows):
       rows.append(["manifest.json", "", md5(addition / "manifest.json"), md5(old / "manifest.json")])
   wrong = [r[0] for r in rows if md5(addition / r[0]) != r[2] or md5(old / r[0]) != r[3]]
   if wrong:
       sys.exit(f"made for another world, or damaged: {wrong[:10]}")
   for r in rows:
       (new / r[0]).parent.mkdir(parents=True, exist_ok=True)
       (new / r[0]).unlink(missing_ok=True)        # never write through a link
       shutil.copyfile(addition / r[0], new / r[0])
   print(len(rows), "files laid into", new)
   ```

3. "made for another world" means somebody changed the same files since. Make the addition again on the newest world; for landmarks `landmarks/on_newer_world.py ADDITION OLDBASE NEWBASE OUT` merges the two. Laying it anyway would undo the other change.
4. Join and survey (c4), check (c6), then name the base and the change in your pull request.

Many tools in `full_area/` (`clear.py`, `flaps.py`, `smooth.py`, `ramps.py`, `under_deck.py`, `under_lids.py`, `tidy.py` in `landmarks/`, …) cure one kind of fault in a finished copy. Their first lines say what they change, and whether they may run twice.

### c6) Check a world

**Run during development of 0211.** All of these only read. Times not measured.

```sh
W=<world>
uv run tools/bake/check_world.py --world $W                                  # files against the contract
uv run tools/bake/full_area/seams.py --world $W                              # height and streets at tile borders
uv run tools/bake/full_area/drive_check.py --world $W --json drive.json      # under, through and over every bridge and tunnel
uv run tools/bake/full_area/ride_check.py  --world $W --json ride.json       # steps in every street
uv run tools/bake/full_area/picture.py --world $W --eye X Z --to X Z --out look.png    # a picture without a browser
node tools/posts/count.mjs --world <joined folder>                           # posts standing in the carriageway
WORLD=<absolute path of the world> pnpm exec vitest run tests/unit/roads.test.ts tests/unit/streets.test.ts tests/unit/tree-clearance.test.ts --maxWorkers=1
```

For the last line choose from `tests/unit/` what fits your change. The tests were written for the four centre tiles; on another world a red one may ask for a place that world does not have.

- **Measure on the joined world**, not on one part of it. A fault on a tile the join replaces is none.
- Look at one picture or cross-section before you call something a fault. The checks have reported undersides of bridges as steps.
- `drive_check.py` uses a car 2.5 m wide and 2 m high. A bus is higher: drive the tunnels in the game with a bus too, in both directions.
- Then drive there yourself. What you did not look at, say so in the pull request.

## d) Landmarks, street furniture, signs

### d1) A landmark building

**Run during development of 0211** for about 30 buildings. The list, with what is still open: [landmarks-city.md](../regions/de-0211-duesseldorf/docs/landmarks-city.md). One landmark is one Python file, `tools/bake/landmarks/<name>.py`. Time per building: not measured.

Rules: no logos and no company lettering; the state of 2005; the far form very cheap. For bridges you model pylons, cables, piers and railings only. What cars drive on belongs to the bridge tools.

You need a finished world, and the `lod2_gml` files of the square and its neighbours in one folder (`fetch.py --only lod2_gml` in a home as in c2).

1. Position: take x, z from the map and the aerial photo, not from memory. Check that the tile is in the world's `manifest.json`.
2. Photos, to look at only:

   ```sh
   cd tools/bake/landmarks
   python3 photos.py list "Category:Schlossturm (Düsseldorf)"
   uv run --with pillow python photos.py sheet sheet.jpg "Category:Schlossturm (Düsseldorf)"
   python3 photos.py get schlossturm "File:<title>.jpg=front"
   ```

   They go to `$GAME_DATA/reference-photos/landmarks/<name>/` with a `CREDITS.txt`. They are never a texture and never in Git.

3. Write `<name>.py`. Start from `schlossturm.py` (small, round) or `johanneskirche.py` (church). The builder expects:

   | In the file | Meaning |
   |---|---|
   | `ANCHOR = (x, 0.0, z)` | zero point of the model in the world |
   | `build(far, ground, lod)` | returns the model (`Ctx`); `far` = the simple form; `ground(x, z)` = height |
   | `LOD2 = {"<E_N>": ["DENW…"]}` | optional: outlines of state buildings you want in `lod`, read from `--raw-next` |
   | `prepare`, `EXTRA`, `COLLISION` | optional, see `build.py` |

   Name the state's buildings your model replaces inside `build`: `cx.replaced += ["DENW…"]`. List **every** building under your outline, or old walls stay inside the model. Shared parts: `city.py`, `geom.py`, `parts.py`, `gothic.py`. Materials: `render stone slate tiles brick clinker trim glass water`.

4. Build. The result is `<models>/<name>/` with `near.glb`, `far.glb`, `collision.bin`, `manifest.json`:

   ```sh
   cd ../../..
   uv run tools/bake/landmarks/build.py <name> --world <world> --raw <lod2 folder> --raw-next <lod2 folder> --out <models>
   ```

5. Pictures without a browser, by day and by night, beside the photo. Open every picture:

   ```sh
   uv run tools/bake/landmarks/preview.py <pictures> views.json      # format of views.json: first lines of preview.py
   ```

6. Does a road, tunnel, rail or path run through it?

   ```sh
   uv run tools/bake/landmarks/clearance.py --world <world> --landmark <models>/<name>
   ```

   If something is not free, change the model, not the road.

7. House fronts of its square without the replaced buildings. This needs the square's `facades/`, `layers/` and `bridges/` folders from a bake home. **Without them you cannot do this step for the published world**: ask in the issue for a maintainer to run it.

   ```sh
   uv run tools/bake/facade_gen.py --raw <lod2 folder> --state-tile <E_N> --out <houses>/<E_N> \
     --facades <home>/facades --layers <home>/layers --landmarks <home>/bridges <models>/<name>
   ```

   Name every landmark that already stands in the square after `<home>/bridges` too, or its old house fronts come back inside it.

8. Make the addition and lay it (c5):

   ```sh
   uv run tools/bake/landmarks/into_world.py --world <world> --out <addition> --raw <lod2 folder> --houses <houses> --landmarks <models>/<name>
   ```

9. Make the roof solid, so that a helicopter can land: `roofs.py --world <world> --old <models> --out <roofs> <name>`, then the same with `--new <roofs> --lay <addition 2>`. `<world>` is the copy in which the landmark already stands; lay a second addition on a second copy.
10. Pictures from the road in the running game: `PORT=<port> node tools/shots/landmarks.mjs <pictures> spots.json day,night`. Drive past and, if there is a passage, through it.
11. Add a row to `landmarks-city.md` and the sources to `CREDITS.md` of the region.

Hand over one landmark from end to end before you begin a second.

### d2) Street furniture

Mapped lamps, bins, benches, bollards and stops come from OpenStreetMap through `osm_layer.py` (`points` in `data.json`). Where the map has none, `fill_gaps.py` invents some (`furniture.json`).

- **A thing is missing or in the wrong place:** correct it in OpenStreetMap if it is wrong in reality too; it comes with the next bake.
- **A new or better model:** `tools/assets/street/` builds the kit into `public/models/street/`; the game places it with `src/world/dressing/`. Run during development of 0211.
- **Check:** `node tools/posts/count.mjs --world <joined folder>` and `pnpm exec vitest run tests/unit/furniture-posts.test.ts tests/unit/posts.test.ts`.

### d3) Signs

**Run during development of 0211.**

1. A new kind of sign: add it to `tools/signs/faces.json`. The drawing must be in the public domain; `uv run tools/signs/fetch.py --out $GAME_DATA/signs/svg` gets them from Wikimedia Commons.
2. `uv run tools/signs/atlas.py --svg $GAME_DATA/signs/svg --out public/models/signs`
3. Which sign stands where, and the boards with words: `tools/signs/facts.py` (c4, step 4). Placing: `src/world/dressing/place-signs.ts`.
4. Check: `pnpm exec vitest run tests/unit/signs.test.ts`.

The game takes `<world>/signs` first and the shipped `public/models/signs/south` only if that is missing.

## e) Motorways

Motorways are not baked by the chain. They have tools of their own in `tools/bake/motorway/`, because at 200 km/h a 3 cm step is a jump. The agreement between their parts, with all file formats, is [dev/motorway.md](dev/motorway.md); the lanes for traffic come from `tools/traffic/motorway_lanes.py`.

**What exists:** twelve stretches (1a to 4c) are planned from one common solution of lines and heights. The first motorway is baked and joined, with traffic, guard rails, signs, bridges and plants. It has been driven little: say so when you build on it. **What is open:** the other stretches, and races on motorways (`motorwayRaces` in `src/core/switches.ts`, off).

**Bake a stretch** (run during development of 0211 by its authors, read from code by me; about 2 min for the common solution, the rest not measured):

1. Inputs in one folder: `strip.pkl` (`read_osm.py`), `power.pkl` (`read_power.py`), `power_ground.json`, `km.json`, and the ground files of the squares (`terrain.py`). None of them is published. The first lines of each script show the call.
2. Lines and heights of all stretches at once: `corridor.py --stretches <s.json> --net <net.pkl> --solve …`
3. One stretch with all layers: `tools/bake/motorway/stretch.sh <inputs> <joined world> <out> --stretches <s.json> --net <net.pkl> --stretch <name> --dgm <ground files>`. It bakes the carriageway, then structures, power lines, roadside, weeds, graffiti, merges and checks. **A layer that fails only prints `… FAILED`**; read the output.
4. `node tools/bake/motorway/drive.mjs --world=<joined world> --routes='[["name",[[x,z],[x,z]]]]' --out=<folder>` drives it. It links `public/world-full` to that world while it runs and puts your own link back at the end.

**Join it:**

1. `tools/bake/motorway/pack.sh <stretch> <package> <base world> …`
2. Around the city: `python3 tools/mix_world.py --centre <city> --around <package> --out <joined folder>`, then survey and signs as in c4.
3. `sh tools/bake/motorway/finish.sh <joined folder> <package>` adds the lanes for the traffic. Without it the motorway is empty.

`corridor.py`, `pack.sh`, `mix_world.py` and `join.sh` replace an output folder only if they made it themselves, and never an input. One from before they left marks has to be moved away by hand.

`join.sh` does all of it. It has no default folders and stops unless you set all three base worlds: `CITY` (the city copy, or give it as third argument), `SOUTH` (the southern districts) and `CENTRE` (the four centre tiles). It refuses under 7 GB of free disk, and refuses a package baked by code you do not have. That check looks for the commit in the Git history. The public repository began with a new history, so for packages from before you must give the commit yourself, after making sure that your code is not older: `CODE=<motorwayBuild from the package's manifest.json>`.

Learned on the way: guard rails made of single boxes threw cars into the air at their joints, so they are one smooth body now. Line ids change with every solution; remember OpenStreetMap way ids.

## f) Packing and publishing

Packing, the format, sizes and the steps of a release: [tools/world/README.md](../tools/world/README.md). In short: `pnpm world:pack` turns a joined world into parts, unchanged parts are not uploaded again, and `regions/<id>/region.json` names the pack that fits the code. A joined world needs `--linked <folder>` for each world it was joined from, and whoever packs for themselves without the maintainers' private list adds `--without-private-list`.

Before you pack:

- c6 is done on the joined world, and the survey and signs belong to it
- the credits in `manifest.json` name Geobasis NRW and OpenStreetMap
- nothing in it comes from a source section b does not allow

Contributors do not upload to the worlds repository. Offer your part in an issue with the label `area: world`: base world, squares or files changed, size, checks run, faults that remain with their positions.

## g) What goes wrong

| You see | Cause | Do |
|---|---|---|
| a bridge, underpass or tunnel cannot be driven: a wall across the road, a ceiling at 2 m, a step | the state's building model has bridges as solid blocks; ground and photo differ at bridges; two decks do not meet | `drive_check.py` and `ride_check.py` on the joined world; `what_hits.py --world W --drive drive.json` names the solid. Then `clear.py`, `ramps.py` or `tunnel_room.py` on a copy, or close the street (c3) |
| a landmark blocks a tunnel or road | its foot stands on it | `clearance.py` before laying it |
| bridges stand on dented ground, many tiles are odd at once | `decks.py` ran by hand after the second bake and took changed ground for raw ground | delete the `.ok` files of `base1` and everything after it for these squares; in ring 1 also remove `houses/` and `bridges/` from the baked world (c2, "Reading the chain"), or `attach1` stops; run the chain again |
| houses, streets or landmarks are gone | `bake.py` ran without `--parts-later`, with a folder that covers one square only | bake with all folders named, or finish with `--attach` |
| the game shows the old world, or only four tiles | wrong link, or no `manifest.json` behind it | `ls -L public/world-full/manifest.json`; look at the console; is another dev server answering on your port? |
| "is not valid JSON" while loading | the world was exchanged while the page loaded | build beside it, switch the link last |
| a cure of last week is gone | an addition made from an older world was laid | c5, step 3 |
| the base world has changed by itself | a tool wrote through a link of a joined folder | never run changing tools on a joined folder; restore from the pack or the older copy |
| "STOP: … GB must stay free", the chain waits | disk | free space, or lower `AREA_MIN_FREE` for this run. Delete only your own raw files, and only after the check |
| a tool crashes on one square only | no houses, trees or roads in it | cure the tool; try field and edge squares early |
| a gap or step along a line of tiles | neighbour's ground file missing, or only some of a square's four tiles delivered | fetch the neighbour's `dgm1`, bake the border squares again, always hand over whole squares |
| buses leave the road or vanish after a road override | the lines follow the old middle line | `moved_lanes.py --write` |
| HTTP 429 or "too busy" | too many requests | wait, then fewer; section b |
| a photo is in the pull request, or a texture was made from one | reference photos have share-alike licences or none | take it out, also out of the history of your branch; paint the texture or use CC0 |
| the picture check shows black or a wall | the camera stands in a house or a tree | move `--eye` |
