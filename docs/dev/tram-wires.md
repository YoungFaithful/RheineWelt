# Overhead line of the trams (switch `tramWires`)

Code: `src/world/tram-wires/`. Tests: `tests/unit/tram-wires.test.ts` (the last one reads real tiles of the whole city; `WIRES="<tile> <tile>"` chooses which, `OUT=<file>` writes what it found).

| File | What |
|---|---|
| `tracks.ts` | joins the mapped lines of a tile to long runs and says where along them a support is missing |
| `plan.ts` | which support stands there, and every wire as a list of straight pieces; runs in the street kit's worker |
| `beams.ts` | the undersides of the bridges as they are drawn |
| `mast-model.ts` | the two masts as models of the street kit (plain, and with the head of the tall street lamp) |
| `look.ts` | their shapes, and the mesh of the wires of a tile |

## The rules, each with its reason

- **Which tracks:** `tram` and `light_rail` of the map, not in a tunnel, not marked as without wire. Much of what everybody calls the tram is `light_rail` in the map.
- **Contact wire** 5.43 m over the rail, a finger's breadth above the raised collectors of the trams (5.42 m), over the middle line of the track. It does not ask where masts stand, so two tiles always meet at their border. Above it the carrying wire: 1.2 m at a support, 0.45 m half way, joined by thin droppers. The border of a tile counts as half way. In a depot there is only the contact wire, inside a building none.
- **Supports** 28 m apart, down to 11 m in a curve: a wire runs straight between two supports and must stay over its track. Tracks up to 6.5 m apart share one.
- **Kind of support,** the cheapest that fits: a mast between two tracks (3.4 m of room, no lane, no path), one mast with an arm (up to 4.5 m), masts or house walls on both sides with a span wire, one mast with a long arm (up to 7.5 m). Where all of that fails, the same once more farther out, for wide streets and cuttings: up to 22 m beside the track, a span wire of up to 40 m, a foot up to 4 m above the rail.
- **A mast** takes the first free spot outwards from the track and may slide 4.5 m along it. Never on a lane, yard or track, in front of a lowered kerb, in a house, within 1 m of a trunk, 1.5 m of another post or 4 m of another mast, on the middle line of a way for walkers, or under a bridge.
- **Lamps:** a tall electric lamp that stands where a mast would is taken away; the mast stands in its place and carries its head and its light. Gas lamps stay.
- **On a bridge** a mast stands between the tracks, at the edge of their deck, or on the pavement of the road bridge beside it, never in its lanes. Its foot has the height of the deck: `standAt` would give the ground far below.
- **Under a bridge** the contact wire goes down below the beams, from 2 m before the bridge on, and hangs from them. Where the beams are is read from `bridges.glb` (`beams.ts`): the map knows only the road of a bridge, not how deep it is, and not the bridges built by hand. The carrying wire comes down to the contact wire over the last metres before the bridge. Where that leaves less than 4.4 m the map and the heights do not fit together; there the wire has a gap.

## What is still without a support

`stats` of `planTramWires` counts them. Over the whole city 166 of 4,972 places find none (145 on the ground, 21 on bridges), mostly in wide junctions where every spot is lane, path or track. A place inside a hall (222, nearly all in one depot) needs none, for there is no wire either.

## The collector of the light rail

The U cars run in the open and in the tubes, whose lids lie below the wire. Their collector is a shape of its own (`collectorArms` in `src/traffic/stock/lightrail.ts`), and `reachAt` in `stock/parts.ts` says how high it is: at the wire in the open, 4.35 m from 12 m before a tunnel on, with 24 m to come up again. The trams never go below the ground, so theirs stay part of the body.

## Sparks in the rain (switch `tramSparks`)

`src/traffic/rails/sparks/`: `rules.ts` is the chance and the course of one spark, `index.ts` its picture. Tests: `tests/unit/tram-sparks.test.ts`.

- **When:** only while rain falls (`wxAir.x`), not on a road that is still wet. In full rain one in 50 s on the way, more in a curve, about one in 3 s while a tram gathers speed, and often while the collector passes a place where another track joins or crosses. None below the ground, none with the collector down, none beyond 260 m.
- **What:** 0.07 to 0.17 s: bright at once, a dip, a second weaker strike. A glowing point, a wide weak glow that falls on roof and wire, a pool of light on the road and, in the wet, a streak towards the eye where a mirror would show the spark. By day the pool is left out.
- **No light of three.js,** and not the shared light of `src/world/night/fire-light.ts` either: that one has a single owner at a time (a camp fire, a burning roof) and is warm.
- **For a picture:** `__game.traffic().spark(0.13, 0.03)` puts one at the collector nearest to the eye and holds it 0.03 s after it began.

## Cost

Masts are copies in the lists of the street kit: its material, its near and far level, its shadow. The wires of a tile are one mesh and one draw call. The strips turn to the camera and keep half a pixel of width in the shader (`stripMaterial` in `src/world/power.ts`); beyond 260 m it folds them up. Nothing runs per picture in script.

## Watch out

- Check against what is **drawn**, and in the test against every kind of surface, not through the filter of the plan. A test that shared the plan's own guess of how deep a bridge is found nothing wrong, while in seven tiles with low bridges 3 % of the contact wire lay above a drawn girder; and some decks are drawn as ballast or paving alone, without an underside.
- A wire starts its slope at a support. Corners put in for the slope alone left the last arm before a bridge holding nothing.
- Heights in the data are of the ground. On a bridge ask the deck, and ask whether what lies across the track is on the same level.
- A tram's collector is higher than some low bridges in the data: there the wire ducks and the tram does not.
- A mast belongs to the tile of its **track**, not of its foot: `tile-plan.ts` lets it through by its model. Otherwise a mast just over the border would stand in no tile.
- Lines are cut at the tile border. Never measure along a line of the neighbour: his supports would come out differently in his own plan.
- The masts are solid (`knock: 'solid'`): one that fell would leave its wires in the air.
