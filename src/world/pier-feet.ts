// Piers of bridges that hang over the ground (switch `pierFeet`). The bake ends a pier under the ground at its middle only: on a slope, or where
// the ground was lowered later, its foot stands free. tools/bake/full_area/pier_feet.py lists those piers in the region's
// content/pier-feet.json; here their feet are drawn down into the ground. What is solid of them stays as baked. Pure.
import type { BufferGeometry } from 'three';
import data from '@region/content/pier-feet.json';
import { isOn } from '../core/switches';

/** Middle of a pier, height of its foot as baked, height it has to reach. */
export type Foot = readonly [x: number, z: number, was: number, to: number];

export const FEET = data.tiles as unknown as Readonly<Record<string, readonly Foot[]>>;

/** Corners of a foot lie this near to the middle of the pier and to the height of the foot, metres. */
const [ROUND, LEVEL] = [1.3, 0.06];

/** Lets the piers of a tile reach the ground; returns how many corners moved. */
export function standPiers(tile: string, geometry: BufferGeometry, on = isOn('pierFeet'), feet: readonly Foot[] = FEET[tile] ?? []): number {
  if (!on || !feet.length) return 0;
  const P = geometry.getAttribute('position');
  let moved = 0;
  for (let k = 0; k < P.count; k++) {
    const f = feet.find(([x, z, was]) => Math.abs(P.getY(k) - was) < LEVEL && Math.hypot(P.getX(k) - x, P.getZ(k) - z) < ROUND);
    if (!f) continue;
    P.setY(k, f[3]);
    moved++;
  }
  if (moved) P.needsUpdate = true;
  return moved;
}
