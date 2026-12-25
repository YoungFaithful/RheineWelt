// The player's vehicles as others see them who drive and walk about: traffic, cyclists, people.
import { spanOf } from './solids';
import { REAR } from './truck';

export interface SolidBox {
  x: number;
  y: number;
  z: number;
  heading: number;
  halfLength: number;
  halfWidth: number;
  speed: number;
}
interface Driven {
  position(): { x: number; y: number; z: number };
  heading(): number;
  forwardSpeed(): number;
  frame: { half: { x: number; z: number } };
  profile?: { id: string };
  /** Of the jointed bus: its rear part, from the ground below its axle. */
  rearPoses?(): { curr: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number } };
}
/** A vehicle of the player as boxes with heading and speed, as long and wide as it is solid: one, or two for the jointed bus. */
export const boxesOf = (car: Driven): SolidBox[] => {
  const p = car.position();
  const [heading, speed] = [car.heading(), car.forwardSpeed()];
  const { half } = car.frame;
  const { halfWidth, halfLength, back } = (car.profile && spanOf(car.profile.id)) ?? { halfWidth: half.x, halfLength: half.z, back: 0 };
  const front: SolidBox = { x: p.x + Math.sin(heading) * back, y: p.y, z: p.z + Math.cos(heading) * back, heading, halfLength, halfWidth, speed };
  const r = car.rearPoses?.().curr;
  if (!r) return [front];
  const turn = Math.atan2(2 * (r.qx * r.qz + r.qw * r.qy), 1 - 2 * (r.qx * r.qx + r.qy * r.qy));
  return [front, { x: r.x + Math.sin(turn) * REAR.centre.z, y: r.y, z: r.z + Math.cos(turn) * REAR.centre.z, heading: turn, halfLength: REAR.half.z, halfWidth: REAR.half.x, speed }];
};
