// Placeholder figures until real models arrive. They follow the model rules
// (src/core/models.ts): metres, y up, facing −z, origin at the feet (people)
// or on the ground between the wheels (vehicles).
import * as THREE from 'three';
import { builder } from './shapes';
import { own } from '../vehicles/let-go';

export function makePersonPlaceholder(color: THREE.ColorRepresentation, skin: THREE.ColorRepresentation = 0xe8c4a0): THREE.Group {
  const g = new THREE.Group();
  const cloth = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2c3140 });
  const skinMat = new THREE.MeshLambertMaterial({ color: skin });
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.68, 3, 8);
  const { add, box } = builder(g);
  for (const x of [-0.11, 0.11]) add(legGeo, dark, x, 0.425);
  add(new THREE.CapsuleGeometry(0.2, 0.36, 4, 12), cloth, 0, 1.16).scale.set(1.15, 1, 0.75);
  const armGeo = new THREE.CapsuleGeometry(0.065, 0.5, 3, 8);
  for (const x of [-0.3, 0.3]) add(armGeo, cloth, x, 1.13);
  add(new THREE.SphereGeometry(0.125, 14, 10), skinMat, 0, 1.62);
  box(0.045, 0.045, 0.07, 0, 1.61, -0.13, skinMat); // the nose shows which way the figure faces (−z)
  return g;
}

interface CarPlaceholder {
  group: THREE.Group;
  /** Everything but the wheels. */
  body: THREE.Group;
  /** Front left, front right, rear left, rear right. Positioned by the Player every frame. */
  wheels: THREE.Object3D[];
}

export function makeCarPlaceholder(color: THREE.ColorRepresentation, wheelRadius = 0.35): CarPlaceholder {
  const group = new THREE.Group();
  const paint = own(new THREE.MeshLambertMaterial({ color }));
  const glass = own(new THREE.MeshLambertMaterial({ color: 0x1d2a36 }));
  const rubber = own(new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
  const light = own(new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  const tail = own(new THREE.MeshBasicMaterial({ color: 0xb01818 }));
  const shell = new THREE.Group();
  group.add(shell);
  const { box } = builder(shell);
  box(1.8, 0.62, 4.1, 0, 0.72, 0, paint);
  box(1.6, 0.52, 2.1, 0, 1.28, 0.25, glass);
  box(1.62, 0.06, 2.0, 0, 1.56, 0.25, paint);
  for (const x of [-0.6, 0.6]) {
    box(0.4, 0.14, 0.05, x, 0.78, -2.06, light);
    box(0.4, 0.12, 0.05, x, 0.82, 2.06, tail);
  }
  const tyre = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.24, 16);
  tyre.rotateZ(Math.PI / 2);
  const wheels = [0, 1, 2, 3].map(() => builder(group).add(tyre, rubber));
  return { group, body: shell, wheels };
}
