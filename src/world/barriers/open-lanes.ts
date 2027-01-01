// Rails and walls of the barrier layer that stand in a motorway lane (switch `openLanes`). The bake of the barriers keeps the streets of the
// town free, but not the lanes the motorway tools build a few metres beside the mapped line. Until it does, the metres listed in the
// region's content/barriers/open-lanes.json are left out, drawn and solid. The motorway's own rails are in another layer. Pure.
import data from '@region/content/barriers/open-lanes.json';
import { isOn } from '../../core/switches';
import type { BarrierFile, BarrierRun } from './plan';

export interface LaneCut {
  /** What it is, for the reader. */
  at: string;
  tile: string;
  sort: string;
  /** First point [x, z] of the run it is cut from. */
  run: readonly [number, number];
  /** Left out: from and to, metres along the run. */
  out: readonly [number, number];
}

export const CUTS = data.cuts as unknown as LaneCut[];

/** What is left of a line [x, z, …] before `from` and after `to`, metres along it. */
export function without(line: readonly number[], [from, to]: readonly [number, number]): number[][] {
  const before: number[] = [];
  const after: number[] = [];
  let s = 0;
  for (let i = 0; i + 1 < line.length; i += 2) {
    const [x, z] = [line[i]!, line[i + 1]!];
    if (s < from) before.push(x, z);
    if (s > to) after.push(x, z);
    if (i + 3 >= line.length) break;
    const [dx, dz] = [line[i + 2]! - x, line[i + 3]! - z];
    const next = s + Math.hypot(dx, dz);
    const at = (d: number): [number, number] => [x + (dx * (d - s)) / (next - s), z + (dz * (d - s)) / (next - s)];
    if (s < from && next >= from) before.push(...at(from));
    if (s <= to && next > to) after.push(...at(to));
    s = next;
  }
  return [before, after].filter((l) => l.length >= 4);
}

/** The file of a tile without what stands in a lane. */
export function openLanes(tile: string, file: BarrierFile, on = isOn('openLanes'), cuts: readonly LaneCut[] = CUTS): BarrierFile {
  const here = on ? cuts.filter((c) => c.tile === tile) : [];
  if (!here.length) return file;
  const runs = file.runs.flatMap((r): BarrierRun[] => {
    const c = here.find((k) => k.sort === r.t && k.run[0] === r.line[0] && k.run[1] === r.line[1]);
    return c ? without(r.line, c.out).map((line) => ({ ...r, line })) : [r];
  });
  return { ...file, runs };
}
