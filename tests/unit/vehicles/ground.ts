// Test grounds for the vehicles: an endless level plane, water on it, walls and roofs.
import type { WaterShape } from '../../../src/core/types';
import type { Car, CarControls } from '../../../src/player/car';
import { FIXED_DT, G_ALL, G_BUILDING, G_GROUND, Physics, RAPIER, groups } from '../../../src/player/physics';
import { kindOf } from '../../../src/vehicles/kinds';
import { ArticulatedBus } from '../../../src/vehicles/truck';
import { Water } from '../../../src/vehicles/water';

export const BOUNDS = { x0: -6000, x1: 6000, z0: -6000, z1: 6000 };

export class Ground {
  physics = new Physics();
  groundAt = (_x: number, _z: number): number => 0;
  water: Water;

  constructor(shapes: WaterShape[] = [], public bounds = BOUNDS) {
    this.water = new Water(shapes);
    this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(6500, 1, 6500).setTranslation(0, -1, 0).setCollisionGroups(groups(G_GROUND, G_ALL)));
    this.physics.step();
  }

  /** A solid block, its middle at x, y, z. */
  block(x: number, y: number, z: number, hx: number, hy: number, hz: number): void {
    this.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setCollisionGroups(groups(G_BUILDING, G_ALL)));
    this.physics.step();
  }

  make<T extends Car = Car>(kind: string, x = 0, z = 0, heading = 0): T {
    const c = kindOf(kind).make({ physics: this.physics, groundAt: this.groundAt, water: () => this.water, bounds: () => this.bounds }, x, z, heading);
    this.run(c, 1, null);
    return c as T;
  }

  /** `each` ends the run by returning true. Returns the seconds it took. */
  run(car: Car, seconds: number, c: Partial<CarControls> | (() => Partial<CarControls>) | null, each?: (t: number) => boolean | void): number {
    let t = 0;
    for (let f = 0; f < seconds / FIXED_DT; f++) {
      car.fixedUpdate(c && { throttle: 0, steer: 0, handbrake: false, ...(typeof c === 'function' ? c() : c) }, FIXED_DT);
      this.physics.step();
      car.afterStep(FIXED_DT);
      t = (f + 1) * FIXED_DT;
      if (each?.(t)) break;
    }
    return t;
  }
}

export const push = (car: Car, kmh: number): void => {
  const f = car.forward();
  const v = { x: (f.x * kmh) / 3.6, y: 0, z: (f.z * kmh) / 3.6 };
  car.body.setLinvel(v, true);
  if (car instanceof ArticulatedBus) car.rear.setLinvel(v, true);
};
export const kmh = (car: Car): number => car.forwardSpeed() * 3.6;
/** Metres until it stands, from a speed, with full brakes. */
export function stopsIn(g: Ground, car: Car, from: number): number {
  push(car, from);
  const a = { ...car.position() };
  g.run(car, 40, { throttle: -1 }, () => car.forwardSpeed() < 0.8);
  const b = car.position();
  return Math.hypot(b.x - a.x, b.z - a.z);
}
/** Diameter of the circle at walking pace with full lock, measured at the middle of the body. */
export function circle(g: Ground, car: Car): number {
  let [x0, x1] = [Infinity, -Infinity];
  const slowly = (): Partial<CarControls> => ({ steer: 1, throttle: car.forwardSpeed() < 2 ? 0.4 : 0 });
  g.run(car, 8, slowly);
  g.run(car, 45, slowly, () => {
    x0 = Math.min(x0, car.position().x);
    x1 = Math.max(x1, car.position().x);
  });
  return x1 - x0;
}
