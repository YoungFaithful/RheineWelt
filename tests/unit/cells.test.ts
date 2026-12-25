// Which detail level a cell of street furniture shows.
import { describe, expect, it } from 'vitest';
import { cellKey, distanceToBox, pickLevel } from '../../src/world/cells';

describe('cells and detail levels', () => {
  it('names cells by their corner, also on the negative side', () => {
    expect(cellKey(0, -0.1, 80)).toBe('0_-1');
    expect(cellKey(79.9, -80, 80)).toBe('0_-1');
    expect(cellKey(80, -80.1, 80)).toBe('1_-2');
  });

  it('measures to the nearest side of a box, 0 inside', () => {
    const box = { x0: 0, x1: 10, y0: 0, y1: 5, z0: 0, z1: 10 };
    expect(distanceToBox(5, 2, 5, box)).toBe(0);
    expect(distanceToBox(13, 2, 14, box)).toBe(5);
  });

  it('gets coarser with distance and draws nothing beyond the last limit', () => {
    const limits = [40, 120, 300];
    expect([0, 39, 40, 119, 120, 299, 300, 900].map((d) => pickLevel(d, limits))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('does not flicker when the camera swings to and fro over a limit', () => {
    const limits = [40, 120];
    let level = -1;
    let changes = 0;
    for (let i = 0; i < 100; i++) {
      const next = pickLevel(40 + (i % 2 ? 2 : -2), limits, level, 6);
      if (next !== level) changes++;
      level = next;
    }
    expect(changes).toBe(2); // the first choice, then once outwards
    expect(pickLevel(33, limits, 1, 6)).toBe(0);
  });
});
