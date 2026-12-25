// The camera behind the car (src/player/chase.ts): how it answers to speed, gas and brake.
import { describe, expect, it } from 'vitest';
import { CHASE, Chase } from '../../src/player/chase';

const STEP = 1 / 60;
/** `accel` m/s² from `v` for so many seconds. */
function drive(c: Chase, v: number, accel: number, seconds: number, nitro = 0): number {
  for (let t = 0; t < seconds; t += STEP) {
    v += accel * STEP;
    c.feel(v, STEP);
    c.update(v, nitro, STEP);
  }
  return v;
}

describe('the camera behind the car', () => {
  it('opens in step with the speed and stops at its widest', () => {
    const at = (kmh: number, nitro = 0): number => {
      const c = new Chase();
      drive(c, kmh / 3.6, 0, 4, nitro);
      return c.wide;
    };
    expect(at(50)).toBeCloseTo(at(100) / 2, 1);
    expect(at(100)).toBeGreaterThan(9);
    expect(at(300, 1)).toBeLessThanOrEqual(CHASE.widest);
    expect(at(100, 1)).toBeGreaterThan(at(100) + 4);
  });

  it('falls back under gas, closes up under braking, comes to rest again', () => {
    const c = new Chase();
    let v = drive(c, 5, 5, 2);
    expect(c.back).toBeGreaterThan(0.35);
    v = drive(c, v, -9, 1.2);
    expect(c.back).toBeLessThan(-0.35);
    drive(c, v, 0, 3);
    expect(Math.abs(c.back)).toBeLessThan(0.02);
  });

  it('a crash or being put elsewhere does not throw it', () => {
    const c = new Chase();
    drive(c, 40, 0, 1);
    c.feel(0, STEP); // 40 m/s gone in one step
    c.update(0, 0, STEP);
    expect(Math.abs(c.back)).toBeLessThan(0.05);
    c.feel(30, STEP, true);
    c.update(30, 0, STEP);
    expect(Math.abs(c.back)).toBeLessThan(0.1);
  });

  it('sits lower when fast, not in a parking space', () => {
    const c = new Chase();
    drive(c, 5, 0, 2);
    expect(c.low).toBe(0);
    drive(c, 35, 0, 3);
    expect(c.low).toBeCloseTo(CHASE.low, 2);
  });
});
