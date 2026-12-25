import { expect, it } from 'vitest';
import { WIND, stirs, strengthOf } from '../../../src/vehicles/air/rotor-wind';
import { ROTOR_SLAP, rotorSlap } from '../../../src/vehicles/air/sound';

it('the wind needs a turning rotor near the ground', () => {
  expect(strengthOf(1, 0)).toBe(1);
  expect(strengthOf(0.5, 0)).toBe(0.25);
  expect(strengthOf(1, WIND.reach)).toBe(0);
});

it('dust from dry loose ground, white from water, snow and puddles, nothing from roofs', () => {
  const of = (name: string, wet = 0, snow = 0) => stirs({ name, wet, snow });
  expect(of('soil').dust).toBeGreaterThan(of('asphalt').dust);
  expect(of('soil', 1).dust).toBe(0);
  expect(of('water')).toEqual({ dust: 0, white: 1 });
  expect(of('lawn', 0, 1).white).toBeGreaterThan(0.5);
  expect(of('building')).toEqual({ dust: 0, white: 0 });
});

it('the slap: ten claps, never too loud, silent at the join', () => {
  const { rate, data } = rotorSlap();
  expect(data.length / rate).toBeCloseTo(ROTOR_SLAP.length, 3);
  let top = 0;
  for (const v of data) top = Math.max(top, Math.abs(v));
  expect(top).toBeGreaterThan(0.4);
  expect(top).toBeLessThanOrEqual(0.8);
  expect(Math.abs(data[0]!)).toBeLessThan(0.02);
  expect(Math.abs(data[data.length - 1]!)).toBeLessThan(0.02);
});
