// The tall buildings beyond the far view: which ones, how plain, and that their walls look outward.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { simpler, skylineGeometry, tallHouses } from '../../src/world/overview/skyline';

const box = [0, 0, 20, 0, 20, 10, 0, 10];

it('takes tall houses with some ground plan, no bridges', () => {
  const b = (id: string, h: number, fn = '31001_2000', ring = box): { id: string; h: number; fn: string; ring: number[] } => ({ id, h, fn, ring });
  expect(tallHouses({ buildings: [b('low', 24), b('tall', 60), b('bridge', 60, '51009_1610'), b('mast', 60, '31001_2000', [0, 0, 5, 0, 5, 5, 0, 5])] })).toEqual([{ ring: box, h: 60 }]);
});

it('drops corners that hardly stand out', () => {
  expect(simpler([0, 0, 10, 0.3, 20, 0, 20, 10, 0, 10, 0, 0])).toEqual(box);
  expect(simpler([0, 0, 1, 0, 1, 1]).length).toBe(6);
});

it.each([['one way', box], ['the other way', [0, 0, 0, 10, 20, 10, 20, 0]]])('has walls that look outward and a roof that looks up, outline %s round', (_, ring) => {
  const g = skylineGeometry([{ ring, h: 30 }], () => 40);
  const p = g.getAttribute('position');
  const [a, b, c, n, m] = Array.from({ length: 5 }, () => new THREE.Vector3());
  let roofs = 0;
  for (let i = 0; i < g.index!.count; i += 3) {
    [a, b, c].forEach((v, k) => v!.fromBufferAttribute(p, g.index!.getX(i + k)));
    n!.crossVectors(b!.clone().sub(a!), c!.clone().sub(a!)).normalize();
    m!.copy(a!).add(b!).add(c!).divideScalar(3).sub(new THREE.Vector3(10, 55, 5));
    if (Math.abs(n!.y) > 0.9) roofs++;
    expect(n!.dot(m!)).toBeGreaterThan(0);
  }
  expect(roofs).toBe(2);
  expect(g.index!.count / 3).toBe(10);
  g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeCloseTo(70.4);
});
