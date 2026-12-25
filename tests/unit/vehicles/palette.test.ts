// The colours of the cars in the street: the shares, and that a car keeps its own.
import { describe, expect, it } from 'vitest';
import { STREET_COLOURS, isPlain, streetColour } from '../../../src/vehicles/palette';

describe('street colours', () => {
  it('the shares make 100, no colour twice', () => {
    expect(STREET_COLOURS.reduce((s, k) => s + k.share, 0)).toBe(100);
    expect(new Set(STREET_COLOURS.map((k) => k.hex)).size).toBe(STREET_COLOURS.length);
    for (const k of STREET_COLOURS) expect(k.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('the same id has the same colour, also if others were asked for in between', () => {
    const ids = Array.from({ length: 300 }, (_, i) => `traffic ${i}`);
    const first = ids.map((id) => streetColour(id).hex);
    expect([...ids].reverse().map((id) => streetColour(id).hex).reverse()).toEqual(first);
  });

  it.each([['traffic', (i: number) => `traffic ${i}`], ['parked', (i: number) => `car ${(i * 53) % 9973}_${i * 61}`]])('10,000 %s cars show every colour in its share, neighbours repeat no more than by chance', (_, id) => {
    const N = 10_000;
    const seen = Array.from({ length: N }, (_, i) => streetColour(id(i)).hex);
    for (const k of STREET_COLOURS) {
      const p = k.share / 100;
      const got = seen.filter((h) => h === k.hex).length / N;
      expect(Math.abs(got - p), k.name).toBeLessThan(4.5 * Math.sqrt((p * (1 - p)) / N));
    }
    const chance = STREET_COLOURS.reduce((s, k) => s + (k.share / 100) ** 2, 0);
    const twice = seen.filter((h, i) => i > 0 && h === seen[i - 1]).length / N;
    expect(Math.abs(twice - chance)).toBeLessThan(0.02);
  });

  it('knows which are plain', () => {
    expect(isPlain('#dddeda')).toBe(true);
    expect(isPlain('#a9adb0')).toBe(false);
  });
});
