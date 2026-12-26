# The level of the Rhine (switch `riverLevel`, off)

One number for the whole game: metres above or below the river as the world was surveyed. Code: `src/water/level/`. Numbers and sources:
the region's `docs/rhine-levels.md`.

| File | What |
|---|---|
| `river.ts` | reads `content/water/river.json` and says for a spot or a tile: height now, and metres of water. Pure |
| `days.ts` | reading of the gauge on a day of the year, from `content/water/levels.json`. Pure |
| `index.ts` | `level.now`: the level itself, the loaded tiles as surveyed and as they are now |
| `ground.ts` | brings the change to the drawn ground and to the physics |
| `tint.ts` | colour of the water, a shared value for the shaders |
| `roads.ts` | which roads the water covers and where barriers stand, from `content/water/roads.json`. Pure |
| `high-water.ts` | what the town does: closes roads, puts up barriers, clears people away; driftwood |
| `things.ts` | barrier, sign and trunk: three instanced meshes with one material, drawn once while the game loads |

## The one rule

The game has always taken the terrain for the water's surface, with the depth beside it. That stays true at every level: a rise lifts the terrain where the
river is and where it gets to, a fall lowers it as far as the bed goes. So swimming, wading, boats, cars that stall in deep
water and everything else that asks for the ground needs no knowledge of the level.

- `groundAt`, `standAt`: the surface now. `World.builtAt`: the ground as surveyed, for what is built or planted there.
- `Water.at`, `depth`, `bank`, `current` and `World.surfaceAt` follow the level. The map's outlines count only where the level has nothing to say.
- `level.now.water(x, z)`: metres of water; below 0 dry bed, or bank by which it is above the water; `null` = the level does not matter there.

## What the town does at high water

- **Roads** under water are one closure, `high water` ([closed-streets.md](../contracts/closed-streets.md)), 40 cm before the water is there and changed
  in steps of 50 cm. Cars, buses, bicycles, parked cars and the shown way keep out.
- **Barriers** with "Hochwasser" stand at most 24 at a time within 380 m, and are solid.
- **People** who stand where the water comes are gone; nobody walks into it. A car in it stalls by the rules of deep water, the player swims.
- **The lower quay:** `HighWaterContext.quay(false)` comes 40 cm before it goes under, for the part that puts furniture there.
- The calendar names the days (`content/events/hochwasser.json`, `niedrigwasser.json`, part `river`); the level itself follows the date with or without them.

## What it costs

- At the ordinary level nothing is different: `water` is `null`, no array changes.
- The level moves in steps of 10 cm; then each loaded tile by the river is shaped anew, one per picture. A jump of more than 45 cm shapes
  all at once.
- No new shader programs: the ground's one shader has the rule built in when the switch is on. No material is made or thrown away.
- One more draw call for each river tile with streets: the water over them.

## Trying it out

`?on=riverLevel` (with `street,clock` the calendar moves it). `__game.river.set('high' | 'low' | 'normal' | metres)`, `set(null)` gives it back to the
calendar, `state()` tells the gauge, `__game.highWater.state()` what is closed. `__game.setDate('2006-01-16', 12)` is the peak of the flood.

`river.json` is made by `uv run regions/de-0211-duesseldorf/tools/water/river.py <world folder>`, again after every new bake of the terrain. It does not know the quay that `riverside` digs out as the tiles are read: `River.dug` (set in `src/main.ts`, `lowQuay` in `src/world/riverside/square.ts`) says that a flood gets there too.
It writes `roads.json` as well.
