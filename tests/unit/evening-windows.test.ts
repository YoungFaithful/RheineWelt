import { describe, expect, it } from 'vitest';
import { homeShare, windowHour } from '../../src/world/night/evening';

describe('light behind the windows', () => {
  it('is widespread at eight in the evening and rare at three at night', () => {
    expect(homeShare(20)).toBeGreaterThan(0.4);
    expect(homeShare(3)).toBeLessThan(0.06);
    expect(homeShare(3)).toBeGreaterThan(0.01);
  });

  it('only falls from seven in the evening to half past three, without a jump at midnight', () => {
    for (let h = 19; h < 27.4; h += 0.1) expect(homeShare(h + 0.1)).toBeLessThanOrEqual(homeShare(h) + 1e-9);
    expect(homeShare(23.999)).toBeCloseTo(homeShare(0), 2);
  });

  it('goes by the clock, and by the light where the night was asked for at noon or there is no clock', () => {
    expect(windowHour(1, 3)).toBe(3);
    expect(windowHour(1, 12)).toBe(20);
    expect(windowHour(1, null)).toBe(20);
    expect(windowHour(0.3, null)).toBeCloseTo(17.25);
  });
});
