// The one shape of all far trees.
import type * as THREE from 'three';
import { geometryOf } from '../meshes';

/** A round crown that narrows to a point on the ground: three rings of five, 30 triangles, one metre high and wide. */
export function crownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (const [y, r, up, turn] of [[0.26, 0.74, -0.45, 0], [0.6, 1, 0.25, 0.5], [0.9, 0.56, 1.4, 0]] as const) {
    for (let k = 0; k < 5; k++) {
      const a = ((k + turn) / 5) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      nrm.push(Math.cos(a), up, Math.sin(a));
    }
  }
  pos.push(0, 1, 0, 0, 0, 0);
  nrm.push(0, 1, 0, 0, -1, 0);
  for (let k = 0; k < 5; k++) {
    const n = (k + 1) % 5;
    // the middle ring is turned by half a step
    idx.push(k, 5 + k, n, n, 5 + k, 5 + n, 5 + k, 10 + n, 5 + n, 5 + k, 10 + k, 10 + n, 10 + k, 15, 10 + n, k, n, 16);
  }
  const g = geometryOf({ position: [pos, 3], normal: [nrm, 3] }, idx);
  g.computeBoundingSphere();
  return g;
}

/** The same outline for tiles far away, where a tree is a few pixels high: one ring of five between two points, 10 triangles. */
export function farCrownGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    pos.push(Math.cos(a) * 1.08, 0.55, Math.sin(a) * 1.08);
    nrm.push(Math.cos(a), 0.4, Math.sin(a));
    const n = (k + 1) % 5;
    idx.push(k, 5, n, k, n, 6);
  }
  pos.push(0, 1.06, 0, 0, 0, 0);
  nrm.push(0, 1, 0, 0, -1, 0);
  const g = geometryOf({ position: [pos, 3], normal: [nrm, 3] }, idx);
  g.computeBoundingSphere();
  return g;
}
