// The road network on the real map data, and the car-only barriers along the railway tracks:
// they stop a car on open track and leave every car road as drivable as it was.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { RailLine, RoadLine, TileData } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { busNear, tramNear } from '../../src/world/line-ways';
import { RoadNetwork, isCarRoad, makeBlocked, railBarriers } from '../../src/world/roads';
import { loadWorld, rng, worldDir } from './helpers';

const world = loadWorld();
const ground = world.field.groundAt;
const { x0, x1, z0, z1 } = world.manifest.bounds;
const tiles = world.manifest.tiles.map((t) => JSON.parse(readFileSync(join(worldDir(), 'tiles', t.id, 'data.json'), 'utf8')) as TileData);
const roads = tiles.flatMap((t) => t.roads);
const rails = tiles.flatMap((t) => t.rails ?? []);
const net = new RoadNetwork(roads, makeBlocked(tiles));
net.readStructures(world.tiles.flatMap((t) => (t.buildingVertices && t.buildingIndices ? [{ vertices: t.buildingVertices, indices: t.buildingIndices }] : [])), ground);

const road = (id: string, cls: string, line: number[], more: Partial<RoadLine> = {}): RoadLine => ({ id, class: cls, width: 6, line, ...more });

describe('road network, small examples', () => {
  it('joins roads that share a corner in the middle, and pieces cut at a border', () => {
    const n = new RoadNetwork([road('a', 'residential', [0, 0, 50, 0, 100, 0]), road('a', 'residential', [100, 0, 200, 0]), road('b', 'residential', [50, 0, 50, 80])]);
    expect(n.route({ x: 50, z: 80 }, { x: 200, z: 0 }, { for: 'car' })?.length).toBeCloseTo(230, 5);
  });

  it('keeps cars off paths and steps, but not walkers', () => {
    const n = new RoadNetwork([road('p', 'path', [0, 0, 100, 0]), road('s', 'steps', [100, 0, 110, 0]), road('r', 'residential', [0, 0, 0, 60, 110, 60, 110, 0])]);
    expect(n.route({ x: 0, z: 0 }, { x: 110, z: 0 }, { for: 'car' })?.length).toBeCloseTo(230, 5);
    expect(n.route({ x: 0, z: 0 }, { x: 110, z: 0 }, { for: 'foot' })?.length).toBeCloseTo(110, 5);
    expect(n.nearestRoad(50, 5, { for: 'car' })?.class).toBe('residential');
    expect(n.nearestRoad(50, 5, { for: 'foot' })?.class).toBe('path');
  });

  it('leads no car past a blocked point; the road before and behind it stays a road', () => {
    // a street with a block in its middle and a way round it; a yard road between two gates; a lane with bollards
    const at = (x: number, z: number, by = 'gate') => ({ x, z, by });
    const n = new RoadNetwork([
      road('s', 'residential', [0, 0, 100, 0, 200, 0], { name: 's', blocked: [at(100, 0, 'block')] }),
      road('round', 'residential', [0, 0, 0, 80, 200, 80, 200, 0], { name: 'round' }),
      road('yard', 'service', [40, 80, 40, 120, 160, 120, 160, 80], { name: 'yard', blocked: [at(40, 80.1), at(160, 80)] }),
      road('lane', 'residential', [300, 0, 400, 0, 500, 0], { name: 'lane', blocked: [at(400, 0, 'bollard')] }),
    ]);
    expect(n.route({ x: 0, z: 0 }, { x: 200, z: 0 }, { for: 'car' })?.length).toBeCloseTo(360, 5); // round the block
    expect(n.route({ x: 0, z: 0 }, { x: 200, z: 0 }, { for: 'foot' })?.length).toBeCloseTo(200, 5);
    expect(n.route({ x: 0, z: 0 }, { x: 90, z: 0 }, { for: 'car' })?.length).toBeCloseTo(90, 5); // up to the block the street is a street
    expect(n.route({ x: 200, z: 0 }, { x: 110, z: 0 }, { for: 'car' })?.length).toBeCloseTo(90, 5); // and behind it
    // closed: two metres to either side of the point, nothing more
    expect(n.nearestRoad(100, 1, { for: 'car', maxDistance: 1.5 })).toBeNull();
    expect(n.nearestRoad(100, 1, { for: 'car', maxDistance: 10 })).toMatchObject({ name: 's', z: 0 });
    expect(Math.abs(n.nearestRoad(100, 1, { for: 'car', maxDistance: 10 })!.x - 100)).toBeCloseTo(2, 5);
    expect(n.nearestRoad(100, 1, { for: 'foot' })).toMatchObject({ name: 's', x: 100 });
    // between two points of one road everything is closed
    expect(n.nearestRoad(100, 118, { for: 'car', maxDistance: 200 })?.name).toBe('round');
    expect(n.nearestRoad(100, 118, { for: 'foot' })?.name).toBe('yard');
    // a bicycle passes bollards, a car does not
    expect(n.route({ x: 300, z: 0 }, { x: 500, z: 0 }, { for: 'bicycle' })?.length).toBeCloseTo(200, 5);
    expect(n.nearestRoad(400, 1, { for: 'car', maxDistance: 1.5 })).toBeNull();
    expect(n.nearestRoad(400, 1, { for: 'car', maxDistance: 10 })?.name).toBe('lane');
  });

  it('asked for a place to set a car down: no driveway and no road too narrow for it, but routes lead there', () => {
    const n = new RoadNetwork([
      road('street', 'residential', [0, 0, 100, 0], { name: 'street' }),
      road('drive', 'service', [50, 0, 50, 30], { name: 'drive', width: 3, service: 'driveway' }),
      road('narrow', 'service', [80, 0, 80, 30], { name: 'narrow', width: 2.5 }),
    ]);
    expect(n.nearestRoad(51, 20, { for: 'car', set: true })?.name).toBe('street');
    expect(n.nearestRoad(81, 20, { for: 'car', set: true })?.name).toBe('street');
    expect(n.roadSpots(51, 20, { for: 'car', maxDistance: 60, set: true }).every((s) => s.name === 'street')).toBe(true);
    expect(n.nearestRoad(51, 20, { for: 'foot', set: true })?.name).toBe('drive');
    expect(n.nearestRoad(51, 20, { for: 'car' })?.name).toBe('drive'); // without `set` the search is what it was
    expect(n.route({ x: 0, z: 0 }, { x: 50, z: 30 }, { for: 'car' })?.length).toBeCloseTo(80, 5); // the route still ends in the driveway
  });

  it('gives the point on the centre line, the heading along it and the distance', () => {
    const n = new RoadNetwork([road('r', 'residential', [0, 0, 0, -100], { name: 'Teststraße' })]);
    expect(n.nearestRoad(7, -40, { for: 'car' })).toMatchObject({ x: 0, z: -40, distance: 7, name: 'Teststraße' });
    expect(n.nearestRoad(7, -40, { for: 'car' })!.heading).toBeCloseTo(0, 9); // drawn towards the north
    expect(n.nearestRoad(7, -40, { for: 'car', maxDistance: 5 })).toBeNull();
    expect(n.nearestRoad(5000, 5000, { for: 'car' })).toBeNull();
  });

  it('goes around a one-way street, and never puts anybody on a bridge or a private road', () => {
    const n = new RoadNetwork([road('o', 'residential', [0, 0, 100, 0], { oneway: true }), road('u', 'residential', [0, 0, 0, 50, 100, 50, 100, 0])]);
    expect(n.route({ x: 0, z: 0 }, { x: 100, z: 0 }, { for: 'car' })?.length).toBeCloseTo(100, 5);
    expect(n.route({ x: 100, z: 0 }, { x: 0, z: 0 }, { for: 'car' })?.length).toBeCloseTo(200, 5);
    const m = new RoadNetwork([road('b', 'primary', [0, 0, 100, 0], { bridge: true }), road('p', 'service', [0, 3, 100, 3], { access: 'private' }), road('r', 'residential', [0, 20, 100, 20])]);
    expect(m.nearestRoad(50, 0, { for: 'car' })?.z).toBe(20);
  });

  it('does not take the flat top of a pylon for the deck (Oberkasseler Brücke)', () => {
    const [deck, foot, top, river] = [46.8, 51.13, 133.85, 28.3];
    const vertices: number[] = [];
    const quad = (...p: number[][]): void => void [0, 1, 2, 0, 2, 3].forEach((i) => vertices.push(...p[i]!));
    const floor = (ax: number, bx: number, y: number): void => quad([ax, y, -8970], [bx, y, -8970], [bx, y, -8945], [ax, y, -8945]);
    floor(-7000, -6549, deck);
    floor(-6893, -6886, top);
    for (const x of [-6893, -6886]) quad([x, foot, -8970], [x, foot, -8945], [x, top, -8945], [x, top, -8970]);
    const n = new RoadNetwork([road('bridge', 'secondary', [-6549, -8957, -7000, -8957], { bridge: true })]);
    n.readStructures([{ vertices: new Float32Array(vertices), indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i) }], () => river);
    expect(n.segments.flatMap((q) => q.deck ?? []).every((y) => y !== null && Math.abs(y - deck) < 0.01)).toBe(true);
    expect(n.segments.some((q) => q.walled)).toBe(false);
  });

  it('keeps a tunnel on its own floor: not on the street above that shares a junction with it, nor on the slip road below that', () => {
    const vertices: number[] = [];
    const floor = (ax: number, bx: number, y: number): void => [[ax, -5], [bx, -5], [bx, 5], [ax, -5], [bx, 5], [ax, 5]].forEach(([x, z]) => vertices.push(x!, y, z!));
    // the lid from 20 to 180; under it, from 100 on, the slip road's floor with the ceiling of the main tunnel close below
    floor(20, 180, 10);
    floor(100, 180, 5);
    floor(100, 180, 4.7);
    const n = new RoadNetwork([
      road('main', 'trunk', [0, 0, 60, 0, 120, 0, 200, 0], { tunnel: true }),
      road('slip', 'trunk_link', [120, 0, 170, 1], { tunnel: true }),
      road('street', 'primary', [60, -60, 60, 0, 60, 60]),
    ]);
    n.readStructures([{ vertices: new Float32Array(vertices), indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i) }], (_x, z) => (Math.abs(z) <= 5 ? 0 : 10));
    const main = n.segments.filter((q) => q.road.id === 'main').flatMap((q) => q.deck ?? []);
    expect(main.length).toBeGreaterThan(40);
    expect(main.every((y) => y === 0)).toBe(true);
    // who drives there is on the road of his own storey
    expect([n.roadAt(80, 0, 0)?.id, n.roadAt(60, 10, 0)?.id, n.roadAt(60, 10, 30)?.id, n.roadAt(20, 0, 30)]).toEqual(['main', 'street', 'street', null]);
  });

  it('lays the way of somebody in a tunnel along the tunnel, and that of somebody above it along the street', () => {
    const vertices = [[20, -5], [180, -5], [180, 5], [20, -5], [180, 5], [20, 5]].flatMap(([x, z]) => [x!, 10, z!]);
    const n = new RoadNetwork([road('tunnel', 'trunk', [0, 0, 100, 0, 200, 0], { tunnel: true }), road('after', 'trunk', [200, 0, 300, 0]), road('street', 'primary', [100, -60, 100, 0.5, 100, 60]), road('beside', 'primary', [100, 60, 300, 60, 300, 0])]);
    n.readStructures([{ vertices: new Float32Array(vertices), indices: Uint32Array.from({ length: 6 }, (_, i) => i) }], (_x, z) => (Math.abs(z) <= 5 ? 0 : 10));
    const way = (y: number): number => n.route({ x: 98, y, z: 0 }, { x: 290, z: 0 }, { for: 'car' }).length;
    expect(way(0)).toBeLessThan(200);
    expect(way(10)).toBeGreaterThan(280);
  });

  it('knows on a bridge and below it which road one is on', () => {
    const vertices = [[40, -5], [60, -5], [60, 5], [40, -5], [60, 5], [40, 5]].flatMap(([x, z]) => [x!, 8, z!]);
    const n = new RoadNetwork([road('bridge', 'motorway', [40, 0, 60, 0], { bridge: true, maxspeed: 80 }), road('street', 'residential', [50, -60, 50, 60])]);
    n.readStructures([{ vertices: new Float32Array(vertices), indices: Uint32Array.from({ length: 6 }, (_, i) => i) }], () => 0);
    expect([n.roadAt(51, 8.2, 1)?.maxspeed, n.roadAt(51, 0.2, 1)?.id]).toEqual([80, 'street']);
  });
});

describe('road network, real data', () => {
  const random = rng(7);
  const spot = (): { x: number; z: number } => ({ x: x0 + random() * (x1 - x0), z: z0 + random() * (z1 - z0) });

  it('finds the same nearest road as checking every road, in far less than 0.1 ms', () => {
    for (let i = 0; i < 200; i++) {
      const p = spot();
      const want = Math.min(...net.segments.filter((s) => isCarRoad(s.road) && !s.road.bridge && !s.road.tunnel && s.road.access !== 'private').map((s) => {
        const t = Math.max(0, Math.min(1, ((p.x - s.ax) * (s.bx - s.ax) + (p.z - s.az) * (s.bz - s.az)) / s.len ** 2));
        return Math.hypot(s.ax + (s.bx - s.ax) * t - p.x, s.az + (s.bz - s.az) * t - p.z);
      }));
      expect(net.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 1000 })!.distance).toBeCloseTo(want, 6);
    }
    const spots = Array.from({ length: 5000 }, spot);
    const t0 = performance.now();
    for (const p of spots) net.nearestRoad(p.x, p.z, { for: 'car' });
    expect((performance.now() - t0) / spots.length).toBeLessThan(0.1);
  });

  it('finds a way from anywhere to anywhere in a few milliseconds, along roads only', () => {
    const pairs = Array.from({ length: 100 }, () => [spot(), spot()] as const);
    // time on the processor, not on the clock: other programs on a busy machine do not count
    const t0 = process.cpuUsage();
    const routes = pairs.map(([a, b]) => net.route(a, b, { for: 'car' }));
    const used = process.cpuUsage(t0);
    expect((used.user + used.system) / 1000 / pairs.length).toBeLessThan(10);
    const carRoads = new RoadNetwork(roads.filter(isCarRoad).map((r) => ({ ...r, access: undefined, bridge: undefined, tunnel: undefined }) as unknown as RoadLine));
    for (const r of routes) {
      expect(r).not.toBeNull();
      for (let i = 0; i + 1 < r!.points.length; i++) {
        const [a, b] = [r!.points[i]!, r!.points[i + 1]!];
        expect(carRoads.nearestRoad((a.x + b.x) / 2, (a.z + b.z) / 2, { for: 'car' })!.distance).toBeLessThan(0.15);
      }
    }
  });

  it('crosses the tile border at x = 500 on Telemannstraße', () => {
    const r = net.route({ x: 449, z: -697 }, { x: 533, z: -690 }, { for: 'car' })!;
    expect(r.length).toBeLessThan(100);
    expect(r.points.every((p) => p.y === null)).toBe(true);
  });

  it('knows the height of a bridge deck', () => {
    const decks = net.segments.filter((s) => s.deck && s.road.name === 'Münchener Straße').flatMap((s) => s.deck!);
    expect(decks.length).toBeGreaterThan(20);
    expect(decks.some((y) => y !== null)).toBe(true);
    for (const y of decks) if (y !== null) expect(y).toBeGreaterThan(46);
  });
});

describe('barriers along the tracks', () => {
  const loops = railBarriers(rails, roads);

  it('are left out for embedded tracks and open at a crossing', () => {
    const track = (more: Partial<RailLine> = {}): RailLine => ({ id: 't', class: 'rail', width: 3, line: [0, 0, 100, 0], ...more });
    expect(railBarriers([track()], [])).toHaveLength(1);
    expect(railBarriers([track({ embedded: true })], [])).toHaveLength(0);
    const crossing = railBarriers([track()], [road('r', 'residential', [50, -40, 50, 40])]);
    expect(crossing).toHaveLength(2);
    for (const [x] of crossing.flat()) expect(Math.abs(x - 50)).toBeGreaterThan(3);
    expect(railBarriers([track()], [road('p', 'footway', [50, -40, 50, 40])])).toHaveLength(1);
  });

  it('leave tram tracks, disused ones and sidings open on level ground, not on a bank, in a cutting or behind a mapped fence', () => {
    const track = (more: Partial<RailLine>): RailLine => ({ id: 't', class: 'tram', width: 3, line: [0, 0, 100, 0], ...more });
    const land = (h: (z: number) => number, fences: number[][] = []) => ({ groundAt: (_x: number, z: number) => h(z), fences });
    const closed = (t: RailLine, l: ReturnType<typeof land>, streets: RoadLine[] = []): number => railBarriers([t], streets, undefined, l).length;
    const open = [track({}), track({ class: 'light_rail' }), track({ class: 'disused' }), track({ class: 'rail', service: 'siding' }), track({ class: 'rail', service: 'yard' })];
    for (const t of open) {
      expect(closed(t, land(() => 0)), `${t.class} level`).toBe(0);
      expect(closed(t, land((z) => z * 0.08)), `${t.class} on a street that slopes`).toBe(0);
      expect(closed(t, land((z) => (Math.abs(z) < 2 ? 1 : 0))), `${t.class} on a bank`).toBe(1);
      expect(closed(t, land((z) => (Math.abs(z) < 3 ? -1 : 0))), `${t.class} in a cutting`).toBe(1);
      const street = road('s', 'residential', [-20, 15, 120, 15]);
      expect(closed(t, land(() => 0, [[-10, 5, 110, 5]]), [street]), `${t.class} behind a fence`).toBe(1);
      expect(closed(t, land(() => 0, [[-10, -5, 110, -5]]), [street]), `${t.class} with a fence behind it`).toBe(0);
    }
    expect(closed(track({ class: 'rail' }), land(() => 0)), 'a main line').toBe(1);
  });

  it('stay away where a bus line runs along or across a tram track, not from a railway', () => {
    const track = (kind: string): RailLine => ({ id: 't', class: kind, width: 3, line: [0, 0, 100, 0] });
    const bus = (x: number, z: number, reach: number): boolean => x > 30 && x < 60 && Math.abs(z) < reach;
    // on a bank 1 m high, where a tram track is closed at all
    const bank = { groundAt: (_x: number, z: number): number => (Math.abs(z) < 2 ? 1 : 0), fences: [] };
    const xs = (kind: string): number[] => railBarriers([track(kind)], [], bus, bank).flat().map(([x]) => x);
    for (const kind of ['tram', 'light_rail']) expect(xs(kind).filter((x) => x > 30 && x < 60)).toEqual([]);
    expect(xs('tram').some((x) => x > 90)).toBe(true);
    expect(railBarriers([track('rail')], [], bus)).toHaveLength(1);
    // Mintropplatz: the 721 and the 722 drive on the tram's own track
    expect(busNear(-5329, -7334, 4)).toBe(true);
    expect(busNear(-5329, -7334, 4, 0)).toBe(true);
    expect(busNear(-5329, -7334, 4, Math.PI / 2)).toBe(false);
    expect(tramNear(-5329, -7334, 6, 0)).toBe(true);
    expect(tramNear(-5329, -7334, 6, Math.PI / 2)).toBe(false);
  });

  let open: Physics;
  let closed: Physics;
  beforeAll(async () => {
    await initPhysics();
    [open, closed] = [new Physics(), new Physics()];
    for (const p of [open, closed]) for (const t of world.tiles) p.addTile(t);
    closed.setBarriers(loops, ground);
    open.step();
    closed.step();
  });

  const start = (p: Physics, x: number, z: number, tx: number, tz: number): Car => new Car(p, ground, x, z, Math.atan2(-(tx - x), -(tz - z)));
  const remove = (p: Physics, car: Car): void => {
    p.world.removeVehicleController(car.vehicle);
    p.world.removeRigidBody(car.body);
  };
  const step = (p: Physics, car: Car, c: Parameters<Car['fixedUpdate']>[0]): boolean => {
    car.fixedUpdate(c, FIXED_DT);
    p.step();
    return car.afterStep(FIXED_DT);
  };

  it('stop a car that drives at an open track', () => {
    // from the level land east of the railway, straight at the tracks
    const from = { x: 938, z: -640 };
    const to = { x: 880, z: -677 };
    const crossed = [open, closed].map((p) => {
      const car = start(p, from.x, from.z, to.x, to.z);
      let inside = false;
      let top = 0;
      for (let f = 0; f < 8 / FIXED_DT; f++) {
        step(p, car, { throttle: f < 30 ? 0 : 1, steer: 0, handbrake: false });
        const at = car.position();
        inside ||= closed.insideBarrier(at.x, at.z);
        top = Math.max(top, car.speed());
      }
      remove(p, car);
      expect(top).toBeGreaterThan(3);
      return inside;
    });
    expect(crossed).toEqual([true, false]);
  });

  /** Follows the road like a careful driver; false when stuck or turned over. */
  function drivable(p: Physics, r: RoadLine): boolean {
    const pts: [number, number][] = [];
    for (let i = 0; i < r.line.length; i += 2) {
      const [x, z] = [r.line[i]!, r.line[i + 1]!];
      if (x > x0 + 5 && x < x1 - 5 && z > z0 + 5 && z < z1 - 5) pts.push([x, z]);
    }
    if (pts.length < 2) return true;
    const car = start(p, ...pts[0]!, ...pts[1]!);
    let ok = true;
    for (let i = 0; i < 40; i++) step(p, car, null);
    for (const [tx, tz] of pts.slice(1)) {
      let best = Infinity;
      let stuck = 0;
      while (ok) {
        const at = car.position();
        const d = Math.hypot(tx - at.x, tz - at.z);
        if (d < 2.2) break;
        if (d < best - 0.3) [best, stuck] = [d, 0];
        else if (++stuck > 5 / FIXED_DT) ok = false;
        let e = Math.atan2(-(tx - at.x), -(tz - at.z)) - car.heading();
        e = Math.atan2(Math.sin(e), Math.cos(e));
        const v = car.speed();
        const limit = Math.abs(e) > 0.4 ? 2.5 : d < 8 ? 4 : 9;
        if (step(p, car, { throttle: v < limit ? 1 : v > limit + 1.5 ? -1 : 0, steer: Math.max(-1, Math.min(1, e * 2.5)), handbrake: false })) ok = false;
      }
    }
    remove(p, car);
    return ok;
  }

  it('leave every car road near a track as drivable as it is without them', () => {
    const tracks = new RoadNetwork(rails.map((r) => ({ id: r.id, class: 'residential', width: 3, line: r.line })));
    const near = roads.filter((r) => isCarRoad(r) && !r.bridge && !r.tunnel && r.line.some((_, i) => i % 2 === 0 && tracks.nearestRoad(r.line[i]!, r.line[i + 1]!, { for: 'car', maxDistance: 10 })));
    expect(near.length).toBeGreaterThan(20);
    const blocked = near.filter((r) => !drivable(open, r)).map((r) => r.id);
    const nowBlocked = near.filter((r) => !drivable(closed, r)).map((r) => r.id);
    expect(nowBlocked).toEqual(blocked);
    // what is blocked already has a wall of a bridge or house across it, and routes know that
    const walled = new Set(net.segments.filter((s) => s.walled).map((s) => s.road.id));
    expect(blocked.filter((id) => !walled.has(id))).toEqual([]);
    console.log(`roads near a track: ${near.length}, drivable ${near.length - blocked.length}, blocked by bridge walls ${blocked.length}; ${loops.length} loops, ${loops.reduce((n, l) => n + l.length - 1, 0)} boxes`);
  });

  it('no centre line of a car road runs into a loop', () => {
    let checked = 0;
    for (const r of roads) {
      if (!isCarRoad(r) || r.bridge || r.tunnel) continue;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const n = Math.ceil(Math.hypot(r.line[i + 2]! - r.line[i]!, r.line[i + 3]! - r.line[i + 1]!));
        for (let k = 0; k <= n; k++, checked++) {
          const x = r.line[i]! + ((r.line[i + 2]! - r.line[i]!) * k) / n;
          const z = r.line[i + 1]! + ((r.line[i + 3]! - r.line[i + 1]!) * k) / n;
          // where the railway passes over the road on its bridge there is no loop either
          expect(closed.insideBarrier(x, z), `${r.id} at ${x},${z}`).toBe(false);
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
