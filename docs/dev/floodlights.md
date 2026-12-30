# Floodlit landmarks

Switch `floodlightFromBelow`. Code: `src/world/floodlights.ts`, used by the glass material in `src/world/landmarks.ts`. Places of the lamps: `content/landmarks/floodlights.json` of the region.

A model stores one strength per lit wall. Shown as it is, a wall glows evenly, as if lit from inside. For a landmark named in `floodlights.json` the shader works out the strength per pixel from the lamps instead:

- **Cones.** Every lamp has a place, a direction (`tilt`) and a cone (`cone`: full light inside the first half angle, none outside the second). On a wall close by, a cone makes an arch of light with dark wall between two lamps.
- **Fading** with the square of the distance. Lower the strength until the wall between two lamps is dark; do not lift the peaks. The picture's tone curve pulls bright values together, so an even wall in the game may well fade in the numbers.
- **Hard shade above ledges.** `ledges` holds upper edge and overhang. The ray from the lamp is followed to that height; if it passes closer to the wall than the overhang, the spot is in shade. Other shadows (trees, people) are not worked out.
- **A porch shades the wall.** `block` is a box before the wall; light from below that has to pass through it is gone. The wall above a porch is dark, as in photos.
- **Lamps under a ceiling** (`ceiling`, `tilt` -90, `white` 1) look down and light columns, door frame and wall from the top. Light comes back from all sides there, so the side of a column that looks away still gets some. Doors take it only if the model gives them a lit surface (`lit_parts`), not the plain `trim` material.
- **Light under the eaves.** What passes a tall wall on its way up is caught by whatever sticks out at the top, while the windows below lie in shade. `crown` gives the heights (begins, still weak, full) and the strength; take the heights from a photo.
- **Relief of stone** (only walls marked 7.2 to 7.9 in the model, see `tools/bake/landmarks/city.py`). Light along the wall shows what is flat by day: no stone sits quite upright, its lower edge catches the light, the joint lies in shade, plaster has pores. `courses` and `halves` must be those of the model, or the shadows miss the joints. Gone from 30 m on.
- **Dark where no lamp reaches.** `spill` is the small even share that comes back from the ground. `dim` takes part of the grey night light off the walls: beside a floodlight the eye takes what is unlit for dark, and photos show it nearly black.

Windows, clock faces and rooms with light keep their own strength: they have a negative strength or lie above `top`.

The lamps are numbers in the material, not lights of the scene. Every landmark uses the same shader program; without lamps the count is 0. Lamps with `paving` are drawn as glass discs with glare and a little light on the setts, `trees` (2 at most) have a lamp of their own at the foot; on the castle square the discs join the meshes of the square's own globes (`src/world/riverside/flood-lamps.ts`). The light on trunk and boughs is worked out per corner in the shader of the bark (`vegetation/foliage.ts`), strongest on the side of the lamp; leaves and bare twigs catch a little (`uFootShare`: bark, leaves). A sleeve of light round the trunk was tried and showed as a box of glass.

## Adding a landmark

1. Find photos taken at night. They show where the lamps are: the brightest spots of the wall lie just above them.
2. At most 20 lamps, 5 ledges and 3 floors of cut stone. A round tower needs about one lamp per 45 degrees.
3. Check that the model's walls have true normals and that its lit walls carry code 4 or 7 (`tools/bake/landmarks/city.py`). Coloured light (5, 6) works too.
4. Wall colour times share times 1.5 must stay under 1, or joints vanish in white.
5. Look at it at night and at dusk, beside a street lamp and a lit window: the landmark may be the brightest wall, not brighter than the lamps.

## Castle tower and St. Lambertus

The tower has eight lamps in the paved ring, counted in an aerial photo, and small lamps on the ledge below the floor with nine sides, seen as bright spots in photos of 2009 and 2013. St. Lambertus is much darker and amber; only the storeys above the roofs are lit (photo of 2014). The porch has white lamps under its ceiling, two of them visible in the photo of 2013; the two beside them are assumed. The eaves glow orange in both photos while the arches below stay dark. The strengths are set by eye.
