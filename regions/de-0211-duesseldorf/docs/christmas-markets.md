# Christmas markets: what they look like in reality, and what we build

The game plays in winter 2005. No source of 2005 was found; photographs of 2001, 2006 and 2007 come closest (P). Which market stands
where is taken from pages of 2010 to 2025 and may be younger than the game. Places and layouts are in
`content/market/places.json`, the code is `src/world/market/`. Pictures on these pages were only looked at; nothing was copied.

## Sources

| Short | Page | Year |
|---|---|---|
| A | https://www.cometogermany.com/ENU/culture_and_events/christmas_markets_id_2190/ | 2010 |
| B | https://www.ddorf-aktuell.de/?p=12270 | November 2016 |
| C | https://www.visitduesseldorf.de/storys/2025/11/25/weihnachtsmarkt-duesseldorf/ | 2025 |
| D | https://www.reiseuhu.de/blog/duesseldorf-weihnachtsmaerkte | 2025 |
| P | Wikimedia Commons: `Duesseldorf christmas fair 01` to `04.jpg` (dated 23 December 2001), `Weihnachtsmarkt Schneider-Wibbel-Gasse.png` (December 2006), `Weihnachtsmarkt der Düsseldorfer Altstadt.jpg` (December 2007), `Düsseldorf 2014 christmas market.jpg` (23 December 2014) | 2001 to 2014 |

## What the photographs show

- The market square in 2001 (`fair 01`): green stalls with thick lines of light along the gables, an arch with the market's name in
  lights between two pillars of fir, gas lanterns, a tree with few large bulbs, rows of bulbs along the houses, worn round setts.
- A stall is far brighter inside than the evening round it; the people before it are nearly black.
- The wooden pyramid of `fair 04` is a mulled wine stall with two floors of large figures, edges of light and globe lamps.
- Hardly anybody has empty hands: shoulder bags, rucksacks, prams. There is no snow on any roof.

What only a photograph shows (mugs, bottles, baubles and figures of real shape, heaped baskets, price cards, needles, cables, litter,
heaters, a pram, bulbs along the houses) is in
`src/world/market/photo.ts`. It is off while playing; `Markets.forPhoto(true)` puts it up for a picture.

## Place by place

| Id | In reality | In the game |
|---|---|---|
| `altstadt-marktplatz` | Craftsmen show their work in old-fashioned stalls before the town hall and round the rider (A); 32 stalls and a carousel (B); the carousel for children is almost a hundred years old, there is a life-size crib (D) | Style `timber`: beams, plaster, steep roofs. 35 huts in rows with lanes, tall tree, old carousel, wooden pyramid (its place here is invented), arch at the southern way in, three lanterns. No crib yet |
| `altstadt-flinger-strasse` | Stalls like the houses of old citizens, a large mulled-wine pyramid (D); 28 stalls (B) | Style `house`: stepped gables in different colours. 9 huts, no pyramid yet: too narrow |
| `altstadt-heine-platz` | Market of the little angels: art nouveau (A), 43 huts with golden angels (B), a music pavilion (D) | Style `angel`: white and gold pavilions, an angel on each. 16 huts, no music pavilion yet |
| `altstadt-stadtbrueckchen` | Market of the little stars: stars over sky-blue stalls (A); 26 stalls (B) | Style `star`: sky blue, stars. 12 huts |
| `altstadt-schadowplatz` | White winter village of 35 huts with a carousel for children (B), fairy tales (D) | Style `white`, carousel, 16 huts |
| `koenigsallee` | Lit trees along the canal; an ice rink of 450 m² (A), later moved (C) | Style `white`, 12 huts, no ice rink |
| `altstadt-burgplatz` | Big wheel by the river, up to 55 m high (C). When it first came was not found; probably after 2005 | Wheel of about 47 m with 28 gondolas, a row of red huts (invented) |
| `benrath-markt`, `benrath-hauptstrasse` | Market in Benrath (sources in `places.json`); no description of the huts found | Style `wood`: plain boards |

All names on the signs are invented. The number of huts is smaller than in reality everywhere except before the town hall.
