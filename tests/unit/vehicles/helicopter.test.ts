// The helicopter: lift, hover, tilt, landing on ground and roofs, the edge of the area, the hard mode.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import { FLIGHT, type Helicopter } from '../../../src/vehicles/helicopter';
import { Ground, kmh } from './ground';

beforeAll(initPhysics);

const up = (g: Ground, c: Helicopter, to: number): number => g.run(c, 60, { rise: 1 }, () => c.position().y > to);

describe('helicopter', () => {
  it('stands, winds up, climbs, holds its height hands off and lands softly', () => {
    const g = new Ground();
    const c = g.make<Helicopter>('helicopter');
    expect(c.landed()).toBe(true);
    g.run(c, 1.5, { rise: 1 });
    expect(c.position().y, 'the rotor does not carry yet').toBeLessThan(1.4);
    const secs = up(g, c, 40);
    g.run(c, 3, {});
    const y = c.position().y;
    g.run(c, 10, {});
    expect(Math.abs(c.position().y - y)).toBeLessThan(0.5);
    expect(c.landed()).toBe(false);
    let touch = 0;
    g.run(c, 40, { rise: -1 }, () => {
      if (c.wheelsOnGround() === 0) touch = c.body.linvel().y;
      return c.landed();
    });
    console.log(`40 m in ${secs.toFixed(1)} s, touches down at ${touch.toFixed(2)} m/s`);
    expect(touch).toBeGreaterThan(-1.8);
    expect(c.landed()).toBe(true);
    expect(c.hardLandings).toBe(0);
    expect(c.recoveries).toBe(0);
  });

  it('tilts to move, turns with its nose, stops by itself', () => {
    const g = new Ground();
    const c = g.make<Helicopter>('helicopter', 0, 4000);
    up(g, c, 60);
    g.run(c, 40, { throttle: 1 });
    const top = kmh(c);
    expect(top).toBeGreaterThan(165);
    expect(top).toBeLessThan(200);
    const h = c.heading();
    g.run(c, 1.5, { throttle: 1, steer: 1 });
    expect(c.heading() - h).toBeGreaterThan(0.6);
    expect(Math.abs(c.position().y - 60)).toBeLessThan(8);
    const secs = g.run(c, 40, {}, () => c.speed() < 1);
    console.log(`top ${top.toFixed(0)} km/h, comes to a stop in ${secs.toFixed(1)} s`);
    expect(secs).toBeLessThan(16);
    expect(c.upY()).toBeGreaterThan(0.97);
  });

  it('lands on a roof and stays there; one cannot get out in the air or on an edge', () => {
    const g = new Ground();
    g.block(0, 5, -30, 9, 5, 9);
    const c = g.make<Helicopter>('helicopter', 0, -30);
    c.placeUpright(0, -30, 0, 10);
    g.run(c, 1, null);
    expect(c.landed()).toBe(true);
    up(g, c, 25);
    g.run(c, 4, {});
    expect(c.landed()).toBe(false);
    g.run(c, 30, { rise: -1 }, () => c.landed());
    expect(c.landed()).toBe(true);
    expect(c.position().y).toBeGreaterThan(10.5);
    g.run(c, 10, null);
    expect(c.position().y).toBeGreaterThan(10.5);
    c.placeUpright(8.4, -30, 0, 10);
    g.run(c, 1, null);
    expect(c.landed()).toBe(false);
  });

  it('does not leave the area or the ceiling, and does not fly through a wall', () => {
    const g = new Ground([], { x0: -300, x1: 300, z0: -300, z1: 300 });
    const c = g.make<Helicopter>('helicopter', 0, 0);
    up(g, c, 60);
    let least = 0;
    g.run(c, 40, { throttle: 1 }, () => void (least = Math.min(least, c.position().z)));
    expect(least).toBeGreaterThan(-300);
    let high = 0;
    g.run(c, 40, { rise: 1 }, () => void (high = Math.max(high, c.position().y)));
    expect(high).toBeLessThan(FLIGHT.ceiling + 12);
    const w = new Ground();
    w.block(0, 30, -60, 60, 30, 2);
    const d = w.make<Helicopter>('helicopter', 0, 0);
    up(w, d, 25);
    let far = 0;
    w.run(d, 12, { throttle: 1 }, () => void (far = Math.min(far, d.position().z)));
    expect(far).toBeGreaterThan(-60);
    expect(Number.isFinite(d.position().y)).toBe(true);
  });

  it('hard mode: the tilt stays, the height does not hold itself', () => {
    const g = new Ground();
    const c = g.make<Helicopter>('helicopter', 0, 0);
    up(g, c, 80);
    g.run(c, 3, {});
    c.hard = true;
    g.run(c, 0.5, { throttle: 1 });
    g.run(c, 3, {});
    expect(c.forwardSpeed()).toBeGreaterThan(5);
    const y = c.position().y;
    g.run(c, 3, { rise: -1 });
    expect(c.position().y).toBeLessThan(y - 5);
  });
});
