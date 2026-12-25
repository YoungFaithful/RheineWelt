// One clock for all traffic lights (src/signals/): the plan, the lamps, and who obeys.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../../src/core/types';
import { RIDERS } from '../../../src/cyclists/kinds';
import { CycleWays } from '../../../src/cyclists/ways';
import { LENS_AT, Lenses, lensesAt, type Kit } from '../../../src/signals/lenses';
import { SignalPlan, phaseAt, walkAt, type Phase, type SignalPost } from '../../../src/signals/plan';
import { BUS } from '../../../src/traffic/bus';
import { KINDS } from '../../../src/traffic/kinds';
import { Lanes, Path, type RoadGraph } from '../../../src/traffic/lanes';
import { TrafficSim, Vehicle, type Lights, type Surroundings } from '../../../src/traffic/sim';
import { RoadNetwork } from '../../../src/world/roads';
import { Dressing, unlight, type DressingPlanner } from '../../../src/world/dressing';
import type { CarCatalogue, Placed, StreetCatalogue } from '../../../src/world/dressing/catalogue';
import { InstanceLayer } from '../../../src/world/dressing/layer';
import type { DressingPlan } from '../../../src/world/dressing/plan';
import { rng } from '../helpers';

const road = (id: string, cls: string, line: number[], more: Record<string, unknown> = {}): RoadLine => ({ id, class: cls, width: 7, line, ...more }) as RoadLine;
const BOUNDS = { x0: -500, x1: 500, z0: -500, z1: 500 };
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 0, z: 0, budget: 1, people: [], bodies: [], sees: () => true, ...more });
const DT = 1 / 30;
const cross = [road('ew', 'primary', [-500, 0, 0, 0, 500, 0]), road('ns', 'residential', [0, -500, 0, 0, 0, 500])];
const POSTS: SignalPost[] = [
  { id: 'w', x: -12, z: 0, side: 'forward' }, { id: 'e', x: 12, z: 0, side: 'backward' },
  { id: 'n', x: 0, z: -10, side: 'forward' }, { id: 's', x: 0, z: 10, side: 'backward' },
];

function town(roads: RoadLine[] = cross, posts: readonly SignalPost[] = POSTS) {
  const graph = new RoadNetwork(roads) as unknown as RoadGraph;
  const lanes = new Lanes(graph, BOUNDS);
  const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(3));
  const plan = new SignalPlan(graph, posts);
  /** One vehicle towards the middle, `along` metres after the start of its road; `turn` as Crossing.turn. */
  const drive = (ux: number, uz: number, along: number, turn = 0, kind = KINDS[0]!, s = 8): Vehicle => {
    const e = lanes.edges.find((k) => k.ux * ux + k.uz * uz > 0.9 && !k.exit && k.len > along)!;
    const path = new Path(e, along, false, 6.5, lanes.junction);
    const next = [...e.next].sort((a, b) => Math.abs(Math.atan2(e.ux * a.uz - e.uz * a.ux, e.ux * a.ux + e.uz * a.uz) - turn) - Math.abs(Math.atan2(e.ux * b.uz - e.uz * b.ux, e.ux * b.ux + e.uz * b.uz) - turn))[0]!;
    path.extend(next);
    path.finish();
    const v = new Vehicle(kind, path, s, null, kind === BUS ? { line: '730', stops: [] } : null);
    v.place(0, () => 0);
    sim.enter(v);
    return v;
  };
  const run = (seconds: number, each: () => void = () => undefined): void => {
    for (let i = 0; i < seconds / DT; i++) {
      plan.now += DT;
      sim.step(DT, env());
      each();
    }
  };
  /** Sets the clock to the moment this direction gets the phase. */
  const wait = (ux: number, uz: number, want: Phase): void => {
    const arm = plan.junctions[0]!.arms.find((a) => a.ux * ux + a.uz * uz > 0.9)!;
    plan.now = Math.ceil(plan.now);
    while (phaseAt(arm, plan.now) === want) plan.now += 0.25;
    while (phaseAt(arm, plan.now) !== want) plan.now += 0.25;
  };
  return { graph, lanes, sim, plan, drive, run, wait };
}

describe('the plan of the lights', () => {
  it('opposing arms go together and never with those who cross them; the order is the German one', () => {
    const j = town().plan.junctions[0]!;
    expect(j.arms.length).toBe(4);
    const [ew, ns] = [j.arms.filter((a) => a.ux), j.arms.filter((a) => a.uz)];
    const order: Phase[] = [];
    let allRed = 0;
    for (let t = 0; t < j.cycle; t += 0.5) {
      const [a, b] = [phaseAt(ew[0]!, t), phaseAt(ns[0]!, t)];
      expect(phaseAt(ew[1]!, t)).toBe(a);
      expect(phaseAt(ns[1]!, t)).toBe(b);
      expect(a === 'red' || b === 'red', `at ${t}`).toBe(true);
      if (a === 'red' && b === 'red') allRed += 0.5;
      if (order[order.length - 1] !== a) order.push(a);
      // people never cross in front of cars that may drive, nor just before
      for (const arm of j.arms) if (walkAt(arm, t)) for (let k = 0; k <= 5; k++) expect(phaseAt(arm, t + k)).toBe('red');
    }
    expect(allRed).toBe(2);
    const i = order.indexOf('redAmber');
    const round = order.slice(0, 4);
    expect([0, 1, 2, 3].map((k) => (order[(i + k) % 4] ?? round[k]))).toEqual(['redAmber', 'green', 'amber', 'red']);
    expect(j.stages.map((s) => s.green)).toEqual([40, 25]);
  });

  it('does not depend on the order in which the map is read', () => {
    const [a, b] = [town(), town([...cross].reverse(), [...POSTS].reverse())];
    for (let t = 0; t < 200; t += 1.5) for (const [ux, uz] of [[1, 0], [0, 1], [0, -1]] as const) expect(phaseAt(b.plan.armAt(0, 0, ux, uz)!, t)).toBe(phaseAt(a.plan.armAt(0, 0, ux, uz)!, t));
  });

  it('a light on the open road takes turns with the people who cross', () => {
    const t = town([road('ew', 'secondary', [-500, 0, 0, 0, 500, 0])], [{ x: 0, z: 0 }]);
    const [arm] = t.plan.junctions[0]!.arms;
    const seen = new Set<string>();
    for (let s = 0; s < 100; s += 0.5) seen.add(`${phaseAt(arm!, s)} ${walkAt(arm!, s)}`);
    expect(seen).toEqual(new Set(['green false', 'amber false', 'red false', 'red true', 'redAmber false']));
  });
});

describe('the lamps', () => {
  it('show the phase of their arm, and only posts whose tile is there have lenses', () => {
    const { plan } = town();
    const objects = POSTS.map((p, i) => ({ id: p.id!, model: 'traffic-light-red', x: p.x + 4, y: 1, z: p.z + 4, rotation: [Math.PI / 2, -Math.PI / 2, 0, Math.PI][i]! }));
    const there = new Set(['w', 'n']);
    const poses = new Map(objects.map((o) => [o.id, new THREE.Matrix4().makeRotationY(o.rotation).setPosition(o.x, o.y, o.z)]));
    const kit: Kit = { squares: () => [['', objects] as const], lightsOut: () => undefined, layers: [{ reach: 1, has: (id) => there.has(id), matrixOf: (id) => poses.get(id) ?? null }] };
    const lenses = new Lenses(kit, plan);
    lenses.update({ x: 0, z: 0 }, 1);
    expect(lenses.heads.length).toBe(4);
    const by = (ux: number, uz: number): ReturnType<SignalPlan['armAt']> => plan.junctions[0]!.arms.find((a) => a.ux * ux + a.uz * uz > 0.9)!;
    const travel = [by(1, 0), by(-1, 0), by(0, 1), by(0, -1)];
    lenses.heads.forEach((h, i) => expect(h.arm).toBe(travel[i]));
    const c = new THREE.Color();
    for (let t = 0; t < plan.junctions[0]!.cycle; t += 0.5) {
      plan.now = t;
      lenses.update({ x: 0, z: 0 }, 1);
      expect(lenses.mesh.count).toBe(10);
      for (const [k, head] of [0, 2].entries()) {
        const bright = [0, 1, 2, 3, 4].map((i) => (lenses.mesh.getColorAt(k * 5 + i, c), Math.max(c.r, c.g, c.b) > 0.5));
        const walk = walkAt(travel[head]!, t);
        const want = { red: [true, false, false], redAmber: [true, true, false], green: [false, false, true], amber: [false, true, false] }[phaseAt(travel[head]!, t)];
        expect(bright).toEqual([...want, !walk, walk]);
        expect(lensesAt(travel[head]!, t).map((l) => l.lit)).toEqual(bright);
      }
    }
    there.clear();
    lenses.update({ x: 0, z: 0 }, 1);
    expect(lenses.mesh.count).toBe(0);
  });

  it('come and go with the squares of the town', async () => {
    const { plan } = town();
    // the town as it is loaded by distance: nothing is there when the lamps are made
    const post = (id: string, x: number, z: number): Placed => ({ id, model: 'traffic-light-green', x, y: 0, z, rotation: Math.PI / 2 });
    const parts = new Map([['a', [post('a1', -12, 4), post('a2', 12, 4)]], ['b', Array.from({ length: 100 }, (_, i) => post(`b${i}`, -8, i / 100))]]);
    const planner = { ms: {}, get: (id: string) => Promise.resolve({ objects: parts.get(id)! }) } as unknown as DressingPlanner;
    const dressing = new Dressing({ objects: [], stats: {} } as unknown as DressingPlan, [], { models: {} } as StreetCatalogue, { models: {} } as CarCatalogue, () => 0, planner);
    const layer = new InstanceLayer('posts', new Map([['traffic-light-green', { levels: [{ parts: [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial() }], to: 230, shadow: 'none' as const }], radius: 3 }]]));
    dressing.layers.push(layer);
    const lenses = new Lenses(dressing, plan);
    const drawn = (): number[] => (lenses.update({ x: 0, z: 0 }, 1), [lenses.heads.length, lenses.mesh.count]);
    const come = async (id: string): Promise<void> => {
      await dressing.ready(id);
      layer.add(id, parts.get(id)!.map((o) => ({ id: o.id, model: o.model, matrix: new THREE.Matrix4().makeRotationY(o.rotation).setPosition(o.x, o.y, o.z) })));
      dressing.reveal(id);
    };
    expect(drawn()).toEqual([0, 0]);
    await come('a');
    expect(drawn()).toEqual([2, 10]);
    await come('b');
    expect(drawn()).toEqual([102, 510]);
    expect(lenses.mesh.instanceMatrix.count).toBeGreaterThanOrEqual(510);
    expect(lenses.mesh.instanceColor!.count).toBeGreaterThanOrEqual(510);
    dressing.drop('a');
    expect(drawn()).toEqual([100, 500]);
    dressing.drop('b');
    expect(drawn()).toEqual([0, 0]);
    await come('a');
    expect(drawn()).toEqual([2, 10]);
  });

  it('put out the painted light and leave the button for people', () => {
    // a lens that glows (part 3), its dark neighbour, and the button
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 2.5, -0.243, 0, 3, -0.243, 0, 1.05, -0.122], 3)).setAttribute('color', new THREE.Uint8BufferAttribute([5, 255, 82, 191, 10, 0, 0, 0, 135, 5, 5, 191], 4, true));
    unlight(g);
    const c = g.getAttribute('color');
    expect([0, 1, 2].map((i) => Math.floor(c.getW(i) * 4 + 0.5))).toEqual([0, 0, 3]);
    expect(Math.max(c.getX(0), c.getY(0), c.getZ(0))).toBeLessThan(0.05);
    expect(c.getX(2)).toBeGreaterThan(0.5);
  });

  it('face the traffic and the people of the post', () => {
    const facing = LENS_AT.map((m) => new THREE.Vector3(0, 0, 1).transformDirection(m).toArray().map(Math.round));
    expect(facing.slice(0, 3).every((f) => f[2] === -1)).toBe(true);
    expect(facing.slice(3).every((f) => f[0] === -1)).toBe(true);
  });
});

describe('who obeys', () => {
  for (const kind of [KINDS[0]!, BUS]) {
    it(`${kind.id}: stops at red before the line, goes at green`, () => {
      const t = town();
      t.sim.lights = t.plan;
      t.wait(1, 0, 'red');
      const v = t.drive(1, 0, 430, 0, kind, 13);
      v.v = 10;
      const line = v.path.passed[0]!.s - t.plan.lineBefore(v.path.passed[0]!.node, 1, 0)!;
      const arm = t.plan.armAt(0, 0, 1, 0)!;
      let greens = 0;
      let stood = false;
      while (phaseAt(arm, t.plan.now) !== 'green') {
        t.run(DT);
        if (v.v === 0 && v.reason === 'signal') stood = true;
        expect(v.s + v.nose).toBeLessThan(line + 0.3);
      }
      expect(stood).toBe(true);
      expect(line - v.s - v.nose).toBeLessThan(1.5);
      t.run(6, () => void greens++);
      expect(v.s + v.nose).toBeGreaterThan(line + 2);
    });
  }

  it('nobody crosses the line at red, and all get through', () => {
    const t = town();
    t.sim.lights = t.plan;
    let passed = 0;
    for (const [ux, uz, turn] of [[1, 0, 0], [-1, 0, -1.57], [0, 1, 1.57], [0, -1, 0], [1, 0, -1.57]] as const) {
      for (let k = 0; k < 6; k++) {
        t.sim.vehicles.length = 0;
        t.plan.now += 17.3;
        const v = t.drive(ux, uz, 420, turn);
        const q = v.path.passed[0]!;
        const line = q.s - t.plan.lineBefore(q.node, ux, uz)!;
        const arm = t.plan.armAt(0, 0, ux, uz)!;
        let front = v.s + v.nose;
        t.run(110, () => {
          const now = v.s + v.nose;
          if (front <= line + 0.3 && now > line + 0.3) {
            passed++;
            expect(['green', 'amber']).toContain(phaseAt(arm, t.plan.now));
          }
          front = now;
        });
      }
    }
    expect(passed).toBe(30);
  });

  it('a car with green does not wait for one that stands or brakes at red, though that one has the main road', () => {
    const t = town();
    t.sim.lights = t.plan;
    t.wait(0, 1, 'green');
    const main = t.drive(1, 0, 440);
    main.v = 12;
    const side = t.drive(0, 1, 470);
    side.v = 6;
    t.run(6, () => expect(side.reason).not.toBe('junction'));
    expect(side.s + side.nose).toBeGreaterThan(side.path.passed[0]?.s ?? 0);
    t.run(2);
    expect(main.reason).toBe('signal');
  });

  it('who turns left gets away at the latest when the other side has amber', () => {
    const t = town();
    t.sim.lights = t.plan;
    t.wait(1, 0, 'green');
    const left = t.drive(1, 0, 470, -1.57);
    // a column from the other side all through the green
    for (let k = 0; k < 14; k++) t.drive(-1, 0, 440 - k * 30).v = 10;
    let away = Infinity;
    t.run(200, () => {
      if (away === Infinity && left.path.crossings.length === 0) away = t.plan.now;
    });
    expect(away).toBeLessThan(Infinity);
  });

  it('cyclists ride by the same clock', () => {
    const t = town();
    t.sim.lights = t.plan;
    const ways = new CycleWays(t.graph, BOUNDS, undefined, t.lanes.junction);
    t.wait(0, 1, 'red');
    const e = ways.edges.find((k) => k.uz > 0.9 && !k.exit && k.len > 460)!;
    const v = new Vehicle(RIDERS[0]!, ways.path(e, 460), 0.98, '#fff');
    t.sim.plan(v, env());
    v.cruise = 5;
    t.sim.enter(v);
    const arm = t.plan.armAt(0, 0, 0, 1)!;
    const c = v.path.crossings[0]!;
    t.run(20);
    expect(phaseAt(arm, t.plan.now)).toBe('red');
    expect(v.reason).toBe('signal');
    expect(v.s + v.nose).toBeLessThan(c.in + 0.3);
    while (phaseAt(arm, t.plan.now) !== 'green') t.run(DT);
    t.run(6);
    expect(v.s + v.nose).toBeGreaterThan(c.in + 3);
  });

  it('switched off nothing changes: cars drive exactly as without lights, also beside the cyclists\' own', () => {
    const ways = (lights: Lights | null): number[] => {
      const t = town();
      t.sim.lights = lights;
      const list = [t.drive(1, 0, 430), t.drive(0, 1, 440, 1.57), t.drive(-1, 0, 420, -1.57)];
      const out: number[] = [];
      t.run(40, () => out.push(...list.map((v) => v.s)));
      expect(list.some((v) => v.reason === 'signal')).toBe(false);
      return out;
    };
    // always red, but without lines for cars: what src/cyclists/signals.ts offers
    expect(ways({ at: () => ({ light: 'red', group: 0 }) })).toEqual(ways(null));
  });
});
