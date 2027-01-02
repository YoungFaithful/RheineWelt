# Only what shows (switch `shownOnly`)

Most of the scene is hidden at any moment: houses in their other level, plants and cars out of reach, tiles that are still coming in. Two walks went through all of it before every picture:

- the look searched the whole scene for new meshes (`adoptNew` in `src/world/look.ts`);
- three.js worked out the matrix of every object. The scene itself has `matrixAutoUpdate` on, and that makes three.js multiply all matrices below it again, also those of things that never move.

Both are one walk now, at the start of the picture when three.js places the scene. `src/world/shown-only.ts` leaves out everything below an object with `visible = false`. three.js does not draw that either, neither in the picture nor in the shadows.

Measured at the avenue in Benrath on a Mac with 16 GB that had other work too (load 8 to 9, so take the times as a rough size; quality medium, pixel ratio 1.3, 1966 × 1164 points, all tiles in; six rounds, each off, on, on, off twice in one page; median and range):

| | whole scene | only what shows |
| --- | --- | --- |
| objects placed in each picture (of 22,717 in the scene, 16,971 of them hidden) | all | what shows, and about 400 in turn |
| matrix multiplications in each picture | 24,213 | 7,652 |
| script time of a picture | 27.0 ms (25.6 to 28.6) | 20.5 ms (18.9 to 26.2) |
| whole picture, with the graphics card | 54.2 ms (52.7 to 54.9) | 47.6 ms (45.7 to 54.0) |

Drawing calls were checked too, on foot, driving with mirrors, after a jump to the old town and at all three qualities: is the matrix of the object and of its bones the one that its parents give? In the picture and the mirrors none was found wrong. After the jump about a hundred calls were: those listed were landmarks being sent to the graphics card in advance (`warm` in `src/world/tiles/stream.ts`), three corners each into a picture of its own that nobody sees, where the place does not matter.

## Why nothing stands still

- What shows is placed in every picture, exactly as three.js does it, whether it moves or not. Nothing has to say that it moves.
- A part that comes back is placed in the same picture, with everything below it, also if its parent moved meanwhile.
- `THREE.LOD` and the world's own `view` group (`isLOD`) choose what shows only while the picture is drawn, after the walk. All below them is placed and searched, hidden or not.
- Hidden parts have their turn, about 400 objects a picture. So new materials join the light while a tile comes in, and what does not move is right before it is shown.
- The search at the end of loading (`warmUp`) still goes through everything.

## What to watch

- **`matrixWorld` of something hidden is old.** Whoever reads it calls `updateWorldMatrix(true, false)` first, or uses `getWorldPosition` and `localToWorld`, which do that themselves.
- **Something that is hidden in the picture and shown only for another one** (a mirror, the map of what is sheltered from rain) has to be placed by whoever shows it: `placeShown(part)`. `Houses.simple` and `Shelter.update` do.
- **Bones must not lie below a hidden part** while a mesh that hangs on them shows.
- To hide something, set `visible` on the highest object that holds it: then its whole branch costs nothing.
- To compare in one page: `__game.shownOnly(false)` and `true`.
