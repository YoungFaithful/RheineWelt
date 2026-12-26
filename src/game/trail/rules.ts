// What a ride down the trail is worth, without a picture and without physics: jumps, falls, chain, time, the table of the
// best. Tests: tests/unit/trail.test.ts.
export const RULES = {
  /** Points for a second in the air. */
  second: 100,
  /** A hop over a root is none: a jump lasts at least this long, seconds. */
  least: 0.25,
  /** Times the points for a landing that was square to the ground. */
  clean: 1.5,
  /** Every jump of a chain adds this much to the multiplier, up to `most`. */
  chain: 0.25,
  most: 3,
  /** m/s below which a chain ends: he has stopped. */
  stopped: 1.5,
  /** Radians that nose or bars are out: up to the first it is a clean landing, beyond the second a fall. */
  pitch: { clean: 0.24, fall: 0.85 },
  yaw: { clean: 0.2, fall: 0.7 },
  /** Points for each second faster than `par` seconds. */
  par: 75,
  perSecond: 20,
} as const;

export type Verdict = 'clean' | 'rough' | 'fall';

/** `pitch`: radians the nose is higher than the ground runs; `yaw`: radians it points away from where he flies. */
export function landing(pitch: number, yaw: number): Verdict {
  const [p, y] = [Math.abs(pitch), Math.abs(yaw)];
  if (p > RULES.pitch.fall || y > RULES.yaw.fall) return 'fall';
  return p < RULES.pitch.clean && y < RULES.yaw.clean ? 'clean' : 'rough';
}

export interface Scored {
  seconds: number;
  verdict: Verdict;
  factor: number;
  points: number;
}

/** One ride: from the start to the finish. */
export class Tally {
  points = 0;
  air = 0;
  jumps = 0;
  clean = 0;
  falls = 0;
  /** Jumps since the last fall or stop. */
  chain = 0;
  longest = 0;
  time = 0;

  /** What the next jump is multiplied with. */
  get factor(): number {
    return Math.min(RULES.most, 1 + this.chain * RULES.chain);
  }

  /** What the jump would bring so far, for the number that runs while he flies. */
  running(seconds: number): number {
    return Math.round(seconds * RULES.second * this.factor);
  }

  step(dt: number, speed: number): void {
    this.time += dt;
    if (speed < RULES.stopped) this.chain = 0;
  }

  /** Null for a hop that is no jump. */
  land(seconds: number, verdict: Verdict): Scored | null {
    if (verdict === 'fall') {
      this.fall();
      return { seconds, verdict, factor: 0, points: 0 };
    }
    if (seconds < RULES.least) return null;
    const { factor } = this;
    const points = Math.round(seconds * RULES.second * factor * (verdict === 'clean' ? RULES.clean : 1));
    this.points += points;
    this.air += seconds;
    this.jumps++;
    this.chain++;
    if (verdict === 'clean') this.clean++;
    this.longest = Math.max(this.longest, seconds);
    return { seconds, verdict, factor, points };
  }

  fall(): void {
    this.falls++;
    this.chain = 0;
  }

  get bonus(): number {
    return Math.max(0, Math.round((RULES.par - this.time) * RULES.perSecond));
  }

  get total(): number {
    return this.points + this.bonus;
  }
}

export interface Entry {
  name: string;
  points: number;
  /** Seconds. */
  time: number;
  mine?: boolean;
}

/** Own rides that are kept. */
const KEPT = 5;

/** The table, the best first; at the same points the faster one. */
export const table = (locals: readonly Entry[], own: readonly { points: number; time: number }[], me: string): Entry[] =>
  [...locals, ...own.map((o) => ({ ...o, name: me, mine: true }))].sort((a, b) => b.points - a.points || a.time - b.time);

export function keep(own: readonly { points: number; time: number }[], ride: { points: number; time: number }): { points: number; time: number }[] {
  return [...own, ride].sort((a, b) => b.points - a.points || a.time - b.time).slice(0, KEPT);
}

/** What a save holds, or nothing where it does not make sense. */
export function readOwn(raw: unknown): { points: number; time: number }[] {
  const list = (raw as { own?: unknown } | null)?.own;
  if (!Array.isArray(list)) return [];
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  return list.filter((o: { points?: unknown; time?: unknown } | null) => ok(o?.points) && ok(o?.time)).map((o) => ({ points: o.points, time: o.time })).slice(0, KEPT);
}

/** 61.24 → "1:01,2" */
export function clock(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')},${tenths % 10}`;
}
