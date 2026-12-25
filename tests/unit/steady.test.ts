import { describe, expect, it } from 'vitest';
import { Steady } from '../../src/core/steady';

/** Seconds until the level changes, or null within `most` seconds. */
const until = (s: Steady, ms: (t: number) => number, most = 120, busy: (t: number) => boolean = () => false): number | null => {
  for (let t = 0; t < most; ) {
    const d = ms(t);
    t += d / 1000;
    if (s.add(d, busy(t))) return t;
  }
  return null;
};

describe('steady picture quality', () => {
  it('leaves a fluent game alone, also with single long pictures', () => {
    expect(until(new Steady(), (t) => (Math.floor(t * 60) % 60 === 0 ? 120 : 16.7))).toBeNull();
  });
  it('goes down after two slow stretches, not before 20 seconds', () => {
    const t = until(new Steady(), () => 33.3)!;
    expect(t).toBeGreaterThan(18);
    expect(t).toBeLessThan(24);
  });
  it('forgives one slow stretch', () => {
    expect(until(new Steady(), (t) => (t > 8 && t < 13 ? 33.3 : 16.7))).toBeNull();
  });
  it('does not judge while the world is loading, nor a stopped window', () => {
    expect(until(new Steady(), () => 33.3, 120, () => true)).toBeNull();
    expect(until(new Steady(), () => 400)).toBeNull();
  });
  it('begins every session at medium', () => {
    const s = new Steady();
    until(s, () => 33.3);
    expect(s.level).toBe('low');
    expect(new Steady().level).toBe('medium');
  });
  it('tries medium again after a fluent minute on low, on a 60 Hz screen too', () => {
    const s = new Steady();
    until(s, () => 33.3);
    const t = until(s, () => 16.7)!;
    expect(t).toBeGreaterThan(59);
    expect(t).toBeLessThan(70);
    expect(s.level).toBe('medium');
  });
  it('tries medium although a long picture comes now and then', () => {
    const s = new Steady();
    until(s, () => 33.3);
    expect(until(s, (t) => (Math.floor(t * 60) % 300 === 0 ? 120 : 16.7))!).toBeLessThan(71);
    expect(s.level).toBe('medium');
  });
  it('stays on low while pictures are slow, many long ones come, or the world loads', () => {
    for (const [ms, busy] of [[() => 24, false], [(t: number) => (Math.floor(t * 60) % 30 === 0 ? 80 : 16.7), false], [() => 16.7, true]] as const) {
      const s = new Steady();
      until(s, () => 33.3);
      expect(until(s, ms, 300, () => busy)).toBeNull();
      expect(s.level).toBe('low');
    }
  });
  it('gives medium its time, then stays on low for the session if it fails within two minutes', () => {
    const s = new Steady();
    until(s, () => 33.3);
    until(s, () => 16.7);
    expect(until(s, () => 33.3)!).toBeGreaterThan(18);
    expect(s.level).toBe('low');
    expect(until(s, () => 16.7, 600)).toBeNull();
  });
  it('does not count the first seconds after its own change, whichever way it went', () => {
    const s = new Steady();
    until(s, () => 33.3);
    expect(until(s, (t) => (t < 7 ? 120 : 16.7))!).toBeLessThan(70); // up, although low began with long pictures
    expect(until(s, (t) => (t < 7 ? 200 : 16.7), 100)).toBeNull(); // medium began worse still, and stays
    expect(s.level).toBe('medium');
  });
  it('may try once more when medium held for longer than two minutes', () => {
    const s = new Steady();
    until(s, () => 33.3);
    until(s, () => 16.7);
    expect(until(s, () => 16.7, 130)).toBeNull();
    expect(until(s, () => 33.3)).not.toBeNull();
    expect(until(s, () => 16.7)).not.toBeNull();
    expect(s.level).toBe('medium');
  });
});
