// The winch: hook, lift, carry, set down; what it refuses; what happens to a load that falls or loses its helicopter.
import { beforeAll, describe, expect, it } from 'vitest';
import { createEvents, type GameEvents } from '../../../src/core/events';
import type { Car } from '../../../src/player/car';
import { FIXED_DT, initPhysics } from '../../../src/player/physics';
import { BOX, Box, WINCH, Winch, carLoad, type Offer } from '../../../src/vehicles/air/winch';
import type { Helicopter } from '../../../src/vehicles/helicopter';
import { kindOf } from '../../../src/vehicles/kinds';
import { Ground } from '../vehicles/ground';

beforeAll(initPhysics);

type Down = GameEvents['winch.set_down'];

class Yard {
  g = new Ground();
  heli = this.g.make<Helicopter>('helicopter', 20, 0);
  boxes: Box[] = [];
  cars: { id: string; kind: string; car: Car }[] = [];
  people = 0;
  solid = true;
  toasts: string[] = [];
  down: Down[] = [];
  hinted = false;
  events = createEvents();
  winch: Winch;
  aboard: Helicopter | null = this.heli;

  constructor() {
    this.heli.agile = true;
    this.events.on('toast', (t) => this.toasts.push(t.text));
    this.events.on('winch.set_down', (e) => this.down.push(e));
    this.winch = new Winch({
      events: this.events, physics: this.g.physics, people: () => this.people, isSolid: () => this.solid, hinted: () => this.hinted, setHinted: () => (this.hinted = true),
      offers: (x, z, r): Offer[] => [
        ...this.cars.map((c) => ({ id: c.id, name: 'Auto', top: c.car.position().y - c.car.rideHeight + kindOf(c.kind).height, ...{ x: c.car.position().x, z: c.car.position().z }, take: () => carLoad(c.id, kindOf(c.kind), c.car) })),
        ...this.boxes.map((b) => ({ id: b.id, name: b.name, x: b.curr.x, z: b.curr.z, top: b.curr.y + BOX.y, take: () => b })),
      ].filter((o) => Math.hypot(o.x - x, o.z - z) <= r),
    });
  }

  box(x: number, z: number): Box {
    const b = new Box(`box ${this.boxes.length}`, this.g.physics, { x, y: 0, z, heading: 0 });
    this.boxes.push(b);
    return b;
  }

  car(kind: string, x: number, z: number): Car {
    const car = this.g.make(kind, x, z);
    this.cars.push({ id: `car ${this.cars.length}`, kind, car });
    return car;
  }

  /** As the game does it: winch, helicopter, the other vehicles, physics. */
  run(seconds: number, c: Parameters<Helicopter['fixedUpdate']>[0] | object, each?: () => boolean | void): number {
    let t = 0;
    for (; t < seconds; t += FIXED_DT) {
      this.winch.step(this.aboard, FIXED_DT);
      this.heli.fixedUpdate({ throttle: 0, steer: 0, handbrake: false, ...c }, FIXED_DT);
      for (const { car } of this.cars) car.fixedUpdate(null, FIXED_DT);
      this.g.physics.step();
      this.heli.afterStep(FIXED_DT);
      for (const { car } of this.cars) car.afterStep(FIXED_DT);
      for (const b of this.boxes) b.after(true);
      if (each?.()) break;
    }
    return t;
  }

  /** Over (x, z), hands off. */
  hover(x: number, z: number, y: number): void {
    const { body } = this.heli;
    this.heli.rotor = 1;
    body.setTranslation({ x, y, z }, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.heli.placeAgain();
    this.run(1, {});
  }
}

const topOf = (b: Box): number => b.curr.y + BOX.y;

describe('winch', () => {
  it('hooks a container, lifts it, carries it calmly, sets it down in a place a job has marked', () => {
    const y = new Yard();
    const b = y.box(0, 0);
    y.run(1, {});
    expect(y.winch.action('E')).toBeNull();
    y.hover(0.8, 0, 9);
    expect(y.winch.action('E')?.hint).toBe('E – Container anhängen');
    expect(y.toasts.length, 'the hint, once').toBe(1);
    y.winch.action('E')!.run();
    expect(y.winch.load).toBe(b);
    y.run(8, { rise: 1 });
    expect(b.curr.y - BOX.y, 'in the air').toBeGreaterThan(20);
    expect(y.winch.length).toBe(WINCH.rope);
    let [longest, aside] = [0, 0];
    y.run(12, { throttle: 1 }, () => {
      const h = y.heli.position();
      longest = Math.max(longest, h.y - y.heli.rideHeight + 0.4 - topOf(b));
      aside = Math.max(aside, Math.hypot(h.x - b.curr.x, h.z - b.curr.z));
    });
    const loaded = y.heli.forwardSpeed() * 3.6;
    expect(loaded, 'slower with a load').toBeGreaterThan(90);
    expect(loaded).toBeLessThan(170);
    expect(longest).toBeLessThan(WINCH.rope + 1);
    y.run(12, {});
    const h = y.heli.position();
    const off = Math.hypot(h.x - b.curr.x, h.z - b.curr.z);
    console.log(`with a container ${loaded.toFixed(0)} km/h, swings ${aside.toFixed(1)} m, after hovering ${off.toFixed(2)} m`);
    expect(off).toBeLessThan(0.5);
    y.winch.place('hof', { x: b.curr.x, z: b.curr.z, r: 6 });
    y.run(60, { rise: -0.5 }, () => b.curr.y - BOX.y < 0.3);
    expect(y.winch.drop()).toBe(true);
    y.run(4, { rise: 0.3 });
    expect(y.down).toHaveLength(1);
    expect(y.down[0]).toMatchObject({ kind: 'container', place: 'hof' });
    expect(y.heli.cargo).toBe(0);
    expect(b.resting().y).toBeCloseTo(0, 1);
    expect(y.toasts.length).toBe(1);
  });

  it('lifts a car, puts it on a roof, and the car stands on its wheels there', () => {
    const y = new Yard();
    y.g.block(0, 5, -60, 12, 5, 12);
    const car = y.car('estate', 0, 0);
    y.hover(0, 0, 8);
    expect(y.winch.hook()).toBe(true);
    y.run(6, { rise: 1 });
    expect(car.position().y).toBeGreaterThan(15);
    y.run(30, {}, () => y.heli.speed() < 0.5);
    // to the roof and over its middle
    y.run(40, { throttle: 0.12 }, () => y.heli.position().z < -57);
    y.run(8, {});
    y.run(40, { rise: -0.4 }, () => car.position().y - car.rideHeight < 10.4);
    expect(y.winch.drop()).toBe(true);
    y.run(4, { rise: 0.5 });
    expect(car.position().y - car.rideHeight).toBeGreaterThan(9.8);
    expect(car.wheelsOnGround()).toBeGreaterThanOrEqual(3);
    expect(car.upY()).toBeGreaterThan(0.98);
    expect(car.hangs).toBe(false);
    expect(car.damage ?? { front: 0 }).toMatchObject({ front: 0 });
  });

  it('a car let go from high up is dented, and nobody may stand below', () => {
    const y = new Yard();
    const car = y.car('estate', 0, 0);
    y.hover(0, 0, 8);
    y.winch.hook();
    y.run(4, { rise: 1 });
    y.run(3, {});
    y.people = 1;
    expect(y.winch.drop()).toBe(false);
    expect(y.toasts.at(-1)).toContain('drunter');
    y.people = 0;
    y.solid = false;
    expect(y.winch.drop()).toBe(false);
    y.solid = true;
    expect(y.winch.drop()).toBe(true);
    y.run(8, {});
    console.log(`fell at ${y.down[0]?.fell.toFixed(1)} m/s, damage ${car.damage?.front.toFixed(0)} per side`);
    expect(car.damage!.front).toBeGreaterThan(10);
    expect(y.down[0]!.place).toBeNull();
  });

  it('gives the load back when the pilot is gone, and lets go of one that is stuck', () => {
    const y = new Yard();
    const b = y.box(0, 0);
    y.run(1, {});
    y.hover(0, 0, 9);
    y.winch.hook();
    y.run(5, { rise: 1 });
    y.aboard = null;
    y.run(1, {});
    expect(y.winch.load).toBeNull();
    expect(Math.hypot(b.curr.x, b.curr.z)).toBeLessThan(0.3);
    expect(b.curr.y).toBeLessThan(1.3);

    const s = new Yard();
    const c = s.box(0, 0);
    s.run(1, {});
    s.g.block(0, 4.2, 0, 1.5, 0.3, 0.2); // a beam over it
    s.hover(1.7, 0, 9);
    s.winch.hook();
    s.run(12, { rise: 1 });
    expect(s.winch.load).toBeNull();
    expect(c.curr.y).toBeLessThan(5);
    expect(s.toasts.some((t) => t.includes('Hängt fest'))).toBe(true);
    expect(s.heli.height).toBeGreaterThan(10);
  });

  it('leaves alone what is too far, and flies too fast to hook', () => {
    const y = new Yard();
    y.box(0, 0);
    y.run(1, {});
    y.hover(6, 0, 9);
    expect(y.winch.action('E')).toBeNull();
    y.hover(0, 0, 30);
    expect(y.winch.action('E')).toBeNull();
  });
});
