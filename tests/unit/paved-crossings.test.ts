import { expect, it } from 'vitest';
import type { KerbLine } from '../../src/core/types';
import { crossingStretches, laidAtCrossings } from '../../src/world/mend/crossings';
import { sheetsOf, withSheets, type Sheet } from '../../src/world/mend/glb';

/** A kerb along x with 1.5 m of lawn and then a walk; the pavement lies on the side of +z. */
const kerb = (long: number, drops: KerbLine['drops']): KerbLine => ({ id: 'k', part: 0, road: 'r', class: 'secondary', name: null, behind: 'pavement', line: [0, 0, long, 0], top: [0.1, 0.1], depth: [4, 4], drops });
const kindAt = (_: number, z: number): string => (z < 0 || z > 4 ? '' : z < 1.5 ? 'verge_grass' : 'pave_blocks');
const along = (s: ReturnType<typeof crossingStretches>): [number, number] => [Math.min(...s.flatMap((q) => q.outline.map((p) => p[0]))), Math.max(...s.flatMap((q) => q.outline.map((p) => p[0])))];

it('lawn beside a crossing takes the stones of the walk behind it and ends straight across', () => {
  const s = crossingStretches([kerb(200, [[100, 104, 'crossing']])], kindAt);
  const [from, to] = along(s);
  // 12 m to each side, in steps of a metre
  expect(Math.abs(from - 88)).toBeLessThanOrEqual(1.01);
  expect(Math.abs(to - 116)).toBeLessThanOrEqual(1.01);
  expect(new Set(s.map((q) => q.kind))).toEqual(new Set(['pave_blocks']));
  // as deep as the lawn, and a little under the walk
  const deep = Math.max(...s.flatMap((q) => q.outline.map((p) => p[1])));
  expect(deep).toBeGreaterThan(1.5);
  expect(deep).toBeLessThan(2.1);
  expect(s[0]!.outline[0]![0]).toBeCloseTo(s[0]!.outline[3]![0]);
});
it('a rest of lawn before the end of the kerb is laid too', () => {
  expect(along(crossingStretches([kerb(60, [[20, 24, 'crossing']])], kindAt))[0]).toBeCloseTo(0);
});
it('driveways, and lawn with no walk behind it, change nothing', () => {
  expect(crossingStretches([kerb(200, [[100, 104, 'driveway']])], kindAt)).toHaveLength(0);
  expect(crossingStretches([kerb(200, [[100, 104, 'crossing']])], (_, z) => (z > 0 && z < 4 ? 'verge_grass' : ''))).toHaveLength(0);
});
it('a scrap of lawn in the middle of paving goes, a lawn stays', () => {
  const sheet = (kind: string, ...boxes: [number, number, number, number][]): Sheet => {
    const position = boxes.flatMap(([a, b, c, d]) => [a, 0, c, b, 0, c, b, 0, d, a, 0, d]);
    const n = position.length / 3;
    return { kind, position: Float32Array.from(position), normal: Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), uv: new Float32Array(n * 2), uv1: new Float32Array(n * 2), index: Uint32Array.from(boxes.flatMap((_, i) => [0, 2, 1, 0, 3, 2].map((q) => q + i * 4))) };
  };
  const empty = { scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  const text = new TextEncoder().encode(JSON.stringify(empty).padEnd(Math.ceil(JSON.stringify(empty).length / 4) * 4));
  const bin = new ArrayBuffer(28 + text.length);
  const v = new DataView(bin);
  [0x46546c67, 2, bin.byteLength, text.length, 0x4e4f534a].forEach((x, i) => v.setUint32(i * 4, x, true));
  new Uint8Array(bin, 20).set(text);
  v.setUint32(24 + text.length, 0x004e4942, true);
  // 2 x 2 m of lawn inside paving, and 40 m of lawn beside it
  const file = withSheets(bin, /^none$/, [sheet('pave_slabs', [0, 10, 0, 4], [12, 20, 0, 4], [10, 12, 0, 1], [10, 12, 3, 4]), sheet('verge_grass', [10, 12, 1, 3], [-30, 70, 4, 9])]);
  const area = (kind: string): number => sheetsOf(laidAtCrossings(file, [{ ...kerb(20, [[9, 12, 'crossing']]), depth: [0.1, 0.1] }]), new RegExp(`^${kind}$`)).reduce((s, q) => {
    for (let k = 0; k < q.index.length; k += 3) {
      const [a, b, c] = [q.index[k]! * 3, q.index[k + 1]! * 3, q.index[k + 2]! * 3];
      s += Math.abs((q.position[b]! - q.position[a]!) * (q.position[c + 2]! - q.position[a + 2]!) - (q.position[c]! - q.position[a]!) * (q.position[b + 2]! - q.position[a + 2]!)) / 2;
    }
    return s;
  }, 0);
  expect(area('verge_grass')).toBeCloseTo(500);
  expect(area('pave_slabs')).toBeCloseTo(80);
});
