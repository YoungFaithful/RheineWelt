// What the player can see right now, for people who come and go: rules without three.js.
import type { Vec3 } from '../core/types';

/** Half the opening angle of a camera across the picture's diagonal, radians. */
export const halfView = (c: { fov: number; aspect: number }): number => Math.atan(Math.tan((c.fov * Math.PI) / 360) * Math.hypot(1, c.aspect));
/** Radians between the view `f` and something `d` metres off. */
export const offView = (dx: number, dy: number, dz: number, d: number, f: Vec3): number => Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dy * f.y + dz * f.z) / Math.max(d, 1e-3))));

export interface Eye extends Vec3 {
  /** Unit vector of the view. */
  dx: number;
  dy: number;
  dz: number;
  /** Half the opening angle across the picture's diagonal, radians. */
  half: number;
}

/** Room round the picture: a person must not appear at its very edge. */
const MARGIN = 0.1;

/** True when somebody standing there is inside the picture (or just beside it) and near enough to be drawn. */
export function inSight(e: Eye, x: number, y: number, z: number, reach: number): boolean {
  const dx = x - e.x;
  const dy = y + 0.9 - e.y;
  const dz = z - e.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > reach) return false;
  if (d < 6) return true;
  const c = (dx * e.dx + dy * e.dy + dz * e.dz) / d;
  return Math.acos(Math.max(-1, Math.min(1, c))) < e.half + MARGIN + Math.asin(Math.min(1, 1.2 / d));
}
