// The stand of a two-wheeler: down when it is parked, folded back along the frame while somebody rides.
import * as THREE from 'three';
import type { TwoWheeler } from '../two-wheeler';
import { Sketch, type V3 } from '../sketch';

/** Radians from standing to folded; the foot goes to the back and up. */
const FOLDED = -1.35;

/** Turns with `ridden`, not at once. */
export class Kickstand {
  readonly root = new THREE.Group();
  private up = 0;

  constructor(leg: THREE.Object3D, pivot: THREE.Vector3) {
    this.root.name = 'kickstand';
    this.root.position.copy(pivot);
    leg.position.sub(pivot);
    this.root.add(leg);
  }

  step(ridden: boolean, dt: number): void {
    this.up += ((ridden ? 1 : 0) - this.up) * (1 - Math.exp(-9 * dt));
    this.root.rotation.x = FOLDED * this.up;
  }
}

/** A leg made here, from its joint to its foot. */
export const legStand = (mat: THREE.Material, joint: V3, foot: V3, r: number): Kickstand => new Kickstand(new Sketch().tube(mat, joint, foot, r).build('leg'), new THREE.Vector3(...joint));

/** The stand of a file, which is one piece with others in `mesh`: the piece that reaches lowest is taken out of it. */
export function standOutOf(mesh: THREE.Mesh): Kickstand | null {
  const g = mesh.geometry;
  const at = g.getAttribute('position');
  const index = g.index;
  if (!index || !mesh.parent) return null;
  // points that share a place or a triangle belong together
  const of = Array.from({ length: at.count }, (_, i) => i);
  const root = (i: number): number => {
    while (of[i] !== i) i = of[i]!;
    return i;
  };
  const places = new Map<string, number>();
  let low = 0;
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map((c) => c.toFixed(4)).join();
    const same = places.get(key);
    if (same === undefined) places.set(key, i);
    else of[root(i)] = root(same);
    if (at.getY(i) < at.getY(low)) low = i;
  }
  for (let i = 0; i < index.count; i += 3) for (const k of [1, 2]) of[root(index.getX(i))] = root(index.getX(i + k));
  const [leg, rest]: number[][] = [[], []];
  for (let i = 0; i < index.count; i += 3) (root(index.getX(i)) === root(low) ? leg! : rest!).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  if (!leg!.length || !rest!.length) return null;
  const part = (list: number[]): THREE.BufferGeometry => {
    const p = g.clone();
    p.setIndex(list);
    return p;
  };
  const cut = mesh.clone();
  cut.geometry = part(leg!);
  mesh.geometry = part(rest!);
  // the joint: its highest point
  let top = leg![0]!;
  for (const i of leg!) if (at.getY(i) > at.getY(top)) top = i;
  mesh.updateMatrix();
  const stand = new Kickstand(cut, new THREE.Vector3().fromBufferAttribute(at, top).applyMatrix4(mesh.matrix));
  mesh.parent.add(stand.root);
  return stand;
}

export const riddenOf = (car: unknown): boolean => (car as TwoWheeler).ridden;
