import { describe, expect, it } from 'vitest';
import { Clock, ROUND, hourAt } from '../../src/game/street/clock';
import { FIRST, LAMPS, digits, showTime } from '../../src/world/light-clock';

/** The shader's rule, written once more: is lamp `i` lit? */
const lit = (i: number): boolean => {
  const n = [...LAMPS.low.value.toArray(), ...LAMPS.high.value.toArray()];
  return FIRST.some((f, k) => Math.abs(i - f - (n[k]! - 1) / 2) < n[k]! / 2);
};

describe('light clock of the Rheinturm', () => {
  it('lights as many lamps of each group as the digit says, from the lowest up', () => {
    showTime(18 * 3600 + 21 * 60, 47);
    const on = Array.from({ length: 62 }, (_, i) => i).filter(lit);
    expect(on).toEqual([5, 6, 7, 8, 9, 10, 11, 17, 18, 19, 20, 26, 36, 37, 44, 45, 46, 47, 48, 49, 50, 51, 54]);
    expect(digits(0, 0, 0)).toEqual([0, 0, 0, 0, 0, 0]);
    showTime(0, 0);
    expect(Array.from({ length: 62 }, (_, i) => i).filter(lit)).toEqual([]);
  });

  it('the time it is given fits the light, begins at 14:00, runs forward and closes the round', () => {
    const clock = new Clock();
    const timeOfDay = (seconds: number): number => (clock.hours(seconds) % 24) * 3600;
    const total = ROUND.reduce((s, r) => s + r.minutes * 60, 0);
    let last = timeOfDay(0);
    expect(last).toBe(14 * 3600);
    for (let t = 1; t <= total; t++) {
      const now = timeOfDay(t);
      expect((now - last + 86400) % 86400).toBeLessThan(200);
      last = now;
      const h = now / 3600;
      if (hourAt(t).hour === 'night') expect(h >= 16.5 || h < 8.5).toBe(true);
      if (hourAt(t).hour === 'day') expect(h >= 7.5 && h < 17).toBe(true);
    }
    expect(last).toBeCloseTo(timeOfDay(0), -2);
  });
});
