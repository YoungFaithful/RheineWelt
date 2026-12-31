import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODIES, clearFronts, HOUSES, trodden } from '../../src/world/house-models/plan';
import { insideRing } from '../../src/world/lines';

interface Node { name: string; scale: number[]; translation: number[]; mesh: number }
interface Gltf { nodes: Node[]; bufferViews: { byteOffset: number; byteStride: number }[]; accessors: { count: number; bufferView: number; componentType: number }[]; meshes: { name: string; primitives: { indices: number; attributes: { POSITION: number } }[] }[]; materials: { name: string }[] }
const read = (file: string): Gltf => {
  const b = readFileSync(`public/models/house-models/${file}`);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf;
};
const triangles = (g: Gltf): number => g.meshes.reduce((n, m) => n + g.accessors[m.primitives[0]!.indices]!.count / 3, 0);

describe('houses with a model of their own', () => {
  it('have a detailed and a simple level within their size', () => {
    for (const h of [...HOUSES, ...BODIES]) {
      expect(triangles(read(h.near)), h.near).toBeLessThan(15000);
      expect(triangles(read(h.far)), h.far).toBeLessThan(1500);
    }
  });

  it('wear only materials that are there', () => {
    const houses = JSON.parse(readFileSync('public/textures/buildings/materials.json', 'utf8')) as object;
    const own = JSON.parse(readFileSync('public/textures/house-models/materials.json', 'utf8')) as object;
    const known = new Set([...Object.keys(houses), ...Object.keys(own), 'trim', 'paving', 'glass', 'pane']);
    for (const h of [...HOUSES, ...BODIES]) for (const f of [h.near, h.far]) for (const m of read(f).materials) expect(known.has(m.name), `${f}: ${m.name}`).toBe(true);
    for (const name of Object.keys(own)) for (const f of ['albedo', 'normal']) expect(existsSync(`public/textures/house-models/${name}/${f}.webp`)).toBe(true);
  });

  it('take away what the map has in their front garden, and nothing beside it', () => {
    const h = HOUSES[0]!;
    const [x, z] = [(h.front[0]! + h.front[4]!) / 2, (h.front[1]! + h.front[5]!) / 2];
    const at = [{ x, z }, { x: x + 40, z }];
    const f = { trees: [...at], shrubs: [...at], fences: { runs: [{ id: h.runs[0] }, { id: 'another' }] } } as unknown as Parameters<typeof clearFronts>[0];
    clearFronts(f);
    expect(f.trees).toEqual([at[1]]);
    expect(f.shrubs).toEqual([at[1]]);
    expect(f.fences!.runs.map((r) => r.id)).toEqual(['another']);
  });

  it('keep bushes and trodden ground in the front garden', () => {
    for (const h of HOUSES) {
      for (const s of h.shrubs) expect(insideRing(s.x, s.z, h.front)).toBe(true);
      const bare = trodden(h);
      expect(bare.length).toBeLessThan(400);
      for (const s of h.shrubs) expect(bare.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < c.r)).toBe(false);
    }
  });

  it('have the body of the city with no hole in it, standing in the ground', () => {
    for (const h of BODIES) {
      const file = readFileSync(`public/models/house-models/${h.far}`);
      const g = read(h.far);
      const start = 28 + file.readUInt32LE(12);
      const edges = new Map<string, { n: number; low: boolean }>();
      let [top, foot] = [-Infinity, Infinity];
      // corners less than 4 cm apart are one: the files round to whole steps
      const seen: number[][] = [];
      const name = (p: number[]): number => {
        const at = seen.findIndex((q) => Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!) < 0.04);
        return at < 0 ? seen.push(p) - 1 : at;
      };
      for (const node of g.nodes.filter((o) => o.name.startsWith('body'))) {
        const part = g.meshes[node.mesh]!.primitives[0]!;
        const [at, list] = [g.accessors[part.attributes.POSITION]!, g.accessors[part.indices]!];
        const [v, w] = [g.bufferViews[at.bufferView]!, g.bufferViews[list.bufferView]!];
        const point = (i: number): number[] => [0, 1, 2].map((k) => (file.readInt16LE(start + v.byteOffset + i * v.byteStride + k * 2) / 32767) * node.scale[k]! + node.translation[k]!);
        const corner = Array.from({ length: list.count }, (_, i) => point(list.componentType === 5123 ? file.readUInt16LE(start + w.byteOffset + i * 2) : file.readUInt32LE(start + w.byteOffset + i * 4)));
        for (let i = 0; i < corner.length; i += 3) {
          for (const [a, b] of [[i, i + 1], [i + 1, i + 2], [i + 2, i]] as const) {
            const key = [name(corner[a]!), name(corner[b]!)].sort((q, r) => q - r).join(' ');
            const e = edges.get(key) ?? { n: 0, low: corner[a]![1]! < 0.1 && corner[b]![1]! < 0.1 };
            edges.set(key, { ...e, n: e.n + 1 });
          }
          for (const p of corner.slice(i, i + 3)) [top, foot] = [Math.max(top, p[1]!), Math.min(foot, p[1]!)];
        }
      }
      expect(foot).toBeLessThan(0);
      expect(top).toBeGreaterThan(30);
      expect([...edges].filter(([k, e]) => e.n % 2 && !e.low && new Set(k.split(' ')).size > 1).map(([k]) => k)).toEqual([]);
    }
  });
});
