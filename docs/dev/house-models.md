# Houses with a model of their own

Switch `houseModels`, code in `src/world/house-models/`, places in the region's `content/house-models/houses.json`.

A single house can have a model in place of the baked one. The first is a detached house with a slate gable at
(901, 634) in Benrath: swept slate edge, two dormers, flat garage, front garden with path, grit strip and drive.

- **Baked house:** not drawn on the outline `instead` (`world.drawnElsewhere`), but still solid. Keep the outline half a metre
  inside a wall shared with a neighbour: the cut takes in up to 0.56 m more, away from the middle.
- **Front garden** (`front`): laid out by the model. The garden rules leave it alone, mapped trees and bushes and the runs
  in `runs` are left out, no path is laid to the baked door. The back garden
  stays with the rules. The rules still lay a drive to the garage, for the kerb; the model lays its own pavers over it.
  `paved` keeps grass off; `shrubs` are bushes drawn by the vegetation.
- **Two levels:** the detailed one within 95 m, the simple one beyond. Files are asked for on the way there (700 m and 160 m).
- **Materials:** those of the baked houses, the glass of the landmarks and the pane of the station lifts. Paving wears the plain `trim`: the houses' `concrete` draws the joints of wall slabs. Only the slate in
  scale pattern has a picture of its own, worn by the same kind of material, so there is no new shader program.
- **Parts named `lay…`** have heights above the ground and are laid on it when loaded.

## Churches with the city's body (`cityBodies`)

The baked houses come from the state's building model. It has a plain block for many churches, without the tower. The city's building model has the
whole body. `tools/assets/house-models/city_body.py` takes it from a read square (`--read`: triangles, house and kind in the frame of the game),
checks that it is closed, gives walls brick, slopes slate and level roofs felt, and adds windows, sound openings, bands and clocks by hand.
The city's pictures were only looked at to measure those; they are not in the files.

- `instead` in `bodies.json` is the outline of the baked building with a metre to spare. What stands there goes, drawn and solid (`Openings.gone`).
- The simple level is also the solid one, so that what one sees is what one bumps into. It shows from 1.6 km (`seen`), where the tile is loaded.
- Beyond the loaded tiles the far view still shows the block without its tower.
- If a file fails to load the place stays empty: the baked house is cut out before the model is there.
- Take the wall colour from the city's own mean colour, not by eye: under the low sun a brick that looks right in the tool turns orange in the game.

## Making one

`uv run tools/assets/house-models/slate_gable.py` writes both models, the slate picture and its values. Plan and place come from
the open building data. Heights and looks may come from own photographs; they do not belong in the repository.

A private house is somebody's home: no house number, no name on bell or letter box, nothing of the people who live there.

Test: `tests/unit/house-models.test.ts`. State in the game: `__game.houseModels.state()`.
