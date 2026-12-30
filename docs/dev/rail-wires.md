# The overhead line of the railway (switch `railWires`, `src/world/rail-wires/`)

Wires over the S-Bahn and all other electrified track. It builds on the overhead line of the trams ([tram-wires.md](tram-wires.md)): the same runs of track, the same undersides of bridges, and one mesh of wires per tile for both.

## Which tracks

- The map says it: `electrified=contact_line` has a wire, `no` has none, and a tunnel has none here.
- Track without the tag stays bare. Nearly all of it is sidings and works tracks, where diesel engines shunt.
- One exception, by rule: a running line without the tag whose both ends go on in electrified track. That is a gap in the map, not in the wire.

## What holds the wires

| tracks side by side | what stands there |
| --- | --- |
| one | a lattice mast with two tubes that meet at the carrying wire |
| two | a mast on each side, each for its own track; with room on one side only, one mast with a beam over both and hanging posts |
| three and more, up to 42 m | two tall masts and wires across: a sagging rope that carries, two straight ones that keep the wires in place |
| wider | parted at the widest gap that has room for a mast |

- Contact wire 5.5 m over the rail (the collectors of the trains end at 5.45 m), carrying wire 1.6 m over it at a support and 0.6 m half way, a dropper every 10 m, supports at most 60 m apart and closer in curves.
- The contact wire goes 25 cm to the left and to the right in turn, as the real one does, so that it wears the collectors evenly.
- A mast stands 3 m beside its track, never nearer than 2.3 m to any track, on a bridge on top of its deck.
- Before a bridge both wires come down slowly and are back at their height at the border of the tile, because the next tile does not know the bridge. A bridge with less than 4.9 m of room costs the wire only right under it.

## How much there is

Over the 129 tiles with electrified railway (277 km of track in the open): 3,380 masts and 114,000 pieces of wire, at most 5,800 in one tile. 98 % of the track has its wire; the rest lies in the halls of the main station and the depots, and under bridges that are drawn too low. The wires add no draw call where trams have some already, else one per tile; the masts add theirs through the lists of the street kit. Measured at medium with the line on and off, traffic moving in between: at Benrath station and in the widest track field up to 29 draw calls and 18,000 triangles more in a view of 1,200 to 1,400 calls, and no shader program. Under one low deck, at 2884, 2705, the wire lies 2 cm inside the drawn underside; the test lets 5 cm pass.

## Watch out

- **Count what is there, not only what is wrong.** The first version had no error in four tiles, because two of them had hardly any wire: one low bridge had taken it away for hundreds of metres. The test now also says how much of the track has its wire (`covered`).
- Railways cross over railways. A mast found near by may belong to the track below: masts are shared only at the same height.
- Some decks are drawn as ballast alone, with nothing below.
- The main station has wires of its own under its roof (`src/world/main-station/`); inside houses higher than 4.5 m this line leaves them out.

`RAILS="1_-2 2_-1" OUT=report.json npx vitest run tests/unit/rail-wires.test.ts` checks other tiles of the full world.
