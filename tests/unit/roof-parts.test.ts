import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildParts, partsInSteps, readParts, takeColours, tightRows, under, windowsIn, type Pane, type RoofPart } from '../../src/world/roof-parts';
import { atMost, picture, setStreaming } from '../../src/world/tiles/pace';

const DIR = 'regions/de-0211-duesseldorf/content/roof-parts';
const files = readdirSync(DIR).filter((f) => f.endsWith('.bin'));
const read = (f: string): RoofPart[] => {
  const [ix, iz] = f.slice(0, -4).split('_').map(Number) as [number, number];
  return readParts(new Uint8Array(readFileSync(`${DIR}/${f}`)).buffer, ix * 500, iz * 500);
};
const dormer = (over: Partial<RoofPart> = {}): RoofPart => ({ kind: 'flat', chunk: '00', x: 100, y: 50, z: 200, yaw: 0, w: 1.6, h: 1.4, deep: 1.7, rise: 0.8, more: 0, colour: [0.2, 0.1, 0.1], roof: 'tiles', own: 0.2, ...over });
const material = (): THREE.Material => new THREE.MeshBasicMaterial();
const mats = { trim: material(), tiles: material(), bitumen: material(), far: material() };
const boxes = (part: string, panes: readonly Pane[]): THREE.Object3D => Object.assign(new THREE.Object3D(), { name: part, userData: { panes } });
const triangles = (m: THREE.Mesh): THREE.Triangle[] => {
  const [p, i, v] = [m.geometry.getAttribute('position') as THREE.BufferAttribute, m.geometry.index!, (k: number) => new THREE.Vector3().fromBufferAttribute(p, i.getX(k)).applyMatrix4(m.matrix)];
  return Array.from({ length: i.count / 3 }, (_, t) => new THREE.Triangle(v(t * 3), v(t * 3 + 1), v(t * 3 + 2)));
};

describe('parts on the roofs', () => {
  it.each(files)('%s holds parts of sensible size near its square', (f) => {
    const [ix, iz] = f.slice(0, -4).split('_').map(Number) as [number, number];
    const parts = read(f);
    for (const p of parts) {
      expect(p.x > ix * 500 - 75 && p.x < ix * 500 + 575 && p.z > iz * 500 - 75 && p.z < iz * 500 + 575).toBe(true);
      expect(p.y).toBeGreaterThan(30);
      expect(p.w >= 0.75 && p.h >= 0.5).toBe(true);
      const plant = p.kind === 'unit' || p.kind === 'head';
      expect(plant ? p.w <= 12.75 && p.h < 6 : p.w <= 12.05 && p.h <= 3.5 && p.rise > 0.4).toBe(true);
      expect(p.chunk).toMatch(/^[0-3][0-3]$/);
      if (p.kind === 'shed') expect(p.more).toBeLessThan(p.rise);
    }
  });

  it('has no two parts in one place, also over the edges of the squares', () => {
    const all = files.flatMap(read);
    const box = (p: RoofPart): [number, number][] => {
      const [f, b] = p.kind === 'unit' || p.kind === 'head' ? [p.deep / 2, -p.deep / 2] : [0, -p.deep];
      return ([[p.w / 2, f], [-p.w / 2, f], [-p.w / 2, b], [p.w / 2, b]] as const).map(([r, o]) => [p.x + Math.cos(p.yaw) * r + Math.sin(p.yaw) * o, p.z - Math.sin(p.yaw) * r + Math.cos(p.yaw) * o]);
    };
    const area = (q: readonly [number, number][]): number => Math.abs(q.reduce((s, [x, z], i) => s + x * q[(i + 1) % q.length]![1] - q[(i + 1) % q.length]![0] * z, 0)) / 2;
    // cuts one outline with the sides of the other
    const common = (a: [number, number][], b: [number, number][]): number => {
      const way = Math.sign(b.reduce((s, [x, z], i) => s + x * b[(i + 1) % 4]![1] - b[(i + 1) % 4]![0] * z, 0));
      let left = a;
      for (let i = 0; i < 4 && left.length; i++) {
        const [[x0, z0], [x1, z1]] = [b[i]!, b[(i + 1) % 4]!];
        const side = ([x, z]: [number, number]): number => way * ((x1 - x0) * (z - z0) - (z1 - z0) * (x - x0));
        left = left.flatMap((p, k) => {
          const q = left[(k + 1) % left.length]!, [s, t] = [side(p), side(q)], cut: [number, number][] = s >= 0 ? [p] : [];
          if (s >= 0 !== t >= 0) cut.push([p[0] + ((q[0] - p[0]) * s) / (s - t), p[1] + ((q[1] - p[1]) * s) / (s - t)]);
          return cut;
        });
      }
      return left.length ? area(left) : 0;
    };
    const cells = new Map<string, RoofPart[]>();
    const bad: string[] = [];
    for (const p of all) {
      const [i, k] = [Math.floor(p.x / 15), Math.floor(p.z / 15)], a = box(p);
      for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) for (const q of cells.get(`${i + u} ${k + v}`) ?? []) {
        const b = box(q);
        if (common(a, b) > 0.12 * Math.min(area(a), area(b))) bad.push(`${p.kind} and ${q.kind} at ${p.x.toFixed(1)} ${p.z.toFixed(1)}`);
      }
      const key = `${i} ${k}`;
      cells.set(key, [...(cells.get(key) ?? []), p]);
    }
    expect(bad).toEqual([]);
  });

  it('has a wall to the street, sides, and a top that ends in the slope', () => {
    const { near, far } = buildParts([dormer()], mats, boxes);
    const body = triangles(near[0] as THREE.Mesh);
    const facing = (d: THREE.Vector3): number => body.filter((t) => t.getNormal(new THREE.Vector3()).dot(d) > 0.9).reduce((s, t) => s + t.getArea(), 0);
    // south, where it looks; the hole for the window is not in it
    expect(facing(new THREE.Vector3(0, 0, 1))).toBeGreaterThan(0.8);
    expect(facing(new THREE.Vector3(0, 0, -1))).toBe(0);
    expect(facing(new THREE.Vector3(1, 0, 0))).toBeCloseTo(facing(new THREE.Vector3(-1, 0, 0)), 3);
    const top = triangles(near[1] as THREE.Mesh);
    expect(top.every((t) => t.getNormal(new THREE.Vector3()).y > 0.9)).toBe(true);
    const back = Math.min(...top.flatMap((t) => [t.a.z, t.b.z, t.c.z]));
    const height = Math.max(...top.flatMap((t) => [t.a.y, t.b.y, t.c.y]));
    expect(50 + 0.8 * (200 - back)).toBeCloseTo(height, 1);
    expect(far!.geometry.getAttribute('_win')).toBeTruthy();
  });

  it.each(['gable', 'shed', 'flat'] as const)('%s: from below no sky shows through the edge of its top', (kind) => {
    const { near } = buildParts([dormer({ kind, more: kind === 'flat' ? 0 : 0.3 })], mats, boxes);
    const ray = new THREE.Raycaster();
    ray.layers.enableAll();
    for (const o of near) o.updateMatrixWorld(true);
    // before the front, and beside the cheeks
    for (const [x, z] of [[-0.79, 0.06], [-0.4, 0.06], [-0.01, 0.06], [0.01, 0.06], [0.4, 0.06], [0.79, 0.06], [-0.83, -0.2], [0.83, -0.2]] as const) {
      ray.set(new THREE.Vector3(100 + x, 50, 200 + z), new THREE.Vector3(0, 1, 0));
      expect(ray.intersectObjects(near.filter((o) => o instanceof THREE.Mesh)).length, `${x} m from the middle, ${z} m before the front`).toBeGreaterThan(0);
    }
  });

  it('knows rows whose lids would touch', () => {
    const row = (gap: number): RoofPart[] => [dormer(), dormer({ x: 101.6 + gap })];
    expect([...tightRows(row(0.3))]).toEqual([0.2]);
    expect(tightRows(row(0.6)).size).toBe(0);
    expect(tightRows([dormer(), dormer({ x: 101.7, own: 0.9 })]).size).toBe(0); // the house next door
    expect(tightRows([dormer(), dormer({ z: 195 })]).size).toBe(0); // one above the other
  });

  it('turns with its roof', () => {
    const { near } = buildParts([dormer({ yaw: Math.PI / 2, kind: 'gable', more: 0.6 })], mats, boxes);
    const xs = triangles(near[1] as THREE.Mesh).flatMap((t) => [t.a.x, t.b.x, t.c.x]);
    expect(Math.max(...xs)).toBeCloseTo(100.12, 2);
    expect(Math.min(...xs)).toBeLessThan(97.5);
  });

  it('puts windows side by side in a wide one', () => {
    expect([1, 1.8, 3.2, 6].map(windowsIn)).toEqual([1, 1, 2, 4]);
    const panes = buildParts([dormer({ w: 3.2 })], mats, boxes).near.flatMap((o) => (o.userData.panes as Pane[] | undefined) ?? []);
    expect(panes).toHaveLength(2);
    expect(Math.abs(panes[0]!.at[0] - panes[1]!.at[0])).toBeCloseTo(1.6, 5);
  });

  it('is only the simple shape in a light tile', () => {
    const made = buildParts([dormer()], mats, boxes, true);
    expect(made.near).toEqual([]);
    expect(made.far).toBeTruthy();
  });

  it('takes the colour of the roof under it', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([90, 42.8, 209, 110, 42.8, 209, 110, 58.8, 189, 90, 58.8, 189], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8, 0.6], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.5, 0.4, 0.3, 1, 0.5, 0.4, 0.3, 1, 0.5, 0.4, 0.3, 1, 0.5, 0.4, 0.3, 1], 4));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const p = dormer();
    takeColours([p], [new THREE.Mesh(g)]);
    expect(p.colour.map((c) => Math.round(c * 10) / 10)).toEqual([0.5, 0.4, 0.3]);
  });

  it('knows what lies under it', () => {
    expect(under([dormer()], 100, 199)).toBe(true);
    expect(under([dormer()], 100, 202)).toBe(false);
    expect(under([dormer()], 103, 199)).toBe(false);
  });

  it('is built in small steps, and takes no more of a picture than it may', async () => {
    const steps = partsInSteps([dormer(), dormer({ x: 110 }), dormer({ x: 120 })], mats, boxes);
    let n = 0;
    while (!steps.next().done) n++;
    expect(n).toBeGreaterThan(6);
    setStreaming(true);
    const rest = atMost(0, () => undefined);
    let on = false;
    const wait = rest()!.then(() => void (on = true));
    await Promise.resolve();
    expect(on).toBe(false);
    picture();
    await wait;
    expect(on).toBe(true);
    setStreaming(false);
    expect(rest()).toBeUndefined();
  });
});
