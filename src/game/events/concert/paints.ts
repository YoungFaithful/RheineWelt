// The four materials of the concert. Made while the game loads and drawn once then, so that no shader has to be built in
// the evening; the hall itself is built only when somebody goes in.
import * as THREE from 'three';
import { warmUp } from '../../../world/night/dark';
import { glowMaterial } from './glow';

export interface Paints {
  /** All that stands: the light is in the colours. */
  flat: THREE.MeshBasicMaterial;
  guests: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  /** One more of the kind for all that is printed: cloths, screens, flags, signs. */
  printed(): THREE.MeshBasicMaterial;
}

export function createPaints(scene: THREE.Scene): Paints {
  const flat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });
  flat.name = 'concert flat';
  const guests = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  guests.name = 'concert guests';
  const black = new THREE.DataTexture(new Uint8Array([20, 4, 4, 255]), 1, 1);
  black.needsUpdate = true;
  const printed = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ map: black, vertexColors: true, side: THREE.DoubleSide, fog: false });
  const glow = glowMaterial();

  // nothing to see: all corners in one point
  const dot = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['color', 3], ['uv', 2]] as const) dot.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  const some = new THREE.InstancedMesh(dot, guests, 1);
  some.setColorAt(0, new THREE.Color());
  for (const mesh of [new THREE.Mesh(dot, flat), some, new THREE.Mesh(dot, glow), new THREE.Mesh(dot, printed())]) {
    mesh.name = 'concert warm-up';
    mesh.userData.shadow = 'none';
    scene.add(warmUp(mesh));
  }
  return { flat, guests, glow, printed };
}
