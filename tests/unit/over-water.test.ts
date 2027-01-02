import { describe, expect, it } from 'vitest';
import { outOfWater } from '../../src/world/barriers/over-water';
import type { BarrierFile, BarrierRun } from '../../src/world/barriers/plan';

const bridge = { line: [0, 25, 50, 25], width: 3, bridge: true };
const canal = [{ id: 'w', kind: 'water', rings: [[10, 0, 40, 0, 40, 50, 10, 50]] }];
const run = (id: string, line: number[], from = 'map'): BarrierRun => ({ t: 'rail', h: 1.4, from, why: 'map', id, line }) as BarrierRun;
const file = (...runs: BarrierRun[]): BarrierFile => ({ version: 1, runs, pieces: [], hedges: [] });
const left = (f: BarrierFile): (string | undefined)[] => f.runs.map((r) => r.id);

describe('fences and water', () => {
  it('go as a whole where the map has them along a deck', () => {
    const f = file(run('deck', [5, 23, 45, 23]), run('bank', [9, 0, 9, 50]), run('ramp', [0, 23, 9, 23]), run('quay', [10, 30, 10, 50]), run('rule', [5, 23, 45, 23], 'rule'));
    expect(left(outOfWater(f, [bridge], canal))).toEqual(['bank', 'ramp', 'quay', 'rule', 'rule']);
  });

  it('end at the bank, and walls and covered water stay', () => {
    const f = file(run('fence', [0, 5, 50, 5], 'rule'), { ...run('wall', [0, 6, 50, 6]), t: 'brick' }, run('shore', [10.5, 0, 10.5, 50]));
    const [a, b, ...rest] = outOfWater(f, [], canal).runs;
    expect([a!.line, b!.line]).toEqual([[0, 5, 11, 5], [39, 5, 50, 5]]);
    expect(rest).toEqual(f.runs.slice(1));
    expect(outOfWater(f, [], [{ ...canal[0]!, tunnel: true }])).toBe(f);
  });

  it('end at the bank of a river that is only a line', () => {
    const river = { id: 'r', kind: 'river', line: [25, 0, 25, 50], width: 6 };
    expect(outOfWater(file(run('fence', [0, 5, 50, 5])), [], [river]).runs.map((r) => r.line)).toEqual([[0, 5, 23, 5], [27, 5, 50, 5]]);
  });

  it('stay beside a small bridge on filled ground, and go where the ground is the water', () => {
    const f = file(run('deck', [5, 23, 45, 23]));
    const bank = (x: number, z: number): number => (x > 10 && x < 40 && Math.abs(z - 25) > 4 ? 29 : 31);
    expect(outOfWater(f, [bridge], canal, bank)).toBe(f);
    expect(left(outOfWater(f, [bridge], canal, () => 29))).toEqual([]);
  });

  it('stay without a bridge or without water', () => {
    const f = file(run('deck', [5, 23, 45, 23]));
    expect(outOfWater(f, [{ ...bridge, bridge: undefined }], canal).runs.map((r) => r.line)).toEqual([[5, 23, 11, 23], [39, 23, 45, 23]]);
    expect(outOfWater(f, [bridge], [])).toBe(f);
  });
});
