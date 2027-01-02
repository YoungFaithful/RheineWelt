// Where drives lie (plan.ts): no tree, shrub, grass or fence stands on one.
import { Squares } from '../lines';
import type { Outline } from '../openings';
import { stripsOf, type Drive } from './plan';

type Strip = Omit<ReturnType<typeof stripsOf>[number], 'drive'>;
const tiles = new Map<string, Strip[]>();
const squares = new Squares<Strip>(8);

/** Mapped driveways across a pavement (driveways.ts), said before the plants of a tile too: hedges and shrubs are partly guesses, the driveway is not. `on` = so far beyond its end nothing stands in the way, metres. */
export function keepBands(id: string, bands: readonly Outline[], on = 0.8): void {
  put(
    `${id} bands`,
    bands.flatMap(([a, b, c, d]) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b![0] - a![0], b![1] - a![1]) / 2));
      const [wide, long] = [Math.hypot(b![0] - a![0], b![1] - a![1]), Math.hypot(d![0] - a![0], d![1] - a![1]) || 1];
      return Array.from({ length: n }, (_, i): Strip => {
        const f = (i + 0.5) / n;
        const [ax, az, bx, bz] = [a![0] + (b![0] - a![0]) * f, a![1] + (b![1] - a![1]) * f, d![0] + (c![0] - d![0]) * f, d![1] + (c![1] - d![1]) * f];
        return { ax, az, bx: bx + ((bx - ax) / long) * on, bz: bz + ((bz - az) / long) * on, r: wide / n / 2 };
      });
    }),
  );
}

/** The drives of a tile, said before its plants and fences are planned; none = forgotten. */
export function keepDriven(id: string, drives: readonly Drive[]): void {
  put(id, drives.flatMap(stripsOf));
}
function put(id: string, strips: Strip[]): void {
  // only the squares of this tile: every tile is told here several times, and all of them together have thousands
  for (const s of tiles.get(id) ?? []) squares.drop(...boxOf(s), s);
  if (strips.length) tiles.set(id, strips);
  else tiles.delete(id);
  for (const s of strips) squares.add(...boxOf(s), s);
}
const boxOf = (s: Strip): [number, number, number, number] => [Math.min(s.ax, s.bx) - s.r, Math.max(s.ax, s.bx) + s.r, Math.min(s.az, s.bz) - s.r, Math.max(s.az, s.bz) + s.r];

/** `tree`: a measured tree stays where only the path to a house door passes. */
export function isDriven(x: number, z: number, tree = false): boolean {
  for (const s of squares.in(squares.of(x), squares.of(z))) {
    if (tree && s.walk) continue;
    const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
    const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    if ((s.ax + dx * t - x) ** 2 + (s.az + dz * t - z) ** 2 < (s.r + 0.1) ** 2) return true;
  }
  return false;
}
