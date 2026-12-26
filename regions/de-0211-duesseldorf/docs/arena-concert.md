# The concert in the arena

Switch `concert`, code in `src/game/events/concert/`, data in `content/concert/hall.json`.

## What is known of the real evening

| Fact | Source |
|---|---|
| The arena opened in January 2005: concerts on 7 and 8 January, as a sports ground on 18 January | [Wikipedia: Merkur Spiel-Arena](https://de.wikipedia.org/wiki/Merkur_Spiel-Arena) |
| Two tiers of stands, closable roof, heated; 66,000 to 66,500 people at concerts; seats of mixed colours | the same |
| A band of the town played the last concert of its tour there in 2005 before more than 50,000 people | the same |
| That was in September 2005, sold out | extract in a web search about the film of the evening; the page itself was not opened |
| **The day of the month is not confirmed** | - |

No source was found for the stage of 2005 itself: its width, the screens, a walk into the crowd, the colours of the light.
Those are our own design after what is usual at stadium concerts.

## The evenings in the game

`content/events/arena-konzert.json`, 20:00 to 22:30, set up from 18:00:

- **10 September 2005** stands for the real evening of that September. The month is from a search extract, the day is not confirmed.
- **30 December 2005 is invented for the game**: a new game begins on 25 December 2005, so that one evening lies ahead and the
  phone message can come.

The ticket (38 euros) is an estimate, not a price that was found.

## What the game shows

- Hall frame: metres from the middle of the pitch, stage towards -z, floor at 38.1 m above sea level: the landmark model has solid
  and visible sheets at 37 and 38 m right across its inside, so the hall stands over them. Size of the building after that model;
  rows and tiers are estimates.
- About 40,000 guests: the places beside and behind the stage are behind cloth.
- The band is named on no cloth, screen or flag: behind it hangs a wall of lamps, and the flags carry stripes, checks and districts.
  "DTH" stands only in the title of the event and in the phone message. A private build (`VITE_NAMES=real`) looks for
  drawings in `private/concert/` of the region (`skull.svg`, `eagle.svg`, `word.svg`); the folder is ignored by git, and
  everything works without it.
- No flag has black, white and red as three bands, and no rays in red and white: both would be read as old war flags.
- Fan clubs and banners carry names of districts or invented names; the football club goes through `src/core/names.ts`.
- Nobody in the crowd, nor the band, raises a straight arm: it would be read as a salute. Both arms or none, always bent; `tests/unit/concert-arms.test.ts` walks every pose, near and far.
- Photographs for the website call `dress()` of the hall (`src/game/events/concert/photo.ts`): real figures all over the floor, staff, cases, cables, confetti. That is some 32 million triangles and never part of the game.
- Way in: at a gate one buys the ticket (once for the evening) and stands on the floor of the hall. Every door inside leads out or to
  another level. One walks about freely; the edges of the stands and the barriers cannot be jumped over. At the end one is put out.
- While the player is inside, the town is not drawn, and a save made there puts him at the gate.
- Before the arena (`front` in `hall.json`, metres along the south-east wall and out from it): four gates at doors of the landmark model,
  people who come from the tram stop and the shuttle stop of the car parks (east) and from the west end of the road, three stalls.
  Places of stops, road and main entrance: © OpenStreetMap contributors, ODbL. The stalls need the switch `xmas`.
- No sound yet. `Concert.clock` takes the beat from the music later, `Concert.listen` tells the distance to the stage.
