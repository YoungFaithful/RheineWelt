# Bushes and hedges

Shrubs (`shrubs.glb`) and hedge pieces (`plants.glb`) come from Blender scripts in `tools/assets/finer/` and are planted by `src/world/vegetation/`. `src/world/finer/closed.ts` closes them when they are loaded (switch `closedBushes`).

## What was open, and why

| What one saw | Cause | Cure |
|---|---|---|
| A hedge is a hollow tunnel when seen from its end, at a gate or a gap | `body()` in `plants.py` joins rings along the piece and makes no end walls | `hedgeWithEnds`, `leavesAtEnds` |
| A bare shrub is there from one side and gone from the other, worst from about 20 m on | Thin wood is a flat strip, all strips face the same way, and wood is drawn from the front only | `twigsFromBothSides` |
| A smooth dark egg in the middle of an evergreen | The closed core shows where no card hangs before it, most in the far levels | `leavesOnCore` |
| A bush or hedge opens on whichever side one stands close to | Leaves thin out from 4.4 m before the lens, so that one sees out of a tree's crown; this held for bushes too | `LENS` in `vegetation/foliage.ts`: 0.9 m for everything without a far card |

## What to watch

- Look at a plant from four sides of its own frame (its `rotation`), not by compass: a hole in the model is then in the same picture for every plant of that kind. Look at all three levels; for a bush of 2 m they change at about 19 m and 41 m.
- A single sheet needs both sides. `side: DoubleSide` on wood would be another shader program; a second triangle the other way round is not.
- A hedge piece must be closed by itself. In a row the next piece hides its ends, and nobody knows beforehand which piece is the last.
- `closed.ts` adds to what the files hold. Whoever puts the ends or the back faces into the scripts and builds the files anew takes the matching step out there.
