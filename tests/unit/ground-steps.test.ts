// The ground of a tile that comes in during play is built in short steps, and asks for its heights very often in a row.
import { expect, it } from 'vitest';
import type { WaterShape } from '../../src/core/types';
import { RiverLevel } from '../../src/water/level';
import type { LevelsFile } from '../../src/water/level/days';
import { River, type RiverFile } from '../../src/water/level/river';
import { forgetLevels } from '../../src/water/flat-water';
import { buildGroundGeometry, groundInSteps } from '../../src/world/ground';
import { HeightField, type HeightTile } from '../../src/world/heightgrid';
import levels from '@region/content/water/levels.json';
import river from '@region/content/water/river.json';

const SAMPLES = 101;
const tile = (ix: number, up: number): HeightTile => ({ x0: ix * 100, z0: 0, size: 100, samples: SAMPLES, heights: Float32Array.from({ length: SAMPLES * SAMPLES }, (_, k) => up + Math.abs((k % SAMPLES) - 50) * 0.02) });

it('a field of heights forgets the last tile when it goes or is replaced', () => {
  const field = new HeightField();
  field.add(tile(0, 10));
  expect(field.exactAt(50, 50)).toBeCloseTo(10);
  expect(field.exactAt(150, 50)).toBeNull();
  field.add(tile(1, 20));
  expect(field.exactAt(150, 50)).toBeCloseTo(20);
  field.add(tile(1, 30));
  expect(field.exactAt(150, 50)).toBeCloseTo(30);
  // the far edge of the last tile belongs to it as long as nobody is beside it
  expect(field.exactAt(200, 50)).toBeCloseTo(31);
  field.remove(100, 0);
  expect(field.exactAt(150, 50)).toBeNull();
  expect(field.exactAt(50, 50)).toBeCloseTo(10);
});

it('the river forgets the last tile when it goes', () => {
  const level = new RiverLevel(new River(river as unknown as RiverFile), levels as unknown as LevelsFile);
  const t = { x0: -7000, z0: -8500, size: 500, samples: 251, heights: new Float32Array(251 * 251).fill(30) };
  expect(level.groundAt(-6900, -8300)).toBeNull();
  level.take(t);
  expect(level.groundAt(-6900, -8300)).toBeCloseTo(30);
  level.take({ ...t, heights: new Float32Array(251 * 251).fill(33) });
  expect(level.groundAt(-6900, -8300)).toBeCloseTo(33);
  level.drop(t);
  expect(level.groundAt(-6900, -8300)).toBeNull();
});

it('built in steps the ground is the same, and there are many steps', () => {
  const field = new HeightField();
  for (const i of [0, 1]) field.add(tile(i, 10));
  const water = [{ id: 's', kind: 'stream', width: 2, line: [50, -20, 50, 120] }] as unknown as WaterShape[];
  forgetLevels();
  const whole = buildGroundGeometry(tile(0, 10), field.exactAt, water);
  forgetLevels();
  const steps = groundInSteps(tile(0, 10), field.exactAt, water);
  let n = 0;
  let made = steps.next();
  for (; !made.done; made = steps.next()) n++;
  expect(n).toBeGreaterThan(6);
  const inSteps = made.value;
  expect(Object.keys(inSteps.attributes)).toEqual(Object.keys(whole.attributes));
  for (const [name, a] of Object.entries(whole.attributes)) expect(inSteps.getAttribute(name).array, name).toEqual(a.array);
  expect(inSteps.index!.array).toEqual(whole.index!.array);
});
