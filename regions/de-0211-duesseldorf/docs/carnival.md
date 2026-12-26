# Carnival: what is known, and what the game shows

Two events, both on the market square in front of the town hall: the opening on 11 November at 11:11, and the parade on
the Monday before Ash Wednesday (27 February in 2006). Pictures were used for looking only; none is in the repository.

## The opening

| What | Seen in | In the game |
|---|---|---|
| Place: the market square, not the castle square | pages of the city and the tourist office; all pictures below | `content/carnival/opening.json` |
| The jester speaks from a mustard pot of papier-mâché, wider than high, on a wagon with a painted cloth | pictures of 2011, 2018 and 2024 | `pot` |
| The pot stands between the statue and the town hall; the jester speaks up to the balcony over the main door, where the mayor and the president of the societies answer | pictures of 2011, 2018 and 2024 | pot: yes. Balcony: not yet, it waits for the new model of the town hall |
| Jester: red and white, a cap with horns | pictures of 2011, 2018 and 2024 | `ROLES.jester` |
| A stage of its own before the west wing, red cloth, an arch of red and white balloons | picture of 2024 | `stage` |
| Guards close together before the town hall: blue and white or red and white, hats with a bush of feathers, capes | pictures of 2007 and 2024 | `guards` |

Pictures (Wikimedia Commons): "GardeEk1111" (11 November 2007), "Hoppeditz-Erwachen 2011", "Karneval in Düsseldorf,
Hoppeditz Erwachen, 11.11.2018" (1) and (2), "Hoppeditz Erwachen, Düsseldorf, 11. November 2024" (3), (5) and (7).

No picture of 2005 was found. Stage and arch are as in 2024.

The speech is invented (`speech` in `opening.json`): it is about petrol prices, the new arena, trams, offices and the rival city up the
river, and names nobody. He rises at 11:11 on the town's clocks; the event is open from 11 to 12.

## The parade on the square

| What | Seen in | In the game |
|---|---|---|
| Grandstand of red-brown wood against the town hall, reaching to both sides of the main door | "Düsseldorf, Marktplatz. Vorbereitungen für den Rosenmontag 2012" (2) and (3) | `content/carnival/parade.json`, `stands` |
| Opposite, before the statue: a roofed hut on a yellow platform, with camera and guests | picture of a float of 7 February 2005 | `desk` |
| The column passes between the two, towards the west; the crowd stands behind barriers | the same picture: drawbar to the right, west wing behind | `line` |

That the hut is the commentator's is an assumption. Where the column leaves the square is not documented; the game lets
it turn south round the statue.

In the game: whoever stands at the edge catches sweets (out of the air counts double) and is paid a little for them. Nobody gets into
the column by car: the streets are closed to traffic, and a steward sends the player back to where he was in nobody's way.

## The route

Sources found for older years: ... Heinrich-Heine-Allee, Grabbeplatz, Mühlenstraße, Burgplatz, Marktstraße, Marktplatz ...
A picture of 27 February 2006 shows a float at the turning to Grabbeplatz, which fits. The full route of 2005 and 2006 has
not been found yet. The present route over Corneliusstraße dates from 2017.

The game's way (`line` in `parade.json`, 1.1 km): Heinrich-Heine-Allee from north of Grabbeplatz, Grabbeplatz, Mühlenstraße,
Burgplatz, Marktplatz, once round the statue, Marktstraße, Berger Straße, Carlsplatz, Benrather Straße. It departs from what is known here:

- It begins on the Allee, not at the assembly place by the river, so that the column (about 330 m) stands in streets with houses.
- It comes onto the square straight from Burgplatz. The sources name Marktstraße before the square; that would need the
  column to pass its own tail in a street of 8 m.
- Everything behind the square is an assumption.

Head and tail pass the grandstand within the 11 minutes that the event lasts for somebody who is there. The column goes at about 1 m/s.

## Floats

All wagons are own designs with invented names. `content/carnival/floats/altbier.json`: a jester takes his bath in a glass of
beer, behind him the mat with the strokes.
