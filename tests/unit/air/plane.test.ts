// The plane: take-off run, level cruise hands off, turns, stall, landing, no power, the edge of the world.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import type { Plane } from '../../../src/vehicles/air/plane';
import type { Helicopter } from '../../../src/vehicles/helicopter';
import { Ground, kmh, push } from '../vehicles/ground';

beforeAll(initPhysics);

const airborne = (g: Ground, c: Plane, to: number): void => void g.run(c, 60, () => ({ throttle: 1, rise: kmh(c) > 90 ? 0.6 : 0 }), () => c.height > to);

describe('plane', () => {
  it('takes off on a strip, climbs, flies level hands off', () => {
    const g = new Ground();
    const c = g.make<Plane>('plane');
    expect(c.landed()).toBe(true);
    g.run(c, 40, () => ({ throttle: 1, rise: kmh(c) > 88 ? 0.6 : 0 }), () => c.height > 2);
    const run = -c.position().z;
    airborne(g, c, 60);
    g.run(c, 6, {});
    const y = c.position().y;
    g.run(c, 20, {});
    console.log(`off the ground after ${run.toFixed(0)} m, level at ${kmh(c).toFixed(0)} km/h, height change ${(c.position().y - y).toFixed(1)} m in 20 s`);
    expect(run).toBeLessThan(230);
    expect(Math.abs(c.position().y - y)).toBeLessThan(12);
    expect(kmh(c)).toBeGreaterThan(120);
    expect(c.recoveries).toBe(0);
  });

  it('banks into its turn and comes level again; top speed', () => {
    const g = new Ground();
    const c = g.make<Plane>('plane');
    airborne(g, c, 80);
    let [turned, last] = [0, c.heading()];
    const y = c.position().y;
    g.run(c, 8, { steer: 1, throttle: 0.4 }, () => {
      const d = c.heading() - last;
      turned += Math.atan2(Math.sin(d), Math.cos(d));
      last = c.heading();
    });
    console.log(`turns ${((turned * 180) / Math.PI).toFixed(0)}° in 8 s, height ${(c.position().y - y).toFixed(1)} m`);
    expect(turned).toBeGreaterThan(1.6);
    expect(c.upY()).toBeLessThan(0.85);
    g.run(c, 4, {});
    expect(c.upY()).toBeGreaterThan(0.97);
    g.run(c, 40, { throttle: 1 });
    console.log(`top ${kmh(c).toFixed(0)} km/h`);
    expect(kmh(c)).toBeGreaterThan(190);
    expect(kmh(c)).toBeLessThan(250);
  });

  it('stalls gently and lands by itself without gas; brakes to a stop', () => {
    const g = new Ground();
    const c = g.make<Plane>('plane');
    airborne(g, c, 60);
    let stalled = false;
    let least = 0;
    g.run(c, 60, { throttle: -1, rise: 1 }, () => {
      stalled ||= c.stalling;
      least = Math.min(least, c.body.linvel().y);
      return c.wheelsOnGround() >= 3;
    });
    console.log(`stalled ${stalled}, fastest way down ${least.toFixed(1)} m/s`);
    expect(stalled).toBe(true);
    expect(c.upY()).toBeGreaterThan(0.7);
    g.run(c, 25, { throttle: -1 }, () => c.landed());
    expect(c.landed()).toBe(true);
    expect(c.recoveries).toBe(0);
  });

  it('a proper landing: gas off, shallow, no hard landing', () => {
    const g = new Ground();
    const c = g.make<Plane>('plane');
    airborne(g, c, 40);
    g.run(c, 5, {});
    let touch = 0;
    g.run(c, 60, () => ({ throttle: -0.5, rise: c.height > 6 ? -0.15 : 0.15 }), () => {
      if (c.wheelsOnGround() === 0) touch = c.body.linvel().y;
      return c.wheelsOnGround() >= 3;
    });
    const z = c.position().z;
    g.run(c, 25, { throttle: -1 }, () => c.landed());
    console.log(`touches down at ${touch.toFixed(1)} m/s, rolls ${(z - c.position().z).toFixed(0)} m`);
    expect(c.hardLandings).toBe(0);
    expect(c.landed()).toBe(true);
  });

  it('turns back at the edge of the world, as the helicopter stops there', () => {
    const g = new Ground();
    const c = g.make<Plane>('plane');
    c.builtAt = (_x, z) => z > -2500;
    airborne(g, c, 80);
    let north = 0;
    g.run(c, 90, { throttle: 0.6 }, () => void (north = Math.min(north, c.position().z)));
    console.log(`plane gets to ${(2500 + north).toFixed(0)} m before the edge`);
    expect(north).toBeGreaterThan(-2500);
    const h = new Ground();
    const d = h.make<Helicopter>('helicopter');
    d.builtAt = (_x, z) => z > -900;
    h.run(d, 60, { rise: 1 }, () => d.height > 50);
    north = 0;
    h.run(d, 60, { throttle: 1 }, () => void (north = Math.min(north, d.position().z)));
    console.log(`helicopter gets to ${(900 + north).toFixed(0)} m before the edge`);
    expect(north).toBeGreaterThan(-880);
    expect(north).toBeLessThan(-600);
    h.run(d, 20, { throttle: -1 });
    expect(d.position().z, 'and it can fly away again').toBeGreaterThan(-700);
  });

  it('a wall at speed bends it and the engine coughs; it comes down and stays in one piece', () => {
    const g = new Ground();
    g.block(0, 30, -400, 60, 30, 3);
    const c = g.make<Helicopter>('helicopter');
    g.run(c, 60, { rise: 1 }, () => c.height > 25);
    let weakest = 1;
    g.run(c, 25, { throttle: 1 }, () => void (weakest = Math.min(weakest, c.vigour())));
    console.log(`after the wall: damage ${JSON.stringify(c.damage)}, weakest ${weakest.toFixed(2)}`);
    expect(c.damage?.front ?? 0).toBeGreaterThan(15);
    expect(weakest).toBeLessThan(0.5);
    expect(c.position().z).toBeGreaterThan(-400);
    g.run(c, 60, { rise: -1 }, () => c.landed());
    expect(c.landed()).toBe(true);
  });

  it('a wreck of a helicopter comes down hard, but it comes down', () => {
    const g = new Ground();
    const c = g.make<Helicopter>('helicopter');
    g.run(c, 60, { rise: 1 }, () => c.height > 60);
    c.damage = { front: 100, rear: 100, left: 100, right: 100 };
    let v = 0;
    g.run(c, 60, { rise: 1 }, () => {
      if (c.wheelsOnGround() === 0) v = c.body.linvel().y;
      return c.landed();
    });
    console.log(`without its engine it touches down at ${v.toFixed(1)} m/s`);
    expect(c.landed()).toBe(true);
    expect(c.hardLandings).toBe(1);
    push(c, 0);
  });
});
