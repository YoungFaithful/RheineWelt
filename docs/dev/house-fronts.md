# House fronts from layers

Switch: `houseFronts` (players: on, tests: off). Code: `src/world/fronts/`. Streets: `regions/<id>/content/fronts/streets.json` (`reach` = metres from the street's line).

- `plan.ts` (pure) decides per house: era from its windows, then wall, ground floor, socle, cornice, windows, bands, shutters, door, dirt. Seed = the
  building's id; houses within 48 m that were decided before make their own choices dearer, so that neighbours differ. Tiles do not know each other:
  at a tile border two neighbours can still come out similar.
- `index.ts` finds out which wall corner and which opening belongs to which house (point in the outline from the tile's `data.json`), writes the layer
  numbers into two attributes of the wall meshes and lays pictures into the openings that the baked walls already have. A wide bare wall towards the street gets windows on its storeys, without a real recess.
- `look.ts` loads `public/textures/fronts/fronts.webp` as one array texture and gives the wall material and the kit material of
  `houses.ts` one branch each. No new material, no new program; one draw call more per block of houses.
- Rooms behind the clear glass and the lamps at night are those of the kit (`room()` in `houses.ts`); curtains in a picture glow when the lamp is on.
- The pictures: `tools/assets/front_layers.py`. 47 layers of 512 × 512, 66 MB on the graphics card with mip levels (computed).
- The far level gets the colour of the wall only.
