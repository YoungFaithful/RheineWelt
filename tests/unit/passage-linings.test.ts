import { expect, test } from 'vitest';
import * as THREE from 'three';
import { fitLinings } from '../../src/world/passage-linings';

// a passage along x, 12 m long inside the house, 3.2 m wide, its floor at 43 and its ceiling at 46.4
const carve = { structure: 'gate', centre: [100, 50], along: [1, 0], half: [6.7, 1.6], y: [42.4, 46.42] } as const;
const fits = { gate: { out: 0.35, up: 1 } };
const part = (points: number[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((points.length / 3) * 2).fill(1), 2));
  return g.setIndex([0, 1, 2]);
};
const at = (g: THREE.BufferGeometry): number[] => Array.from(g.getAttribute('position').array, (v) => Math.round(v * 100) / 100);

test('walls and ceiling of a lining go out to the opening', () => {
  const g = part([95, 42.7, 48.4, 95, 46.4, 48.4, 95, 46.4, 51.6]);
  fitLinings(g, 'render_wall', [carve], fits);
  expect(at(g)).toEqual([95, 42.7, 48.05, 95, 47.4, 48.05, 95, 47.4, 51.95]);
});

test('the floor grows as wide and keeps its height, the street outside stays', () => {
  const g = part([95, 43, 48.4, 95, 43, 51.6, 93.5, 43, 51.6]);
  fitLinings(g, 'road_sett', [carve], fits);
  expect(at(g)).toEqual([95, 43, 48.05, 95, 43, 51.95, 93.5, 43, 51.6]);
});

test('the frame goes, pale stone elsewhere and other passages stay', () => {
  const frame = [93.86, 42.7, 48.22, 93.86, 46.6, 48.22, 93.86, 46.6, 48.4];
  const gone = part(frame);
  fitLinings(gone, 'concrete_light', [carve], fits);
  expect(new Set(gone.index!.array).size).toBe(1);
  const far = part(frame.map((v, i) => (i % 3 === 2 ? v + 20 : v)));
  fitLinings(far, 'concrete_light', [carve], fits);
  expect([...far.index!.array]).toEqual([0, 1, 2]);
  const other = part(frame);
  fitLinings(other, 'concrete_light', [{ ...carve, structure: 'school' }], fits);
  expect([...other.index!.array]).toEqual([0, 1, 2]);
});
