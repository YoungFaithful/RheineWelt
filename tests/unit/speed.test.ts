// How fast the cars are, and the handbrake: on an endless level plane and on a slope, away from the terrain.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, type CarControls } from '../../src/player/car';
import { FIXED_DT, G_ALL, G_GROUND, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { PROFILES, type CarProfile } from '../../src/player/profiles';
import { AxleLock } from '../../src/player/tyres';

const CARS = Object.values(PROFILES) as CarProfile[];
/** What cars of the time did: km/h and seconds from 0 to 100, with the leeway wanted. */
const REAL: Record<keyof typeof PROFILES, { top: [number, number]; to100: [number, number] }> = {
  hatch: { top: [150, 160], to100: [13, 15] },
  estate: { top: [190, 200], to100: [8.3, 9.7] },
  sport: { top: [240, 255], to100: [5.5, 6.6] },
  offroad: { top: [230, 245], to100: [6.5, 9] },
};

beforeAll(initPhysics);

/** A plane climbing towards −z at `slope` (0.1 = 10 %). */
function plane(slope = 0): { physics: Physics; groundAt: (x: number, z: number) => number } {
  const physics = new Physics();
  const angle = Math.atan(slope);
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(200, 1, 12000)
      .setTranslation(0, -Math.cos(angle), -Math.sin(angle))
      .setRotation({ x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) })
      .setCollisionGroups(groups(G_GROUND, G_ALL)),
  );
  physics.step();
  return { physics, groundAt: (_x, z) => -z * slope };
}

function run(physics: Physics, car: Car, seconds: number, c: CarControls | null, each?: (t: number) => boolean | void): void {
  for (let f = 0; f < seconds / FIXED_DT; f++) {
    car.fixedUpdate(c, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    if (each?.((f + 1) * FIXED_DT)) return;
  }
}

const GAS: CarControls = { throttle: 1, steer: 0, handbrake: false };
const launch = (car: Car, kmh: number): void => car.body.setLinvel({ x: 0, y: 0, z: -kmh / 3.6 }, true);

describe('speed on the level', () => {
  it.each(Object.entries(PROFILES))('%s: top speed and 0-100 like a car of 2005', (id, profile) => {
    const { physics, groundAt } = plane();
    const car = new Car(physics, groundAt, 0, 9000, 0, profile);
    run(physics, car, 1, null);
    const reach: Record<string, number> = {};
    const from = car.position().z;
    let within = 0;
    run(physics, car, 150, GAS, (t) => {
      const kmh = car.forwardSpeed() * 3.6;
      for (const k of [50, 100]) if (kmh >= k) reach[k] ??= t;
      if (!within && kmh >= profile.maxSpeed * 3.6 * 0.95) within = from - car.position().z;
    });
    const top = car.forwardSpeed() * 3.6;
    expect(car.recoveries).toBe(0);
    expect(Math.abs(car.position().x), 'keeps straight').toBeLessThan(3);

    // full lock at top speed: no spin, no roll
    let up = 1;
    let slip = 0;
    run(physics, car, 2, { throttle: 1, steer: 1, handbrake: false }, () => {
      up = Math.min(up, car.upY());
      slip = Math.max(slip, Math.abs(car.slipAngle()));
    });

    car.placeUpright(0, 9000, 0);
    run(physics, car, 1, null);
    launch(car, top);
    const z = car.position().z;
    run(physics, car, 30, { throttle: -1, steer: 0, handbrake: false }, () => car.forwardSpeed() < 0.8);
    const stop = z - car.position().z;
    console.log(`${id}: top ${top.toFixed(0)} km/h, 0-50 ${reach[50]!.toFixed(1)} s, 0-100 ${reach[100]!.toFixed(1)} s, within 5 % of the top after ${within.toFixed(0)} m, stops from there in ${stop.toFixed(0)} m, full lock at top speed: tail ${(slip * 57.3).toFixed(0)}°, upright ${up.toFixed(2)}`);
    const real = REAL[id as keyof typeof PROFILES];
    expect(top).toBeGreaterThan(real.top[0]);
    expect(top).toBeLessThan(real.top[1]);
    expect(reach[100]).toBeGreaterThan(real.to100[0]);
    expect(reach[100]).toBeLessThan(real.to100[1]);
    expect(up).toBeGreaterThan(0.9);
    expect(slip * 57.3).toBeLessThan(30);
  });

  it('nothing in the code stops a car from passing 300 km/h', () => {
    const { physics, groundAt } = plane();
    const car = new Car(physics, groundAt, 0, 9000, 0, { ...PROFILES.sport, maxSpeed: 320 / 3.6, power: 400_000 });
    run(physics, car, 1, null);
    run(physics, car, 90, GAS);
    console.log(`car: ${(car.forwardSpeed() * 3.6).toFixed(0)} km/h`);
    expect(car.forwardSpeed() * 3.6).toBeGreaterThan(310);
  });
});

describe('handbrake', () => {
  it('takes the grip of the axle at once and gives it back over about 0.3 s', () => {
    const lock = new AxleLock();
    expect(lock.step(false, 0.4, FIXED_DT)).toBe(1);
    for (let i = 0; i < 6; i++) lock.step(true, 0.4, FIXED_DT);
    expect(lock.grip).toBeCloseTo(0.4);
    const back: number[] = [];
    while (lock.grip < 1 && back.length < 100) back.push(lock.step(false, 1, FIXED_DT));
    expect(back[0]).toBeLessThan(0.5);
    expect(back[8]).toBeCloseTo(0.7, 1); // half way
    expect(back.length * FIXED_DT).toBeGreaterThan(0.25);
    expect(back.length * FIXED_DT).toBeLessThan(0.35);
  });

  it.each(CARS.map((p) => [p.id, p] as const))('%s: turns at 60 km/h, stops from 20, holds on a slope', (id, profile) => {
    const flat = plane();
    const car = new Car(flat.physics, flat.groundAt, 0, 0, 0, profile);
    run(flat.physics, car, 1, null);
    launch(car, 60);
    let up = 1;
    const watch = (): void => void (up = Math.min(up, car.upY()));
    run(flat.physics, car, 1, { throttle: 0, steer: 1, handbrake: true }, watch);
    run(flat.physics, car, 1, { throttle: 0, steer: 0, handbrake: false }, watch);
    const turned = car.heading() * 57.3;
    const angle = turned < 0 ? turned + 360 : turned;

    car.placeUpright(0, 0, 0);
    run(flat.physics, car, 1, null);
    launch(car, 20);
    const from = car.position().z;
    run(flat.physics, car, 6, { throttle: 0, steer: 0, handbrake: true });
    const stop = from - car.position().z;

    const rolled: number[] = [];
    for (const controls of [{ throttle: 0, steer: 0, handbrake: true }, { throttle: 0, steer: 0, handbrake: false }, null]) {
      const hill = plane(0.15);
      const parked = new Car(hill.physics, hill.groundAt, 0, 0, 0, profile);
      run(hill.physics, parked, 1.5, null);
      const a = { ...parked.position() };
      run(hill.physics, parked, 5, controls);
      const b = parked.position();
      rolled.push(Math.hypot(b.x - a.x, b.z - a.z));
    }
    console.log(`${id}: handbrake at 60 km/h ${angle.toFixed(0)}° in 2 s, least upright ${up.toFixed(2)}; from 20 km/h ${stop.toFixed(1)} m; on a 15 % slope in 5 s: pulled ${rolled[0]!.toFixed(3)} m, nothing pressed ${rolled[1]!.toFixed(3)} m, left ${rolled[2]!.toFixed(3)} m`);
    expect(angle).toBeGreaterThan(60);
    expect(angle).toBeLessThan(270);
    expect(up).toBeGreaterThan(0.8);
    expect(stop).toBeLessThan(5);
    for (const r of rolled) expect(r).toBeLessThan(0.05);
  });
});
