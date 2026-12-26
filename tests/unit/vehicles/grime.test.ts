// The dirt on buses and trams follows the weather.
import { expect, it } from 'vitest';
import { GrimeState } from '../../../src/vehicles/grime/state';

const RAIN = { rain: 0.6, wet: 1, snowCover: 0 };
const STORM = { rain: 1, wet: 1, snowCover: 0 };
const DRY = { rain: 0, wet: 0, snowCover: 0 };
const run = (g: GrimeState, w: typeof RAIN, seconds: number, step = 0.5): GrimeState => {
  for (let t = 0; t < seconds; t += step) g.step(step, w);
  return g;
};

it('builds up in ten minutes of rain and is wet', () => {
  const g = run(new GrimeState(), RAIN, 600);
  expect(g.now.mud).toBeGreaterThan(0.85);
  expect(g.now.dry).toBeLessThan(0.05);
  expect(g.now.dust).toBeLessThan(0.2);
});

it('a cloudburst takes part of it off, not all', () => {
  const g = run(new GrimeState(), RAIN, 600);
  const was = g.now.mud;
  run(g, STORM, 400);
  expect(g.now.mud).toBeLessThan(was - 0.1);
  expect(g.now.mud).toBeGreaterThan(0.5);
});

it('is dry the next day, with drip lines, and mostly still there', () => {
  const g = run(run(new GrimeState(), RAIN, 600), DRY, 24 * 120);
  expect(g.now.dry).toBeGreaterThan(0.95);
  expect(g.now.mud).toBeGreaterThan(0.6);
  expect(g.now.drips).toBeGreaterThan(0.5);
});

it('one long step ends where many short ones do', () => {
  const [a, b] = [run(new GrimeState(), RAIN, 600), new GrimeState()];
  b.step(600, RAIN);
  expect(b.now.mud).toBeCloseTo(a.now.mud, 1);
});

it('a saved game that knows nothing of it, or nonsense, changes nothing', () => {
  const g = new GrimeState();
  const was = { ...g.now };
  g.load(undefined);
  g.load({ mud: 7, dry: 'x' });
  expect(g.now).toEqual(was);
  g.load({ mud: 0.8 });
  expect(g.now.mud).toBe(0.8);
});
