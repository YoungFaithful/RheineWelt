# Breweries and pub lanes (switch `pubs`)

`src/game/events/pubs/`. Places, names and lines are the region's: `content/pubs/places.json`; the evening of the round is a dated event, `content/events/laengste-theke.json`. Where it all comes from: `docs/altstadt-pubs.md` of the region.

| File | What |
|---|---|
| `rules.ts` | the card, the tally, how a chase ends, the sway, the round; pure, tested in `tests/unit/pubs.test.ts` |
| `plan.ts` | reads and checks the places; a front's own frame (metres along the wall, metres before it); what is solid and what falls over |
| `look.ts`, `build.ts` | one picture, one material, one mesh for each house, window and chain of lights |
| `folk.ts` | most guests and the strollers of the lanes: part of the shared crowd (`src/world/market/people/`), with a glass of their own |
| `figures.ts` | the waiters and the few guests near the player's table: figures of the people pack, with apron, tray and glass laid onto their joints; the waiter's legs are `FootMover` of the police |
| `plate.ts` | the beer mat, the round, lines spoken behind the player's back |
| `evening.ts` | the calendar's side of the round (`EVENT_PARTS`) |
| `index.ts` | comes and goes with the player, the action key, the waiter's steps |

- The card has four drinks. Altbier: the waiter fetches it, the player pays, a stroke on the mat. Water or lemonade: he looks through the player and serves the next table. Kölsch: he comes after him. Caught: a shove, the player sits on the pavement for some seconds (`Player.sitDown`). Got away: the guests pay a little, once a day and house.
- The round is begun at its board. On any other day the board offers the way to the evening (`calendar.offer`).
- The action key asks `game.moreActions` after the police and before the doorbells.
- The strokes and whether the round's prize was paid are in the save section `pubs`.
- Every house and every small pub gets a ground floor of its own, 0.3 m before the wall of the world, so that no shop window shows behind it. A small pub follows the wall that is there; without a straight one nothing is built.
- The crowd is drawn in `Pubs.draw`, with the camera of the picture. Nobody in it raises a stiff straight arm: guests and waiters go through `softenArms` (`src/people/arms.ts`), and the crowd's movement `talk` is not used.
- `tests/play/pubs.spec.ts` orders, is chased and wins the round; its pictures lie in `test-results/`. A jump asked for in the moment of the start is lost, so it asks again.
- Houses come at 200 m, chains of lights at 120 m, people at 70 m; one place is built per picture.
