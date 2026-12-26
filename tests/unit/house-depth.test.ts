import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cutHoles } from '../../src/world/house-depth/holes';
import { depthKit } from '../../src/world/house-depth/parts';
import { looksOf, type Facts } from '../../src/world/house-depth/rules';

const house = (id: string, x: number): Facts => ({ id, x, z: 0, wall: 'render', paint: [0.8, 0.8, 0.78], era: 'postwar', storeys: 3, bands: false, shutters: false });

describe('house fronts with depth', () => {
  it('tells neighbours of one colour apart, the same way every time and in any order', () => {
    const row = ['a', 'b', 'c', 'd'].map((id, i) => house(id, i * 12));
    const looks = looksOf(row);
    expect([...looksOf([...row].reverse())]).toEqual([...looks]);
    for (let i = 1; i < row.length; i++) {
      const [a, b] = [looks.get(row[i - 1]!.id)!.paint, looks.get(row[i]!.id)!.paint];
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeGreaterThan(0.05);
    }
  });

  it('keeps the real colour of a house that stands alone', () => {
    expect(looksOf([house('a', 0)]).get('a')!.paint).toEqual([0.8, 0.8, 0.78]);
  });

  it('cuts an opening of the right size and leaves the winding alone', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 10, 0, 0, 10, 6, 0, 0, 6, 0]), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127, 0, 0, 127]), 3, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Int16Array([0, 0, 2560, 0, 2560, 1536, 0, 1536]), 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(16).fill(200), 4, true));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (i: number): [number, number] => [g.getAttribute('position').getX(i), g.getAttribute('position').getY(i)];
    const cut = { at, holes: [{ t0: 4, t1: 5.5, y0: 1, y1: 2.5 }, { t0: 7, t1: 8, y0: 1, y1: 2.5 }] };
    const out = cutHoles(g, new Map([[0, cut], [1, cut]]));
    const P = out.getAttribute('position');
    let area = 0;
    for (let k = 0; k < out.index!.count; k += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => out.index!.getX(k + q)) as [number, number, number];
      const twice = (P.getX(b) - P.getX(a)) * (P.getY(c) - P.getY(a)) - (P.getX(c) - P.getX(a)) * (P.getY(b) - P.getY(a));
      expect(twice).toBeGreaterThan(-1e-6);
      area += twice / 2;
    }
    expect(area).toBeCloseTo(60 - 2.25 - 1.5, 3);
  });

  it('has parts whose corners all carry what the kit shader reads', () => {
    for (const [name, g] of depthKit()) {
      const n = g.getAttribute('position').count;
      for (const a of ['normal', '_anchor', 'aOwn', '_kind']) expect(g.getAttribute(a).count, `${name} ${a}`).toBe(n);
      expect(Math.max(...Array.from(g.index!.array)), name).toBeLessThan(n);
    }
  });
});
