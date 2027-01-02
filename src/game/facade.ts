// Finds the wall of a house for things that hang on it (shop fronts, a lit window).
// Looks at the drawn buildings, not at the physics, which belongs to Player.
import * as THREE from 'three';
import { isReadable } from '../world/on-card';

interface WallHit {
  point: THREE.Vector3;
  /** Out of the wall, level. */
  normal: THREE.Vector3;
  distance: number;
}

export function wallAlong(scene: THREE.Scene, from: THREE.Vector3, dir: THREE.Vector3, far: number): WallHit | null {
  const world = scene.getObjectByName('world');
  if (!world) return null;
  const meshes: THREE.Object3D[] = [];
  world.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && o.name !== 'ground' && isReadable((o as THREE.Mesh).geometry)) meshes.push(o);
  });
  world.updateMatrixWorld();
  const ray = new THREE.Raycaster(from, dir.clone().normalize(), 0, far);
  ray.layers.enableAll(); // detailed houses are on a layer of their own
  for (const hit of ray.intersectObjects(meshes, false)) {
    if (!hit.face) continue;
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (Math.abs(normal.y) > 0.3) continue; // a roof or the ground
    normal.setY(0).normalize();
    if (normal.dot(dir) > 0) normal.negate();
    return { point: hit.point, normal, distance: hit.distance };
  }
  return null;
}
