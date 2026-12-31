# Dormers and plant on the roofs

Switch `roofParts`. The state's building model has plain roofs: in three square kilometres not one of its 5,348 houses has a dormer. Its laser
points do show them. A tool measures them and writes one small file for each square, the game sets simple shapes on the houses.
The city's own textured model has dormers and stair heads as bodies, so it goes first; the laser fills what it lacks.
Tool: `tools/roofs/parts.py` with `tools/roofs/city.py`. Game: `src/world/roof-parts.ts`, called by `houses.ts` (`crown`). Files: the region's `content/roof-parts/`.

## Two readers

**The city's model decides on every house it holds.** Its house names are those of the state's model.
- A house is a set of flat faces. Small faces that stand over a larger one are a body on it: over a slope a dormer, over a flat roof a box.
- What its top does says gable, shed or flat; the front is where the body leaves the slope. A front that stands out before the eaves is set back to them.
- A gable whose two sides are told apart as two bodies is put together again. **Most of them still fall out**: their sides start right at the slope, and there is no such shape in the
  drawing (a front lower than 55 cm at its eaves). In four blocks that were 42 gables, two of them half on one house and half on the next.
- A roof that a dormer cuts in two is two faces: both count as the roof beside it.

**The laser points add** what stands on flat roofs beyond those bodies (coolers, ducts, skylights), and read the houses that the city's model lacks, as before (next section).
The model's picture keeps greenery out. A unit as large as a car is not written: of 17 such pieces nine were cars or empty bays on parking decks.

**One place, one part.** At the end all parts of all squares are laid over each other: the city's go before the laser's, large before small. A test looks over all files.

**Lessons.** Score what is written, not what the reader sees: placing on the drawn roof loses more than reading. Ask the picture only what it can answer: "does it differ
from the roof around it" threw out nearly all coolers on roofs full of coolers, "is it green" does not. Trace every counted miss to its rule before turning a number.

## Measuring with the laser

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

**Hit rates**, all with 0.7 m tolerance against the same eye counts in the air photo, of what is written:

| Counted | laser only | both readers |
|---|---|---|
| Centre, two blocks: 53 dormers | 36 | 42 |
| Benrath, two blocks: 45 dormers | 26 | 29 |
| Harbour block: 33 units and heads | 6 | 9 |

Of 99 written dormers picked by lot nearly every one lies on a real dormer in the city's picture; of 45 units and heads about 38 are clearly one. What is still missing is mostly
there in the city's model but has no like roof in the baked house (other pitch or height), so it cannot be set on it.
On 12 squares picked by lot over the whole city that is one dormer in five. `--list parts.json` writes every part with the number of its house, and beside it `parts.unset.json` with these bodies
on the city's own roof: a bake of the houses from the city's roofs can take them from there.

**For a bake that takes houses from the city's model** (`tools/roofs/shared.py`): the city's roofs are cut out under every dormer and box, so leaving a dormer away leaves the house open.
For each square it writes which triangles belong to which part, cheeks and fronts too, and triangles that close the roof below. Only parts the game draws itself are taken out; every other body
stays as the city drew it. The numbers hold for one version of the reader's file, whose sha256 is noted (`of`).

**The whole city.** `--tiles=all` reads every square the fetched part of the city's model covers in full. All 599 squares give 91,062 parts (87,991 dormers, 3,071 heads and boxes), 1.8 MB;
only the 27 squares are in the repository. Two bodies of the whole city have an outline that crosses itself; they are left out, or one of them would end the run. Without laser points there are dormers, heads and large boxes, but few coolers and no chimneys.

Not read: roof windows and solar panels (`photoRoofs` shows them), chimneys, roofs under trees. Nothing is filled in by rule.

## The file

`ROOF`, version, number of parts, then 20 bytes a part (little endian): kind, chunk (two half bytes, as in the names of the baked meshes),
x and z in cm from 75 m outside the square's corner, y in cm + 100 m, turn in 1/10000, width and depth in 5 cm, height in 2 cm, pitch in half degrees, rise of its
own top (1/100), colour of the baked roof, covering, a number of its house. The 27 squares hold 8,839 parts in 173 KB;
one square takes the tool about half a minute.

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
- **Building while flying**, measured over the centre at 60 m/s and 70 m up (medium, 1920 x 1080, a busy machine): with the kit at most 13.6 ms of roof work in one picture, with the simple shapes 9.5,
  and only in 14 of about 500 pictures. The long pictures come from elsewhere: without any roof parts the longest took 683 ms, with the kit 500, with the simple shapes 350.
- **One allowance of 2 ms for a whole square was tried and taken back.** It keeps a picture at 2.6 ms, but the parts of the densest square then need 55 to 77 pictures in place of 14 to 19,
  and the houses of a square are shown only when their parts are done. A house that comes late is worse than a picture of 8 ms more.
