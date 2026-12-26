// Routes per kind of movement: who may use what, one-way streets, the rest that is walked, when a
// way is planned again — and 50 seeded pairs of places per kind on the real map.
import { describe, expect, it } from 'vitest';
import { createEvents } from '../../src/core/events';
import type { Movement, RoadLine, RouteResult, WorldApi } from '../../src/core/types';
import { MapState } from '../../src/ui/map/state';
import { RoadNetwork, type Blocked } from '../../src/world/roads';
import { alongWay, Navigation, reasonToPlan, type Plan } from '../../src/world/routing/navigation';
import { Obstacles } from '../../src/world/routing/obstacles';
import { PROFILES, costs } from '../../src/world/routing/profiles';
import { RouteTrack } from '../../src/world/routing/track';
import { rng } from './helpers';
import { loadTown } from './town';

const road = (id: string, cls: string, line: number[], more: Partial<RoadLine> = {}): RoadLine => ({ id, class: cls, width: 6, line, ...more });
const kinds = (r: RouteResult): string => r.parts.map((p) => `${p.profile}${p.across ? ' across' : ''}`).join(', ');
const end = (r: RouteResult): { x: number; z: number } => r.parts.at(-1)!.points.at(-1)!;

describe('profiles', () => {
  const open = (cls: string, m: Movement, more: Partial<RoadLine> = {}): boolean => costs(road('r', cls, [], more), m)[0] < Infinity;
  it('what each may use', () => {
    expect(['footway', 'path', 'steps', 'residential', 'motorway'].map((c) => open(c, 'walk'))).toEqual([true, true, true, true, false]);
    expect(['footway', 'path', 'steps', 'residential', 'motorway'].map((c) => open(c, 'bicycle'))).toEqual([false, true, false, true, false]);
    expect(['footway', 'path', 'steps', 'residential', 'motorway'].map((c) => open(c, 'car'))).toEqual([false, false, false, true, true]);
    expect(open('residential', 'heavy')).toBe(true);
    expect(open('residential', 'heavy', { width: 3 }), 'too narrow').toBe(false);
    expect(open('track', 'heavy')).toBe(false);
    expect(open('residential', 'walk', { foot: 'no' })).toBe(false);
    expect(open('residential', 'car', { access: 'no' })).toBe(false);
  });

  it('low bridges stop the lorry and the bus, not the car', () => {
    const net = new RoadNetwork([road('low', 'residential', [0, 0, 100, 0]), road('round', 'residential', [0, 0, 0, 60, 100, 60, 100, 0])]);
    // a slab 3 m above the short way
    const slab = { vertices: new Float32Array([40, 3, -10, 60, 3, -10, 60, 3, 10, 40, 3, 10]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    net.readStructures([slab], () => 0);
    expect(net.route({ x: 0, z: 0 }, { x: 100, z: 0 }, { for: 'car' }).length).toBeCloseTo(100, 5);
    expect(net.route({ x: 0, z: 0 }, { x: 100, z: 0 }, { for: 'heavy' }).length).toBeCloseTo(220, 5);
  });

  it('boat and aircraft go straight', () => {
    const net = new RoadNetwork([road('r', 'residential', [0, 0, 0, 100, 100, 100])]);
    for (const m of ['boat', 'fly'] as const) expect(net.route({ x: 0, z: 0 }, { x: 100, z: 100 }, { for: m }).length).toBeCloseTo(141.42, 1);
  });
});

describe('one-way streets', () => {
  const ring = [road('one', 'residential', [0, 0, 100, 0], { oneway: true }), road('round', 'residential', [100, 0, 100, 400, 0, 400, 0, 0])];
  it('are obeyed even when the legal way is nine times as long; on foot they do not matter', () => {
    const net = new RoadNetwork(ring);
    expect(net.route({ x: 100, z: 0 }, { x: 0, z: 0 }, { for: 'car' }).length).toBeCloseTo(900, 5);
    expect(net.route({ x: 100, z: 0 }, { x: 0, z: 0 }, { for: 'foot' }).length).toBeCloseTo(100, 5);
  });
  it('are driven the wrong way only when nothing else leads there', () => {
    const net = new RoadNetwork([ring[0]!]);
    expect(net.route({ x: 100, z: 0 }, { x: 0, z: 0 }, { for: 'car' }).length).toBeCloseTo(100, 5);
  });
});

describe('a goal the vehicle cannot reach', () => {
  const net = new RoadNetwork([road('r', 'residential', [0, 0, 60, 0, 100, 0]), road('p', 'path', [60, 0, 60, 80, 90, 80])]);
  it('gives the drive to the best place to get out, and the rest to walk', () => {
    const r = net.route({ x: 0, z: 0 }, { x: 90, z: 80 }, { for: 'car' });
    expect(kinds(r)).toBe('car, walk');
    expect(r.parts[0]!.points.at(-1)).toMatchObject({ x: 60, z: 0 });
    expect(r.parts.map((p) => Math.round(p.length))).toEqual([60, 110]);
    expect(r.length).toBeCloseTo(170, 5);
    const pieces = RouteTrack.of(r).pieces();
    expect(pieces.map((p) => p.dashed)).toEqual([false, true]);
    expect(pieces[0]!.points.at(-1)).toMatchObject({ x: 60, z: 0 });
    expect(pieces[1]!.points[0], 'without a gap').toMatchObject({ x: 60, z: 0 });
  });
  it('ends at the road when the goal lies beside it', () => {
    expect(kinds(net.route({ x: 0, z: 0 }, { x: 80, z: -10 }, { for: 'car' }))).toBe('car');
    expect(kinds(net.route({ x: 0, z: 0 }, { x: 80, z: -10 }, { for: 'walk' }))).toBe('walk, walk across');
  });
  it('comes as near as the road goes when there is no way at all, and never says no', () => {
    const island = new RoadNetwork([road('r', 'residential', [0, 0, 100, 0]), road('far', 'residential', [500, 0, 600, 0])]);
    for (const m of ['walk', 'car'] as const) {
      const r = island.route({ x: 0, z: 0 }, { x: 600, z: 0 }, { for: m });
      expect(r.points.at(-1)).toMatchObject({ x: 100, z: 0 });
      expect(end(r)).toMatchObject({ x: 600, z: 0 });
    }
    expect(end(new RoadNetwork([]).route({ x: 0, z: 0 }, { x: 5, z: 5 }, { for: 'car' }))).toMatchObject({ x: 5, z: 5 });
  });
  it('goes round a house to the road, not through it', () => {
    const obstacles = new Obstacles();
    obstacles.area([[-10, -12, 10, -12, 10, -6, -10, -6]]);
    const blocked: Blocked = Object.assign(() => false, { obstacles });
    const n = new RoadNetwork([road('r', 'residential', [-100, 0, 100, 0])], blocked);
    const r = n.route({ x: 0, z: -20 }, { x: 80, z: 0 }, { for: 'walk' });
    const first = r.parts[0]!;
    expect(first.across).toBe(true);
    expect(first.points.length).toBeGreaterThan(2);
    for (let i = 0; i + 1 < first.points.length; i++) expect(obstacles.crosses(first.points[i]!.x, first.points[i]!.z, first.points[i + 1]!.x, first.points[i + 1]!.z, 1, 0)).toBe(false);
  });
  it('does not lead along the very end of the world', () => {
    const n = new RoadNetwork([road('in', 'footway', [50, 0, 100, 0]), road('back', 'footway', [100, 0, 50, 40]), road('round', 'footway', [50, 0, 0, 0, 0, 40, 50, 40])]);
    n.addSolids({ boxes: [], posts: [], bounds: { x0: -100, x1: 100, z0: -100, z1: 100 } });
    const r = n.route({ x: 50, z: 0 }, { x: 50, z: 41 }, { for: 'car' });
    expect(end(r)).toMatchObject({ x: 50 });
    // nor is that where one gets off: the wall stands 1.5 m before the end
    const off = n.route({ x: 60, z: 0 }, { x: 99, z: 10 }, { for: 'walk' });
    expect(Math.max(...off.points.map((p) => p.x))).toBeLessThan(98.5);
    expect(n.route({ x: 90, z: 0 }, { x: 60, z: 31 }, { for: 'walk' }).points.every((p) => p.x < 98)).toBe(true);
  });
  it('starts on the bridge when the player is on it', () => {
    const n = new RoadNetwork([road('over', 'primary', [0, 0, 100, 0], { bridge: true }), road('under', 'residential', [50, -50, 50, 50]), road('ramp', 'primary', [100, 0, 150, 0, 150, 50, 50, 50])]);
    const deck = { vertices: new Float32Array([0, 6, -5, 95, 6, -5, 95, 6, 5, 0, 6, 5]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    n.readStructures([deck], () => 0);
    expect(n.route({ x: 48, z: 1, y: 6 }, { x: 50, z: 40 }, { for: 'car' }).length, 'over the ramp').toBeGreaterThan(200);
    expect(n.route({ x: 48, z: 1, y: 0 }, { x: 50, z: 40 }, { for: 'car' }).length, 'from below').toBeLessThan(45);
  });
});

describe('planning again', () => {
  const plan = (more: Partial<Plan> = {}): Plan => ({ target: { x: 100, z: 0 }, made: { target: { x: 100, z: 0 }, from: { x: 0, z: 0 }, use: 'car', at: 10 }, route: null, track: new RouteTrack([{ x: 0, z: 0 }, { x: 100, z: 0 }]), off: 0, ...more });
  const me = { x: 20, z: 0 };
  it('on another kind of movement, off the way, and when the goal moves; otherwise not', () => {
    expect(reasonToPlan(plan({ made: null }), me, 'car', 10)).toBe('new');
    expect(reasonToPlan(plan(), me, 'car', 20)).toBeNull();
    expect(reasonToPlan(plan(), me, 'walk', 10.1)).toBe('vehicle');
    expect(reasonToPlan(plan({ off: 30 }), me, 'car', 20)).toBe('left');
    expect(reasonToPlan(plan({ off: 30 }), { x: 5, z: 0 }, 'car', 20), 'has only just been planned here').toBeNull();
    expect(reasonToPlan(plan({ off: 30 }), me, 'car', 10.5), 'at most once a second').toBeNull();
    expect(reasonToPlan(plan({ target: { x: 109, z: 0 } }), me, 'car', 20)).toBe('moved');
    expect(reasonToPlan(plan({ target: { x: 102, z: 0 } }), me, 'car', 20)).toBeNull();
    const far = plan({ made: { ...plan().made!, known: false } });
    expect(reasonToPlan(far, me, 'car', 20, false), 'its tile is still far').toBeNull();
    expect(reasonToPlan(far, me, 'car', 20, true), 'the houses round it are read now').toBe('near');
  });
  it('one search for all who show the way, never in two frames running', () => {
    const events = createEvents();
    const net = new RoadNetwork([road('r', 'residential', [0, 0, 300, 0])]);
    let searches: number[] = [];
    let frame = 0;
    const nav = new Navigation({ ...net, nearestRoad: () => null, roadSpots: () => [], route: (a, b, o) => (searches.push(frame), net.route(a, b, o)) }, events);
    const move = (x: number, z: number, mode: 'foot' | 'car'): void => events.emit('player.moved', { x, y: 0, z, heading: 0, view: 0, speed: 0, mode, car: { x: 0, z: 0, heading: 0 } });
    move(0, 0, 'foot');
    nav.setGoal({ x: 290, y: 0, z: 0 });
    events.emit('waypoint.changed', { target: { x: 200, z: 0 } });
    expect(searches.length).toBe(2); // asked for by hand: at once
    searches = [];
    const goal = { x: 290, y: 0, z: 0 };
    for (frame = 1; frame <= 600; frame++) {
      goal.x -= 1 / 60; // a person walking towards us
      move(frame / 10, 0, frame > 300 ? 'car' : 'foot');
      nav.setGoal(goal);
      nav.update(1 / 60);
    }
    expect(searches.length, 'two for getting in, a few for the goal that walks').toBeLessThan(8);
    expect(searches.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < searches.length; i++) expect(searches[i]! - searches[i - 1]!).toBeGreaterThan(4);
  });
});

describe('50 seeded pairs of places on the real map', () => {
  const town = loadTown();
  for (const m of ['walk', 'bicycle', 'car', 'heavy'] as const) {
    it(`${m}: always a way, only where it may go, up to the goal`, () => {
      const random = rng(41);
      const allowed = (use: Movement): RoadNetwork => new RoadNetwork(town.roads.filter((r) => Math.min(...costs(r, use)) < Infinity).map((r) => ({ ...r, class: 'residential', access: undefined, foot: undefined, bridge: undefined, tunnel: undefined }) as unknown as RoadLine));
      const nets = { [m]: allowed(m), walk: allowed('walk') } as Record<Movement, RoadNetwork>;
      const failed: string[] = [];
      let [worst, whole, longest] = [0, 0, 0];
      for (let i = 0; i < 50; i++) {
        const [a, b] = [town.place(random), town.place(random)];
        const t = performance.now();
        const r = town.net.route(a, b, { for: m });
        worst = Math.max(worst, performance.now() - t);
        longest = Math.max(longest, r.length);
        const pair = `${a.x.toFixed(1)},${a.z.toFixed(1)} -> ${b.x.toFixed(1)},${b.z.toFixed(1)}`;
        if (r.parts.filter((p) => !p.across).length === 1) whole++;
        for (const p of r.parts) {
          for (let k = 0; k + 1 < p.points.length && !p.across; k++) {
            const [q, s] = [p.points[k]!, p.points[k + 1]!];
            const d = nets[p.profile]!.nearestRoad((q.x + s.x) / 2, (q.z + s.z) / 2, { for: 'car' })?.distance ?? Infinity;
            if (d > 0.15) failed.push(`${pair}: ${p.profile} leaves its ways at ${q.x},${q.z}`);
          }
        }
        for (let k = 0; k + 1 < r.parts.length; k++) {
          const [q, s] = [r.parts[k]!.points.at(-1)!, r.parts[k + 1]!.points[0]!];
          if (Math.hypot(q.x - s.x, q.z - s.z) > 0.1) failed.push(`${pair}: a gap between the parts`);
        }
        const e = end(r);
        const gap = Math.hypot(e.x - b.x, e.z - b.z);
        if (gap > PROFILES[m].reach) failed.push(`${pair}: ends ${gap.toFixed(0)} m from the goal`);
      }
      console.log(`${m}: 50 pairs, ${whole} without a walk at the end, longest way ${longest.toFixed(0)} m, slowest plan ${worst.toFixed(1)} ms, failed ${failed.length}\n${failed.join('\n')}`);
      expect(failed).toEqual([]);
    });
  }
});

describe('one source, three views', () => {
  it('the map and the arrows get the very same way, on foot and in the car, and forget it together', () => {
    const events = createEvents();
    const net = new RoadNetwork([road('r', 'residential', [0, 0, 300, 0]), road('p', 'path', [300, 0, 300, 90])]);
    const nav = new Navigation(net, events);
    const map = new MapState(events, { mapTiles: [], roadAt: () => null, bounds: { x0: 0, x1: 1, z0: 0, z1: 1 } } as unknown as WorldApi);
    const move = (x: number, z: number, mode: 'foot' | 'car'): void => events.emit('player.moved', { x, y: 0, z, heading: 0, view: 0, speed: 0, mode, car: { x: 0, z: 0, heading: 0 } });
    move(0, 0, 'foot');
    map.setWaypoint({ x: 300, z: 90 });
    for (const mode of ['foot', 'car'] as const) {
      move(5, 1, mode);
      nav.update(1);
      const plan = nav.get('way')!;
      expect(plan.made!.use).toBe(mode === 'car' ? 'car' : 'walk');
      expect(map.routes().map((r) => r.track)).toEqual([plan.track]); // radar and map draw this list …
      expect(map.way, '… and the arrows this track').toBe(plan.track);
      expect(plan.track!.pieces().some((p) => p.dashed)).toBe(mode === 'car');
    }
    move(299, 0, 'car');
    expect(map.waypoint, 'the walk is still to come').not.toBeNull();
    move(300, 89, 'foot');
    expect([map.waypoint, map.way, nav.get('way')]).toEqual([null, null, null]);
  });
});

describe('a way that comes with the goal', () => {
  const way = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }];
  it('is taken from where one is, not looked for', () => {
    const r = alongWay(way, { x: 40, z: 5 }, { x: 102, z: 100 })!;
    expect(r.points.map(({ x, z }) => [x, z])).toEqual([[40, 0], [100, 0], [100, 100]]);
    expect(r.length).toBeCloseTo(160);
    expect(r.startGap).toBeCloseTo(5);
    expect(r.endGap).toBeCloseTo(2);
  });
  it('far from it the usual search is asked', () => {
    expect(alongWay(way, { x: 40, z: 60 }, { x: 100, z: 100 })).toBeNull();
  });
});
