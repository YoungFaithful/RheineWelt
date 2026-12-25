// What every kind of job has in common while it runs. The rules of a kind are a `Work`; the host (index.ts)
// draws it, leads to its goal, pays, and shows the plate at the end. Pure, so that a test can play one.
import type { ArcadeState } from '../../../core/events';
import type { JobHook } from '../../../core/types';
import type { Ride } from './care';

export interface Me extends Ride {
  x: number;
  z: number;
  /** In or on a vehicle. */
  riding: boolean;
}

/** Where to go next. */
export interface Goal {
  x: number;
  z: number;
  radius: number;
}

/** `heading`: the way a car stands beside him; he is on its right. */
export interface Waiting {
  x: number;
  z: number;
  heading: number;
}

export interface End {
  /** Stands large on the plate: one or two words. */
  title: string;
  text: string;
  /** What was done, in order: one line each, with its number. */
  lines: string[];
  won: boolean;
  /** Seconds, for the best time; null = this round has none. */
  time: number | null;
  /** Instead of a time: a result where more is better. */
  points?: number;
  /** No plate: it has said its piece. */
  quiet?: boolean;
}

/** What a running job asks of the host at once. */
export interface Out {
  /** Cents in the hand. */
  pay(cents: number, label: string): void;
  say(text: string, seconds?: number): void;
  /** One sound of the pack, once (family name in public/audio). */
  sound?(name: string, gain?: number): void;
  /** What the police know of this job. Who sets it takes it back in `dispose` (null), and nobody else does. */
  police?(job: JobHook | null): void;
}

export interface Work {
  readonly name: string;
  readonly rule: string;
  goal(): Goal | null;
  /** Set once it is over. */
  readonly end: End | null;
  /** Cents earned so far. */
  readonly earned: number;
  update(dt: number, me: Me): void;
  /** Ends it early: given up, or stopped by the police. */
  quit(why: string): void;
  /** What the interact key does now, instead of getting out. */
  action?(): { hint: string; run: () => void } | null;
  /** The arrows lead there first; null = to the goal. */
  lead?(): Goal | null;
  /** The way to the goal, where it is given and not looked for: that of a line; null = look for one. */
  trail?(): readonly { x: number; z: number; y?: number | null }[] | null;
  /** Stopped by the police; without it: `quit`. */
  caught?(): void;
  /** Called once when it is over, for whatever reason: what it put into the world goes. */
  dispose?(): void;
  /** Somebody stands there and waves until he is fetched. */
  waiting?(): Waiting | null;
  /** The stop where a few people wait: they stand beside it until it names another one. */
  crowd?(): Partial<Waiting> & { x: number; z: number } | null;
  board(): { bars: ArcadeState['bars']; note: string };
}

export const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Slower than this one stands at a mark, m/s (10 km/h). */
export const STOPPED = 10 / 3.6;
/** So far beyond the drawn ring still counts. */
export const EDGE = 1.5;

export const standsAt = (me: Me, g: Goal): boolean => me.speed < STOPPED && Math.hypot(me.x - g.x, me.z - g.z) < g.radius + EDGE;

/** Better than what is kept? Seconds: fewer; points: more. */
export const beats = (end: Pick<End, 'time' | 'points'>, old: number | undefined): boolean =>
  end.points !== undefined ? old === undefined || end.points > old : end.time !== null && (old === undefined || end.time < old);
