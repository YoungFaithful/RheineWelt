import { describe, expect, it } from 'vitest';
import type { KerbLine } from '../../src/core/types';
import type { Sheet } from '../../src/world/mend/glb';
import { LEAST, plotLimits, setBack } from '../../src/world/mend/plot-edge';
import { mendRows } from '../../src/world/mend/rows';

const at = { x0: 0, z0: 0, size: 500 };
const box = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
/** The kerb runs along z = 100, the pavement behind it is 4 m deep. */
const line = Array.from({ length: 41 }, (_, i) => [100 + i, 100]).flat();
const kerb = { line, behind: 'pavement', depth: line.filter((_, i) => i % 2).map(() => 4), top: [], drops: [] } as unknown as KerbLine;
const house = { ring: box(95, 104, 145, 114) };
const limit = (land: number[][], buildings = [house], pois: { x: number; z: number }[] = []): number | undefined => plotLimits([kerb], land, { buildings, pois }, at)[0]?.[20];

describe('where a pavement ends', () => {
  it('ends at the border of the plots, and drives count on that', () => {
    expect(limit([box(0, 90, 500, 102)])).toBeCloseTo(2, 5);
    const [k] = setBack([kerb], plotLimits([kerb], [box(0, 90, 500, 102)], { buildings: [house] }, at));
    expect(k!.depth[20]).toBeCloseTo(2, 5);
  });
  it('keeps a walk where the kerb itself lies at the border', () => {
    expect(limit([box(0, 90, 500, 100.2)])).toBe(LEAST);
  });
  it('says nothing where houses stand at the pavement, before a shop, on a private way and where no house follows', () => {
    expect(limit([box(0, 90, 500, 103)])).toBeUndefined();
    expect(limit([box(0, 90, 500, 102)], [house], [{ x: 120, z: 108 }])).toBeUndefined();
    expect(limit([box(0, 200, 500, 210)])).toBeUndefined();
    expect(limit([box(0, 90, 500, 102)], [])).toBeUndefined();
  });
  it('knows holes in the land', () => {
    expect(limit([box(0, 90, 500, 110), box(90, 101.8, 150, 109)])).toBeCloseTo(1.8, 5);
  });
});

/** Square metres of a kind from above, between two depths. */
function lies(sheets: readonly Sheet[], kind: RegExp, x: number, z: number): boolean {
  return sheets.filter((s) => kind.test(s.kind)).some((s) => {
    for (let k = 0; k < s.index.length; k += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => [s.position[s.index[k + q]! * 3]!, s.position[s.index[k + q]! * 3 + 2]!] as const) as [readonly [number, number], readonly [number, number], readonly [number, number]];
      const side = (p: readonly [number, number], q: readonly [number, number]): number => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
      const t = [side(a, b), side(b, c), side(c, a)];
      if (t.every((v) => v >= 0) || t.every((v) => v <= 0)) return true;
    }
    return false;
  });
}
function sheet(kind: string, x0: number, x1: number, z0: number, z1: number): Sheet {
  const position = [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1];
  return { kind, position: Float32Array.from(position), normal: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), uv: new Float32Array(8), uv1: new Float32Array(8), index: Uint32Array.from([0, 2, 1, 0, 3, 2]) };
}

it('takes the paving and the verge off the front plots and leaves a walk', () => {
  const sheets = [sheet('road_asphalt', 100, 140, 94, 100), sheet('pave_blocks', 100, 120, 100, 104), sheet('verge_grass', 120, 140, 100, 104)];
  const limits = plotLimits([kerb], [box(0, 90, 500, 100.3)], { buildings: [house] }, at);
  const m = mendRows({ sheets, kerbs: [kerb], buildings: [house], limits })!;
  expect(m.report.mended.map((q) => q.what)).toContain('ends at the plot');
  for (const x of [105.2, 115.2, 125.2, 135.2]) {
    expect(lies(m.sheets, /^pave_blocks/, x, 101), `walk at ${x}`).toBe(true);
    expect(lies(m.sheets, /^(pave|verge)_/, x, 102.6), `plot at ${x}`).toBe(false);
  }
  expect(mendRows({ sheets, kerbs: [kerb], buildings: [house] })?.report.mended.some((q) => q.what === 'ends at the plot') ?? false).toBe(false);
});
