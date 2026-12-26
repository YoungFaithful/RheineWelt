// Where drives lie (plan.ts): no tree, shrub, grass or fence stands on one.
import { Squares } from '../lines';
import { stripsOf, type Drive } from './plan';

type Strip = ReturnType<typeof stripsOf>[number];
const tiles = new Map<string, Strip[]>();
let squares = new Squares<Strip>(8);

/** The drives of a tile, said before its plants and fences are planned; none = forgotten. */
export function keepDriven(id: string, drives: readonly Drive[]): void {
  if (!drives.length && !tiles.has(id)) return;
  tiles.set(id, drives.flatMap(stripsOf));
  squares = new Squares<Strip>(8);
  for (const list of tiles.values()) for (const s of list) squares.add(Math.min(s.ax, s.bx) - s.r, Math.max(s.ax, s.bx) + s.r, Math.min(s.az, s.bz) - s.r, Math.max(s.az, s.bz) + s.r, s);
}

export function isDriven(x: number, z: number): boolean {
  for (const s of squares.in(squares.of(x), squares.of(z))) {
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
    const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    if ((s.ax + dx * t - x) ** 2 + (s.az + dz * t - z) ** 2 < (s.r + 0.1) ** 2) return true;
  }
  return false;
}
