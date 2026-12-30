# The old town hall on the Marktplatz

Switch `townHall`. Built by `tools/bake/landmarks/town_hall.py` (`uv run tools/bake/landmarks/town_hall.py`, no Blender, a few seconds)
into `public/models/landmarks/town-hall.glb` (far, about 2,200 triangles) and `town-hall-near.glb` (about 33,000, of them 5,700 flower boxes).

## How it gets into the game

The published world still holds the older hall of `rathaus.py`. When that loads, everything of it inside the box `cut` is dropped and the
two files take its place (`content/landmarks/finish.json` of the region, `src/world/landmark-finish.ts`). A landmark may have several such
corrections, each with its own switch: here the monument (`janWellem`) and the hall (`townHall`). Their boxes must not overlap, or one
switch would delete what belongs to the other; a test holds this. Collision stays the one of the bake.

## Where the numbers come from

- Plan, eaves and ridge: the surveyed ones of `rathaus.py`. They are never moved to fit a photograph.
- Places of windows, bands and gables: measured in one photograph taken square to the front, scaled by the surveyed length of the front
  (43.4 m). Check such a scale twice: the height of the ridge, which stands further back, must come out right with the camera's distance.
- What stands before the wall looks larger in the picture: the tower is 4.7 m wide, not 5.
- The script stops if a window touches the tower, the portal or its neighbour.

## What makes it recognisable, in this order

1. Windows set back by 13 cm in a thin dark frame, with many small panes. The panes are never blue: pale where a blind is down, dark where
   one looks into the room, and each window by chance a different share of both. The sky does the rest by reflection.
2. Brick in many tones. One colour over a whole front looks like wallpaper; the wall is cut into fields of half a metre whose corners
   carry slightly different colours (ochre, red, burnt).
3. The outline of the gables, measured point by point.
4. Red flower boxes. They are a part named `summer_…` and hidden in winter by `landmarks.ts`.
5. The clock: white ring on a dark blue square with gold corners. Its two hands are parts of their own (`clock_hour`, `clock_minute`), built
   pointing to twelve; `landmarks.ts` turns them round the place given as `clock` in `finish.json` to the time every public clock shows.

## What to watch

- Bars of windows are thinner than a pixel from 40 m on. Far away they are left out and their white is mixed into the pane, so that the
  change between the two files does not flash.
- A pane's light at night is its strength times its brightest colour channel: a pale pane needs a smaller strength than a dark one
  (`pane()` divides by it).
- Every recess needs its hole in the wall behind it. A door set back into a bay vanishes behind the brickwork otherwise.
- The creeper of older photographs is gone today and left out. The coats of arms are left out on purpose.
- Programs: compare the list of them, not their number. Two runs differ by one or two because other people pass by and their materials carry
  their names into the shader text. Here both lists were alike apart from one passer-by: the models add no program.
- Small things that repeat eat the budget: 330 small leaves per flower box were a third of the whole building; 110 larger ones over a dark core look
  the same from the square.
- Look at it without the game first: the shape shows in a simple picture of the triangles; colours only in the game.

## The lanterns round the monument

- Wing, link, Grupello house, paving and the places of the lanterns are those of `marktplatz.py`; only the shape of the lantern is another.
  It is one function, `lantern()`, used by the bake and by the files that replace the lanterns of worlds baked earlier. When a world has been
  baked with it, `marktplatz_lamps.py`, its two files, the entry `marktplatz` in `finish.json` and the switch can go.
- A cage without panes with a small bright burner reads as clear glass; a cage filled with one lit surface reads as a paper lamp.
- At night a bare burner is too small to be seen from 30 m. The cage therefore has glass that glows softly behind the burner: only its inner
  sides, so that nothing hides the burner, and only at night (lit surface 7.25 in `glassMaterial`, `src/world/landmarks.ts`; by day the
  shader folds it away). No light, no material and no shader program is added.
- Look at a lamp from below: the plate under the hood must face down, or one sees the sky through the hood.
- Leave `keepSteps` out for a landmark that is only corrected in part: it changes the stone of everything that stays.
