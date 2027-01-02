import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Clock, ROUND, hourAt } from '../../src/game/street/clock';
import { BETWEEN, COUNT, FIRST, LAMPS, digits, lampsInPlace, showTime } from '../../src/world/light-clock';

/** The shader's rule, written once more: is lamp `i` lit? */
const lit = (i: number): boolean => {
  const n = [...LAMPS.low.value.toArray(), ...LAMPS.high.value.toArray()];
  return FIRST.some((f, k) => Math.abs(i - f - (n[k]! - 1) / 2) < n[k]! / 2);
};

describe('light clock of the Rheinturm', () => {
  it('lights as many lamps of each group as the digit says, from the lowest up', () => {
    showTime(18 * 3600 + 21 * 60, 47);
    const on = Array.from({ length: 62 }, (_, i) => i).filter(lit);
    expect(on).toEqual([11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 28, 38, 39, 45, 46, 47, 48, 49, 50, 51, 52, 55]);
    expect(digits(0, 0, 0)).toEqual([0, 0, 0, 0, 0, 0]);
    showTime(0, 0);
    expect(Array.from({ length: 62 }, (_, i) => i).filter(lit)).toEqual([]);
  });

  it('has one dark porthole between units and tens and two between the groups, as the real one', () => {
    const last = FIRST.map((f, k) => f + COUNT[k]! - 1);
    expect(FIRST.slice(1).map((f, k) => f - last[k]! - 1)).toEqual([1, 2, 1, 2, 1]);
    const lamps = FIRST.flatMap((f, k) => Array.from({ length: COUNT[k]! }, (_, i) => f + i));
    expect(lamps).toHaveLength(39);
    expect([...lamps, ...BETWEEN].sort((a, b) => a - b)).toEqual(Array.from({ length: 46 }, (_, i) => 11 + i));
  });

  /** Corners at heights above the yard, on the side of the clock, with their pane coordinates. */
  const model = (corners: [height: number, r: number, hue: number, power: number][]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const a = (48 * Math.PI) / 180;
    g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([h, r]) => [r * Math.cos(a), 34.7 + h, -r * Math.sin(a)]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(([, , hue, power]) => [hue * 4096, power * 4096]), 2));
    return g;
  };
  const place = (g: THREE.BufferGeometry, i: number): number => Math.round((g.getAttribute('uv').getY(i) / 4096) * 8);

  it('moves the lamps and the red rings of the simple model baked earlier, once', () => {
    const g = model([[13 + 2.45 * 5, 7.65, 4.25, 5 / 8], [13 + 2.45 * 55, 4.45, 4.25, 55 / 8], [73, 6.2, 6, 7.9], [188.5, 14, 6, 7.9], [13 + 2.45 * 20, 6.5, 4.25, 20 / 8]]);
    expect(lampsInPlace(g, new THREE.Matrix4())).toBe(true);
    expect([place(g, 0), place(g, 1), place(g, 4)]).toEqual([11, 56, 24]);
    expect(lampsInPlace(g, new THREE.Matrix4())).toBe(false);
    const at = g.getAttribute('position');
    expect(at.getY(0) - 34.7).toBeCloseTo(13 + 2.45 * 11);
    expect(Math.hypot(at.getX(0), at.getZ(0))).toBeLessThan(8.2);
    expect(at.getY(2) - 34.7).toBeCloseTo(79.45);
    expect(at.getY(3) - 34.7).toBeCloseTo(188.5);
  });

  it('only numbers the lenses of the detailed model, and leaves a new one alone', () => {
    const g = model([[13 + 2.45 * 5, 7.6, 4.25, 5 / 8], [13 + 2.45 * 14, 6.9, 4, 0.05], [13 + 2.45 * 20, 6.4, 4.25, 20 / 8], [13 + 2.45 * 30, 6.1, 4, 0.05], [30, 7.5, 4, 0.4]]);
    expect(lampsInPlace(g, new THREE.Matrix4())).toBe(true);
    expect([0, 1, 2, 3].map((i) => place(g, i))).toEqual([5, 14, 20, 30]);
    expect(g.getAttribute('uv').getX(4)).toBe(4 * 4096);
    expect(g.getAttribute('position').getY(1) - 34.7).toBeCloseTo(47.3);
    expect(lampsInPlace(g, new THREE.Matrix4())).toBe(false);
  });

  it('gives the lenses of a newly baked detailed model what they need to grow, and moves nothing', () => {
    const g = model([[13, 7.9, 4.25, 0], [13 + 2.45 * 14 + 0.3, 6.9, 4.25, 14 / 8], [30, 7.5, 4, 0.4]]);
    const before = [...g.getAttribute('position').array];
    expect(lampsInPlace(g, new THREE.Matrix4())).toBe(false);
    expect([...g.getAttribute('position').array]).toEqual(before);
    expect([place(g, 1), g.getAttribute('uv').getX(2), g.getAttribute('uv').getY(2)]).toEqual([14, 4 * 4096, expect.closeTo(0.4 * 4096, 1)]);
    expect(g.getAttribute('uv').getX(1) / 4096).toBeCloseTo(4.25 + 0.004 + 0.01, 3); // straight above its middle: a quarter round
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
