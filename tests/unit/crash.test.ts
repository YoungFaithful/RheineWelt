// Crashes (src/crash/): how hard, what breaks, what it does to the drive, what gives way, what it costs.
import { InTheWater, type WaterWorld } from '../../src/water';
import { Water } from '../../src/vehicles/water';
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createClaims } from '../../src/crash/claims';
import { Dents, crackLines, pushOf } from '../../src/crash/dents';
import { breakThrough, slow, snapTrees, snapsAt, yields } from '../../src/crash/gives';
import { createCrash } from '../../src/crash';
import { PushedCars, carBody } from '../../src/crash/pushed';
import { withMark } from '../../src/crash/look';
import { CRASH, DENT, LAST_STAGE, type Damage, type Mark, ZONES, bandOf, cutGap, deadLamp, hurt, isDead, limped, noDamage, patched, readDamage, repairEuros, sideTo, stageOf, strengthOf, totalOf, whatIs, worn, zoneOf } from '../../src/crash/rules';
import { DEFAULTS, options } from '../../src/crash/options';
import { Sense, type Blow } from '../../src/crash/sense';
import { Stored } from '../../src/crash/stored';
import { Wear } from '../../src/crash/wear';
import { loadContent } from '../../src/core/content';
import { createEvents, type GameEvents } from '../../src/core/events';
import { SaveService } from '../../src/core/save';
import { isOn, setSwitch } from '../../src/core/switches';
import type { BoxCollision, ObjectCollision, PlayerApi, PostCollision, PursuitApi, TileCollision } from '../../src/core/types';
import { Wallet } from '../../src/game/wallet';
import { createBody } from '../../src/player/body';
import { Player, type Watcher } from '../../src/player/player';
import { Fleet } from '../../src/player/fleet';
import { PROFILES } from '../../src/player/profiles';
import { drawn } from '../../src/vehicles/view';
import { Car } from '../../src/player/car';
import { Knocks } from '../../src/player/knock';
import { planBarriers } from '../../src/world/barriers/plan';
import { FIXED_DT, G_WALKER, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { TrafficBodies } from '../../src/traffic/bodies';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { LOW, Train } from '../../src/traffic/rails/train';
import type { TrafficSim } from '../../src/traffic/sim';

beforeAll(initPhysics);
afterEach(() => {
  setSwitch('crash', false);
  Object.assign(options, DEFAULTS);
});

const damage = (d: Partial<Damage>): Damage => ({ ...noDamage(), ...d });
const blow = { zone: 'front', what: 'house', mass: 1200, mortal: true } as const;

describe('how hard it was', () => {
  it('bands follow the lost speed', () => {
    expect([0.3, 1.5, 4, 12].map(bandOf)).toEqual([null, 'bump', 'crash', 'heavy']);
  });
  it('a heavy thing that moves hits harder than a light one, a fixed one by the lost speed alone', () => {
    const at = (kg: number): number => strengthOf(0, 10, 1200, kg);
    expect(at(14)).toBeLessThan(CRASH.bands.bump);
    expect(at(1200)).toBeCloseTo(5);
    expect(at(10000)).toBeGreaterThan(CRASH.bands.heavy);
    expect(strengthOf(9, 10, 1200, null)).toBe(9);
  });
  it('knows the side', () => {
    expect([zoneOf(0, 5), zoneOf(0, -5), zoneOf(5, 1), zoneOf(-5, 1)]).toEqual(['front', 'rear', 'left', 'right']);
    expect([sideTo(0, -3, 0.9, 2.1), sideTo(0, 3, 0.9, 2.1), sideTo(1.5, 1, 0.9, 2.1), sideTo(-1.5, 1, 0.9, 2.1)]).toEqual(['front', 'rear', 'right', 'left']);
  });
});

describe('damage', () => {
  it('climbs through the stages in order and never past the last', () => {
    let d: Damage | null = null;
    let before = 0;
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) {
      d = hurt(d, { ...blow, strength: 6, zone: ZONES[i % 4]! });
      const s = stageOf(d);
      expect(s).toBeGreaterThanOrEqual(before);
      before = s;
      seen.add(s);
      for (const z of ZONES) expect(d[z]).toBeLessThanOrEqual(100);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(before).toBe(LAST_STAGE);
    expect(totalOf(d)).toBe(100);
  });
  it('one crash never kills an undamaged car, and bumps only scratch', () => {
    expect(isDead(hurt(null, { ...blow, strength: 60 }))).toBe(false);
    let d: Damage | null = null;
    for (let i = 0; i < 200; i++) d = hurt(d, { ...blow, strength: 1.5, zone: ZONES[i % 4]! });
    expect(stageOf(d)).toBe(1);
  });
  it('pedals and boats never reach the last stage; tape brings an engine back', () => {
    let d: Damage | null = null;
    for (let i = 0; i < 80; i++) d = hurt(d, { ...blow, strength: 12, zone: ZONES[i % 4]!, mortal: false });
    expect(stageOf(d)).toBe(LAST_STAGE - 1);
    expect(stageOf(patched(damage({ front: 100, rear: 100, left: 100, right: 100 })))).toBe(LAST_STAGE - 1);
  });
  it('one headlight goes, on the worse side', () => {
    expect(deadLamp(damage({ front: 30 }))).toBeNull();
    expect(deadLamp(damage({ front: 70, left: 20 }))).toBe('left');
    expect(deadLamp(damage({ front: 70, right: 20 }))).toBe('right');
  });
});

describe('the drive', () => {
  const wish = { throttle: 1, steer: 0, handbrake: false };
  it('is untouched by scratches and stays within limits until the engine dies', () => {
    expect(worn(wish, null, 20)).toBe(wish);
    expect(worn(wish, damage({ front: 10 }), 20)).toBe(wish);
    for (let k = 20; k < 100; k++) {
      const d = damage({ front: k });
      const c = worn(wish, d, 25);
      expect(c.throttle).toBeGreaterThanOrEqual(1 - CRASH.drive.power - 1e-9);
      expect(Math.abs(c.steer)).toBeLessThanOrEqual(CRASH.drive.pull + 1e-9);
      expect(worn({ ...wish, throttle: -1 }, d, 25).throttle).toBeLessThanOrEqual(-(1 - CRASH.drive.brake) + 1e-9);
    }
  });
  it('pulls to the corner of the nose that was hit, not when it was the middle or both', () => {
    const nose = (...xs: number[]): Damage => ({ ...damage({ front: 60 }), marks: xs.map((x) => ({ x, z: -2, nx: 0, nz: 1, deep: 0.2, wide: 0.55 })) });
    const steer = (d: Damage): number => worn(wish, d, 20).steer;
    expect(steer(nose(-0.3)), 'left is positive').toBeCloseTo(0.02, 6);
    expect(steer(nose(0.3))).toBeCloseTo(-0.02, 6);
    expect(steer(readDamage(JSON.parse(JSON.stringify(nose(0.3))))!), 'after loading').toBeCloseTo(-0.02, 6);
    expect(steer(nose(0))).toBeCloseTo(0, 6);
    expect(steer(nose(0.3, -0.3))).toBeCloseTo(0, 6);
    expect(steer({ ...nose(0.3), left: 5 }), 'a scrape on the other side does not turn it round').toBeLessThan(0);
  });
  it('blows at several places: the later ones count as well, not only where the first one was', () => {
    const steer = (xs: number[], wide: number): number => {
      const marks = xs.reduce<Mark[]>((list, x) => withMark(list, { x, z: -2, nx: 0, nz: 1, deep: 0.2, wide }, DENT.limit), []);
      return worn(wish, { ...damage({ front: 60 }), marks }, 20).steer;
    };
    for (const side of [1, -1]) {
      const most = (xs: number[], wide: number): number => -side * steer(xs.map((x) => side * x), wide);
      expect(most([0.67, ...Array<number>(8).fill(-0.67)], 0), 'a lorry against walls, one right, eight left').toBeLessThan(-0.005);
      expect(most([0.22, -0.22, -0.22, -0.22, -0.22], 0.55), 'close to the middle, one right, four left').toBeLessThan(-0.005);
      expect(most([0, 0.67, 0.67, 0.67], 0), 'the middle, then three right').toBeGreaterThan(0.005);
      expect(most([0.67, 0.67, 0.67, -0.67], 0), 'three right, one left').toBeGreaterThan(0);
    }
    expect(steer([0.67, -0.67], 0), 'one on each side').toBeCloseTo(0, 3);
    const door: Mark = { x: 0.9, z: 0.6, nx: -1, nz: 0, deep: 0.1, wide: 0 };
    expect(withMark([door], { ...door, z: -0.6 }, DENT.side)[0]!.z, 'the window that broke stays the broken one').toBe(0.6);
  });
  it('a dead engine pulls no more, the brakes and the wheel still work', () => {
    const d = damage({ front: 100, rear: 50 });
    expect(isDead(d)).toBe(true);
    expect(worn(wish, d, 5).throttle).toBe(0);
    expect(worn({ ...wish, throttle: -1 }, d, 0).throttle).toBe(0);
    expect(worn({ ...wish, throttle: -1 }, d, 10).throttle).toBeLessThan(-0.6);
    expect(worn({ ...wish, steer: 1 }, d, 10).steer).toBeGreaterThan(0.85);
    expect(worn({ ...wish, rise: 1 }, d, 5, true).rise).toBeCloseTo(-0.35);
  });
});

describe('repair and saving', () => {
  const prices = { repairBase: 15, repairPerPoint: 1, towing: 25, fine: 15 };
  it('costs by damage, nothing for a whole car', () => {
    expect(repairEuros(null, prices)).toBe(0);
    expect(repairEuros(damage({ front: 40 }), prices)).toBe(55);
    expect(repairEuros(damage({ front: 80 }), prices)).toBeGreaterThan(repairEuros(damage({ front: 40 }), prices));
  });
  it('comes back from a save as it was, and nonsense does not', () => {
    const memory = new Map<string, string>();
    const store = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) };
    const d = damage({ front: 44, left: 12 });
    new SaveService(store).set('player', { x: 0, z: 0, heading: 0, mode: 'foot', vehicles: { a: { x: 1, z: 2, heading: 0, damage: d }, b: { x: 1, z: 2, heading: 0 } } });
    const v = new SaveService(store).get('player')!.vehicles;
    expect(readDamage(v['a']!.damage)).toEqual(d);
    expect(readDamage(v['b']!.damage)).toBeNull();
    expect(readDamage({ front: 'x', rear: 900, left: -4, right: NaN })).toEqual(damage({ rear: 100 }));
    expect(readDamage('kaputt')).toBeNull();
  });

  function game(police: PursuitApi | null) {
    setSwitch('crash', true);
    const content = loadContent();
    const events = createEvents();
    const wallet = new Wallet();
    let d: Damage | null = damage({ front: 100, rear: 60 });
    const place = content.place('lackiererei');
    const player = { mode: 'car', getSpeed: () => 0, getPosition: () => ({ x: place.x, y: 0, z: place.z }), vehicleDamage: () => d, mendVehicle: (to: Damage | null) => void (d = to) } as unknown as PlayerApi;
    const deeds: string[] = [];
    events.on('deed.done', (e) => deeds.push(e.deed));
    const claims = createClaims({ events, content, player, wallet, money: () => {}, commit: () => {}, police: () => police })!;
    const hit = (band: 'bump' | 'crash' | 'heavy', street = true): void => events.emit('vehicle.crash', { vehicle: 'auto-1', driven: false, band, street, strength: 5, what: 'sign', zone: 'front', x: 0, z: 0 });
    return { claims, wallet, hit, deeds, damage: () => d };
  }
  it('the workshop takes the price and makes it whole', () => {
    const g = game(null);
    expect(g.claims.action('E')).toBeNull();
    g.wallet.add('money', 100000);
    const price = g.claims.price();
    expect(price).toBeGreaterThan(5000);
    g.claims.action('E')!.run();
    expect(g.wallet.get('money')).toBe(100000 - price);
    expect(g.damage()).toBeNull();
    expect(g.claims.price()).toBe(0);
    expect(g.claims.action('E')).toBeNull();
  });
  it('a dead engine without money is taped for nothing', () => {
    const g = game(null);
    const rows = g.claims.bagRows();
    expect(rows.map((r) => r.enabled)).toEqual([false, true]);
    rows[1]!.run();
    expect(stageOf(g.damage())).toBe(LAST_STAGE - 1);
    expect(g.claims.bagRows()).toEqual([]);
  });
  it('breaking what is not his brings Ärger, once in a while; with the police about a deed and a fine', () => {
    const g = game(null);
    g.hit('crash', false);
    expect(g.wallet.get('aerger')).toBe(0);
    g.hit('crash');
    g.hit('crash');
    expect(g.wallet.get('aerger')).toBe(CRASH.aerger.crash);
    const p = game({ seen: () => true } as PursuitApi);
    p.wallet.add('money', 5000);
    p.hit('heavy');
    expect(p.deeds).toEqual(['blech']);
    expect(p.wallet.get('money')).toBe(3500);
    expect(p.wallet.get('aerger'), 'that is the pursuit’s business').toBe(0);
  });
});

// ------------------------------------------------------------------ in the physics
interface Things {
  boxes?: BoxCollision[];
  posts?: PostCollision[];
  objects?: ObjectCollision[];
}
/** A flat field and a car at 0,100 that faces north (−z), with everything of src/crash that needs no picture. */
function field({ boxes = [], posts = [], objects = [] }: Things = {}) {
  const tile: TileCollision = { id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects };
  const physics = new Physics();
  physics.addTile(tile);
  physics.addObjects('t', posts, boxes);
  const blows: Blow[] = [];
  const sense = new Sense(physics, (b) => blows.push(b));
  const knocks = new Knocks(physics, () => {});
  const car = new Car(physics, () => 0, 0, 100, 0);
  knocks.heavy = (o, c, speed) => yields(o, c.mass(), speed);
  knocks.shaped = (o) => (o.model?.startsWith('car_') ? carBody(o) : null);
  knocks.fell = (o, body, speed) => {
    if (!o.light && o.knock === 'breaks') slow(body, o.mass * CRASH.root);
    sense.note(whatIs(o.model ?? ''), o.mass, speed, body.mass());
  };
  physics.onStep = knocks;
  const gaps: string[] = [];
  const run = (seconds: number, throttle = 0): void => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      car.fixedUpdate({ throttle, steer: 0, handbrake: false }, FIXED_DT);
      sense.before(car, true);
      const speed = Math.hypot(car.body.linvel().x, car.body.linvel().z);
      for (const g of breakThrough(physics, car)) {
        gaps.push(g.sort);
        sense.note(g.what, g.root, speed, car.body.mass());
      }
      for (const { post, root } of snapTrees(physics, car)) {
        gaps.push(`tree ${post.young}`);
        sense.note('tree', root, speed, car.body.mass());
      }
      physics.step();
      sense.after(car);
      car.afterStep(FIXED_DT);
    }
  };
  run(1);
  blows.length = 0;
  const push = (v: number): void => car.body.setLinvel({ x: 0, y: 0, z: -v }, true);
  return { physics, knocks, car, run, push, blows, gaps, z: () => car.body.translation().z, speed: () => Math.hypot(car.body.linvel().x, car.body.linvel().z) };
}
const fence = (sort: string, z = 88): BoxCollision => ({ x: 0, z, y0: -0.3, y1: 1.2, hx: 5, hz: 0.1, rotation: 0, sort, step: 2 });
const lamp: ObjectCollision = { id: 'l', model: 'lamp-gas-reihen', x: 0, y: 0, z: 88, rotation: 0, shape: { kind: 'cylinder', radius: 0.08, height: 5 }, knock: 'breaks', breakSpeed: 12, mass: 110 };

describe('contacts', () => {
  it('driving about is no crash, a wall is one, heavier the faster', () => {
    const quiet = field();
    quiet.run(6, 1);
    quiet.run(4, -1);
    expect(quiet.blows).toEqual([]);
    const at = (v: number): Blow[] => {
      const f = field({ boxes: [fence('brick', 96)] });
      f.push(v);
      f.run(3);
      return f.blows;
    };
    const [slowly, fast] = [at(4), at(16)];
    expect(slowly[0]).toMatchObject({ zone: 'front', what: 'wall' });
    expect(fast[0]).toMatchObject({ zone: 'front', what: 'wall', band: 'heavy' });
    expect(fast[0]!.strength).toBeGreaterThan(slowly[0]!.strength);
    expect(fast.length, 'one blow, not one per contact').toBeLessThanOrEqual(2);
  });
  it('never fires for people', () => {
    const f = field();
    const body = f.physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 0.9, 90));
    f.physics.world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.3).setCollisionGroups(groups(G_WALKER, 0xffff)), body);
    f.push(12);
    f.run(2);
    expect(f.z(), 'he was really in the way').toBeGreaterThan(88);
    expect(f.blows).toEqual([]);
  });
  it('never fires for cyclists: in the saddle, or sitting beside the bicycle; nor are they pushed', () => {
    const rider = { id: 7, kind: { id: 'bicycle', length: 1.8, width: 0.6, height: 1.7, back: 0, bicycle: true }, x: 0, y: 0, z: 90, heading: Math.PI / 2, v: 0, loose: false, fallen: false, boxes() { return [{ x: this.x, y: 0, z: this.z, heading: this.heading, halfLength: 0.9, halfWidth: 0.3, height: 1.7, solid: true, speed: 0 }]; } };
    const sim = { vehicles: [rider], hit: vi.fn() };
    const f = field();
    const bodies = new TrafficBodies(f.physics);
    bodies.update(sim as unknown as TrafficSim, { x: 0, z: 100 }, null, FIXED_DT);
    expect(bodies.size).toBe(1);
    const note = vi.fn();
    const pushed = new PushedCars({ knocks: f.knocks, traffic: () => ({ sim, bodies }), note } as unknown as ConstructorParameters<typeof PushedCars>[0]);
    f.push(12);
    for (let i = 0; i < 120; i++) {
      pushed.before(f.car);
      f.run(FIXED_DT);
    }
    expect(f.z(), 'he was really in the way').toBeGreaterThan(90);
    expect(f.speed()).toBeLessThan(2);
    expect([rider.loose, note.mock.calls.length, pushed.list.size]).toEqual([false, 0, 0]);
    expect(f.blows).toEqual([]);
    // off the bicycle there is nothing of it to run into; he himself is a box of his own (crowd.ts)
    rider.fallen = true;
    bodies.update(sim as unknown as TrafficSim, { x: 0, z: 100 }, null, FIXED_DT);
    expect(bodies.size).toBe(0);
    const g = field();
    g.physics.addObstacles('cyclist 7', [{ x: 0, z: 90, y0: -0.3, y1: 1.6, hx: 0.4, hz: 0.4, rotation: 0, sort: 'person' }]);
    g.push(12);
    g.run(2);
    expect(g.z()).toBeGreaterThan(90);
    expect([g.blows, g.gaps]).toEqual([[], []]);
  });
  it('a tram stands like a wall: one crash for the player, none for people and cyclists, and it is not pushed', () => {
    const line = { ref: '701', kind: 'tram', to: 'x', stops: [], line: [-200, 0, 90, 200, 0, 90], speed: [40, 40] } as RailLine;
    const tram = new Train(line, LOW, new RailPath(line), 215, { line: '701', stops: [] });
    const rider = { id: 7, kind: { id: 'bicycle', length: 1.8, width: 0.6, height: 1.7, back: 0, bicycle: true }, x: 3, y: 0, z: 90, heading: 0, v: 3, loose: false, fallen: false, boxes: () => [{ x: 3, y: 0, z: 90, heading: 0, halfLength: 0.9, halfWidth: 0.3, height: 1.7, solid: true, speed: 3 }] };
    const sim = { vehicles: [tram, rider], hit: vi.fn() };
    const drive = (v: number): { f: ReturnType<typeof field>; list: number } => {
      const f = field();
      const bodies = new TrafficBodies(f.physics);
      const pushed = new PushedCars({ knocks: f.knocks, traffic: () => ({ sim, bodies }), note: vi.fn() } as unknown as ConstructorParameters<typeof PushedCars>[0]);
      f.push(v);
      for (let i = 0; i < 150; i++) {
        bodies.update(sim as unknown as TrafficSim, { x: 0, z: 100 }, null, FIXED_DT);
        pushed.before(f.car);
        f.run(FIXED_DT);
      }
      return { f, list: pushed.list.size };
    };
    const still = drive(0);
    expect(still.f.blows, 'tram and cyclist run into each other').toEqual([]);
    const { f, list } = drive(14);
    expect(f.blows[0]).toMatchObject({ zone: 'front', what: 'car', band: 'heavy' });
    expect(f.blows.length).toBeLessThanOrEqual(2);
    expect(f.z(), 'not through it').toBeGreaterThan(91);
    expect([list, tram.loose, tram.s + tram.nose]).toEqual([0, false, 215]);
  });
  it('being put somewhere else is no crash', () => {
    const f = field();
    f.push(15);
    f.run(0.2);
    f.car.placeUpright(50, 50, 1);
    f.run(1);
    expect(f.blows).toEqual([]);
  });
});

describe('how much a hit costs (table in docs/dev/crash.md)', () => {
  /** The game's own car (1200 kg or near it) into a brick wall; `angle` = degrees between its way and the wall. */
  const into = (kmh: number, angle = 90): { points: number; blows: Blow[]; mass: number } => {
    const turn = ((90 - angle) * Math.PI) / 180;
    const far = 2.6 + kmh / 40;
    const f = field({ boxes: [{ ...fence('brick', 100 - far), hx: 60 }] });
    if (turn) {
      f.car.placeUpright(0, 100, -turn);
      f.run(1);
      f.blows.length = 0;
    }
    f.car.body.setLinvel({ x: Math.sin(turn) * (kmh / 3.6), y: 0, z: -Math.cos(turn) * (kmh / 3.6) }, true);
    f.run(1.5);
    const [mass, wear] = [f.car.body.mass(), new Wear(() => [{ id: 'a', kind: 'estate', car: f.car }], () => true, new Stored())];
    for (const b of f.blows) wear.take({ id: 'a', kind: 'estate', car: f.car }, b);
    return { points: 100 - 100 * wear.health('a'), blows: f.blows, mass };
  };
  it.each([[30, 5, 8], [50, 13, 17], [80, 27, 33], [120, 50, 60], [180, 50, 60]])('%i km/h head-on: %i to %i %%', (kmh, least, most) => {
    const { points, blows, mass } = into(kmh);
    expect(blows[0], `${mass} kg`).toMatchObject({ what: 'wall', zone: 'front' });
    expect(points, JSON.stringify(blows.map((b) => b.strength))).toBeGreaterThanOrEqual(least);
    expect(points, JSON.stringify(blows.map((b) => b.strength))).toBeLessThanOrEqual(most);
  });
  it.each([[80, 10], [120, 10], [80, 15]])('%i km/h along the wall at %i degrees costs 5 %% at most', (kmh, angle) => {
    const { points, blows } = into(kmh, angle);
    expect(blows.length, 'it did touch').toBeGreaterThan(0);
    expect(points, JSON.stringify(blows.map((b) => [b.strength, b.zone]))).toBeLessThanOrEqual(5);
  });
  it('the engine dies only after far more than 100 km/h of head-on hits together, and pulls until then', () => {
    for (const kmh of [30, 50, 80, 120, 200]) {
      let d: Damage | null = null;
      let sum = 0;
      while (!isDead(d)) {
        expect(worn({ throttle: 1, steer: 0, handbrake: false }, d, 20).throttle).toBeGreaterThanOrEqual(1 - CRASH.drive.power);
        d = hurt(d, { ...blow, strength: kmh / 3.6 });
        sum += kmh;
      }
      expect(sum, `${kmh}`).toBeGreaterThanOrEqual(200);
    }
  });
});

describe('what gives way', () => {
  it('a fence stands below its speed and breaks above it, with a gap and a price in speed', () => {
    const slowly = field({ boxes: [fence('jaeger', 96)] });
    slowly.push(2.6);
    slowly.run(3);
    expect(slowly.gaps).toEqual([]);
    expect(slowly.z()).toBeGreaterThan(97);
    expect(slowly.blows[0]?.what, 'it did reach it').toBe('wood');
    const box = fence('jaeger');
    const fast = field({ boxes: [box] });
    fast.push(14);
    fast.run(1.5);
    expect(fast.gaps).toEqual(['jaeger']);
    expect(fast.z()).toBeLessThan(86);
    expect(fast.blows[0]).toMatchObject({ what: 'wood', zone: 'front' });
    expect(box.left!.length, 'the rest still stands').toBeGreaterThan(0);
    const free = field();
    free.push(14);
    free.run(1.5);
    expect(fast.speed()).toBeLessThan(free.speed() - 0.4);
  });
  it('the gap is still there when the tile comes back', () => {
    const box = fence('chain');
    const f = field({ boxes: [box] });
    f.push(14);
    f.run(1.5);
    const again = field({ boxes: [box] });
    again.push(4);
    again.run(3.5, 0.2);
    expect(again.z()).toBeLessThan(86);
    expect(again.gaps).toEqual([]);
  });
  it('cycle barriers, lift gates and garden gates stand when nudged and give way in a crash; one post takes the whole gate along', () => {
    // the car comes at x = 0: at the middle of a hoop, a lift gate, and the left post of a wide gate
    for (const [t, x, w, boxes] of [['hoop', 0, 1.5, 1], ['lift', 0, 1, 1], ['gate', 0.6, 1.2, 2], ['gate_wide', 1.5, 3, 2]] as const) {
      const made = () => planBarriers({ runs: [], pieces: [{ t, from: 'map', why: 'test', x, z: 96, u: [1, 0], w }] }, () => 0).boxes;
      expect(made(), t).toHaveLength(boxes);
      const slowly = field({ boxes: made() });
      slowly.push(2.4);
      slowly.run(3);
      expect(slowly.gaps, t).toEqual([]);
      expect(slowly.z(), `${t} holds a slow car`).toBeGreaterThan(97);
      const standing = made();
      const fast = field({ boxes: standing });
      fast.push(12);
      fast.run(1.5);
      expect(fast.z(), `${t} lets a fast one through`).toBeLessThan(90);
      expect(standing.map((b) => b.left), `${t}: nothing of it is left`).toEqual(standing.map(() => []));
    }
  });
  it('guard rails, walls and trees never give way', () => {
    for (const sort of ['guard', 'guard2', 'brick', 'concrete', 'noise', 'tube']) {
      const f = field({ boxes: [fence(sort)] });
      f.push(30);
      f.run(2);
      expect(f.gaps, sort).toEqual([]);
      expect(f.z(), sort).toBeGreaterThan(88);
      expect(f.blows[0]?.band, sort).toBe('heavy');
    }
    const tree = field({ posts: [{ x: 0, z: 88, y0: -0.5, y1: 4, radius: 0.25 }] });
    tree.push(30);
    tree.run(2);
    expect(tree.z()).toBeGreaterThan(88);
    expect(tree.blows[0]).toMatchObject({ what: 'tree', band: 'heavy' });
  });
  it('a young tree snaps at speed and costs some of it, holds a slow car, and one of a wood falls for each that is hit', () => {
    const sapling = (young: number, x = 0): PostCollision => ({ x, z: 88, y0: -0.5, y1: 4, radius: 0.2, young });
    for (const h of [4, 9]) {
      const f = field({ posts: [sapling(h), sapling(h, 4)] });
      f.push(14);
      f.run(2);
      expect(f.gaps, 'the one beside the way stands').toEqual([`tree ${h}`]);
      expect(f.z()).toBeLessThan(80);
      expect(f.blows[0]?.what).toBe('tree');
      const slowly = field({ posts: [{ ...sapling(h), z: 96 }] });
      slowly.push(snapsAt(h).speed * 0.6);
      slowly.run(2);
      expect(slowly.gaps).toEqual([]);
      expect(slowly.z()).toBeGreaterThan(96);
    }
    expect(snapsAt(9).speed).toBeGreaterThan(snapsAt(4).speed);
  });
  it('bollards, signs, bins and light fences give way at 15 km/h without stopping the car', () => {
    const small = (model: string, mass: number, breakSpeed: number): ObjectCollision => ({ ...lamp, id: model, model, z: 95, mass, breakSpeed, shape: { kind: 'cylinder', radius: 0.05, height: 1 } });
    for (const o of [small('bollard-steel', 18, 9), { ...small('sign-parking', 14, 5), light: true as const }, small('bin-city', 45, 5), small('parking-meter', 70, 9)]) {
      const f = field({ objects: [o] });
      f.push(4.2);
      f.run(2, 0.5);
      expect(f.knocks.state().fallen, o.model).toEqual([o.id]);
      expect(f.z(), o.model).toBeLessThan(94);
      expect(f.speed(), o.model).toBeGreaterThan(2);
    }
    for (const sort of ['picket', 'chain', 'weld']) {
      const f = field({ boxes: [fence(sort, 95)] });
      f.push(4.6);
      f.run(2, 0.5);
      expect(f.gaps, sort).toEqual([sort]);
      expect(f.z(), sort).toBeLessThan(94);
    }
    const block = field({ objects: [{ ...small('litfass', 1500, 0), knock: 'solid' }] });
    block.push(12);
    block.run(2);
    expect(block.knocks.state().fallen).toEqual([]);
    expect(block.z()).toBeGreaterThan(95);
  });
  it('a lamp falls only at its speed', () => {
    const slowly = field({ objects: [{ ...lamp, z: 96 }] });
    slowly.push(8);
    slowly.run(2);
    expect(slowly.knocks.state().fallen).toEqual([]);
    expect(slowly.blows[0]?.what).toBe('lamp');
    const fast = field({ objects: [lamp] });
    fast.push(17);
    fast.run(2);
    expect(fast.knocks.state().fallen).toEqual(['l']);
    expect(fast.blows[0]?.what).toBe('lamp');
  });
  it('a parked car is pushed off and stays on the ground', () => {
    const parked: ObjectCollision = { id: 'p', model: 'car_hatch_a', x: 0, y: 0, z: 88, rotation: 0, shape: { kind: 'box', half: [0.9, 0.67, 2], centre: [0, 0.85, 0] }, knock: 'solid', mass: 1200 };
    const f = field({ objects: [parked] });
    f.push(12);
    f.run(3);
    expect(f.knocks.state().fallen).toEqual(['p']);
    expect(f.blows[0]).toMatchObject({ what: 'car', zone: 'front' });
    let y = NaN;
    f.physics.world.forEachRigidBody((b) => {
      if (b.isDynamic() && b.handle !== f.car.body.handle) y = b.translation().y;
    });
    expect(Math.abs(y)).toBeLessThan(0.06);
  });
  it('a car in traffic is pushed off its way, dented where it was hit, hoots, and goes with the traffic', () => {
    const f = field();
    const kind = { id: 'car_hatch_a', length: 4.06, width: 1.81, height: 1.52, back: 0 };
    const make = (length: number, x: number) => ({ id: x, kind: { ...kind, length }, x, y: 0, z: 90, heading: Math.PI / 2, v: 0, loose: false, hidden: false, shock: 1, colour: '#ffffff', body() { return { x: this.x, z: this.z, heading: this.heading, halfLength: this.kind.length / 2, halfWidth: 0.9, speed: 0 }; }, boxes() { return [{ ...this.body(), y: 0, height: 1.52, solid: true }]; } });
    const [other, bus] = [make(4.06, 0), make(12, 1)];
    const sim = { vehicles: [bus] as unknown[] };
    const solids = (physics: Physics): TrafficBodies => {
      const b = new TrafficBodies(physics);
      b.update(sim as unknown as TrafficSim, { x: 0, z: 100 }, null, FIXED_DT);
      return b;
    };
    const bodies = solids(f.physics);
    const heard: string[] = [];
    const noted: string[] = [];
    const pushed = new PushedCars({
      scene: new THREE.Scene(), models: { vehicleLevels: async () => null }, world: { dressing: null, roadLiftAt: () => 0 }, dents: new Dents(), knocks: f.knocks,
      traffic: () => ({ sim, bodies }), note: (what: string) => noted.push(what), sound: (id: string) => heard.push(id),
    } as unknown as ConstructorParameters<typeof PushedCars>[0]);
    f.push(12);
    for (let i = 0; i < 60; i++) {
      pushed.before(f.car);
      if (f.z() < 97) break;
      f.run(FIXED_DT);
    }
    expect(bus.loose, 'nobody pushes a bus').toBe(false);
    const g = field();
    sim.vehicles = [other];
    const hers = solids(g.physics);
    const drop = vi.spyOn(hers, 'drop');
    const two = new PushedCars({ ...(pushed as unknown as { c: object }).c, knocks: g.knocks, traffic: () => ({ sim, bodies: hers }) } as unknown as ConstructorParameters<typeof PushedCars>[0]);
    g.push(12);
    for (let i = 0; i < 120; i++) {
      two.before(g.car);
      g.run(FIXED_DT);
    }
    expect(other.loose).toBe(true);
    expect(drop).toHaveBeenCalledWith(other);
    expect(noted).toEqual(['car']);
    const [item] = [...two.list.values()];
    // it stands across the way and faces west, so its left side looks south, to the player
    expect(item!.damage).toMatchObject({ front: 0, rear: 0, right: 0 });
    expect(item!.damage!.left).toBeGreaterThan(2);
    let z = 0;
    g.physics.world.forEachRigidBody((b) => b.isDynamic() && b.handle !== g.car.body.handle && (z = b.translation().z));
    expect(z).toBeLessThan(89);
    expect(two.moved(item!.id, { position: { x: 1, y: 0, z: 85 }, rotation: { x: 0, y: 0, z: 0, w: 1 } })).toBe(true);
    expect([other.x, other.z]).toEqual([1, 85]);
    two.update(2, { x: 0, z: 90 });
    expect(heard, "a hatchback's own horn").toEqual(['horn_twin']);
    sim.vehicles = [];
    two.update(0.1, { x: 0, z: 90 });
    expect(two.list.size).toBe(0);
  });
  it('a gap is made of whole panels', () => {
    const g = cutGap(fence('rail'), 0.4, 88, 2.4);
    expect([g.ax, g.bx]).toEqual([-1, 3]);
    expect(g.rest.map((r) => [r.x, r.hx])).toEqual([[-3, 2], [4, 1]]);
    expect(cutGap({ ...fence('hedge'), step: undefined }, 0, 88, 2).rest).toEqual([]);
  });
});

describe('the picture', () => {
  const box = { min: { x: -0.9, y: 0.1, z: -2.15 }, max: { x: 0.9, y: 1.5, z: 2.15 } };
  it('dents go inwards on the hit side only, never deeper than the limit', () => {
    const d = damage({ front: 100 });
    const front = pushOf(0.2, 0.5, -2.15, box, d);
    expect(front.dz).toBeGreaterThan(0.05);
    expect(front.dz).toBeLessThan(0.4);
    const rear = pushOf(0.2, 0.5, 2.1, box, d);
    expect([rear.dx, rear.dy, rear.dz]).toEqual([0, 0, 0]);
    expect(pushOf(0, 1.5, -2.1, box, d).dz, 'the roof stays').toBe(0);
  });
  it('a repaired model has its own shapes back', () => {
    const body = new THREE.Group();
    const shape = new THREE.BoxGeometry(1.8, 1.4, 4.3, 6, 6, 12).translate(0, 0.8, 0);
    const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ name: 'paint' }));
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.6, 4, 4).rotateY(Math.PI).translate(0, 1.2, -2.16), new THREE.MeshStandardMaterial({ name: 'glass' }));
    body.add(mesh, pane);
    const dents = new Dents();
    dents.show(body, null);
    expect(mesh.geometry).toBe(shape);
    dents.show(body, damage({ front: 60 }));
    expect(mesh.geometry).not.toBe(shape);
    for (const v of mesh.geometry.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
    expect(body.getObjectByName('cracks')!.children.length).toBe(1);
    dents.show(body, null);
    expect(mesh.geometry).toBe(shape);
    expect(body.getObjectByName('cracks')!.children.length).toBe(0);
  });
  it('no glass, no cracks', () => expect(crackLines([], new THREE.Vector3(0, 0, -1))).toEqual([]));
});

describe('for the racing mode', () => {
  function garage() {
    const f = field();
    const second = new Car(f.physics, () => 0, 30, 100, 0);
    const list = [{ id: 'auto-1', kind: 'estate', car: f.car }, { id: 'own-suv_turbo', kind: 'estate', car: second }];
    return { ...f, second, list, wear: new Wear(() => list, () => true, new Stored()) };
  }
  it('health is 1 for a sound vehicle and falls to 0 exactly when the engine dies', () => {
    const { wear, car } = garage();
    expect([wear.health('auto-1'), wear.health('own-nothing')]).toEqual([1, 1]);
    for (let k = 0; k <= 100; k++) {
      car.damage = damage({ front: k });
      expect(wear.health('auto-1')).toBeCloseTo(1 - k / 100);
      expect(wear.health('auto-1') === 0).toBe(isDead(car.damage));
    }
  });
  it('restore makes any vehicle whole, not only the driven one, and only that one', () => {
    const { wear, car, second } = garage();
    car.damage = damage({ front: 100, left: 30 });
    second.damage = damage({ rear: 100, right: 100 });
    expect(wear.restore('own-suv_turbo')).toBe(true);
    expect([wear.health('own-suv_turbo'), stageOf(second.damage), wear.health('auto-1')]).toEqual([1, 0, 0]);
    expect(wear.restore('own-nothing')).toBe(false);
  });
  it('a knock from a driven body costs at most 0.3 on any side, then nothing for 0.6 s', () => {
    for (const zone of ZONES) {
      const { wear, list } = garage();
      const blow = { zone, strength: 80, what: 'car', driven: true } as const;
      wear.take(list[0]!, blow);
      const once = wear.health('auto-1');
      expect(once, zone).toBeGreaterThanOrEqual(0.7);
      expect(once).toBeLessThan(1);
      wear.step(0.5);
      wear.take(list[0]!, blow);
      wear.take(list[0]!, { ...blow, what: 'house', driven: false });
      expect(wear.health('auto-1'), 'spared, whatever comes').toBe(once);
      wear.take(list[1]!, blow);
      expect(wear.health('own-suv_turbo'), 'the other one is not').toBeLessThan(1);
      wear.step(0.11);
      wear.take(list[0]!, blow);
      expect(wear.health('auto-1')).toBeLessThan(once);
      expect(wear.health('auto-1')).toBeGreaterThanOrEqual(once - 0.3 - 1e-9);
    }
  });
  it('a rival moved with moveBox is felt as driven, a wall is not; pushed into a wall it still counts as his', () => {
    const f = field();
    const body = createBody(f.physics);
    for (let i = 0; i < 90; i++) {
      body.moveBox('rival', { x: 0, y: 0.8, z: 112 - i * 0.4, heading: 0, hx: 0.9, hy: 0.6, hz: 2.1 }, FIXED_DT);
      f.run(FIXED_DT);
    }
    expect(f.blows[0]).toMatchObject({ what: 'car', driven: true, zone: 'rear' });
    const w = field({ boxes: [fence('brick', 96)] });
    w.push(12);
    w.run(2);
    expect(w.blows[0]).toMatchObject({ what: 'wall', driven: false });
  });
  it('without `repair` there is nothing to repair here, without `trouble` nothing happens for broken things', () => {
    setSwitch('crash', true);
    const events = createEvents();
    const wallet = new Wallet();
    wallet.add('money', 100000);
    const content = loadContent();
    const place = content.place('lackiererei');
    const player = { mode: 'car', getSpeed: () => 0, getPosition: () => ({ x: place.x, y: 0, z: place.z }), vehicleDamage: () => damage({ front: 100, rear: 60 }) } as unknown as PlayerApi;
    const deed = vi.fn();
    events.on('deed.done', deed);
    let police: PursuitApi | null = null;
    const claims = createClaims({ events, content, player, wallet, money: () => {}, commit: () => {}, police: () => police })!;
    expect(claims.bagRows().length).toBe(2);
    Object.assign(options, { repair: false, trouble: false }); // as createCrash does, after the game was made
    expect([claims.bagRows(), claims.action('E'), claims.price()]).toEqual([[], null, 0]);
    const hit = (): void => events.emit('vehicle.crash', { vehicle: 'auto-1', driven: false, band: 'heavy', street: true, strength: 9, what: 'sign', zone: 'front', x: 0, z: 0 });
    hit();
    police = { seen: () => true } as PursuitApi;
    hit();
    expect([wallet.get('aerger'), wallet.get('money'), deed.mock.calls.length]).toEqual([0, 100000, 0]);
  });
  it('the whole of it: event with id and kind, health and restore through createCrash', () => {
    setSwitch('crash', true);
    vi.stubGlobal('document', fakeDocument());
    const f = field({ boxes: [fence('brick', 96)] });
    const events = createEvents();
    const heard: GameEvents['vehicle.crash'][] = [];
    events.on('vehicle.crash', (e) => heard.push(e));
    const saved = vi.fn();
    const player = { physics: f.physics, car: f.car, watcher: null as Watcher | null, input: { shake: vi.fn() }, stored: new Stored(), cars: () => [{ id: 'auto-1', kind: 'estate', car: f.car }], vehicleDamage: () => f.car.damage, mendVehicle: saved };
    const root = { querySelector: () => null, append: vi.fn() };
    const crash = createCrash({ scene: new THREE.Scene(), root, events, player, world: {}, traffic: () => null, sounds: null, options: { repair: false } } as unknown as Parameters<typeof createCrash>[0])!;
    vi.unstubAllGlobals();
    expect(options).toEqual({ repair: false, trouble: true, scale: 1, limp: false });
    f.push(14);
    for (let i = 0; i < 60; i++) {
      player.watcher!.before(f.car, true);
      f.physics.step();
      player.watcher!.after(f.car);
    }
    expect(heard[0]).toMatchObject({ vehicle: 'auto-1', what: 'wall', driven: false, zone: 'front' });
    expect(crash.health('auto-1')).toBeLessThan(1);
    expect(crash.restore('auto-1')).toBe(true);
    expect(crash.health('auto-1')).toBe(1);
    expect(saved).toHaveBeenCalled();
  });
});

describe('gentler: `scale` and `limp`', () => {
  function driven(d: Damage | null = null) {
    const car = { damage: d, body: { mass: () => 1200 } } as unknown as Car;
    const own = { id: 'auto-1', kind: 'estate', car };
    const wear = new Wear(() => [own], (kind) => kind !== 'bicycle', new Stored());
    const hit = (kmh: number, more: Partial<Parameters<Wear['take']>[1]> = {}, kind = 'estate'): number => {
      wear.take({ ...own, kind }, { zone: 'front', what: 'wall', strength: kmh / 3.6, speed: kmh / 3.6, ...more });
      return Math.round(100 * (1 - wear.health('auto-1')));
    };
    return { car, wear, hit };
  }
  it('0.5 halves the table and the scratches, 1 changes nothing', () => {
    expect([30, 50, 80, 120, 200].map((v) => driven().hit(v))).toEqual([7, 15, 30, 55, 58]);
    options.scale = 0.5;
    const half = [30, 50, 80, 120, 200].map((v) => driven().hit(v));
    [3.5, 7.5, 15, 27.5, 29].forEach((p, i) => expect(Math.abs(half[i]! - p), `${i}`).toBeLessThanOrEqual(1));
    const many = driven();
    for (let i = 0; i < 4; i++) many.hit(4);
    expect(many.car.damage!.front).toBeCloseTo(2);
    expect(hurt(null, { ...blow, strength: 50 / 3.6 }).front, 'cars of the street').toBe(15);
  });
  it('a real wall at 50 km/h through createCrash: half the damage, the same event', () => {
    const run = (o: object): { points: number; strength: number; band: string } => {
      setSwitch('crash', true);
      vi.stubGlobal('document', fakeDocument());
      const f = field({ boxes: [fence('brick', 96)] });
      const events = createEvents();
      const heard: GameEvents['vehicle.crash'][] = [];
      events.on('vehicle.crash', (e) => heard.push(e));
      const player = { physics: f.physics, car: f.car, watcher: null as Watcher | null, input: { shake: vi.fn() }, stored: new Stored(), cars: () => [{ id: 'auto-1', kind: 'estate', car: f.car }] };
      const crash = createCrash({ scene: new THREE.Scene(), root: { querySelector: () => null, append: vi.fn() }, events, player, world: {}, traffic: () => null, sounds: null, options: o } as unknown as Parameters<typeof createCrash>[0])!;
      vi.unstubAllGlobals();
      f.push(50 / 3.6);
      for (let i = 0; i < 60; i++) {
        player.watcher!.before(f.car, true);
        f.physics.step();
        player.watcher!.after(f.car);
      }
      return { points: 100 * (1 - crash.health('auto-1')), strength: heard[0]!.strength, band: heard[0]!.band };
    };
    const [full, half] = [run({}), run({ scale: 0.5 })];
    expect(full.points).toBeGreaterThanOrEqual(13);
    expect(full.points).toBeLessThanOrEqual(17);
    expect(half.points).toBeGreaterThanOrEqual(6);
    expect(half.points).toBeLessThanOrEqual(9);
    expect([half.strength, half.band]).toEqual([full.strength, full.band]);
  });
  it('limp: a crash on the move stops at 5 %, on every side; without it the engine dies', () => {
    for (const zone of ZONES) {
      const start = damage({ front: 70, left: 20 });
      const off = driven(start);
      if (zone === 'front') expect(off.hit(150, { zone })).toBe(100);
      options.limp = true;
      const on = driven(damage({ front: 80, left: 20 }));
      for (let i = 0; i < 3; i++) {
        on.hit(150, { zone });
        on.wear.step(0.4);
      }
      const h = on.wear.health('auto-1');
      expect(h, zone).toBeGreaterThanOrEqual(0.05);
      expect(h, zone).toBeLessThanOrEqual(0.06);
      expect([isDead(on.car.damage), stageOf(on.car.damage)]).toEqual([false, LAST_STAGE - 1]);
      options.limp = false;
    }
  });
  it('limp: the next heavy blow kills, from any side and whatever the scale; scrapes do not', () => {
    options.limp = true;
    options.scale = 0.1;
    for (const zone of ZONES) {
      const g = driven(damage({ front: 1, rear: 100, left: 60 })); // 91
      options.scale = 1;
      g.hit(100);
      options.scale = 0.1;
      expect(isDead(g.car.damage)).toBe(false);
      g.wear.step(1.6);
      for (let i = 0; i < 50; i++) g.hit(12, { zone });
      expect(isDead(g.car.damage), 'scrapes').toBe(false);
      g.hit(35, { zone });
      expect(g.wear.health('auto-1'), zone).toBe(0);
    }
  });
  it('limp: no floor for one that hardly moves; nothing gets better; pedals never die', () => {
    options.limp = true;
    expect(driven(damage({ front: 80 })).hit(120, { speed: 1 })).toBe(100);
    const worse = driven(damage({ front: 98 }));
    expect(worse.hit(12)).toBe(98);
    const pedals = driven(damage({ front: 94 }));
    pedals.hit(120, {}, 'bicycle');
    pedals.wear.step(2);
    pedals.hit(120, {}, 'bicycle');
    expect(isDead(pedals.car.damage)).toBe(false);
  });
  it('limp: at the floor it pulls weakly, brakes and steers', () => {
    const [go, d] = [{ throttle: 1, steer: 0, handbrake: false }, damage({ front: 95 })];
    const pulls = limped(worn(go, d, 10), d, 10).throttle;
    expect(pulls).toBeGreaterThan(0.2);
    expect(pulls).toBeLessThan(0.5);
    const stop = worn({ ...go, throttle: -1 }, d, 10);
    expect(limped(stop, d, 10)).toBe(stop);
    expect(limped(go, damage({ front: 80 }), 10)).toBe(go);
  });
});

describe('spared while a race runs', () => {
  function race(o: object = {}) {
    setSwitch('crash', true);
    vi.stubGlobal('document', fakeDocument());
    const f = field({ boxes: [fence('brick', 96)] });
    const events = createEvents();
    const heard: GameEvents['vehicle.crash'][] = [];
    events.on('vehicle.crash', (e) => heard.push(e));
    const second = new Car(f.physics, () => 0, 30, 100, 0);
    const list = [{ id: 'auto-1', kind: 'estate', car: f.car }, { id: 'own-2', kind: 'estate', car: second }];
    const player = { physics: f.physics, car: f.car, watcher: null as Watcher | null, input: { shake: vi.fn() }, stored: new Stored(), cars: () => list };
    const crash = createCrash({ scene: new THREE.Scene(), root: { querySelector: () => null, append: vi.fn() }, events, player, world: {}, traffic: () => null, sounds: null, options: o } as unknown as Parameters<typeof createCrash>[0])!;
    vi.unstubAllGlobals();
    /** Head-on into the wall; health afterwards. */
    const ram = (kmh: number): number => {
      f.car.placeUpright(0, 100, 0);
      for (let i = 0; i < 90; i++) {
        if (i === 40) f.push(kmh / 3.6);
        player.watcher!.before(f.car, true);
        f.physics.step();
        player.watcher!.after(f.car);
      }
      return crash.health('auto-1');
    };
    const go = { throttle: 1, steer: 0.2, handbrake: false };
    return { ...f, crash, heard, second, ram, go, watcher: player.watcher! };
  }
  it('off by default and off again: as today; switching twice is the same as once', () => {
    const g = race();
    expect(g.crash.spared()).toBe(false);
    g.car.damage = damage({ front: 90 });
    const today = worn(g.go, g.car.damage, g.car.forwardSpeed());
    expect(g.watcher.controls(g.car, g.go)).toEqual(today);
    g.crash.setSpared(true);
    g.crash.setSpared(true);
    expect(g.crash.spared()).toBe(true);
    expect(g.watcher.controls(g.car, g.go), 'at 10 % health').toBe(g.go);
    expect(g.watcher.controls(g.car, { ...g.go, throttle: -1 }).throttle).toBe(-1);
    g.second.damage = damage({ front: 100 });
    expect([g.watcher.controls(g.second, g.go), g.watcher.dead(g.second)], 'another vehicle, dead before').toEqual([g.go, false]);
    g.crash.setSpared(false);
    g.crash.setSpared(false);
    expect(g.watcher.controls(g.car, g.go)).toEqual(today);
    expect(g.watcher.dead(g.second)).toBe(true);
  });
  it('ten hard blows: each is an event, points fall to the floor and no further, the engine lives; afterwards it is a wreck that drives', () => {
    for (const limp of [false, true]) {
      const g = race({ limp });
      g.crash.setSpared(true);
      let before = 1;
      for (let i = 0; i < 10; i++) {
        const h = g.ram(80);
        if (i < 3) expect(h).toBeLessThan(before);
        expect(h).toBeLessThanOrEqual(before);
        expect(h).toBeGreaterThanOrEqual(0.05);
        expect(g.watcher.dead(g.car)).toBe(false);
        before = h;
      }
      expect(before).toBeLessThanOrEqual(0.06);
      expect(g.heard.length).toBeGreaterThanOrEqual(10);
      g.crash.setSpared(false);
      expect([g.watcher.dead(g.car), g.crash.health('auto-1')]).toEqual([false, before]);
      const pulls = g.watcher.controls(g.car, g.go).throttle;
      expect(pulls).toBeGreaterThan(0);
      expect(pulls).toBeLessThan(limp ? 0.5 : 0.8);
      g.ram(80);
      expect(g.watcher.dead(g.car), 'the next hard one kills again').toBe(true);
    }
  });
  it('a blow from a rival at a standstill does not get it below the floor either', () => {
    const car = { damage: damage({ front: 90 }), body: { mass: () => 1200 } } as unknown as Car;
    const own = { id: 'a', kind: 'estate', car };
    const wear = new Wear(() => [own], () => true, new Stored());
    wear.floor = true;
    for (const zone of ZONES) {
      wear.take(own, { zone, strength: 40, what: 'car', driven: true, speed: 0 });
      wear.step(1);
    }
    expect(wear.health('a')).toBeGreaterThanOrEqual(0.05);
  });
});

describe('by id, also when put away', () => {
  const memory = new Map<string, string>();
  const store = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) };
  const spot = { x: 20, z: 100, heading: 0 };
  /** The real player, with everything that needs a page or a picture left out; `load` = the game is opened again. */
  function open(fresh: boolean) {
    const physics = new Physics();
    physics.addTile({ id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects: [] });
    const view = (): ReturnType<typeof drawn> => drawn({ body: new THREE.Group() });
    const player = Object.assign(Object.create(Player.prototype) as object, {
      mode: 'foot', physics, scene: new THREE.Scene(), events: createEvents(), save: new SaveService(store), content: loadContent(), groundAt: () => 0, secure: () => {}, models: { vehicle: view },
      bounds: { x0: -250, x1: 250, z0: -250, z1: 250 }, stored: new Stored(), fleet: new Fleet(() => 0), carCount: 0, carId: 'auto-1', profile: PROFILES['estate'], carView: view(), carViews: new Map(),
      walker: null, car: null, watcher: null, mover: null, water: null, tumble: null, newAir: () => null, cam: {}, walkerView: view().root, walkerTrail: [], carTrail: [], saveTimer: 0, steps: 0, airTop: null, lastRecoveries: 0, lastCarVel: { x: 0, y: 0, z: 0 },
      input: { controls: () => ({ forward: 0, right: 0 }), shake: () => {} }, render: () => {}, wet: new InTheWater({ water: () => new Water([]), groundAt: () => 0, bounds: () => ({ x0: -250, x1: 250, z0: -250, z1: 250 }) } as unknown as WaterWorld),
    }) as unknown as Player;
    player.spawn(fresh);
    return { player, wear: new Wear(() => player.cars(), () => true, player.stored), save: () => player.mendVehicle(player.vehicleDamage()), car: (id: string) => player.cars().find((c) => c.id === id)?.car };
  }
  const wreck = damage({ front: 100, rear: 100 });
  it('restore, then spawn: sound', () => {
    let g = open(true);
    g.player.addCar('hatch', spot, 'own-hatch');
    g.car('own-hatch')!.damage = wreck;
    g.player.removeCar('own-hatch');
    g.save();
    g = open(false);
    expect([g.car('own-hatch'), g.wear.health('own-hatch')]).toEqual([undefined, 0]);
    expect(g.wear.restore('own-hatch')).toBe(true);
    expect(g.wear.health('own-hatch')).toBe(1);
    g.save();
    g = open(false);
    expect(g.wear.restore('own-hatch'), 'still known').toBe(true);
    g.player.addCar('hatch', spot, 'own-hatch');
    expect(g.car('own-hatch')!.damage).toBeNull();
  });
  it('damage, store, then spawn: damaged; and so it stays when saved in the world', () => {
    let g = open(true);
    g.player.addCar('hatch', spot, 'own-hatch');
    g.car('own-hatch')!.damage = damage({ left: 60 });
    g.player.removeCar('own-hatch');
    g.save();
    g = open(false);
    expect(g.wear.health('own-hatch')).toBeCloseTo(0.7);
    g.player.addCar('hatch', spot, 'own-hatch');
    expect(g.car('own-hatch')!.damage).toEqual(damage({ left: 60 }));
    g.save();
    g = open(false);
    expect(g.car('own-hatch')!.damage).toEqual(damage({ left: 60 }));
  });
  it('the driven one fetched under its own id: as it was, or sound after restore', () => {
    let g = open(true);
    g.player.car!.damage = wreck;
    g.player.swapCar('estate', spot);
    expect(g.wear.health('auto-1')).toBe(0);
    g = open(false);
    expect(g.wear.health('auto-1')).toBe(0);
    g.wear.restore('auto-1');
    g.player.swapCar('estate', spot);
    expect(g.wear.health('auto-1')).toBe(1);
  });
  it('an id nobody ever had reads 1 and has nothing to restore; a new game knows none', () => {
    let g = open(true);
    expect([g.wear.health('own-van'), g.wear.restore('own-van')]).toEqual([1, false]);
    g.player.addCar('hatch', spot, 'own-hatch');
    g.player.removeCar('own-hatch');
    g.save();
    g = open(false);
    expect(g.wear.restore('own-hatch')).toBe(true);
    g = open(true);
    expect(g.wear.restore('own-hatch')).toBe(false);
  });
  it('vehicles without a name of their own leave nothing behind', () => {
    const g = open(true);
    const id = g.player.addCar('hatch', spot);
    g.car(id)!.damage = wreck;
    g.player.removeCar(id);
    expect([g.wear.health(id), g.wear.restore(id)]).toEqual([1, false]);
  });
});

/** Just enough of a page for the sign and the smoke. */
function fakeDocument() {
  const pen = { createRadialGradient: () => ({ addColorStop: () => {} }), fillRect: () => {} };
  return { createElement: () => ({ style: {}, setAttribute: () => {}, append: () => {}, getContext: () => pen }) };
}

describe('switched off', () => {
  it('is off by default, makes nothing, and a saved wreck drives like new', () => {
    expect(isOn('crash')).toBe(false);
    const player = { watcher: null };
    expect(createCrash({ player } as unknown as Parameters<typeof createCrash>[0])).toBeNull();
    expect(player.watcher).toBeNull();
    expect(createClaims({ events: { on: vi.fn() } } as unknown as Parameters<typeof createClaims>[0])).toBeNull();
    const [a, b] = [field(), field()];
    b.car.damage = damage({ front: 100, rear: 100 });
    a.run(3, 1);
    b.run(3, 1);
    expect(b.speed()).toBe(a.speed());
  });
  it('without the hooks nothing heavy falls and fences stand', () => {
    const physics = new Physics();
    physics.addTile({ id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects: [lamp] });
    physics.addObjects('t', [], [fence('jaeger', 80)]);
    const knocks = new Knocks(physics, () => {});
    physics.onStep = knocks;
    const car = new Car(physics, () => 0, 0, 100, 0);
    car.body.setLinvel({ x: 0, y: 0, z: -25 }, true);
    for (let i = 0; i < 180; i++) {
      car.fixedUpdate({ throttle: 1, steer: 0, handbrake: false }, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
    }
    expect(knocks.state().fallen).toEqual([]);
    expect(car.body.translation().z).toBeGreaterThan(80);
  });
});
