// How far the ground lies over the water beside it (src/water/over-level.ts).
import { describe, expect, it } from 'vitest';
import type { WaterShape } from '../../src/core/types';
import { overWater } from '../../src/water/over-level';

const tile = { x0: 0, z0: 0, size: 100, samples: 51 };
const at = (o: Float32Array, x: number, z: number): number => o[(z / 2) * tile.samples + x / 2]!;

/** A channel along z, falling by 2 cm per metre: bed 4 m wide at x = 48 to 52, sides rising 1 m per metre. */
const channel = (x: number, z: number): number => 40 - z * 0.02 + Math.max(0, Math.min(3, Math.abs(x - 50) - 2));
const stream: WaterShape[] = [
  { id: 'line', kind: 'stream', width: 2, line: [50, -100, 50, 200] },
  { id: 'area', kind: 'water', water: 'stream', rings: [[46, -100, 54, -100, 54, 200, 46, 200]] },
];

describe('ground over the water', () => {
  it('is nought in the bed of a falling stream and the height of its sides beside it', () => {
    const o = overWater(stream, tile, channel)!;
    for (const z of [0, 30, 60, 100]) {
      expect(Math.abs(at(o, 50, z))).toBeLessThan(0.02);
      expect(at(o, 54, z)).toBeCloseTo(2, 1);
      expect(at(o, 46, z)).toBeCloseTo(2, 1);
    }
    expect(at(o, 80, 50)).toBe(0); // no water near
  });

  it('is the same on both sides of a border between two tiles', () => {
    const [a, b] = [overWater(stream, tile, channel)!, overWater(stream, { ...tile, z0: 100 }, channel)!];
    for (let x = 40; x <= 60; x += 2) expect(at(b, x, 0)).toBeCloseTo(at(a, x, 100), 5);
  });

  it('leaves a pond level that lies higher than the stream beside it', () => {
    const pond: WaterShape = { id: 'pond', kind: 'water', water: 'pond', rings: [[57, 20, 75, 20, 75, 60, 57, 60]] };
    const ground = (x: number, z: number): number => (x > 56 ? 45 : channel(x, z));
    const o = overWater([...stream, pond], tile, ground)!;
    for (const x of [58, 60, 66, 74]) expect(at(o, x, 40)).toBe(0);
  });

  it('is left out where there is no open water', () => {
    expect(overWater([], tile, channel)).toBeNull();
    expect(overWater([{ ...stream[0]!, tunnel: true }], tile, channel)).toBeNull();
    expect(overWater([{ id: 'far', kind: 'stream', line: [500, 0, 500, 100] }], tile, channel)).toBeNull();
  });
});
