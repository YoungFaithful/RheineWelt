// Cars and bikes that end up in deep water: the engine dies, they float a moment, drift with the current, go down
// slowly, and are pulled out and put back on the bank where they came from (with whoever still sits in them).
import type { Car } from '../player/car';
import { Boat } from '../vehicles/boat';
import { Aircraft } from '../vehicles/air/aircraft';
import { depthUnder } from './depth';
import type { SwimmerWorld } from './swimmer';

export const AFLOAT = {
  /** Metres of water in which wheels lose the ground. */
  deep: 0.9,
  /** Seconds afloat, and seconds until it is pulled out. */
  floats: 5,
  out: 11,
  /** Metres it lies in the water while it floats, and at the end. */
  draught: 0.75,
  gone: 1.7,
  /** How soon it moves with the water (per second). */
  drag: 0.7,
};

interface Bath {
  t: number;
  /** Its speed at the start of this step. */
  v: { x: number; z: number };
}

export class Afloat {
  private baths = new WeakMap<Car, Bath>();
  /** Where each vehicle was last on dry, level ground. */
  private banks = new WeakMap<Car, { x: number; z: number; heading: number; y?: number }>();

  constructor(private w: Omit<SwimmerWorld, 'bounds'> & { dry(x: number, z: number): { x: number; z: number } | null }) {}

  /** Metres of water under a vehicle; 0 on bridges and land, and for what is at home on the water. What hovers above it is not in it. */
  depth(car: Car): number {
    if (car instanceof Boat) return 0;
    const p = car.position();
    const g = this.w.groundAt(p.x, p.z, p.y - car.rideHeight);
    if (g === null || Math.abs(p.y - car.rideHeight - g) > (car instanceof Aircraft && !this.baths.has(car) ? 0.2 : 0.7) || this.w.firm(p.x, p.z)) return 0;
    return depthUnder(this.w.water(), this.w.groundAt, p.x, p.z);
  }

  /** Is it in water too deep to drive? Then nothing the driver does helps. */
  swims(car: Car): boolean {
    return this.baths.has(car);
  }

  /** Before `car.fixedUpdate`. */
  before(car: Car): void {
    const depth = this.depth(car);
    let bath = this.baths.get(car);
    if (depth < AFLOAT.deep) {
      if (bath) this.baths.delete(car);
      if (depth === 0 && !(car instanceof Boat) && car.onSafeGround()) {
        const p = car.position();
        this.banks.set(car, { x: p.x, z: p.z, heading: car.heading(), y: p.y - car.rideHeight });
      }
      car.sunk = depth === 0 && car.sunk < 0.01 ? 0 : car.sunk + (Math.min(depth, AFLOAT.draught) - car.sunk) * 0.1;
      return;
    }
    if (!bath) this.baths.set(car, (bath = { t: 0, v: { x: 0, z: 0 } }));
    const v = car.body.linvel();
    bath.v = { x: v.x, z: v.z };
  }

  /** Right after `car.fixedUpdate`: water, not wheels. True once: it was pulled out and stands on the bank again. */
  after(car: Car, dt: number): boolean {
    const bath = this.baths.get(car);
    if (!bath) return false;
    bath.t += dt;
    const p = car.position();
    const flow = this.w.water().current(p.x, p.z);
    const k = Math.min(1, AFLOAT.drag * dt);
    const v = car.body.linvel();
    car.body.setLinvel({ x: bath.v.x + (flow.x - bath.v.x) * k, y: v.y, z: bath.v.z + (flow.z - bath.v.z) * k }, true);
    const w = car.body.angvel();
    car.body.setAngvel({ x: w.x, y: w.y * (1 - k), z: w.z }, true);
    const down = Math.max(0, Math.min(1, (bath.t - AFLOAT.floats) / (AFLOAT.out - AFLOAT.floats)));
    const lies = AFLOAT.draught + 0.05 * Math.sin(bath.t * 2) + (AFLOAT.gone - AFLOAT.draught) * down * down;
    car.sunk += (lies - car.sunk) * Math.min(1, dt * 3);
    if (bath.t < AFLOAT.out) return false;
    this.pullOut(car);
    return true;
  }

  /** Back to the bank it came from. */
  pullOut(car: Car): void {
    this.baths.delete(car);
    const p = car.position();
    const bank = this.banks.get(car) ?? { ...(this.w.dry(p.x, p.z) ?? car.safe), heading: car.heading() };
    car.sunk = 0;
    car.placeUpright(bank.x, bank.z, bank.heading, bank.y);
    car.safe = { ...bank };
  }
}
