import { describe, expect, it } from 'vitest';
import { Route } from '../../../src/game/events/carnival/route';

describe('the way of the parade', () => {
  const r = new Route([[0, 0], [0, -100], [100, -100]], 10);

  it('is measured in metres and cuts its corners', () => {
    expect(r.length).toBeGreaterThan(185);
    expect(r.length).toBeLessThan(200);
    for (let m = 1; m <= r.length; m++) {
      const [a, b] = [r.at(m - 1), r.at(m)];
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(1, 1);
    }
  });

  it('knows where it leads and which side is right', () => {
    expect(r.at(20).heading).toBeCloseTo(0);
    expect(r.at(20, 3).x).toBeCloseTo(3);
    expect(r.at(r.length - 20).heading).toBeCloseTo(-Math.PI / 2);
    expect(r.at(r.length - 20, 3).z).toBeCloseTo(-97);
  });

  it('goes straight on before the start and behind the end', () => {
    expect(r.at(-10).z).toBeCloseTo(10);
    expect(r.at(r.length + 10).x).toBeGreaterThan(105);
  });

  it('finds the nearest place', () => {
    const n = r.near(6, -40);
    expect(n.off).toBeCloseTo(6);
    expect(n.metres).toBeCloseTo(40);
  });
});
