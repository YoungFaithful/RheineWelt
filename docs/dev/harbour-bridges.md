# Bridges of the harbour

The bake draws every bridge alike: a plain deck as wide as the map says, a thin railing, round piers. Where a bridge is a landmark of its own, it is built here (`src/world/harbour-bridges/`, switch `harbourBridges`), with its numbers in the region's `content/harbour-bridges/bridges.json`.

- **Frame:** `s` metres along the bridge from its first end, `o` metres across it. All numbers of the plan are read off an air photo turned so that the bridge lies level in it: then the distance between two cubes, or the width of a stair, is a count of pixels. The air photo leans: what stands high is moved a little away from the middle of the photo, so take the foot of a thing, not its top.
- **Parts:** `plan.ts` (places, floors, what gives way; pure), `pavilion.ts` (deck with its cubes, house, low platform), `tile.ts` (floors go into the streets of the tile as solid ground, mapped railings of the old deck go), `index.ts` (meshes, built from 1.6 km on).
- **What gives way:** decks, stairs and railings of the world in the outlines of `clear()`, drawn and solid, and the house of the building model whose outline is `house.ring`.
- **The house can be walked into:** its floor lies level with the way in, the glass walls are solid and the door stands open. Look for a door that is drawn open but solid by walking through it in the game: a picture does not show it.
- **At night** the rooms, the core and the blinds glow a little and strips of lamps hang below both ceilings, by the glow of the surfaces themselves: no light source more.
- **Materials:** those of the boulevard: no shader program more. Its pictures got one layer, `planks`: boards of a deck in the open.
- **Heights:** the building model has the eaves and the top of the pavilion. Everything else between water and deck is an estimate from the slope of the stair and the length of shadows.
- **Water below:** the survey could not see the water under a deck, so its heights lie 5 to 15 cm over it there and shone through as a pale shoal. `tile.ts` lays them level.
- **The footbridge at the harbour mouth** (`mouth.ts`): two tubes rise from each end beside the deck, lean towards each other and meet with the two of the other end over the middle, 21 m above the planks. Four stays a side hang from there. The feet, the two tubes across and the landings are read off the air photo; the height of the top comes from the share of height to length in a view from the side, so it may be a metre off. The ramps behind the landings stay as baked, at the level `deckLevels` gives them.
- **Look first from the side.** A mapped way beside a bridge may be a stair, and a stair looks like a level platform from above.

`__game.harbourBridges.state()` tells which parts are built and how many triangles they have. Test: `regions/de-0211-duesseldorf/tests/unit/harbour-bridges.test.ts`.
