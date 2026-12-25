// The two terrain traps of S1 (docs/contracts/content.md, "Barriers"): the car is kept out,
// the walker is not, and the way over the ramp stays open.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { latLonToWorld } from '../../src/core/coords';
import type { BarrierDef, PlaceDef } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { regionDir } from '../../tools/region.mjs';
import { loadWorld } from './helpers';

const dir = join(regionDir(join(dirname(fileURLToPath(import.meta.url)), '../..')), 'content');
const read = <T>(file: string): T => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;
const barriers = read<BarrierDef[]>('barriers.json');
const world = loadWorld();
const ground = world.field.groundAt;
let physics: Physics;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.setBarriers(barriers.map((b) => b.points), ground);
  physics.step();
});

type Controls = Parameters<Car['fixedUpdate']>[0];
const GAS: Controls = { throttle: 1, steer: 0, handbrake: false };
const BACK: Controls = { throttle: -1, steer: 0, handbrake: false };

function drive(car: Car, seconds: number, controls: Controls, each?: (p: { x: number; y: number; z: number }) => void): void {
  for (let f = 0; f < seconds / FIXED_DT; f++) {
    car.fixedUpdate(controls, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    each?.(car.position());
  }
}

function remove(car: Car): void {
  physics.world.removeVehicleController(car.vehicle);
  physics.world.removeRigidBody(car.body);
}

const SOUTH = Math.PI;
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;

describe('barriers', () => {
  // from beside the trap straight at it
  const runs: { name: string; x: number; z: number; heading: number }[] = [
    { name: 'sunken yard from the street in the north, between the houses', x: 501.5, z: -698, heading: SOUTH },
    { name: 'sunken yard from the street in the north, east of the house', x: 524, z: -700, heading: SOUTH },
    { name: 'sunken yard from the street in the east', x: 537, z: -664, heading: WEST },
    { name: 'ditch from the avenue', x: 362, z: -790, heading: WEST },
    { name: 'ditch from the park', x: 322, z: -812, heading: EAST },
  ];
  for (const r of runs) {
    it(`stops the car: ${r.name}`, () => {
      const car = new Car(physics, ground, r.x, r.z, r.heading);
      drive(car, 1, null);
      let entered = 0;
      let minUp = 1;
      let topSpeed = 0;
      drive(car, 6, GAS, (p) => {
        if (physics.insideBarrier(p.x, p.z)) entered++;
        minUp = Math.min(minUp, car.upY());
        topSpeed = Math.max(topSpeed, car.speed());
      });
      const stopped = car.position();
      expect(topSpeed).toBeGreaterThan(3); // it really drove at it
      expect(entered).toBe(0);
      expect(minUp).toBeGreaterThan(0.7);

      drive(car, 4, BACK, (p) => {
        if (physics.insideBarrier(p.x, p.z)) entered++;
      });
      const p = car.position();
      expect(Math.hypot(p.x - stopped.x, p.z - stopped.z), 'drives away again').toBeGreaterThan(5);
      expect(entered).toBe(0);
      expect(car.recoveries).toBe(0);
      remove(car);
    });
  }

  it('without barriers the same drive does end up in the yard', () => {
    const p = new Physics();
    for (const t of world.tiles) p.addTile(t);
    p.step();
    const car = new Car(p, ground, 524, -700, SOUTH);
    let entered = false;
    for (let f = 0; f < 6 / FIXED_DT; f++) {
      car.fixedUpdate(GAS, FIXED_DT);
      p.step();
      car.afterStep(FIXED_DT);
      entered ||= physics.insideBarrier(car.position().x, car.position().z);
    }
    expect(entered).toBe(true);
    p.free();
  });

  it('lets the walker across, into the yard and out again', () => {
    const w = new Walker(physics, ground, () => world.manifest.bounds, 532, -664, 0);
    const go = (x: number, seconds: number): void => {
      for (let f = 0; f < seconds / FIXED_DT; f++) {
        w.fixedUpdate({ x, z: 0, run: false, jump: false }, FIXED_DT);
        physics.step();
      }
    };
    go(-1, 6);
    expect(physics.insideBarrier(w.curr.x, w.curr.z)).toBe(true);
    expect(w.curr.x).toBeLessThan(526);
    expect(Math.abs(w.curr.y - ground(w.curr.x, w.curr.z)!)).toBeLessThan(0.25);
    go(1, 8);
    expect(physics.insideBarrier(w.curr.x, w.curr.z)).toBe(false);
    expect(w.curr.x).toBeGreaterThan(529);
  });

  it('leaves the ramp open: from the gravel square through the place onto the avenue', () => {
    const ramp = read<PlaceDef>('places/allee-auffahrt.json');
    const at = latLonToWorld(ramp.spawn[0], ramp.spawn[1]);
    expect(physics.insideBarrier(at.x, at.z)).toBe(false);
    // straight towards the ramp, as the arrow shows it, and on to the avenue
    const from = { x: 300, z: -885 };
    const car = new Car(physics, ground, from.x, from.z, Math.atan2(-(at.x - from.x), -(at.z - from.z)));
    drive(car, 1, null);
    let closest = Infinity;
    let minUp = 1;
    for (let f = 0; f < 20 / FIXED_DT && car.position().x < 358; f++) {
      const p = car.position();
      const target = p.x < at.x - 3 ? at : { x: 362, z: -856 };
      const want = Math.atan2(-(target.x - p.x), -(target.z - p.z)) - car.heading();
      const steer = Math.max(-1, Math.min(1, Math.atan2(Math.sin(want), Math.cos(want)) * 2.5));
      drive(car, FIXED_DT, { throttle: car.speed() < 7 ? 1 : 0, steer, handbrake: false });
      closest = Math.min(closest, Math.hypot(p.x - at.x, p.z - at.z));
      minUp = Math.min(minUp, car.upY());
    }
    const end = car.position();
    expect(closest).toBeLessThan(5);
    expect(end.x).toBeGreaterThanOrEqual(358);
    expect(ground(end.x, end.z)!).toBeGreaterThan(43.5);
    expect(minUp).toBeGreaterThan(0.9);
    expect(car.recoveries).toBe(0);
    remove(car);
  });
});
