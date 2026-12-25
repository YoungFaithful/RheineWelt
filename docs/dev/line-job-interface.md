# The line job: what it needs from a bus or a tram

For whoever builds a vehicle that runs a line with the player at the controls (the tram on its
tracks, the bus on the road). The job itself (offer, timetable, mood, pay, result plate, save)
lives in `src/game/street/jobs/` and does not know which of the two it is talking to.

**Who uses it:** the bus on the road (`src/game/street/jobs/bus.ts`, `RoadBus`) and the tram
(`src/traffic/rails/cab.ts`, `Cab`). The types are in `src/game/street/jobs/line.ts`.

**Two ways in.** At a marked first stop the job is offered with a plate. Whoever gets into a bus or tram of the
traffic is on its line at once, wherever it is (`onward()`): no plate, the next stop is the goal. For a bus the
line comes from its display (`VehicleLook.line`, `to`) and from `regions/de-0211-duesseldorf/content/traffic/city-lines.json`
(`src/game/street/jobs/carry.ts`). Getting out, or 250 m off the line, or a minute of driving
beside it, ends it with one line of text.

**No theft.** A vehicle taken over for a job whose kind says so (`JobKind.duty`: line buses) is not reported. It counts
as taken once it was driven 300 m, or a minute went by, without such a job running in it (`jobs/duty.ts`).

**The way back of a tram** leads through the loop behind the last stop, if there is one (`Cab.back`, `RailRuns.turn`).

## What the vehicle side hands over

```ts
/** One turn on a line, from its first to its last stop. Fixed while the turn runs. */
export interface LineTurn {
  /** `701`, `730` */
  ref: string;
  /** What the destination display says. */
  to: string;
  mode: 'bus' | 'tram';
  /** Metres from the front to the rear of the vehicle. A long one pays more. */
  length: number;
  /** In the order they are served, two at least. */
  stops: {
    name: string;
    /** Where the FRONT of the vehicle belongs when it stands there, world metres. */
    x: number;
    z: number;
    /** Metres along the way from the start of the turn. Rises from stop to stop. */
    s: number;
    /** Side of the doors, seen in the direction of travel. */
    side: 'left' | 'right';
    /** Seconds from the departure at the first stop to the planned arrival here (0 at the first). Leave it out where no timetable is known: the job then plans it from the way. */
    due?: number;
    /** People waiting, if somebody draws them. Leave it out: the job makes up a number. */
    waiting?: number;
  }[];
}

export interface LineVehicle {
  /** The turns the vehicle could start from where it stands now; empty = none. */
  turns(): LineTurn[];
  /** The job takes this turn, or gives it back (null). From here on `at()` answers for its stops. */
  begin(turn: LineTurn | null): void;
  /** The player is at the controls. */
  driven(): boolean;
  /** m/s along the way, never negative. */
  speed(): number;
  /** Metres the front has come along the way of the running turn: the same measure as `s` of the stops. */
  way(): number;
  /** Sideways from the way in metres. A tram on its track: 0. */
  off(): number;
  /** Opens or closes all doors on this side. False = refused: it moves, or the doors are busy. */
  doors(open: boolean, side: 'left' | 'right'): boolean;
  doorState(): 'closed' | 'opening' | 'open' | 'closing';
  /** True while the job forbids pulling away (doors not closed): the vehicle ignores power, brakes still work. */
  hold(on: boolean): void;
  /** Optional: so many people at stop `n` of the turn get in, so many get out. For a side that draws them. */
  exchange?(n: number, inward: number, outward: number): void;
  /** Optional: the job makes for stop `n` now. */
  next?(n: number): void;
  /** Optional: the way to stop `n` where the arrows must not look for one of their own (a bus lane, a track); null = they may. */
  path?(n: number): { x: number; z: number; y?: number | null }[] | null;
  /** Optional: the line it is on already, from here on; null = none, or no stop ahead. */
  onward?(): LineTurn | null;
  /** Optional: after the last stop, the turn that goes back from here. */
  back?(turn: LineTurn): LineTurn | null;
  /** Optional: it stands across the lane at the stop, or the wrong way round. */
  askew?(): boolean;
  /** Optional: it has left its line for good. */
  lost?(): boolean;
  /** Optional: true once after a red light was run. */
  ranRed?(): boolean;
}
```

## What the job decides from it

| Question | Answer |
|---|---|
| "Stands at stop n" | for one second: `speed()` under 3 km/h, `abs(way() - stops[n].s) <= 12` (`<= 15` over 15 m), `off() <= 4`, not `askew()` |
| It stands near, but that does not count | the panel and a line of text say why: "weiter vor, noch 20 m", "näher an den Bordstein", "gerade hinstellen" |
| Stop missed | `way() > stops[n].s + 25` before it counted |
| Doors | by themselves: `hold(true)`, `doors(true)`, about three seconds, `doors(false)`; asked again while refused |
| Late | the moment it counts against `due`; early costs nothing |
| Pay | at every stop, at once; what is paid stays |
| Which way round | at the first stop of a turn it does not matter; later not `askew()` |
| Rough driving | the job measures braking and corners itself from `speed()` and the player's position; hits come from the event `vehicle.crash` |

The job calls everything once per frame at most. Nothing here may throw; a vehicle that is gone
answers `driven() === false`, and the turn ends.

## Who listens to what

- The vehicle side registers itself with `street.jobs.line(mode, vehicle)` (one per mode; registering again replaces it).
  Once `driven()` is true it drives its line on (`onward()`); without one, `turns()` are offered when it has stood for a second.
- A red light run: `ranRed()`, or leave it out. The job only lowers the mood; the police are not its business.
- Traffic vehicles of the same line at the same stops are the traffic's business.
