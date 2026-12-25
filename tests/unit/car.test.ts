// Headless physics tests for the car on the real terrain.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, CAR } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { loadWorld } from './helpers';

const world = loadWorld();
let physics: Physics;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
});

function drive(car: Car, seconds: number, controls: Parameters<Car['fixedUpdate']>[0], each?: () => void): void {
  for (let f = 0; f < seconds / FIXED_DT; f++) {
    car.fixedUpdate(controls, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    each?.();
  }
}

function remove(car: Car): void {
  physics.world.removeVehicleController(car.vehicle);
  physics.world.removeRigidBody(car.body);
}

// A straight open stretch: the long gravel square east of the Schloss, heading east.
const START = { x: 215, z: -893, heading: -Math.PI / 2 };

describe('car axes and signs (Rapier vehicle controller)', () => {
  it('settles on its wheels at ride height', () => {
    const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
    drive(car, 2, null);
    const p = car.position();
    const g = world.field.groundAt(p.x, p.z)!;
    expect(car.upY()).toBeGreaterThan(0.99);
    expect(car.wheelsOnGround()).toBe(4);
    expect(p.y - g).toBeGreaterThan(0.6);
    expect(p.y - g).toBeLessThan(1.0);
    expect(Math.hypot(p.x - START.x, p.z - START.z)).toBeLessThan(0.3); // parked: does not creep
    console.log(`ride height ${(p.y - g).toFixed(3)} m`);
    remove(car);
  });

  it('positive throttle drives towards the nose (local −z); heading east moves +x', () => {
    const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
    drive(car, 1, null);
    drive(car, 3, { throttle: 1, steer: 0, handbrake: false });
    const p = car.position();
    expect(p.x - START.x).toBeGreaterThan(8);
    expect(Math.abs(p.z - START.z)).toBeLessThan(2);
    expect(car.forwardSpeed()).toBeGreaterThan(3);
    remove(car);
  });

  it('positive steer turns left, negative right', () => {
    for (const sign of [1, -1]) {
      const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
      drive(car, 1, null);
      drive(car, 2.5, { throttle: 0.6, steer: sign, handbrake: false });
      // heading east: left is north (−z), right is south (+z)
      const dz = car.position().z - START.z;
      expect(Math.sign(dz)).toBe(-sign);
      expect(Math.abs(dz)).toBeGreaterThan(1);
      remove(car);
    }
  });

  it('S brakes, then reverses; Space (handbrake) stops', () => {
    const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
    drive(car, 1, null);
    drive(car, 3, { throttle: 1, steer: 0, handbrake: false });
    const v0 = car.forwardSpeed();
    drive(car, 1.2, { throttle: 0, steer: 0, handbrake: true });
    expect(car.forwardSpeed()).toBeLessThan(v0 * 0.4);
    drive(car, 4, { throttle: -1, steer: 0, handbrake: false });
    expect(car.forwardSpeed()).toBeLessThan(-1);
    expect(car.forwardSpeed()).toBeGreaterThan(-CAR.maxReverse - 0.5);
    remove(car);
  });
});

describe('scripted drive on a straight open stretch', () => {
  it('stays upright, above ground and under the speed cap for 100 m', () => {
    const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
    drive(car, 1, null);
    let minUp = 1;
    let minClear = Infinity;
    let maxSpeed = 0;
    let minWheels = 4;
    drive(car, 6.9, { throttle: 1, steer: 0, handbrake: false }, () => { // about 95 m; behind the square comes a bank
      const p = car.position();
      const g = world.field.groundAt(p.x, p.z)!;
      minUp = Math.min(minUp, car.upY());
      minClear = Math.min(minClear, p.y - g);
      maxSpeed = Math.max(maxSpeed, car.speed());
      minWheels = Math.min(minWheels, car.wheelsOnGround());
    });
    const p = car.position();
    console.log(
      `drive: ${(p.x - START.x).toFixed(1)} m east, drift ${(p.z - START.z).toFixed(2)} m, min up ${minUp.toFixed(3)}, ` +
        `min clearance ${minClear.toFixed(2)} m, top speed ${maxSpeed.toFixed(1)} m/s, min wheels on ground ${minWheels}`,
    );
    expect(p.x - START.x).toBeGreaterThan(90);
    expect(minUp).toBeGreaterThan(0.95);
    expect(minClear).toBeGreaterThan(0.45);
    expect(maxSpeed).toBeLessThan(CAR.maxSpeed + 1);
    expect(car.recoveries).toBe(0);
    remove(car);
  });
});

describe('stress: full throttle from 40 places and headings', () => {
  it('rarely rolls over, never ends below ground, and rights itself', () => {
    const b = world.manifest.bounds;
    // start positions: the middle 60 % of the loaded area in each direction
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    let rolled = 0;
    let below = 0;
    let endedTilted = 0;
    const runs = 40;
    for (let s = 0; s < runs; s++) {
      const x = b.x0 + 0.2 * w + ((s * 137) % (0.6 * w)) + 0.3;
      const z = b.z0 + 0.2 * d + ((s * 211) % (0.6 * d)) + 0.3;
      const car = new Car(physics, world.field.groundAt, x, z, s);
      let wasTilted = false;
      drive(car, 20, { throttle: 1, steer: Math.sin(s * 1.7) * 0.5, handbrake: false }, () => {
        if (car.upY() < 0.3) wasTilted = true;
        const p = car.position();
        const g = world.field.groundAt(p.x, p.z);
        if (g !== null && p.y < g - 1.0) below++;
      });
      if (wasTilted) rolled++;
      drive(car, 4, null);
      if (car.upY() < 0.8) {
        endedTilted++;
        const p = car.position();
        console.log(`run ${s}: ends tilted, up ${car.upY().toFixed(2)} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}, ${(p.y - world.field.groundAt(p.x, p.z)!).toFixed(2)} m above ground, wheels ${car.wheelsOnGround()}`);
      }
      remove(car);
    }
    console.log(`stress: rolled over in ${rolled} of ${runs} runs, below ground ${below} steps, still tilted at the end ${endedTilted}`);
    expect(below).toBe(0);
    expect(endedTilted).toBe(0);
    expect(rolled).toBeLessThanOrEqual(8);
  });
});

describe('analogue pedals (controller)', () => {
  it('brakes gently with a light push and hard with a full one', () => {
    const dist = (pedal: number): number => {
      const car = new Car(physics, world.field.groundAt, START.x, START.z, START.heading);
      drive(car, 3, { throttle: 1, steer: 0, handbrake: false });
      const from = car.position();
      const at = { x: from.x, z: from.z };
      for (let i = 0; i < 100 && car.forwardSpeed() > 0.8; i++) drive(car, 0.1, { throttle: -pedal, steer: 0, handbrake: false });
      const p = car.position();
      const d = Math.hypot(p.x - at.x, p.z - at.z);
      remove(car);
      return d;
    };
    const full = dist(1);
    const light = dist(0.25);
    expect(light).toBeGreaterThan(full * 1.5);
  });
});
