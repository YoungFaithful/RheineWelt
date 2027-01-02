import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fit, loadRoofKit, openings, type Kit, type Paint, type Stand } from '../../src/world/roof-kit';

const grey = [0.5, 0.5, 0.5] as const;
const paint: Paint = { front: grey, side: grey, edge: grey, metal: grey, roof: grey, frame: grey, wall: grey };
const LOOKS = ['gable-a', 'gable-b', 'gable-c', 'shed-a', 'shed-b', 'shed-c', 'flat-a', 'flat-b', 'flat-c'];
const PLANT = ['unit-a', 'unit-b', 'unit-c', 'head-a', 'head-b', 'dome-a', 'chimney-a', 'chimney-b', 'chimney-c', 'pipe-a', 'dish-a', 'mast-a', 'hatch-a', 'snow-a'];
type P3 = [number, number, number];
let kit: Kit;
beforeAll(async () => {
  const file = readFileSync('public/models/roofs/roof-kit.glb');
  vi.stubGlobal('ProgressEvent', class {});
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: InstanceType<typeof GLTFLoader>) {
    return this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  });
  kit = await loadRoofKit('');
});

const stand = (name: string, more: Partial<Stand> = {}): Stand => ({ x: 0, y: 0, z: 0, yaw: 0, w: 2, h: 1.5, rise: 0.9, more: name.startsWith('flat') ? 0 : name.startsWith('shed') ? 0.25 : 0.7, ...more });
const points = (name: string, p: Stand, windows = 1): [number, number, number][] =>
  fit(kit.get(name)!, p, windows, paint, [0, 0, 0]).flatMap(({ position: a }) => Array.from({ length: a.length / 3 }, (_, i) => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!] as [number, number, number]));

describe('roof kit', () => {
  it('holds three looks of each kind of dormer, light enough for a whole street', () => {
    expect([...kit.keys()].sort()).toEqual([...LOOKS, ...PLANT].sort());
    for (const name of LOOKS) expect(fit(kit.get(name)!, stand(name), 1, paint, [0, 0, 0]).reduce((n, f) => n + f.index.length / 3, 0)).toBeLessThan(220);
  });

  it.each(LOOKS)('%s stays between its foot and the roof of the house at any size and pitch', (name) => {
    for (const w of [1, 1.2, 4, 8]) for (const h of [0.56, 0.95, 2.2, 3.4]) for (const rise of [0.45, 1.2, 2.4]) {
      const p = stand(name, { w, h, rise });
      for (const [x, y, z] of points(name, p, Math.max(1, Math.round((w - 0.3) / 1.55)))) {
        expect(Math.abs(x)).toBeLessThan(w / 2 + 0.3);
        expect(z).toBeLessThan(0.45);
        // nothing hangs in the air behind the line where its top meets the roof, nothing goes far below
        expect(y + rise * z).toBeGreaterThan(-0.35 - 0.3 * Math.max(0, rise));
        if (z < -0.2) expect(y + rise * z).toBeLessThan(h + p.more + 0.2);
      }
    }
  });

  it.each(LOOKS)('%s ends on the roof at its back', (name) => {
    const p = stand(name), back = Math.min(...points(name, p).map(([, , z]) => z));
    const last = points(name, p).filter(([, , z]) => z < back + 0.02);
    expect(last.length).toBeGreaterThan(0);
    for (const [, y, z] of last) expect(Math.abs(y + p.rise * z)).toBeLessThan(0.12);
  });

  it('turns and moves as the houses do: 0 looks south, a quarter looks east', () => {
    const p = stand('flat-b'), here = points('flat-b', p);
    points('flat-b', { ...p, x: 10, y: 5, z: -3, yaw: Math.PI / 2 }).forEach(([x, y, z], i) => {
      const [a, b, c] = here[i]!;
      expect(x).toBeCloseTo(10 + c, 4);
      expect(y).toBeCloseTo(5 + b, 4);
      expect(z).toBeCloseTo(-3 - a, 4);
    });
  });

  it.each(LOOKS)('%s leaves its windows open', (name) => {
    const p = stand(name, { w: 3.4 });
    for (const o of openings(p, 2)) for (const f of fit(kit.get(name)!, p, 2, paint, [0, 0, 0])) for (let i = 0; i < f.index.length; i += 3) {
      const t = [0, 1, 2].map((k) => f.index[i + k]! * 3);
      const mid = [0, 1, 2].map((n) => t.reduce((sum, at) => sum + f.position[at + n]!, 0) / 3) as [number, number, number];
      if (Math.abs(mid[2]) < 0.03) expect(Math.abs(mid[0] - o.x) < o.w / 2 - 0.02 && mid[1] > o.y + 0.02 && mid[1] < o.y + o.h - 0.02).toBe(false);
    }
  });

  it.each(PLANT)('%s keeps to its size and stands on the roof', (name) => {
    for (const rise of /^(chimney|dish|hatch|snow)/.test(name) ? [0.5, 1.2] : [0]) {
      const p: Stand = { x: 0, y: 0, z: 0, yaw: 0, w: 2, h: 1.5, deep: 1.4, rise, more: 0 }, all = points(name, p, 2);
      for (const [x, y, z] of all) {
        expect(Math.abs(x)).toBeLessThan(1.35);
        expect(Math.abs(z)).toBeLessThan(1.2);
        expect(y).toBeLessThan(2.3);
      }
      // it reaches the roof: nothing floats
      expect(Math.min(...all.map(([, y, z]) => y + rise * z))).toBeLessThan(0.06);
    }
  });

  // The houses' materials draw the front of a face only: what reaches out needs a face that looks down, or sky shows through from the street.
  it.each(LOOKS)('%s has an underside wherever it reaches out', (name) => {
    const p = stand(name, { x: 0, y: 0, z: 0, yaw: 0 }), open: string[] = [], tri: P3[][] = [];
    for (const f of fit(kit.get(name)!, p, 1, paint, [0, 0, 0])) {
      const at = (i: number): [number, number, number] => [f.position[i * 3]!, f.position[i * 3 + 1]!, f.position[i * 3 + 2]!];
      for (let i = 0; i < f.index.length; i += 3) tri.push([at(f.index[i]!), at(f.index[i + 1]!), at(f.index[i + 2]!)]);
    }
    for (let x = -p.w / 2 - 0.3; x < p.w / 2 + 0.3; x += 0.0173) for (let z = -0.4; z < 0.4; z += 0.0191) {
      if (Math.abs(x) < p.w / 2 + 0.01 && z < 0.01) continue;
      let up = 0, down = 0;
      for (const [a, b, c] of tri as [P3, P3, P3][]) {
        const side = (q: number[], r: number[]): number => (r[2]! - q[2]!) * (x - q[0]!) - (r[0]! - q[0]!) * (z - q[2]!);
        const [i, j, k] = [side(a, b), side(b, c), side(c, a)];
        const y = (j * a[1]! + k * b[1]! + i * c[1]!) / (i + j + k);
        if (!(y > p.h * 0.6)) continue; // the lead on the roof
        if (i > 0 && j > 0 && k > 0) up++;
        if (i < 0 && j < 0 && k < 0) down++;
      }
      if (up && !down) open.push(`${x.toFixed(2)} ${z.toFixed(2)}`);
    }
    expect(open).toEqual([]);
  });

  // A course of bricks or slates is level, whatever the pitch and the turn of the house.
  it.each([...LOOKS, ...PLANT])('%s: courses on upright faces are level and in metres', (name) => {
    for (const f of fit(kit.get(name)!, stand(name, { yaw: 0.7, deep: 1.4 }), 1, paint, [0, 0, 0])) {
      if (f.surface === 'trim' || f.surface === 'top') continue;
      for (let i = 0; i < f.index.length; i += 3) for (const [a, b] of [[f.index[i]!, f.index[i + 1]!], [f.index[i + 1]!, f.index[i + 2]!]] as const) {
        const [m, n] = [a, b].map((q) => [0, 1, 2].map((k) => f.normal[q * 3 + k]!)) as [P3, P3];
        // upright, and one flat face: where a top runs into the roof some triangles have no size
        if (Math.abs(m[1]) > 0.02 || m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0.999) continue;
        const d = (k: number): number => f.position[a * 3 + k]! - f.position[b * 3 + k]!;
        expect((f.uv[a * 2 + 1]! - f.uv[b * 2 + 1]!) / 256).toBeCloseTo(d(1), 1);
        expect(Math.abs(f.uv[a * 2]! - f.uv[b * 2]!) / 256).toBeCloseTo(Math.hypot(d(0), d(2)), 1);
      }
    }
  });

  it('gives whole numbers for every point and faces that look out', () => {
    for (const name of [...LOOKS, ...PLANT]) for (const f of fit(kit.get(name)!, stand(name, { yaw: 0.7 }), 1, paint, [0, 0, 0])) {
      for (const a of [f.position, f.normal, f.colour, f.uv]) expect(a.every(Number.isFinite)).toBe(true);
      expect(f.colour.length / 4).toBe(f.position.length / 3);
      if (f.surface === 'top') for (let i = 1; i < f.normal.length; i += 3) if (!name.startsWith('shed-c')) expect(f.normal[i]).toBeGreaterThan(0);
    }
  });
});
