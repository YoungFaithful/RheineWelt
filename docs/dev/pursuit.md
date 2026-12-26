# Pursuit ("Blaulicht"): what the rest of the game may ask of the police

For everybody who builds a job or anything else the police should react to. The types are
`PursuitApi` and its neighbours in `src/core/types.ts`; the rules behind them are in
`src/game/blaulicht/rules.ts`.

All calls below are unit-tested against the real streets and houses (`tests/unit/blaulicht-session.test.ts`).
`chase()` and `endChase()` have no caller in the game at the moment; jobs use `setJob` and `alarm`.

With the switch `blaulicht` off
(`src/core/switches.ts`, `?on=blaulicht`) `available` is false, every question answers "no
police", and `chase()` returns false: say that it cannot start.

## The calls

| Call | What it does |
|---|---|
| `available` | the police are switched on |
| `state()` | `stage` 0 to 5, `phase`, `searching` (they have lost him, the lamps blink), `seen`, `unseenFor` (seconds), `searchLeft` (seconds or null) |
| `seen()` | "am I seen": an officer, a patrol car or the helicopter has eyes on the player right now. A glimpse of less than 0.4 to 1 second does not count. How far they see depends on light and weather (`sight.ts`): thick fog and a downpour shorten it to 25 m from a car and 15 m on foot; snow and common rain do not. The cones on the radar have that length |
| `report(deed, at?)` | the player did something, at his place or at `at`. It only counts when somebody notices: returns false when nobody did. The deeds are the keys of `DEEDS` in `rules.ts` |
| `addAerger(delta, reason)` | changes Ärger and writes the reason (German, as spoken) into the Akte. No police come of it |
| `chase(options)` | starts an arranged chase (below). False when one is running already or the police are off |
| `endChase()` | ends the arranged chase without a result: the units drive off |
| `addHideout(hideout)` | one more place to hide; returns the function that removes it. Call that in `stop()` |

Anything in the game can report a deed with the event `deed.done`.

Running into somebody with a motor vehicle (`mensch`, reported by the walkers and the cyclists) needs no witness
and no telephone: three stars at once, four when the police see it, two more when they are after him already. It
counts when the car touches a person, or when he falls over in getting out of its way.

How fast is too fast (`limit()` in `session.ts`): in town 30 on residential, living and service roads and 50 on
all others. On motorways, expressways (`trunk`) and their slip roads the mapped `maxspeed` of the stretch; without
one 100 on an expressway and no limit on a motorway. There the fixed 97 km/h of the free-roam part, reported as
`auffaellig`, does not count either. On these roads they also see a vehicle two and a half times as far, 150 m by day
(`OPEN` in `sight.ts`): at 160 km/h the 60 m of the town pass before a glimpse has become a sighting.

## An arranged chase

```ts
pursuit.chase({
  stage: 3,             // 3 to 5: where it begins
  maxStage: 4,          // it never gets worse than this (default: `stage`)
  onEnd: (result) => (this.result = result), // 'escaped' or 'caught', once
});
// and when whatever arranged it stops:
pursuit.endChase();
```

- **Caught in an arranged chase costs nothing**: no fine, no tow, no Akte. What it means is the
  caller's business. `consequences: true` asks for the usual ones.
- Without `from` the first car comes from the direction of the station on Börchemstraße and needs
  25 to 45 seconds to reach the built area. For a chase that begins at once name a place id in
  `from`: a car waits there. Choose one the player cannot see at that moment.
- Escaping works by the normal rules: 5 seconds out of sight, then the search has to run empty.
  How long, how wide and with how many cars is the table `STARS` in `rules.ts`, one row for each star.
- Whatever was running before is dropped when the chase begins, and nothing of it comes back.

## One star

Somebody phoned (`unterwegs`). The police know only the place of the deed, then the place where they
last saw the player: `search`. A patrol drives there and looks round it. While nobody has a line of
sight to him the time runs down (`searchLeft`), and at zero the star and the note are gone. A glimpse
starts the search again from the new place; `spotSeconds` in view without a break means two stars, or
a chase after a serious deed. Where no way in is within 700 m of him, the car comes along a road 300
to 420 m away.

## While a job runs

`setJob({ excused, burden, vehicle, patrol })`, and `setJob(null)` when it ends. All parts are optional, one job at a time.

- `excused(deed)`: true = this deed does not count (an ambulance on a call: `auffaellig`). With
  `auffaellig` excused a patrol that looks at him does not mind his speed either.
- `burden()`: `{ fine, keen }`, factors with 1 = as usual. `fine` multiplies the fine; it can then take
  up to half of the player's money instead of a fifth. `keen` is how much faster they notice him,
  recognise him at one star, and lose patience. With `fine` above 1 being caught costs at one and two
  stars too, as much as at three.
- `vehicle()`: what the note says about the vehicle of the job, instead of the player's own car.
- `patrol()`: a place a patrol passes on its round while nobody looks for him; null = nowhere special.

`alarm(at, known)` is a bell at the station: one star at once, no witness needed. `known`: somebody
saw what drove off, so the note has the vehicle. False when they are after him already.

`arresting()` is true while an arrest is shown, also between its talks: cards of others wait for it.
`freeVehicle()` gives his own vehicle back from the pound or the yard at once and for nothing (a race
that is started again after an arrest). It stays where it stands; the caller places it. False during
the arrest, for a stolen vehicle, and when nothing was towed.

## A hiding place

```ts
this.away = pursuit.addHideout({ id: 'keller-tuer', place: 'keller-hof', kind: 'foot', label: 'im Kellereingang verstecken' });
```

`place` is a place id, `kind` is `foot` or `car`. The hint "{interact} – im Kellereingang
verstecken" appears by itself. It only helps when nobody sees the player go in.

## Shots at tyres and the arrest

- **Tyres (`shots.ts`, switch `tyreShots`):** from four stars on a patrol car behind him, or an officer in the road, aims for
  1.5 seconds and fires at the nearest wheel, 7 to 45 m away. Nobody may be within 3 m of the line. A hit is `flat` in the
  damage record (`src/crash/rules.ts`), so it is saved and repaired like a dent; what it does to the drive is `FLAT` in
  `src/player/car.ts`. After two flat tyres they stop.
- **Arrest (`arrest.ts`, switch `arrest`):** caught from three stars on without giving up. He comes out of the nearest station
  in `regions/<id>/content/police/stations.json` (or the place `polizeiwache`) five hours later, on foot. His own car, or
  that of a running job, waits on the place `abschlepp-stellplatz` until it is bought out; a taken one is gone. Below three
  stars, after giving up, and with the switch off, it is the talk with the officer as before.

## What does not exist, on purpose

Nobody rams, hits or shoots at people, in either direction: catching is stopping and boxing in. There is no
call to steer single officers, to place a patrol car on a spot (`patrol` only says where its round goes), or to make them see the player.
Need one of these? Open an issue, with the scene it is for.

## Shared movers

The police bring their own `CarMover` and `FootMover` (`src/game/blaulicht/movers.ts`): pure
kinematics, one object per unit. The crew uses `follow`, `update` and the pose (`x`, `z`,
`heading`, `speed`, `y`) and nothing else, so the shared traffic and townspeople can take their
place by offering the same.
