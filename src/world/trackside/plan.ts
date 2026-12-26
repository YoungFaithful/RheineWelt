// What stands and grows beside the railway tracks (content/traffic/rails/trackside.json of the region, made by
// tools/traffic/trackside.py), sorted by squares. Pure, no pictures in here.
import data from '@region/content/traffic/rails/trackside.json';
import type { GroundAt } from '../../core/types';
import { hash } from '../dressing/geometry';
import { TREE_BROADLEAF, type ShrubRecord, type TreeRecord } from '../layers';

/** x, z, and the way the trains go that it is for (x, z). */
type Spot = [number, number, number, number];
interface File {
  /** … kind, and for a speed sign the number on it (tens of km/h). */
  signals: [...Spot, 'main' | 'distant' | 'speed', number][];
  /** … kilometre, with one decimal. */
  boards: [...Spot, string][];
  /** Troughs for the cables: x, z in turn. */
  troughs: number[][];
  /** x, z, height in turn. */
  shrubs: number[];
  trees: number[];
}
const all = data as unknown as File;

export const SQUARE = 200;
/** One length of trough with its lid: from, to; `open` = the lid is missing. */
export interface Lid {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  open: boolean;
}
/** Something thrown away: place, turn, which kind. */
export interface Litter {
  x: number;
  z: number;
  turn: number;
  kind: number;
}
export interface Square {
  x0: number;
  z0: number;
  signals: File['signals'];
  boards: File['boards'];
  lids: Lid[];
  litter: Litter[];
}

export function squares(): Square[] {
  const made = new Map<string, Square>();
  const at = (x: number, z: number): Square => {
    const [i, j] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
    let s = made.get(`${i}_${j}`);
    if (!s) made.set(`${i}_${j}`, (s = { x0: i * SQUARE, z0: j * SQUARE, signals: [], boards: [], lids: [], litter: [] }));
    return s;
  };
  for (const s of all.signals) at(s[0], s[1]).signals.push(s);
  for (const b of all.boards) at(b[0], b[1]).boards.push(b);
  for (const line of all.troughs) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
      const long = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(long));
      const [dx, dz] = [(bx - ax) / n, (bz - az) / n];
      for (let k = 0; k < n; k++) {
        const [x, z] = [ax + dx * k, az + dz * k];
        const h = hash(x, z);
        at(x, z).lids.push({ ax: x, az: z, bx: x + dx, bz: z + dz, open: h < 0.012 });
        if (h > 0.94) {
          const off = (hash(z, x) - 0.35) * 2.4;
          at(x, z).litter.push({ x: x - dz * off, z: z + dx * off, turn: h * 97, kind: Math.floor(hash(x + 3, z) * 4) });
        }
      }
    }
  }
  return [...made.values()];
}

/** Bushes, brambles and young birches of one tile, as the lists of the world have theirs. `species`: number of the birch in the tile's list. */
export function greenOf(x0: number, z0: number, size: number, groundAt: GroundAt, species: number): { trees: TreeRecord[]; shrubs: ShrubRecord[] } {
  const inside = (x: number, z: number): boolean => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
  const out = { trees: [] as TreeRecord[], shrubs: [] as ShrubRecord[] };
  const seed = (x: number, z: number): number => Math.floor(hash(x, z) * 256);
  for (let i = 0; i < all.shrubs.length; i += 3) {
    const [x, z, h] = [all.shrubs[i]!, all.shrubs[i + 1]!, all.shrubs[i + 2]!];
    if (inside(x, z)) out.shrubs.push({ x, z, h, hedge: false, seed: seed(x, z) });
  }
  for (let i = 0; i < all.trees.length; i += 3) {
    const [x, z, h] = [all.trees[i]!, all.trees[i + 1]!, all.trees[i + 2]!];
    if (inside(x, z)) out.trees.push({ x, z, y: groundAt(x, z) ?? 0, h, r: h * 0.24, kind: TREE_BROADLEAF, species, flags: 0, room: Infinity, seed: seed(x, z) });
  }
  return out;
}
