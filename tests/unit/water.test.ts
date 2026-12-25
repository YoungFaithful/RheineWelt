// In the water: wading and swimming, the current, getting out, the rescue, cars that go in, boats at their moorings.
// On a made river first, then on the real tiles of the south and the city where they are on this disk.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import type { Bounds, GroundAt, Manifest, RoadLine, WaterShape } from '../../src/core/types';
import type { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import type { Boat } from '../../src/vehicles/boat';
import { doorDistance, kindOf } from '../../src/vehicles/kinds';
import { Water } from '../../src/vehicles/water';
import { AFLOAT, Afloat } from '../../src/water/afloat';
import { depthAt } from '../../src/water/depth';
import { MOORINGS, Moorings, berth } from '../../src/water/moorings';
import { STREAM } from '../../src/water/stream';
import { SwimPose } from '../../src/water/swim-pose';
import { SWIM, Swimmer, shoreNear } from '../../src/water/swimmer';
import { HeightField } from '../../src/world/heightgrid';
import { Ground, push } from './vehicles/ground';

beforeAll(initPhysics);
beforeAll(() => setSwitch('current', true));
afterAll(() => setSwitch('current', false));

const rect = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
/** 300 m wide, flows north (−z); a lake and a harbour basin beside it. */
const SHAPES = [
  { id: 'r', kind: 'water', water: 'river', rings: [rect(-150, -3000, 150, 3000)] },
  { id: 'rl', kind: 'river', name: 'Rhein', width: 10, line: [0, 3000, 0, -3000] },
  { id: 'l', kind: 'water', water: 'lake', rings: [rect(300, -200, 600, 200)] },
  { id: 'h', kind: 'water', water: 'harbour', rings: [rect(-350, -200, -200, 200)] },
] as unknown as WaterShape[];
const speedAt = (w: Water, x: number, z: number): number => Math.hypot(w.current(x, z).x, w.current(x, z).z);

interface Land {
  physics: Physics;
  groundAt: GroundAt;
  water: Water;
  bounds: Bounds;
}
function person(l: Land, x: number, z: number, firm: (x: number, z: number) => boolean = () => false) {
  const walker = new Walker(l.physics, l.groundAt, () => l.bounds, x, z, 0);
  const s = new Swimmer({ water: () => l.water, groundAt: l.groundAt, bounds: () => l.bounds, firm });
  const heard: string[] = [];
  const go = (seconds: number, way: { x?: number; z?: number; run?: boolean; jump?: boolean } = {}, until?: () => boolean): number => {
    let t = 0;
    while (t < seconds && !until?.()) {
      s.step(walker, { x: 0, z: 0, run: false, jump: false, ...way }, FIXED_DT);
      l.physics.step();
      heard.push(...s.news());
      t += FIXED_DT;
    }
    return t;
  };
  return { walker, s, go, heard };
}
const made = (): Land & { g: Ground } => {
  const g = new Ground(SHAPES);
  return { g, physics: g.physics, groundAt: g.groundAt, water: g.water, bounds: g.bounds };
};

describe('the current', () => {
  it('runs downstream, fast in the middle, slow at the banks, hardly in the harbour, not in the lake', () => {
    const w = new Water(SHAPES);
    expect(w.current(0, 0).z).toBeCloseTo(-STREAM.middle, 2);
    expect(speedAt(w, 140, 0)).toBeLessThan(0.7);
    expect(speedAt(w, 100, 0)).toBeGreaterThan(speedAt(w, 130, 0));
    expect(speedAt(w, -275, 0)).toBeGreaterThan(0);
    expect(speedAt(w, -275, 0)).toBeLessThan(0.15);
    expect(speedAt(w, 450, 0)).toBe(0);
    expect(speedAt(w, 200, 0)).toBe(0);
  });

  it('is off with its switch', () => {
    setSwitch('current', false);
    expect(speedAt(new Water(SHAPES), 0, 0)).toBe(0);
    setSwitch('current', true);
  });
});

describe('on foot', () => {
  it('wades in, swims from chest height on, and stands again on the other way', () => {
    const l = made();
    const p = person(l, 152, 0);
    const seen: string[] = [];
    p.go(20, { x: -1 }, () => (seen.at(-1) !== p.s.state && seen.push(p.s.state), p.s.swimming));
    expect(seen).toEqual(['dry', 'wade', 'swim']);
    expect(150 - p.walker.curr.x).toBeCloseTo(SWIM.from / 0.3, 0);
    p.go(5, { x: -1 });
    p.go(30, { x: 1 }, () => p.s.state === 'dry');
    expect(p.s.state).toBe('dry');
    expect(p.walker.curr.x).toBeGreaterThan(149.9);
  });

  it('a pool too shallow to swim in stays that', () => {
    expect(depthAt('reflecting_pool', 50)).toBeLessThan(SWIM.from);
    expect(depthAt('stream', 50)).toBeLessThan(SWIM.from);
  });

  it('from the middle of the river a bank is reached, well downstream, with strength left', () => {
    const l = made();
    const p = person(l, 0, 0);
    p.go(1);
    expect(p.s.swimming).toBe(true);
    const t = p.go(400, { x: 1 }, () => p.s.state === 'dry');
    console.log(`across half the river: ${t.toFixed(0)} s, ${(-p.walker.curr.z).toFixed(0)} m downstream, strength ${p.s.strength.toFixed(2)}`);
    expect(p.walker.curr.x).toBeGreaterThan(149);
    expect(p.walker.curr.z).toBeLessThan(-60);
    expect(p.walker.curr.z).toBeGreaterThan(-250);
    expect(p.s.strength).toBeGreaterThan(0.6);
  });

  it('nobody drowns: tired out he is washed ashore downstream', () => {
    const l = made();
    const p = person(l, 0, 0);
    p.go(200, { z: 1, run: true }, () => p.heard.includes('ashore'));
    expect(p.heard).toContain('tired');
    expect(p.heard).toContain('ashore');
    const { x, z } = p.walker.curr;
    expect(l.water.at(x, z)).toBe(false);
    p.go(1);
    expect(p.s.state).toBe('dry');
  });

  it('carried to the end of the world he is washed ashore too', () => {
    const l = made();
    l.bounds = { x0: -1000, x1: 1000, z0: -100, z1: 1000 };
    const p = person(l, 0, -60);
    p.go(60, {}, () => p.heard.includes('ashore'));
    expect(p.heard).toContain('ashore');
    expect(p.walker.curr.z).toBeGreaterThan(-97);
  });

  it('a fall from a bridge ends in swimming; on the bridge he is dry; on a jetty too', () => {
    const l = made();
    l.g.block(0, 9.5, 0, 5, 0.5, 5);
    const p = person(l, 0, 0);
    p.walker.place(0, 0, 0, 10);
    p.go(0.5);
    expect(p.walker.curr.y).toBeGreaterThan(9.5);
    expect(p.s.state).toBe('dry');
    p.go(8, { x: 1 }, () => p.s.swimming);
    expect(p.heard).toContain('splash');
    expect(p.s.under).toBeGreaterThan(0.5);
    p.go(4);
    expect(p.s.under).toBe(0);
    const q = person(l, 100, 100, () => true);
    q.go(1);
    expect(q.s.state).toBe('dry');
  });

  it('up the rungs of a quay wall with the jump key, not without; over a low edge by swimming on', () => {
    for (const height of [6, 1.2]) {
      const l = made();
      const ground: GroundAt = (x) => (x > 150 ? height : 0);
      l.groundAt = ground;
      l.g.block(170, height / 2, 0, 20, height / 2, 200);
      const p = person(l, 140, 0);
      p.go(20, { x: 1 }, () => p.s.climbing || p.heard.includes('wall'));
      if (height === 6) {
        expect(p.heard).toContain('wall');
        expect(p.s.climbing).toBe(false);
        p.go(0.1, { jump: true });
      }
      expect(p.s.climbing).toBe(true);
      p.go(10, {}, () => !p.s.climbing);
      expect(p.walker.curr.y).toBeCloseTo(height, 1);
      expect(p.walker.curr.x).toBeGreaterThan(150.3);
      p.go(1);
      expect(p.s.state).toBe('dry');
      expect(p.walker.curr.y).toBeCloseTo(height, 1);
    }
  });

  it('the pose follows the joints of the frame without one', () => {
    const pose = new SwimPose();
    const o = new THREE.Object3D();
    pose.set(1, 5, 2, 0, 0.3, 1, 0, 1);
    pose.lay(o);
    expect(o.position.y).toBeLessThan(5);
  });
});

describe('cars in the water', () => {
  const bath = (l: Land) => new Afloat({ water: () => l.water, groundAt: l.groundAt, firm: () => false, dry: (x, z) => shoreNear({ water: () => l.water, groundAt: l.groundAt, bounds: () => l.bounds }, { x, z }, () => true) });
  const run = (l: Land, a: Afloat, car: Car, seconds: number, until?: () => boolean): boolean => {
    let out = false;
    for (let t = 0; t < seconds && !until?.(); t += FIXED_DT) {
      a.before(car);
      car.fixedUpdate({ throttle: a.swims(car) ? 0 : 1, steer: 0, handbrake: false }, FIXED_DT);
      out = a.after(car, FIXED_DT) || out;
      l.physics.step();
      car.afterStep(FIXED_DT);
    }
    return out;
  };

  it('floats, drifts, goes down and is back on the bank it came from', () => {
    const l = made();
    const car = l.g.make<Car>('hatch', 175, 0, Math.PI / 2); // nose to the river
    const a = bath(l);
    run(l, a, car, 1);
    push(car, 60);
    run(l, a, car, 6, () => a.swims(car));
    expect(a.swims(car)).toBe(true);
    const z = car.position().z;
    expect(run(l, a, car, AFLOAT.out - 2)).toBe(false);
    expect(car.position().z).toBeLessThan(z - 1.5);
    expect(car.sunk).toBeGreaterThan(0.6);
    expect(run(l, a, car, 4, () => !a.swims(car))).toBe(true);
    expect(car.position().x).toBeGreaterThan(150);
    expect(car.sunk).toBe(0);
  });

  it('does not touch boats', () => {
    const l = made();
    const a = bath(l);
    expect(a.depth(l.g.make('motorboat', 0, 0))).toBe(0);
  });
});

describe('motor boats', () => {
  it('left in mid-river it drifts a while, then its anchor holds', () => {
    const g = new Ground(SHAPES);
    const c = g.make<Boat>('motorboat', 0, 0, 0);
    g.run(c, 8, { throttle: 0 });
    g.run(c, 20, null);
    expect(c.speed()).toBeGreaterThan(1);
    g.run(c, 25, null);
    const { x, z } = c.position();
    g.run(c, 60, null);
    expect(Math.hypot(c.position().x - x, c.position().z - z)).toBeLessThan(1);
  });

  it('has no brakes and slides on in a turn', () => {
    const g = new Ground(SHAPES);
    const c = g.make<Boat>('motorboat', 450, 150, 0);
    g.run(c, 8, { throttle: 1 });
    const v = c.speed();
    g.run(c, 1, { throttle: 0, handbrake: true });
    expect(c.speed()).toBeGreaterThan(v * 0.6);
  });

  it('come and go with the player; a taken one stays his', () => {
    const w = new Water(SHAPES);
    const there = new Map<string, { x: number; z: number }>();
    const m = new Moorings({ has: (id) => there.has(id), add: (_k, s, id) => void there.set(id, s), remove: (id) => void there.delete(id), ready: () => true }, () => w, [{ id: 'a', name: 'a', x: 151, z: 0 }]);
    m.update({ x: 900, z: 0 }, 1);
    expect(there.size).toBe(0);
    m.update({ x: 200, z: 0 }, 1);
    expect(w.at(there.get('boot-a')!.x, there.get('boot-a')!.z)).toBe(true);
    there.delete('boot-a'); // sold, say
    m.update({ x: 200, z: 0 }, 1);
    expect(there.size, 'no second one under his eyes').toBe(0);
    m.update({ x: 900, z: 0 }, 1);
    m.update({ x: 200, z: 0 }, 1);
    expect(there.size).toBe(1);
  });

  it('lies along the bank, bow upstream', () => {
    const b = berth({ id: 'a', name: 'a', x: 151, z: 0 }, new Water(SHAPES))!;
    expect(Math.cos(b.heading)).toBeCloseTo(-1, 2); // nose to +z = south
  });
});

// ------------------------------------------------------------------ the real tiles
const WORLDS = [process.env.WORLD ?? '', join(import.meta.dirname, '../../public/world-full')].filter((d) => existsSync(join(d || '/none', 'manifest.json')));
describe.each(['south', 'city'])('real tiles: %s (needs public/world-full: pnpm world:get --full)', (name) => {
  /** The first world with the tiles of all spots. */
  const dir = WORLDS.find((d) => {
    const ids = new Set((JSON.parse(readFileSync(join(d, 'manifest.json'), 'utf8')) as Manifest).tiles.map((t) => t.id));
    return SPOTS[name]!.every((s) => ids.has(`${Math.floor(s.x / 500)}_${Math.floor(s.z / 500)}`));
  }) ?? '';
  const there = !!dir;
  let l: Land;
  let roads: RoadLine[] = [];
  const near = new Set<string>();

  beforeAll(() => {
    if (!there) return;
    const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
    const field = new HeightField();
    const physics = new Physics();
    const shapes: WaterShape[] = [];
    const wanted = [...MOORINGS, ...SPOTS[name]!];
    for (const t of m.tiles) {
      const b = readFileSync(join(dir, 'tiles', t.id, 'height.bin'));
      const heights = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      field.add({ x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights });
      const d = JSON.parse(readFileSync(join(dir, 'tiles', t.id, 'data.json'), 'utf8')) as { water: WaterShape[]; roads: RoadLine[] };
      shapes.push(...d.water);
      roads = roads.concat(d.roads);
      if (wanted.some((p) => p.x > t.x0 - 200 && p.x < t.x0 + m.tileSize + 200 && p.z > t.z0 - 200 && p.z < t.z0 + m.tileSize + 200)) {
        near.add(t.id);
        physics.addTile({ id: t.id, x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights, buildingVertices: null, buildingIndices: null });
      }
    }
    physics.step();
    l = { physics, groundAt: (x, z) => field.groundAt(x, z), water: new Water(shapes), bounds: field.bounds };
  });

  it.skipIf(!there)('the Rhine flows north through the whole piece, about 1.5 m/s in the middle', () => {
    let [x, z] = [SPOTS[name]![0]!.x, SPOTS[name]![0]!.z];
    const from = { x, z };
    let [way, seconds, least] = [0, 0, 9];
    while (way < 3000) {
      const f = l.water.current(x, z);
      const v = Math.hypot(f.x, f.z);
      if (v < 0.05 || l.groundAt(x + f.x * 4, z + f.z * 4) === null) break;
      least = Math.min(least, v);
      [x, z] = [x + f.x * 2, z + f.z * 2];
      way += v * 2;
      seconds += 2;
    }
    console.log(`${name}: drifts ${way.toFixed(0)} m in ${(seconds / 60).toFixed(0)} min, from ${from.x},${from.z} to ${x.toFixed(0)},${z.toFixed(0)}, slowest ${least.toFixed(2)}`);
    expect(way).toBeGreaterThan(900);
    expect(way / seconds).toBeGreaterThan(1);
    expect(l.groundAt(x, z)!).toBeLessThan(l.groundAt(from.x, from.z)!); // downhill
  });

  it.skipIf(!there)('from mid-river a swimmer reaches the bank and walks out', () => {
    for (const s of SPOTS[name]!) {
      const p = person(l, s.x, s.z);
      p.go(1);
      expect(p.s.swimming, `${s.x},${s.z}`).toBe(true);
      let t = 0;
      const log: string[] = [];
      while (t < 420 && p.s.state !== 'dry') {
        const b = l.water.bank(p.walker.curr.x, p.walker.curr.z, 400)!;
        const d = Math.max(0.01, b.distance);
        if (t % 20 < 0.5) log.push(`${p.walker.curr.x.toFixed(0)},${p.walker.curr.z.toFixed(0)}>${b.x.toFixed(0)},${b.z.toFixed(0)}`);
        t += p.go(0.5, { x: (b.x - p.walker.curr.x) / d, z: (b.z - p.walker.curr.z) / d }, () => p.s.state === 'dry');
      }
      const c = p.walker.curr;
      console.log(`${name} ${s.x},${s.z}: ashore at ${c.x.toFixed(0)},${c.z.toFixed(0)} after ${t.toFixed(0)} s, strength ${p.s.strength.toFixed(2)}, news ${p.heard.join()} ${log.join(' ')}`);
      expect(p.s.state).toBe('dry');
      expect(p.heard).not.toContain('ashore');
    }
  });

  it.skipIf(!there)('a boat adrift in mid-river goes with the water and makes no way of its own', () => {
    const { x, z } = SPOTS[name]![0]!;
    const c = kindOf('motorboat').make({ physics: l.physics, groundAt: l.groundAt, water: () => l.water, bounds: () => l.bounds }, x, z, Math.PI) as Boat;
    let most = 0;
    for (let i = 0; i < 60 * 30; i++) {
      c.fixedUpdate({ throttle: 0, steer: 0, handbrake: false }, FIXED_DT);
      l.physics.step();
      c.afterStep(FIXED_DT);
      if (i > 1200) most = Math.max(most, Math.abs(c.wash));
    }
    const p = c.position();
    console.log(`${name}: adrift ${Math.hypot(p.x - x, p.z - z).toFixed(0)} m in 30 s, own way at most ${most.toFixed(2)} m/s`);
    expect(most).toBeLessThan(0.3);
    expect(Math.hypot(p.x - x, p.z - z)).toBeGreaterThan(30);
    c.dispose();
  });

  it.skipIf(!there)('every mooring here has a boat that floats, lies still, and can be reached', () => {
    let n = 0;
    for (const m of MOORINGS) {
      if (l.groundAt(m.x, m.z) === null) continue;
      n++;
      const spot = berth(m, l.water);
      expect(spot, m.name).not.toBeNull();
      const c = kindOf('motorboat').make({ physics: l.physics, groundAt: l.groundAt, water: () => l.water, bounds: () => l.bounds }, spot!.x, spot!.z, spot!.heading) as Boat;
      for (let i = 0; i < 180; i++) {
        c.fixedUpdate(null, FIXED_DT);
        l.physics.step();
        c.afterStep(FIXED_DT);
      }
      const at = c.position();
      expect(l.water.at(at.x, at.z), m.name).toBe(true);
      expect(c.upY(), m.name).toBeGreaterThan(0.98);
      expect(Math.hypot(at.x - spot!.x, at.z - spot!.z), m.name).toBeLessThan(1.5);
      expect(at.y - c.rideHeight - l.groundAt(at.x, at.z)!, m.name).toBeLessThan(0.3);
      // from the jetty beside it, or from the bank
      const bank = l.water.bank(at.x, at.z, 60)!;
      const foot = m.bow === undefined ? { x: bank.x, y: l.groundAt(bank.x, bank.z)!, z: bank.z } : { ...at, x: at.x + 2 };
      expect(doorDistance(kindOf('motorboat'), c, foot), m.name).toBeLessThan(0);
      // and it gets away from there under its own power
      const from = { ...at };
      let far = 0;
      for (let i = 0; i < 60 * 12; i++) {
        c.fixedUpdate({ throttle: i < 240 ? -1 : 1, steer: i < 240 ? 0.3 : -0.5, handbrake: false }, FIXED_DT);
        l.physics.step();
        c.afterStep(FIXED_DT);
        const p = c.position();
        far = Math.max(far, Math.hypot(p.x - from.x, p.z - from.z));
      }
      const now = c.position();
      console.log(`${m.name}: ${from.x.toFixed(0)},${from.z.toFixed(0)}, bow ${((-spot!.heading * 180) / Math.PI).toFixed(0)}, bank ${bank.distance.toFixed(1)} m, got ${far.toFixed(0)} m away`);
      expect(far, m.name).toBeGreaterThan(6);
      expect(l.water.at(now.x, now.z), m.name).toBe(true);
      c.dispose();
    }
    expect(n).toBeGreaterThan(5);
  });

  it.skipIf(!there)('no street lies in deep water by mistake', () => {
    const wet = new Map<string, string>();
    for (const r of roads) {
      if (r.bridge || r.tunnel || !/primary|secondary|tertiary|residential|unclassified|motorway|trunk|living/.test(r.class) || /[Ff]ähre/.test(r.name ?? '')) continue;
      for (let i = 0; i + 1 < r.line.length; i += 2) if (l.water.depth(r.line[i]!, r.line[i + 1]!) > 0.3) wet.set(r.id, `${r.class} ${r.name ?? ''} ${r.line[i]},${r.line[i + 1]}`);
    }
    expect([...wet.values()]).toEqual([]);
  });
});

const SPOTS: Record<string, { x: number; z: number }[]> = {
  south: [{ x: -1100, z: 300 }, { x: -880, z: -250 }, { x: -1250, z: -1000 }],
  city: [{ x: -6250, z: -3810 }, { x: -9450, z: -5900 }, { x: -7250, z: -7830 }],
};
