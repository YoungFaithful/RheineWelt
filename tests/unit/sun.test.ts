// The sun over Düsseldorf by the calendar, and the daylight that goes with its height.
import { describe, expect, it } from 'vitest';
import { daylight } from '../../src/world/look';
import { clockAhead, dayNumber, sunAt, sunPasses } from '../../src/world/sun';

const noon = (day: number): { hour: number; elevation: number; bearing: number } => {
  let best = { hour: 0, elevation: -90, bearing: 0 };
  for (let hour = 10; hour < 15; hour += 1 / 60) if (sunAt(day, hour).elevation > best.elevation) best = { hour, ...sunAt(day, hour) };
  return best;
};

describe('the sun over Düsseldorf', () => {
  it('stands low at Christmas: up at 8:35, down at 16:30', () => {
    const day = dayNumber(2005, 12, 25);
    const { morning, evening } = sunPasses(day);
    expect(morning).toBeCloseTo(8 + 35 / 60, 1);
    expect(evening).toBeCloseTo(16 + 30 / 60, 1);
    expect(noon(day).elevation).toBeGreaterThan(15);
    expect(noon(day).elevation).toBeLessThan(16);
    expect(Math.abs(noon(day).bearing - 180)).toBeLessThan(1);
    expect(sunAt(day, 16.4).bearing).toBeGreaterThan(220); // sets in the south-west
    expect(sunAt(day, 0.5).elevation).toBeLessThan(-55);
  });
  it('stands high in June, by summer time', () => {
    const day = dayNumber(2005, 6, 21);
    expect(clockAhead(day)).toBe(2);
    expect(clockAhead(dayNumber(2005, 3, 26))).toBe(1);
    expect(clockAhead(dayNumber(2005, 3, 27))).toBe(2);
    expect(clockAhead(dayNumber(2005, 10, 30))).toBe(1);
    const { morning, evening } = sunPasses(day);
    expect(morning).toBeCloseTo(5 + 18 / 60, 1);
    expect(evening).toBeCloseTo(21 + 51 / 60, 1);
    expect(noon(day).elevation).toBeCloseTo(62.2, 0);
  });
});

describe('daylight', () => {
  it('is what it was under the high sun of the aerial photo', () => {
    const d = daylight(47);
    for (const c of d.sunShare.toArray()) expect(c).toBeCloseTo(1, 5);
    expect(d.bright).toBeCloseTo(1, 5);
  });
  it('gets weaker and warmer as the sun goes down, without a jump', () => {
    let last = daylight(30);
    for (let up = 29.5; up >= -1; up -= 0.5) {
      const d = daylight(up);
      expect(d.sunShare.g).toBeLessThanOrEqual(last.sunShare.g + 1e-9);
      expect(last.sunShare.g - d.sunShare.g).toBeLessThan(0.1);
      if (up > 0) expect(d.sunShare.r).toBeGreaterThan(d.sunShare.b);
      last = d;
    }
    expect(last.sunShare.r).toBe(0);
    expect(daylight(15.4).env).toBeGreaterThan(0.9 * daylight(47).env);
  });
});
