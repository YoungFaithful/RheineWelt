// What a walker does about others: steps aside for the player, gives way to oncoming people, jumps
// clear of a car. Rules without three.js (tests/unit/people.test.ts).

/** A car or anything else that moves, as an upright box. */
export interface MovingBox {
  x: number;
  z: number;
  /** Height of the road under it, where known: people on a bridge above do not mind it. */
  y?: number;
  /** Radians, 0 = −z, positive left (docs/contracts/runtime.md). */
  heading: number;
  /** m/s along the heading; negative when reversing. */
  speed: number;
  halfWidth: number;
  halfLength: number;
  /** It brakes, rings and swerves for people: they mind it later than a car. */
  bicycle?: boolean;
  /** The motor vehicle the player sits in. */
  mine?: boolean;
}

/** Room a walker needs from his middle to anything. */
export const BODY = 0.3;
/** Seconds ahead at which people notice that a car comes at them. */
const NOTICE = 1.9;
/** The same for a bicycle, and room beside it. */
const BICYCLE = { notice: 0.6, clear: 0.3 };
/** Slower than this a car is only an obstacle to walk round. */
const CREEPS = 1.2;
/** Room beside a passing car that people want. */
const CLEAR = 0.7;

/** A point in the box's own frame: `ahead` along the way it moves (fx, fz), `side` to the right of that, which is (−fz, fx). */
export function inBoxFrame(b: Pick<MovingBox, 'x' | 'z' | 'heading' | 'speed'>, x: number, z: number): { ahead: number; side: number; fx: number; fz: number } {
  const way = b.speed < 0 ? -1 : 1;
  const fx = -Math.sin(b.heading) * way;
  const fz = -Math.cos(b.heading) * way;
  const dx = x - b.x;
  const dz = z - b.z;
  return { ahead: dx * fx + dz * fz, side: -dx * fz + dz * fx, fx, fz };
}

export interface Danger {
  /** Unit vector to jump along; the other way is its opposite. */
  dx: number;
  dz: number;
  /** Metres to go until clear of the car on that side, and on the other. */
  metres: number;
  otherMetres: number;
  /** Seconds until the bumper is there. */
  seconds: number;
}

/** Is this car about to reach the walker, and which way is out? */
export function dangerFrom(b: MovingBox, x: number, z: number): Danger | null {
  const v = Math.abs(b.speed);
  if (v < CREEPS) return null;
  const { ahead, side, fx, fz } = inBoxFrame(b, x, z);
  const gap = ahead - b.halfLength;
  if (gap < -2 * b.halfLength - 0.5 || gap > (b.bicycle ? v * BICYCLE.notice : v * NOTICE + 1.5)) return null;
  const lane = b.halfWidth + (b.bicycle ? BODY + BICYCLE.clear : CLEAR);
  if (Math.abs(side) > lane) return null;
  const s = side >= 0 ? 1 : -1;
  return { dx: -fz * s, dz: fx * s, metres: lane + 0.25 - Math.abs(side), otherMetres: lane + 0.25 + Math.abs(side), seconds: Math.max(0, gap) / v };
}

/** Pushes a point out of a box by the shortest way; null when it is outside already. */
export function outOfBox(b: MovingBox, x: number, z: number, room = BODY): { x: number; z: number } | null {
  const { ahead, side, fx, fz } = inBoxFrame(b, x, z);
  const w = b.halfWidth + room;
  const l = b.halfLength + room;
  if (Math.abs(side) >= w || Math.abs(ahead) >= l) return null;
  let a = ahead;
  let s = side;
  // sideways if at all possible: ahead of a moving car is no way out
  if (w - Math.abs(side) <= (l - Math.abs(ahead)) * (Math.abs(b.speed) > CREEPS ? 4 : 1)) s = side >= 0 ? w : -w;
  else a = ahead >= 0 ? l : -l;
  return { x: b.x + fx * a - fz * s, z: b.z + fz * a + fx * s };
}

/** Slower than this (m/s) a car only pushes somebody. */
const NUDGES = 2;
/** Does this vehicle run into somebody there within the next `dt` seconds? `room` = from his middle to anything. */
export function runsInto(b: MovingBox, x: number, z: number, dt: number, room = BODY): boolean {
  if (Math.abs(b.speed) < NUDGES) return false;
  const { ahead, side } = inBoxFrame(b, x, z);
  return Math.abs(side) < b.halfWidth + room && ahead > -b.halfLength && ahead < b.halfLength + room + Math.abs(b.speed) * dt;
}

export interface Passing {
  /** Distance along my way, metres (positive = in front). */
  ahead: number;
  /** To my right, metres. */
  side: number;
  /** His speed along my way; negative = he comes towards me. */
  along: number;
}

/**
 * How far to shift to the side for somebody in the way: positive to the right, 0 = no need.
 * People keep to the right when they meet head on, otherwise they take the side with more room.
 */
export function stepAside(p: Passing, mySpeed: number, room = 2 * BODY + 0.15): number {
  if (p.ahead < -0.4) return 0;
  const closing = mySpeed - p.along;
  if (closing < 0.05 && p.ahead > 0.9) return 0;
  if (p.ahead > Math.max(1.6, closing * 2.2)) return 0;
  const gap = room - Math.abs(p.side);
  if (gap <= 0) return 0;
  if (Math.abs(p.side) < 0.12) return gap;
  return p.side > 0 ? -gap : gap;
}
