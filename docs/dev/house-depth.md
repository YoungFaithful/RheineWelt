# House fronts with depth

Switch: `deepFronts` (players: on, tests: off). Code: `src/world/house-depth/`. No pictures, no further texture, no material of its own.

When the baked houses of a tile have come in, `deepenFronts` (`index.ts`) goes over them once:

- It finds out which wall and which window belongs to which house (a point just behind the wall in the outlines of the tile's `data.json`).
- `rules.ts` (pure) decides per house: colour, socle, sills, painted bands, blind boxes, shutters, panels, eaves, balconies. Seed = the building's id. The baked colour
  stays unless a house decided before within 34 m has nearly the same. Tiles do not know each other: at a tile border two neighbours can still look alike.
- What stands out of the wall is one instanced block per part (`depth_block`), one draw call per block of houses (125 m).
- A wall the bake left bare gets windows on the storeys of the house when it is at least 5 m wide and nothing stands within 3 m in front of it: whole rows below level
  eaves, one or two columns in some gables. `holes.ts` cuts the openings into the wall's triangles, so the windows of the kit lie behind them. The far level gets the same grid.
- Doors and garage doors of the bake are replaced in place by those of `parts.ts`. Where they are is decided by the bake (`choose_front` and `layout_garage` in
  `tools/bake/facade_gen.py`): for a garage the wall that is near a road and faces it, has at least 3.5 m of free ground before it, is 4.5 to 8 m deep behind it and does not lead over lawn.
- `look.ts` gives the shaders in `src/world/houses.ts` a branch each: brick, plaster, concrete slabs and roof tiles by maths at their true size, dirt by cause, the shade inside
  openings, and what window panes mirror. The mirror is maths too: the sky comes from the scene's environment, the houses and trees opposite are invented, so a pane does not show the true street.

Parts are drawn within `World.detailRange`, like the rest of the near level; beyond it the houses show colour and window grid only.
