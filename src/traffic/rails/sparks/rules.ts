// When the current of a tram sparks at the wire. Pure: numbers in, a chance out. With reasons in docs/dev/tram-wires.md.
import type { Part } from '../../stock/parts';
import { COLLECTOR, LENGTH } from '../../stock/parts';
import type { RailPath } from '../path';

/** Sparks per second in full rain: on the way, more in a curve and on starting, and while the collector crosses a joint or the wire of another track. */
export const OFTEN = { going: 0.02, curve: 0.14, starting: 0.3, joint: 1.6 } as const;
/** Metres each side of a joint that count as crossing it. */
const AT_JOINT = 1.2;
/** A curve of this radius counts in full, metres; wider ones less. */
const TIGHT = 60;
/** Slower than this and gathering speed, m/s: the motors draw the most. */
const STARTS = 6;

export interface Contact {
  /** Speed, m/s, and its change, m/s². */
  v: number;
  a: number;
  /** One over the radius of the track there. */
  curve: number;
  /** Metres to the nearest joint or crossing. */
  joint: number;
}

/** Sparks per second of one collector; `rain` 0 … 1 is what falls now, not what lies on the road. */
export function rateOf({ v, a, curve, joint }: Contact, rain: number): number {
  if (rain <= 0.02 || (v < 0.3 && a <= 0.05)) return 0;
  const wet = Math.min(1, 0.35 + rain);
  return wet * (OFTEN.going + OFTEN.curve * Math.min(1, curve * TIGHT) + (a > 0.25 && v < STARTS ? OFTEN.starting : 0) + (joint < AT_JOINT ? OFTEN.joint : 0));
}

/** Seconds one lasts, and how bright it is at each moment: up at once, a dip, a second weaker strike. Never longer than a few pictures. */
export const LASTS = [0.07, 0.17] as const;
export function strengthAt(t: number, lasts: number, seed: number): number {
  if (t < 0 || t >= lasts) return 0;
  const f = t / lasts;
  const second = 0.45 + 0.25 * seed;
  const first = Math.max(0, 1 - f / 0.4);
  const again = f > second ? 0.75 * (1 - (f - second) / (1 - second)) : 0;
  return Math.max(first, again, 0.12 * (1 - f));
}

/** Metres from the front of a train back to each of its collectors, and the body that carries it. */
export function collectorsOf(parts: readonly Pick<Part, 'id'>[]): { body: number; back: number }[] {
  let u = 0;
  return parts.flatMap(({ id }, body) => {
    const back = u + LENGTH[id] / 2 + (COLLECTOR[id] ?? 0);
    u += LENGTH[id];
    return COLLECTOR[id] === undefined ? [] : [{ body, back }];
  });
}

/** Metres from a place on a track to the nearest place where another track joins or crosses it. */
export function toJoint(shared: readonly { from: number; to: number }[], s: number): number {
  let least = Infinity;
  for (const q of shared) least = Math.min(least, Math.abs(q.from + 3 - s), Math.abs(q.to - 3 - s));
  return least;
}

export type Shared = (path: RailPath) => readonly { from: number; to: number }[];
