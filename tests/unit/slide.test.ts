import { describe, expect, it } from 'vitest';
import { guardMesh } from '../../src/world/motorway/guard';

describe('the smooth solid of parapets and tunnel walls', () => {
  const line = [1, 1, 0, 10, 0, 1, 0, 0, 10.5, 20, 1, 0, 0, 11, 40, 1, 0];
  it('takes its own lower and upper edge', () => {
    const m = guardMesh([line], [{ low: -0.3, high: 4.87 }])!;
    const y = Array.from(m.vertices).filter((_, i) => i % 3 === 1);
    expect(Math.min(...y)).toBeCloseTo(9.7);
    expect(Math.max(...y)).toBeCloseTo(15.87);
  });
  it('shares its points between the pieces, or a car catches on the joints', () => {
    const m = guardMesh([line], [{ low: 0, high: 1 }])!;
    expect(m.vertices.length / 3).toBe(12);
    expect(Math.max(...m.indices)).toBe(11);
  });
});
