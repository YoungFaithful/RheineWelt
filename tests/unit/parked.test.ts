// Getting into parked cars, on the real tiles: what is near, and that a taken car is gone from the physics and
// the picture for good while nothing else moves; and its dents go with it to the player's vehicle.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TrafficBodies } from '../../src/traffic/bodies';
import type { Body, TrafficSim } from '../../src/traffic/sim';
import { PushedCars, carBody } from '../../src/crash/pushed';
import { yields } from '../../src/crash/gives';
import { healthOf } from '../../src/crash/rules';
import { Stored } from '../../src/crash/stored';
import { Wear } from '../../src/crash/wear';
import { Dents } from '../../src/crash/dents';
import { SaveService } from '../../src/core/save';
import type { InventedFurniture, TileData } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { Knocks } from '../../src/player/knock';
import { ParkedCars, kindOfModel, traitsOf } from '../../src/player/parked';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { KINDS } from '../../src/traffic/kinds';
import { isKind } from '../../src/vehicles/kinds';
import { Dressing, planDressing } from '../../src/world/dressing';
import type { CarCatalogue, Placed, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { readDecks } from '../../src/world/dressing/site';
import { SurfaceMap } from '../../src/world/dressing/surface-map';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { loadWorld, rng, worldDir } from './helpers';

const world = loadWorld();
const real = !!world.edges.kerbs.length;
const dir = worldDir();
const models = join(import.meta.dirname, '../../public/models');
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;
const file = (p: string): ArrayBuffer => new Uint8Array(readFileSync(join(dir, p))).buffer;
const kit = read<StreetCatalogue>(join(models, 'street/street.json'));
const cars = read<CarCatalogue>(join(models, 'vehicles/parked.json'));

const turned = (h: number): number => Math.atan2(Math.sin(h), Math.cos(h));

it('every model that parks or drives about has a vehicle of the player; old ones have no alarm, a third of the others', () => {
  for (const m of [...Object.keys(cars.models), ...KINDS.map((k) => k.id)]) expect(isKind(kindOfModel(m)), m).toBe(true);
  const ids = Array.from({ length: 3000 }, (_, i) => `kerb:${i}#${i % 7}`);
  expect(ids.filter((id) => traitsOf(id, 'car_small_b').alarm).length).toBe(0);
  const share = ids.filter((id) => traitsOf(id, 'car_estate_a').alarm).length / ids.length;
  expect(share).toBeGreaterThan(0.29);
  expect(share).toBeLessThan(0.38);
});

describe.skipIf(!real)('on the real tiles', () => {
  let placed: Placed[];
  const inTile = (id: string): Placed[] => {
    const t = world.manifest.tiles.find((o) => o.id === id)!;
    return placed.filter((c) => c.x >= t.x0 && c.x < t.x0 + 500 && c.z >= t.z0 && c.z < t.z0 + 500);
  };
  beforeAll(async () => {
    await initPhysics();
    const surface = new SurfaceMap(world.manifest.bounds);
    for (const { id } of world.manifest.tiles) for (const p of [`roads/${id}/roads.glb`, `bridges/${id}/bridges.glb`]) if (existsSync(join(dir, p))) surface.add(file(p));
    const tiles = world.manifest.tiles.map((t) => {
      const d = read<TileData>(join(dir, `tiles/${t.id}/data.json`));
      return { id: t.id, points: d.points ?? [], invented: read<InventedFurniture>(join(dir, `tiles/${t.id}/furniture.json`)).points, barriers: d.barriers ?? [], roads: d.roads ?? [], buildings: d.buildings ?? [], areas: d.areas ?? [], trees: parseTrees(file(`tiles/${t.id}/trees.bin`), t.x0, t.z0), shrubs: parseShrubs(file(`tiles/${t.id}/shrubs.bin`), t.x0, t.z0) };
    });
    const decks = existsSync(join(dir, 'bridges/crossings.json')) ? readDecks(read(join(dir, 'bridges/crossings.json')), tiles.flatMap((t) => t.roads)) : [];
    placed = planDressing({ tiles, edges: world.edges, surface, standAt: world.standAt, decks, kit, cars }, { plots: true, wear: false, parked: true }).cars;
  }, 60_000);

  /** The street kit as the game has it when tiles come and go, with boxes for the models. */
  async function town(memory = new Map<string, string>()) {
    const planner = { ms: {}, want: () => {}, forget: () => {}, get: async (id: string) => ({ objects: [], decals: [], hedges: [], cars: inTile(id) }) };
    const none = { objects: [], cars: [], decals: [], hedges: [], shelters: [], stats: {} };
    const make = Dressing as unknown as new (...a: unknown[]) => Dressing;
    const dressing = new make(none, [], kit, cars, world.standAt, planner);
    const box = new THREE.BoxGeometry();
    const look = new THREE.MeshBasicMaterial();
    const shapes = new Map(Object.keys(cars.models).flatMap((m) => ['near', 'far', 'hull'].map((l) => [`${m}.${l}.opaque`, box] as const)));
    (dressing as unknown as { addCars(m: unknown, l: unknown): void }).addCars(shapes, { opaque: look, glass: look, shadow: look });
    const physics = new Physics();
    for (const t of world.tiles) physics.addTile(t);
    const load = async (id: string): Promise<void> => {
      await dressing.ready(id);
      await dressing.bring(id, () => 0);
      physics.addThings(id, dressing.collisionIn(id));
      dressing.reveal(id);
    };
    const drop = (id: string): void => {
      dressing.drop(id);
      for (const c of inTile(id)) physics.removeObject(c.id);
      knocks.dropped(id);
    };
    const knocks = new Knocks(physics, () => {});
    physics.onStep = knocks;
    for (const t of world.manifest.tiles) await load(t.id);
    physics.step();
    const store = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) };
    const parked = new ParkedCars({ physics, dressing: () => dressing, knocks: () => knocks, save: new SaveService(store) });
    /** Ids of the cars, and of the shades under them, that are drawn; with where they stand. */
    const picture = (): Map<string, string> => new Map(dressing.layers.flatMap((l) => l.near(500, -500, 2000).map((id) => [id, l.matrixOf(id)!.elements.map((e) => e.toFixed(4)).join()] as const)));
    const solid = (): Set<string> => new Set(placed.filter((c) => physics.object(c.id)).map((c) => c.id));
    return { dressing, physics, knocks, parked, load, drop, picture, solid, memory };
  }

  it('200 takes: gone from physics and picture in the same step, nothing else moves, the kind is one the player can drive', async () => {
    const g = await town();
    const random = rng(7);
    const [picture, solid, bodies] = [g.picture(), g.solid(), g.physics.world.colliders.len()];
    expect(solid.size).toBe(placed.length);
    expect(picture.size).toBe(2 * placed.length);
    const order = [...placed].sort((a, b) => a.id.localeCompare(b.id)).map((c) => [random(), c] as const).sort((a, b) => a[0] - b[0]).map(([, c]) => c).slice(0, 200);
    expect(order.length).toBe(200);
    expect(new Set(order.map((c) => world.manifest.tiles.find((t) => inTile(t.id).includes(c))!.id)).size).toBe(4);
    for (const [i, c] of order.entries()) {
      const seen = g.parked.near(c.x, c.z, 3);
      expect(seen[0]).toMatchObject({ id: c.id, x: c.x, y: c.y, z: c.z, heading: c.rotation, ...traitsOf(c.id, c.model) });
      expect(seen[0]!.doorSide).toMatch(/^(left|right)$/);
      const got = g.parked.take(c.id)!;
      expect(Object.keys(got).sort()).toEqual(['colour', 'heading', 'kind', 'look', 'plate', 'x', 'y', 'z']);
      expect(got.kind).toBe(kindOfModel(c.model));
      expect(got.look).toEqual({ colour: got.colour, plate: c.plate ?? 0 });
      expect(got.colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(got.plate).toMatch(/^[A-Z]{1,2} [A-Z]{2} \d{3,4}$/);
      expect([got.x, got.y, got.z, got.heading]).toEqual([c.x, c.y, c.z, c.rotation]);
      picture.delete(c.id);
      picture.delete(`shade ${c.id}`);
      solid.delete(c.id);
      expect(g.physics.world.colliders.len()).toBe(bodies - i - 1);
      expect(g.parked.near(c.x, c.z, 3).some((o) => o.id === c.id)).toBe(false);
      expect(g.parked.take(c.id), 'only once').toBeNull();
      if (i % 20 === 19) {
        expect(g.solid()).toEqual(solid);
        expect(g.picture()).toEqual(picture);
      }
    }
    // the tiles go and come back
    for (const t of world.manifest.tiles) g.drop(t.id);
    expect(g.parked.near(500, -500, 2000)).toEqual([]);
    for (const t of world.manifest.tiles) await g.load(t.id);
    expect(g.solid()).toEqual(solid);
    expect(g.picture()).toEqual(picture);
    // and the game is opened again
    const later = await town(g.memory);
    later.parked.restore();
    expect(later.solid()).toEqual(solid);
    expect(later.picture()).toEqual(picture);
  }, 120_000);

  it('one that was rammed: taken where it lies, its dents go to the new vehicle to three decimals', async () => {
    const g = await town();
    const { knocks, physics, parked } = g;
    const pushed = new PushedCars({ scene: new THREE.Scene(), models: { vehicleLevels: async () => null }, world: { dressing: g.dressing, roadLiftAt: () => 0 }, dents: new Dents(), knocks, traffic: () => null, note: () => {}, sound: () => {} } as unknown as ConstructorParameters<typeof PushedCars>[0]);
    knocks.heavy = (o, c, speed) => yields(o, c.mass(), speed);
    knocks.shaped = carBody;
    knocks.fell = (o, body, speed) => pushed.parked(o, { body }, speed);
    knocks.went = (id) => pushed.gone(id);
    let done = 0;
    for (const c of placed) {
      if (done >= 5) break;
      const h = c.rotation;
      const car = new Car(physics, world.standAt, c.x + Math.sin(h) * 6.5, c.z + Math.cos(h) * 6.5, h);
      const list = [{ id: 'auto-1', kind: 'estate', car }];
      car.body.setLinvel({ x: -Math.sin(h) * 12, y: 0, z: -Math.cos(h) * 12 }, true);
      for (let i = 0; i < 90; i++) {
        car.fixedUpdate(null, FIXED_DT);
        physics.step();
        car.afterStep(FIXED_DT);
      }
      const hit = pushed.list.get(c.id);
      const pose = knocks.pose(c.id);
      const seen = pose && parked.near(pose.position.x, pose.position.z, 1).find((o) => o.id === c.id);
      if (hit?.damage && pose && seen) {
        const before = healthOf(hit.damage);
        const bodies = physics.world.bodies.len();
        const got = parked.take(c.id)!;
        expect(Math.hypot(got.x - pose.position.x, got.z - pose.position.z)).toBeLessThan(1e-3);
        expect(Math.hypot(got.x - c.x, got.z - c.z), 'it was pushed').toBeGreaterThan(0.2);
        expect(Math.abs(turned(got.heading - seen.heading))).toBeLessThan(1e-6);
        expect([physics.world.bodies.len(), pushed.list.has(c.id), knocks.has(c.id)]).toEqual([bodies - 1, false, false]);
        pushed.update(0.02, { x: 0, z: 0 }); // a picture in between forgets nothing
        const stored = new Stored();
        const wear = new Wear(() => list, () => true, stored);
        const wreck = pushed.wreckOf(c.id);
        wear.adopt('own-1', wreck);
        expect(wear.health('own-1')).toBeCloseTo(before, 3);
        expect(before).toBeLessThan(1);
        list.push({ id: 'own-1', kind: 'estate', car: new Car(physics, world.standAt, got.x, got.z, got.heading) });
        list[1]!.car.damage = stored.take('own-1'); // as `addCar` does
        expect(wear.health('own-1')).toBeCloseTo(before, 3);
        wear.adopt('auto-1', wreck); // and into one that is there already
        expect(wear.health('auto-1')).toBeCloseTo(before, 3);
        expect(pushed.wreckOf(c.id), 'asked once').toBeNull();
        list[1]!.car.dispose();
        done++;
      }
      car.dispose();
    }
    expect(done).toBe(5);
  }, 60_000);
});

describe('through createCrash', () => {
  it('adopt: from the traffic with its dents, its loose body goes at once; one never hit is whole', async () => {
    await initPhysics();
    const { createCrash } = await import('../../src/crash');
    const { setSwitch } = await import('../../src/core/switches');
    const { createEvents } = await import('../../src/core/events');
    setSwitch('crash', true);
    const pen = { createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {} };
    vi.stubGlobal('document', { createElement: () => ({ style: {}, setAttribute: () => {}, append: () => {}, getContext: () => pen }) });
    const physics = new Physics();
    physics.addTile({ id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null });
    const car = new Car(physics, () => 0, 0, 100, 0);
    const kind = { id: 'car_hatch_a', length: 4.06, width: 1.81, height: 1.52, back: 0 };
    const other = { id: 17, kind, x: 0, y: 0, z: 92, heading: Math.PI / 2, v: 0, loose: false, shock: 1, colour: '#ffffff', body: () => ({ x: 0, z: 92, heading: Math.PI / 2, halfLength: 2.03, halfWidth: 0.9, speed: 0 }), boxes: () => [{ ...other.body(), y: 0, height: 1.52, solid: true }] } as { body(): Body; [k: string]: unknown };
    const sim = { vehicles: [other] };
    const bodies = new TrafficBodies(physics);
    bodies.update(sim as unknown as TrafficSim, { x: 0, z: 100 }, null, 1 / 60);
    const knocks = new Knocks(physics, () => {});
    physics.onStep = knocks;
    const saved = vi.fn();
    const player = { physics, car, mode: 'car', watcher: null as { before(c: Car, d: boolean): void; after(c: Car): void } | null, input: { shake: () => {} }, stored: new Stored(), cars: () => [{ id: 'auto-1', kind: 'estate', car }], vehicleDamage: () => car.damage, mendVehicle: saved };
    const crash = createCrash({ scene: new THREE.Scene(), root: { querySelector: () => null, append: () => {} }, events: createEvents(), player, models: { vehicleLevels: async () => null }, world: { roadLiftAt: () => 0, breakThrough: () => {} }, traffic: () => ({ sim, bodies }), sounds: null } as unknown as Parameters<typeof createCrash>[0])!;
    vi.unstubAllGlobals();
    setSwitch('crash', false);
    crash.attach(knocks);
    car.body.setLinvel({ x: 0, y: 0, z: -14 }, true);
    for (let i = 0; i < 60; i++) {
      player.watcher!.before(car, true);
      physics.step();
      player.watcher!.after(car);
    }
    expect(knocks.has('traffic 17')).toBe(true);
    const health = crash.adopt('traffic 17', 'own-7');
    expect(health).toBeLessThan(1);
    expect(health).toBeGreaterThan(0.05);
    expect([knocks.has('traffic 17'), crash.health('own-7')]).toEqual([false, health]);
    expect([crash.adopt('traffic 99', 'own-8'), crash.health('own-8')]).toEqual([1, 1]);
    expect(saved).toHaveBeenCalled();
  });
});
