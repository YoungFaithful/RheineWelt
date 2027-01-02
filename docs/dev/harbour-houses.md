# Houses of the media harbour

Switch `harbourHouses`, code in `src/world/harbour-houses/`, numbers in the region's `content/harbour-houses/houses.json`. Four houses everybody knows by their fronts, which no rule for fronts finds: the warehouse with the climbing figures, the tower of coloured panes, the round glass tower and the twin towers at the point.

- **Shape:** outlines, eaves and roofs come from the building model, the grid of a front (height of a storey, width of a pane, which bays are balconies) is counted in the textured city model, drawn square to the wall. Its pictures are looked at only; nothing of them is in the game.
- **Wall:** a dark frame 8 to 14 cm before the baked wall and panels a hand before that; the gap between two panels is the joint. No textures of their own, no shader program: the boulevard's material.
- **Lots:** colours of panes, blinds and lit rooms come from `lot(...)`, a fixed draw for each place, so a house looks the same on every visit. Rooms are lit by the glow of the panel itself: weak by day, full at night.
- **What gives way:** the baked house in the outlines `instead` is not drawn (`world.drawnElsewhere`) and stays solid. Draw `instead` 0.75 m wider than the outline of the map: the baked walls stood up to 0.4 m outside of it, and one of them hid a whole new front. Only the towers of the twin house give way, not the flat building below them.
- **Figures** are simple bodies of our own (`climber`), no copies of the real ones. No names and no signs on any of the houses.
- **Distance:** built from 1.6 km on. Farther away the simple houses of the far view stand there.

`__game.harbourHouses.state()` tells which are built and their triangles. Test: `regions/de-0211-duesseldorf/tests/unit/harbour-houses.test.ts`.
