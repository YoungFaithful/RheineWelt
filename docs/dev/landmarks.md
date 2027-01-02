# How a landmark is built, with the castle tower as the example

A landmark is a model made in code (`tools/bake/landmarks/<name>.py`) with a near and a far level. The world pack carries both. A newer model
can stand in for the packed one without a new world: put its files in `public/models/landmarks/` and name them under `files` in the region's
`content/landmarks/finish.json`, with a `switch` of its own (`src/world/landmark-finish.ts`). Anchor and material names must stay the same.

## The castle tower (Schlossturm, Burgplatz), state of 2005

| Part | What the real one has | Known from |
|---|---|---|
| Shape | smooth foot, three round floors of nearly the same width, a floor with nine sides, a lantern with nine sides, low slate roof | far photo from the other bank (nearly without perspective), aerial picture |
| Number of sides | nine, not eight | aerial picture; positions of five corners in a corner-on photo, fitted for 8, 9 and 10 sides |
| Porch | looks to 160° (south-south-east), under one side of the nine | aerial picture; three photos from known directions. The map's entrance point and the older model have it 20° off |
| Cross windows | two columns: towards the river (280°) and towards the old town (80°), each standing on its string | photos from the west and the south-east |
| Small lights | at 118° and 197° on the second and third floor, single ones at the foot | photos |
| Strings | two of grey stone, the third red; an ochre stripe under the two upper ones | photos |
| Sides to the north | not seen: one small light per side, assumed | |

Build it (writes nothing into the world):

```sh
uv run tools/bake/landmarks/build.py schlossturm --world <world folder> --out <work folder>
uv run tools/bake/landmarks/preview.py <picture folder> <views.json>    # shape, without a browser
```

then copy `near.glb` and `far.glb` to `public/models/landmarks/schlossturm-near.glb` and `-far.glb`.

## The school in Benrath: measures from two surveys

`annette.py` puts the walls on the outlines of the state's building model and takes the roofs from the city's 3D model (`survey_roof`: four
corners of the roof edge, eaves, ridge, hips). Metres, before and after:

| Part | Before | City's survey | Now |
|---|---|---|---|
| Lift tower | top 52.6, 3.2 wide | 53.64, 4.0 wide | 53.64, east side as surveyed |
| Hall | gable in the north, 21.3 wide | hips at both ends, 21.0 | as surveyed |
| Stair bays of the three wings | flat roof at 49.5 | the wing's roof runs on down to 49.1, 48.6, 48.8 | runs on down |
| Old gymnasium | roof edge 1.1 short on the long side | 28.3 × 17.7 | as surveyed |
| Roofs of the wings | 0.4 to 0.6 short in the south and north | | as surveyed |
| Flat pavilion | one roof, 45.3 | two heads, lower middle | 45.4 and 44.35 |
| Hut beside the yard | 15 m² | 27 m², angled | as surveyed |
| New sports hall | recess open to the sky | roof over the recess; 51.7 high | roof over the recess; height stays 50.44 |

**Roof edge is not wall.** The city's model draws the walls under the edge of the roof. Compare roof edges with roof edges, never with walls.

**Where two surveys differ in height, a third decides.** The city's pitched roofs lie 0.3 to 0.45 m under the surface model from the air, which
is right to the centimetre on flat garages nearby. The heights here stay between the two. The new sports hall is not in the surface model yet; the
length of its shadow in the aerial picture, against three roofs of known height, gives 50.3 to 50.5.

## What to watch

- **Joints are cells of the wall, flush with the stones.** Strips laid on a round wall with another number of segments cut in and out of it and show as dashes. Real gaps, 5 cm deep, were tried too: they save a fifth of the triangles, but the game's contact shadows turn them into broken black lines. The preview without a browser does not show that; look at joints in the game. `courses()` makes stones and joints side by side, each joint 2 mm under its stones, or single dark pixels show where corners do not meet; `without()` cuts the windows out of them.
- **Count triangles by part before cutting any.** Near 27,048, far 2,402. Most went into wall stones and round mouldings: a facet as wide as a stone (`RING`) is enough. Glazing bars have a front face only, and `SLACK` drops points of a profile that nobody can see at that level.
- **A frame covers the edge of its opening.** The hole is 5 cm smaller than the frame on every side, so a flat frame closes a round wall.
- **One material for one stone.** Floodlit walls use the material `glass` with a light value (`lit_parts` in `city.py`), other stone the concrete texture. The same colour looks different in both: keep all of one stone in one of them.
- **An old wall is calm, with dirt only where water leaves it.** `weather()` writes into the light code of every corner (7.2 clean to 7.9 dirty) how much rain gets there: splashes above a ledge, runs below strings and sills, more on the side the rain comes from, a darker foot. The shader in `src/world/landmarks.ts` makes clouds, runs, grain and the different beds of red stone from it, without a texture. Any landmark can use it. Dirt everywhere looks like wood grain.
- **Floodlight stays under white.** `FLOOD` times the wall colour times 1.5 is what the wall gives off at night. Above 1 the joints vanish and the tower looks like a lamp.
- **Neutral grey `stone` gets lighter in the game:** `liftSteps` in `src/world/landmarks.ts` lifts linear 0.10 to 0.26 almost twofold (meant for steps). A dark plinth lies below that.
- **The solid shape is in the tile, not with the model.** When a part moves, turn its solid too (`solids` in `finish.json`), or one walks into air and through columns.
- **Both levels change together:** the far one throws the shadows and is the skyline.
