// Kerbs under the wheels (src/player/kerbs.ts): the rules, and a real car driven over a real step.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car } from '../../src/player/car';
import { KERB, KerbFeel, hardness, stepBetween } from '../../src/player/kerbs';
import { FIXED_DT, G_ALL, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';

beforeAll(initPhysics);
const UP = { x: 0, y: 1, z: 0 };

it('a slope and a change of slope are no step, a kerb is', () => {
  const tilt = { x: 0, y: Math.cos(0.1), z: Math.sin(0.1) };
  const down = { x: 0, y: -Math.tan(0.1), z: 1 };
  expect(stepBetween({ x: 0, y: 0, z: 0 }, tilt, down, tilt)).toBeCloseTo(0, 5);
  expect(stepBetween({ x: 0, y: 0, z: 0 }, UP, down, tilt)).toBeCloseTo(0, 5);
  expect(stepBetween({ x: 0, y: 0, z: 0 }, UP, { x: 0, y: 0.12, z: 0.3 }, UP)).toBeCloseTo(0.12, 5);
  expect(hardness(0.12, 1)).toBe(0);
  expect(hardness(0.12, 15)).toBe(1);
  expect(hardness(0.02, 15)).toBe(0);
  expect(hardness(2, 15)).toBe(0);
});

describe('a car at 40 km/h', () => {
  /** Thumps with their times, and the largest knock, on a flat road with an optional kerb 20 m ahead. */
  function cross(kerb: number): { at: number[]; most: number; end: number } {
    const physics = new Physics();
    const slab = (half: number, z: number, top: number): void =>
      void physics.world.createCollider(RAPIER.ColliderDesc.cuboid(50, 1, half).setTranslation(0, top - 1, z).setCollisionGroups(groups(0x0001, G_ALL)));
    slab(500, 0, 0);
    if (kerb) slab(200, -220, kerb); // from z = -20 on; the wheels are rays, the body passes above
    physics.step();
    const car = new Car(physics, () => 0, 0, 0, 0);
    const feel = new KerbFeel();
    const at: number[] = [];
    let most = 0;
    const step = (t: number, gas: number): void => {
      car.fixedUpdate(gas < 0 ? null : { throttle: gas, steer: 0, handbrake: false }, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
      const v = car.vehicle;
      if (feel.step((i) => (v.wheelIsInContact(i) ? { at: v.wheelContactPoint(i)!, n: v.wheelContactNormal(i)! } : null), car.speed(), FIXED_DT)) at.push(t);
      most = Math.max(most, Math.abs(feel.knock));
    };
    for (let i = 0; i < 60; i++) step(-1, -1);
    car.body.setLinvel({ x: 0, y: 0, z: -11 }, true);
    for (let t = 0; t < 4; t += FIXED_DT) step(t, car.speed() < 11 ? 0.6 : 0);
    return { at, most, end: Math.abs(feel.knock) };
  }
  it('feels nothing on a flat road', () => expect(cross(0)).toMatchObject({ at: [], most: 0 }));
  it('feels a kerb once per axle, the rear one a wheelbase later, and the camera comes to rest', () => {
    const r = cross(0.12);
    expect(r.at.length).toBe(2);
    expect(r.at[1]! - r.at[0]!).toBeCloseTo(2.6 / 11, 1);
    expect(r.most).toBeGreaterThan(0.02);
    expect(r.most).toBeLessThanOrEqual(KERB.way);
    expect(r.end).toBeLessThan(0.002);
  });
});
