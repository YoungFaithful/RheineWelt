# Contract: the date, the seasons, dated events

The engine knows days, seasons and a list of events. Which events a town has, and what they are called, stands in its content.
Code: `src/game/calendar/` (rules and interface), `src/game/events/index.ts` (list of the parts that show events),
`src/game/street/clock.ts` (the clock: it was there before and stays the only source of the time of day).

`src/game/calendar/calendar.ts` does the work; `src/ui/date-page.ts` is the page in the settings.

## The date

- A new game begins on 25 December 2005 at 14:00, as before. One round of play (30 minutes) is one day; the sun follows the date.
- Choosing a date moves the clock by whole days: `clock.shift`, saved in the section `street` as `shift` beside `calendar` (seconds
  of play). A save without it has 0, so old saves keep their day. What counts days of play (the bus shift, a night in the tent) is not
  touched by a jump.
- Days are written `"2006-02-27"`. A player can choose any day from 1 January 2005 (`FIRST_DAY`) to the end of the year after the present one (`lastDay`). A season button always goes to the next such day ahead.
- `calendar` is null without the switches `street`, `clock` and `calendar`. Then there is no date, no season, and no event.

## The season

`calendar.season()`: December to February `winter`, March to May `spring`, and so on by whole months. It is the only source; nobody
works it out from the month again. In the settings the player picks a date **or** just a season; a season means its day in `SEASON_DAY`
(15 January, 5 May, 15 July, 20 October), the next one ahead. Shaders read the shared uniform values in `src/world/season.ts`; no
material is made anew for a season.

## An event: `regions/<id>/content/events/<event id>.json`

One file per event, so that two people never edit the same one.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | = file name. Saves and messages refer to it: it stays for good |
| `title` | text | yes | German, with invented names |
| `titleReal` | text | no | the same with the real name; only a private build shows it (`src/core/names.ts`) |
| `text` | text | yes | German, one or two sentences, for the settings and the offer |
| `note` | text | no | for those who edit the file: what is real, what is invented; shown nowhere |
| `days` | list | yes | `"2006-02-27"` = that day, `"11-11"` = every year. A feast that moves gets one full date per year |
| `hours` | [from, to] | yes | on the town's clocks; may pass midnight: `[20, 25]` |
| `ahead`, `after` | hours | no | set up before the start (2), taken down after the end (1) |
| `place` | [x, z] | yes | world metres |
| `radius` | metres | no | within it the player counts as there (300) |
| `minutes` | minutes of play | no | how long it lasts for a player who is there (10) |
| `part` | text | yes | the name in `EVENT_PARTS` that shows it |
| `closed` | object | no | streets without traffic from when it is set up until it is taken down: [closed-streets.md](closed-streets.md) |
| `weather` | text | no | the weather of its days, from midnight until it is taken down: a state of `src/world/weather/states.ts`, such as `clear` or `fair` |

What else a part needs (set list, floats, route) goes into files of its own in the region's content, not into this one.

```json
{
  "id": "beispiel-abend",
  "title": "Ein Abend am Fluss",
  "text": "Musik und Licht am Ufer, ab acht Uhr.",
  "days": ["2006-01-14"],
  "hours": [20, 23],
  "place": [-1200, -9000],
  "part": "evening"
}
```

**Why `minutes`:** an hour on the clock lasts about one minute of play, so a concert of three hours would be over in three minutes.
While the player is within `radius` between `hours`, the clock goes slower, so that the whole event takes `minutes`.

**`weather`:** the forecast obeys it (`calendar.sky`, `Forecast.day`), so the paper and the radio tell the same. Who jumps to the day finds it so
at once, the ground too; who lives up to it sees the sky change at midnight. The days around it keep the weather they would have had.
Only events that can be shown count; of several on one day the first file by name decides. Weather by hand (cheat) goes before it.

## A part that shows events

1. Its own switch in `src/core/switches.ts`, its own folder `src/game/events/<part>/`, and one line in `EVENT_PARTS`:
   `concert: { switch: 'concert', make: (c) => new Concert(c) }`.
2. `make` runs once while the game loads. `begin(run)` puts the event into the world, `update(dt, run)` comes once per picture,
   `end()` takes everything out again. One instance shows one event at a time.
   `draw()` (optional) comes right before each picture, also while the game stands still, when the camera has its place: a shared crowd is
   updated there, or it picks its people from the wrong viewpoint.
3. `begin` can come at **any** phase (a jump, a loaded save): read `run.phase`, `run.hour`, `run.share`. Do not count time yourself.
4. `begin` also comes while the player is far away. Build models when he comes near, as the Christmas markets do
   (`src/world/market/index.ts`), and keep `begin` cheap.
5. **No new shader program while playing.** Take the materials that are there. What needs one of its own makes it in `make` and draws it once
   at the start (`warmUp` in `src/world/night/dark.ts`); `end` hides or removes meshes but never disposes of materials.
6. `picture(dt, camera)` (not required) comes just before each picture, also outside the event and while time stands; what it returns is
   called after the picture. A place of its own hides the town in this way.
7. For what a player does there the part gets `actions` (what E does; asked before the game's own), `pay`, `openList`, `closeList` and
   `save` (section `events`: event id → day of the ticket). `player.savedAt` says where a save made in such a place puts him.
   `calendar().offer(id)` opens the list that leads to the event's day: for a sign or a post that stands there all year; `marks` shows
   such a place on the maps, `bound()` says why nothing can begin now, and `ArrivalCard` (`src/game/events/arrival.ts`) tells who arrives what it is.
   `keepOff(who, outlines)` keeps the river wall's own guests and strollers out of the event's place, `null` lets them back. With
   `{ things: true }` as third argument its lamps, benches, bicycles, tables and awnings go too, also as solids, and come back with `null`; walls,
   steps, paving and trees stay. A thing goes when its middle lies in an outline: draw it a metre wider than the place.
8. Other parts ask `calendar.isOn(id)` (between its hours), `calendar.isToday(id)` or `calendar.run(id)`.

An event whose part is missing or switched off is offered nowhere: no player is sent to an empty place.

## How a player gets there

- **By itself:** the day comes with the clock.
- **Pause menu, "Einstellungen", "Datum":** a season, a date, or one of the region's events from a list.
- **An offer in the world**, always the same list ("Zu diesem Tag springen" / "Später"), opened by `calendar.offer(id)`:
  - a phone message in `phone.json` with `"event": "<id>"`. It comes by its `when` like any other, only if the event can be shown, and gets
    the row with the jump;
  - a poster or sign: its action calls `calendar.offer(id)`;
  - on the map the event has a mark (kind `event`) on its day.
- `visit(id)` goes to the next such day, or to the first one in the range when none is ahead, half an hour before `hours[0]`, and sets the way-point.
  The player stays where he is. **The clock then waits** until he is within `radius`, or for 20 minutes of play at most.
- Not during a race, a job, a chase or a night in the tent: `visit` and `goTo` answer with the reason in German.

## Tests

`__game.calendar()` is the calendar or null. `__game.setDate('2006-02-27', 13.5)` goes to that day and hour at once, without the reasons
above and without the waiting clock; it returns the date. Then `advance(1)`: parts begin and end in the game's update.
Address: `?on=street,clock,calendar,<your switch>`.
