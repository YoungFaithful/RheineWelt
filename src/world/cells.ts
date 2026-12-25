// Which detail level a cell of instanced objects shows. Pure functions, tested in
// tests/unit/cells.test.ts; props.ts applies the result.

import type { Bounds } from '../core/types';
import { grow, noBounds } from './lines';

/** Edge length of a cell in metres. A cell is switched as a whole. */
export const CELL_SIZE = 80;
/** A cell goes back to a finer level only this much nearer than it left it, so it cannot flicker. */
export const HYSTERESIS = 6;

export const cellKey = (x: number, z: number, size = CELL_SIZE): string => `${Math.floor(x / size)}_${Math.floor(z / size)}`;

export interface Box extends Bounds {
  y0: number;
  y1: number;
}

export const noBox = (): Box => ({ ...noBounds(), y0: Infinity, y1: -Infinity });

export function growBox(b: Box, x: number, y: number, z: number): void {
  grow(b, x, z);
  b.y0 = Math.min(b.y0, y);
  b.y1 = Math.max(b.y1, y);
}

/** Distance from a point to the nearest point of a box; 0 inside it. */
export function distanceToBox(x: number, y: number, z: number, b: Box): number {
  return Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1), Math.max(b.z0 - z, 0, z - b.z1));
}

/**
 * Index of the level for a distance. `limits[i]` is where level i ends; beyond the last
 * limit the result is `limits.length` (nothing is drawn). `current` is the level shown now
 * (−1 = none yet).
 */
export function pickLevel(distance: number, limits: readonly number[], current = -1, hysteresis = HYSTERESIS): number {
  let level = limits.findIndex((to) => distance < to);
  if (level < 0) level = limits.length;
  if (current > level && level < limits.length && distance > limits[current - 1]! - hysteresis) return current;
  return level;
}

/** Shows of a cell only the meshes of the level for the distance of a point from it, and returns that level. */
export function showLevel(c: { box: Box; current: number; levels: { visible: boolean }[][] }, limits: readonly number[], x: number, y: number, z: number): number {
  const level = pickLevel(distanceToBox(x, y, z, c.box), limits, c.current);
  if (level === c.current) return level;
  for (const m of c.levels[c.current] ?? []) m.visible = false;
  for (const m of c.levels[level] ?? []) m.visible = true;
  return (c.current = level);
}
