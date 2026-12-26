// Light street furniture falls when a car hits it, stays where it lands and costs the car speed.
import { beforeAll, describe, expect, it } from 'vitest';
import type { ObjectCollision, TileCollision } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { Knocks, MOST_AWAKE, type Pose } from '../../src/player/knock';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';

beforeAll(initPhysics);

const bin = (id: string, x: number, z: number, more: Partial<ObjectCollision> = {}): ObjectCollision => ({
  id, x, y: 0, z, rotation: 0.3, shape: { kind: 'box', half: [0.25, 0.53, 0.29], centre: [0, 0.53, 0] }, knock: 'loose', mass: 14, light: true, ...more,
});
const sign = (id: string, x: number, z: number): ObjectCollision => ({
  id, x, y: 0, z, rotation: 0, shape: { kind: 'cylinder', radius: 0.04, height: 2.8 }, knock: 'breaks', breakSpeed: 5, mass: 14, light: true,
});

/** A flat field, a car at 0,100 facing north (−z) and things in its way. */
function field(objects: ObjectCollision[]) {
  const tile: TileCollision = { id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects };
  const physics = new Physics();
  physics.addTile(tile);
  const poses = new Map<string, Pose>();
  const knocks = new Knocks(physics, (id, p) => poses.set(id, { position: { ...p.position }, rotation: { ...p.rotation } }));
  physics.onStep = knocks;
  const car = new Car(physics, () => 0, 0, 100, 0);
  const run = (seconds: number, throttle: number, each?: () => void): void => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      car.fixedUpdate({ throttle, steer: 0, handbrake: false }, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
      each?.();
    }
  };
  run(1, 0);
  const speed = (): number => Math.hypot(car.body.linvel().x, car.body.linvel().z);
  /** Drives on at exactly this speed from here. */
  const push = (v: number): void => car.body.setLinvel({ x: 0, y: 0, z: -v }, true);
  return { physics, knocks, poses, car, run, speed, push };
}
/** How far the object's own axis still points up: 1 standing, 0 lying. */
const up = (p: Pose): number => 1 - 2 * (p.rotation.x ** 2 + p.rotation.z ** 2);

describe('knocking over', () => {
  it('nothing is loose until a car comes, and slow driving moves nothing', () => {
    const f = field([bin('a', 0, 94)]);
    f.run(1, 0);
    expect(f.knocks.state()).toEqual({ fallen: [], awake: 0 });
    f.push(1);
    f.run(3, 0);
    expect(f.knocks.state().fallen).toEqual([]);
    expect(f.car.body.translation().z, 'the bin holds a car at walking pace').toBeGreaterThan(96);
  });

  it('a bin hit at 10 m/s flies, comes to rest lying or standing on the ground and stays there', () => {
    const f = field([bin('a', 0.2, 94)]);
    f.push(10);
    f.run(1, 0);
    expect(f.knocks.state().fallen).toEqual(['a']);
    expect(f.physics.object('a'), 'the fixed body is gone').toBeNull();
    f.run(14, 0);
    expect(f.knocks.state().awake).toBe(0);
    const p = f.poses.get('a')!;
    expect(Math.hypot(p.position.x - 0.2, p.position.z - 94), 'metres thrown').toBeGreaterThan(2);
    expect(p.position.y).toBeGreaterThan(-0.05);
    expect(p.position.y).toBeLessThan(0.9);
    f.run(2, 0);
    expect(f.poses.get('a')).toEqual(p);
  });

  it('a small sign holds below its breaking speed and falls above it', () => {
    const slow = field([sign('s', 0, 96)]);
    slow.push(3.5);
    slow.run(2, 0);
    expect(slow.knocks.state().fallen).toEqual([]);
    const fast = field([sign('s', 0, 94)]);
    fast.push(11);
    fast.run(5, 0);
    expect(fast.knocks.state().fallen).toEqual(['s']);
    expect(up(fast.poses.get('s')!), 'lies on the ground').toBeLessThan(0.4);
  });

  it('the car loses speed by the weight it hits, and passes', () => {
    const loss = (mass: number): number => {
      const f = field(mass ? [bin('a', 0, 94, { mass })] : []);
      f.push(10);
      f.run(1, 0);
      expect(f.car.body.translation().z, 'past the bin').toBeLessThan(93);
      return 10 - f.speed();
    };
    const [none, light, heavy] = [loss(0), loss(14), loss(120)];
    expect(light).toBeGreaterThan(none);
    expect(heavy).toBeGreaterThan(light + 0.3);
  });

  it('what a car pushes along is not laid to rest under way, however long it takes', () => {
    const f = field([bin('a', 60, 94)]);
    const body = f.knocks.release(f.physics.object('a')!);
    let asleep = 0;
    f.run(14, 0, () => {
      if (body.isSleeping()) asleep++;
      const p = body.translation();
      if (p.z < -150) body.setTranslation({ x: 60, y: p.y, z: 200 }, true);
      body.setLinvel({ x: 0, y: 0, z: -20 }, true); // pushed
    });
    expect(asleep, 'steps in which it stood like a wall').toBe(0);
    f.run(14, 0);
    expect(body.isSleeping(), 'left alone it comes to rest').toBe(true);
  });

  it(`with more than ${MOST_AWAKE} moving the slowest is laid to rest, not the oldest`, () => {
    const f = field(Array.from({ length: MOST_AWAKE + 1 }, (_, i) => bin(`b${i}`, 60 + 2 * (i % 6), 90 - 3 * Math.floor(i / 6))));
    const bodies = Array.from({ length: MOST_AWAKE + 1 }, (_, i) => {
      const body = f.knocks.release(f.physics.object(`b${i}`)!);
      f.run(FIXED_DT, 0);
      return body;
    });
    f.run(FIXED_DT, 0, undefined);
    const wake = bodies.map((b, i) => (b.wakeUp(), b.setLinvel({ x: 0, y: 0, z: i === MOST_AWAKE - 5 ? -3 : -20 }, true), b));
    f.run(FIXED_DT, 0);
    expect(wake.map((b, i) => (b.isSleeping() ? i : -1)).filter((i) => i >= 0)).toEqual([MOST_AWAKE - 5]);
  });

  it('things that are not light stand as before', () => {
    const post = sign('lamp', 0, 94);
    delete post.light;
    const f = field([{ ...post, mass: 110, breakSpeed: 12 }]);
    f.push(13);
    f.run(2, 0);
    expect(f.knocks.state().fallen).toEqual([]);
    expect(f.car.body.translation().z).toBeGreaterThan(94);
  });

  it(`never more than ${MOST_AWAKE} move at once`, () => {
    const many = Array.from({ length: 60 }, (_, i) => bin(`b${i}`, (i % 3) * 0.62 - 0.62, 92 - Math.floor(i / 3) * 0.8));
    const f = field(many);
    let most = 0;
    f.push(14);
    f.run(4, 1, () => (most = Math.max(most, f.knocks.state().awake)));
    expect(f.knocks.state().fallen.length).toBeGreaterThan(MOST_AWAKE);
    expect(most).toBeLessThanOrEqual(MOST_AWAKE);
  });
});

describe('a loose car and the thin ground', () => {
  const parked = (): ObjectCollision => ({ id: 'p', model: 'car_hatch_a', x: 30, y: 0, z: 0, rotation: 0, shape: { kind: 'box', half: [0.9, 0.75, 2], centre: [0, 0.75, 0] }, knock: 'loose', mass: 1200 });

  it('comes to rest on the ground although it was pushed through it', () => {
    for (const deep of [0.9, 1.5, 6]) {
      const f = field([]);
      const body = f.knocks.release(parked(), true);
      f.run(0.2, 0);
      const p = body.translation();
      body.setTranslation({ x: p.x, y: p.y - deep, z: p.z }, true);
      body.setLinvel({ x: 0, y: -20, z: 0 }, true);
      f.run(4, 0);
      expect(body.translation().y, `pushed ${deep} m down`).toBeGreaterThan(-0.1);
      expect(body.translation().y).toBeLessThan(0.3);
    }
  });

  it('comes out again when only its corners are under the ground', () => {
    const f = field([]);
    const body = f.knocks.release(parked(), true);
    f.run(0.2, 0);
    const p = body.translation();
    body.setTranslation({ x: p.x, y: p.y - 0.6, z: p.z }, true);
    f.run(3, 0);
    expect(body.translation().y).toBeGreaterThan(-0.1);
  });

  it('stays where it is when the ground under it is taken away', () => {
    const f = field([]);
    const body = f.knocks.release({ ...parked(), id: 'traffic 1' }, true);
    f.run(0.5, 0);
    f.physics.removeTile('t');
    for (let i = 0; i < 120; i++) f.physics.step();
    expect(body.translation().y).toBeGreaterThan(-0.2);
  });
});
