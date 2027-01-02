// The lookups of the tracks (src/world/tracks/mesh.ts) against the plain way of doing the same.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Grid, noise, now, topOf, without, type Patch, type Surface } from '../../src/world/tracks/mesh';

const at = (i: number, k: number, wide = 40): number => (noise(i + 0.5, k * 7.3) - 0.5) * wide;
const things = Array.from({ length: 300 }, (_, i) => ({ x: at(i, 1), z: at(i, 2), i }));

/** A floor of squares of 2 m, 20 by 20 m, that rises along x; `packed` = corners between other numbers, as a file may have them. */
function floor(y: number, packed = false): THREE.BufferGeometry {
  const [pos, idx]: number[][] = [[], []];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) pos!.push(i * 2 - 10, y + i * 0.25, j * 2 - 10);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) idx!.push(i * 11 + j, i * 11 + j + 1, i * 11 + j + 11, i * 11 + j + 11, i * 11 + j + 1, i * 11 + j + 12);
  const g = new THREE.BufferGeometry().setIndex(idx!);
  const mixed = new Float32Array((pos!.length / 3) * 4);
  for (let i = 0; i < pos!.length / 3; i++) mixed.set(pos!.slice(i * 3, i * 3 + 3), i * 4);
  g.setAttribute('position', packed ? new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(mixed, 4), 3, 0) : new THREE.Float32BufferAttribute(pos!, 3));
  return g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos!.length / 3) * 2), 2));
}
const areaOf = (g: THREE.BufferGeometry): number => {
  const [P, I] = [g.getAttribute('position'), g.index!];
  let sum = 0;
  for (let k = 0; k < I.count; k += 3) {
    const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
    sum += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a))) / 2;
  }
  return sum;
};

describe('things by their place', () => {
  it('finds the same nearest one as a look at all', () => {
    const grid = new Grid(4, things);
    for (let n = 0; n < 400; n++) {
      const [x, z] = [at(n, 3), at(n, 4)];
      const odd = (t: { i: number }): boolean => t.i % 2 === 1;
      const best = things.filter(odd).map((t) => ({ t, d: Math.hypot(t.x - x, t.z - z) })).filter((t) => t.d < 3.5).sort((a, b) => a.d - b.d)[0];
      expect(grid.nearest(x, z, 3.5, odd)).toBe(best?.t ?? null);
    }
  });

  it('sees what came in after the last question', () => {
    const grid = new Grid(4, [{ x: 1, z: 1 }]);
    expect(grid.around(1, 1)).toHaveLength(1);
    grid.add({ x: 1.5, z: 1 });
    expect(grid.around(1, 1)).toHaveLength(2);
    expect(grid.nearest(1.6, 1, 2)).toEqual({ x: 1.5, z: 1 });
  });
});

describe('what lies uppermost', () => {
  it.each([false, true])('is the higher floor where there are two, and nothing far from the spots (packed: %s)', (packed) => {
    const parts: Surface[] = [{ kind: 'low', geometry: floor(1, packed) }, { kind: 'high', geometry: floor(3, packed).translate(8, 0, 0) }];
    const top = now(topOf(parts, [[0, 0]], 5));
    expect(top(-3, 1)).toEqual({ kind: 'low', y: expect.closeTo(1 + 7 / 8, 5) });
    expect(top(3, 1)).toEqual({ kind: 'high', y: expect.closeTo(3 + 5 / 8, 5) });
    expect(top(0, 60)).toBeNull();
    expect(now(topOf(parts, [], 5))(0, 0)).toBeNull();
  });
});

describe('a surface without patches', () => {
  const patch: Patch = [[-1.5, -1.5], [2.5, -1.5], [2.5, 1.5], [-1.5, 1.5]];
  it.each([false, true])('loses exactly their area, and comes back as it is when none touches it (packed: %s)', (packed) => {
    const g = floor(0, packed);
    const cut = now(without(g, new Grid(8, [{ x: 0.5, z: 0, r: 2.5, patch }])));
    expect(cut.reduce((a, o) => a + areaOf(o), 0)).toBeCloseTo(400 - 12, 3);
    expect(now(without(g, new Grid(8, [{ x: 50.5, z: 0, r: 2.5, patch }])))).toEqual([g]);
  });
});
