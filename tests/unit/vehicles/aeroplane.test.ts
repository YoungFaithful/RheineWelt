// The plane with the rounded hull: from the pilot's eye nothing lies before the live instruments (src/player/inside/flight.ts).
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { aeroplaneView } from '../../../src/vehicles/models/aeroplane';

it('keeps the view from the pilot\'s eye to his instruments free', () => {
  const view = aeroplaneView();
  view.body.updateMatrixWorld(true);
  const eye = new THREE.Vector3(-0.2, 1.71, -0.44);
  // what the live instruments take the place of
  const gone = new THREE.Box3(new THREE.Vector3(-0.435, 1.15, -1.125), new THREE.Vector3(0.435, 1.53, -0.8));
  const meshes: THREE.Mesh[] = [];
  view.body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).transparent || m.isMesh && (m.material as THREE.Material).name === 'glass') meshes.push(m);
  });
  const before: string[] = [];
  for (const x of [-0.28, -0.13, 0.02]) for (const y of [1.29, 1.37, 1.45]) {
    const to = new THREE.Vector3(x, y, -1.04).sub(eye);
    const far = to.length();
    for (const hit of new THREE.Raycaster(eye, to.normalize(), 0.02, far).intersectObjects(meshes, false)) {
      const p = (hit.object as THREE.Mesh).geometry.getAttribute('position');
      const corners = [hit.face!.a, hit.face!.b, hit.face!.c].map((i) => new THREE.Vector3().fromBufferAttribute(p, i));
      if (!corners.every((c) => gone.containsPoint(c))) before.push(`${x} ${y}: ${hit.point.toArray().map((v) => v.toFixed(2)).join()}`);
    }
  }
  expect(before).toEqual([]);
});
