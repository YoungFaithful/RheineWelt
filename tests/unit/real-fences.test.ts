// Fences in real metres and which of the baked runs are drawn (switch `realFences`).
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { fenceShape, gateShape, heightStep } from '../../src/world/barriers/fences';
import { BarrierLayer } from '../../src/world/barriers/layer';
import { type BarrierFile, type BarrierPlan, type BarrierRun, SORTS, planBarriers } from '../../src/world/barriers/plan';
import { completeRuns } from '../../src/world/barriers/runs';

const run = (t: string, line: number[], more: Partial<BarrierRun> = {}): BarrierRun => ({ t, h: 1, from: 'rule', why: 'front garden', line, ...more });
const file = (more: Partial<BarrierFile>): BarrierFile => ({ version: 1, runs: [], pieces: [], hedges: [], ...more });
const flat = (): number => 40;
const triangles = (g: THREE.BufferGeometry): number => (g.index ?? g.getAttribute('position')).count / 3;

describe('runs that are drawn', () => {
  it('leave out a stub, its gate and its hedge', () => {
    const f = completeRuns(file({
      runs: [run('brick', [100, 100, 102.8, 100]), run('chain', [200, 100, 203, 100], { why: 'railway' })],
      pieces: [{ t: 'gate', from: 'rule', why: 'front garden', x: 103.5, z: 100, u: [1, 0], w: 1.2 }],
      hedges: [{ h: 1, from: 'rule', why: 'front garden', line: [104.2, 100, 105.5, 100] }],
    }));
    expect(f.runs.map((r) => r.why)).toEqual(['railway']);
    expect(f.pieces).toHaveLength(0);
    expect(f.hedges).toHaveLength(0);
  });

  it('keep an enclosure in one kind, and what may go on in the next tile', () => {
    const both = completeRuns(file({ runs: [{ ...run('jaeger', [200, 100, 206, 100]), id: 'a' }, { ...run('chain', [207.2, 100, 211, 100]), id: 'a' }] }), true).runs;
    expect(new Set(both.map((r) => r.t)).size).toBe(1);
    const f = completeRuns(file({ runs: [run('jaeger', [100, 100, 106, 100]), run('chain', [106, 100, 106, 103]), run('brick', [499, 300, 499, 302])] }));
    expect(f.runs).toHaveLength(3);
    expect(f.runs.slice(0, 2).map((r) => r.t)).toEqual(['jaeger', 'jaeger']);
  });
});

describe('fences in real metres', () => {
  it('fill their length, reach their height and stay affordable', () => {
    for (const sort of ['weld', 'chain', 'picket', 'board', 'jaeger', 'rail', 'crest', 'tube', 'low_rail']) for (const h of [0.4, 1, 1.8]) {
      const s = fenceShape(sort, h)!;
      s.panel.computeBoundingBox();
      const b = s.panel.boundingBox!;
      expect(b.max.x - b.min.x, sort).toBeGreaterThanOrEqual(SORTS[sort]!.length - 0.02);
      expect(b.max.x - b.min.x, sort).toBeLessThan(SORTS[sort]!.length + 0.1);
      expect(b.min.y, sort).toBeGreaterThan(0);
      expect(b.max.y, sort).toBeLessThan(h + 0.05);
      expect(triangles(s.panel), sort).toBeLessThan(500);
      expect(triangles(s.post!), sort).toBeLessThan(200);
      if (s.rods) expect(triangles(s.rods), sort).toBeLessThan(1600);
      for (const g of [s.panel, s.post!, ...(s.rods ? [s.rods] : []), ...s.shade]) for (const v of g.getAttribute('position').array) if (!Number.isFinite(v)) throw new Error(sort);
    }
    expect(fenceShape('brick', 1)).toBeNull();
    expect(heightStep(0.93)).toBeCloseTo(1);
    for (const paint of ['wood', 'dark']) for (const w of [1.2, 3]) expect(triangles(gateShape(paint, w, 1))).toBeLessThan(900);
  });
});

describe('as drawn', () => {
  afterEach(() => setSwitch('realFences', false));
  const layerOf = (plan: BarrierPlan): BarrierLayer => {
    setSwitch('realFences', true);
    const layer = new (BarrierLayer as unknown as new () => BarrierLayer)();
    const plain = new THREE.MeshBasicMaterial();
    (layer as unknown as { build(p: BarrierPlan[], m: unknown): void }).build([plan], new Proxy({}, { get: () => plain }));
    return layer;
  };
  const mesh = (layer: BarrierLayer, name: string): THREE.InstancedMesh => layer.group.children.find((c) => c.name === name) as THREE.InstancedMesh;

  it('one post stands at every joint, corner and end', () => {
    const layer = layerOf(planBarriers({ runs: [run('chain', [10, 10, 20, 10, 20, 15])], pieces: [] }, flat));
    expect(mesh(layer, 'barriers chain 1.0').count).toBe(6);
    expect(mesh(layer, 'barriers chain post 1.0').count).toBe(7);
  });

  it('rods take the place of the picture near the eye, and give it back', () => {
    const layer = layerOf(planBarriers({ runs: [run('weld', [10, 10, 60, 10])], pieces: [] }, flat));
    const camera = new THREE.PerspectiveCamera();
    const sheetAt = (i: number): number => {
      const m = new THREE.Matrix4();
      mesh(layer, 'barriers weld wire').getMatrixAt(i, m);
      return m.determinant();
    };
    const look = (x: number): void => {
      camera.position.set(x, 41, 12);
      camera.updateMatrixWorld();
      layer.update(camera);
    };
    look(11);
    expect(mesh(layer, 'barriers rods weld 1.0').count).toBe(6);
    expect(sheetAt(0)).toBe(0);
    expect(sheetAt(19)).not.toBe(0);
    look(200);
    expect(mesh(layer, 'barriers rods weld 1.0').count).toBe(0);
    expect(sheetAt(0)).not.toBe(0);
  });

  it('a gate and a fence lie down when run over, posts and rods as well', () => {
    const layer = layerOf(planBarriers({ runs: [run('weld', [10, 10, 12.5, 10])], pieces: [{ t: 'gate', from: 'rule', why: 'test', x: 20, z: 10, u: [1, 0], w: 1.2, h: 1 }] }, flat));
    layer.lay(10, 10, 12.5, 10, 0, 10);
    layer.lay(19.34, 10, 19.46, 10, 0, 10);
    const m = new THREE.Matrix4();
    for (const c of layer.group.children as THREE.InstancedMesh[]) {
      if (!c.isInstancedMesh || c.name.startsWith('barriers rods')) continue;
      c.getMatrixAt(0, m);
      expect(new THREE.Vector3(0, 1, 0).applyMatrix4(m).y, c.name).toBeLessThan(40.4);
    }
  });
});
