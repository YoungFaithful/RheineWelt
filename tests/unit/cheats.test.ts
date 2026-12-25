// Cheats without the browser: words, button combinations, free spots for vehicles on the real terrain.
import { beforeAll, describe, expect, it } from 'vitest';
import { ComboReader, DISTURBING, MEANT, PATIENCE, WordReader, type Code } from '../../src/cheats/codes';
import { FLIGHT, Flight, type FlightWish } from '../../src/cheats/flight';
import { standHeight, standSpot, vehicleFits, vehicleSpot, type Land } from '../../src/cheats/spots';
import { readFileSync } from 'node:fs';
import { nextWeather } from '../../src/cheats/weather';
import { VEHICLE_CODES, roomOf, vehicleKinds } from '../../src/cheats/vehicles';
import { PAD_BUTTONS, type PadButton } from '../../src/core/controller';
import { Car, yawQuat } from '../../src/player/car';
import { FIXED_DT, G_BUILDING, Physics, RAPIER, initPhysics } from '../../src/player/physics';
import { PROFILES } from '../../src/player/profiles';
import { Walker } from '../../src/player/walker';
import { loadWorld } from './helpers';

// the other cheats need the browser: read their words where they are written
const source = readFileSync(new URL('../../src/cheats/extras.ts', import.meta.url), 'utf8');
const WORDS = [...source.matchAll(/word: '([^']+)'/g)].map((m) => m[1]!).concat(Object.values(VEHICLE_CODES).map((v) => v.word));
const COMBOS = [...source.matchAll(/pad: (\[[^\]]+\])/g)].map((m) => (JSON.parse(m[1]!.replaceAll("'", '"')) as string[]).join(' ')).concat(Object.values(VEHICLE_CODES).map((v) => v.pad.join(' ')));

const CODES: Code[] = [
  { id: 'fly', word: 'hochhaus', pad: ['up', 'up', 'triangle'] },
  { id: 'speed', word: 'zackzack', pad: ['right', 'up', 'circle'] },
  { id: 'jump', word: 'huschhusch' },
];
const type = (r: WordReader, text: string, at = 0, step = 0.2) => [...text].map((c, i) => r.key(c, at + i * step));

describe('typed words', () => {
  it('hits on the last letter, in capitals too, and after other letters', () => {
    const r = new WordReader(() => CODES);
    expect(type(r, 'hochhaus').at(-1)!.hit).toBe('fly');
    expect(type(r, 'wasdHOCHHAUS', 100).at(-1)!.hit).toBe('fly');
    expect(type(r, 'zackzackzack', 200).filter((k) => k.hit)).toHaveLength(1);
    expect(type(r, 'huschhuschhusch', 300).filter((k) => k.hit)).toHaveLength(1);
    expect(type(r, 'hhochhaus', 400).at(-1)!.hit).toBe('fly');
  });

  it('forgets after a pause and after another key', () => {
    const r = new WordReader(() => CODES);
    type(r, 'hochh');
    expect(type(r, 'aus', 5 * PATIENCE).at(-1)!.hit).toBeNull();
    type(r, 'hochh', 100);
    r.key(' ', 101);
    expect(type(r, 'aus', 101.1).at(-1)!.hit).toBeNull();
  });

  it('keeps keys from the game only once a word is clearly meant', () => {
    const r = new WordReader(() => CODES);
    expect(type(r, 'hochhaus').map((k) => k.take)).toEqual([false, false, true, true, true, true, true, true]);
    expect(type(r, 'wasdwasdewasd', 50).some((k) => k.take)).toBe(false);
  });

  it('the words of the game: unique, none inside another, harmless first letters, not typed by walking', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(25);
    for (const w of WORDS) {
      expect(w).toMatch(/^[a-zäöüß]{6,}$/);
      expect(WORDS.filter((o) => o.includes(w)), w).toHaveLength(1);
      expect([...w.slice(0, MEANT - 1)].filter((c) => DISTURBING.includes(c)), w).toEqual([]);
      expect(w.slice(0, MEANT), w).not.toMatch(/^[wasd]+$/);
    }
    expect(new Set(COMBOS).size).toBe(COMBOS.length);
    expect(COMBOS.length).toBe(WORDS.length);
  });
});

describe('button combinations', () => {
  const pad = (...on: PadButton[]) => ({ axes: [0, 0, 0, 0], buttons: PAD_BUTTONS.map((b) => (on.includes(b) ? 1 : 0)) });
  const enter = (r: ComboReader, buttons: PadButton[], hold: PadButton[] = ['L1', 'R1']) => {
    const seen = new Set<PadButton>();
    let hit: string | null = null;
    const read = (...on: PadButton[]) => {
      const got = r.read(pad(...on));
      hit = got.hit ?? hit;
      got.state.buttons.forEach((v, i) => v && seen.add(PAD_BUTTONS[i]!));
    };
    read(...hold);
    for (const b of buttons) {
      read(...hold, b);
      read(...hold, b);
      read(...hold);
    }
    return { hit, seen: [...seen], read };
  };

  it('hits with L1 and R1 held, and the game sees none of it', () => {
    const r = new ComboReader(() => CODES);
    expect(enter(r, ['up', 'up', 'triangle'])).toMatchObject({ hit: 'fly', seen: [] });
    expect(enter(r, ['up', 'up', 'triangle']).hit, 'and again').toBe('fly');
    expect(enter(r, ['up', 'up', 'circle']).hit).toBeNull();
  });

  it('leaves everything alone without both shoulder buttons', () => {
    const r = new ComboReader(() => CODES);
    const got = enter(r, ['up', 'up', 'triangle'], ['L1']);
    expect(got.hit).toBeNull();
    expect(got.seen.sort()).toEqual(['L1', 'triangle', 'up']);
  });

  it('a button of a combination still held afterwards stays hidden until it is let go', () => {
    const r = new ComboReader(() => CODES);
    r.read(pad('L1', 'R1'));
    r.read(pad('L1', 'R1', 'triangle'));
    expect(r.read(pad('triangle')).state.buttons.every((b) => b === 0)).toBe(true);
    r.read(pad());
    expect(r.read(pad('triangle')).state.buttons[PAD_BUTTONS.indexOf('triangle')]).toBe(1);
  });
});

it('every kind of vehicle has a word and a combination, and knows how much room it needs', () => {
  expect(Object.keys(VEHICLE_CODES).sort()).toEqual(vehicleKinds().map((k) => k.id).sort());
  const bus = roomOf(vehicleKinds().find((k) => k.id === 'bus')!);
  expect(bus.z + bus.z + bus.behind!).toBeCloseTo(18.4, 0); // both parts
});

// ---------------------------------------------------------------- on the real terrain
const world = loadWorld();
let physics: Physics;
let land: Land;
const bounds = () => world.manifest.bounds;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
  land = { physics, groundAt: world.standAt, bounds, isWater: () => false };
});

const at = (x: number, z: number) => ({ x, y: world.standAt(x, z)!, z });
/** Solid house above this point? Then it is inside one (or under a roof). */
const roofed = (p: { x: number; y: number; z: number }) => physics.castRay(p.x, p.y + 0.5, p.z, 0, 1, 0, 120, G_BUILDING) !== null;

describe('free ground for a vehicle', () => {
  it('on the open square: right in front, looking the same way', () => {
    const s = vehicleSpot(land, at(200, -905), 0)!;
    expect(s.z).toBeLessThan(-905 - 3);
    expect(Math.abs(s.x - 200)).toBeLessThan(3);
    expect(s.heading).toBe(0);
    expect(Math.abs(s.y - world.standAt(s.x, s.z)!)).toBeLessThan(0.05);
  });

  it('facing the wall of the palace from 3 m: beside, never inside', () => {
    // the north face of the palace is at about z −905, x 73..122
    const from = at(98, -921);
    const s = vehicleSpot(land, from, Math.PI)!;
    expect(s).not.toBeNull();
    expect(roofed(s)).toBe(false);
    expect(vehicleFits(land, s.x, s.z, s.y, s.heading)).not.toBeNull();
  });

  it('not on a person, not on another car', () => {
    const from = at(200, -905);
    const free = vehicleSpot(land, from, 0)!;
    const beside = vehicleSpot(land, from, 0, undefined, [{ x: free.x, y: free.y, z: free.z }])!;
    expect(Math.hypot(beside.x - free.x, beside.z - free.z)).toBeGreaterThan(1);
    const car = new Car(physics, world.standAt, free.x, free.z, free.heading);
    physics.step();
    expect(vehicleFits(land, free.x, free.z, free.y, free.heading)).toBeNull();
    const second = vehicleSpot(land, from, 0)!;
    expect(Math.hypot(second.x - free.x, second.z - free.z)).toBeGreaterThan(1.8);
    car.dispose();
    physics.step();
  });

  it('everywhere in the area the spot is clear of houses', () => {
    let found = 0;
    for (let x = 60; x < 1000; x += 90) {
      for (let z = -960; z < 0; z += 90) {
        const from = standSpot(land, x, z);
        const s = from && vehicleSpot(land, from, x);
        if (!s) continue;
        found++;
        const box = physics.boxFits(s.x, s.y + 0.9, s.z, { x: 0.9, y: 0.4, z: 2 }, yawQuat(s.heading));
        // under a bridge is fine as long as the one who asked stands there too; from open ground it is not reached
        expect(box || roofed(s), `${x} ${z}`).toBe(true);
      }
    }
    expect(found).toBeGreaterThan(60);
  });
});

it('the weather goes round, also from an unknown one', () => {
  let now = 'klar';
  const w = { kinds: [{ id: 'klar', name: 'Klar' }, { id: 'regen', name: 'Regen' }], current: () => now, set: (id: string) => void (now = id) };
  expect(nextWeather(w).id).toBe('regen');
  w.set('regen');
  expect(nextWeather(w).id).toBe('klar');
  w.set('nie gehört');
  expect(nextWeather(w).id).toBe('klar');
});

describe('flying', () => {
  const wish: FlightWish = { ahead: 0, right: 0, up: 0, fast: false, view: 0 };
  const start = (x: number, z: number) => {
    Object.assign(wish, { ahead: 0, right: 0, up: 0, fast: false, view: 0 });
    const walker = new Walker(physics, world.standAt, bounds, x, z, 0);
    const out = { walker, over: false, flight: null as unknown as Flight };
    out.flight = new Flight(land, walker, () => wish, () => (out.over = true));
    return out;
  };
  const run = (f: ReturnType<typeof start>, seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds / FIXED_DT && !f.over; i++) {
      f.flight.fixedUpdate(false, FIXED_DT);
      physics.step();
      each?.();
    }
  };
  const down = (f: ReturnType<typeof start>) => {
    f.flight.land();
    run(f, 5);
    expect(f.over).toBe(true);
    const p = f.walker.curr;
    expect(roofed(p), 'open sky').toBe(false);
    expect(standHeight(land, p.x, p.z, p.y), 'free to stand').not.toBeNull();
    return p;
  };

  it('rises, hovers, goes fast and comes down on the spot', () => {
    const f = start(200, -905);
    wish.up = 1;
    run(f, 4);
    wish.up = 0;
    run(f, 2);
    const y = f.walker.curr.y;
    expect(y - at(200, -905).y).toBeGreaterThan(30);
    run(f, 3);
    expect(Math.abs(f.walker.curr.y - y), 'hovers').toBeLessThan(0.1);
    Object.assign(wish, { ahead: 1, fast: true, view: -Math.PI / 2 }); // east
    run(f, 4);
    expect(f.flight.speed()).toBeGreaterThan(FLIGHT.fast * 0.95);
    expect(f.walker.curr.x).toBeGreaterThan(330);
    Object.assign(wish, { ahead: 0 });
    run(f, 3);
    const over = { ...f.walker.curr };
    const p = down(f);
    expect(Math.hypot(p.x - over.x, p.z - over.z)).toBeLessThan(40);
    expect(f.walker.grounded).toBe(true);
  });

  it('walls stop it at full speed, the ground too', () => {
    const f = start(98, -925);
    Object.assign(wish, { ahead: 1, fast: true, view: Math.PI, up: 0 }); // south, into the palace
    run(f, 3);
    expect(f.walker.curr.z, 'still in front of the north face').toBeLessThan(-900);
    Object.assign(wish, { ahead: 0, up: -1 });
    run(f, 3, () => expect(f.walker.curr.y).toBeGreaterThan(world.standAt(f.walker.curr.x, f.walker.curr.z)! - 0.01));
    down(f);
  });

  it('switched off above houses it lands beside them, all over the area', () => {
    let roofs = 0;
    for (let x = 40; x < 1000; x += 48) {
      for (let z = -960; z < 0; z += 160) {
        const f = start(x, z);
        f.walker.curr = { x, y: world.standAt(x, z)! + 60, z };
        const above = physics.castRay(x, f.walker.curr.y, z, 0, -1, 0, 58, G_BUILDING) !== null;
        roofs += above ? 1 : 0;
        const p = down(f);
        if (above) expect(Math.hypot(p.x - x, p.z - z), `${x} ${z}`).toBeGreaterThan(0.2);
      }
    }
    expect(roofs).toBeGreaterThan(3);
  });

  it('somebody parks where it is about to land: down beside him', () => {
    const f = start(200, -905);
    f.walker.curr.y += 30;
    f.flight.land();
    run(f, 0.5);
    const way = physics.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(200, at(200, -905).y + 1, -905));
    physics.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1), way);
    run(f, 5);
    expect(f.over).toBe(true);
    expect(Math.hypot(f.walker.curr.x - 200, f.walker.curr.z + 905)).toBeGreaterThan(1);
    expect(f.walker.grounded).toBe(true);
    physics.world.removeRigidBody(way);
    physics.step();
  });

  it('stays inside the area', () => {
    const f = start(200, -905);
    Object.assign(wish, { ahead: 1, up: 1, fast: true, view: Math.PI / 2 }); // west, over the edge
    run(f, 12);
    expect(f.walker.curr.x).toBeGreaterThanOrEqual(bounds().x0 + 1.9);
    expect(f.walker.curr.y).toBeLessThan(world.standAt(f.walker.curr.x, f.walker.curr.z)! + FLIGHT.ceiling + 0.1);
    down(f);
  });

  it('waits where the ground is not loaded yet, and goes on when it is', () => {
    let edge = 230;
    const all = land;
    land = { ...all, groundAt: (x, z) => (x > edge ? null : all.groundAt(x, z)) };
    const f = start(200, -905);
    land = all;
    f.walker.curr.y += 40;
    Object.assign(wish, { ahead: 1, fast: true, view: -Math.PI / 2 });
    run(f, 3);
    expect(f.walker.curr.x).toBeLessThanOrEqual(230);
    edge = Infinity;
    run(f, 3);
    expect(f.walker.curr.x).toBeGreaterThan(270);
    f.flight.stop();
  });
});

it('without a limit a car gets faster than its top speed', () => {
  const flat = new Physics();
  const n = 3;
  flat.addTile({ id: 'flat', x0: -20000, z0: -20000, size: 40000, samples: n, heights: new Float32Array(n * n), buildingVertices: null, buildingIndices: null });
  const top = (unlimited: boolean) => {
    const car = new Car(flat, () => 0, 0, 0, 0, PROFILES.hatch);
    car.unlimited = unlimited;
    for (let i = 0; i < 60 * 45; i++) {
      car.fixedUpdate({ throttle: 1, steer: 0, handbrake: false }, FIXED_DT);
      flat.step();
      car.afterStep(FIXED_DT);
    }
    const v = car.forwardSpeed() * 3.6;
    car.dispose();
    return v;
  };
  const [normal, free] = [top(false), top(true)];
  console.log(`hatch after 45 s: ${normal.toFixed(0)} km/h, without a limit ${free.toFixed(0)} km/h`);
  expect(normal).toBeLessThan(157);
  expect(free).toBeGreaterThan(300);
});
