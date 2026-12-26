import { beforeAll, describe, expect, it } from 'vitest';
import { enter, flight, floorUnder, goesBack, JumpWatch, keyFor, onOwnGround, OWN_SPOTS, placeOf, readRecords, SLOW, SlideWatch, SlowMotion, STUNT, Trail, type JumpEvent, type Place, type Records, type Step, uprightAt } from '../../src/game/street/stunts/rules';
import { PLACES } from '../../src/game/street/stunts/places';
import { Line } from '../../src/game/street/races/line';
import { Race } from '../../src/game/street/races/rules';
import { Car } from '../../src/player/car';
import type { GroundAt } from '../../src/core/types';
import { G_BUILDING, G_GROUND, G_KERB, initPhysics, Physics } from '../../src/player/physics';
import { loadWorld } from './helpers';

const DT = 1 / 60;
const flat = (): number => 0;
const still: Step = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -25, wheels: 4, up: 1, moved: false };

/** Throws the car up with `vy` on this ground, going north, until it has been down for a while. */
function throwUp(vy: number, speed = 25, ground: GroundAt = flat, change: (s: Step, t: number) => void = () => {}): { events: JumpEvent[]; told: number } {
  const w = new JumpWatch();
  const s: Step = { ...still, vz: -speed, vy };
  const events: JumpEvent[] = [];
  let told = -1;
  w.step(DT, { ...s, wheels: 4 }, ground);
  for (let t = 0; t < 6; t += DT) {
    if (s.wheels === 0 || t === 0) {
      s.vy -= 9.81 * DT;
      s.y += s.vy * DT;
      s.wheels = 0;
    }
    s.z += s.vz * DT;
    const g = ground(s.x, s.z)!;
    if (t > 0 && s.y <= g) Object.assign(s, { y: g, wheels: 4, vy: 0 });
    change(s, t);
    const e = w.step(DT, { ...s }, ground);
    if (e) events.push(e);
    if (e?.kind === 'up') told = t;
  }
  return { events, told };
}

describe('a real jump', () => {
  it('is known at once, and measured from take-off to the first touch', () => {
    const { events, told } = throwUp(5);
    expect(events.map((e) => e.kind)).toEqual(['up', 'down', 'done']);
    expect(told).toBeLessThan(0.2);
    const { jump } = events[2] as Extract<JumpEvent, { kind: 'done' }>;
    expect(jump.time).toBeCloseTo(10 / 9.81, 1);
    expect(jump.distance).toBeCloseTo((25 * 10) / 9.81, -0.5);
    expect(jump.height).toBeCloseTo(25 / (2 * 9.81), 1);
    expect(jump.clean).toBe(true);
    expect(jump.heading).toBeCloseTo(0);
  });
  it('a kerb, a hump and a slow fall are none', () => {
    expect(throwUp(1.2).events).toEqual([]);
    expect(throwUp(2.6).events, '0.34 m high').toEqual([]);
    expect(throwUp(5, 5).events, 'at walking pace').toEqual([]);
  });
  it('the tail that touches the crest once more is no landing', () => {
    const { events } = throwUp(5, 25, flat, (s, t) => (s.wheels = t > 0.2 && t < 0.22 ? 1 : s.y > 0 ? 0 : s.wheels));
    expect(events.map((e) => e.kind)).toEqual(['up', 'off', 'up', 'down', 'done']);
    const last = events[4]!;
    expect(last.kind === 'done' && last.jump.distance).toBeGreaterThan(15);
  });
  it('down on its roof it is over at once, measured but not clean', () => {
    const { events } = throwUp(5, 25, flat, (s, t) => t > 0.6 && Object.assign(s, { up: -1, wheels: 0 }));
    expect(events.map((e) => e.kind).slice(0, 3)).toEqual(['up', 'down', 'done']);
    expect(events[2]!.kind === 'done' && events[2].jump.clean).toBe(false);
  });
  it('knows how the ground lies where it will come down', () => {
    const n = uprightAt({ x: 0, y: 0, z: 0 }, (_x, z) => z * 0.5);
    expect(n.z / n.y).toBeCloseTo(-0.5);
    expect(n.x).toBeCloseTo(0);
  });
  it('over a drop counts what lies below', () => {
    const cliff = (_x: number, z: number): number => (z > -2 ? 0 : -4);
    const { events } = throwUp(0.5, 25, cliff);
    const done = events.find((e) => e.kind === 'done');
    expect(done?.kind === 'done' && done.jump.height).toBeGreaterThan(3.5);
    expect(flight({ ...still, wheels: 0 }, (_x, z) => (z > -1 ? 0 : -4)).time).toBeCloseTo(0.9, 1);
  });
  it('in a tunnel and on a bridge is measured from the floor, not from the ground dug out or lying far below it', async () => {
    await initPhysics();
    const physics = new Physics();
    // the floor of a tunnel at 0 and the street over it at 5; the terrain under both at -6.6
    const slab = (y: number): { vertices: Float32Array; indices: Uint32Array } => ({ vertices: new Float32Array([-10, y, 10, 10, y, 10, 10, y, -200, -10, y, -200]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
    physics.openTile('tunnel');
    physics.addMesh('tunnel', { kind: 'building', ...slab(0) });
    physics.addMesh('tunnel', { kind: 'building', ...slab(5) });
    physics.refreshQueries();
    const terrain: GroundAt = () => -6.6;
    const floor = floorUnder((x, y, z) => physics.castRay(x, y, z, 0, -1, 0, 500, G_GROUND | G_BUILDING | G_KERB), terrain);
    // what the car really touches is the floor at 0; asked with a height, the ground is what the watch is told
    const on = (told: GroundAt): GroundAt => (x, z, from) => (from === undefined ? 0 : told(x, z, from));
    expect(throwUp(2.45, 41, on(terrain)).events.map((e) => e.kind), 'what was wrong: a hop of 0.3 m was a jump').toContain('up');
    expect(throwUp(2.45, 41, on(floor)).events).toEqual([]);
    const done = throwUp(5, 41, on(floor)).events.find((e) => e.kind === 'done');
    expect(done?.kind === 'done' && done.jump.height).toBeCloseTo(25 / (2 * 9.81), 1);
    expect(floor(0, -20, 6), 'on the street over the tunnel').toBeCloseTo(5);
    expect(floor(50, 0, 1), 'beside it nothing is solid: the terrain').toBe(-6.6);
    physics.free();
  });
  it('on the roof does not count, and one that is put back in the air is forgotten', () => {
    const roof = throwUp(5, 25, flat, (s, t) => t > 1 && (s.up = -1));
    const done = roof.events.find((e) => e.kind === 'done');
    expect(done?.kind === 'done' && done.jump.clean).toBe(false);
    const back = throwUp(5, 25, flat, (s, t) => (s.moved = t > 0.5 && t < 0.5 + DT));
    expect(back.events.map((e) => e.kind).slice(0, 2)).toEqual(['up', 'off']);
    expect(back.events.some((e) => e.kind === 'done' && e.jump.time > 0.9)).toBe(false);
  });
});

describe('slow motion', () => {
  const play = (m: SlowMotion, seconds: number, dt = 1 / 60): { game: number; real: number; slowest: number; side: number } => {
    let [left, real, slowest, side] = [seconds, 0, 1, 0];
    m.begin();
    while (left > 0) {
      const p = m.update(dt, left);
      left -= dt * p;
      real += dt;
      slowest = Math.min(slowest, p);
      side = Math.max(side, m.side);
    }
    return { game: seconds, real, slowest, side };
  };
  it('stretches a jump, and time runs as always again when the car comes down', () => {
    const m = new SlowMotion();
    const { real, slowest, side } = play(m, 1.2);
    expect(slowest).toBeCloseTo(SLOW.factor);
    expect(side).toBe(1);
    expect(real).toBeGreaterThan(2);
    expect(real).toBeLessThan(3.2);
    expect(m.pace).toBeGreaterThan(0.9);
    for (let i = 0; i < 30; i++) m.update(1 / 60, 0);
    expect([m.pace, m.side]).toEqual([1, 0]);
  });
  it('is over after a while, however long the jump', () => {
    expect(play(new SlowMotion(), 4).real).toBeLessThan(4 + SLOW.most + 0.5);
  });
  it('is the same at 20 pictures a second', () => {
    expect(play(new SlowMotion(), 1.2, 0.05).real).toBeCloseTo(play(new SlowMotion(), 1.2).real, 0);
  });
  it('is off where the computer asks for calm pictures', () => {
    expect(play(new SlowMotion(false), 1.2).slowest).toBe(1);
  });
});

describe('the way back', () => {
  it('finds the moment so many seconds ago, or the oldest', () => {
    const t = new Trail<number>(8);
    let now = 0;
    for (let i = 0; i < 1200; i++) t.step(DT, () => (now = i * DT));
    expect(now - t.back(STUNT.before.jump)!).toBeCloseTo(STUNT.before.jump, 0.9);
    expect(now - t.back(100)!).toBeLessThan(8.2);
    t.clear();
    expect(t.back(1)).toBeNull();
  });
  it('holds no more than its seconds, and leaves out what must not be gone back to', () => {
    const t = new Trail<number>(2);
    for (let i = 0; i < 600; i++) t.step(DT, () => (i > 300 && i < 420 ? null : i));
    expect(t.back(99)).toBeGreaterThan(450);
  });
  it('a slide with a knock is missed, one that is caught is not', () => {
    const play = (slip: (t: number) => number, hitAt = 99): (string | null)[] => {
      const w = new SlideWatch();
      const out: (string | null)[] = [];
      for (let t = 0; t < 4; t += DT) out.push(w.step(DT, { slip: slip(t), speed: 18, wheels: 4, hit: t <= hitAt && t + DT > hitAt }));
      return out.filter(Boolean);
    };
    const good = (t: number): number => (t > 1 && t < 2.5 ? 0.6 : 0);
    expect(play(good)).toEqual(['begin']);
    expect(play(good, 2)).toEqual(['begin', 'missed']);
    expect(play(good, 2.8), 'the wall right behind the bend').toEqual(['begin', 'missed']);
    expect(play(good, 3.5), 'long after it').toEqual(['begin']);
    expect(play((t) => (t > 1 ? Math.min(3, (t - 1) * 1.5) : 0))).toEqual(['begin', 'missed']);
  });
});

describe('places and records', () => {
  const places: Place[] = [{ id: 'damm', name: 'Damm', x: 100, z: 100, heading: 0, run: 100 }];
  const jump = { x: 110, z: 95, heading: 0.2, distance: 30, time: 1, height: 1.5, clean: true };
  it('knows a place only from the side one jumps it', () => {
    expect(placeOf(jump, places)?.id).toBe('damm');
    expect(placeOf({ ...jump, heading: Math.PI }, places)).toBeNull();
    expect(placeOf({ ...jump, heading: 2 * Math.PI - 0.2 }, places)?.id).toBe('damm');
    expect(placeOf({ ...jump, x: 200 }, places)).toBeNull();
  });
  it('keeps the furthest clean jump per place', () => {
    const r: Records = {};
    expect(enter(r, 'damm', jump)).toEqual({ best: true, before: null });
    expect(enter(r, 'damm', { ...jump, distance: 28 })).toEqual({ best: false, before: 30 });
    expect(enter(r, 'damm', { ...jump, distance: 30.04 }).best).toBe(false); // the same on the plate
    expect(enter(r, 'damm', { ...jump, distance: 50, clean: false }).best).toBe(false);
    expect(enter(r, 'damm', { ...jump, distance: 33.333 })).toEqual({ best: true, before: 30 });
    expect(readRecords(JSON.parse(JSON.stringify(r)))).toEqual({ damm: { distance: 33.33, time: 1, height: 1.5 } });
  });
  it('any other spot has its own, found again a few metres beside it, and there are only so many', () => {
    const r: Records = {};
    const far = { ...jump, x: 900, z: -400 };
    const key = keyFor(far, places, r);
    enter(r, key, far);
    expect(keyFor({ ...far, x: 915, z: -390 }, places, r)).toBe(key);
    expect(keyFor({ ...far, heading: 3 }, places, r)).not.toBe(key);
    for (let i = 0; i < 100; i++) enter(r, keyFor({ ...far, x: i * 200, z: 5000 }, places, r), { ...jump, distance: 40 + i });
    expect(Object.keys(r).length).toBeLessThanOrEqual(OWN_SPOTS);
    expect(r[key]).toBeUndefined();
  });
  it('reads nonsense as nothing', () => {
    expect(readRecords(null)).toEqual({});
    expect(readRecords({ a: null, b: { distance: 'x' }, c: { distance: 1, time: 1, height: NaN } })).toEqual({});
  });
});

describe('going back', () => {
  it('before a jump always, before a missed drift and to a race start only with the switch', () => {
    expect(goesBack('jump', false)).toBe(true);
    expect([goesBack('drift', false), goesBack('race', false)]).toEqual([false, false]);
    expect([goesBack('drift', true), goesBack('race', true)]).toEqual([true, true]);
  });
  const world = loadWorld();
  let physics: Physics;
  beforeAll(async () => {
    await initPhysics();
    physics = new Physics();
    for (const t of world.tiles) physics.addTile(t);
    physics.setBounds(world.manifest.bounds, 30, 50);
    physics.step();
  });
  it('puts the car where it was, as fast as it was, and the drive goes on the same way', () => {
    const car = new Car(physics, world.field.groundAt, 215, -893, -Math.PI / 2);
    const drive = (seconds: number, steer = 0): void => {
      for (let i = 0; i < seconds * 60; i++) {
        car.fixedUpdate({ throttle: 1, steer, handbrake: false }, DT);
        physics.step();
        car.afterStep(DT);
      }
    };
    drive(4);
    const m = car.moment();
    const speed = car.speed();
    expect(speed).toBeGreaterThan(8);
    drive(1);
    const there = { ...car.position() };
    drive(1, 1);
    const n = car.recoveries;
    car.goBack(m);
    expect(car.recoveries).toBe(n + 1); // the crash system and the camera know it was put there
    expect(Math.hypot(car.position().x - m.at.x, car.position().y - m.at.y, car.position().z - m.at.z)).toBeLessThan(0.01);
    expect(car.speed()).toBeCloseTo(speed, 3);
    drive(1);
    expect(Math.hypot(car.position().x - there.x, car.position().z - there.z)).toBeLessThan(0.5);
  });
  it('a car whose nose drops in the air comes down on its wheels with the hand under it, and not without', () => {
    const fall = (help: boolean): number => {
      const car = new Car(physics, world.field.groundAt, 215, -893, -Math.PI / 2);
      const p = car.position();
      car.body.setTranslation({ x: p.x, y: p.y + 4, z: p.z }, true);
      car.body.setLinvel({ x: 20, y: 5, z: 0 }, true);
      car.body.setAngvel({ x: 0, y: 0, z: -2.2 }, true); // nose down
      let touched = -1;
      for (let i = 0; i < 180 && touched < 0; i++) {
        car.fixedUpdate({ throttle: 1, steer: 0, handbrake: false }, DT);
        if (help) car.square({ x: 0, y: 1, z: 0 }, DT);
        physics.step();
        car.afterStep(DT);
        if (car.position().y < p.y + 0.6) touched = car.upY();
      }
      physics.world.removeVehicleController(car.vehicle);
      physics.world.removeRigidBody(car.body);
      return touched;
    };
    expect(fall(false)).toBeLessThan(0.3);
    expect(fall(true)).toBeGreaterThan(0.97);
  });
  it('in a drift race takes back what was banked since; the clock runs on', () => {
    const race = new Race({ id: 't', type: 'drift', name: 'T', tier: 1, via: [], prize: 1, drift: { bronze: 1, silver: 2, gold: 3 } }, new Line([{ x: 0, z: 0 }, { x: 0, z: -900 }], false), []);
    let z = 0;
    const go = (seconds: number, slip: number, crashed = false): void => {
      for (let t = 0; t < seconds; t += 0.05) race.update(0.05, { x: 0, z: (z -= 0.75), speed: 15, slip, riding: true, crashed }, []);
    };
    go(3, 0.5);
    go(2, 0);
    const banked = race.points;
    expect(banked).toBeGreaterThan(0);
    const [back, s, time] = [race.keep(), race.s, race.time];
    go(3, 0.5);
    go(2, 0);
    go(1, 0.5);
    expect(race.points).toBeGreaterThan(banked);
    back();
    expect([race.points, race.series, race.s]).toEqual([banked, 0, s]);
    expect(race.time).toBeGreaterThan(time + 5);
  });
});

describe('the marked places', () => {
  it('have ground of their own: the run-up and the landing, and nothing beside or beyond', () => {
    for (const p of PLACES) {
      const at = (ahead: number, right: number): boolean => onOwnGround(p.x - Math.sin(p.heading) * ahead + Math.cos(p.heading) * right, p.z - Math.cos(p.heading) * ahead - Math.sin(p.heading) * right, [p]);
      expect([-p.run, -p.run / 2, 0, 36, 70].map((a) => at(a, 0)), p.id).toEqual([true, true, true, true, true]);
      expect([at(0, 10), at(0, -10), at(0, 15), at(0, -15), at(-p.run - 15, 0), at(90, 0)], p.id).toEqual([true, true, false, false, false, false]);
    }
  });
  it('have ids and names of their own and a run-up', () => {
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
    expect(new Set(PLACES.map((p) => p.name)).size).toBe(PLACES.length);
    for (const p of PLACES) {
      expect(p.run, p.id).toBeGreaterThanOrEqual(40);
      for (const q of PLACES) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z), `${p.id} ${q.id}`).toBeGreaterThan(80);
    }
  });
});
