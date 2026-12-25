// Bicycle, BMX, mopeds, motorbike: speeds, brakes, hop, sprint, slide, wheelie and falling off.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../../../src/player/physics';
import type { TwoWheeler } from '../../../src/vehicles/two-wheeler';
import { Ground, circle, kmh, push, stopsIn } from './ground';

beforeAll(initPhysics);

const TOP: Record<string, [number, number]> = { bicycle: [22, 28], bmx: [19, 26], moped: [42, 47], moped_tuned: [66, 73], motorbike: [155, 170] };
const STOP: Record<string, [from: number, least: number, most: number]> = { bicycle: [25, 4, 9], bmx: [25, 4, 9], moped: [45, 9, 20], moped_tuned: [70, 20, 45], motorbike: [100, 35, 60] };

describe('two wheels', () => {
  it.each(Object.keys(TOP))('%s: top speed, brakes, turning circle, always upright', (id) => {
    const g = new Ground();
    const c = g.make<TwoWheeler>(id, 0, 5000);
    expect(c.wheelsOnGround()).toBe(4);
    expect(Math.abs(c.position().y - c.rideHeight), 'stands at its ride height').toBeLessThan(0.04);
    let up = 1;
    g.run(c, 70, { throttle: 1 }, () => void (up = Math.min(up, c.upY())));
    const top = kmh(c);
    expect(Math.abs(c.position().x)).toBeLessThan(3);
    const stop = stopsIn(g, c, STOP[id]![0]);
    g.run(c, 2, { handbrake: true });
    const round = circle(g, c);
    console.log(`${id}: top ${top.toFixed(1)} km/h, stops from ${STOP[id]![0]} in ${stop.toFixed(1)} m, circle ${round.toFixed(1)} m, upright ${up.toFixed(3)}`);
    expect(top).toBeGreaterThan(TOP[id]![0]);
    expect(top).toBeLessThan(TOP[id]![1]);
    expect(stop).toBeGreaterThan(STOP[id]![1]);
    expect(stop).toBeLessThan(STOP[id]![2]);
    expect(round).toBeGreaterThan(1.5);
    expect(round).toBeLessThan(6);
    expect(up).toBeGreaterThan(0.99);
    expect(c.recoveries).toBe(0);
    expect(c.lying).toBe(false);
  });

  it.each(['bicycle', 'bmx'])('%s: a sprint is faster, costs breath and comes back', (id) => {
    const g = new Ground();
    const c = g.make<TwoWheeler>(id, 0, 3000);
    let fast = 0;
    g.run(c, 14, { throttle: 1, extra: true }, () => void (fast = Math.max(fast, kmh(c))));
    expect(fast).toBeGreaterThan(29);
    expect(fast).toBeLessThan(40);
    expect(c.stamina).toBeLessThan(0.1);
    expect(c.cadence).toBeGreaterThan(3);
    g.run(c, 25, { throttle: 1 });
    expect(c.stamina).toBeGreaterThan(0.7);
    expect(kmh(c)).toBeLessThan(28);
  });

  it.each([['bicycle', 0.1, 0.3], ['bmx', 0.35, 0.75]] as const)('%s: a tap hops, no fall from it', (id, least, most) => {
    const g = new Ground();
    const c = g.make<TwoWheeler>(id, 0, 1000);
    push(c, 15);
    g.run(c, 0.1, { extra: true });
    const y0 = c.position().y;
    let y = 0;
    g.run(c, 1.5, { throttle: 0 }, () => void (y = Math.max(y, c.position().y - y0)));
    console.log(`${id}: hop ${y.toFixed(2)} m`);
    expect(c.hops).toBe(1);
    expect(y).toBeGreaterThan(least);
    expect(y).toBeLessThan(most);
    expect(c.lying).toBe(false);
    expect(c.wheelsOnGround()).toBeGreaterThan(2);
  });

  it.each(['bicycle', 'moped', 'motorbike'])('%s: the locked rear wheel swings round in a turn, straight ahead it only brakes', (id) => {
    const g = new Ground();
    const c = g.make<TwoWheeler>(id, 0, 1000);
    const v = id === 'bicycle' ? 24 : 40;
    push(c, v);
    g.run(c, 1.2, { handbrake: true });
    const straight = Math.abs(c.slipAngle());
    c.placeUpright(0, 1000, 0);
    g.run(c, 0.5, null);
    push(c, v);
    let slip = 0;
    g.run(c, 1.6, { steer: 1, handbrake: true }, () => void (slip = Math.max(slip, Math.abs(c.slipAngle()))));
    console.log(`${id}: tail ${(slip * 57.3).toFixed(0)}°, straight ${(straight * 57.3).toFixed(0)}°, lean ${(c.lean.roll * 57.3).toFixed(0)}°`);
    expect(slip).toBeGreaterThan(0.2);
    expect(straight).toBeLessThan(0.08);
  });

  it('leans into the turn: to the left in a left turn', () => {
    const g = new Ground();
    const c = g.make<TwoWheeler>('motorbike', 0, 1000);
    push(c, 50);
    g.run(c, 0.7, { throttle: 0.4, steer: 1 });
    expect(c.lean.roll).toBeLessThan(-0.25);
    expect(c.lean.roll).toBeGreaterThan(-0.9);
  });

  it('motorbike: the front wheel comes up and down again', () => {
    const g = new Ground();
    const c = g.make<TwoWheeler>('motorbike', 0, 1000);
    g.run(c, 1.5, { throttle: 1, extra: true });
    expect(c.wheelie).toBeGreaterThan(0.4);
    g.run(c, 1.5, { throttle: 1 });
    expect(c.wheelie).toBeLessThan(0.05);
  });

  it('a wall throws the rider off, softly touching it does not; then one can get on again', () => {
    const g = new Ground();
    g.block(0, 1, 0, 6, 2, 0.5);
    const c = g.make<TwoWheeler>('bicycle', 0, 12);
    push(c, 7);
    g.run(c, 6, { throttle: 0.1 });
    expect(c.lying).toBe(false);
    c.placeUpright(0, 12, 0);
    g.run(c, 0.5, null);
    push(c, 28);
    g.run(c, 3, { throttle: 1 }, () => c.lying);
    expect(c.lying).toBe(true);
    expect(c.thrown).not.toBeNull();
    g.run(c, 1, null);
    expect(c.lean.roll).toBeLessThan(-1.2);
    expect(c.position().z).toBeGreaterThan(0.5);
    c.pickUp();
    g.run(c, 1, null);
    expect(c.lean.roll).toBeGreaterThan(-0.2);
  });

  it('a low kerb-high step at speed is ridden over', () => {
    const g = new Ground();
    g.block(0, 0.06, -200, 5, 0.06, 200); // 12 cm
    const c = g.make<TwoWheeler>('bicycle', 0, 12);
    push(c, 20);
    g.run(c, 4, { throttle: 1 });
    console.log(`kerb: z ${c.position().z.toFixed(1)}, lying ${c.lying}`);
    expect(c.lying).toBe(false);
    expect(c.position().z).toBeLessThan(-5);
  });
});
