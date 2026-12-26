import * as THREE from 'three';
import { expect, it } from 'vitest';
import { outlines, seams } from '../../src/world/seams';

/** A level rectangle of two triangles. */
function slab(x0: number, z0: number, x1: number, z1: number, y = 0.1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 3));
  return g.setIndex([0, 2, 1, 0, 3, 2]);
}
const tile = { x0: 0, z0: 0, size: 50 };

it('the outline of two triangles is one closed line round both', () => {
  const lines = outlines([slab(10, 10, 20, 12)]);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ closed: true });
  expect(lines[0]!.points).toHaveLength(4);
});

it('a pavement between road and lawn gets its stone and worn strip on the lawn side only', async () => {
  const out = await seams([{ geometry: slab(0, 10, 50, 12), kind: 'pave_slabs' }, { geometry: slab(0, 5, 50, 10), kind: 'road_asphalt' }, { geometry: slab(0, 12, 50, 15), kind: 'verge_grass' }], () => 0, tile);
  expect(out.map((s) => s.kind)).toEqual(['kerb', 'path_earth_edge']);
  for (const { geometry } of out) {
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.z).toBeGreaterThan(11.8);
    expect(geometry.boundingBox!.max.z).toBeLessThan(12.5);
    const [P, I] = [geometry.getAttribute('position'), geometry.index!];
    const at = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(P, I.getX(k));
    expect(new THREE.Triangle(at(0), at(1), at(2)).getNormal(new THREE.Vector3()).y).toBeGreaterThan(0.5); // seen from above
  }
});
