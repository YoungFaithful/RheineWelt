import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Passages, passageTable, SQUARE, type Carve } from '../../src/world/passages';

let seed = 7;
const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const boxAt = (x: number, z: number, half: [number, number] = [2 + random() * 20, 1 + random() * 4]): Carve => {
  const a = random() * Math.PI * 2;
  return { structure: 'p', centre: [x, z], along: [Math.cos(a), Math.sin(a)], half, y: [30, 34] };
};
const inside = (x: number, z: number, y: number, [cx, cz, ux, uz, h0, h1, y0, y1]: number[]): boolean => {
  const [dx, dz] = [x - cx!, z - cz!];
  return Math.abs(dx * ux! + dz * uz!) < h0! && Math.abs(-dx * uz! + dz * ux!) < h1! && y > y0! && y < y1!;
};

/** What the shader does. */
function read(t: ReturnType<typeof passageTable>, x: number, z: number, y: number): { tested: number; open: boolean } {
  const [i, j] = [Math.floor((x - t.x0) / SQUARE), Math.floor((z - t.z0) / SQUARE)];
  if (i < 0 || j < 0 || i >= t.nx || j >= t.nz) return { tested: 0, open: false };
  const k = (j * t.nx + i) * 4;
  const [first, n] = [t.data[k]!, t.data[k + 1]!];
  let open = false;
  for (let q = 0; q < n; q++) open ||= inside(x, z, y, [...t.data.subarray((first + q * 2) * 4, (first + q * 2) * 4 + 8)]);
  return { tested: n, open };
}

describe('passages through houses', () => {
  // a crowded tile with 110 boxes and 1,300 more over 20 x 20 tiles
  const crowded = Array.from({ length: 110 }, () => boxAt(-7500 + random() * 500, -7500 + random() * 500));
  const boxes = [...crowded, ...Array.from({ length: 1300 }, () => boxAt(-10000 + random() * 10000, -10000 + random() * 10000))];
  const table = passageTable(boxes);

  it('cuts exactly where a box is, none is left out', () => {
    let open = 0;
    for (let k = 0; k < 40000; k++) {
      const b = boxes[k % boxes.length]!;
      const [x, z, y] = [b.centre[0] + (random() - 0.5) * 50, b.centre[1] + (random() - 0.5) * 50, 29 + random() * 6];
      const should = boxes.some((c) => inside(x, z, y, [...c.centre, ...c.along, ...c.half, ...c.y]));
      expect(read(table, x, z, y).open).toBe(should);
      if (should) open++;
    }
    expect(open).toBeGreaterThan(1000);
  });

  it('a pixel tests only the boxes near it, also in the crowded tile', () => {
    let [most, sum, n] = [0, 0, 0];
    for (let x = -7500; x < -7000; x += 5) {
      for (let z = -7500; z < -7000; z += 5) {
        const { tested } = read(table, x, z, 32);
        most = Math.max(most, tested);
        sum += tested;
        n++;
      }
    }
    expect(most).toBeLessThan(20);
    expect(sum / n).toBeLessThan(6);
  });

  it('counts the boxes per tile; houses without one keep the plain look', () => {
    const p = new Passages([boxAt(100, 100, [5, 2]), boxAt(490, 100, [30, 2]), boxAt(2000, 100, [5, 2])]);
    const tile = (x: number): THREE.Box3 => new THREE.Box3(new THREE.Vector3(x, 30, 0), new THREE.Vector3(x + 500, 50, 500));
    expect(p.count(tile(0))).toBe(2);
    expect(p.count(tile(1000))).toBe(0);
    const plain = new THREE.MeshStandardMaterial();
    p.add(plain);
    const wall = (space: THREE.Box3): THREE.Material => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), plain);
      p.fit(m, space);
      return m.material;
    };
    expect(wall(tile(1000))).toBe(plain);
    const cut = wall(tile(0));
    expect(cut).not.toBe(plain);
    expect(wall(tile(1750))).toBe(cut); // one look for all, whatever tiles are there
    expect(p.samples.children.length).toBe(2);
  });

  it('a world without boxes changes nothing', () => {
    const p = new Passages([]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const plain = m.material;
    p.add(plain);
    p.fit(m, new THREE.Box3(new THREE.Vector3(-1e5, -1e5, -1e5), new THREE.Vector3(1e5, 1e5, 1e5)));
    expect(m.material).toBe(plain);
  });
});
