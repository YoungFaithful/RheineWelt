// Lanes of tiles whose solids come in later (Lanes.recheck): looked at tile by tile they end as if
// everything had been there from the start, and nobody drives where nobody has looked. Runs on the
// four first tiles; WORLD=<folder of the larger world> adds a far one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Bounds, InventedFurniture, ObjectCollision, TileCollision, TileData } from '../../src/core/types';
import { G_ALL, G_BUILDING, G_OBJECT, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { SignalPlan, type SignalPost } from '../../src/signals/plan';
import { clearOf } from '../../src/traffic';
import { Aside, BUS_HALF, START } from '../../src/traffic/aside';
import { BUS, Bus, LONG_BUS } from '../../src/traffic/bus';
import { KINDS } from '../../src/traffic/kinds';
import { Lanes, type Edge } from '../../src/traffic/lanes';
import busData from '@region/content/traffic/lines.json';
import railData from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { servicePath, type LineData } from '../../src/traffic/service';
import { TrafficSim, type Surroundings } from '../../src/traffic/sim';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { collisionOf, surfaceFiles } from '../../src/world/dressing/plan';
import type { SiteTile } from '../../src/world/dressing/site';
import { TilePlanner, type Crossings } from '../../src/world/dressing/tile-plan';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { rng, worldDir } from './helpers';
import { loadTown } from './town';

let town: ReturnType<typeof loadTown>;
const things = new Map<string, ObjectCollision[]>();
const SIZE = 500;
/** Where the far part is looked at: tests run there only in the larger world. */
const FAR = { x: 936, z: -1315 };
const large = readFileSync(join(worldDir(), 'manifest.json'), 'utf8').includes('"1_-3"');

const rect = (t: { x0: number; z0: number }): Bounds => ({ x0: t.x0, x1: t.x0 + SIZE, z0: t.z0, z1: t.z0 + SIZE });
const gap = (t: { x0: number; z0: number }, p: { x: number; z: number }): number => Math.hypot(Math.max(t.x0 - p.x, 0, p.x - t.x0 - SIZE), Math.max(t.z0 - p.z, 0, p.z - t.z0 - SIZE));

/** A physics world in which tiles come and go as the loading does it. */
function stage() {
  const physics = new Physics();
  const inside = new Set<string>();
  const known = (b: Bounds): boolean => town.world.tiles.every((t) => inside.has(t.id) || t.x0 > b.x1 || t.x0 + SIZE < b.x0 || t.z0 > b.z1 || t.z0 + SIZE < b.z0);
  return {
    physics,
    known,
    clear: clearOf(physics, town.standAt),
    add(t: TileCollision): void {
      physics.addTile({ ...t, objects: things.get(t.id) ?? [] });
      inside.add(t.id);
      physics.refreshQueries();
    },
    drop(t: TileCollision): void {
      inside.delete(t.id);
      physics.discard(physics.detachTile(t.id));
      physics.refreshQueries();
    },
  };
}
const shape = (l: Lanes) => ({
  edges: [...l.edges].sort((a, b) => a.id - b.id).map((e) => [e.id, e.right, e.left, ...e.next.map((n) => n.id)]),
  blocked: l.blocked.map((e) => e.id).sort((a, b) => a - b),
  offsets: l.all.map((e) => [e.right, e.left]),
});

beforeAll(async () => {
  await initPhysics();
  town = loadTown();
  const dir = worldDir();
  const m = town.world.manifest;
  const file = (p: string): ArrayBuffer => {
    const b = readFileSync(join(dir, p));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const json = <T>(p: string): T => JSON.parse(new TextDecoder().decode(file(p))) as T;
  const models = join(import.meta.dirname, '../../public/models');
  const kit = JSON.parse(readFileSync(join(models, 'street/street.json'), 'utf8')) as StreetCatalogue;
  const cars = JSON.parse(readFileSync(join(models, 'vehicles/parked.json'), 'utf8')) as CarCatalogue;
  const layer = (id: string): SiteTile => {
    const i = m.tiles.findIndex((t) => t.id === id);
    const [t, d] = [m.tiles[i]!, town.tiles[i] as TileData];
    return { id: t.id, points: d.points ?? [], invented: json<InventedFurniture>(`tiles/${t.id}/furniture.json`).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
  };
  const planner = new TilePlanner(
    m,
    async (t) => ({
      layer: layer(t.id), heights: file(`tiles/${t.id}/height.bin`), solid: m.roads?.tiles.includes(t.id) ? file(`roads/${t.id}/collision.bin`) : null,
      edges: m.roads?.tiles.includes(t.id) ? json(`roads/${t.id}/edges.json`) : null, streets: surfaceFiles('.', m, t.id).map(file),
    }),
    Promise.resolve(m.bridges ? json<Crossings>('bridges/crossings.json') : null),
    Promise.resolve({ keepFree: [], kit, cars, signs: null, on: { plots: true, wear: true, parked: true } }),
  );
  // in the larger world only what is needed round the far place
  for (const t of m.tiles) if (!large || gap(t, FAR) < 400) things.set(t.id, collisionOf((await planner.plan(t.id)).part, kit, cars));
}, 600_000);

describe('lanes that follow the loading', () => {
  it('tile by tile, in any order, they end exactly as with everything there at once', () => {
    const { net, world } = town;
    const all = stage();
    for (const t of world.tiles) all.add(t);
    const whole = new Lanes(net, world.manifest.bounds, all.clear);
    expect(whole.all.some((e) => e.unsure)).toBe(false);
    for (const order of [world.tiles, [...world.tiles].reverse()]) {
      const s = stage();
      s.add(order[0]!);
      const lanes = new Lanes(net, world.manifest.bounds, s.clear, s.known);
      expect(lanes.edges.some((e) => e.unsure), 'the others wait').toBe(true);
      const cost: number[] = [];
      for (const t of order.slice(1)) {
        s.add(t);
        // in pieces, as the game does it
        for (let i = 0; i < 16; i++) {
          const [x0, z0] = [t.x0 + (i % 4) * 125, t.z0 + Math.floor(i / 4) * 125];
          const t0 = performance.now();
          lanes.recheck({ x0, z0, x1: x0 + 125, z1: z0 + 125 });
          cost.push(performance.now() - t0);
        }
      }
      console.log(`${world.tiles.length} tiles: ${lanes.edges.length} edges, ${lanes.blocked.length} blocked; a look at a sixteenth of a tile ${(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(1)} ms, at most ${Math.max(...cost).toFixed(1)} ms`);
      expect(shape(lanes)).toEqual(shape(whole));
      expect(lanes.edges.some((e) => e.unsure)).toBe(false);
      s.physics.free();
    }
    all.physics.free();
  });

  it.skipIf(!large)('a far tile: lanes close and move when it comes, stay when it goes and comes back, and nobody drives into what stands there', () => {
    const { net, world } = town;
    const near = world.tiles.filter((t) => gap(t, FAR) < 400);
    const first = world.tiles.filter((t) => gap(t, { x: 500, z: -500 }) < 10 && !near.includes(t));
    const s = stage();
    first.forEach((t) => s.add(t));
    const blind = new Lanes(net, world.manifest.bounds, s.clear); // as it was: asked once, answered "nothing there"
    const lanes = new Lanes(net, world.manifest.bounds, s.clear, s.known);
    const here = (e: Edge): boolean => gap({ x0: Math.floor(FAR.x / SIZE) * SIZE, z0: Math.floor(FAR.z / SIZE) * SIZE }, { x: (e.ax + e.bx) / 2, z: (e.az + e.bz) / 2 }) === 0;
    const home = lanes.all.map((e) => e.right);
    expect(lanes.blocked.filter(here)).toEqual([]);
    const env: Surroundings = { ...FAR, budget: 20, people: [], bodies: [], sees: () => false };
    const early = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(3));
    early.fill(env);
    expect(early.vehicles.length, 'nobody where nobody has looked').toBe(0);
    for (const t of near) {
      s.add(t);
      lanes.recheck(rect(t));
    }
    const closed = lanes.blocked.filter(here).length;
    const moved = lanes.all.filter((e) => here(e) && e.right !== home[e.id]).length;
    expect(closed).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(0);

    const touches = (l: Lanes): number => {
      const sim = new TrafficSim(l, KINDS, town.standAt, new Set(), rng(3));
      sim.fill(env);
      expect(sim.vehicles.length).toBeGreaterThan(10);
      let n = 0;
      for (let t = 0; t < 60 * 20; t++) {
        sim.step(0.05, env);
        if (t % 10) continue;
        for (const v of sim.vehicles) {
          const b = v.body();
          if (!s.known({ x0: b.x, x1: b.x, z0: b.z, z1: b.z })) continue;
          const box = new RAPIER.Cuboid(b.halfWidth - 0.15, 0.35, b.halfLength);
          if (s.physics.world.intersectionWithShape({ x: b.x, y: v.y + 1, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, box, undefined, groups(G_ALL, G_OBJECT | G_BUILDING))) n++;
        }
      }
      return n;
    };
    const [before, after] = [touches(blind), touches(lanes)];
    console.log(`far tile: ${closed} edges closed, ${moved} moved aside; one minute, looks at a vehicle inside something: ${before} as it was, ${after} now`);
    expect(before).toBeGreaterThan(20);

    const was = shape(lanes);
    const t = near.find((q) => gap(q, FAR) === 0)!;
    s.drop(t);
    expect(lanes.recheck(rect(t))).toBe(0);
    s.add(t);
    expect(lanes.recheck(rect(t))).toBe(0);
    expect(shape(lanes)).toEqual(was);
    expect(after).toBe(0);
    s.physics.free();
  });

  it.skipIf(large)('the bus 730 goes round the parked cars that reach into its lane, also where a tile comes in late', { timeout: 300_000 }, () => {
    const s = stage();
    town.world.tiles.forEach((t) => s.add(t));
    const lanes = new Lanes(town.net, town.world.manifest.bounds, s.clear, s.known);
    const trams = (railData.lines as RailLine[]).filter((l) => l.kind === 'tram').map((l) => new RailPath(l));
    const wide = clearOf(s.physics, town.standAt, BUS_HALF);
    const drive = (line: LineData, kind: typeof BUS, look: 'not' | 'early' | 'late') => {
      const way = servicePath(line, lanes, trams)!;
      const base = way.path.points.map((p) => ({ ...p }));
      const all = [...way.path.points];
      const stops = way.service.stops.length;
      const kerbs = way.service.stops.map((p) => ({ i: all.findIndex((q) => q.s >= p.s - 4), wish: Math.min(1.6, p.kerb!) }));
      const sim = new TrafficSim(lanes, [], town.standAt);
      const bus = new Bus(kind, way.path, way.service);
      const aside = new Aside(way.path, wide, (x, z) => look === 'early' || Math.hypot(x - (bus.x || base[0]!.x), z - (bus.z || base[0]!.z)) < 60, way.service.stops);
      if (look !== 'not') aside.update(0, START);
      bus.place(0, town.standAt);
      sim.enter(bus);
      const out = { inside: 0, at: new Set<string>(), seconds: 0, aside: 0, sharpest: 0, stood: 0, shut: aside.shut, kerbs: [] as { wish: number; got: number }[] };
      for (; out.seconds < 900 && !(bus.reason === 'end' && bus.v === 0); out.seconds += 0.05) {
        if (look !== 'not') aside.update(bus.s + bus.nose);
        const [h, from, staying] = [bus.heading, bus.s, bus.staying];
        sim.step(0.05, { x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => true });
        if (bus.staying > 0 && staying <= 0) out.stood++;
        if (bus.s > from + 0.02) out.sharpest = Math.max(out.sharpest, Math.abs(Math.atan2(Math.sin(bus.heading - h), Math.cos(bus.heading - h))) / (bus.s - from));
        let hit = false;
        for (const b of bus.boxes()) {
          s.physics.world.intersectionsWithShape({ x: b.x, y: b.y + 1.2, z: b.z }, { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) }, new RAPIER.Cuboid(1.2, 0.5, b.halfLength - 0.1), (c) => {
            const { x, z } = c.translation();
            // two posts of src/world/furniture.ts stand in the tracks; the street kit, which players see, has none there
            if (Math.hypot(x - 604.3, z + 893.9) < 1 || Math.hypot(x - 456.7, z + 992) < 1) return true;
            hit = true;
            out.at.add(`${x.toFixed(0)},${z.toFixed(0)}`);
            return true;
          }, undefined, groups(G_ALL, G_OBJECT | G_BUILDING));
        }
        if (hit) out.inside += 0.05;
      }
      all.forEach((p, i) => (out.aside = Math.max(out.aside, Math.hypot(p.x - base[i]!.x, p.z - base[i]!.z))));
      out.kerbs = kerbs.map(({ i, wish }) => {
        const [a, b] = [base[i - 1]!, base[i + 1]!];
        return { wish, got: ((all[i]!.z - base[i]!.z) * (b.x - a.x) - (all[i]!.x - base[i]!.x) * (b.z - a.z)) / Math.hypot(b.x - a.x, b.z - a.z) };
      });
      expect(bus.reason).toBe('end');
      expect(out.stood).toBe(stops);
      return out;
    };
    for (const line of (busData.lines as LineData[]).filter((l) => l.mode === 'bus')) {
      for (const kind of [BUS, LONG_BUS]) {
        const [before, early, late] = [drive(line, kind, 'not'), drive(line, kind, 'early'), drive(line, kind, 'late')];
        console.log(`${kind.id} ${line.ref} to ${line.to}: inside something ${before.inside.toFixed(1)} s before; now ${early.inside.toFixed(1)} s, with tiles 60 m ahead ${late.inside.toFixed(1)} s ${[...early.at, ...late.at].join(' ')}; at most ${early.aside.toFixed(1)} m aside, tightest ${(1 / early.sharpest).toFixed(1)} and ${(1 / late.sharpest).toFixed(1)} m (${(1 / before.sharpest).toFixed(1)}); no room at ${JSON.stringify(early.shut)}; at the stops to the kerb ${early.kerbs.map((k) => `${k.got.toFixed(1)} of ${k.wish.toFixed(1)}`).join(', ')}`);
        expect(early.kerbs.some((k) => k.wish > 0.1 && k.got > k.wish - 0.05), 'it pulls in to the kerb').toBe(true);
        if (line.to === 'Freiligrathplatz') expect(before.inside).toBeGreaterThan(0);
        expect(early.inside).toBe(0);
        expect(late.inside).toBe(0);
        expect(early.shut).toEqual([]);
        expect(1 / Math.max(early.sharpest, late.sharpest)).toBeGreaterThan(5);
      }
    }
    // with others on the road: through Haydnstraße, where it has to go over the middle, and from the tram's street into Hildener Straße
    let longest = 0;
    let met = 0;
    const where = new Set<string>();
    for (const line of (busData.lines as LineData[]).filter((l) => l.mode === 'bus')) {
      for (const seed of [1, 2, 3, 4]) {
        const way = servicePath(line, lanes, trams)!;
        const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(seed));
        const plan = new SignalPlan(town.net, town.tiles.flatMap((t) => (t.points ?? []).filter((q) => q.kind === 'traffic_signal')) as unknown as SignalPost[]);
        sim.lights = plan;
        const bus = new Bus(LONG_BUS, way.path, way.service);
        const aside = new Aside(way.path, wide, () => true, way.service.stops);
        aside.update(0, START);
        bus.place(0, town.standAt);
        sim.enter(bus);
        const env = (): Surroundings => ({ x: bus.x, z: bus.z, budget: 30, people: [], bodies: [], sees: () => false });
        sim.fill(env());
        let stands = 0;
        for (let t = 0; t < 400 && bus.s < 450; t += 0.05) {
          aside.update(bus.s + bus.nose);
          bus.narrow = aside.narrow;
          // the small world ends here; in the large one the road goes on
          for (const v of [...sim.vehicles]) if (v.reason === 'end' && !v.service) sim.leave(v);
          plan.now += 0.05;
          sim.step(0.05, env());
          stands = bus.v < 0.1 && bus.staying <= 0 && bus.reason !== 'signal' ? stands + 0.05 : 0;
          if (stands > 20) where.add(`${bus.x.toFixed(0)},${bus.z.toFixed(0)} ${bus.reason} ${bus.behind?.kind.id ?? ''} ${bus.behind?.reason ?? ''}`);
          longest = Math.max(longest, stands);
        }
        met += sim.vehicles.length;
        expect(bus.s, `seed ${seed} to ${line.to}`).toBeGreaterThanOrEqual(450);
      }
    }
    console.log(`bus_ with traffic (${met} at the end): stood at most ${longest.toFixed(0)} s; ${[...where].join(' ; ')}`);
    expect(longest).toBeLessThan(40);
    s.physics.free();
  });
});
