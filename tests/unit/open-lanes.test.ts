// Rails that stand in a motorway lane are left out: the listed metres and nothing else.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CUTS, openLanes, without } from '../../src/world/barriers/open-lanes';
import type { BarrierFile, BarrierRun } from '../../src/world/barriers/plan';
import { worldDir } from './helpers';

const length = (l: readonly number[]): number => {
  let s = 0;
  for (let i = 0; i + 3 < l.length; i += 2) s += Math.hypot(l[i + 2]! - l[i]!, l[i + 3]! - l[i + 1]!);
  return s;
};

describe('without', () => {
  const line = [0, 0, 10, 0, 10, 10];
  it('cuts a piece out of the middle', () => {
    expect(without(line, [4, 12])).toEqual([[0, 0, 4, 0], [10, 2, 10, 10]]);
  });
  it('keeps the start, keeps the end, keeps nothing', () => {
    expect(without(line, [15, 30])).toEqual([[0, 0, 10, 0, 10, 5]]);
    expect(without(line, [0, 5])).toEqual([[5, 0, 10, 0, 10, 10]]);
    expect(without(line, [0, 20])).toEqual([]);
  });
});

const run = (over: Partial<BarrierRun> = {}): BarrierRun => ({ t: 'guard', h: 0.75, from: 'map', why: 'map', line: [0, 0, 10, 0], ...over });
const file = (runs: BarrierRun[]): BarrierFile => ({ version: 1, runs, pieces: [], hedges: [] });
const cut = { at: '', tile: 'x', sort: 'guard', run: [0, 0], out: [2, 20] } as const;

it('leaves every other run as it is, and all of them while the switch is off or in another tile', () => {
  const f = file([run(), run({ t: 'concrete' }), run({ line: [0, 1, 10, 1] })]);
  expect(openLanes('x', f, true, [cut]).runs).toEqual([run({ line: [0, 0, 2, 0] }), f.runs[1], f.runs[2]]);
  expect(openLanes('x', f, false, [cut])).toBe(f);
  expect(openLanes('y', f, true, [cut])).toBe(f);
});

describe.each(CUTS.map((c) => [c.at, c] as const))('%s', (_, c) => {
  const path = [`${worldDir()}/../world-full`, worldDir()].map((w) => `${w}/barriers/${c.tile}.json`).find((f) => existsSync(f));
  it.skipIf(!path)('finds its run in the world and takes out what the list says', () => {
    const f = JSON.parse(readFileSync(path!, 'utf8')) as BarrierFile;
    const metres = (g: BarrierFile): number => g.runs.reduce((s, r) => s + length(r.line), 0);
    const whole = f.runs.filter((r) => r.t === c.sort && r.line[0] === c.run[0] && r.line[1] === c.run[1]);
    expect(whole).toHaveLength(1);
    expect(metres(f) - metres(openLanes(c.tile, f, true, [c]))).toBeCloseTo(Math.min(length(whole[0]!.line), c.out[1]) - c.out[0], 3);
  });
});
