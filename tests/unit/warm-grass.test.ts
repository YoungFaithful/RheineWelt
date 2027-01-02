import { expect, it } from 'vitest';
import { varietyPars } from '../../src/world/ground-variety';
import { SURFACE_LOOK } from '../../src/world/surfaces';
import { GRASS_HUE, warmGrass } from '../../src/world/vegetation/grass';

const inside = ([r, g, b]: readonly number[]): boolean => r! >= g! * GRASS_HUE.red && b! <= g! * GRASS_HUE.blue;

it('the blades keep to the same shares as the ground they stand on', () => {
  const ground = varietyPars(['lawn', 'meadow']);
  expect(ground).toContain(`min( c.b, c.g * ${GRASS_HUE.blue} )`);
  expect(ground).toContain(`clamp( c.r, c.g * ${GRASS_HUE.red},`);
});
it('the lawn and the meadow themselves stay as they are, a blue shadow does not', () => {
  for (const k of ['lawn', 'meadow'] as const) expect(inside(SURFACE_LOOK[k].colour), k).toBe(true);
  expect(inside([0.015, 0.056, 0.07])).toBe(false);
});
it('switched off, the shader has no trace of it', () => {
  expect(warmGrass(false)).toBe('');
  expect(warmGrass(true)).toContain('max(g.r');
});
