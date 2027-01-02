import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { StreetWear } from '../../src/world/street-wear/rule';
import { mergePieces } from '../../src/world/streets';

/** A strip of two squares along x, as the bake writes it: normals and weights as whole numbers. */
function strip(y: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const corners = [0, 1, 2].flatMap((x) => [[x * 10, y, 0], [x * 10, y, 10]]);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(corners.flat()), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(corners.flatMap((_, i) => [i === 0 ? -128 : 0, 127, i])), 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(corners.flatMap(([x, , z]) => [x! / 4, z! / 4])), 2));
  g.setAttribute('uv1', new THREE.BufferAttribute(new Uint8Array(corners.flatMap((_, i) => [i * 40, 255 - i])), 2, true));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);
  return g;
}
const all = [0, 3, 6, 9];

/** The same numbers between each other in one list. */
function interleaved(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry().setIndex(g.index);
  for (const [name, a] of Object.entries(g.attributes)) {
    const list = (a.array as Int8Array).slice(0, 0).constructor as Int8ArrayConstructor;
    const wide = new list(a.count * (a.itemSize + 2));
    for (let v = 0; v < a.count; v++) for (let c = 0; c < a.itemSize; c++) wide[v * (a.itemSize + 2) + 1 + c] = a.array[v * a.itemSize + c]!;
    out.setAttribute(name, new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(wide, a.itemSize + 2), a.itemSize, 1, a.normalized));
  }
  return out;
}
const lists = (g: THREE.BufferGeometry): unknown => [Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, Array.from(a.array)])), Array.from(g.index!.array)];

describe('the pieces of a chunk in one geometry', () => {
  it('keeps every corner once for each piece and says what it was', () => {
    const [a, b] = [strip(1), strip(5)];
    const g = mergePieces([{ geometry: a, kind: 3, tris: all }, { geometry: b, kind: 4, tris: [6, 9], rust: new Uint8Array([9, 8, 7, 6, 5, 4]) }, { geometry: a, kind: 5, tris: [0] }]);
    expect(g.getAttribute('position').count).toBe(6 + 4 + 3);
    for (let n = 0; n < 12; n++) { // the first piece is the strip as it was
      const [k, v] = [g.index!.getX(n), a.index!.getX(n)];
      for (const [to, from] of [['position', 'position'], ['aUv', 'uv']] as const) expect(g.getAttribute(to).getX(k)).toBe(a.getAttribute(from).getX(v));
      expect(g.getAttribute('normal').getZ(k)).toBe(a.getAttribute('normal').getZ(v));
      expect([0, 1, 2, 3].map((c) => g.getAttribute('aStreet').array[k * 4 + c])).toEqual([3, v * 40, 255 - v, 0]);
    }
    expect([0, 1, 2, 3].map((k) => g.getAttribute('aStreet').array[(6 + k) * 4 + 3])).toEqual([7, 6, 5, 4]);
    const [box, sphere] = [g.boundingBox!.clone(), g.boundingSphere!.clone()];
    g.computeBoundingBox();
    g.computeBoundingSphere();
    expect(box.equals(g.boundingBox!) && sphere.equals(g.boundingSphere!)).toBe(true);
  });

  it('reads lists with other numbers in between just the same', () => {
    expect(lists(mergePieces([{ geometry: interleaved(strip(1)), kind: 3, tris: all }]))).toEqual(lists(mergePieces([{ geometry: strip(1), kind: 3, tris: all }])));
  });

  it('keeps a corner on the seam of two streets once for each of them, whatever the order', () => {
    const wear = new StreetWear([{ id: 'a', class: 'secondary', width: 7, name: 'a', line: [0, 5, 10, 5] }, { id: 'b', class: 'residential', width: 5, name: 'b', line: [10, 5, 20, 5] }]);
    const [a, b] = wear.ways;
    const g = mergePieces([{ geometry: strip(0), kind: 1, tris: [0, 6, 3, 9], worn: { wear, ways: [a!, b!, a!, b!] } }, { geometry: strip(0), kind: 2, tris: all }]);
    expect(g.getAttribute('position').count).toBe(4 + 4 + 6);
    const lanes = (from: number): number[] => [0, 1, 2, 3, 4, 5].map((n) => g.getAttribute('aRoad').array[g.index!.getX(from + n) * 4 + 1]!);
    const [ofA, ofB] = [wear.bytes(a!)[1], wear.bytes(b!)[1]];
    expect([...lanes(0), ...lanes(6)]).toEqual([ofA, ofA, ofA, ofB, ofB, ofB, ofA, ofA, ofA, ofB, ofB, ofB]);
  });
});
