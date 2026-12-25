// Is the player's car about to reach a cyclist, and which way is out? Plain sums.
import { boxDistance, type Body } from '../traffic/sim';
import { gapBetween } from '../traffic/bodies';
import { inBoxFrame } from '../people/sense';
import { LEAP } from './fall';

/** Up to this speed, metres per second towards each other, a touch is nothing. */
export const WALKING = 1.7;
/** Room he wants between himself and the side of the car. */
const CLEAR = 0.55;
/** Seconds he needs before he is off the saddle. */
const START = 0.12;
const TOUCH = 0.15;

export interface Threat {
  /** Unit vector to the nearer side of the car; the other way is its opposite. */
  dx: number;
  dz: number;
  metres: number;
  otherMetres: number;
}

/** `bike` as a box with its speed. Null while he can stay in the saddle. */
export function threatFrom(car: Body, bike: Body): Threat | null {
  const { ahead, side, fx, fz } = inBoxFrame(car, bike.x, bike.z);
  const [bx, bz] = [-Math.sin(bike.heading) * bike.speed, -Math.cos(bike.heading) * bike.speed];
  const closing = Math.abs(car.speed) - (bx * fx + bz * fz);
  const across = -bx * fz + bz * fx;
  // the bicycle's extent along and across the car's way
  const turn = car.heading - bike.heading;
  const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const long = bike.halfLength * c + bike.halfWidth * s;
  const wide = bike.halfLength * s + bike.halfWidth * c;
  const out = (at: number): Threat => {
    const sign = at >= 0 ? 1 : -1;
    const lane = car.halfWidth + CLEAR;
    return { dx: -fz * sign, dz: fx * sign, metres: Math.max(0.6, lane - Math.abs(at)), otherMetres: lane + Math.abs(at) };
  };
  const fast = Math.hypot(fx * Math.abs(car.speed) - bx, fz * Math.abs(car.speed) - bz);
  if (Math.abs(car.speed) > WALKING && fast > WALKING && gapBetween(car, bike) < TOUCH) return out(side);
  if (Math.abs(car.speed) <= WALKING || closing <= WALKING) return null;
  const gap = ahead - car.halfLength - long;
  if (ahead < 0) return null;
  const t = Math.max(0, gap) / closing;
  const at = side + across * t;
  if (Math.abs(at) > car.halfWidth + wide) return null;
  const o = out(at);
  return t < o.metres / LEAP + START ? o : null;
}

/** The same for somebody on foot beside his bicycle. */
export function comesAt(car: Body, x: number, z: number): Threat | null {
  return threatFrom(car, { x, z, heading: car.heading, halfLength: 0.35, halfWidth: 0.35, speed: 0 });
}

/** No car stands on this place or drives towards it. */
export function quiet(car: Body | null, x: number, z: number): boolean {
  if (!car) return true;
  if (boxDistance(car, x, z) < 0.8) return false;
  if (Math.abs(car.speed) < WALKING) return true;
  const { ahead, side } = inBoxFrame(car, x, z);
  return ahead < 0 || ahead > Math.abs(car.speed) * 2.5 + 3 || Math.abs(side) > car.halfWidth + 1.2;
}
