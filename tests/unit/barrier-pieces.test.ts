// Fences, walls, guard rails and gates as panels and solid boxes (src/world/barriers/).
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { BarrierLayer } from '../../src/world/barriers/layer';
import { type BarrierFile, type BarrierPiece, type BarrierPlan, type BarrierRun, SORTS, handOver, planBarriers, withoutLoneGates } from '../../src/world/barriers/plan';
import { panelShape, pieceShape, wirePicture } from '../../src/world/barriers/shapes';

const run = (t: string, line: number[], more: Partial<BarrierRun> = {}): BarrierRun => ({ t, h: 1, from: 'rule', why: 'test', line, ...more });
const flat = (): number => 40;

describe('barrier panels', () => {
  it('follow the ground and leave no gap between them', () => {
    const slope = (x: number): number => 40 + x * 0.1;
    const { panels } = planBarriers({ runs: [run('picket', [0, 0, 20, 0, 20, 6])], pieces: [] }, slope);
    expect(panels).toHaveLength(13);
    for (let i = 1; i < panels.length; i++) expect(panels[i]!.a).toEqual(panels[i - 1]!.b);
    for (const p of panels) expect(p.a[1]).toBeCloseTo(slope(p.a[0]), 6);
  });

  it('are backed by boxes over the whole length, low enough on a slope', () => {
    const slope = (x: number): number => 40 + x * 0.1;
    const { boxes } = planBarriers({ runs: [run('chain', [0, 0, 33, 0])], pieces: [] }, slope);
    expect(boxes.reduce((sum, b) => sum + 2 * b.hx, 0)).toBeCloseTo(33, 6);
    for (const b of boxes) {
      const [lo, hi] = [slope(b.x - b.hx), slope(b.x + b.hx)];
      expect(hi - lo).toBeLessThanOrEqual(0.51);
      expect(b.y1).toBeCloseTo(hi + 1, 6);
      expect(b.y0).toBeLessThan(lo);
    }
  });

  it('of a retaining wall reach from the lower side to the upper', () => {
    const step = (_x: number, z: number): number => (z > 0 ? 42 : 40);
    const { panels } = planBarriers({ runs: [run('concrete', [0, 0, 5, 0], { retain: 1, h: 0 })], pieces: [] }, step);
    expect(panels[0]!.a[1]).toBeLessThan(40);
    expect(panels[0]!.a[1] + panels[0]!.h).toBeGreaterThan(42);
  });

  it('stop outside the loaded ground', () => {
    const edge = (x: number): number | null => (x > 10 ? null : 40);
    const { panels, boxes } = planBarriers({ runs: [run('rail', [0, 0, 20, 0])], pieces: [] }, edge);
    expect(panels).toHaveLength(5);
    expect(boxes).toHaveLength(1);
  });

  it('a gate leaves its opening free, only the posts are solid', () => {
    const { posts, boxes } = planBarriers({ runs: [], pieces: [{ t: 'gate', from: 'rule', why: 'test', x: 5, z: 5, u: [1, 0], w: 1.2 }] }, flat);
    expect(posts).toHaveLength(0);
    expect(boxes.map((b) => b.x)).toEqual([4.4, 5.6]);
    for (const b of boxes) expect(b.hx).toBeLessThan(0.1);
  });
});

describe('what was run over', () => {
  const plain = new THREE.MeshBasicMaterial();
  const layerOf = (plan: BarrierPlan): BarrierLayer => {
    const layer = new (BarrierLayer as unknown as new () => BarrierLayer)();
    (layer as unknown as { build(p: BarrierPlan[], m: unknown): void }).build([plan], new Proxy({}, { get: () => plain }));
    return layer;
  };
  /** Top of the thing as drawn, and where its upper edge went. */
  const top = (layer: BarrierLayer, kind: string): THREE.Vector3 => {
    const m = new THREE.Matrix4();
    (layer.group.children.find((c) => c.name === `barriers ${kind}`) as THREE.InstancedMesh).getMatrixAt(0, m);
    return new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  };
  const piece = (t: string, w: number): BarrierPlan => planBarriers({ runs: [run('chain', [6.5, 5, 7, 5])], pieces: [{ t, from: 'map', why: 'test', x: 5, z: 5, u: [1, 0], w }] }, flat);

  it('a cycle barrier, a lift gate and a gate lie down in the picture, and still do when the tile comes back', () => {
    for (const [t, w] of [['hoop', 1.5], ['lift', 1], ['gate', 1.2], ['gate_wide', 3]] as const) {
      const plan = piece(t, w);
      const layer = layerOf(plan);
      expect(top(layer, t).y, t).toBeCloseTo(41, 5);
      const b = plan.boxes.find((k) => k.sort === (t === 'gate_wide' ? 'gate' : t))!;
      layer.lay(b.x - b.hx, b.z, b.x + b.hx, b.z, 0, 10);
      const at = top(layer, t);
      expect(at.y, `${t} is down`).toBeLessThan(40.2);
      // the way the car went; a gate always into the garden (−z)
      expect(Math.sign(at.z - 5), t).toBe(t.startsWith('gate') ? -1 : 1);
      expect(top(layerOf(plan), t).y, `${t} stays down`).toBeLessThan(40.2);
    }
  });

  it('a fence broken beside a gate leaves the gate standing', () => {
    const layer = layerOf(piece('gate', 2.5));
    layer.lay(6, 5, 7, 5, 0, 10);
    expect(top(layer, 'gate').y).toBeCloseTo(41, 5);
  });
});

describe('barriers in the physics', () => {
  it('stop a fast box and let nothing through at the joints', async () => {
    await initPhysics();
    const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
    for (const t of ['guard', 'chain', 'brick']) {
      const physics = new Physics();
      const n = 251;
      const { boxes, posts } = planBarriers({ runs: [run(t, [100, 100, 130, 100])], pieces: [] }, flat);
      physics.addTile({ id: '0_0', x0: 0, z0: 0, size: 500, samples: n, heights: new Float32Array(n * n).fill(40), buildingVertices: null, buildingIndices: null, posts, boxes });
      for (const x of [110, 115.1, 120]) {
        const body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 40.8, 90).setLinvel(0, 0, 30).setCcdEnabled(true));
        physics.world.createCollider(RAPIER.ColliderDesc.cuboid(0.8, 0.5, 2).setMass(1200).setCollisionGroups((0x0008 << 16) | 0xffff), body);
        for (let i = 0; i < 1 / FIXED_DT; i++) physics.step();
        expect(body.translation().z, `${t} at ${x}`).toBeLessThan(98.5);
        physics.world.removeRigidBody(body);
      }
    }
  });
});

describe('barrier shapes', () => {
  it('exist for every sort, start at the foot and fill their length', () => {
    for (const [sort, { length }] of Object.entries(SORTS)) {
      const s = panelShape(sort);
      expect(s.far.length, sort).toBeGreaterThan(0);
      s.solid!.computeBoundingBox();
      const b = s.solid!.boundingBox!;
      expect(b.min.y, sort).toBeGreaterThanOrEqual(-0.02);
      expect(b.max.y, sort).toBeLessThan(s.height * 1.08);
      expect(b.max.x - b.min.x, sort).toBeGreaterThanOrEqual(length - 0.01);
      expect(b.max.x - b.min.x, sort).toBeLessThan(length + 0.2);
      expect(s.solid!.getAttribute('position').count / 3, sort).toBeLessThan(420);
    }
    for (const kind of ['gate', 'gate_wide', 'hoop', 'lift']) expect(pieceShape(kind).geometry.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('wire is thin and tiles', () => {
    for (const kind of ['chain', 'weld'] as const) {
      const { data } = wirePicture(kind);
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum += data[i]!;
      const cover = sum / 255 / (data.length / 4);
      expect(cover, kind).toBeGreaterThan(0.08);
      expect(cover, kind).toBeLessThan(0.35);
    }
  });
});

it('the older drawing keeps hedges and bollards and gets the hedges by rule', () => {
  const layer = {
    id: '0_0',
    barriers: ['hedge', 'fence', 'wall', 'bollard_row'].map((kind) => ({ id: kind, kind, line: [0, 0, 1, 0] })),
    points: ['bench', 'gate', 'bollard', 'cycle_barrier'].map((kind) => ({ id: kind, kind, x: 0, z: 0 })),
  };
  const out = handOver(layer, { version: 1, runs: [], pieces: [], hedges: [{ h: 1.2, from: 'rule', why: 'front garden', line: [5, 5, 9, 5] }] });
  expect(out.barriers.map((b) => b.kind)).toEqual(['hedge', 'bollard_row', 'hedge']);
  expect(out.points.map((p) => p.kind)).toEqual(['bench', 'bollard']);
  expect(layer.barriers).toHaveLength(4);
});

describe('the ironwork of the palace', () => {
  const triangles = (g: { getAttribute(name: 'position'): { count: number } }): number => g.getAttribute('position').count / 3;

  it('is drawn to the height it is stretched from and stays affordable', () => {
    for (const [sort, most] of [['palace', 420], ['pond', 160]] as const) {
      const shape = panelShape(sort);
      const g = shape.solid!;
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeCloseTo(shape.height, 1);
      expect(g.boundingBox!.min.x).toBeGreaterThan(-0.2);
      expect(g.boundingBox!.max.x).toBeLessThan(SORTS[sort]!.length + 0.2);
      expect(triangles(g)).toBeLessThan(most);
    }
    const gate = pieceShape('gate_palace');
    expect(gate.stretch).toBe('width');
    expect(triangles(gate.geometry)).toBeLessThan(900);
  });

  it('is solid', () => {
    for (const t of ['palace', 'pond']) {
      const { panels, boxes } = planBarriers({ runs: [run(t, [0, 0, 10, 0], { h: 2 })], pieces: [] }, flat);
      expect(panels.length).toBeGreaterThan(3);
      expect(boxes.reduce((sum, b) => sum + 2 * b.hx, 0)).toBeCloseTo(10, 6);
    }
  });

  it('leaves the way through its gate free', () => {
    const { posts, boxes } = planBarriers({ runs: [], pieces: [{ t: 'gate_palace', from: 'map', why: 'map', x: 5, z: 5, u: [1, 0], w: 2.3, h: 2 }] }, flat);
    expect(boxes).toHaveLength(0);
    expect(posts.map((p) => p.x)).toEqual([3.85, 6.15]);
  });
});

describe('gates by rule', () => {
  const gate = (from: 'rule' | 'map'): BarrierPiece => ({ t: 'gate', from, why: 'front garden', x: 5, z: 0, u: [1, 0], w: 1.2 });
  const hedges: BarrierFile['hedges'] = [{ h: 1.1, from: 'rule', why: 'front garden', line: [0, 0, 4.1, 0] }, { h: 1.1, from: 'rule', why: 'front garden', line: [5.9, 0, 10, 0] }];
  const left = (pieces: BarrierPiece[], lines: number[][], runs: BarrierRun[] = []): number => withoutLoneGates({ runs, pieces, hedges }, lines).pieces.length;

  it('go with the hedge they stood in', () => {
    expect(left([gate('rule')], hedges.map((h) => h.line))).toBe(1);
    expect(left([gate('rule')], [[5.9, 0, 10, 0]])).toBe(1); // one side is enough
    expect(left([gate('rule')], [])).toBe(0);
    expect(left([gate('rule')], [[0, 2, 4.1, 2]])).toBe(0); // the hedge was moved aside
  });

  it('stay where a fence holds them, and mapped ones always', () => {
    expect(left([gate('rule')], [], [run('picket', [5.9, 0, 10, 0])])).toBe(1);
    expect(left([gate('map')], [])).toBe(1);
  });
});
