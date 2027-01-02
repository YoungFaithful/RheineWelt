import { describe, expect, it } from 'vitest';
import { Form } from '../../../../src/world/boulevard/form';
import { buildMosaic, buildRound, buildTwins, buildWarehouse } from '../../../../src/world/harbour-houses/build';
import { barrel, instead, MOSAIC, ROUND, roundOutline, TWINS, walls, WAREHOUSE } from '../../../../src/world/harbour-houses/plan';

const box = (build: (f: Form) => unknown): { g: Float32Array; lo: number[]; hi: number[] } => {
  const f = new Form([0, 0, 0]);
  build(f);
  const g = f.geometry().getAttribute('position').array as Float32Array;
  const of = (i: number, pick: (a: number, b: number) => number): number => { let v = g[i]!; for (let k = i; k < g.length; k += 3) v = pick(v, g[k]!); return v; };
  return { g, lo: [0, 1, 2].map((i) => of(i, Math.min)), hi: [0, 1, 2].map((i) => of(i, Math.max)) };
};

describe('houses of the media harbour', () => {
  const houses = [
    { build: buildWarehouse, ring: WAREHOUSE.ring, roof: WAREHOUSE.roof, most: 22000, beside: 1.5 },
    { build: buildMosaic, ring: MOSAIC.ring, roof: MOSAIC.roof, most: 40000, beside: 2.5 },
    { build: buildRound, ring: roundOutline(1.5).map((p) => p.at).concat(ROUND.core.ring), roof: ROUND.roof, most: 12000, beside: 0.5 },
    { build: buildTwins, ring: TWINS.rings.flat(), roof: TWINS.roof, most: 12000, beside: 0.5 },
  ];

  it('stand on their outlines, up to their roofs, within their triangles', () => {
    for (const { build, ring, roof, most, beside } of houses) {
      const { g, lo, hi } = box(build);
      expect(g.every(Number.isFinite)).toBe(true);
      expect(g.length / 9).toBeLessThan(most);
      for (const [axis, i] of [[0, 0], [2, 1]] as const) {
        const own = ring.map((p) => p[i]!);
        expect(Math.abs(lo[axis]! - Math.min(...own))).toBeLessThan(beside);
        expect(Math.abs(hi[axis]! - Math.max(...own))).toBeLessThan(beside);
      }
      expect(Math.abs(hi[1]! - roof)).toBeLessThan(3); // figures reach over the edge
    }
  });

  it('have walls that look away from the house', () => {
    for (const w of walls(MOSAIC.ring)) {
      const inner = MOSAIC.ring.reduce((m, p) => [m[0]! + p[0] / 4, m[1]! + p[1] / 4], [0, 0]);
      const far = (out: number): number => Math.hypot(w.at(w.long / 2, out)[0] - inner[0]!, w.at(w.long / 2, out)[1] - inner[1]!);
      expect(far(1)).toBeGreaterThan(far(0));
    }
  });

  it('the round tower ends in a barrel, and the baked houses behind give way', () => {
    expect([barrel(0), barrel(ROUND.half)]).toEqual([ROUND.roof, ROUND.eaves]);
    expect(instead().length).toBe(5);
    expect(instead().every((r) => r.length > 7 && r.length % 2 === 0)).toBe(true);
  });
});
