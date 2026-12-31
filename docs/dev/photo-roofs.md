# Roofs from the air photo

Switch `photoRoofs`. Seen from above, a roof shows the state's air photo (DOP10 of Geobasis NRW): its real colour, skylights, plant,
gravel, solar panels. Code: `src/world/photo-roofs.ts`; used by `houses.ts` (near and far level) and `overview/` (the far view).

## How it works

- **No data of its own.** Every detailed tile already holds its photo for the ground (2048 px for 500 m), every tile of the far view a
  smaller one. The roof looks into the same texture, laid on straight from above.
- **From above only.** The share of the photo rises with the angle at which the eye looks down (`FROM_ABOVE`). At the height of the roof
  and below it is nothing, so the street keeps its calm rows of roofs (`houseFamilies`).
- **Tiles and gravel go on being drawn** in the photo's colour: 24 cm a pixel is a smear close by.
- **Light.** The photo's sun has lit the slopes already: those that face it are up to ten times as bright as those that face away, which are
  also blue. `lightInPhoto` gives that light by direction, and it is divided out; what is left differs by about a sixth. A slope in
  the shade keeps only part of its colour and contrast: the photo has so little red there that the full correction paints orange and teal. Blue shade is lifted as
  on the ground. In deep shade, where the photo knows nothing, the roof keeps its own colour.
- **The sun differs by flight** (`photo-suns.ts`): late morning in the centre and north (151 degrees), afternoon in the south (238, near the
  `SUN_BEARING_DEG` of `look.ts`), other hours in the east. One sun for the whole town turned the roofs of Benrath dark blue and orange.
- **Steep faces** (over 65 degrees), walls, and the part of a house that reaches into the next tile keep what they have.

## What to watch

- **One program for all tiles.** Each tile has its own copy of the roof materials. The look (`look.ts`) puts the text of a material's hook
  into the key of its program, and replaces the hook. So a copy must get the very function the first one had: `remember` keeps it, and the
  function asks `this` for its photo.
- **A look built on another look** (`passages.ts`) must hand its own `this` on to the hook below it. Tied to the shared material instead,
  every house group with a passage loses its photo without any error.
- **A missing photo is silent.** It is black, and in black the roof keeps its own colour. So look at the values the copies really hold
  (`uRoofAt.z` is 0 without a photo), not only at pictures.
- **Many copies, one program after another.** Sorted by material number they made the graphics card change programs 85 times more in a picture,
  about 9 ms over Benrath in one session, nothing in the next. `renderOrder` keeps the copies of one look together, which brings the number of changes
  down to that of merged copies. Compare in one session with the copies merged and not, and trust the `useProgram` count more than one time.
- **Freed with the tile.** `RoofPhoto.copies` holds a tile's copies: its light and its full houses share them, `dropPhoto` lets them go.
- **Tall buildings do not lean** in these photos: they are true orthophotos (since 2018, surface model with the houses). For another region
  check that first; in an ordinary orthophoto the roof of a high-rise lies metres beside its walls.
- **Medians hide patches.** The light fitted well by its medians while the picture was full of orange spots. Try a formula on the photo itself first
  (roof faces drawn from above over `ground.webp`); that takes seconds, a run in the game a turn at the browser.
- **New photos need new suns.** Take the roof faces of `houses/<tile>/near.glb`, read the photo at them, and fit the brightness by the way they
  face: first a bearing for every tile, which shows the flights, then one sun for each. A tile on the border of two flights has the wrong sun in part.
- **A far tile arrives in the middle of a picture**, after the look has gone through the scene. A material of its own would be drawn once
  without the look, which costs a second program; so its blocks wait one picture (`unlit` in `overview/index.ts`).
- The photo shows one day: building sites, parasols, cars on parking decks.
