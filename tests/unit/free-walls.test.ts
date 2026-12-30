import { describe, expect, it } from 'vitest';
import { planWalls, thickness, type WallBuilding } from '../../src/world/free-walls/plan';
import { aged, slabs, wallBoxes, withoutSlabs } from '../../src/world/free-walls';

const box = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const wall = (id: string, ring: number[], h = 3, more: Partial<WallBuilding> = {}): WallBuilding => ({ id, fn: '51009_1700', h, ring, wall: [0.7, 0.7, 0.7], wallFrom: 'rule', ...more });
const house: WallBuilding = { id: 'house', fn: '31001_1000', h: 8, ring: box(10, 0, 20, 10), wall: [0.9, 0.8, 0.5], wallFrom: 'measured' };
const flat = (): number => 40;
const plan = (own: WallBuilding[], basins: number[][] = [], looks = {}) => planWalls(own, [...own, house], basins, looks, new Set(), flat);

describe('walls that the survey has among the buildings', () => {
  it('are told by their function and their thickness', () => {
    expect(thickness(box(0, 0, 10, 0.4))).toBeCloseTo(0.385, 2);
    expect(plan([wall('w', box(0, 0, 9, 0.4)), wall('thick', box(0, 20, 9, 24)), { ...wall('shed', box(0, 30, 9, 30.4)), fn: '31001_2463' }]).map((w) => w.id)).toEqual(['w']);
  });
  it('take the plaster of the house they join and stay below its eaves', () => {
    const [w] = plan([wall('w', box(0, 0, 9.8, 0.4), 7.5)]);
    expect(w).toMatchObject({ look: 'render', colour: house.wall });
    expect(w!.top).toBeCloseTo(40 + 0.62 * 8);
  });
  it('are as high as a garden wall where nothing was measured, and a hand high round a fountain', () => {
    expect(plan([wall('w', box(0, 20, 9, 20.4))])[0]!.top).toBeCloseTo(41.9);
    expect(plan([wall('r', box(0, 20, 4, 24))], [box(0.2, 20.2, 3.8, 23.8)])[0]).toMatchObject({ sort: 'rim', top: 40.45 });
  });
  it('become a gate beside a landmark that has a look for it, with its piers at the free end', () => {
    const look = { house: { plaster: [1, 0.8, 0.3], stone: [0.6, 0.6, 0.6], foot: [0.5, 0.5, 0.5], gate: true } };
    const [w] = plan([wall('w', box(0, 0, 9.8, 0.8), 4.5)], [], look);
    expect(w!.sort).toBe('gate');
    expect(w!.free![0]).toBe(0);
    expect(wallBoxes([w!]).length).toBe(4);
  });
  it('only the slab goes, not the front of a house behind it', () => {
    const v = [0, 40, 0, 9, 40, 0, 9, 43, 0.4, 0, 40, 0.6, 9, 40, 0.6, 5, 48, 3];
    const rings = slabs([wall('w', box(0, 0, 9, 0.4))], new Set(), []);
    expect([...withoutSlabs(v, [0, 1, 2, 3, 4, 5], rings)]).toEqual([3, 4, 5]);
  });
});

describe('old plaster', () => {
  it('is darker at the foot and under the cornice than in between, and never louder than its colour', () => {
    const c: [number, number, number] = [194, 164, 108];
    const sum = (q: readonly number[]): number => q[0]! + q[1]! + q[2]!;
    for (let along = 0; along < 20; along += 0.7) {
      const [foot, middle, top] = [aged(c, 0, 3, along), aged(c, 1.7, 1.3, along), aged(c, 3, 0, along)];
      expect(sum(foot)).toBeLessThan(sum(middle) * 0.85);
      expect(sum(top)).toBeLessThan(sum(middle) * 0.95);
      for (const q of [foot, middle, top]) expect(q[0] - q[2]).toBeLessThanOrEqual((c[0] - c[2]) * 1.08);
    }
  });
});
