// Sheets of a street file as geometry to cut, and back. Pure.
import * as THREE from 'three';
import type { Sheet } from './glb';

export function geometryOf(s: Sheet): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a, size] of [['position', s.position, 3], ['normal', s.normal, 3], ['uv', s.uv, 2], ['uv1', s.uv1, 2]] as const) g.setAttribute(name, new THREE.BufferAttribute(a, size));
  return g.setIndex(new THREE.BufferAttribute(s.index, 1));
}
export function sheetOf(kind: string, g: THREE.BufferGeometry): Sheet {
  const all = g.index!.array;
  const index: number[] = [];
  // what was cut out lies in the list as triangles without a face
  for (let k = 0; k < all.length; k += 3) if (all[k] !== all[k + 1] && all[k + 1] !== all[k + 2]) index.push(all[k]!, all[k + 1]!, all[k + 2]!);
  const of = (name: string): Float32Array => Float32Array.from(g.getAttribute(name).array);
  return { kind, position: of('position'), normal: of('normal'), uv: of('uv'), uv1: of('uv1'), index: Uint32Array.from(index) };
}
export function joined(parts: readonly Sheet[]): Sheet[] {
  if (!parts.length) return [];
  const all = { position: [] as number[], normal: [] as number[], uv: [] as number[], uv1: [] as number[], index: [] as number[] };
  for (const s of parts) {
    const from = all.position.length / 3;
    for (const k of ['position', 'normal', 'uv'] as const) for (const v of s[k]) all[k].push(v);
    // clean and whole: the masks of slabs mean dirt at walls
    for (let i = 0; i < s.uv1.length; i += 2) all.uv1.push(0, 1);
    for (const v of s.index) all.index.push(v + from);
  }
  return [{ kind: parts[0]!.kind, position: Float32Array.from(all.position), normal: Float32Array.from(all.normal), uv: Float32Array.from(all.uv), uv1: Float32Array.from(all.uv1), index: Uint32Array.from(all.index) }];
}
