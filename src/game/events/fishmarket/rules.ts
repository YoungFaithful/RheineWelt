// The crier's auction: he praises a bag, throws it to the left or to the right, and one catches it in time with the hand
// of that side. Now and then he only pretends. It gets faster. Pure.
export type Hand = 'left' | 'right';
export type Call = 'caught' | 'fumbled' | 'dropped' | 'fooled' | 'wise';

export interface Throw {
  hand: Hand;
  /** Seconds he praises it, and seconds it flies. */
  calls: number;
  flies: number;
  /** He keeps it in his hand. */
  feint: boolean;
}
export const COUNT = 10;
/** Seconds before or after its arrival: held safely; held just so. */
export const SAFE = 0.14;
export const JUST = 0.27;
/** Seconds one sees what became of it. */
const REST = 0.9;
/** How long he holds a bag back after a feint. */
const TRICK = 0.7;
export const POINTS: Record<Call, number> = { caught: 2, fumbled: 1, dropped: 0, fooled: -1, wise: 1 };

/** The throws of one auction; `random` 0..1. The first two are honest and slow. */
export function plan(random: () => number): Throw[] {
  let feints = 0;
  return Array.from({ length: COUNT }, (_, i) => {
    const feint = i > 1 && feints < 3 && random() < 0.3;
    if (feint) feints++;
    const fast = i / (COUNT - 1);
    return { hand: random() < 0.5 ? 'left' : 'right', calls: 1.9 - 0.7 * fast + random() * 0.8, flies: 1.15 - 0.4 * fast, feint };
  });
}

export class Auction {
  /** Which throw, and what of it: he praises, it flies, one sees what came of it. */
  index = 0;
  phase: 'calls' | 'flies' | 'rest' = 'calls';
  time = 0;
  points = 0;
  caught = 0;
  last: Call | null = null;
  done = false;

  constructor(readonly throws: readonly Throw[]) {}

  get now(): Throw {
    return this.throws[Math.min(this.index, this.throws.length - 1)]!;
  }
  /** 0..1 of the flight; null = nothing in the air. */
  get flight(): number | null {
    return this.phase === 'flies' && !this.now.feint ? Math.min(1.15, this.time / this.now.flies) : null;
  }

  step(dt: number): Call | null {
    if (this.done) return null;
    this.time += dt;
    const { calls, flies, feint } = this.now;
    if (this.phase === 'calls' && this.time >= calls) this.to('flies', this.time - calls);
    else if (this.phase === 'flies' && feint && this.time > TRICK) return this.settle('wise');
    else if (this.phase === 'flies' && !feint && this.time > flies + JUST) return this.settle('dropped');
    else if (this.phase === 'rest' && this.time >= REST) {
      this.index++;
      if (this.index >= this.throws.length) this.done = true;
      else this.to('calls', 0);
    }
    return null;
  }

  /** A hand goes up. While he only talks that means nothing. */
  press(hand: Hand): Call | null {
    if (this.done || this.phase !== 'flies') return null;
    if (this.now.feint) return this.settle('fooled');
    const off = Math.abs(this.time - this.now.flies);
    if (hand !== this.now.hand || off > JUST) return this.settle('dropped');
    return this.settle(off <= SAFE ? 'caught' : 'fumbled');
  }

  private settle(c: Call): Call {
    this.last = c;
    this.points = Math.max(0, this.points + POINTS[c]);
    if (c === 'caught' || c === 'fumbled') this.caught++;
    this.to('rest', 0);
    return c;
  }
  private to(phase: Auction['phase'], time: number): void {
    this.phase = phase;
    this.time = time;
  }
}

/** 0 = the best, … 3. */
export const rank = (points: number): number => (points >= 17 ? 0 : points >= 12 ? 1 : points >= 6 ? 2 : 3);
