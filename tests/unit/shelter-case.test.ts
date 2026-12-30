import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CASE, PAPER_GAP, buildCase, caseShapes } from '../../src/world/dressing/reasons/shelter-case';

describe('the poster case of a shelter', () => {
  it('has the pane before the paper and inside the depth of the frame', () => {
    expect(CASE.pane).toBeGreaterThan(PAPER_GAP + 0.01);
    expect(CASE.pane).toBeLessThan(CASE.deep);
  });
  it('faces outwards on every side: each triangle turns the way its normal says', () => {
    for (const { p, n, i } of Object.values(caseShapes())) {
      const at = (k: number): THREE.Vector3 => new THREE.Vector3(...(p.slice(k * 3, k * 3 + 3) as [number, number, number]));
      for (let t = 0; t < i.length; t += 3) {
        const [a, b, c] = [at(i[t]!), at(i[t + 1]!), at(i[t + 2]!)];
        const up = b.sub(a).cross(c.sub(a)).normalize();
        expect(up.dot(new THREE.Vector3(...(n.slice(i[t]! * 3, i[t]! * 3 + 3) as [number, number, number])))).toBeCloseTo(1, 5);
      }
    }
  });
  it('joins the meshes the shelter has: same attributes, no mesh more', () => {
    const plain = (): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(0.5), 4));
      return g;
    };
    const meshes = new Map(['near', 'far'].flatMap((l) => [[`shelter.${l}.opaque`, plain()], [`shelter.${l}.glass`, plain()]] as const));
    const look = new THREE.MeshStandardMaterial();
    buildCase(meshes, look);
    expect(look.vertexColors).toBe(true);
    // the panes of the shelter keep their colour, the one before the paper is darker
    const colour = meshes.get('shelter.near.glass')!.getAttribute('color');
    expect(colour.getX(0)).toBe(1);
    expect(colour.getX(colour.count - 1)).toBeLessThan(0.5);
    expect(meshes.size).toBe(4);
    for (const g of meshes.values()) {
      expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position', 'uv']);
      for (const a of Object.values(g.attributes)) expect(a.count).toBe(g.getAttribute('position').count);
      expect(Math.max(...Array.from(g.index!.array))).toBeLessThan(g.getAttribute('position').count);
    }
  });
});
