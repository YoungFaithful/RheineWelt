import { describe, expect, it } from 'vitest';
import { MOST_CARS, Names, carLevel, choose, doppler, passRush, rivalVoicing, voicingOf, type Heard } from '../../src/audio/world/passing';
import { KINDS } from '../../src/traffic/kinds';
import { BUS, LONG_BUS } from '../../src/traffic/bus';

const hatch = voicingOf('car_hatch_a')!;
const none = new Set<string>();
const at = (key: string, distance: number, voicing = hatch): Heard => ({ key, distance, voicing });
const keys = (all: Heard[], playing = none): string[] => choose(all, playing).map((c) => c.key);

describe('which of the other cars are heard', () => {
  it('takes the nearest, never more than five, and none out of reach', () => {
    const street = Array.from({ length: 30 }, (_, i) => at(`t${i}`, 80 - i * 2.5));
    expect(MOST_CARS).toBeLessThanOrEqual(6);
    expect(keys(street)).toEqual(['t29', 't28', 't27', 't26', 't25']);
    expect(keys([at('far', hatch.reach)])).toEqual([]);
  });

  it('prefers a rival to traffic at the same distance, and hears him from further away', () => {
    const rival = rivalVoicing(undefined, 0);
    const cars = Array.from({ length: 5 }, (_, i) => at(`t${i}`, 20 + i));
    expect(keys([...cars, at('rival', 30, rival)])[0]).toBe('rival');
    expect(keys([at('t', 150), at('rival', 150, rival)])).toEqual(['rival']);
  });

  it('does not flip between two cars that are equally near', () => {
    const cars = Array.from({ length: 6 }, (_, i) => at(`t${i}`, i < 4 ? 8 : 20 + (i - 4) * 0.5));
    expect(keys(cars)).toContain('t4');
    expect(keys(cars, new Set(['t5']))).toContain('t5');
    expect(keys(cars, new Set(['t5']))).not.toContain('t4');
  });
});

describe('how loud and how high', () => {
  it('falls with the distance, without a step, to silence at the reach', () => {
    expect(carLevel(0, 90)).toBe(1);
    expect(carLevel(6, 90)).toBe(1);
    expect(carLevel(12, 90)).toBeCloseTo(0.5);
    let before = 1;
    for (let d = 0; d <= 91; d += 0.5) {
      const l = carLevel(d, 90);
      expect(l).toBeLessThanOrEqual(before);
      expect(before - l).toBeLessThan(0.1);
      before = l;
    }
    expect(carLevel(89.9, 90)).toBeLessThan(0.001);
    expect(carLevel(90, 90)).toBe(0);
  });

  it('rises in pitch as it comes, falls as it goes, within bounds', () => {
    expect(doppler(0)).toBe(1);
    expect(doppler(-30)).toBeCloseTo(343 / 313);
    expect(doppler(30)).toBeCloseTo(343 / 373);
    for (const v of [-500, -90, 90, 500]) {
      expect(doppler(v)).toBeGreaterThanOrEqual(0.75);
      expect(doppler(v)).toBeLessThanOrEqual(1.36);
    }
  });

  it('adds a rush only when somebody goes by close and much faster', () => {
    expect(passRush(3, 40)).toBeGreaterThan(0.7);
    expect(passRush(3, 5)).toBe(0); // side by side in a race
    expect(passRush(30, 60)).toBe(0);
  });
});

describe('the voices', () => {
  it('has one for every car and bus of the traffic, and leaves bicycles to their own', () => {
    for (const k of KINDS) expect(voicingOf(k.id), k.id).not.toBeNull();
    for (const k of [BUS, LONG_BUS]) expect(voicingOf(k.id)!.engine).toBe('engine_bus');
    expect(voicingOf('school')).toBeNull();
  });

  it('makes rivals louder and higher than the street', () => {
    for (let i = 0; i < 6; i++) {
      const r = rivalVoicing(undefined, i);
      expect(r.loud).toBeGreaterThan(2 * hatch.loud);
      expect(r.pitch).toBeGreaterThan(1);
    }
    expect(rivalVoicing('saloon_diesel', 0).engine).toBe('engine_diesel_van');
    expect(rivalVoicing('wedge_v10', 0).pitch).toBeGreaterThan(1.3);
  });

  it('keeps the name of a rival from look to look, also when the list changes', () => {
    const names = new Names();
    const car = (x: number, speed = 50): { x: number; z: number; heading: number; speed: number } => ({ x, z: 0, heading: 0, speed });
    const [a, b] = names.name([car(0), car(10)], 0.05);
    expect(a).not.toBe(b);
    expect(names.name([car(12.5), car(2.5)], 0.05)).toEqual([b, a]);
    expect(names.name([car(15)], 0.05)).toEqual([b]);
    expect([a, b]).not.toContain(names.name([car(500), car(17.5)], 0.05)[0]);
  });
});
