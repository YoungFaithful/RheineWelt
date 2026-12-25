// The lorry in the traffic: a shape like those of the vehicle pack, and the player's own once taken.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { kindOfModel } from '../../src/player/parked';
import { BIKES, LORRIES } from '../../src/traffic/kinds';
import { shapeOf } from '../../src/traffic/shapes';
import { kindOf } from '../../src/vehicles/kinds';

describe('the lorry', () => {
  it('has wheels, lamps and paint as the traffic draws them, is as large as its box, and is plain far away', () => {
    const kind = LORRIES[0]!;
    const { near, far } = shapeOf('lorry')!;
    near.updateMatrixWorld(true);
    for (const n of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) expect(near.getObjectByName(n), n).toBeTruthy();
    const names = new Set<string>();
    const box = new THREE.Box3();
    const triangles = (root: THREE.Object3D): number => {
      let sum = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const material = m.material as THREE.Material;
        names.add(material.name).add((material.userData.night as string | undefined) ?? '');
        sum += (m.geometry.index ?? m.geometry.getAttribute('position')).count / 3;
        if (root === near && material.name !== 'contact_shadow') box.expandByObject(m);
      });
      return sum;
    };
    expect(triangles(near)).toBeLessThan(20_000);
    for (const n of ['paint', 'contact_shadow', 'head', 'tail', 'brake']) expect(names.has(n), n).toBe(true);
    expect(triangles(far)).toBeLessThan(600);
    expect(box.max.y).toBeCloseTo(kind.height, 1);
    expect(box.max.z - box.min.z).toBeLessThan(kind.length + 0.7);
    expect(box.min.y).toBeGreaterThan(-0.05);
  });
  it('moped and motorbike: somebody on them, two wheels on the ground, lamps, and bare without him', () => {
    for (const kind of BIKES) {
      const { near, far, bare } = shapeOf(kind.id)!;
      const names = new Set<string>();
      let small = 0;
      near.updateMatrixWorld(true);
      near.traverse((o) => (o as THREE.Mesh).isMesh && names.add(((o as THREE.Mesh).material as THREE.Material).userData.night as string));
      far.traverse((o) => (o as THREE.Mesh).isMesh && (small += ((o as THREE.Mesh).geometry.index ?? (o as THREE.Mesh).geometry.getAttribute('position')).count / 3));
      for (const n of ['head', 'tail', 'brake']) expect(names.has(n), `${kind.id} ${n}`).toBe(true);
      for (const [n, z] of [['wheel_fl', -kind.front], ['wheel_rl', kind.rear]] as const) expect(near.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()).z).toBeCloseTo(z, 1);
      const [size, without] = [near, bare!].map((o) => new THREE.Box3().setFromObject(o));
      expect(size!.max.y).toBeCloseTo(kind.height, 1);
      expect(without!.max.y).toBeLessThan(size!.max.y - 0.2);
      expect(size!.min.y).toBeGreaterThan(-0.05);
      expect(size!.max.z - size!.min.z).toBeLessThan(kind.length + 0.35);
      expect(small).toBeLessThan(700);
      expect(kindOf(kindOfModel(kind.id)).id).toBe(kind.id);
    }
  });
  it('is the player\'s own once taken', () => {
    expect(kindOf(kindOfModel('lorry')).id).toBe('lorry');
  });
});
