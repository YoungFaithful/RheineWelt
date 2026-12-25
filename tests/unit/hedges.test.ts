// Straight hedge pieces from lines, outlines and raster cells.
import { describe, expect, it } from 'vitest';
import { alongLine, chainCells, fillArea } from '../../src/world/vegetation/hedges';

const total = (p: { length: number }[]): number => p.reduce((s, h) => s + h.length, 0);

describe('hedges', () => {
  it('covers a line with a corner completely, pieces about 2 m long', () => {
    const pieces = alongLine([0, 0, 10, 0, 10, -7], 1.5, 0.9);
    expect(total(pieces)).toBeCloseTo(17, 5);
    for (const p of pieces) expect(p.length).toBeGreaterThan(1.3);
    // the model's x axis turned by `rotation` points along the line: (cos, −sin)
    const second = pieces.at(-1)!;
    expect(Math.abs(Math.cos(second.rotation))).toBeLessThan(1e-9);
    expect(-Math.sin(second.rotation)).toBeCloseTo(-1, 9);
  });

  it('leaves a gap where a way crosses', () => {
    const pieces = alongLine([0, 0, 20, 0], 1.5, 0.9, (x) => Math.abs(x - 10) < 1.5);
    for (const p of pieces) expect(p.x + p.length / 2 <= 9 || p.x - p.length / 2 >= 11).toBe(true);
    expect(total(pieces)).toBeCloseTo(17, 0);
  });

  it('fills a narrow outline and stays inside it', () => {
    const pieces = fillArea([0, 0, 12, 0, 12, 1.5, 0, 1.5], 1.2);
    expect(total(pieces) * 0.75).toBeCloseTo(12 * 1.5, 0);
    for (const p of pieces) {
      expect(p.x - p.length / 2).toBeGreaterThan(-0.01);
      expect(p.x + p.length / 2).toBeLessThan(12.01);
      expect(p.z).toBeGreaterThan(0);
      expect(p.z).toBeLessThan(1.5);
    }
  });

  it('joins neighbouring cells to one run and keeps strangers apart', () => {
    const row = Array.from({ length: 6 }, (_, i) => ({ x: i * 1.5, z: 0, h: 2 }));
    const lines = chainCells([...row, { x: 100, z: 0, h: 1 }]);
    expect(lines).toHaveLength(6); // five links and the single one
    expect(lines.filter((l) => l.line[0]! > 90)).toHaveLength(1);
  });
});
