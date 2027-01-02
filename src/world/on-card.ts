// Shapes that never change after they are made: once a buffer is on the graphics card, three.js never reads its numbers
// again, so the copy in memory goes (switch `shapesOnCard`). What stays is the kind of numbers, how many corners there
// are and the size of the shape, all worked out before.
//
// Only for shapes nobody reads back. A ray through such a shape hits nothing. Like the pictures of the ground
// (`onceOnly` in surfaces.ts), they do not come back by themselves when the browser takes the graphics card away.
import * as THREE from 'three';
import { isOn } from '../core/switches';

function letGo(this: THREE.BufferAttribute): void {
  this.array = new (this.array.constructor as new (n: number) => THREE.TypedArray)(0);
}

/** The numbers of this shape go as soon as they are uploaded. Its bounds must be there already. */
export function onlyOnCard<T extends THREE.Mesh>(mesh: T): T {
  if (!isOn('shapesOnCard')) return mesh;
  const g = mesh.geometry;
  if (!g.boundingSphere || !g.boundingBox) throw new Error(`${mesh.name}: measure the shape before its numbers go`);
  for (const a of [g.index, ...Object.values(g.attributes)]) if (a instanceof THREE.BufferAttribute) a.onUpload(letGo);
  return mesh;
}

/** Can its corners still be read? */
export const isReadable = (g: THREE.BufferGeometry): boolean => {
  const at = g.getAttribute('position');
  return !(at instanceof THREE.BufferAttribute) || at.array.length > 0 || at.count === 0;
};
