// Cyclists without a picture: where they ride, how they stop, and that nobody is ever run over.
import { describe, expect, it } from 'vitest';
import type { BoxCollision, RoadLine } from '../../../src/core/types';
import { Crowd, MOST, type CrowdContext } from '../../../src/cyclists/crowd';
import { RIDERS, fullness, pickRider } from '../../../src/cyclists/kinds';
import { CYCLE, Signals } from '../../../src/cyclists/signals';
import { CycleWays, lineOf, ridingOn } from '../../../src/cyclists/ways';
import { gapBetween } from '../../../src/traffic/bodies';
import { KINDS } from '../../../src/traffic/kinds';
import { Lanes, Path, beside, type RoadGraph } from '../../../src/traffic/lanes';
import { TrafficSim, Vehicle, boxDistance, type Body, type Person, type Surroundings } from '../../../src/traffic/sim';
import { RoadNetwork } from '../../../src/world/roads';
import { rng } from '../helpers';

const road = (id: string, cls: string, line: number[], more: Record<string, unknown> = {}): RoadLine => ({ id, class: cls, width: 7, line, ...more }) as RoadLine;
const BOUNDS = { x0: -500, x1: 500, z0: -500, z1: 500 };
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false, ...more });
const DT = 1 / 30;

function town(...roads: RoadLine[]) {
  const graph = new RoadNetwork(roads) as unknown as RoadGraph;
  const lanes = new Lanes(graph, BOUNDS);
  const ways = new CycleWays(graph, BOUNDS, undefined, lanes.junction);
  const sim = new TrafficSim(lanes, KINDS, () => 0, new Set(), rng(3));
  /** A cyclist on the road `id`, going east (ux > 0) or west, `along` metres after its start. */
  const ride = (id: string, ux: number, uz: number, along: number, cruise = 5): Vehicle => {
    const e = ways.edges.find((k) => k.road.id === id && k.ux * ux + k.uz * uz > 0.9 && k.len > along)!;
    const v = new Vehicle(RIDERS[0]!, ways.path(e, along), 0.98, '#fff');
    v.cruise = cruise;
    if (e.exit) v.path.finish();
    else sim.plan(v, env());
    v.place(0, () => 0);
    sim.enter(v);
    return v;
  };
  return { graph, lanes, ways, sim, ride };
}

describe('where they ride', () => {
  it('cycle ways and smaller streets, not main roads, not where it is forbidden', () => {
    const may = (cls: string, more = {}): boolean => ridingOn(road('r', cls, [0, 0, 9, 0], more)) !== null;
    expect(['cycleway', 'residential', 'tertiary', 'living_street'].map((c) => may(c))).toEqual([true, true, true, true]);
    expect(['motorway', 'trunk', 'trunk_link', 'primary', 'secondary', 'footway', 'path', 'steps'].map((c) => may(c))).toEqual(Array(8).fill(false));
    expect([may('path', { bicycle: 'designated' }), may('footway', { bicycle: 'yes' }), may('footway', { bicycle: 'no' }), may('residential', { access: 'private' })]).toEqual([true, true, false, false]);
  });

  it('keeps to the right edge of a street, and to its line on a cycle way, within half a metre', () => {
    const t = town(road('s', 'residential', [-500, 0, 500, 0]), road('c', 'cycleway', [-500, 60, 500, 60], { width: 2 }));
    const [east, west, cycle] = [t.ride('s', 1, 0, 100), t.ride('s', -1, 0, 100), t.ride('c', 1, 0, 100)];
    for (let i = 0; i < 40 / DT; i++) {
      t.sim.step(DT, env());
      expect(Math.abs(east.z - 2.9)).toBeLessThan(0.5); // the kerb is at 3.5
      expect(Math.abs(west.z + 2.9)).toBeLessThan(0.5);
      expect(Math.abs(cycle.z - 60 - lineOf({ width: 2 }, true))).toBeLessThan(0.5);
    }
    expect(east.x, 'and gets on').toBeGreaterThan(-300);
    expect(west.x).toBeLessThan(300);
    expect(east.v).toBeCloseTo(5, 0);
  });

  it('no edge leads against a one-way street or over a footbridge', () => {
    const t = town(road('o', 'residential', [-500, 0, 500, 0], { oneway: true }), road('b', 'path', [-500, 50, 500, 50], { width: 2, bicycle: 'yes', bridge: true }));
    expect(t.ways.edges.map((e) => [e.road.id, e.ux])).toEqual([['o', 1]]);
  });
});

describe('lights and priority', () => {
  const cross = [road('ew', 'tertiary', [-500, 0, 0, 0, 500, 0]), road('ns', 'tertiary', [0, -500, 0, 0, 0, 500], { width: 6 })];

  it('stops at red before the line, never passes a red one, and rides on at green', () => {
    const t = town(...cross);
    const lights = (t.sim.lights = new Signals(t.graph, [{ x: 8, z: 4 }, { x: -8, z: -4 }], t.ways.junction));
    let stops = 0;
    for (let k = 0; k < 10; k++) {
      t.sim.vehicles.length = 0;
      const v = t.ride('ew', 1, 0, 420 + k * 4);
      const c = v.path.crossings[0]!;
      let stood = false;
      let entered = '';
      for (let i = 0; i < (CYCLE + 45) / DT; i++) {
        const before = v.s + v.nose;
        t.sim.step(DT, env());
        if (v.v === 0 && v.reason === 'signal') {
          stood = true;
          expect(v.s + v.nose).toBeLessThan(c.in + 0.3);
        }
        if (before <= c.in + 0.3 && v.s + v.nose > c.in + 0.3) entered = lights.at(c.node, 1, 0, t.sim.time)!.light;
      }
      expect(['green', 'yellow']).toContain(entered);
      if (stood) stops++;
    }
    expect(stops, 'some of them met a red one').toBeGreaterThan(2);
  });

  it('both sides are never green at once', () => {
    const t = town(...cross);
    const lights = new Signals(t.graph, [{ x: 8, z: 4 }], t.ways.junction);
    const node = t.graph.nodes.findIndex((n) => n.x === 0 && n.z === 0);
    const seen = new Set<string>();
    for (let s = 0; s < CYCLE; s += 0.5) {
      const [a, b] = [lights.at(node, 1, 0, s)!.light, lights.at(node, 0, 1, s)!.light];
      expect(a !== 'red' && b !== 'red').toBe(false);
      seen.add(a).add(b);
    }
    expect(seen.size).toBe(3);
  });

  it('from a cycle way that crosses a main road it lets the cars pass first', () => {
    const t = town(road('main', 'secondary', [-500, 0, 0, 0, 500, 0]), road('c', 'cycleway', [0, -500, 0, 0, 0, 500], { width: 2 }));
    const bike = t.ride('c', 0, 1, 470);
    const e = t.lanes.edges.find((k) => k.ux > 0.9 && k.ax === -500)!;
    const path = new Path(e, 440, false, 6.5, t.lanes.junction);
    path.extend(e.next[0]!);
    path.finish();
    const car = new Vehicle(KINDS[0]!, path, 3, null);
    car.v = 12;
    t.sim.enter(car);
    let least = Infinity;
    for (let i = 0; i < 30 / DT; i++) {
      t.sim.step(DT, env({ budget: 1 }));
      least = Math.min(least, gapBetween(car.body(), bike.body()));
    }
    expect(least).toBeGreaterThan(1);
    expect(bike.z, 'over it after the car').toBeGreaterThan(20);
  });
});

describe('with cars and people', () => {
  it('a car behind follows at the pace of the bicycle and never touches it', () => {
    const t = town(road('s', 'residential', [-500, 0, 500, 0]));
    const bike = t.ride('s', 1, 0, 60, 4);
    const e = t.lanes.edges.find((k) => k.ux > 0.9)!;
    const car = new Vehicle(KINDS[0]!, new Path(e, 10, false, 6.5, t.lanes.junction), 3, null);
    car.path.finish();
    car.v = 8;
    t.sim.enter(car);
    for (let i = 0; i < 60 / DT; i++) {
      t.sim.step(DT, env({ budget: 1, x: -400 }));
      expect(gapBetween(car.body(), bike.body())).toBeGreaterThan(0.8);
      expect(car.x).toBeLessThan(bike.x);
    }
    expect(Math.abs(car.v - bike.v)).toBeLessThan(0.6);
    expect(car.behind).toBe(bike);
  });

  it('rings and brakes for a person in the way when there is no room, and waits', () => {
    const t = town(road('c', 'cycleway', [-500, 0, 500, 0], { width: 1.2 }));
    const bike = t.ride('c', 1, 0, 100);
    const p: Person = { x: -360, z: 0.1, radius: 0.35 };
    for (let i = 0; i < 25 / DT; i++) {
      t.sim.step(DT, env({ people: [p] }));
      expect(boxDistance(bike.body(), p.x, p.z) - p.radius).toBeGreaterThan(0.3);
    }
    expect([bike.v, bike.reason]).toEqual([0, 'person']);
    expect(bike.rung).toBeGreaterThan(0);
  });

  it('goes round a person at the edge of a street without touching him, and back to the edge', () => {
    const t = town(road('s', 'residential', [-500, 0, 500, 0]));
    const bike = t.ride('s', 1, 0, 100);
    const p: Person = { x: -340, z: 2.9, radius: 0.35 };
    let least = Infinity;
    let widest = Infinity;
    for (let i = 0; i < 50 / DT; i++) {
      t.sim.step(DT, env({ people: [p] }));
      least = Math.min(least, boxDistance(bike.body(), p.x, p.z) - p.radius);
      widest = Math.min(widest, bike.z);
    }
    expect(least).toBeGreaterThan(0.1);
    expect(widest, 'stays on its own half').toBeGreaterThan(0.3);
    expect(bike.x, 'is past him').toBeGreaterThan(-320);
    expect(Math.abs(bike.z - 2.9)).toBeLessThan(0.5);
  });
});

/** A crowd with one cyclist put in by hand. */
function meeting(more: Partial<CrowdContext> = {}) {
  const t = town(road('s', 'residential', [-500, 0, 500, 0]));
  const log: string[] = [];
  const boxes = new Map<string, readonly BoxCollision[]>();
  const crowd = new Crowd({
    sim: t.sim, ways: t.ways, groundAt: () => 0, quality: () => 'high', zoneAt: () => 'street', isLoaded: () => true, sees: () => true, open: () => true,
    solid: (id, b) => void boxes.set(id, b), onFall: () => log.push('fall'), onScold: (_, w) => log.push(w), random: rng(1), ...more,
  });
  crowd.wanted = () => 0;
  const v = t.ride('s', 1, 0, 480);
  const rider = { id: 1, v, kind: RIDERS[0]!, look: '', variant: 0, fall: null, heard: 0, solid: false } as Crowd['riders'][number];
  crowd.riders.push(rider);
  return { ...t, crowd, v, rider, log, boxes };
}
const carAt = (x: number, z: number, heading: number, speed: number): Body => ({ x, z, heading, halfLength: 2.1, halfWidth: 0.92, speed });
const EAST = -Math.PI / 2;

describe("the player's car", () => {
  /** The car keeps its course whatever happens: the worst driver there is. */
  function drive(m: ReturnType<typeof meeting>, car: Body, seconds: number, rival = false) {
    const phases: string[] = [];
    let least = Infinity;
    for (let i = 0; i < seconds / DT; i++) {
      car.x -= Math.sin(car.heading) * car.speed * DT;
      car.z -= Math.cos(car.heading) * car.speed * DT;
      m.sim.step(DT, env({ bodies: [car], people: m.crowd.near(0, 0, 900) }));
      if (rival) m.crowd.update(DT, { x: 0, z: 0 }, null, undefined, [car]);
      else m.crowd.update(DT, { x: 0, z: 0 }, car);
      const phase = m.rider.fall?.phase ?? 'riding';
      if (phases.at(-1) !== phase) phases.push(phase);
      const f = m.rider.fall;
      least = Math.min(least, f ? boxDistance(car, f.x, f.z) - 0.25 : m.v.fallen ? Infinity : gapBetween(car, m.v.body()));
    }
    return { phases, least };
  }

  for (const [name, x, z, heading, speed] of [
    ['from behind', -70, 2.9, EAST, 14], ['at full speed', -200, 2.6, EAST, 38], ['head on', 70, 2.9, -EAST, 10], ['a little to one side', -70, 2.1, EAST, 14],
  ] as const) {
    it(`${name}: he jumps clear, gets up, scolds once and rides on`, () => {
      const m = meeting();
      const { phases, least } = drive(m, carAt(x, z, heading, speed), 25);
      expect(phases).toEqual(['riding', 'jump', 'down', 'rise', 'scold', 'walk', 'mount', 'riding']);
      expect(least, 'never touched').toBeGreaterThan(0);
      expect([m.log.length, m.log[0]]).toEqual([2, 'fall']);
      expect(m.crowd.count).toEqual({ falls: 1, back: 1, stood: 0 });
      expect([m.v.fallen, m.sim.count.hits]).toEqual([false, 0]);
      expect(m.v.v, 'rides again').toBeGreaterThan(3);
      expect(Math.abs(m.v.z - 2.9), 'at the edge again').toBeLessThan(0.5);
      expect(m.boxes.get('cyclist 1'), 'no wall is left behind').toEqual([]);
    });
  }

  it('jumps for a rival in a race as well, and that is not the player\'s fault', () => {
    const whose: boolean[] = [];
    const m = meeting({ onFall: (_, own) => whose.push(own) });
    const { phases, least } = drive(m, carAt(-200, 2.6, EAST, 38), 25, true);
    expect(phases).toEqual(['riding', 'jump', 'down', 'rise', 'scold', 'walk', 'mount', 'riding']);
    expect(least).toBeGreaterThan(0);
    expect(whose).toEqual([false]);
  });

  it('from the side out of a drive', () => {
    const m = meeting();
    // meets him at about x = −10
    const car = carAt(-10, 42, 0, 9);
    const { phases, least } = drive(m, car, 25);
    expect(least).toBeGreaterThan(0);
    expect(['riding', 'riding,jump,down,rise,scold,walk,mount,riding']).toContain(phases.join());
  });

  it('at walking pace nothing happens', () => {
    const m = meeting();
    m.v.v = 0;
    m.v.cruise = 0.01;
    const { phases } = drive(m, carAt(-26, 2.9, EAST, 1.4), 4);
    expect([phases, m.log]).toEqual([['riding'], []]);
  });

  it('a car that passes with a metre between them is no reason to jump', () => {
    const m = meeting();
    expect(drive(m, carAt(-70, 0.6, EAST, 14), 10).phases).toEqual(['riding']);
  });

  it('jumps to the other side when a wall is on the nearer one, and stays between two walls', () => {
    const one = meeting({ open: (_, z) => z < 3.4 });
    expect(drive(one, carAt(-70, 2.5, EAST, 14), 25).phases.length).toBe(8);
    const both = meeting({ open: () => false });
    drive(both, carAt(-70, 2.9, EAST, 14), 10);
    expect(both.crowd.count.falls).toBe(0);
    expect(both.crowd.count.stood).toBeGreaterThan(0);
  });

  it('a car that waits on his bicycle holds him up, no longer', () => {
    const m = meeting();
    const car = carAt(-70, 2.9, EAST, 14);
    let was = '';
    for (let i = 0; i < 60 / DT; i++) {
      car.x += car.speed * DT;
      if (m.rider.fall && Math.abs(car.x - m.v.x) < 0.4) car.speed = 0;
      if (i === Math.round(30 / DT)) {
        was = m.rider.fall?.phase ?? '';
        car.speed = 12;
      }
      m.sim.step(DT, env({ people: m.crowd.near(0, 0, 900) }));
      m.crowd.update(DT, { x: 0, z: 0 }, car);
    }
    expect(['scold', 'walk']).toContain(was);
    expect(m.crowd.count).toEqual({ falls: 1, back: 1, stood: 0 });
  });
});

describe('how many', () => {
  const streets = [-300, -200, -100, 0, 100, 200, 300].flatMap((k) => [
    road(`h${k}`, 'residential', [-500, k, ...[-300, -200, -100, 0, 100, 200, 300].flatMap((x) => [x, k]), 500, k]),
    road(`v${k}`, 'residential', [k, -500, ...[-300, -200, -100, 0, 100, 200, 300].flatMap((z) => [k, z]), k, 500]),
  ]);
  const make = (more: Partial<CrowdContext> = {}) => {
    const t = town(...streets);
    return { ...t, crowd: new Crowd({ sim: t.sim, ways: t.ways, groundAt: () => 0, quality: () => 'high', zoneAt: () => 'street', isLoaded: () => true, sees: () => false, open: () => true, solid: () => {}, random: rng(7), ...more }) };
  };
  const run = (m: ReturnType<typeof make>, seconds: number, me: { x: number; z: number }, each: () => void): void => {
    for (let i = 0; i < seconds / DT; i++) {
      m.sim.step(DT, env(me));
      m.crowd.update(DT, me, null);
      each();
    }
  };

  it('the most is never passed, by quality, and it is reached at school time', () => {
    for (const quality of ['low', 'medium', 'high'] as const) {
      const m = make({ quality: () => quality, zoneAt: () => 'school' });
      m.crowd.hour = 7.7;
      let most = 0;
      run(m, 60, { x: 0, z: 0 }, () => (most = Math.max(most, m.crowd.riders.length, m.sim.vehicles.length)));
      expect(most, quality).toBe(MOST[quality]);
    }
    expect(MOST.high).toBe(12);
  });

  it('few at night, more at the hours of school; pupils then, none at night', () => {
    expect(Math.round(MOST.high * fullness('street', 23.5))).toBe(1);
    expect(fullness('school', 7.7)).toBeGreaterThan(fullness('school', 10.5));
    expect(fullness('school', 13.5)).toBe(1);
    const share = (hour: number): number => {
      const r = rng(4);
      return Array.from({ length: 400 }, () => pickRider('school', hour, r).id).filter((k) => k === 'school').length / 400;
    };
    expect(share(7.7)).toBeGreaterThan(0.6);
    expect(share(23)).toBe(0);
  });

  it('the weather keeps them at home: a third of them in rain, none in a storm; who is in the picture rides on', () => {
    let seen = false;
    const m = make({ sees: () => seen });
    const me = { x: 0, z: 0 };
    const dry = m.crowd.wanted(0, 0);
    run(m, 30, me, () => {});
    expect(m.crowd.riders.length).toBe(dry);
    m.crowd.share = 0.33;
    expect(m.crowd.wanted(0, 0)).toBeLessThanOrEqual(dry / 2);
    expect(m.crowd.wanted(0, 0)).toBeGreaterThan(0);
    m.crowd.share = 0;
    seen = true;
    run(m, 1, me, () => {});
    expect(m.crowd.riders.length).toBe(dry);
    seen = false;
    run(m, 1, me, () => {});
    expect(m.crowd.riders.filter((r) => Math.hypot(r.v.x, r.v.z) >= 25)).toEqual([]);
  });

  it('nobody is made or stays where the tile is not loaded', () => {
    let west = false;
    const m = make({ isLoaded: (x) => (west ? x < -20 : x > 20) });
    let ever = 0;
    run(m, 90, { x: 0, z: 0 }, () => {
      ever = Math.max(ever, m.crowd.riders.length);
      for (const r of m.crowd.riders) expect(r.v.x).toBeGreaterThan(20);
    });
    expect(ever).toBeGreaterThan(4);
    west = true;
    run(m, 60, { x: 0, z: 0 }, () => m.crowd.riders.forEach((r) => expect(r.v.x).toBeLessThan(-20)));
    const none = make({ isLoaded: () => false });
    run(none, 20, { x: 0, z: 0 }, () => expect(none.sim.vehicles.length).toBe(0));
  });

  it('nobody appears or vanishes in the picture; far ones go; a jump across the map starts anew', () => {
    const sees = (x: number, z: number): boolean => Math.abs(x) < 90 && z < 0 && z > -90;
    const m = make({ sees });
    m.crowd.update(DT, { x: 0, z: 0 }, null);
    let was = new Map(m.crowd.riders.map((r) => [r, { x: r.v.x, z: r.v.z }]));
    run(m, 90, { x: 0, z: 0 }, () => {
      for (const r of m.crowd.riders) if (!was.has(r)) expect(sees(r.v.x, r.v.z) && Math.hypot(r.v.x, r.v.z) < 30).toBe(false);
      for (const [r, p] of was) if (!m.crowd.riders.includes(r)) expect(sees(p.x, p.z)).toBe(false);
      was = new Map(m.crowd.riders.map((r) => [r, { x: r.v.x, z: r.v.z }]));
    });
    const old = [...m.crowd.riders];
    m.crowd.update(DT, { x: 350, z: 350 }, null);
    expect(m.crowd.riders.some((r) => old.includes(r))).toBe(false);
    for (const r of m.crowd.riders) expect(Math.hypot(r.v.x - 350, r.v.z - 350)).toBeLessThan(180);
    expect(m.sim.vehicles.length).toBe(m.crowd.riders.length);
  });

  it('five minutes with cars: the cars keep their number and nobody touches anybody', () => {
    const m = make();
    const around = env({ budget: 16 });
    m.sim.fill(around);
    let nearest = Infinity;
    let moved = 0;
    for (let i = 0; i < 300 / 0.05; i++) {
      m.sim.step(0.05, around);
      m.crowd.update(0.05, { x: 0, z: 0 }, null);
      if (i % 5) continue;
      const list = m.sim.vehicles.map((v) => ({ v, b: v.body() }));
      expect(list.filter(({ v }) => !v.kind.bicycle).length).toBeLessThanOrEqual(16);
      for (const { v, b } of list) {
        if (v.kind.bicycle) moved = Math.max(moved, v.rolled);
        for (const o of list) if (o.v.id > v.id && (v.kind.bicycle || o.v.kind.bicycle) && Math.hypot(o.b.x - b.x, o.b.z - b.z) < 8) nearest = Math.min(nearest, gapBetween(b, o.b));
      }
    }
    console.log(`with cars: nearest ${nearest.toFixed(2)} m, longest ride ${moved.toFixed(0)} m, made ${m.sim.count.made}`);
    expect(nearest).toBeGreaterThan(0.1);
    expect(moved).toBeGreaterThan(150);
  });
});

it('a line beside the way is to the right of it', () => {
  expect(beside({ ax: 0, az: 0, ux: 1, uz: 0 }, 5, 2)).toEqual({ x: 5, z: 2 });
});
