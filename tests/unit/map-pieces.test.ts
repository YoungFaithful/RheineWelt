// The big map paints only what lies in the open: a new game, an old save, a map that is known as a whole, no cover.
import { describe, expect, it } from 'vitest';
import { Explored } from '../../src/core/explored';
import type { Bounds } from '../../src/core/types';
import { inTheOpen, Pieces } from '../../src/ui/map/pieces';

const world = { x0: -10_000, x1: 10_000, z0: -10_000, z1: 10_000 };
const parts: Bounds[] = [];
for (let x = world.x0; x < world.x1; x += 500) for (let z = world.z0; z < world.z1; z += 500) parts.push({ x0: x, z0: z, x1: x + 500, z1: z + 500 });

function painting(grid: Explored | null): { pieces: Pieces; painted: Bounds[]; all: () => void } {
  const painted: Bounds[] = [];
  const pieces = new Pieces(parts, (p) => painted.push(p), () => grid);
  return { pieces, painted, all: () => { while (pieces.next()); } };
}
const near = (list: Bounds[], x: number, z: number): boolean => list.some((p) => x >= p.x0 && x < p.x1 && z >= p.z0 && z < p.z1);

describe('pieces of the big map', () => {
  it('a new game: round the start, with the soft edge, and what comes to light later once', () => {
    const grid = new Explored(world);
    grid.uncover(0, 0);
    const { pieces, painted, all } = painting(grid);
    all();
    expect(painted.length).toBeLessThan(parts.length / 8);
    // no uncovered cell, and none beside one, is left out
    for (let x = world.x0 + 125; x < world.x1; x += 250) for (let z = world.z0 + 125; z < world.z1; z += 250) if (grid.has(x, z)) for (const d of [-500, 0, 500]) expect(near(painted, x + d, z + d)).toBe(true);
    const before = painted.length;
    expect(pieces.waiting).toBe(0);
    grid.uncover(6000, 0);
    all();
    expect(painted.length).toBeGreaterThan(before);
    expect(near(painted, 6000, 0)).toBe(true);
    expect(new Set(painted).size).toBe(painted.length);
  });

  it('an old save: its places are painted, also when they are read after the first look', () => {
    const driven = new Explored(world);
    driven.uncover(-7000, 3000);
    const grid = new Explored(world);
    const { painted, all } = painting(grid);
    all();
    expect(painted).toEqual([]);
    grid.restore(driven.save());
    all();
    expect(near(painted, -7000, 3000)).toBe(true);
    expect(near(painted, 7000, 3000)).toBe(false);
    // a save from before the grid: nothing but the home, which `trackExplored` uncovers
    grid.restore(undefined);
    grid.uncover(0, 0);
    all();
    expect(near(painted, 0, 0)).toBe(true);
  });

  it('known as a whole, and without the cover: everything, in the same order', () => {
    const grid = new Explored(world);
    grid.all = true;
    for (const g of [grid, null]) {
      const { painted, all } = painting(g);
      all();
      expect(painted).toEqual(parts);
    }
    expect(inTheOpen(null, parts[0]!)).toBe(true);
  });
});
