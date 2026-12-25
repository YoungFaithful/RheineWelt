// Klingelstreich: ring, run, do not be seen. The rules, pure: who comes when, what he sees, the streak and what it
// brings, and what a house remembers. Nobody is hurt; the worst is a telling-off, a short run, a call to the police.

import places from '@region/content/streich/places.json';

export type Random = () => number;
/** One bell, or every bell of the panel at once. */
export type How = 'one' | 'all';
/** A house with one bell, or a block with a panel. */
export type HomeKind = 'house' | 'flats';

export const STREICH = {
  /** Metres within which somebody at the door knows whose finger it was; at night less. */
  reach: 22,
  reachNight: 17,
  /** So near he is noticed wherever the resident looks. */
  touch: 3,
  /** Half of what a resident takes in at one look, and how far he turns his head to each side, radians. */
  half: 1.1,
  sweep: 1.15,
  /** Seconds somebody looks about at the door, and seconds in view that give one away. */
  look: 4,
  notice: 0.45,
  /** Seconds the streak lives without the next bell. */
  window: 75,
  mostFold: 5,
  points: 10,
  /** Cents of the bet per fold. */
  cents: 200,
  /** Whoever stays this near unseen gets half as much again. */
  cheek: 10,
  /** Answers until the bell is switched off, and seconds until the house forgets. */
  answers: 4,
  forget: 300,
  /** Somebody has a dog. */
  dog: 0.22,
  chase: { speed: 4.6, seconds: 6.5, metres: 26, grab: 1.25 },
} as const;

/** Chance that somebody is in, by the hour of the day; even in between. */
const HOME: readonly (readonly [hour: number, chance: number])[] = [[0, 1], [6, 0.95], [8, 0.7], [10, 0.6], [15, 0.6], [17, 0.8], [19, 0.92], [22, 1], [24, 1]];
export function homeAt(hour: number): number {
  const i = Math.max(1, HOME.findIndex(([h]) => h >= hour));
  const [[h0, c0], [h1, c1]] = [HOME[i - 1]!, HOME[i]!];
  return c0 + ((c1 - c0) * (hour - h0)) / (h1 - h0);
}

/** What comes of a ring. `off`: the bell is dead. `nobody`: they are out. */
export interface Answer {
  who: 'off' | 'nobody' | 'door' | 'window';
  /** Seconds until something happens. */
  delay: number;
  /** They stood behind the door already. */
  waiting: boolean;
  /** How many times they have been up for him, this one included. */
  nth: number;
}

export interface Prize {
  streak: number;
  fold: number;
  points: number;
  cents: number;
  /** A new longest streak. */
  record: boolean;
}

export interface Bonus {
  how: How;
  night: boolean;
  /** Metres to the door at the nearest while they looked. */
  near: number;
  waiting: boolean;
}

export class Streak {
  streak = 0;
  /** Points of the running streak, and the most a streak ever brought. */
  points = 0;
  best = 0;
  bestPoints = 0;
  /** Seconds until it goes to sleep. */
  left = 0;
  private houses = new Map<string, { answers: number; left: number }>();
  private last = '';

  ring(house: string, how: How, o: { hour: number; night: boolean; dog: boolean; kind: HomeKind }, random: Random): Answer {
    const h = this.houses.get(house) ?? { answers: 0, left: 0 };
    if (h.answers >= STREICH.answers) return { who: 'off', delay: 0.2, waiting: false, nth: h.answers };
    // the same bell again: they have not even sat down. From the third time on they do not sit down at all
    const waiting = h.answers > 0 && (this.last === house || h.answers >= 2);
    this.last = house;
    if (this.streak) this.left = STREICH.window;
    if (how === 'one' && !waiting && random() > homeAt(o.hour)) return { who: 'nobody', delay: 4.5, waiting: false, nth: h.answers };
    this.houses.set(house, { answers: h.answers + 1, left: STREICH.forget });
    const window = !waiting && random() < (o.night ? 0.5 : o.kind === 'flats' ? 0.35 : 0.12);
    const delay = waiting ? 0.5 : how === 'all' ? 1.6 + random() : 2.4 + 2 * random() + (o.night ? 1 : 0) - (o.dog ? 0.6 : 0);
    return { who: window && how === 'one' ? 'window' : 'door', delay, waiting, nth: h.answers + 1 };
  }

  /** They looked and saw nobody. */
  away(b: Bonus): Prize {
    this.streak++;
    this.left = STREICH.window;
    const fold = Math.min(STREICH.mostFold, this.streak);
    const factor = (b.how === 'all' ? 2 : 1) * (b.waiting ? 2 : 1) * (1 + (b.night ? 0.5 : 0) + (b.near < STREICH.cheek ? 0.5 : 0));
    const points = Math.round(STREICH.points * fold * factor);
    this.points += points;
    const record = this.streak > this.best;
    this.best = Math.max(this.best, this.streak);
    this.bestPoints = Math.max(this.bestPoints, this.points);
    return { streak: this.streak, fold, points, cents: Math.round((STREICH.cents * fold * factor) / 50) * 50, record };
  }

  /** Seen, or too slow. Returns the streak that is gone. */
  over(): number {
    const was = this.streak;
    this.streak = this.points = this.left = 0;
    return was;
  }

  /** `hold`: somebody is on his way to a door, the clock waits. True when the streak has just gone to sleep. */
  update(dt: number, hold: boolean): boolean {
    for (const [id, h] of this.houses) if ((h.left -= dt) <= 0) this.houses.delete(id);
    if (!this.streak || hold || (this.left -= dt) > 0) return false;
    this.over();
    return true;
  }

  save(): { best: number; bestPoints: number } {
    return { best: this.best, bestPoints: this.bestPoints };
  }

  restore(raw: unknown): void {
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    this.over();
    this.houses.clear();
    this.last = '';
    [this.best, this.bestPoints] = [n(s.best), n(s.bestPoints)];
  }
}

/** Where somebody looks, `t` seconds after he came out: ahead, then to one side, then to the other. Radians beside "straight out of the door". */
export function gaze(t: number, side: 1 | -1): number {
  if (t < 0.9) return 0;
  return (t < 2.3 ? side : -side) * STREICH.sweep;
}

/** What a pair of eyes has of him. `off`: radians beside straight out of the door; `clear`: nothing in between. */
export interface Glimpse {
  distance: number;
  off: number;
  clear: boolean;
}

const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export function noticed(g: Glimpse, look: number, night: boolean): boolean {
  if (!g.clear || g.distance > (night ? STREICH.reachNight : STREICH.reach)) return false;
  return g.distance < STREICH.touch || Math.abs(turn(g.off - look)) < STREICH.half;
}

/** One ring, from the finger on the bell until the door is shut or he has been seen. */
export class Look {
  phase: 'coming' | 'looking' | 'seen' | 'unseen' = 'coming';
  /** Seconds in the phase. */
  t = 0;
  near = Infinity;
  private inView = 0;

  constructor(
    private delay: number,
    readonly side: 1 | -1,
  ) {}

  /** `eyes`: asked only while somebody looks. The first pair is the one at the door, the others stand at windows and turn no head. Returns the phase that has just begun. */
  step(dt: number, night: boolean, eyes: () => readonly Glimpse[]): Look['phase'] | null {
    this.t += dt;
    if (this.phase === 'coming') return this.t < this.delay ? null : this.go('looking');
    if (this.phase !== 'looking') return null;
    const all = eyes();
    this.near = Math.min(this.near, all[0]?.distance ?? Infinity);
    const seen = all.some((g, i) => noticed(g, i ? 0 : gaze(this.t, this.side), night));
    this.inView = seen ? this.inView + dt : Math.max(0, this.inView - dt);
    if (this.inView >= STREICH.notice) return this.go('seen');
    return this.t >= STREICH.look ? this.go('unseen') : null;
  }

  private go(phase: Look['phase']): Look['phase'] {
    this.phase = phase;
    this.t = 0;
    return phase;
  }
}

/** What somebody does who has seen him. Whoever just stands there gets a talking-to and nothing else. */
export function temper(o: { stood: boolean; night: boolean; nth: number; how: How; atDoor: boolean }, random: Random): 'scold' | 'chase' | 'police' {
  if (o.stood) return 'scold';
  const cross = (o.night ? 0.12 : 0) + (o.how === 'all' ? 0.1 : 0) + 0.12 * (o.nth - 1);
  const r = random();
  if (r < 0.1 + cross) return 'police';
  return o.atDoor && r < 0.45 + 2 * cross ? 'chase' : 'scold';
}

/** The friend's bet: so many in one streak in one street (`content/streich/places.json` of the region; his words are in its `phone.json`). */
export const DARE: { readonly sms: string; readonly street: string; readonly count: number; readonly cents: number } = places.dare;

export class Dare {
  done = false;
  count = 0;

  /** One more that worked. True when that wins the bet. */
  away(street: string | null, on: boolean): boolean {
    if (!on || this.done || street !== DARE.street) return false;
    return (this.done = ++this.count >= DARE.count);
  }

  lost(): void {
    if (!this.done) this.count = 0;
  }
}
