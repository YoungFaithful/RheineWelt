// The calendar: which day it is, which season, and which events of the town are on (docs/contracts/calendar.md).
// The time of day stays with the clock of the free-roam game (src/game/street/clock.ts); the calendar moves its days.
import type * as THREE from 'three';
import type { GameDate } from '../street/clock';
import type { Day, Season } from './dates';
import type { DatedSky } from '../../world/weather/forecast';
import type { Dated } from './events';

export type { Dated, Day, Season };

/** One evening, morning or afternoon of an event. The same object for as long as it lasts; its numbers go on. */
export interface EventRun {
  readonly event: Dated;
  /** The day it belongs to (the day it began, also after midnight). */
  readonly day: Day;
  /** Hours since that day's midnight; past 24 after midnight. */
  hour: number;
  phase: 'before' | 'on' | 'after';
  /** 0 when it opens, 1 when it closes; 0 before, 1 after. */
  share: number;
  /** The player is within `event.radius` of its place. */
  here: boolean;
}

/** What shows an event. Made once while the game loads, only where its switch is on (src/game/events/index.ts). */
export interface EventPart {
  /** The event is set up. After a jump to its day, or a save loaded in the middle of it, this comes at any phase: look at `run`. */
  begin(run: EventRun): void;
  /** Once per picture between `begin` and `end`. `dt` in seconds of play. */
  update?(dt: number, run: EventRun): void;
  /** Right before the picture is drawn, also while the game stands still: the camera is where the picture is taken from. For what depends on who is in view. */
  draw?(): void;
  /** Like `draw`, but also outside its days and while time stands (`dt` = 0 then). What it returns is called after the picture. */
  picture?(dt: number, camera: THREE.PerspectiveCamera): (() => void) | void;
  /** It is taken down, or the player went to another day. Everything it put into the world is gone after this. */
  end(): void;
}

export interface Calendar {
  /** Day, month, year, hour, minute. */
  date(): GameDate;
  today(): Day;
  /** The one source of the season for every part. */
  season(): Season;
  /** Every event that can be shown now: its part is there and switched on. In order of their next day. */
  events(): readonly (Dated & { next: Day })[];
  /** It runs now, at whatever phase (`before` and `after` = set up, but not open); null = nothing of it is in the world. */
  run(id: string): EventRun | null;
  /** It is on at this moment, between its hours. */
  isOn(id: string): boolean;
  /** Today is one of its days, whatever the hour. */
  isToday(id: string): boolean;
  /** The weather that the events of a day ask for, for the weather part: `n` days after the clock's first day. Null = as it comes. */
  sky(n: number): DatedSky | null;
  /** Goes to a day; the time of day stays unless `hour` is given. Null = done, otherwise why not, in German. */
  goTo(day: Day, hour?: number): string | null;
  /** Goes to the next day ahead that looks like this season (SEASON_DAY), never back. */
  goToSeason(season: Season): string | null;
  /** Goes to the event's next day, shortly before it opens, and sets the way-point there. The clock waits until the player has arrived. */
  visit(id: string): string | null;
  /** Opens the list that offers the jump ("Zu diesem Tag springen"). For a poster, a sign, a mark. False = not now, or the event cannot be shown. */
  offer(id: string): boolean;
  /** Once per picture, when the camera has its place (src/main.ts). */
  draw(): void;
  /** For src/game/events/index.ts and tests: a part takes over all events with `part` = this name. Returns the way to take it off. */
  register(part: string, shows: EventPart): () => void;
}
