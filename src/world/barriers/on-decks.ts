// Guard rails and concrete edges of bridges (switch `deckBarriers`). The barrier layer stores no height, so those the map draws along a bridge
// were set on the slope or the road below it. The deck has its own rail and edge: here they are left out, drawn and solid. Which metres belong
// to a deck is found by tools/bake/full_area/deck_barriers.py and listed in the region's content/barriers/on-decks.json. Pure.
import data from '@region/content/barriers/on-decks.json';
import { isOn } from '../../core/switches';
import type { BarrierFile, BarrierRun } from './plan';

/** From and to, metres along a line, in order. */
type Span = readonly [number, number];
/** Sort, first and last point of a run, and what of it goes. */
export type DeckRow = readonly [sort: string, x0: number, z0: number, x1: number, z1: number, out: readonly Span[]];

export const isRow = ([sort, x0, z0, x1, z1]: DeckRow, { t, line: l }: BarrierRun): boolean =>
  sort === t && x0 === l[0] && z0 === l[1] && x1 === l[l.length - 2] && z1 === l[l.length - 1];

export const ON_DECKS = data.tiles as unknown as Readonly<Record<string, readonly DeckRow[]>>;

/** What is left of a line [x, z, …] outside the spans. */
export function outside(line: readonly number[], out: readonly Span[]): number[][] {
  const left: number[][] = [[]];
  const put = (x: number, z: number): void => void left[left.length - 1]!.push(x, z);
  let s = 0;
  for (let i = 0; i + 1 < line.length; i += 2) {
    const [x, z] = [line[i]!, line[i + 1]!];
    if (out.some(([, to]) => s === to)) left.push([]);
    if (!out.some(([from, to]) => s >= from && s < to)) put(x, z);
    if (i + 3 >= line.length) break;
    const [dx, dz] = [line[i + 2]! - x, line[i + 3]! - z];
    const n = Math.hypot(dx, dz);
    for (const [from, to] of out) {
      if (from > s && from <= s + n) put(x + (dx * (from - s)) / n, z + (dz * (from - s)) / n);
      if (to > s && to < s + n) left.push([]), put(x + (dx * (to - s)) / n, z + (dz * (to - s)) / n);
    }
    s += n;
  }
  return left.filter((l) => l.length >= 4);
}

/** The file of a tile without what belongs to a deck over it. */
export function withoutDecks(tile: string, file: BarrierFile, on = isOn('deckBarriers'), rows: readonly DeckRow[] = ON_DECKS[tile] ?? []): BarrierFile {
  if (!on || !rows.length) return file;
  const runs = file.runs.flatMap((r): BarrierRun[] => {
    const row = rows.find((k) => isRow(k, r));
    return row ? outside(r.line, row[5]).map((line) => ({ ...r, line })) : [r];
  });
  return { ...file, runs };
}
