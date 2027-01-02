# Tracks (switch `trackBed`)

Code: `src/world/tracks/`. Tests: `tests/unit/tracks.test.ts`, `tests/unit/shared-tracks.test.ts`. The bake gives bare strips; while a tile loads they
become rails, grooves, sleepers and, where a tram crosses an island, a surface of its own (`tram.ts`, `own`).

## Watch out

- **A tile knows nothing of its neighbour.** Whatever is averaged along a line has only one side left at the border. On a slope the mean
  is then too high in one tile and too low in the other: 4 to 6 cm at a slope of 3 %. From the lower side the hanging edge of the higher tile
  (`src/world/skirts.ts`) shows as a dark line across the road, and rails that reach over the border drown. So the mean takes equally many
  stations on both sides, and `settled()` brings the surface back to the street as it was laid within 4.5 m of the border. Its height comes
  from the ground, which both tiles share.
- **A dark line across a street at a multiple of 500 m is a step between two tiles**, not dirt and not a shadow. Do not hide it with a deeper
  skirt or a rail that is lifted; find out which of the two surfaces left the common height.
- **Measure with all rules on.** The surfaces from the files alone met within 2 mm; the step came in with the bed, which is laid only
  after pavements and kerbs. A ray through the pixel in the running game names the mesh, the tile and the height at once.

## Do the levels fit?

`tools/traffic/rail_levels.py <joined world> <region folder> <out.json>` rides every line of the trains and every mapped track that is a tunnel, a bridge
or on a layer of its own, and lists where train, drawn rails, ground, decks and roads do not fit each other (about ten minutes). With `x z` behind
it, it prints what lies above and below the rail around there. Run it after a new bake and after new heights in the line files. It reads files: what the
game changes while a tile loads is not in it. A finding is a place to look at, not a fault by itself: at the edge of a deck it can take the
lower track for the upper one.

`tools/traffic/rail_heights.py <joined world> <region folder> [--write]` works out the heights in the line files anew from such a world (two
minutes with `--cache`, much longer the first time). It chooses among the drawn rails, the decks and the ground, and leaves out rails that a hole
or a bank has pulled along. Where a line runs, its stops and its speeds stay, and so do the heights in the tubes and along the platforms.
The steepest climb over 20 m is 7 % for trams (the ramps here have up to 6 %) and 4.5 % for railways: 4 % is what the railway rules (EBO § 7)
allow a branch line, the rest is for the ground being known every 2 m only. `tests/unit/rail-heights.test.ts` holds the lines to that, and to the
decks of their own bridges.

`tools/traffic/rail_held.json` lists the places that wait for the bake, each with the reason and what has to be dug or built there. With `"hold":
true` the lines keep their old height there, as the right one would hide the train in the ground; without it they take the new one all the same.
Everywhere else the tool keeps the old height by itself where the new one would lie deeper in the ground. Once a place is dug, take it off the
list and run the tool again on the line files as they were before its first run, not on its own result. Give the tool a new bake and look at the
ten worst places by eye before the files go in.
