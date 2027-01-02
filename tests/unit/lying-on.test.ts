import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LyingOn } from '../../src/world/lying-on';

let seed = 5;
const dice = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** Triangles of up to `wide` metres, lying across the zero lines and over one another. */
function paving(triangles: number, wide: number): THREE.BufferGeometry {
  const at: number[] = [];
  for (let k = 0; k < triangles; k++) {
    const [x, z] = [dice() * 80 - 40, dice() * 80 - 40];
    for (let c = 0; c < 3; c++) at.push(x + dice() * wide, dice() * 2, z + dice() * wide);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setIndex(at.slice(0, triangles * 3).map((_, i) => i));
}
/** The highest of all triangles over a spot, each of them asked. */
function highest(all: readonly THREE.BufferGeometry[], x: number, z: number): number {
  let top = -Infinity;
  for (const g of all) {
    const P = g.getAttribute('position');
    for (let k = 0; k < P.count; k += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => new THREE.Vector3(P.getX(k + q), 0, P.getZ(k + q)));
      const s = THREE.Triangle.getBarycoord(new THREE.Vector3(x, 0, z), a!, b!, c!, new THREE.Vector3());
      if (s && s.x >= 0 && s.y >= 0 && s.z >= 0) top = Math.max(top, s.x * P.getY(k) + s.y * P.getY(k + 1) + s.z * P.getY(k + 2));
    }
  }
  return top;
}

describe('the height of the paving at a spot', () => {
  it('is that of the highest triangle there, also with meshes added in turns', () => {
    const all = [paving(1500, 3), paving(1200, 2), paving(20, 30)];
    const lying = new LyingOn().add(all[0]!);
    const [one, two] = [lying.adding(all[1]!), lying.adding(all[2]!)];
    for (let [a, b] = [one.next(), two.next()]; !a.done || !b.done; [a, b] = [one.next(), two.next()]);
    for (let k = 0; k < 1500; k++) {
      const [x, z] = [dice() * 90 - 45, dice() * 90 - 45];
      const top = highest(all, x, z);
      if (top === -Infinity) expect(lying.at(x, z)).toBe(top);
      else expect(lying.at(x, z)).toBeCloseTo(top, 4);
    }
  });

  it('is nothing where no paving lies', () => {
    expect(new LyingOn().at(0, 0)).toBe(-Infinity);
    expect(new LyingOn().add(paving(50, 2)).at(1e7, -1e7)).toBe(-Infinity);
  });
});
