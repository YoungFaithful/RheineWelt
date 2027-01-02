import { describe, expect, it } from 'vitest';
import { atOnce } from '../../src/world/tiles/pace';
import { underPaths } from '../../src/world/under-paths';

const wide = 11;
/** A path along z from x = 4 to x = 6.5, `y` high. */
const path = (y: number) => ({ position: [4, y, 2, 6.5, y, 2, 6.5, y, 18, 4, y, 18], index: [0, 2, 1, 0, 3, 2] });
const ground = (h: (x: number, z: number) => number): Float32Array => Float32Array.from({ length: wide * wide }, (_, k) => h((k % wide) * 2, Math.floor(k / wide) * 2));
const shown = new Uint8Array(Math.ceil((wide - 1) ** 2 / 4));

describe('the ground under paths', () => {
  const at = (d: Float32Array, x: number, z: number): number => d[(z / 2) * wide + x / 2]!;
  it('goes down where it stood out, and nowhere on the path is above it after', () => {
    const h = ground((x, z) => (x === 6 && z === 10 ? 0.06 : 0));
    const d = atOnce(underPaths(h, wide, 0, 0, shown, [path(0.02)]));
    expect(at(d, 6, 10)).toBeGreaterThan(0.04);
    for (const z of [8, 10, 12]) for (const x of [4, 6]) expect(h[(z / 2) * wide + x / 2]! - at(d, x, z)).toBeLessThan(0.02);
    expect(at(d, 2, 10)).toBe(0);
    expect(at(d, 10, 10)).toBe(0);
    expect(at(d, 6, 2)).toBe(0);
  });
  it('stays where the path lies over it, where it is left out, and where the path is far too deep', () => {
    expect(atOnce(underPaths(ground(() => 0), wide, 0, 0, shown, [path(0.02)])).every((v) => v === 0)).toBe(true);
    expect(atOnce(underPaths(ground(() => 0.05), wide, 0, 0, shown.map(() => 255), [path(0.02)])).every((v) => v === 0)).toBe(true);
    expect(atOnce(underPaths(ground(() => 0.5), wide, 0, 0, shown, [path(0.02)])).every((v) => v === 0)).toBe(true);
  });
});
