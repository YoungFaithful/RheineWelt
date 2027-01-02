# House fronts designed for a street

Switch: `streetFronts` (players: on, tests: off). Code: `src/world/street-fronts/`. Content: `regions/<id>/content/street-fronts/fronts.json`.

For a street that should be recognised: every house gets its own storeys, materials, window rhythm and ground floor. `houseFronts` and `deepFronts` choose by rule; this is by hand.

- A front runs along the wall from `a` to `b` (x, z); seen from the street `a` is on the left. Take the corners from the outlines in the tile's `data.json`, not from the map: the wall of the city model is what has to be covered. `high` is above the pavement.
- `looks` says what a kind of house looks like above its ground floor (`plan.ts`, `LookData`); `ground.bays` are shares of the width.
- For office houses: `open: 0` in a look is a blind wall, `ground.upper` a row of windows over the shops, `canopy` on a bay a
  glass canopy, `screen` a glass roof leaning out over the wall's top, and `oriel.glass` makes the rounded bay a glass tower
  over a dark porch (its `porch` lettering goes through the invented names like any other).
- The new wall stands 0.32 m before the baked one, which stays the solid. Windows, doors and signs of the baked house behind it are not drawn (`houses.ts` asks `covered`), and `deepFronts` leaves such a house alone.
- Materials and pictures are those of the avenue (`src/world/boulevard/look.ts`): no program of its own. All names are asked for when the module loads, after the avenue's, because a word's place in the picture of letters is its number; the picture holds 160.
- The fronts of 130 m are one mesh. One such stretch at most is built per picture, within 600 m and while its tiles are loaded.
- `name` of a bay or lettering is invented; `real` is shown in private builds only.

`skybridges` in the same file are glazed bridges over the street, from house to house. The bake extrudes such a bridge down
to the ground with a narrow way through: its wall is cut out as an opening (drawn and solid, `World.openings`) and the
bridge is built at its own height.
