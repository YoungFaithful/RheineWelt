// A rival and the player's car touch like two cars of about the same weight: who takes how much of the blow. Pure.
import { isOn } from '../../../core/switches';

export interface Share {
  /** Of the speed they close with, what the player's car takes, … */
  part: number;
  /** … and at most this over one touch, m/s. */
  most: number;
}
/** With the switch `rivalContact` he is not knocked off his line: the rival takes the larger part. */
export const SHARE: { soft: Share; plain: Share } = { soft: { part: 0.35, most: 3.05 }, plain: { part: 0.55, most: 6 } };
export const APART = { perMetre: 3, most: 0.8 };

/** m/s the player's car takes in this step of a touch, of which it has taken `given` already; the rival takes the rest. */
export function shareOf(closing: number, given: number, share: Share = isOn('rivalContact') ? SHARE.soft : SHARE.plain): number {
  return closing > 0 ? Math.min(closing * share.part, Math.max(0, share.most - given)) : 0;
}

interface Box {
  x: number;
  z: number;
  heading: number;
  hw: number;
  hl: number;
}
/** The place on or in a box nearest to a point. */
function nearest(b: Box, x: number, z: number): { x: number; z: number } {
  const [s, c] = [Math.sin(b.heading), Math.cos(b.heading)];
  const [dx, dz] = [x - b.x, z - b.z];
  const right = Math.max(-b.hw, Math.min(b.hw, dx * c - dz * s));
  const back = Math.max(-b.hl, Math.min(b.hl, dx * s + dz * c));
  return { x: b.x + right * c + back * s, z: b.z - right * s + back * c };
}
/** About where two cars touch: between the places where each comes nearest to the other's middle. */
export function between(a: Box, b: Box): { x: number; z: number } {
  const [p, q] = [nearest(a, b.x, b.z), nearest(b, a.x, a.z)];
  return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
}
