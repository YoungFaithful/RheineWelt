// The damage of the player's vehicles by their ids: takes the blows, tells the health, makes whole.
import type { Car } from '../player/car';
import { type Hit, looksAfter } from './look';
import { LIMP, options } from './options';
import { CRASH, type Damage, type What, type Zone, eased, floored, healthOf, hurt, isLimping, killed } from './rules';
import type { Stored } from './stored';

interface Owned {
  id: string;
  kind: string;
  car: Pick<Car, 'damage' | 'body'>;
}

export class Wear {
  /** Seconds a vehicle is still spared after a knock from a rival. */
  private spared = new WeakMap<Owned['car'], number>();
  /** Until when further blows belong to the crash that brought a vehicle to the floor (`options.limp`). */
  private chained = new WeakMap<Owned['car'], number>();
  private time = 0;
  /** `Crash.setSpared`: blows count, but only down to the floor, however fast or often. */
  floor = false;

  constructor(private cars: () => readonly Owned[], private mortal: (kind: string) => boolean, private stored: Stored) {}

  /** Once per step of the physics. */
  step(dt: number): void {
    this.time += dt;
  }

  idOf(car: unknown): string | null {
    return this.cars().find((c) => c.car === car)?.id ?? null;
  }

  /** 1 = sound, 0 = the engine is dead; in the world or put away. An id nobody ever had reads 1. */
  health(id: string): number {
    return healthOf(this.stateOf(id));
  }

  /** Whole again, in the world or put away; false for an id nobody ever had. */
  restore(id: string): boolean {
    const own = this.cars().find((c) => c.id === id);
    if (!own) {
      if (!this.stored.has(id)) return false;
      this.stored.put(id, null);
      return true;
    }
    own.car.damage = null;
    this.spared.delete(own.car);
    return true;
  }

  /** Has dents or a broken lamp, however little that cost. */
  marred(id: string): boolean {
    const d = this.stateOf(id);
    return !!(d?.bent || d?.marks || d?.lamp || d?.flat);
  }

  private stateOf(id: string): Damage | null {
    return (this.cars().find((c) => c.id === id)?.car ?? { damage: this.stored.get(id) }).damage;
  }

  /** What it looks like now, to be given back later: a race begun again starts with the car as it was. */
  snapshot(id: string): () => void {
    const d = this.stateOf(id);
    return () => this.adopt(id, d);
  }

  /** One with less health than `least` (0..1) gets that much, so that it drives; its dents stay. */
  revive(id: string, least: number): void {
    const d = this.stateOf(id);
    if (d && healthOf(d) < least) this.adopt(id, eased(d, 1 - least));
  }

  /** This vehicle has this state from now on: in the world, or when it comes into it. */
  adopt(id: string, damage: Damage | null): void {
    const own = this.cars().find((c) => c.id === id);
    if (!own) return this.stored.put(id, damage);
    own.car.damage = damage;
    this.spared.delete(own.car);
  }

  /** `driven`: by a body that the game moves (a rival, a bus): it costs only so much, and then nothing for a moment. `speed`: m/s before the blow. */
  take(own: Owned, blow: { zone: Zone; strength: number; what: What; driven?: boolean; speed?: number; at?: Hit['at']; way?: Hit['way']; half?: Hit['half']; spread?: Hit['spread'] }): Damage | null {
    const { car, kind } = own;
    if ((this.spared.get(car) ?? 0) > this.time + 1e-6) return car.damage;
    const { most, spare } = CRASH.driven;
    const mortal = this.mortal(kind);
    const before = car.damage;
    car.damage = hurt(before, { ...blow, mass: car.body.mass(), mortal, scale: options.scale, ...(blow.driven && { most }) });
    if (mortal && (options.limp || this.floor)) car.damage = this.limp(car, before, car.damage, blow);
    car.damage = looksAfter(before, car.damage, { ...blow, mass: car.body.mass() });
    if (blow.driven) this.spared.set(car, this.time + spare);
    return car.damage;
  }

  /** A rival brushed it in a race: seen, but it costs next to nothing and never the engine. */
  touch(own: Owned, blow: Pick<Hit, 'zone' | 'strength' | 'at' | 'way' | 'half'>): void {
    const { car } = own;
    const [before, hit] = [car.damage, { ...blow, what: 'car' as const, mass: car.body.mass() }];
    const after = hurt(before, { ...hit, mortal: true, scale: options.scale * 0.3, most: 0.01 });
    car.damage = looksAfter(before, floored(before, after, blow.zone), hit);
  }

  private limp(car: Owned['car'], before: Damage | null, after: Damage, blow: { zone: Zone; strength: number; speed?: number }): Damage {
    const low = isLimping(before);
    const same = (this.chained.get(car) ?? 0) > this.time + 1e-6;
    if (!this.floor && low && !same && blow.strength >= CRASH.bands.heavy) return killed(after, blow.zone);
    const d = this.floor || (blow.speed ?? 0) > LIMP.speed ? floored(before, after, blow.zone) : after;
    if (!low && isLimping(d)) this.chained.set(car, this.time + LIMP.chain);
    return d;
  }
}
