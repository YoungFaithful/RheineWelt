// Cyclists on the real tiles with the game's physics: the ways hang together, nobody rides through a
// wall or a post, and somebody who is chased off his bicycle finds room.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { standingRoom } from '../../../src/cyclists';
import { Crowd } from '../../../src/cyclists/crowd';
import { RIDERS } from '../../../src/cyclists/kinds';
import { Signals } from '../../../src/cyclists/signals';
import { CycleWays, HALF_WIDTH } from '../../../src/cyclists/ways';
import { Zones } from '../../../src/people/mix';
import { G_ALL, G_BUILDING, G_OBJECT, RAPIER, groups, initPhysics, type Physics } from '../../../src/player/physics';
import { clearOf } from '../../../src/traffic';
import { TrafficBodies, gapBetween } from '../../../src/traffic/bodies';
import { KINDS } from '../../../src/traffic/kinds';
import { Lanes } from '../../../src/traffic/lanes';
import { TrafficSim, boxDistance, type Body, type Surroundings } from '../../../src/traffic/sim';
import { rng } from '../helpers';
import { loadTown } from '../town';

let town: ReturnType<typeof loadTown>;
let physics: Physics;
let ways: CycleWays;
let lanes: Lanes;
const FIXED = RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC;
const env = (more: Partial<Surroundings> = {}): Surroundings => ({ x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false, ...more });

beforeAll(async () => {
  await initPhysics();
  town = loadTown();
  physics = town.physics();
  lanes = new Lanes(town.net, town.world.manifest.bounds, clearOf(physics, town.standAt));
  ways = new CycleWays(town.net, town.world.manifest.bounds, clearOf(physics, town.standAt, HALF_WIDTH), lanes.junction);
}, 300_000);

function crowdIn(seed: number) {
  const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(seed));
  sim.lights = new Signals(town.net, town.tiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal'), ways.junction);
  sim.freeForBicycle = clearOf(physics, town.standAt, HALF_WIDTH, FIXED);
  const zones = new Zones(town.tiles);
  const crowd = new Crowd({
    sim, ways, groundAt: town.standAt, quality: () => 'high', zoneAt: (x, z) => zones.at(x, z), isLoaded: (x, z) => town.standAt(x, z) !== null, sees: () => false,
    open: standingRoom(physics, town.standAt), solid: (id, b) => physics.addObstacles(id, b), random: rng(seed + 50),
  });
  return { sim, crowd };
}

describe('cyclists in the real town', () => {
  it('there are cycle ways and streets enough, joined to each other', () => {
    const metres = (l: readonly { len: number; road: { class: string } }[]): Record<string, number> => {
      const m: Record<string, number> = {};
      for (const e of l) m[e.road.class] = Math.round((m[e.road.class] ?? 0) + e.len);
      return m;
    };
    const m = metres(ways.edges);
    console.log('metres to ride on, both directions counted:', JSON.stringify(m), 'crossroads with lights:', new Signals(town.net, town.tiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal'), ways.junction).groups.length);
    expect(Object.values(m).reduce((a, b) => a + b, 0)).toBeGreaterThan(5000);
    expect(Object.keys(m).some((k) => /primary|secondary|trunk|motorway/.test(k))).toBe(false);
  });

  it('three times three minutes with cars: nobody rides through a wall or a post, and they get on', { timeout: 300_000 }, () => {
    const bad = new Map<string, number>();
    let nearest = Infinity;
    const reasons: Record<string, number> = {};
    let far = 0;
    for (const [seed, x, z] of [[5, 500, -600], [6, 640, -875], [7, 300, -300]] as const) {
      const { sim, crowd } = crowdIn(seed);
      const around = env({ x, z, budget: 20 });
      sim.fill(around);
      let riders = 0;
      for (let t = 0; t < 180 * 20; t++) {
        sim.step(0.05, around);
        crowd.update(0.05, { x, z }, null);
        if (t % 10) continue;
        riders += crowd.riders.length;
        for (const { v } of crowd.riders) {
          if (v.v < 0.1) reasons[v.reason] = (reasons[v.reason] ?? 0) + 1;
          far = Math.max(far, v.rolled);
          const b = v.body();
          const shape = new RAPIER.Cuboid(0.15, 0.4, 0.75);
          if (physics.world.intersectionWithShape({ x: b.x, y: v.y + 1.1, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, shape, FIXED, groups(G_ALL, G_OBJECT | G_BUILDING))) {
            const key = `(${b.x.toFixed(0)}, ${b.z.toFixed(0)}) ${v.path.edges.at(-1)!.road.class}`;
            bad.set(key, (bad.get(key) ?? 0) + 1);
          }
          for (const o of sim.vehicles) if (o !== v && Math.hypot(o.x - v.x, o.z - v.z) < 8) nearest = Math.min(nearest, gapBetween(b, o.body()));
        }
      }
      console.log(`(${x}, ${z}): ${(riders / 360).toFixed(1)} cyclists on average, wanted ${crowd.wanted(x, z)}`);
      expect(riders / 360).toBeGreaterThan(2);
    }
    console.log(`touching: ${JSON.stringify([...bad])}; nearest ${nearest.toFixed(2)}; standing because of ${JSON.stringify(reasons)}; longest ride ${far.toFixed(0)} m`);
    expect([...bad]).toEqual([]);
    expect(nearest).toBeGreaterThan(0.05);
    expect(far).toBeGreaterThan(200);
  });

  it('chased with the bodies of the physics in place: he finds room to jump, is never touched, and rides on', { timeout: 300_000 }, () => {
    let falls = 0;
    let back = 0;
    let stood = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { sim, crowd } = crowdIn(seed);
      const bodies = new TrafficBodies(physics);
      crowd.update(0.03, { x: 500, z: -600 }, null);
      const r = crowd.riders.find((k) => Math.hypot(k.v.x - 500, k.v.z + 600) < 60) ?? crowd.riders[0]!;
      const b0 = r.v.body();
      // comes from behind on his line at 50 km/h and drives on for ever
      const car: Body = { x: b0.x + Math.sin(b0.heading) * 12, z: b0.z + Math.cos(b0.heading) * 12, heading: b0.heading, halfLength: 2.1, halfWidth: 0.92, speed: 13.9 };
      let least = Infinity;
      for (let i = 0; i < 25 * 30; i++) {
        car.x -= Math.sin(car.heading) * car.speed / 30;
        car.z -= Math.cos(car.heading) * car.speed / 30;
        const me = { x: 500, z: -600 };
        sim.step(1 / 30, env({ ...me, bodies: [car], people: crowd.near(me.x, me.z, 200) }));
        bodies.update(sim, r.v, car, 1 / 30);
        physics.step();
        crowd.update(1 / 30, me, car);
        expect(crowd.riders.includes(r)).toBe(true);
        if (!r.v.fallen) least = Math.min(least, gapBetween(car, r.v.body()) + 0.2);
        else if (r.fall && crowd.count.falls === 1) least = Math.min(least, boxDistance(car, r.fall.x, r.fall.z));
      }
      falls += Math.min(1, crowd.count.falls);
      back += Math.min(1, crowd.count.back);
      stood += crowd.count.falls ? 0 : Math.min(1, crowd.count.stood);
      expect(least, `chase ${seed}`).toBeGreaterThan(0.2);
      bodies.dispose();
      for (const k of crowd.riders) physics.addObstacles(`cyclist ${k.id}`, []);
    }
    console.log(`12 chases: ${falls} jumped, ${back} rode on, ${stood} had no room and stayed`);
    expect(falls).toBeGreaterThan(5);
    expect(back).toBe(falls);
  });
});

it('the figures of all kinds of riders are in the people pack', () => {
  const people = JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) as { figures: { id: string }[] };
  const ids = people.figures.map((f) => f.id);
  for (const k of RIDERS) for (const look of k.looks) expect(ids).toContain(look);
});
