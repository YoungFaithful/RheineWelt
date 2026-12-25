# Map data for the map screen and the radar

World metres as in `docs/contracts/world.md` (x east, z south). `line` = `[x, z, x, z, …]`; `rings` = first the
outline, then holes, not closed. Absent field = unknown or false. Everything is OpenStreetMap as mapped **today**
(credit "© OpenStreetMap contributors, ODbL 1.0" on the map screen), simplified for drawing: not for driving or routes.

## `map.json`

| Key | Entry |
|---|---|
| `bounds` | `[x0, z0, x1, z1]` |
| `districts` | `{name, label: [x, z], rings}`: Benrath, Urdenbach, Garath, Hassels |
| `streets` | `{rank, name, ref, oneway, pedestrian, bridge, tunnel, line}`; `rank` 1 motorway, 2 main road, 3 street, 4 service road; `pedestrian` 1 = named street without cars. Sorted thin to thick: draw in this order |
| `paths` | `{name, bridge, tunnel, line}`: footpaths, cycle paths, tracks (pavements left out) |
| `tracks` | `{kind: "train" or "tram", ref, use, length, line}`: centre line of every single track, joined to long lines, longest first. `ref` = number of the railway line; `use` = `main`, `branch`, `yard`, `siding`, `industrial`, `crossover` |
| `water` | `{rings}` |
| `streams` | `{name, width, line}` |
| `waterNames` | `{name, x, z}` |
| `green` | `{kind, rings}`; `field grass park allotments cemetery sport wood`, in drawing order |
| `buildings` | list of `rings`: neighbouring houses joined to blocks |

Draw order: green, water, streams, buildings, paths, streets, tracks, districts, symbols.

## `pois.json`

`{categories: {id: German label}, pois: [{id, category, type, name, street, streetFrom, number, district, x, z, chain, brand, area}]}`

- `id`: OpenStreetMap id with `n`/`w`/`r`. `type`: the exact OpenStreetMap value. No `name` = mapped without one.
- `chain: true`: the name is a chain or brand (tagged as such, or on a list of known names in `map.py`). Show no logo.
- `streetFrom`: `map` = address as mapped, `nearest` = the nearest named street, a guess.
- `district` absent = outside the four districts.

`pois.csv`: the same list as a table for the owner (semicolons, opens in Excel). The column "Name 2005" is empty and his to fill;
the `id` column ties each row to `pois.json`.
