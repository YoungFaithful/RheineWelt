# Closed streets

An event closes streets to vehicles for as long as it stands: a market, a parade, a race. Rules and shapes: `src/traffic/closure.ts`.
Who closes and opens: `src/game/events/closures.ts`.

## In the event's file

```json
"closed": {
  "streets": [{ "name": "Musterallee", "from": [-6060, -8240], "to": [-6068, -7990], "wide": 25 }],
  "areas": [[-6116, -8345, -6058, -8345, -6058, -8253, -6116, -8253]],
  "trams": false,
  "parked": false
}
```

| Field | Meaning |
|---|---|
| `streets` | A street by its name on the map, between two places [x, z]. All its carriageways within `wide` metres (25) of the line from → to are closed over their whole width. A street that bends needs several entries |
| `areas` | Outlines [x, z, x, z, …], for squares |
| `trams` | `true`: trams end 12 m before it and go on behind it. Without it they run through: keep their track free |
| `parked` | `true`: parked cars stay. Without it they are away, and stand there again afterwards |

At least one of `streets` and `areas`. Nothing else is needed: the streets close with `begin` of the event's part and open with `end`.

## From code

`EventContext.streets` (`Closures`) for what the file cannot say, such as a parade that moves on:
`c.streets.close('parade north', { streets: […] })` and `c.streets.open('parade north')`. The same name again replaces it. Not before
`area.ready`, and not in every picture: a change looks at every piece of road once. Whoever closes in code opens in `end`.

Instead of streets and areas code can give `where: (x, z) => boolean`: every road at such a place is closed (the river at high water).

## What it does

- **Cars, lorries, motorcycles, bicycles:** whoever is inside with any part, or too close and too fast to stop before it, is gone at once. No lane into it is chosen any more, up to the junction before
  it; whoever is on such a lane already stops at the edge and turns round. A stretch that touches the closed part is closed from junction to junction.
- **Buses of the city lines** leave their line at the last open piece before it, drive on through open streets until nobody sees
  them, and run again behind it. There is no mapped detour. **A line with a fixed timetable** (`lines.json`) that leads through it does not run.
- **Trams** only with `trams`: they stand before it like at a terminus until nobody sees them or for 40 seconds, then pass it unseen by
  the timetable. The player's own tram is not stopped.
- **The way shown to the player** (car, bicycle) goes round it and is planned anew at once (event `streets.closed`). On foot nothing is closed.
- **Not touched:** roads under the ground, motorways with a traffic of their own, police, rivals and courses of races, walkers. Nothing solid
  is put up: barriers are the event's own.
