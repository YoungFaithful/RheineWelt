// How far the small map reaches: wider with the speed, and in a race as far as two legs beyond the next point.
import { describe, expect, it } from 'vitest';
import { RANGE, rangeFor } from '../../src/ui/map/range';
import { CLEAR, placeDots } from '../../src/ui/map/rivals';

const me = (over: object = {}) => ({ x: 0, z: 0, mode: 'car' as const, speed: 0, ...over });
const leg = (from: number, to: number) => [{ x: 0, z: -from }, { x: 0, z: -to }];

describe('the range of the small map', () => {
  it('is the usual one outside races', () => {
    expect(rangeFor(me(), [])).toBe(RANGE.car);
    expect(rangeFor(me({ speed: 50 }), [])).toBe(RANGE.fast);
    expect(rangeFor(me({ mode: 'foot' }), [leg(200, 400)])).toBe(RANGE.foot);
  });
  it('holds the end of the second leg, never less than usual', () => {
    const r = rangeFor(me({ speed: 30 }), [leg(100, 300), leg(300, 500), leg(500, 5000)]);
    expect(r).toBeGreaterThan(500);
    expect(r).toBeLessThan(RANGE.race);
    expect(rangeFor(me({ speed: 30 }), [leg(20, 60)])).toBe(RANGE.fast);
  });
  it('has an end: on the motorway the points stand a kilometre apart', () => {
    expect(rangeFor(me({ speed: 60 }), [leg(1000, 2000), leg(2000, 3000)])).toBe(RANGE.race);
  });
});

describe('the dots of the rivals', () => {
  const middle = { x: 104, y: 104 };
  const from = (p: { x: number; y: number }): number => Math.hypot(p.x - 104, p.y - 104);
  it('are never under the arrow of the player, and stay in the true direction', () => {
    const [p] = placeDots([{ x: 104 + 3, y: 104 - 4 }], middle, 85);
    expect(from(p!)).toBeCloseTo(CLEAR);
    expect((p!.x - 104) / (p!.y - 104)).toBeCloseTo(3 / -4);
    expect(from(placeDots([middle], middle, 85)[0]!)).toBeCloseTo(CLEAR);
  });
  it('do not hide each other: the farther one is moved on, whatever the order of the list', () => {
    const [far, near] = placeDots([{ x: 104, y: 93 }, { x: 104, y: 101 }], middle, 85);
    expect(from(near!)).toBeCloseTo(CLEAR);
    expect(from(far!)).toBeGreaterThan(CLEAR + 10);
    expect(far!.x).toBeCloseTo(104);
  });
  it('are left alone where there is room, and wait on the rim when out of sight', () => {
    expect(placeDots([{ x: 150, y: 104 }], middle, 85)).toEqual([{ x: 150, y: 104, stuck: false }]);
    expect(placeDots([{ x: 400, y: 104 }], middle, 85)).toEqual([{ x: 189, y: 104, stuck: true }]);
  });
});
