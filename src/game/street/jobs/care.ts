// How a load takes the ride: a box of pizza, a fare, a patient, a bus full of people. One bar from 1 to 0,
// fed with what the vehicle does; each kind of job says how much it minds what. Pure.

export interface Ride {
  /** m/s over ground. */
  speed: number;
  heading: number;
  /** No wheel on the ground. */
  air: boolean;
  /** The hardest blow since the last step, m/s of speed lost; 0 = none. */
  hit: number;
}

/** Each: what is free, and the share of the bar that goes per unit (and second) above it. */
export interface CareRule {
  /** Per m/s of a blow. */
  hit: { free: number; per: number };
  /** Per second in the air, counted when it lands. */
  landing: { free: number; per: number };
  /** Per m/s² and second of braking. */
  brake: { free: number; per: number };
  /** Per m/s² and second of cornering. */
  corner: { free: number; per: number };
  /** Per second, whatever one does. */
  time: number;
}

export type Rough = 'hit' | 'landing' | 'brake' | 'corner';

/** Seconds over which speed and turn are evened out: a single uneven step is no jolt. */
const EVEN = 0.12;
/** After a blow the lost speed is not counted a second time as braking. */
const SETTLE = 0.6;
/** No vehicle turns or slows like this: it was put somewhere else. */
const MOVED = 60;

export class Care {
  value = 1;
  /** What cost most in this step, for the words on the screen. */
  rough: Rough | null = null;
  private last: Ride | null = null;
  private pull = 0;
  private turn = 0;
  private flown = 0;
  private settle = 0;

  constructor(readonly rule: CareRule) {}

  /** Returns what this step has cost. */
  update(dt: number, ride: Ride): number {
    const { rule } = this;
    const was = this.last;
    this.last = { ...ride };
    this.rough = null;
    this.settle -= dt;
    if (!was || dt <= 0) return 0;
    const cost: Record<Rough, number> = { hit: 0, landing: 0, brake: 0, corner: 0 };
    if (ride.hit > rule.hit.free) {
      cost.hit = (ride.hit - rule.hit.free) * rule.hit.per;
      this.settle = SETTLE;
    }
    if (ride.air) this.flown += dt;
    else if (this.flown > 0) {
      cost.landing = Math.max(0, this.flown - rule.landing.free) * rule.landing.per;
      this.flown = 0;
    }
    const slower = (was.speed - ride.speed) / dt;
    const around = Math.abs(Math.atan2(Math.sin(ride.heading - was.heading), Math.cos(ride.heading - was.heading)) / dt) * ride.speed;
    const k = Math.min(1, dt / EVEN);
    const quiet = this.settle > 0 || ride.air || Math.abs(slower) > MOVED || around > MOVED;
    this.pull += ((quiet ? 0 : slower) - this.pull) * k;
    this.turn += ((quiet ? 0 : around) - this.turn) * k;
    if (!quiet) {
      cost.brake = Math.max(0, this.pull - rule.brake.free) * rule.brake.per * dt;
      cost.corner = Math.max(0, this.turn - rule.corner.free) * rule.corner.per * dt;
    }
    let sum = rule.time * dt;
    let most = 0;
    for (const what of Object.keys(cost) as Rough[]) {
      sum += cost[what];
      if (cost[what] > most) [most, this.rough] = [cost[what], what];
    }
    const before = this.value;
    this.value = Math.max(0, before - sum);
    return before - this.value;
  }
}
