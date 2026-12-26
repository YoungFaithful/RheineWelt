import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ownersOf, readLines, type MarkShape } from '../../src/world/street-wear/marks';
import { StreetWear, ageOf, lanesOf, paintLoss, seedOf, type WearRoad } from '../../src/world/street-wear/rule';

const road = (id: string, cls: string, line: number[], more: Partial<WearRoad> = {}): WearRoad => ({ id, class: cls, width: 7, name: id, line, ...more });
/** Rectangles as [x0, z0, x1, z1]. */
const paint = (...boxes: [number, number, number, number][]): MarkShape => {
  const p = boxes.flatMap(([a, b, c, d]) => [[a, b], [c, b], [c, d], [a, d]]);
  return { count: p.length, x: (v) => p[v]![0]!, z: (v) => p[v]![1]!, index: boxes.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)) };
};
// a main street to the east along z = 0, a quiet one that joins it from the south at x = 100
const main = road('Main', 'secondary', [0, 0, 100, 0, 200, 0]);
const side = road('Side', 'residential', [100, 60, 100, 0]);

describe('street wear', () => {
  it('counts lanes and ages streets by class and mapped smoothness, the same every time', () => {
    expect([lanesOf({ width: 7 }), lanesOf({ width: 4.9, oneway: true }), lanesOf({ width: 3.5, lanes: 2 }), lanesOf({ width: 13.5, lanes: 4 })]).toEqual([2, 1, 1, 4]);
    expect(seedOf('Main')).toBe(seedOf('Main'));
    expect(ageOf({ class: 'secondary', smoothness: 'excellent' }, 0.5)).toBeLessThan(ageOf({ class: 'secondary' }, 0.5));
    expect(paintLoss('primary')).toBeGreaterThan(2 * paintLoss('residential'));
  });

  it('puts the two lanes on the two sides of the line', () => {
    const w = new StreetWear([main, side]);
    const at = (z: number): number => w.at(w.ways[0]!, 40, z).lane;
    expect(at(-3.5)).toBeCloseTo(0);
    expect(at(-1.75)).toBeCloseTo(0.5);
    expect(at(1.75)).toBeCloseTo(1.5);
  });

  it('lets the main street run through and the tracks of the side street begin outside it', () => {
    const w = new StreetWear([main, side]);
    expect(w.ownerAt(100, 2)!.road.id).toBe('Main');
    expect(w.ownerAt(100, 10)!.road.id).toBe('Side');
    const s = w.ways[1]!;
    expect(w.at(s, 100, 3.6).wear).toBeLessThan(0.02);
    expect(w.at(s, 100, 20).wear).toBeCloseTo(0.38);
    expect(w.at(w.ways[0]!, 100, 1).wear).toBeCloseTo(0.95);
    expect(w.at(s, 100, 8).mouth).toBeGreaterThan(w.at(s, 100, 45).mouth);
  });

  it('follows the painted middle line where the map is off', () => {
    const w = new StreetWear([main]);
    readLines(w, paint([30, 0.44, 34, 0.56], [38, 0.44, 42, 0.56], [46, 0.44, 50, 0.56]));
    expect(w.at(w.ways[0]!, 40, 0.5).lane).toBeCloseTo(1, 1);
  });

  it('gives a stop line the street it lies across, and a lane line its place between the tracks', () => {
    const w = new StreetWear([main, side]);
    const [stop] = ownersOf(w, paint([96.6, 5, 100, 5.5]), 'area');
    expect([stop!.way.road.id, stop!.along]).toEqual(['Side', false]);
    const [dash] = ownersOf(w, paint([30, -0.06, 34, 0.06]), 'line');
    expect([dash!.way.road.id, dash!.along]).toEqual(['Main', true]);
  });

  it('is written into the shader without another texture', () => {
    const text = readFileSync('src/world/street-wear/shader.ts', 'utf8');
    expect(text).not.toMatch(/uniform\s/);
  });
});
