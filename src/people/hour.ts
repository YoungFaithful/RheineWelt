// The hour the people in the streets go by, on foot and on bicycles: the game's clock, unless somebody
// asked for day or night (a cheat, or a game without the switch `clock`). Rules only, no three.js.
import type { GameEvents } from '../core/events';

const AFTERNOON = 15.5;
const LATE = 23;

export class PeopleHour {
  /** 0 to 24. */
  now = AFTERNOON;
  /** Day or night was asked for: it holds until the clock turns to its next part of the day, as the light does. */
  private asked = false;

  /** For the event `look.preset`. */
  ask({ preset, clock, back }: GameEvents['look.preset']): void {
    this.asked = !clock && !back;
    if (this.asked) this.now = preset === 'night' ? LATE : AFTERNOON;
  }

  /** Every step: the hour on the game's clock, null without one. `hold`: a race runs, nothing changes round its course. */
  follow(hour: number | null, hold: boolean): void {
    if (hour !== null && !this.asked && !hold) this.now = hour;
  }
}
