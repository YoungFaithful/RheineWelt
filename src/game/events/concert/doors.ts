// The doors inside: from every one the way leads out or to another part of the hall. No three.js.
import { BACK, BLIND, STAGE, TIERS, along, round, type Where } from './plan';

/** The bowl is built from so many pieces all round (hall.ts). */
export const STEPS = 132;
const [LOW, HIGH] = [TIERS[0]!, TIERS[1]!];
/** The walk behind the last row of the lower tier: height, inner edge, wall. */
export const WALK = { y: LOW.base + LOW.rows * LOW.rise, from: LOW.from + LOW.rows * LOW.depth, wall: LOW.from + LOW.rows * LOW.depth + 1.5 };
/** The same behind the last row at the top. */
export const CROWN = { y: HIGH.base + HIGH.rows * HIGH.rise, from: HIGH.from + HIGH.rows * HIGH.depth, wall: BACK };

export interface Door {
  where: Where;
  /** The piece of the round it takes. */
  k: number;
  /** Metres outside the inner edge, and height of its foot. */
  off: number;
  y: number;
  /** Where one stands before it. */
  x: number;
  z: number;
}

const door = (where: Where, k: number, off: number, y: number, step: number): Door => {
  const p = along(off - step, ((k + 0.5) / STEPS) * round(off - step));
  return { where, k, off, y, x: p.x, z: p.z };
};
const every = (first: number): number[] => Array.from({ length: STEPS / 11 }, (_, i) => first + i * 11);

export const DOORS: readonly Door[] = [
  ...[0, 26, 105].map((k) => door('floor', k, 0, 0, 1.3)),
  ...every(5).map((k) => door('lower', k, WALK.wall, WALK.y, 0.75)),
  ...every(0).map((k) => door('upper', k, CROWN.wall, CROWN.y, 1)),
].filter((d) => d.z > BLIND + 4);

/** The door within reach; place in the hall's frame. */
export function doorNear(x: number, y: number, z: number, reach = 2.6): Door | null {
  let [best, far]: [Door | null, number] = [null, reach];
  for (const d of DOORS) {
    if (Math.abs(d.y - y) > 1.5) continue;
    const away = Math.hypot(d.x - x, d.z - z);
    if (away < far) [best, far] = [d, away];
  }
  return best;
}

/** The door by which one comes into a part: with a view of the stage from the side; the nearest to where he was. */
export function doorInto(where: Where, from?: { x: number; z: number }): Door {
  const list = DOORS.filter((d) => d.where === where);
  const at = from ?? { x: 45, z: 20 };
  const away = (d: Door): number => Math.hypot(d.x - at.x, d.z - at.z);
  return list.reduce((a, b) => (away(b) < away(a) ? b : a));
}

/** Looking to the middle of the stage's front. */
export const toStage = (d: { x: number; z: number }): [number, number] => [-d.x, STAGE.front - d.z];
