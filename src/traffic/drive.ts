// How one vehicle keeps its distance and its speed. Plain sums, no state.

/** Metres kept to what stands ahead. */
export const STANDSTILL = 2.6;
const HEADWAY = 1.3; // seconds
/** What a relaxed driver uses, and what the brakes give, m/s². */
export const BRAKE = 2.4;
export const HARD = 8.5;

export interface Ahead {
  /** Metres from the front bumper; Infinity = nothing. */
  gap: number;
  /** How fast it goes the same way, m/s; negative = comes nearer. */
  speed: number;
}
export const FREE: Readonly<Ahead> = { gap: Infinity, speed: 0 };

/** Acceleration for the distance and speed difference to what is ahead ("intelligent driver model"), never more than the brakes give. */
export function accelerate(v: number, wish: number, ahead: Ahead, pull: number, standstill = STANDSTILL): number {
  const free = v <= wish ? pull * (1 - (v / Math.max(wish, 0.1)) ** 4) : -Math.min(BRAKE, (v - wish) * 1.5);
  if (ahead.gap === Infinity) return free;
  const closing = v - ahead.speed;
  const want = standstill + Math.max(0, v * HEADWAY + (v * closing) / (2 * Math.sqrt(pull * BRAKE)));
  let a = Math.min(free, pull * (1 - (want / Math.max(ahead.gap, 0.05)) ** 2));
  // what it really takes to stand still in time, when the comfortable way is not enough
  if (closing > 0) {
    const need = (closing * closing) / (2 * Math.max(0.05, ahead.gap - standstill * 0.6));
    if (need > BRAKE) a = Math.min(a, -need * 1.15);
  }
  return Math.max(-HARD, a);
}

/** Fastest speed now from which one still comes down to `later` within `metres` without braking hard. */
export const slowFor = (later: number, metres: number): number => Math.sqrt(later * later + 2 * 1.7 * Math.max(0, metres));

export interface AtJunction {
  id: number;
  /** Direction on the way in. */
  ux: number;
  uz: number;
  rank: number;
  /** Radians, positive = right. */
  turn: number;
  /** Seconds until there; 0 = at the line. */
  eta: number;
  inside: boolean;
  /** Seconds this one has been waiting here. */
  waited: number;
}

/** Seconds between two who cross each other's way. */
const TIME_GAP = 4.5;
/** All wait for each other: after this long the one who has waited longest goes. */
const PATIENCE = 4;

/** Must `a` wait for `b`, whose way crosses his? Main road first, then right before left, and who turns left lets the other side pass. */
export function mustWait(a: AtJunction, b: AtJunction): boolean {
  if (a.inside) return false;
  if (b.inside) return true;
  if (b.eta > TIME_GAP + a.eta) return false;
  if (a.waited > PATIENCE && b.waited > 1) return a.waited < b.waited || (a.waited === b.waited && a.id > b.id);
  if (a.rank !== b.rank) return b.rank > a.rank;
  if (a.ux * b.ux + a.uz * b.uz < -0.7) return a.turn < -0.35 && b.turn >= -0.35;
  // b's direction of travel seen from a: he comes from the right when he drives to the left
  const side = a.uz * b.ux - a.ux * b.uz;
  if (Math.abs(side) < 0.2) return a.id > b.id;
  return side > 0;
}
