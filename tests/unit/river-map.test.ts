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

  it('looks for the bank only close to one when the river is out of its bed, with nearly the same distances', () => {
    let asked = 0;
    const out = { ...waters, searched: () => true, bank: (x: number, z: number, reach?: number) => (asked++, waters.bank(x, z, reach)) };
    new RiverMap(() => out).update({ x: 0, z: 0 }, 1e9);
    expect(asked).toBeLessThan(128 * 128 * 0.15);
    for (const x of [-44, -30, -12, 4, 20, 46]) expect(Math.abs(read(x, 100)[2]! - (50 - Math.abs(Math.floor(x / 8) * 8 + 4)))).toBeLessThan(5);
    expect(read(100, 0)[2]).toBeLessThan(-10);
  });

  it('begins again when the level moves while it is in work', () => {
    let wide = 50;
    const moving = { ...waters, at: (x: number) => Math.abs(x) < wide, bank: (x: number, _z: number, reach = 30) => (Math.abs(Math.abs(x) - wide) <= reach ? { distance: Math.abs(Math.abs(x) - wide) } : null) };
    const map = new RiverMap(() => moving);
    let clock = 0;
    const tick = (): number => (clock += 0.3);
    map.update({ x: 0, z: 0 }, 0.6, tick);
    wide = 90;
    map.again();
    for (let i = 0; i < 9000; i++) map.update({ x: 0, z: 0 }, 0.6, tick);
    expect(read(68, 0)[2]).toBeGreaterThan(10);
  });
});
