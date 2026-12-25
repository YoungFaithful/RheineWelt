// The small map of the water round the eye (src/water/river-map.ts).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RiverMap, river } from '../../src/water/river-map';

/** A river 100 m wide along z, flowing north. */
const waters = {
  at: (x: number) => Math.abs(x) < 50,
  current: () => ({ x: 0, z: -1.5 }),
  bank: (x: number, _z: number, reach = 30) => (Math.abs(Math.abs(x) - 50) <= reach ? { distance: Math.abs(Math.abs(x) - 50) } : null),
};
const read = (x: number, z: number): number[] => {
  const { x: x0, y: z0, z: k } = river.at.value;
  const [i, j] = [Math.floor((x - x0) * k * 128), Math.floor((z - z0) * k * 128)];
  return [0, 1, 2].map((c) => THREE.DataUtils.fromHalfFloat((river.map.value!.image.data as Uint16Array)[(j * 128 + i) * 4 + c]!));
};

describe('the river map', () => {
  it('is made in portions, never shown half done, and follows the eye', () => {
    const map = new RiverMap(() => waters);
    let clock = 0;
    const tick = (): number => (clock += 0.3);
    map.update({ x: 0, z: 0 }, 0.6, tick);
    expect(river.map.value).toBeNull();
    let pictures = 1;
    while (!river.map.value) map.update({ x: 0, z: 0 }, 0.6, tick), pictures++;
    expect(pictures).toBeGreaterThan(100);
    expect(river.at.value.w).toBe(1);
    const [fx, fz, bank] = read(2, 100);
    expect([fx, fz]).toEqual([0, -1.5]);
    expect(bank).toBeCloseTo(46, 0);
    expect(read(60, 0)[2]).toBeLessThan(0);
    const first = river.map.value;
    map.update({ x: 60, z: 60 }, 1e9);
    expect(river.map.value).toBe(first); // near enough
    map.update({ x: 0, z: 400 }, 1e9);
    expect(river.map.value).not.toBe(first);
    map.update({ x: 5000, z: 0 }, 1e9);
    expect(river.at.value.w).toBe(0); // no water there: the shader does nothing
  });
});
