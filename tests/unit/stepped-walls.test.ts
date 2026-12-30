import { afterAll, beforeAll, expect, test } from 'vitest';
import { setSwitch } from '../../src/core/switches';
import { planBarriers, type BarrierRun } from '../../src/world/barriers/plan';

beforeAll(() => setSwitch('steppedWalls', true));
afterAll(() => setSwitch('steppedWalls', false));

const ground = (x: number): number => 42 + x * 0.02 + 0.1 * Math.sin(Math.round(x / 2) * 7.3);
const wall = (line: number[], t = 'brick', h = 1.8): BarrierRun => ({ t, from: 'map', why: 'map', h, line });

test('a free wall is level and goes down by whole courses', () => {
  const { panels } = planBarriers({ runs: [wall([0, 0, 40, 0, 80, 5])], pieces: [] }, ground);
  let steps = 0;
  const tops = panels.map((p) => p.a[1] + p.h);
  panels.forEach((p, i) => {
    expect(p.a[1]).toBe(p.b[1]);
    expect(p.a[1], 'no light under it').toBeLessThan(Math.min(ground(p.a[0]), ground(p.b[0])));
    expect(Math.abs(tops[i]! - ground((p.a[0] + p.b[0]) / 2) - 1.8)).toBeLessThan(0.35);
    if (!i || Math.abs(tops[i]! - tops[i - 1]!) < 1e-6) return;
    steps++;
    const courses = Math.abs(tops[i]! - tops[i - 1]!) / 0.16;
    expect(courses).toBeCloseTo(Math.round(courses), 5);
  });
  expect(steps).toBeGreaterThan(3);
  expect(steps).toBeLessThan(panels.length / 2);
});

test('fences keep to the ground', () => {
  const { panels } = planBarriers({ runs: [wall([0, 0, 40, 0], 'board')], pieces: [] }, ground);
  expect(panels[3]!.a[1]).not.toBe(panels[3]!.b[1]);
});

test('a gate between high walls hangs on two solid piers, one in a low wall does not', () => {
  const gate = { t: 'gate_wide', from: 'map', why: 'map', x: 10, z: 0, u: [1, 0], w: 2.3 } as const;
  const plan = (h: number) => planBarriers({ runs: [wall([0, 0, 8.75, 0], 'brick', h), wall([11.25, 0, 20, 0], 'brick', h)], pieces: [{ ...gate, u: [1, 0] }] }, () => 42);
  const piers = plan(1.8).panels.filter((p) => p.sort === 'pier');
  expect(piers).toHaveLength(2);
  for (const p of piers) {
    expect(Math.min(Math.abs(p.a[0] - 10), Math.abs(p.b[0] - 10)), 'the way stays open').toBeGreaterThan(1.15);
    expect(p.a[1] + p.h).toBeCloseTo(42 + 1.8 + 0.55, 5);
  }
  expect(plan(1.8).boxes.filter((b) => b.sort === 'pier')).toHaveLength(2);
  expect(plan(0.9).panels.some((p) => p.sort === 'pier')).toBe(false);
});
