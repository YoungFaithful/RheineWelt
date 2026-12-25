# Overview tier: the whole area as a simple far version

For display only (horizon, ground to fly over). No collision, no street data.
World frame as in `docs/contracts/world.md`: metres, x east, z south, y above sea level.
All numbers little-endian. A tested reader is `decode.js` in this folder: plain
JavaScript without imports, copy it and use it.

| File | What |
|---|---|
| `manifest.json` | list of tiles; load this first |
| `{ix}_{iz}.bin` | ground heights, building blocks, tree points of one 500 m tile |
| `{ix}_{iz}.webp` | aerial photo of the tile, 512 × 512 px, sRGB, north up |
| `water.json` | all water surfaces |

## `manifest.json`

`{"version":1,"tileSize":500,"gridSamples":51,"gridStep":10,"edgeSamples":251,"edgeStep":2,"bytes":…,"credits":[…],"tiles":[…]}`

One entry of `tiles`:
`{"id":"0_-3","x0":0,"z0":-1500,"minY":…,"maxY":…,"blocks":…,"trees":…,"bytes":{"bin":…,"webp":…},"districts":["Benrath"]}`

- `x0`, `z0`: north-west corner of the tile. `minY`, `maxY`: ground only; add 60 m on top for a bounding box that also holds buildings and trees.
- `districts` empty: the tile lies outside the four districts (mission place, or it fills up its square kilometre).
- 180 tiles, 1.5 million triangles without the trees; 356,000 tree points: draw trees near the viewer only, or as very cheap shapes.
- Each tile is independent. Draw a tile either from here or from the detailed tile of the same id, never both.

## `{tile}.bin`

| Offset | Type | Meaning |
|---|---|---|
| 0 | 4 bytes | `OVW1` |
| 4 | uint32 | offset of section 1, height grid |
| 8 | uint32 | offset of section 2, border heights |
| 12 | uint32 | offset of section 3, blocks |
| 16 | uint32 | offset of section 4, trees |
| 20 | uint32 | file size |

Every section starts on a multiple of 4.

### 1. Height grid
`uint16[51 × 51]`, centimetres above sea level. Row `j` runs south, column `i` east:
x = x0 + 10·i, z = z0 + 10·j, value `[j·51 + i]`. Same cell diagonal as the detailed ground:
triangles `(i,j) (i,j+1) (i+1,j)` and `(i+1,j) (i,j+1) (i+1,j+1)`, facing up.
Samples under open water are 1 m lower than the real terrain, so that the water never lies in the plane of the ground.

### 2. Border heights: the join without a step
`uint16[4 × 251]`, centimetres, every 2 m: north, south, west, east border. North and south run west to east,
west and east run north to south.
These are the border samples of `height.bin` of the detailed tile (rounded to 1 cm), also at the tiles of the running
game; under open water they are exactly 1 m lower than there, hidden by the water. Draw the ground like this and it meets every neighbour, coarse or detailed, exactly:

- grid samples 1 to 49 in both directions as normal 10 m cells;
- the 10 m strip along each border as triangles between the 251 border points and the 49 inner samples next to them.

`decode.js` does this (`groundMesh`). The outer ring of the height grid is then not drawn.

### 3. Blocks
Simple blocks with a flat top, one mesh per tile after reading. The top is the mean height of the real roof, so a
block has the volume of the house, not its ridge height.

| Offset in section | Type | Meaning |
|---|---|---|
| 0 | uint32 ×4 | number of blocks `B`, of rings `R`, of corners `C`, of roof triangles `T` |
| 16 | 16 bytes × `B` | records, see below |
| 16 + 16B | int16 ×2 × `C` | corners, x and z in units of 2 cm from `x0`, `z0` (can lie outside the tile) |
| … + 4C | uint8 × `R` | corners per ring |
| … + R | uint8 ×3 × `T` | roof triangles, corner numbers counted from the block's first corner |

Record: `uint8` corners, `uint8` rings, `uint16` roof triangles, `uint16` lower edge (cm), `uint16` upper edge (cm),
`uint8 ×3` roof colour, `uint8 ×3` wall colour, 2 bytes unused. Corners, rings and triangles follow each other
in the order of the records.

- Colours are **sRGB** 0–255: convert to linear light. Roof = median of the aerial photo, wall = the colour rule of the plain detailed walls.
- The first ring is the outline, further rings are courtyards. The solid lies on the same side of every ring: with `d` =
  next corner − corner, the wall faces outward along `(d.z, 0, −d.x)`.
- **No flicker with the ground:** a block has no floor, and its walls start 1 m below the lowest ground at the building.
- A block belongs to one tile only and may reach over the border. Bridges and power pylons are left out.

### 4. Trees
`uint32 n`, then `n` × 8 bytes:

| Offset | Type | Meaning |
|---|---|---|
| 0 | uint16 | x, centimetres from `x0` |
| 2 | uint16 | z, centimetres from `z0` |
| 4 | uint8 | height above the ground, quarter metres |
| 5 | uint8 | crown radius, decimetres |
| 6 | uint8 | greenness in the April photo, 0 bare to 255 evergreen |
| 7 | uint8 | fixed random number |

One point for each 7 m square with canopy: tree masses, not single trees. No ground height: take it from the height grid (`heightAt`).

## `water.json`

`{"credit":"…","water":[{"id":"w122857897","tile":"-2_0","name":"…","kind":"river","y":…,"rings":[[x,z,x,z,…],…]}]}`

World metres; first ring outline, further rings islands; cut at the tile borders, `tile` says which. `y` = level of
the surface, already 10 cm above the measured one: draw it as it is. A lake has one level in all its
pieces; the Rhine and the streams have one per piece, with steps of a few centimetres between tiles. Skip pieces whose tile is drawn in detail, if the detailed tile
draws its own water.

## Colours

The photos come from the same aerial photo as the detailed `ground.webp` and are not graded. For the four tiles of the
running game they are copies of `ground_far.webp`. If the game changes the colour of the detailed ground (tint,
grain, exposure), it must apply the same change here.

## Credits
Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0; © OpenStreetMap contributors, ODbL 1.0.
