import { describe, expect, it } from 'vitest';
import { CLUSTERS } from '../../../src/vehicles/instruments';
import { angleOf } from '../../../src/vehicles/instruments/draw';
import { kindOf } from '../../../src/vehicles/kinds';

describe.each(Object.entries(CLUSTERS))('instrument panel of %s', (id, c) => {
  it('has a speed dial that reaches the car\'s full scale', () => {
    const speed = c.dials.find((d) => d.shows === 'speed')!;
    expect(speed.most).toBeGreaterThanOrEqual(kindOf(id).scaleKmh);
  });

  it('fits the hood and keeps everything within its edge', () => {
    const [w, h] = c.size;
    expect(w).toBeLessThanOrEqual(0.4);
    expect(h).toBeLessThanOrEqual(0.16);
    for (const d of c.discs) {
      const r = d.r + (d.rim?.wide ?? 0);
      expect(Math.abs(d.x) + r).toBeLessThanOrEqual(w / 2 + 1e-6);
      expect(Math.abs(d.y) + r).toBeLessThanOrEqual(h / 2 + 1e-6);
    }
    for (const f of [...c.lamps.map((l) => ({ ...l, wide: l.size, high: l.size })), ...c.fields]) {
      expect(Math.abs(f.x) + f.wide / 2).toBeLessThan(w / 2);
      expect(Math.abs(f.y) + f.high / 2).toBeLessThan(h / 2);
    }
  });

  it('turns every needle one way only', () => {
    for (const d of c.dials) {
      const at = Array.from({ length: 21 }, (_, i) => angleOf(d, d.least + ((d.most - d.least) * i) / 20));
      const way = Math.sign(d.to - d.from);
      for (let i = 1; i < at.length; i++) expect(Math.sign(at[i]! - at[i - 1]!)).toBe(way);
    }
  });
});
