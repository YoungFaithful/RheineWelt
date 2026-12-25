// Traffic without a picture: lanes, distance and braking, who goes first, and minutes of driving
// on the real roads.
import { describe, expect, it } from 'vitest';
import closed from '@region/content/traffic/closed-to-cars.json';
import type { RoadLine } from '../../src/core/types';
import { RoadNetwork } from '../../src/world/roads';
import { BUS, Bus, LONG_BUS } from '../../src/traffic/bus';
import { gapBetween } from '../../src/traffic/bodies';
import { accelerate, mustWait, type AtJunction } from '../../src/traffic/drive';
import { KINDS } from '../../src/traffic/kinds';
import { Lanes, Path, beside, laneOffset } from '../../src/traffic/lanes';
import { TrafficSim, Vehicle, boxDistance, type Surroundings } from '../../src/traffic/sim';
import { rng } from './helpers';
import { loadTown } from './town';

const road = (id: string, cls: string, line: number[], more: Partial<RoadLine> = {}): RoadLine => ({ id, class: cls, width: 7, line, ...more });
const BOUNDS = { x0: -500, x1: 500, z0: -500, z1: 500 };
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false, ...more });
const lanesOf = (...roads: RoadLine[]): Lanes => new Lanes(new RoadNetwork(roads), BOUNDS);
const CAR = KINDS[0]!;
const start = (lanes: Lanes, x: number, z: number, ux: number, v = 0): Vehicle => {
  const e = lanes.edges.find((k) => Math.hypot(k.ax - x, k.az - z) < 0.5 && k.ux * ux > 0.5)!;
  const path = new Path(e, 0, false, 6.5, lanes.junction);
  if (e.exit) path.finish();
  const c = new Vehicle(CAR, path, 3, null);
  c.v = v;
  return c;
};

describe('lanes', () => {
  it('a quarter of the width to the right of the middle line, both ways', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 500, 0]));
    expect(lanes.edges.length).toBe(2);
    const [east, west] = [lanes.edges.find((e) => e.ux > 0)!, lanes.edges.find((e) => e.ux < 0)!];
    // x east, z south: right of eastwards is south
    expect(beside(east, 10, laneOffset(east.road, east.oneway)).z).toBeCloseTo(1.75, 6);
    expect(beside(west, 10, laneOffset(west.road, west.oneway)).z).toBeCloseTo(-1.75, 6);
  });
  it('one-way streets have no lane against them, wide ones two beside each other', () => {
    const lanes = lanesOf(road('r', 'primary', [-500, 0, 500, 0], { oneway: true, width: 8 }));
    expect(lanes.edges.map((e) => e.ux)).toEqual([1]);
    expect([laneOffset({ width: 8 }, true), laneOffset({ width: 8 }, true, true), laneOffset({ width: 4 }, true)]).toEqual([2, -2, 0]);
  });
  it('nobody drives into a dead end or a street too narrow for two', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 0, 0, 500, 0]), road('dead', 'residential', [0, 0, 0, 90]), road('narrow', 'residential', [0, 0, 0, -500], { width: 4 }));
    // out of the dead end somebody may come
    expect(lanes.edges.filter((e) => e.road.id !== 'r').map((e) => [e.road.id, e.uz])).toEqual([['dead', -1]]);
    expect(lanes.edges.flatMap((e) => e.next).some((e) => e.road.id !== 'r')).toBe(false);
  });
  it('no car turns into a road the region closes to them; bus lines may', () => {
    const id = closed.roads[0]!;
    const lanes = lanesOf(road('tube', 'trunk', [-500, 0, 0, 0, 500, 0], { oneway: true }), road(id, 'trunk_link', [0, 0, 60, 20, 60, 500], { oneway: true }), road('other', 'trunk_link', [0, 0, 60, -20, 60, -500], { oneway: true }));
    expect(new Set(lanes.edges.map((e) => e.road.id))).toEqual(new Set(['tube', 'other']));
    expect(lanes.all.some((e) => e.road.id === id)).toBe(true);
  });
  it('on a curved ramp everybody keeps to its floor, both ways, also after another way is taken', () => {
    const net = new RoadNetwork([road('west', 'residential', [-500, 0, -100, 0]), road('ramp', 'residential', [-100, 0, 100, 0]), road('on', 'residential', [100, 0, 500, 0]), road('off', 'residential', [100, 0, 100, 500])]);
    const floor = (x: number): number => 0.0005 * x * x; // 5 m at both ends, 0 in the middle: a straight line would run 5 m above it
    const seg = net.segments.find((q) => q.road.id === 'ramp')!;
    seg.deck = Array.from({ length: 51 }, (_, k) => floor(seg.ax + ((seg.bx - seg.ax) * k) / 50));
    const lanes = new Lanes(net, BOUNDS);
    const worst = (path: Path): number => {
      const p = { x: 0, z: 0, y: null as number | null };
      let off = 0;
      for (let q = path.points[0]!.s; q <= path.length; q += 0.5) {
        path.at(q, p);
        if (Math.abs(p.x) < 90) off = Math.max(off, p.y === null ? 99 : Math.abs(p.y - floor(p.x)));
      }
      return off;
    };
    const [east, west] = [lanes.edges.find((e) => e.road.id === 'ramp' && e.ux > 0)!, lanes.edges.find((e) => e.road.id === 'on' && e.ux < 0)!];
    const path = new Path(east, 5, false, 6.5, lanes.junction);
    path.extend(lanes.edges.find((e) => e.road.id === 'on' && e.ux > 0)!);
    expect(worst(path)).toBeLessThan(0.01);
    path.back(0, 120);
    path.extend(lanes.edges.find((e) => e.road.id === 'off' && e.uz > 0)!);
    expect(worst(path)).toBeLessThan(0.01);
    expect(path.points.every((p, i, l) => !i || (p.s > l[i - 1]!.s && (p.x > l[i - 1]!.x || p.z > 1.8)))).toBe(true);
    const other = new Path(west, 250, false, 6.5, lanes.junction);
    other.extend(lanes.edges.find((e) => e.road.id === 'ramp' && e.ux < 0)!);
    other.finish();
    expect(worst(other)).toBeLessThan(0.01);
  });
  it('on a bridge the rear part of the long bus stays up with the front', () => {
    const net = new RoadNetwork([road('bridge', 'residential', [-500, 0, 500, 0])]);
    net.segments[0]!.deck = Array.from({ length: 41 }, () => 9);
    const path = new Path(new Lanes(net, BOUNDS).edges.find((e) => e.ux > 0)!, 0, false, 9);
    path.finish();
    const bus = new Bus(LONG_BUS, path, { line: '726', stops: [] });
    for (let i = 0; i < 200; i++) {
      bus.place(1, () => 0);
      for (const b of bus.boxes()) expect(b.y).toBeCloseTo(9, 5);
    }
  });
  it('from firm ground onto the lid of a tunnel nobody dips into the ditch beside it', () => {
    const net = new RoadNetwork([road('firm', 'residential', [-500, 0, 0, 0]), road('lid', 'residential', [0, 0, 40, 0]), road('on', 'residential', [40, 0, 500, 0])]);
    net.segments.find((q) => q.road.id === 'lid')!.deck = Array.from({ length: 9 }, () => 0);
    const lanes = new Lanes(net, BOUNDS);
    const path = new Path(lanes.edges.find((e) => e.road.id === 'firm' && e.ux > 0)!, 400, false, 6.5, lanes.junction);
    for (const id of ['lid', 'on']) path.extend(lanes.edges.find((e) => e.road.id === id && e.ux > 0)!);
    path.finish();
    const ditch = (x: number): number => (x > -2 && x < 42 ? -5 : 0); // the terrain; the lid over it is known to the road alone
    const car = new Vehicle(CAR, path, 10, null);
    for (let i = 0; i < 280; i++) {
      car.place(0.5, ditch);
      car.s += 0.5;
      expect(car.y).toBeGreaterThan(-0.6);
    }
  });
  it('a bend is driven in one smooth line at a fitting speed', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 0, 0, 0, 500]));
    const first = lanes.edges.find((e) => e.ux > 0.5)!;
    const path = new Path(first, 400, false, 6.5, lanes.junction);
    path.extend(first.next[0]!);
    path.finish();
    let sharpest = 0;
    for (let s = 1; s < path.length - 2; s += 0.5) {
      const [a, b, c] = [0, 1, 2].map((k) => (path.at(s + k * 0.7, (P[k] ??= { x: 0, z: 0, y: null })), P[k]!)) as [Spot, Spot, Spot];
      const t = Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x);
      sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(t), Math.cos(t))));
    }
    expect(sharpest).toBeLessThan(0.5);
    expect(Math.min(...path.points.map((p) => p.speed))).toBeLessThan(6);
  });
});
type Spot = { x: number; z: number; y: number | null };
const P: Spot[] = [];

describe('nobody stands for good', () => {
  it('a way that ends: he turns round and drives back in the other lane, before everybody\'s eyes', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, -100, 0, 0, 0, 500, 0]));
    const on = (x: number) => lanes.edges.find((e) => e.ux > 0 && e.ax === x)!;
    const v = start(lanes, -500, 0, 1, 8);
    v.path = new Path(on(-500), 330, false, 6.5, lanes.junction);
    v.path.extend(on(-100));
    v.path.extend(on(0));
    on(0).next = [];
    on(0).exit = false;
    (lanes as unknown as { shut: Set<unknown> }).shut.add(on(0));
    lanes.edges.splice(lanes.edges.indexOf(on(0)), 1);
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    v.place(0, () => 0);
    sim.enter(v);
    let [widest, waited, seconds] = [0, 0, 0];
    for (; seconds < 90 && !(Math.sin(v.heading) > 0.99 && v.x < -40); seconds += 1 / 30) {
      sim.step(1 / 30, env({ sees: () => true }));
      expect(sim.vehicles.includes(v)).toBe(true);
      widest = Math.max(widest, Math.abs(v.z));
      waited = Math.max(waited, v.waited);
    }
    expect(seconds).toBeLessThan(90);
    expect(waited).toBeLessThan(5);
    expect(widest, 'on the road').toBeLessThan(3.5);
    expect(v.z).toBeCloseTo(-1.75, 1);
  });

  it('no way on and no way back: he is gone soon once nobody looks, not before', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, -100, 0, 0, 0, 500, 0]));
    const v = start(lanes, -500, 0, 1, 8);
    v.path = new Path(v.path.last, 330, false, 6.5, lanes.junction);
    const on = lanes.edges.find((e) => e.ux > 0 && e.ax === -100)!;
    v.path.extend(on);
    on.next = [];
    const { shut } = lanes as unknown as { shut: Set<unknown> };
    for (const e of [...lanes.edges]) if (e.ux < 0 || e.ax >= 0) {
      lanes.edges.splice(lanes.edges.indexOf(e), 1);
      shut.add(e);
    }
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    v.place(0, () => 0);
    sim.enter(v);
    let looks = true;
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 30) sim.step(1 / 30, env({ x: -150, sees: () => looks })); // he waits at x = 0
    };
    run(60);
    expect(sim.vehicles).toEqual([v]);
    looks = false;
    run(1);
    expect(sim.vehicles).toEqual([]);
  });

  /** East along x, and at 0,0 a one-way street south, which is shut from z = 300 on once `seen`. */
  const closing = () => {
    let seen = false;
    const roads = [road('r', 'residential', [-500, 0, 0, 0, 250, 0, 500, 0]), road('link', 'residential', [0, 0, 0, 100, 0, 200, 0, 500], { oneway: true, width: 5 })];
    const lanes = new Lanes(new RoadNetwork(roads), BOUNDS, (_ax, az, _bx, bz) => Math.max(az, bz) < 300, (b) => seen || b.z1 < 250);
    return { lanes, close: (): void => { seen = true; lanes.recheck(BOUNDS); } };
  };
  const link = (lanes: Lanes, z: number) => lanes.edges.find((e) => e.road.id === 'link' && e.az === z)!;

  it('the street he is about to turn into is closed: he goes on along another one and does not stop for it', () => {
    const { lanes, close } = closing();
    const v = start(lanes, -500, 0, 1, 10);
    v.path = new Path(v.path.last, 430, false, 6.5, lanes.junction);
    v.path.extend(link(lanes, 0));
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    v.place(0, () => 0);
    sim.enter(v);
    close();
    expect(link(lanes, 0)).toBeUndefined();
    let slowest = 99;
    for (let t = 0; t < 25; t += 1 / 30) {
      const [x, z] = [v.x, v.z];
      sim.step(1 / 30, env({ budget: 1, sees: () => true }));
      slowest = Math.min(slowest, v.v);
      expect(Math.hypot(v.x - x, v.z - z), 'no jump').toBeLessThan(0.7);
    }
    expect(v.x).toBeGreaterThan(60);
    expect(slowest).toBeGreaterThan(3);
  });

  it('it is closed while he is on it: he drives on as far as it goes', () => {
    const { lanes, close } = closing();
    const v = start(lanes, -500, 0, 1, 8);
    v.path = new Path(link(lanes, 0), 20, false, 6.5, lanes.junction);
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    v.place(0, () => 0);
    sim.enter(v);
    close();
    for (let t = 0; t < 40; t += 1 / 30) sim.step(1 / 30, env({ budget: 1, sees: () => true }));
    expect(v.z).toBeGreaterThan(180);
    expect(v.z).toBeLessThan(200);
  });

  it('no room behind the junction for good: after a minute he turns off into the other street', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 0, 0, 250, 0, 500, 0]), road('s', 'residential', [0, 0, 0, 250, 0, 500]));
    const east = lanes.edges.find((e) => e.ux > 0.5 && e.ax === 0)!;
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    const first = new Vehicle(CAR, new Path(east, 8, false, 6.5, lanes.junction), 1, null);
    const v = start(lanes, -500, 0, 1, 8);
    v.path = new Path(v.path.last, 440, false, 6.5, lanes.junction);
    v.path.extend(east);
    for (const c of [first, v]) {
      c.place(0, () => 0);
      sim.enter(c);
    }
    const wall = { x: 14, z: 0, heading: 0, halfLength: 7, halfWidth: 0.5, speed: 0 };
    let [early, step] = [0, 0];
    for (let t = 0; t < 110; t += 1 / 30) {
      const [x, z] = [v.x, v.z];
      sim.step(1 / 30, env({ budget: 2, bodies: [wall], sees: () => true }));
      step = Math.max(step, Math.hypot(v.x - x, v.z - z));
      if (t < 50) early = Math.max(early, v.z);
    }
    expect(early, 'he waits first').toBeLessThan(3);
    expect(v.z, 'then he is in the street to the south').toBeGreaterThan(30);
    expect(step, 'no jump').toBeLessThan(0.7);
    expect(sim.vehicles).toContain(first);
  });

  /** A bus going west whose line lies `off` metres from the middle, nose to nose with a car in its lane and one behind that. */
  const nose = (off: number) => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 500, 0]));
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    const [east, west] = [lanes.edges.find((e) => e.ux > 0)!, lanes.edges.find((e) => e.ux < 0)!];
    const put = (x: number): Vehicle => {
      const path = new Path(east, 400, false, 6.5, lanes.junction);
      path.finish();
      return new Vehicle(CAR, path, x + 100, null);
    };
    const [car, next] = [put(-4), put(-9.5)];
    const way = new Path(west, 400, false, 9, lanes.junction, () => off);
    way.finish();
    const bus = new Bus(BUS, way, { line: '1', to: 'West', stops: [] }, 97);
    for (const v of [car, next, bus]) {
      v.place(0, () => 0);
      sim.enter(v);
    }
    let gap = Infinity;
    let went = false;
    return {
      car, bus, wentBack: () => went,
      run(seconds: number): number {
        for (let t = 0; t < seconds; t += 1 / 30) {
          sim.step(1 / 30, env({ budget: 2, sees: () => true }));
          for (const v of [car, next]) if (v.backs > 0) went = true;
          gap = Math.min(gap, ...bus.boxes().flatMap((a) => [car, next].flatMap((c) => c.boxes().map((b) => gapBetween(a, b)))));
        }
        return gap;
      },
    };
  };
  it('a bus and a car nose to nose, with a hand\'s breadth between them: both creep past', () => {
    // a hand's breadth: less than one keeps from what stands, and enough
    const s = nose(CAR.width / 2 + BUS.width / 2 + 0.15 - 1.75);
    expect(s.run(45)).toBeGreaterThan(0.02);
    expect(s.car.x).toBeGreaterThan(20);
    expect(s.bus.x).toBeLessThan(-20);
    expect(s.wentBack(), 'nobody has to go back for that').toBe(false);
  });

  it('two who stand in each other\'s way: one goes back a little, both get on, nobody is touched', () => {
    const lanes = lanesOf(road('a', 'residential', [-500, 0, 0, 0, 500, 0]), road('b', 'residential', [0, 500, 0, 0, 0, -500]));
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    const put = (ux: number, uz: number, front: number): Vehicle => {
      const first = lanes.edges.find((e) => e.ux * ux + e.uz * uz > 0.9 && Math.hypot(e.bx, e.bz) < 1)!;
      const path = new Path(first, 440, false, 6.5, lanes.junction);
      path.extend(first.next.find((e) => e.ux * ux + e.uz * uz > 0.9)!);
      path.finish();
      const v = new Vehicle(CAR, path, 60 + front, null);
      v.s -= v.nose;
      v.place(0, () => 0);
      sim.enter(v);
      return v;
    };
    const both = [put(1, 0, 0.7), put(0, -1, -2.5)];
    let least = Infinity;
    for (let t = 0; t < 60; t += 1 / 30) {
      sim.step(1 / 30, env({ sees: () => true }));
      least = Math.min(least, gapBetween(both[0]!.body(), both[1]!.body()));
    }
    expect(least).toBeGreaterThan(0);
    expect(both.map((v) => Math.hypot(v.x, v.z) > 40)).toEqual([true, true]);
  });
});

describe('a race course', () => {
  it('nobody new is put into its lane ahead of the leader; behind him and in the other lane they are', () => {
    const lanes = lanesOf(road('r', 'primary', [-500, 0, -300, 0, 300, 0, 500, 0], { width: 14 }));
    const made = (course: { x: number; z: number }[] | null): { x: number; z: number }[] => {
      const out: { x: number; z: number }[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(seed));
        sim.course = course && (() => course);
        sim.fill(env({ budget: 12 }));
        out.push(...sim.vehicles.map((v) => ({ x: v.x, z: v.z })));
      }
      return out;
    };
    // eastwards on the southern side; the leader is at x = 0
    const ahead = (v: { x: number; z: number }): boolean => v.z > 0 && v.x > 5;
    expect(made(null).filter(ahead).length).toBeGreaterThan(5);
    const during = made([{ x: 0, z: 3.5 }, { x: 150, z: 3.5 }, { x: 300, z: 3.5 }]);
    expect(during.filter(ahead)).toEqual([]);
    expect(during.filter((v) => v.z > 0 && v.x < -5).length).toBeGreaterThan(3);
    expect(during.filter((v) => v.z < 0).length).toBeGreaterThan(5);
  });
  it('the start is shut: whoever comes waits before it, both ways, and drives on once it opens', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, -150, 0, 150, 0, 500, 0]));
    const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(1));
    const cars = [start(lanes, -150, 0, 1, 10), start(lanes, 150, 0, -1, 10)];
    for (const v of cars) (v.place(0, () => 0), sim.enter(v));
    sim.shut = { points: [{ x: -60, z: 0 }, { x: 60, z: 0 }], half: 4.5 };
    const nose = (v: Vehicle): number => Math.abs(v.x) - v.nose;
    for (let t = 0; t < 60; t += 0.05) sim.step(0.05, env({ budget: 2 }));
    for (const v of cars) {
      expect(v.v).toBeLessThan(0.1);
      expect(nose(v)).toBeGreaterThan(64);
      expect(nose(v)).toBeLessThan(70);
    }
    sim.shut = null;
    for (let t = 0; t < 8; t += 0.05) sim.step(0.05, env({ budget: 2 }));
    for (const v of cars) expect(nose(v)).toBeLessThan(50);
  });
});

describe('distance and braking', () => {
  it('speeds up on a free road, holds its speed, and brakes for what stands ahead', () => {
    expect(accelerate(0, 10, { gap: Infinity, speed: 0 }, 1.8)).toBeCloseTo(1.8, 5);
    expect(accelerate(10, 10, { gap: Infinity, speed: 0 }, 1.8)).toBeCloseTo(0, 5);
    expect(accelerate(10, 10, { gap: 14, speed: 0 }, 1.8)).toBeLessThan(-3.5);
    expect(Math.abs(accelerate(10, 14, { gap: 18, speed: 10 }, 1.8))).toBeLessThan(1);
  });
  it('from 50 km/h it stands in front of somebody 30 m ahead; for the length of the brakes there is no touching', () => {
    for (const gap of [16, 20, 30, 60]) {
      let [v, x] = [50 / 3.6, 0];
      for (let t = 0; t < 20; t += 1 / 60) {
        v = Math.max(0, v + accelerate(v, 50 / 3.6, { gap: gap - x, speed: 0 }, 1.8) / 60);
        x += v / 60;
      }
      expect(gap - x, `from ${gap} m`).toBeGreaterThan(0.8);
    }
  });
});

describe('who goes first at a junction', () => {
  const one = (more: Partial<AtJunction>): AtJunction => ({ id: 1, ux: 0, uz: -1, rank: 2, turn: 0, eta: 1, inside: false, waited: 0, ...more });
  const north = one({});
  it('the main road', () => {
    expect(mustWait(north, one({ id: 2, ux: 1, uz: 0, rank: 5 }))).toBe(true);
    expect(mustWait(one({ rank: 5 }), one({ id: 2, ux: -1, uz: 0 }))).toBe(false);
  });
  it('right before left', () => {
    expect(mustWait(north, one({ id: 2, ux: -1, uz: 0 })), 'comes from the right, driving west').toBe(true);
    expect(mustWait(north, one({ id: 2, ux: 1, uz: 0 })), 'comes from the left').toBe(false);
  });
  it('who turns left lets the other side pass', () => {
    expect(mustWait(one({ turn: -1.5 }), one({ id: 2, uz: 1 }))).toBe(true);
    expect(mustWait(north, one({ id: 2, uz: 1, turn: -1.5 }))).toBe(false);
  });
  it('who is in it already, and who has waited longest when all wait', () => {
    expect(mustWait(one({ rank: 8 }), one({ id: 2, ux: 1, uz: 0, inside: true }))).toBe(true);
    expect(mustWait(one({ waited: 9 }), one({ id: 2, ux: -1, uz: 0, waited: 5 }))).toBe(false);
  });
});

describe('one vehicle', () => {
  const lanes = lanesOf(road('r', 'secondary', [-500, 0, 500, 0]));
  const run = (seconds: number, more: Partial<Surroundings>, each?: (v: Vehicle, t: number) => void): Vehicle => {
    const sim = new TrafficSim(lanes, KINDS, () => 0);
    const v = start(lanes, -500, 0, 1, 13);
    sim.enter(v);
    for (let t = 0; t < seconds; t += 1 / 60) {
      sim.step(1 / 60, env({ budget: 1, x: -400, ...more }));
      each?.(v, t);
    }
    return v;
  };
  it('waits in front of a person in the lane, for as long as he stands there, and drives on after', () => {
    const people = [{ x: -400, z: 1.8, radius: 0.3 }];
    const v = run(30, { people });
    expect(v.v).toBe(0);
    expect(-400 - v.x - 2, 'metres from the bumper').toBeGreaterThan(1);
    expect(-400 - v.x - 2).toBeLessThan(6);
    const sim = new TrafficSim(lanes, KINDS, () => 0);
    sim.enter(v);
    for (let i = 0; i < 600; i++) sim.step(1 / 60, env({ budget: 1, x: -400 }));
    expect(v.v).toBeGreaterThan(10);
  });
  it('waits behind a car across the lane', () => {
    const v = run(30, { bodies: [{ x: -400, z: 1.5, heading: 0, halfLength: 2.2, halfWidth: 0.95, speed: 0 }] });
    expect(v.v).toBe(0);
    expect(-400 - 0.95 - v.x - 2).toBeGreaterThan(1);
  });
  it('is not stopped by a person on the pavement or a car in the other lane', () => {
    const v = run(20, { people: [{ x: -400, z: 6, radius: 0.3 }], bodies: [{ x: -350, z: -1.75, heading: Math.PI / 2, halfLength: 2.2, halfWidth: 0.95, speed: 10 }] });
    expect(v.x).toBeGreaterThan(-330);
  });
  it('past somebody who has stood beside the lane for long, however he steps to and fro; not past one who has just come, nor one in the lane', () => {
    // 0.1 m between his shoulder and the side of the car
    const z = 1.75 + CAR.width / 2 + 0.4;
    const p = { x: -400, z, radius: 0.3, vx: 0, vz: -1 };
    expect(run(30, { people: [{ ...p, still: 3 }] }).x).toBeLessThan(-401);
    let nearest = 9;
    const v = run(30, { people: [{ ...p, still: 11 }] }, (c) => (nearest = Math.min(nearest, boxDistance(c.body(), p.x, p.z) - p.radius)));
    expect(v.x).toBeGreaterThan(-350);
    expect(nearest, 'not touched').toBeGreaterThan(0.05);
    expect(run(30, { people: [{ ...p, z: 1.8, still: 99 }] }).x).toBeLessThan(-401);
  });
  it('brakes for somebody who runs into the road: walking pace at most when it touches', () => {
    const p = { x: -430, z: 7, radius: 0.3, vx: 0, vz: -4 };
    run(12, { people: [p] }, (v) => {
      if (p.z > 1.75) p.z -= 4 / 60;
      const d = boxDistance(v.body(), p.x, p.z) - p.radius;
      if (d < 0.1) expect(v.v).toBeLessThan(1.6);
    });
  });
  it('stands for some seconds after a hit, then goes on', () => {
    const sim = new TrafficSim(lanes, KINDS, () => 0);
    const v = start(lanes, -500, 0, 1, 10);
    sim.enter(v);
    sim.hit(v);
    for (let i = 0; i < 180; i++) sim.step(1 / 60, env({ budget: 1, x: -400 }));
    expect(v.v).toBe(0);
    for (let i = 0; i < 300; i++) sim.step(1 / 60, env({ budget: 1, x: -400 }));
    expect(v.v).toBeGreaterThan(3);
  });
});

describe('minutes on the real roads', () => {
  const town = loadTown();
  const lanes = new Lanes(town.net, town.world.manifest.bounds);
  /** Metres from a point to the nearest lane line that runs that way. */
  const laneError = (x: number, z: number): number => {
    let best = Infinity;
    for (const e of lanes.edges) {
      const t = Math.max(0, Math.min(e.len, (x - e.ax) * e.ux + (z - e.az) * e.uz));
      for (const left of e.oneway ? [false, true] : [false]) {
        const p = beside(e, t, laneOffset(e.road, e.oneway, left));
        best = Math.min(best, Math.hypot(p.x - x, p.z - z));
      }
    }
    return best;
  };
  for (const [name, x, z] of [['Hildener Straße', 640, -875], ['Urdenbacher Allee', 300, -640]] as const) {
    it(`three minutes at ${name}`, { timeout: 300_000 }, () => {
      const heading = 0.7;
      const sees = (px: number, pz: number): boolean => {
        const [dx, dz] = [px - x, pz - z];
        const d = Math.hypot(dx, dz);
        return d < 420 && (-Math.sin(heading) * dx - Math.cos(heading) * dz) / (d || 1) > 0.5;
      };
      const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(3));
      const around = env({ x, z, budget: 20, sees });
      sim.fill(around);
      expect(sim.vehicles.length).toBeGreaterThan(14);
      const cost = process.cpuUsage();
      let [metres, worstLane, closest, stuck, checks, popped, most] = [0, 0, Infinity, 0, 0, 0, 0];
      const why = new Map<string, number>();
      const worst = { lane: '', close: '' };
      let before = new Map(sim.vehicles.map((v) => [v.id, v]));
      for (let i = 0; i < 180 * 60; i++) {
        sim.step(1 / 60, around);
        const now = new Map(sim.vehicles.map((v) => [v.id, v]));
        for (const [id, v] of now) if (!before.has(id) && sees(v.x, v.z)) popped++;
        for (const [id, v] of before) if (!now.has(id) && sees(v.x, v.z)) popped++;
        before = now;
        most = Math.max(most, sim.vehicles.length);
        if (i % 30) continue;
        for (const v of sim.vehicles) {
          metres += v.v / 2;
          checks++;
          // at the end of the world they wait until nobody looks: not a jam of their own making
          let first = v;
          for (let k = 0; k < 20 && first.behind; k++) first = first.behind;
          if (v.waited > 40 && first.reason !== 'end') {
            stuck++;
            why.set(`${v.id} ${v.reason} ${v.behind?.id ?? ''} at ${v.x.toFixed(1)},${v.z.toFixed(1)} h${v.heading.toFixed(1)}`, v.waited);
          }
          const front = { x: 0, z: 0, y: null };
          v.path.at(v.s, front);
          const inBend = v.path.edges.some((e) => lanes.junction[e.to] && Math.hypot(e.bx - v.x, e.bz - v.z) < 14) || v.path.edges.some((e) => lanes.junction[e.from] && Math.hypot(e.ax - v.x, e.az - v.z) < 14);
          // where a road gets wider the lanes run together over some metres
          const widening = v.path.edges.some((e, k) => v.path.edges[k + 1] && Math.abs(laneOffset(e.road, e.oneway) - laneOffset(v.path.edges[k + 1]!.road, v.path.edges[k + 1]!.oneway)) > 0.2 && Math.hypot(e.bx - v.x, e.bz - v.z) < 12);
          const off = inBend || widening ? 0 : laneError(front.x, front.z);
          if (off > worstLane) [worstLane, worst.lane] = [off, `${v.kind.id} at ${front.x.toFixed(1)},${front.z.toFixed(1)}`];
          const me = v.body();
          for (const o of sim.vehicles) {
            if (o === v || v.v < 1 || Math.abs(o.y - v.y) > 2.5) continue; // on the bridge above, or below it
            const nose = { x: me.x - Math.sin(me.heading) * me.halfLength, z: me.z - Math.cos(me.heading) * me.halfLength };
            const d = boxDistance(o.body(), nose.x, nose.z);
            const same = Math.cos(o.heading - v.heading) > 0.7 && Math.abs((o.x - v.x) * Math.cos(v.heading) - (o.z - v.z) * Math.sin(v.heading)) < 1.2;
            if (same && d < closest) [closest, worst.close] = [d, `${v.kind.id} at ${v.x.toFixed(1)},${v.z.toFixed(1)}`];
          }
        }
      }
      const used = process.cpuUsage(cost);
      console.log(`${name}: ${sim.count.made} made, ${sim.count.gone} gone, most ${most}, mean speed ${((metres / checks) * 2 * 3.6).toFixed(1)} km/h, off the lane ${worstLane.toFixed(2)} m (${worst.lane}), nearest bumpers ${closest.toFixed(2)} m (${worst.close}), stuck ${stuck} of ${checks} ${[...why].map(([k, n]) => `${k} ${n.toFixed(0)} s`).join('; ')}, seen to appear or vanish ${popped}, ${((used.user + used.system) / 1000 / 10800).toFixed(3)} ms per step (with the test's own checks)`);
      expect(popped).toBe(0);
      expect(most).toBeLessThanOrEqual(20);
      expect(worstLane).toBeLessThan(0.6);
      expect(closest).toBeGreaterThan(2);
      expect(stuck / checks).toBeLessThan(0.03);
      expect(metres / checks).toBeGreaterThan(1.5);
    });
  }
});

describe('people in front of a car', () => {
  const ground = (): number => 0;
  const drive = (person: { x: number; z: number; y?: number; radius: number }, v = 50 / 3.6) => {
    const lanes = lanesOf(road('r', 'primary', [-500, 0, 500, 0]));
    const sim = new TrafficSim(lanes, KINDS, ground);
    let hoots = 0;
    sim.onFright = () => hoots++;
    const car = start(lanes, -500, 0, 1, v);
    car.place(0, ground);
    car.look = 0.1; // it has looked just now, before he was there
    sim.enter(car);
    const nose = car.x + car.kind.length / 2 - car.kind.back;
    const q = { ...person, x: nose + person.x, z: car.z + person.z };
    let nearest = Infinity;
    for (let i = 0; i < 240; i++) {
      sim.step(1 / 30, env({ x: car.x, z: car.z, people: [q] }));
      nearest = Math.min(nearest, boxDistance(car.body(), q.x, q.z));
    }
    return { sim, car, nearest, hoots };
  };
  it('one who is suddenly there, nearer than any brakes help: the car stands at once', () => {
    for (const x of [0.35, 0.6, 1, 3, 8]) {
      const { nearest, car } = drive({ x, z: 0, radius: 0.3 });
      expect(nearest, `${x} m before the bumper`).toBeGreaterThan(0.29);
      expect(car.v).toBe(0);
    }
    const near = drive({ x: 0.6, z: 0, radius: 0.3 });
    expect([near.sim.count.stopped, near.hoots], 'and the driver hoots once').toEqual([1, 1]);
    expect(drive({ x: 40, z: 0, radius: 0.3 }).hoots, 'seen in time: no reason to').toBe(0);
  });
  it('one on a bridge above does not hold up anybody', () => {
    expect(drive({ x: 20, z: 0, y: 6, radius: 0.3 }).car.v).toBeGreaterThan(5);
  });
  it('an ambulance on a call behind them: they pull to the right, slow down, do not stop, and come back', () => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 500, 0], { width: 9 }));
    const sim = new TrafficSim(lanes, KINDS, () => 0);
    const list = [60, 85, 200].map((s) => Object.assign(start(lanes, -500, 0, 1, 10), { s }));
    const other = Object.assign(start(lanes, 500, 0, -1, 10), { s: 380 });
    for (const v of [...list, other]) v.place(0, () => 0), sim.enter(v);
    let calls = true;
    sim.giveWay = () => (calls ? { x: list[0]!.x - 25, z: list[0]!.z, heading: -Math.PI / 2 } : null);
    let slowest = 99;
    for (let i = 0; i < 60 * 5; i++) {
      sim.step(1 / 60, env({ x: -400, sees: () => true }));
      slowest = Math.min(slowest, ...list.map((v) => v.v));
    }
    expect(list[0]!.side).toBeGreaterThan(0.8);
    expect(list[1]!.side).toBeGreaterThan(0.8);
    expect(list[0]!.v).toBeLessThan(6);
    expect(slowest, 'nobody stops dead').toBeGreaterThan(3);
    expect([list[2]!.side, other.side], 'far ahead, and on the other side').toEqual([0, 0]);
    calls = false;
    for (let i = 0; i < 60 * 5; i++) sim.step(1 / 60, env({ x: -400, sees: () => true }));
    expect(list[0]!.side).toBeCloseTo(0, 3);
  });

  it.each(['the car behind makes room for the one before the bus', 'a rider pushes his bicycle back before the bus'])('face to face for good: %s', (what) => {
    const lanes = lanesOf(road('r', 'residential', [-500, 0, 500, 0]));
    for (const e of lanes.all) e.right = e.left = 0; // no room for two beside each other
    const sim = new TrafficSim(lanes, KINDS, () => 0);
    sim.freeForCar = () => false; // walls on both sides: no way round either
    const bus = Object.assign(start(lanes, 500, 0, -1), { service: { line: '1', to: 'x', stops: [] }, s: 497.5 });
    const near = Object.assign(start(lanes, -500, 0, 1), { s: 497.5 });
    const bike = what.includes('bicycle');
    if (bike) Object.assign(near, { kind: { ...CAR, width: 0.6, length: 1.8, bicycle: true } });
    const list = [bus, near, ...(bike ? [] : [Object.assign(start(lanes, -500, 0, 1), { s: 492.5 })])];
    for (const v of list) v.place(0, () => 0), sim.enter(v);
    let [most, back] = [near.x, 0];
    for (let i = 0; i < 60 * 40; i++) {
      sim.step(1 / 60, env());
      most = Math.max(most, near.x);
      back = Math.max(back, most - near.x);
    }
    expect(back, 'metres').toBeGreaterThan(1.9);
    expect(gapBetween(near.body(), bus.body())).toBeGreaterThanOrEqual(0);
  });
  it('a bicycle that falls over does not fall onto somebody; its own rider does not hold it up', () => {
    const lanes = lanesOf(road('r', 'primary', [-500, 0, 500, 0]));
    for (const own of [false, true]) {
      const sim = new TrafficSim(lanes, KINDS, ground);
      const v = start(lanes, -500, 0, 1);
      Object.assign(v, { kind: { ...CAR, width: 0.6, length: 1.8, bicycle: true }, fallen: true, wish: 1.5 });
      v.place(0, ground);
      sim.enter(v);
      const q = { x: v.x, z: v.z + 0.7, radius: 0.3, ...(own && { rider: v.id }) };
      for (let i = 0; i < 60; i++) sim.step(1 / 60, env({ x: v.x, z: v.z, people: [q] }));
      if (own) expect(v.side).toBeCloseTo(1.5, 1);
      else expect(boxDistance(v.body(), q.x, q.z)).toBeGreaterThan(0.29);
    }
  });
});

describe('something stands in the lane', () => {
  const lanes = lanesOf(road('r', 'secondary', [-500, 0, 500, 0]));
  const LEFT = { x: 0, z: 1.75, heading: Math.PI / 2, halfLength: 2.2, halfWidth: 0.9, speed: 0 };
  /** Three cars in a queue behind it; how far apart they stay from everything, and when each is past. */
  const queue = (what: 'car' | 'bus', oncoming: number, seconds = 90) => {
    const sim = new TrafficSim(lanes, [], () => 0, new Set(), rng(2));
    const cars = [440, 425, 410].map((s) => {
      const v = start(lanes, -500, 0, 1, 10);
      v.s = s;
      return v;
    });
    const others = Array.from({ length: oncoming }, (_, i) => {
      const v = start(lanes, 500, 0, -1, 10);
      v.s = 440 - i * 28;
      return v;
    });
    if (what === 'bus') {
      const path = new Path(lanes.edges.find((e) => e.ux > 0)!, 0, false, 9, lanes.junction);
      path.finish();
      const bus = new Bus(LONG_BUS, path, { line: '730', stops: [] });
      for (; bus.s < 500; bus.s++) bus.place(1, () => 0);
      bus.staying = seconds;
      others.push(bus);
    }
    for (const v of [...cars, ...others]) {
      v.place(0, () => 0);
      sim.enter(v);
    }
    const at = env({ bodies: what === 'car' ? [LEFT] : [], sees: () => true });
    const past: number[] = [];
    let [nearest, over] = [Infinity, 0];
    for (let t = 0; t < seconds && past.length < 3; t += 0.05) {
      sim.step(0.05, at);
      cars.forEach((v, i) => v.x > 25 && (past[i] ??= t));
      over = Math.max(over, ...cars.map((v) => -v.side));
      const solid = [...at.bodies, ...others.flatMap((v) => v.boxes())];
      for (const { heading, halfLength, halfWidth, x, z } of cars.map((v) => v.body())) for (const u of [-1, 0, 1]) for (const w of [-1, 1]) {
        const [fx, fz] = [-Math.sin(heading) * halfLength * u, -Math.cos(heading) * halfLength * u];
        nearest = Math.min(nearest, ...solid.map((b) => boxDistance(b, x + fx + Math.cos(heading) * halfWidth * w, z + fz - Math.sin(heading) * halfWidth * w)));
      }
    }
    return { past, nearest, over, sides: cars.map((v) => v.side) };
  };

  it('cars go round a car left there and a bus at its stop, one after the other, and touch nothing', () => {
    for (const what of ['car', 'bus'] as const) {
      const { past, nearest, over, sides } = queue(what, 0);
      expect(past.length, what).toBe(3);
      expect(past[0]!).toBeGreaterThan(10);
      expect(past[2]!).toBeLessThan(60);
      expect(nearest).toBeGreaterThan(0.1);
      expect(over).toBeGreaterThan(1.5);
      expect(Math.abs(sides[0]!), 'back in its lane').toBeLessThan(0.05);
    }
  });

  it('not while somebody comes towards them', () => {
    const [free, busy] = [queue('car', 0), queue('car', 12)];
    expect(busy.past.length).toBe(3);
    expect(busy.past[0]!).toBeGreaterThan(free.past[0]! + 5);
    expect(busy.nearest).toBeGreaterThan(0.1);
  });

  it('past the mouth of a side road only while nobody moves there', () => {
    const side = lanesOf(road('r', 'secondary', [-500, 0, 0, 0, 500, 0]), road('s', 'residential', [0, 0, 0, -500]));
    const drive = (comes: boolean): { past: number; nearest: number } => {
      const sim = new TrafficSim(side, [], () => 0, new Set(), rng(2));
      const path = new Path(side.edges.find((e) => e.ux > 0.5 && e.ax < -400)!, 0, false, 6.5, side.junction);
      path.extend(side.edges.find((e) => e.ux > 0.5 && Math.abs(e.ax) < 1)!);
      path.finish();
      const v = new Vehicle(CAR, path, 440, null);
      const cars = [v];
      if (comes) for (let i = 0; i < 6; i++) {
        const way = new Path(side.edges.find((e) => e.uz > 0.5)!, 0, false, 6.5, side.junction);
        way.extend(side.edges.find((e) => e.ux < -0.5 && Math.abs(e.ax) < 1)!);
        way.finish();
        cars.push(new Vehicle(CAR, way, 440 - i * 40, null));
      }
      for (const c of cars) {
        c.v = 8;
        c.place(0, () => 0);
        sim.enter(c);
      }
      // left there eight metres before the mouth
      const at = env({ bodies: [{ ...LEFT, x: -12 }], sees: () => true });
      let nearest = Infinity;
      for (let t = 0; t < 90; t += 0.05) {
        sim.step(0.05, at);
        if (v.x > 25) return { past: t, nearest };
        for (const c of cars.slice(1)) nearest = Math.min(nearest, gapBetween(v.body(), c.body()));
        nearest = Math.min(nearest, gapBetween(v.body(), at.bodies[0]!));
      }
      return { past: Infinity, nearest };
    };
    const [free, busy] = [drive(false), drive(true)];
    expect(free.past).toBeLessThan(40);
    expect(busy.past).toBeGreaterThan(free.past + 5);
    expect(busy.past).toBeLessThan(90);
    expect(Math.min(free.nearest, busy.nearest)).toBeGreaterThan(0.1);
  });

  it('nor past a bus that only stands in a queue itself', () => {
    const sim = new TrafficSim(lanes, [], () => 0, new Set(), rng(2));
    const [first, last] = [start(lanes, -500, 0, 1), start(lanes, -500, 0, 1)];
    const bus = new Bus(BUS, start(lanes, -500, 0, 1).path, { line: '1', to: 'x', stops: [] }, 440);
    [first.s, last.s] = [450, 425];
    for (const v of [first, bus, last]) {
      v.place(0, () => 0);
      sim.enter(v);
    }
    const at = env({ people: [{ x: -40, z: 1.75, radius: 0.35 }], sees: () => true });
    let side = 0;
    for (let i = 0; i < 60 * 20; i++) {
      sim.step(0.05, at);
      side = Math.max(side, Math.abs(last.side));
    }
    expect(bus.waited, 'it stood long enough').toBeGreaterThan(20);
    expect(side).toBe(0);
    expect(last.x).toBeLessThan(bus.x);
  });

  it('nor past a queue at a junction or a tram', () => {
    const sim = new TrafficSim(lanes, [], () => 0, new Set(), rng(2));
    const [first, second] = [start(lanes, -500, 0, 1), start(lanes, -500, 0, 1)];
    [first.s, second.s] = [450, 440];
    for (const v of [first, second]) {
      v.place(0, () => 0);
      sim.enter(v);
    }
    // somebody on foot before the first
    const at = env({ people: [{ x: -40, z: 1.75, radius: 0.35 }], sees: () => true });
    for (let i = 0; i < 40 * 20; i++) sim.step(0.05, at);
    expect(second.side).toBe(0);
    expect(second.x).toBeLessThan(first.x);
  });
});
