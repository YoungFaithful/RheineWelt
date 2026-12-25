// Cycle ways of tiles whose solids come in later: looked at with the lanes' own mechanism (EdgeNet.recheck,
// see traffic-tiles.test.ts) they end as if everything had been there from the start, and nobody rides
// through what stands there. WORLD=<folder of the larger world> adds the two far places.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bounds, InventedFurniture, ObjectCollision, TileCollision } from '../../../src/core/types';
import { standingRoom } from '../../../src/cyclists';
import { Crowd } from '../../../src/cyclists/crowd';
import { CycleWays, HALF_WIDTH } from '../../../src/cyclists/ways';
import { Zones } from '../../../src/people/mix';
import { G_ALL, G_BUILDING, G_OBJECT, Physics, RAPIER, groups, initPhysics } from '../../../src/player/physics';
import { clearOf } from '../../../src/traffic';
import { Lanes } from '../../../src/traffic/lanes';
import { TrafficSim, type Surroundings } from '../../../src/traffic/sim';
import type { CarCatalogue, StreetCatalogue } from '../../../src/world/dressing/catalogue';
import { collisionOf, surfaceFiles } from '../../../src/world/dressing/plan';
import type { SiteTile } from '../../../src/world/dressing/site';
import { TilePlanner, type Crossings } from '../../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../../src/world/layers';
import { rng, worldDir } from '../helpers';
import { loadTown } from '../town';

const SIZE = 500;
const large = readFileSync(join(worldDir(), 'manifest.json'), 'utf8').includes('"-1_-8"');
/** The centre is where the game begins; the others are the places at which cars were seen in solids. */
const PLACES = [{ name: 'centre', x: 500, z: -600 }, ...(large ? [{ name: 'far north', x: -168, z: -3886 }, { name: 'far east', x: 935, z: -1315 }] : [])];
const AROUND = 260;

let town: ReturnType<typeof loadTown>;
let junction: readonly boolean[];
let zones: Zones;
const things = new Map<string, ObjectCollision[]>();
const gap = (t: { x0: number; z0: number }, p: { x: number; z: number }): number => Math.hypot(Math.max(t.x0 - p.x, 0, p.x - t.x0 - SIZE), Math.max(t.z0 - p.z, 0, p.z - t.z0 - SIZE));

/** A physics world into which tiles come as the loading brings them. */
function stage() {
  const physics = new Physics();
  const inside = new Set<string>();
  return {
    physics,
    known: (b: Bounds): boolean => town.world.tiles.every((t) => inside.has(t.id) || t.x0 > b.x1 || t.x0 + SIZE < b.x0 || t.z0 > b.z1 || t.z0 + SIZE < b.z0),
    clear: clearOf(physics, town.standAt, HALF_WIDTH, RAPIER.QueryFilterFlags.ONLY_FIXED),
    add(t: TileCollision): void {
      physics.addTile({ ...t, objects: things.get(t.id) ?? [] });
      inside.add(t.id);
      physics.refreshQueries();
    },
  };
}
const waysIn = (s: ReturnType<typeof stage>, known?: (b: Bounds) => boolean): CycleWays => new CycleWays(town.net, town.world.manifest.bounds, s.clear, junction, known);

beforeAll(async () => {
  await initPhysics();
  town = loadTown();
  zones = new Zones(town.tiles);
  const { world, net } = town;
  const m = world.manifest;
  junction = new Lanes(net, m.bounds).junction;
  const file = (p: string): ArrayBuffer => {
    const b = readFileSync(join(worldDir(), p));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const json = <T>(p: string): T => JSON.parse(new TextDecoder().decode(file(p))) as T;
  const model = <T>(p: string): T => JSON.parse(readFileSync(join(import.meta.dirname, '../../../public/models', p), 'utf8')) as T;
  const [kit, cars] = [model<StreetCatalogue>('street/street.json'), model<CarCatalogue>('vehicles/parked.json')];
  const layer = (id: string): SiteTile => {
    const i = m.tiles.findIndex((t) => t.id === id);
    const [t, d] = [m.tiles[i]!, town.tiles[i]!];
    return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  };
  const planner = new TilePlanner(
    m,
    async (t) => {
      const street = m.roads?.tiles.includes(t.id);
      return { layer: layer(t.id), heights: file(`tiles/${t.id}/height.bin`), solid: street ? file(`roads/${t.id}/collision.bin`) : null, edges: street ? json(`roads/${t.id}/edges.json`) : null, streets: surfaceFiles('.', m, t.id).map(file) };
    },
    Promise.resolve(m.bridges ? json<Crossings>('bridges/crossings.json') : null),
    Promise.resolve({ keepFree: [], kit, cars, signs: null, on: { plots: true, wear: true, parked: true } }),
  );
  for (const t of m.tiles) if (PLACES.some((p) => gap(t, p) < AROUND)) things.set(t.id, collisionOf((await planner.plan(t.id)).part, kit, cars));
}, 900_000);

describe('cycle ways that follow the loading', () => {
  for (const p of PLACES) {
    it(`${p.name} (${p.x}, ${p.z}): nobody rides into what came in after the start`, { timeout: 600_000 }, () => {
      const near = town.world.tiles.filter((t) => gap(t, p) < AROUND);
      const s = stage();
      const blind = waysIn(s); // as it was: asked once, before anything stood there
      const ways = waysIn(s, s.known);
      expect(ways.edges.every((e) => e.unsure)).toBe(true);

      const ride = (w: CycleWays): { inside: number; riders: number; far: number } => {
        const sim = new TrafficSim(new Lanes(town.net, town.world.manifest.bounds), [], town.standAt, new Set(), rng(4));
        sim.freeForBicycle = clearOf(s.physics, town.standAt, HALF_WIDTH, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
        const crowd = new Crowd({
          sim, ways: w, groundAt: town.standAt, quality: () => 'high', zoneAt: (x, z) => zones.at(x, z), isLoaded: (x, z) => s.known({ x0: x, x1: x, z0: z, z1: z }), sees: () => false,
          settled: (x, z) => s.known({ x0: x, x1: x, z0: z, z1: z }), open: standingRoom(s.physics, town.standAt), solid: () => undefined, random: rng(54),
        });
        const env: Surroundings = { x: p.x, z: p.z, budget: 0, people: [], bodies: [], sees: () => false };
        let [inside, riders, far] = [0, 0, 0];
        for (let t = 0; t < 180 * 20; t++) {
          sim.step(0.05, env);
          crowd.update(0.05, p, null);
          if (t % 10) continue;
          riders += crowd.riders.length / 360;
          for (const { v } of crowd.riders) {
            const b = v.body();
            far = Math.max(far, v.rolled);
            if (s.physics.world.intersectionWithShape({ x: b.x, y: v.y + 1.1, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, new RAPIER.Cuboid(0.15, 0.4, 0.75), undefined, groups(G_ALL, G_OBJECT | G_BUILDING))) inside++;
          }
        }
        return { inside, riders, far };
      };
      expect(ride(ways).riders, 'nobody where nobody has looked').toBe(0);

      const cost: number[] = [];
      for (const t of near) {
        s.add(t);
        for (let i = 0; i < 16; i++) {
          const [x0, z0] = [t.x0 + (i % 4) * 125, t.z0 + Math.floor(i / 4) * 125];
          const t0 = performance.now();
          ways.recheck({ x0, z0, x1: x0 + 125, z1: z0 + 125 });
          cost.push(performance.now() - t0);
        }
      }
      // tile by tile it ends as with everything there at once
      const shape = (w: CycleWays): unknown => [[...w.edges].sort((a, b) => a.id - b.id).map((e) => [e.id, e.right, e.unsure, ...e.next.map((n) => n.id)]), w.blocked.map((e) => e.id).sort((a, b) => a - b)];
      expect(shape(ways)).toEqual(shape(waysIn(s, s.known)));

      const [before, after] = [ride(blind), ride(ways)];
      console.log(`${p.name}: riders inside something ${before.inside} -> ${after.inside}; on average ${before.riders.toFixed(1)} -> ${after.riders.toFixed(1)}, longest ride ${after.far.toFixed(0)} m; ${ways.blocked.length} edges closed; a look at a sixteenth of a tile ${(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(2)} ms, at most ${Math.max(...cost).toFixed(1)} ms`);
      expect(before.inside).toBeGreaterThan(0);
      expect(after.inside).toBe(0);
      expect(after.riders).toBeGreaterThan(2);
      s.physics.free();
    });
  }
});
