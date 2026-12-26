// The indicators of vehicles made in code: their amber glass, drawn as one material, is parted into left and right, each
// with a light of its own. Done while the vehicle is built: dents keep the shapes they find and give them back later.
import * as THREE from 'three';
import { MAT } from './sketch';

type Side = 'ind_l' | 'ind_r';

/** Only the triangles on one side of the vehicle's middle, seen in the space of `body`; left is where x is below nought. */
function half(from: THREE.BufferGeometry, place: THREE.Matrix4, left: boolean): THREE.BufferGeometry | null {
  const at = from.getAttribute('position');
  const count = from.index?.count ?? at.count;
  const corner = (i: number): number => from.index?.getX(i) ?? i;
  const p = new THREE.Vector3();
  const kept: number[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const three = [corner(i), corner(i + 1), corner(i + 2)];
    const x = three.reduce((sum, k) => sum + p.fromBufferAttribute(at, k).applyMatrix4(place).x, 0);
    if (x < 0 === left) kept.push(...three);
  }
  return kept.length ? from.clone().setIndex(kept) : null;
}

export function turnLamps(body: THREE.Object3D): Partial<Record<Side, THREE.MeshStandardMaterial>> {
  const glass: THREE.Mesh[] = [];
  body.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === MAT.lampAmber && glass.push(o as THREE.Mesh));
  if (!glass.length) return {};
  const light = (): THREE.MeshStandardMaterial => {
    const m = MAT.lampAmber.clone();
    m.emissive.set(0xff8a10);
    m.emissiveIntensity = 0;
    return m;
  };
  const lamps = { ind_l: light(), ind_r: light() };
  body.updateWorldMatrix(true, true);
  const back = body.matrixWorld.clone().invert();
  for (const mesh of glass) {
    const place = back.clone().multiply(mesh.matrixWorld);
    const [left, right] = [half(mesh.geometry, place, true), half(mesh.geometry, place, false)];
    if (left && right) {
      const other = mesh.clone(false);
      Object.assign(other, { geometry: right, material: lamps.ind_r });
      mesh.parent!.add(other);
    }
    Object.assign(mesh, { geometry: left ?? right ?? mesh.geometry, material: left ? lamps.ind_l : lamps.ind_r });
  }
  return lamps;
}
