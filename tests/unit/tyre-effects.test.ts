// What the tyres leave behind, by ground and weather (src/vehicles/tyre-effects.ts), and the store of marks.
import { describe, expect, it } from 'vitest';
import { Tracks } from '../../src/vehicles/tracks';
import { DUST_MOST, SMOKE_MOST, dustRate, markStrength, smokeRate } from '../../src/vehicles/tyre-effects';

const dry = (name: string) => ({ name, wet: 0, snow: 0 });

describe('tyre effects', () => {
  it('clean driving leaves nothing on a dry road', () => {
    expect(smokeRate(0, dry('asphalt'))).toBe(0);
    expect(markStrength(0.15, dry('asphalt'))).toBe(0);
    expect(dustRate(30, 0, dry('asphalt'))).toBe(0);
  });
  it('a slide smokes and marks a dry road, hardly a wet one, never a lawn or snow', () => {
    expect(smokeRate(1, dry('asphalt'))).toBeGreaterThan(50);
    expect(markStrength(1, dry('asphalt'))).toBeGreaterThan(0.5);
    expect(smokeRate(1, { name: 'asphalt', wet: 0.9, snow: 0 })).toBe(0);
    expect(markStrength(1, { name: 'asphalt', wet: 0.9, snow: 0 })).toBeLessThan(0.2);
    for (const g of [dry('lawn'), { name: 'asphalt', wet: 0, snow: 1 }]) {
      expect(smokeRate(1, g)).toBe(0);
      expect(markStrength(1, g)).toBe(0);
    }
  });
  it('gravel dusts, more in a slide, not in the rain', () => {
    expect(dustRate(15, 0, dry('gravel'))).toBeGreaterThan(5);
    expect(dustRate(15, 1, dry('gravel'))).toBeGreaterThan(2 * dustRate(15, 0, dry('gravel')));
    expect(dustRate(15, 1, { name: 'gravel', wet: 0.8, snow: 0 })).toBe(0);
  });
  it('the fullest slide fits its pool (nothing vanishes half way), and the pools stay small', () => {
    expect(smokeRate(1, dry('asphalt')) * 1.4).toBeLessThanOrEqual(SMOKE_MOST);
    expect(SMOKE_MOST + DUST_MOST).toBeLessThanOrEqual(160);
  });
  it('the store of marks is a ring: it never grows beyond its size', () => {
    const t = new Tracks(0, 0.2, 10);
    for (let i = 0; i < 60; i++) t.put(2, i * 0.5, 0, 0, 0.5);
    expect(t.count).toBe(10);
    t.put(2, 0, 0, 0, 0); // lifted: the next touch starts a new mark instead of a line across the map
    t.put(2, 500, 0, 0, 0.5);
    expect(t.count).toBe(10);
  });
});
