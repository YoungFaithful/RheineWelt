// The clock and the calendar of the free-roam game: a short day, then mostly evening and night.
// One round takes half an hour of play and is one day of the calendar: from two in the afternoon to two the next day.
// How long day and dusk last on the town's clocks follows the sun of that date. Numbers only: who listens changes the light.
//
//   clock.date()   { day, month, year, hour, minute } on the town's clocks, e.g. 25.12.2005, 14:00
//   clock.hours()  hours since midnight before the first day (the weather runs on them)
//   clock.sun()    where the light of this moment comes from
//   clock.goTo()   another day of the calendar: `shift` moves the days, the seconds of play only go on
import { dateOfDay, dayNumber, sunAt, sunPasses } from '../../world/sun';

export type Hour = 'day' | 'dusk' | 'night';

/** The round, from the start of a game on: five minutes of day, then the evening comes. Minutes of play each. */
export const ROUND: readonly { hour: Hour; minutes: number }[] = [
  { hour: 'day', minutes: 5 }, // a new player learns the keys in the light
  { hour: 'dusk', minutes: 4 },
  { hour: 'night', minutes: 13 },
  { hour: 'dusk', minutes: 3 },
  { hour: 'day', minutes: 5 },
];

/** A new game begins here: Christmas Day, in the early afternoon. */
export const FIRST = { year: 2005, month: 12, day: 25, hour: 14 };
/** Heights of the sun at which the light turns: lamps on a little after sunset, night when the blue is gone. */
const LAMPS_DEG = -1.5;
const DARK_DEG = -7;

export interface GameDate {
  day: number;
  month: number;
  year: number;
  hour: number;
  minute: number;
}

const TOTAL = ROUND.reduce((sum, r) => sum + r.minutes * 60, 0);

/** The hour at so many seconds of play, and the seconds until the next one. */
export function hourAt(seconds: number): { hour: Hour; index: number; left: number } {
  let t = ((seconds % TOTAL) + TOTAL) % TOTAL;
  for (const [index, r] of ROUND.entries()) {
    if (t < r.minutes * 60) return { hour: r.hour, index, left: r.minutes * 60 - t };
    t -= r.minutes * 60;
  }
  return { hour: ROUND[0]!.hour, index: 0, left: ROUND[0]!.minutes * 60 };
}

const FIRST_DAY = dayNumber(FIRST.year, FIRST.month, FIRST.day);

/** Hours since midnight of a round's own day (a day number) at which its parts begin, and its end. */
function turns(today: number): number[] {
  const next = today + 1;
  return [FIRST.hour, sunPasses(today, LAMPS_DEG).evening, sunPasses(today, DARK_DEG).evening, 24 + sunPasses(next, DARK_DEG).morning, 24 + sunPasses(next, LAMPS_DEG).morning, 24 + FIRST.hour];
}

export class Clock {
  /** Seconds of play; saved with the game. */
  seconds = 0;
  /** Whole days the calendar was moved by choosing a date; saved with the game. */
  shift = 0;
  /** How fast the clock goes: 1 = as always, less while the player is at an event (src/game/calendar/), 0 = it waits. Not saved. */
  rate = 1;
  private told = -1;
  private table: { today: number; turns: number[] } | null = null;

  /** The day number of the first day, as the calendar stands now. */
  get first(): number {
    return FIRST_DAY + this.shift;
  }

  /** Hours since midnight before the first day. */
  hours(seconds = this.seconds): number {
    const round = Math.floor(seconds / TOTAL);
    const today = this.first + round;
    if (this.table?.today !== today) this.table = { today, turns: turns(today) };
    const { index, left } = hourAt(seconds);
    const [from, to] = [this.table.turns[index]!, this.table.turns[index + 1]!];
    return round * 24 + to - ((to - from) * left) / (ROUND[index]!.minutes * 60);
  }

  date(): GameDate {
    const minutes = Math.floor(this.hours() * 60 + 1e-6);
    const { year, month, day } = dateOfDay(this.first + Math.floor(minutes / 1440));
    return { day, month, year, hour: Math.floor(minutes / 60) % 24, minute: minutes % 60 };
  }

  /** The sun of this moment. */
  sun(hours = this.hours()): { bearing: number; elevation: number } {
    return sunAt(this.first + Math.floor(hours / 24), ((hours % 24) + 24) % 24);
  }

  /** The seconds of play at which the clock shows these hours (as `hours()` counts them); they only rise with each other, not evenly. */
  secondsFor(hours: number): number {
    let [low, high] = [this.seconds, this.seconds + TOTAL];
    while (this.hours(low) > hours && low > 0) low = Math.max(0, low - TOTAL);
    while (this.hours(high) < hours) high += TOTAL;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (this.hours(mid) < hours) low = mid;
      else high = mid;
    }
    return high;
  }

  /**
   * Goes to a day (its number) at an hour of it. The seconds of play go on by less than two rounds and never back, so whatever
   * counts days of play (a shift, a night) counts on as if nothing had happened.
   */
  goTo(day: number, hour: number): void {
    const early = hour < FIRST.hour; // that part of a day belongs to the round that began the day before
    for (let round = Math.floor(this.seconds / TOTAL); ; round++) {
      this.shift = day - FIRST_DAY - round - (early ? 1 : 0);
      const at = this.secondsFor((round + (early ? 1 : 0)) * 24 + hour);
      if (at < this.seconds - 0.5) continue;
      this.seconds = Math.max(at, this.seconds);
      this.told = -1; // who goes by day and night is told anew
      return;
    }
  }

  /** One step. Returns the hour when it has just changed (also the first time), else null. `hold`: a race runs — whoever goes by day and night (people, traffic) does not change in the middle of it; the light runs on. */
  update(dt: number, hold: boolean): Hour | null {
    this.seconds += dt * this.rate;
    const now = hourAt(this.seconds);
    const stamp = Math.floor(this.seconds / TOTAL) * ROUND.length + now.index;
    if (stamp === this.told || (hold && this.told !== -1)) return null;
    this.told = stamp;
    return now.hour;
  }
}
