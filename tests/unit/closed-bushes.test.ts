// No bush has an open side: measured on the files the game loads, after closed.ts has closed them.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { hedgeWithEnds, leavesAtEnds, leavesOnCore, twigsFromBothSides } from '../../src/world/finer/closed';

type Shapes = Map<string, THREE.BufferGeometry>;
async function read(file: string): Promise<Shapes> {
  const b = readFileSync(new URL(`../../public/models/finer/${file}`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, '');
  const { meshes, nodes } = gltf.parser.json as { meshes: { name: string }[]; nodes: { mesh?: number; scale?: number[] }[] };
  const out: Shapes = new Map();
  for (const [i, m] of meshes.entries()) {
    const g = ((await gltf.parser.getDependency('mesh', i)) as THREE.Mesh).geometry;
    const [p, scale] = [g.getAttribute('position'), nodes.find((n) => n.mesh === i)?.scale?.[0] ?? 1];
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, k) => [p.getX(k) * scale, p.getY(k) * scale, p.getZ(k) * scale]).flat(), 3));
    g.computeBoundingBox();
    out.set(m.name, g);
  }
  return out;
}
/** Square metres of front faces towards a compass direction. */
function seen(g: THREE.BufferGeometry, turn: number): number {
  const [p, ix, way] = [g.getAttribute('position'), g.index!, new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn))];
  const at = (t: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(p, ix.getX(t));
  let sum = 0;
  for (let t = 0; t < ix.count; t += 3) sum += Math.max(0, at(t + 1).sub(at(t)).cross(at(t + 2).sub(at(t))).dot(way) / 2);
  return sum;
}
const sides = (g: THREE.BufferGeometry): number[] => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => seen(g, (k * Math.PI) / 4));
const triangles = (g: THREE.BufferGeometry): number => g.index!.count / 3;

let [shrubs, plants]: [Shapes, Shapes] = [new Map(), new Map()];
beforeAll(async () => void ([shrubs, plants] = await Promise.all([read('shrubs.glb'), read('plants.glb')])), 60_000);

describe('closed bushes', () => {
  it('show as much wood from one side as from the other', () => {
    const wood = [...shrubs].filter(([name]) => name.endsWith('.bark'));
    expect(wood).toHaveLength(96);
    for (const [name, g] of wood) {
      const s = sides(twigsFromBothSides(g));
      for (let k = 0; k < 4; k++) expect(Math.min(s[k]!, s[k + 4]!) / Math.max(s[k]!, s[k + 4]!), name).toBeGreaterThan(0.85);
    }
    const before = sides(shrubs.get('lilac_0.2.bark')!);
    expect(before[0]! / before[4]!).toBeLessThan(0.1); // the fault itself
  });

  it('have walls at both ends of every hedge piece', () => {
    for (const kind of [0, 1, 2])
      for (const level of [0, 1, 2]) {
        const open = plants.get(`hedge_${kind}.${level}.face`)!;
        const closed = hedgeWithEnds(open);
        // about 0.76 m wide and 1.4 m high
        for (const turn of [Math.PI / 2, -Math.PI / 2]) expect(seen(closed, turn) - seen(open, turn)).toBeGreaterThan(0.85);
        expect(seen(closed, 0)).toBeCloseTo(seen(open, 0), 3);
        const { min, max } = closed.boundingBox!;
        expect([min.x, max.x].map((v) => +v.toFixed(3))).toEqual([-1, 1]);
      }
  });

  it('hang leaves before the ends, within the width of the hedge', () => {
    const leaf = plants.get('hedge_0.0.leaf')!;
    const g = leavesAtEnds(leaf, 0.38, 22);
    expect(triangles(g) - triangles(leaf)).toBe(88);
    const p = g.getAttribute('position');
    for (let i = leaf.getAttribute('position').count; i < p.count; i++) {
      expect(Math.abs(p.getX(i))).toBeGreaterThan(0.6);
      expect(Math.abs(p.getX(i))).toBeLessThan(1.5);
      expect(Math.abs(p.getZ(i))).toBeLessThan(0.75);
    }
  });

  it('cover the core of evergreens with one card a face, and touch nothing else', () => {
    for (const [level, faces] of [[0, 80], [1, 20], [2, 20]] as const) {
      const leaf = shrubs.get(`yew_0.${level}.leaf`)!;
      const g = leavesOnCore(leaf, shrubs.get(`yew_0.${level}.bark`)!, shrubs.get('yew_0.1.leaf')!);
      expect(triangles(g) - triangles(leaf)).toBe(faces * 2);
      expect([...(g.index!.array as Uint16Array).slice(0, leaf.index!.count)]).toEqual([...(leaf.index!.array as Uint16Array)]);
    }
    const bare = shrubs.get('lilac_0.0.leaf')!;
    expect(triangles(leavesOnCore(bare, shrubs.get('lilac_0.0.bark')!, bare))).toBe(triangles(bare));
  });
});
