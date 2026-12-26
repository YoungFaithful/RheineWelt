// Streets closed for an event: the shapes, the lanes, the way round, the trams, and that everything is as before afterwards.
import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../../src/core/types';
import { CycleWays } from '../../../src/cyclists/ways';
import { createClosures } from '../../../src/game/events/closures';
import type { EventRun } from '../../../src/game/calendar';
import { Closure, wrongClosed } from '../../../src/traffic/closure';
import { Lanes, type Edge, type EdgeNet } from '../../../src/traffic/lanes';
import { TrafficSim } from '../../../src/traffic/sim';
import { KINDS } from '../../../src/traffic/kinds';
import { RailRuns } from '../../../src/traffic/rails/runs';
import type { RailLine } from '../../../src/traffic/rails/path';
import { RoadNetwork } from '../../../src/world/roads';
import { rng } from '../helpers';

// a town of 5 × 5 streets, 100 m apart, cut at every crossing
const road = (id: string, name: string, line: number[], more: object = {}): RoadLine => ({ id, name, class: 'residential', width: 7, line, ...more }) as unknown as RoadLine;
const at = [0, 100, 200, 300, 400];
const roads = [
  ...at.map((x, i) => road(`v${i}`, `Quer ${i}`, at.flatMap((z) => [x, z]))),
  ...at.map((z, i) => road(`h${i}`, `Lang ${i}`, at.flatMap((x) => [x, z]))),
  road('u', 'Lang 2', [0, 200, 400, 200], { tunnel: true, layer: -1 }),
];
const net = new RoadNetwork(roads);
const bounds = { x0: -500, x1: 900, z0: -500, z1: 900 };
const middle = new Closure('m', { streets: [{ name: 'Lang 2', from: [120, 200], to: [280, 200] }] }, roads);
const shuts = (c: Closure) => (e: Edge): boolean => c.crosses(e.ax, e.az, e.bx, e.bz);
const shape = (n: EdgeNet): string[] => n.edges.map((e) => `${[e.ax, e.az, e.bx, e.bz, e.road.id]} -> ${e.next.map((k) => [k.bx, k.bz]).sort().join(' | ')}`).sort();

describe('the shape', () => {
  it('takes a street between two places, over its width and a little more, and nothing else', () => {
    expect(middle.inside(200, 200)).toBe(true);
    expect(middle.inside(200, 205)).toBe(true);
    expect(middle.inside(200, 208)).toBe(false);
    expect(middle.inside(100, 200)).toBe(false);
    expect(middle.inside(200, 300)).toBe(false);
    expect(middle.crosses(200, 100, 200, 300)).toBe(true);
    expect(middle.crosses(0, 100, 400, 100)).toBe(false);
  });
  it('takes an outline', () => {
    const c = new Closure('a', { areas: [[0, 0, 10, 0, 10, 10, 0, 10]] });
    expect([c.inside(5, 5), c.inside(11, 5), c.empty]).toEqual([true, false, false]);
  });
  it('says what is wrong with a file', () => {
    expect(wrongClosed({})).toHaveLength(1);
    expect(wrongClosed({ areas: [[1, 2, 3]] })).toHaveLength(1);
    expect(wrongClosed({ streets: [{ name: 'x', from: [0, 0], to: [1, 1] }] })).toEqual([]);
  });
});

describe('lanes and cycle ways', () => {
  it.each([
    ['lanes', (some?: typeof net.segments): EdgeNet => new Lanes(net, bounds, undefined, undefined, some)],
    ['cycle ways', (some?: typeof net.segments): EdgeNet => new CycleWays(net, bounds, undefined, [], undefined, some)],
  ])('%s: none leads in, and afterwards all is as before', (_, make) => {
    const n = make();
    const before = shape(n);
    expect(before.length).toBeGreaterThan(50);
    const other = new Closure('o', { areas: [[150, 150, 250, 150, 250, 250, 150, 250]] });
    n.closeFor('m', shuts(middle));
    const once = shape(n);
    expect(once.length).toBeLessThan(before.length);
    for (const e of n.edges) {
      expect(shuts(middle)(e)).toBe(false);
      expect(e.next.length).toBeGreaterThan(0);
      for (const k of e.next) expect(n.edges).toContain(k);
    }
    // two that lie over each other
    n.closeFor('o', shuts(other));
    n.openAgain('m');
    for (const e of n.edges) expect(shuts(other)(e)).toBe(false);
    n.closeFor('m', shuts(middle));
    n.openAgain('o');
    expect(shape(n)).toEqual(once);
    n.openAgain('m');
    expect(shape(n)).toEqual(before);
    expect(n.blocked).toEqual([]);
  });
  it('a tile that comes later is closed too', () => {
    const [whole, late] = [new Lanes(net, bounds), new Lanes(net, bounds, undefined, undefined, [])];
    for (const n of [whole, late]) n.closeFor('m', shuts(middle));
    late.grow('t', net.segments);
    expect(shape(late)).toEqual(shape(whole));
  });
});

describe('traffic', () => {
  /** Traffic for 20 s, then the street is closed, then `seconds` more. The same seed gives the same traffic. */
  const closing = (seed: number, seconds: number): { sim: TrafficSim; inside: number } => {
    const lanes = new Lanes(net, bounds);
    const sim = new TrafficSim(lanes, KINDS, () => 0, undefined, rng(seed));
    const env = { x: 200, z: 200, budget: 25, bodies: [], people: [], sees: () => false } as unknown as Parameters<TrafficSim['step']>[1];
    sim.fill(env);
    for (let i = 0; i < 600; i++) sim.step(1 / 30, env);
    expect(sim.vehicles.length).toBeGreaterThan(8);
    lanes.closeFor('m', shuts(middle));
    sim.closed = (x, z) => middle.inside(x, z);
    sim.clearClosed();
    let inside = 0;
    for (let i = 0; i < seconds * 30; i++) {
      sim.step(1 / 30, env);
      inside += sim.vehicles.filter((v) => middle.inside(v.x, v.z)).length;
    }
    return { sim, inside };
  };
  // 15: a nose was over the edge when the street closed; 32: one was too fast to stop before it. Both drove through
  it.each([15, 32])('whoever is inside is gone, and in ten minutes nobody drives in (seed %i)', (seed) => {
    const { sim, inside } = closing(seed, 600);
    expect(inside).toBe(0);
    expect(sim.vehicles.length).toBeGreaterThan(8);
    expect(sim.vehicles.some((v) => v.v > 2)).toBe(true);
  });
  it('nor does anybody in the first seconds, whatever the traffic was like', () => {
    const wrong = Array.from({ length: 40 }, (_, i) => i + 1).filter((seed) => closing(seed, 10).inside > 0);
    expect(wrong).toEqual([]);
  });
  it('the way for a car goes round it, on foot straight through, and as before when it is open', () => {
    const [from, to] = [{ x: 105, z: 200 }, { x: 295, z: 200 }];
    const metres = (m: 'car' | 'foot'): number => net.route(from, to, { for: m }).length;
    const free = metres('car');
    net.setClosed((s) => middle.crosses(s.ax, s.az, s.bx, s.bz));
    const way = net.route(from, to, { for: 'car' });
    expect(way.parts.filter((p) => p.profile === 'car').some((p) => p.points.some((q) => middle.inside(q.x, q.z)))).toBe(false);
    expect(metres('foot')).toBeLessThan(200);
    net.setClosed(null);
    expect(metres('car')).toBeCloseTo(free, 3);
  });
});

describe('trams', () => {
  const line = { ref: '1', to: 'Ende', kind: 'tram', line: [-1000, 0, 200, 1000, 0, 200], speed: [40, 40], stops: [] } as unknown as RailLine;
  const drive = (trams: boolean): { inside: number; west: number; east: number } => {
    const sim = new TrafficSim(new Lanes(net, bounds), [], () => 0);
    const runs = new RailRuns(sim, [line], () => true, () => 0.5, []);
    if (trams) runs.close((x, z) => middle.inside(x, z));
    const env = { x: 200, z: 260, budget: 0, bodies: [], people: [], sees: () => false } as unknown as Parameters<TrafficSim['step']>[1];
    const seen = { inside: 0, west: 0, east: 0 };
    for (let i = 0; i < 30 * 1200; i++) {
      runs.update(1 / 30, env);
      sim.step(1 / 30, env);
      if (i % 30) continue;
      for (const b of runs.trains.flatMap((t) => t.boxes())) seen[middle.inside(b.x, b.z) ? 'inside' : b.x < 200 ? 'west' : 'east']++;
    }
    return seen;
  };
  it('run through where the event does not say otherwise', () => expect(drive(false).inside).toBeGreaterThan(0));
  it('end before it and go on behind it where it does', () => {
    const seen = drive(true);
    expect(seen.inside).toBe(0);
    expect(seen.west).toBeGreaterThan(0);
    expect(seen.east).toBeGreaterThan(0);
  });
});

describe('an event with closed streets', () => {
  it('passes on every moment of the part it goes round', () => {
    const heard: string[] = [];
    const part = createClosures(() => [], () => {}).around({ begin: () => heard.push('begin'), update: () => heard.push('update'), draw: () => heard.push('draw'), end: () => heard.push('end') });
    const run = { event: { id: 'x' } } as never;
    part.begin(run);
    part.update!(0.1, run);
    part.draw!();
    part.end();
    expect(heard).toEqual(['begin', 'update', 'draw', 'end']);
  });

  it('closes them from begin to end', () => {
    const told: string[][] = [];
    const closures = createClosures(() => roads, (l) => told.push(l.map((c) => c.id)));
    const part = closures.around({ begin: () => {}, end: () => {} });
    part.begin({ event: { id: 'fest', closed: { streets: [{ name: 'Lang 2', from: [120, 200], to: [280, 200] }] } } } as unknown as EventRun);
    expect(closures.list).toHaveLength(1);
    part.end();
    expect(told).toEqual([['event fest'], []]);
  });
});
