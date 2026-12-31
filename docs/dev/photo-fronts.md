# Photo fronts

Switch `photoFronts`, off. Houses far away show the city's own photos of their fronts, so a street has its real colours, windows and roof edges from a distance. Code: `src/world/photo-fronts.ts`, used by the far level in `houses.ts`. Bake: `tools/bake/photo_fronts.py`. Only one tile is made so far, `-13_-17` (north end of the Königsallee).

## Photo or built front

- **By the true distance from the camera to the wall, height included**, never by the floor. Up to 90 m no photo, from 120 m all of it (`PHOTO_FROM`). From a helicopter beside the sixth floor or a window opposite one sees the built front.
- The photo is on the far level only, and that is drawn where a block of houses is farther than `DETAIL.houses` in `main.ts` (90, 140, 220 m) from the camera, also in three dimensions. The limit in the shader holds where the far level is drawn near by: tiles that come in light, and mirrors.
- By night the photo gives way to the lit windows.

## What is in the picture

- **Never the lowest 5 m** above the ground in front of the wall: people, cars, number plates and most shop signs are there.
- **No lettering, no logos, no posters** above that. Each new tile is looked at by eye, the whole picture enlarged and mirrored (the pieces lie mirrored in it); each place goes into `regions/<id>/tools/photo-fronts/paint.json` and is painted over with the colour round it. Unreadable but recognisable writing counts too. On factory land the names are metres high.
- Walls of which the city's model shows less than 60 % stay as they are drawn; gaps up to 1.5 m are filled from their rim.
- **Its colours are not the photo's own.** The photos were taken in one light: half the fronts stood in blue shade. So the picture holds only the pattern of a front, how much lighter, darker or warmer each spot is than the wall round it (`level` in the bake; 0.5 = the wall). The game lays that on the colour the house wears there, so photo houses and plain ones of one block belong together, also after `houseFamilies` has repainted them. A house whose sunlit fronts were seen moves half the way to their colour, by 1.3 times at most (`TINT`, `TINT_MOST`).
- `<tile>.fronts.json` has numbers per front: mean colour and blue over red, before and after. No front should be bluer than the plain houses are.
- Hard shadows of a house opposite stay as dark patches where they are wider than about 5 m.

## The gate: only good photos

A smeared photo beside a plain house with crisp windows looks unfinished. So each front of each house is judged from the files, and one that fails in any point keeps its plain look (`quality` in the bake):

- **Enough pixels:** on `DENSE_SHARE` of the front the city's picture has at least `DENSE` pixels per metre, in its poorer direction.
- **Really sharp:** of the strongest edges at least `SHARP` happens within 25 cm, across and up the wall; the worse direction counts. Pixels alone say little, a slanting view is stretched over many of them. The city's files do not name the camera, so its angle is judged by these two and not known.
- **Not hidden:** `CLEAR` of the front is seen; what is green like leaves counts as hidden.
- **Something to see:** a blank or foggy front (`STRONG`) stays plain, and one under `SMALL` too.

The gate errs to the plain side: large walls with few small windows are often refused though their photo is good. That loses little.

`<tile>.gate.json` has the numbers and the reasons per front. `--looks sheet.jpg` draws 48 fronts sorted by sharpness with their numbers, to set the limits by eye; `--all` bakes without the gate, `--pixel 0.5` makes a coarser picture (a quarter of the memory).

## Making a tile

```sh
uv run tools/bake/photo_fronts.py --tile=-13_-17 --world public/world-full --city <folder with the city's tiles> \
  --out public/photo-fronts --paint regions/de-0211-duesseldorf/tools/photo-fronts/paint.json
```

`--find x0,y0,x1,y1` turns a rectangle seen in the picture into a line for `paint.json`. The result belongs to one version of `far.glb`: with other houses the game says so and leaves the photos out. It is not in git; without the files the game goes on without photos.

## What to watch

- **The city's model has walls twice in places**, one a millimetre behind the other, with different photos (a tenth of all looks). The bake takes the nearer one. A change in the model by less than a millimetre can so turn the verdict on a few fronts of a hundred: after every new bake look at the walls that are new in the picture, for lettering too.
- **One shader for all far houses.** Corners without a photo read 0. The number of programs is the same with the switch on.
- **Memory:** 4096 × 748 pixels at 25 cm a pixel, uncompressed on the graphics card with its smaller copies 16 MB (at 50 cm 6 MB). For many tiles the picture has to be compressed (KTX2) and limited; an array texture with the layer in the fourth number of the corners keeps the one shader.
