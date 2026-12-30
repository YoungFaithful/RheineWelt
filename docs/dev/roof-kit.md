# Roof parts drawn in Blender

Dormers for ordinary houses, in three kinds with three looks each, and fourteen parts that stand on roofs: coolers, air boxes, stair and lift heads, light domes, chimneys, vent pipes,
a dish, a mast, a hatch, snow guards. Scripts: `tools/assets/roofs/dormers.py` and `plant.py` (`template.py` beside them holds what they share).
File: `public/models/roofs/roof-kit.glb`. Game: `src/world/roof-kit.ts`. The places come from elsewhere: this part only knows how to stand a dormer where it is told.

```sh
blender -b -noaudio --python tools/assets/roofs/dormers.py
```

## A template, not a model

No two dormers are alike: width, height and the pitch of the roof differ, and a model stretched to fit gets fat window posts and a gutter like an egg.
So a point in the file says how it goes with the dormer: an offset in metres, a share of the width, and by what its height goes (`ride`):

| ride | height |
|---|---|
| 0 | share of the front's height |
| 1 | the dormer's own top at that place: tiles, boards, gutters, ridge caps |
| 2 | the roof of the house at that place: lead below the front, strips along the sides |
| 3 | that roof, along the line where the dormer's top runs into it |
| 4 | plant: share of its height; `back` is a share of its depth |
| 5 | plant on a slope: the roof of the house at that place |

`back` goes from 0 at the front to 1 where that point's own height meets the roof. A name with `bay` is drawn once for every window. `place` in `template.py` and `fit` in `roof-kit.ts`
are the same rule in two languages: change both.

## Adding a look

1. Look at a freely licensed photograph of a real one and write down what makes it: how far the lid reaches out, where the water goes, what covers the sides.
2. A function in `dormers.py` puts it together from `front`, `cheeks`, one of the tops, `gutter`, `casing`, `flashing`; add it to `ALL`.
3. `lookOf` says who gets it, `paintOf` in which colours. The test takes its name from the list.

## What we learned

- **What reads from the street** is the edge: how far the lid reaches out and how deep its board is. After that the lead below the front, because it ties the dormer to the roof.
- **Shade is counted for the middle of three windows** in what repeats. Counted for one alone, the corner posts darkened the post between two windows.
- **Normals are reckoned after fitting**: every pitch gives other ones. Points that faces share are round, all others are flat; the file keeps them apart.
- **Merged, not instanced.** The bodies join the meshes the houses of a chunk have anyway. An instanced mesh with a material of the walls would be a second shader program for it.
- **Building a chunk must be cheap, because it happens while somebody drives.** The first `fit` made a geometry for every part to get its normals, and copied points one by one: 13 ms for a full
  chunk. One pass over typed arrays, joined once at the end, takes 2.6 ms for it and less than 1 ms for most, about as much as simple boxes. Build part by part between two calls of `breathe` all the same.
- **Look from below too.** The materials draw the front of a face only, so whatever reaches out needs a face that looks down. The test finds places where sky would show.
