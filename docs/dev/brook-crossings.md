# Small bridges over brooks

Switch `brookCrossings`, code in `src/world/brook-crossings/`.

The height survey from the air keeps small bridges in the ground: where a path crosses a brook there is a dam, and the brook ends at it on both sides. Nothing tells the player that the place is a bridge. When a tile is read, `plan.ts` looks for mapped bridges (up to 30 m) that a mapped brook crosses and digs:

1. The bed is looked for on both sides, up to 12 m from the edge of the deck. The dam between them goes down to it, so the water (`src/water/flat-water.ts`) runs through at one level. Beside the bed the bank rises by 0.9 m a metre.
2. The old ground between the two edges stays as triangles of their own: the deck. It wears the ground's material, so the paving goes on over it in one piece. Such dams sag along their edges; there the deck is pulled straight. It is solid like a raised pavement.
3. The edge is the mapped railing, else the end of the paving, up to 3 m more than the mapped width.
4. `build.ts` builds what a city builds at a small brook: a concrete frame with a straight beam round an opening as wide as the brook is mapped, wing walls that turn out into the banks and go down with them, a slab as coping that lies dead level from end to end (with the slope of the way where its ends differ by more than 0.3 m), and a railing on it with evenly spaced posts on base plates. The ground behind the wing walls is filled up to the slab. All spans found so far are about 3 m or less, so there is no arch.
5. Rain streaks, the damp band and moss at the water are in the colours of the corners. The passage gets dark within its first third, also the water in it. Stones and reeds lie and stand at the wing walls.
6. Mapped railings along the walls go, the bridge brings its own. The part of a mapped railing beyond the bridge stays if it is long enough.
7. The banks beside the walls are grass (`grassBanks`, in the picture worker): the picture from the air has the paving of the dam there. Bushes keep 6 m from the walls, and no bank plant grows below the deck. Trees stay, they come from a survey.

The ground is not dug within 2 m of a raised pavement beside the bridge: its rim would hang in the air. Where a street ends at the bridge of a narrower path, the street kit lets the last metres of its pavements droop into the hollow of the brook, with a green hem round them that looks like a pale band in the lawn. Such a pavement is cut square 1.8 m before the bridge (`pavementEnds`), gets an edging stone with lawn running down from it (`apron`), and the ground below it shows again (`shownAgain`) as lawn (`grassEnds`): the map has paving there. Headwalls of culverts are in the survey of houses as solid blocks (`51009_1700`, up to 3.2 m high) that stand across the brook; near a bridge that brings its own they go (`wallsAcross`).

The bake has a deck for every mapped bridge. On a dam it lies nearly flat on the ground; where it stands more than 0.6 m over it, the place is a bridge already and is left alone. Look for such a deck before adding a bridge anywhere: the first version put a second one under a real one.

Nothing of the forest floor grows through the concrete: ferns and young trees keep 1 m from headwalls and wing walls, the rest half a metre (`inConcrete`, asked by `vegetation/scatter.ts`). A mapped post that the street kit would set against the coping stands where `posts` in `content/bridges/small.json` says, chosen by hand.

Left as they are: decks less than 0.9 m over the bed (no opening would show over the water), wooden bridges, brooks wider than 6 m, and bridges so near to the border of a tile that the next tile would not match.

The cure in the bake would be a bed below the bridge in `height.bin` and a deck as with the large bridges. Then this part finds no dam and does nothing.

## The bridge as a part

`smallBridge` in `src/world/brook-crossings/bridge.ts` gives the same bridge for any place where a brook, a ditch or a small canal passes under a path or a street. The crossings above are its first users: both go through `sideOf`, `fillCorners` and `buildCrossing`, so a change of the form shows everywhere.

```ts
const b = smallBridge({ at: [x, z], along: [dx, dz], width: 4, span: 2.4, water: 33.9, top: 35.5, groundAt });
scene.add(new THREE.Mesh(b.walls.geometry(), looks(night).still)); // at b.origin
// b.ground: the way and the filled corners, to draw with the ground's material and to add to the solids; b.boxes: what one bumps into
```

- Instead of `span` it takes `banks`, the foot of the left and of the right bank as two lines that run on under the way. Each side then has its own opening, also where the water crosses at a slant.
- `top` is a height or a function of the place. The slab is level unless the two ends differ by more than 0.3 m.
- The ground must be ready: the bed goes on below the way, and `groundAt` gives the ground with the bed dug. On a dam of the survey let `openCrossings` do it.
- `only: 'left' | 'right'` builds the wall on one side of the way alone: a pipe under a dam comes out there. `bare` leaves the railing out.
- `grass`: no path and no street lies on it. Then there is no slab: a head wall as wide as the opening with a thin coping, the two wing walls, and the lawn runs over it at the height the ground had. The slab is for places a way crosses. Both outlets into the Eselsbach are built like this.
- Openings from 0.8 to 6 m, at least 0.9 m from the bed to the way. Otherwise it throws: a wider one wants piers or an arch.

Three stand in the game this way, listed under `placed` in `content/bridges/small.json` and made ready by `placed.ts` (it digs the water open along `course`): the path over the short canal beside the Innere Nördliche Düssel at (-4786, -10319), and the two outlets of the basin into the Eselsbach at (-342, -4829) and (-260, -4835). The official air photo shows the concrete walls of the outlets on the side of the brook; trees hide the canal. The picture of the ground had water along the mapped pipes and over the path; `paint` (in the picture worker) lays it where it was dug, and `opened` lets the level follow that course. Width and height of the openings are a guess at all three. The paving beside a placed bridge is not cut (`pavementEnds` runs for the crossings that are found): none of the three has a pavement. Test: `placed-bridges.test.ts` of the region.
