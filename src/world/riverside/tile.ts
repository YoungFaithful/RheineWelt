// What the river wall changes in a tile as it is read and built (tiles/stream.ts). The files of the world stay as they are.
import { isOn } from '../../core/switches';
import type { NearFiles } from '../tiles/near';
import { banks, join, without, type Bank } from './bank';
import { areas, covered } from './square';

const banksIn = (tile: string): readonly Bank[] => (isOn('riverside') ? banks().filter((b) => b.data.tile === tile) : []);

/** Changes the files of a tile where the river wall stands. */
export function editTile(tile: string, f: NearFiles): void {
  const own = banksIn(tile);
  if (!own.length) return;
  const before = { ...f.heights, heights: f.heights.heights.slice() };
  const paved = areas().filter((a) => a.data.tiles.includes(tile));
  // the old streets go first: our own floors touch these outlines
  if (f.road) f.road.solid = without(f.road.solid, paved.map((a) => pairs(a.ring)));
  for (const b of own) b.edit(f, before);
  for (const a of paved) {
    a.edit(tile, f, before);
    if (f.road) f.road.solid = join(f.road.solid, a.solid(tile));
  }
}
const pairs = (ring: readonly number[]): [number, number][] => Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2]!, ring[i * 2 + 1]!]);

/** Outlines of houses that go. */
export const housesGone = (tile: string): number[][] => banksIn(tile).flatMap((b) => b.cuts);

/** What the wall changes in the streets of a tile. */
export function streetEdit(tile: string): { rings: [number, number][][]; lower(x: number, z: number): number } | null {
  const own = banksIn(tile);
  if (!own.length) return null;
  const paved = areas().filter((a) => a.data.tiles.includes(tile)).map((a) => pairs(a.ring));
  return { rings: [...own.flatMap((b) => b.gone), ...paved], lower: (x, z) => own.reduce((m, b) => Math.max(m, b.lower(x, z)), 0) };
}

/** Takes the old paving over the tunnel out of a surface of the bridge files. */
export function clearSlope(tile: string): ((v: ArrayLike<number>, index: ArrayLike<number>) => Uint32Array) | null {
  const own = banksIn(tile);
  if (!own.length) return null;
  return (v, index) => {
    const left = own.reduce<Uint32Array>((i, b) => b.bare(v, i), Uint32Array.from(index));
    const under = new Map<number, boolean>();
    const hidden = (i: number): boolean => {
      let is = under.get(i);
      if (is === undefined) under.set(i, (is = covered(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!)));
      return is;
    };
    const keep: number[] = [];
    for (let k = 0; k < left.length; k += 3) if (!hidden(left[k]!) || !hidden(left[k + 1]!) || !hidden(left[k + 2]!)) keep.push(left[k]!, left[k + 1]!, left[k + 2]!);
    return Uint32Array.from(keep);
  };
}

export const plantsAt = (tile: string): ((x: number, z: number) => number | null) | null => {
  const own = banksIn(tile);
  if (!own.length) return null;
  return (x, z) => {
    for (const b of own) {
      const y = b.plantsAt(x, z);
      if (y !== null) return y;
    }
    const a = areas().find((q) => q.inside(x, z));
    return a ? a.heightAt(x, z) : null;
  };
};

/** Where the street kit puts nothing and no weeds grow: the paving of ours, in capsules of 20 metres. */
export function keepFree(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  if (!isOn('riverside')) return [];
  return banks().flatMap((b) => {
    const n = Math.ceil(b.length / 20);
    return Array.from({ length: n }, (_, i) => [(b.length * i) / n, (b.length * (i + 1)) / n] as const).flatMap(([s0, s1]) => {
      const strip = (d: number, r: number): { ax: number; az: number; bx: number; bz: number; r: number } => {
        const [p, q] = [b.at(s0, d), b.at(s1, d)];
        return { ax: p.x, az: p.z, bx: q.x, bz: q.z, r };
      };
      const w = Math.min(b.wide(s0), b.wide(s1));
      return [strip(-b.data.deck / 2, b.data.deck / 2 - 0.5), strip(w / 2, w / 2)];
    });
  });
}
