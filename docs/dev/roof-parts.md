# Dormers and plant on the roofs

Switch `roofParts`. The state's building model has plain roofs: in three square kilometres not one of its 5,348 houses has a dormer. Its laser
points do show them. A tool measures them and writes one small file for each square, the game sets simple shapes on the houses.
Tool: `tools/roofs/parts.py`. Game: `src/world/roof-parts.ts`, called by `houses.ts` (`crown`). Files: the region's `content/roof-parts/`.

## Measuring

- **Heights over the roof.** For every roof face of the model the points above it are put on a grid of 25 cm. What stands out by more than
  32 cm in one piece is a candidate. Points whose place is green in the air photo are leaves.
- **Dormer or chimney:** the top of a dormer runs back into the slope, so its front is no higher than its depth times the pitch of the roof.
  What is higher is a chimney or a pipe and is not written; the baked houses have chimneys by rule already.
- **Gable, shed or flat:** a plane is laid through the points of its top. It falls to both sides, rises to the back, or neither.
- **Rows.** The points know a size to about 25 cm only. Dormers of one roof that are nearly alike get the same width, height, kind and line,
  or a row looks crooked.
- **Flat roofs** have several levels where the model has one plane, often a leaning one. The levels are looked for one after another, and what
  stands on each is taken apart by height. Plant is written only on roofs more than 5.5 m above the ground and well inside the outline: without that
  parasols, trees and cars in yards became plant.
- **Set on the drawn roof.** Height and slope come from the baked house. No like roof there, or something baked that stands higher (the old town's
  dormers): the part is left out. The whole old town is left out.
- **Doubtful means out:** over a hip, wider than 8 m, ragged, a roof that is not the model's. A missing dormer is not noticed, a wrong one is.

**Hit rates.** Of 98 dormers counted by eye in the air photo of four blocks, 62 are written (18 of 27 and 18 of 26 in two blocks of the centre, 19 of 27 and 7 of 18
in Benrath, where hipped and mixed roofs are left out). Of 64 written dormers picked by lot about 54 are clearly one in the photo; the rest are too dark to tell, a
part of a larger thing, or wrong (a solar panel, a piece of a cross gable). Of 48 pieces of plant about 35 are real; wrong ones are mostly shrubs on roof terraces and
rims. Large plant is found in part only: 6 of 33 in a harbour block, where the roofs carry one cluster beside the other.

Not read: roof windows and solar panels (`photoRoofs` shows them), chimneys, roofs under trees. Nothing is filled in by rule.

## The file

`ROOF`, version, number of parts, then 20 bytes a part (little endian): kind, chunk (two half bytes, as in the names of the baked meshes),
x and z in cm from 75 m outside the square's corner, y in cm + 100 m, turn in 1/10000, width and depth in 5 cm, height in 2 cm, pitch in half degrees, rise of its
own top (1/100), colour of the baked roof, covering, a number of its house. The 27 squares hold 6,710 parts in 134 KB;
one square takes the tool about ten seconds.

**In the bake** this would be a step of `facade_gen.py` after the roofs: the measured list goes in, dormers go into `near.glb` and `far.glb` like those of
`old_town.py`, and the files here go away. Then a dormer costs no work while a tile loads. It means baking the houses of every square again.

## Drawing

- **They hang in the chunks of the houses**, so near and far level, cuts for landmarks and new fronts, mirrors, loading and freeing are those of the houses.
- **No further shader program.** Fronts and sides use the houses' `trim`, tops the roof materials (with the photo of `photoRoofs`), windows are instances
  of the kit's `win1` to `win3`, the far level is the houses' `far` with its painted windows. An instanced mesh with one of the wall or roof materials
  would be a second program for it, so bodies are merged for each chunk: one mesh for about 35 dormers.
- **Three steps:** full shape as near as the houses are full, then a plain shape with painted windows, nothing beyond 450 m, where a front of 1.4 m is under three
  pixels high in a picture of 1080 lines.
- **The colour of the roof is taken while loading** (`takeColours`): `houseFamilies` repaints rows of houses, so the colour in the file is only for the case
  that no roof is found.
- Roof windows and solar panels that the bake placed by rule go where a dormer stands.
- **Seen from below:** the houses' materials draw the front of a face only. A top that reaches out needs an underside over its whole width, or the sky
  shows through from the street. Pictures from 30 m do not show that; the test looks up from below.
- The shapes are for now. A modelled kit can take the places as they are: a part is a kind, a place, a turn and three sizes.
