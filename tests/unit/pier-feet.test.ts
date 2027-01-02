// A pier whose foot hung over the ground reaches it; its top and everything beside it stay.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { FEET, type Foot, standPiers } from '../../src/world/pier-feet';

const box = (x: number, z: number, y0: number, y1: number): THREE.BufferGeometry => new THREE.BoxGeometry(1.2, y1 - y0, 0.9).translate(x, (y0 + y1) / 2, z);
const feet: Foot[] = [[100, 200, 35, 34.2]];

it('draws the foot down and leaves the top', () => {
  const g = box(100, 200, 35, 42);
  expect(standPiers('x', g, true, feet)).toBe(12);
  g.computeBoundingBox();
  expect(g.boundingBox!.min.y).toBeCloseTo(34.2, 4);
  expect(g.boundingBox!.max.y).toBeCloseTo(42, 4);
});

it('leaves another pier, and every pier while the switch is off', () => {
  expect(standPiers('x', box(104, 200, 35, 42), true, feet)).toBe(0);
  expect(standPiers('x', box(100, 200, 36, 42), true, feet)).toBe(0);
  expect(standPiers('x', box(100, 200, 35, 42), false, feet)).toBe(0);
});

it('every listed pier goes down, and by no more than three metres', () => {
  for (const [, , was, to] of Object.values(FEET).flat()) {
    expect(to).toBeLessThan(was);
    expect(was - to).toBeLessThan(3.1);
  }
});
