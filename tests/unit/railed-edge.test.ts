import * as THREE from 'three';
import { expect, it } from 'vitest';
import { type BarrierFile, planBarriers } from '../../src/world/barriers/plan';
import { sampleTile } from '../../src/world/heightgrid';
import { FirmEdge, edgedRuns, inTile, wallsAtWater } from '../../src/world/railed-edge';

/** 40 m of level pavement at 42 m, a railing at x = 21, a ditch at 40 m from x = 22 on; the grid knows only every second metre. */
const grid = (): { x0: number; z0: number; size: number; samples: number; heights: Float32Array } => ({ x0: 0, z0: 0, size: 40, samples: 21, heights: Float32Array.from({ length: 441 }, (_, k) => ((k % 21) * 2 <= 18 ? 42 : (k % 21) * 2 === 20 ? 41.5 : 40)) });
const edge = { id: 'rail', line: [21, 2, 21, 38], wall: true, without: ['wall'] };
const firm = (): FirmEdge => {
  const was = grid();
  return new FirmEdge(was, (x, z) => sampleTile(was, x, z), [edge]);
};

it('the ground keeps its height up to the railing and falls beyond it', () => {
  const now = grid();
  firm().raise(now);
  expect(sampleTile(now, 20, 20)).toBeCloseTo(42);
  expect(now.heights[10 * 21 + 11]).toBe(40);
  expect(firm().at(21, 20)).toBeCloseTo(42);
  expect(firm().at(22, 20)).toBeNull();
  expect(firm().at(10, 20)).toBeNull();
});
it('sagging paving comes up, higher paving stays', () => {
  const v = new Float32Array([20.5, 41.4, 20, 19, 42.3, 20, 25, 40, 20]);
  firm().lift(v);
  expect([...v].filter((_, i) => i % 3 === 1).map((y) => +y.toFixed(2))).toEqual([42.06, 42.3, 40]);
});
it('paving goes on up to the posts, facing up, and lawn in between goes', () => {
  const sheet = (x0: number, x1: number): THREE.BufferGeometry => new THREE.PlaneGeometry(x1 - x0, 40).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 42, 20);
  const lawn = sheet(19.5, 21);
  const [made] = firm().paving([{ kind: 'pave_slabs', geometry: sheet(10, 19.5) }, { kind: 'verge_grass', geometry: lawn }]);
  made!.geometry.computeBoundingBox();
  expect(made!.kind).toBe('pave_slabs');
  expect(made!.geometry.boundingBox!.min.x).toBeLessThan(19.55);
  expect(made!.geometry.boundingBox!.max.x).toBeCloseTo(21.1);
  made!.geometry.computeVertexNormals();
  expect(made!.geometry.getAttribute('normal').getY(0)).toBeCloseTo(1);
  const P = lawn.getAttribute('position');
  let area = 0;
  for (let k = 0; k < lawn.index!.count; k += 3) {
    const [a, b, c] = [0, 1, 2].map((q) => lawn.index!.getX(k + q)) as [number, number, number];
    area += Math.abs((P.getX(b) - P.getX(a)) * (P.getZ(c) - P.getZ(a)) - (P.getX(c) - P.getX(a)) * (P.getZ(b) - P.getZ(a))) / 2;
  }
  expect(area).toBeLessThan(8);
});
it('a green slope that hangs over the water goes, that on the land stays', () => {
  const slope = new THREE.PlaneGeometry(4, 40).rotateX(-Math.PI / 2).translate(21, 42, 20);
  firm().clear([{ kind: 'bank_grass', geometry: slope }]);
  const [P, I] = [slope.getAttribute('position'), slope.index!];
  const xs = Array.from({ length: I.count / 3 }, (_, k) => [0, 1, 2].map((q) => I.getX(k * 3 + q))).filter(([a, b, c]) => a !== b && b !== c).filter((t) => t.every((k) => P.getZ(k) > 2.01 && P.getZ(k) < 37.99) || t.some((k) => P.getZ(k) > 5 && P.getZ(k) < 35));
  expect(xs.length).toBeGreaterThan(0);
  for (const t of xs) expect(t.reduce((v, k) => v + P.getX(k), 0) / 3).toBeLessThan(21);
});
it('paving ends at the posts', () => {
  const slabs = new THREE.PlaneGeometry(4, 20).rotateX(-Math.PI / 2).translate(21, 42, 20);
  firm().clear([{ kind: 'pave_slabs', geometry: slabs }]);
  const [P, I] = [slabs.getAttribute('position'), slabs.index!];
  const used = Array.from({ length: I.count / 3 }, (_, k) => [0, 1, 2].map((q) => I.getX(k * 3 + q))).filter(([a, b, c]) => a !== b && b !== c).flat();
  expect(Math.max(...used.map((k) => P.getX(k)))).toBeCloseTo(21.1);
});
it('the water goes on to the wall, and no further on land than the wall needs', () => {
  const over = new Float32Array(441).fill(0.6);
  firm().openWater(grid(), over);
  const row = 10 * 21;
  expect(over[row + 11]).toBeLessThan(0);
  expect(over[row + 13]).toBeCloseTo(0.6);
  expect(over[row + 9]).toBeCloseTo(0.6);
});
it('the wall reaches down to the bed where the bank is wide', () => {
  // 42 m on land, the bank falls to 40 m over 2.5 m beyond the railing
  const bank = (x: number): number => (x <= 21 ? 42 : Math.max(40, 42 - (x - 21) * 0.8));
  const { panels } = planBarriers({ runs: [{ t: 'rubble', h: 1, retain: 1, from: 'map', why: 'map', line: [21, 2, 21, 12] }], pieces: [] }, bank);
  expect(panels.length).toBeGreaterThan(0);
  for (const p of panels) expect(p.a[1]).toBeLessThan(40);
});
it('a line is cut at the border of a tile and knows that it goes on', () => {
  expect(inTile([-10, 5, 10, 5, 10, 60], { x0: 0, z0: 0, size: 50 })).toEqual([{ line: [0, 5, 10, 5, 10, 50], whole: [1, 1] }]);
});
it('the railing gets a wall, the other wall goes', () => {
  const file = { version: 1, pieces: [], hedges: [], runs: [{ t: 'pond', h: 1, from: 'map', why: 'map', id: 'rail', line: [21, 2, 21, 10] }, { t: 'stone', h: 1, from: 'map', why: 'map', id: 'wall', line: [27, 2, 27, 38] }, { t: 'rail', h: 1, from: 'map', why: 'map', id: 'other', line: [0, 0, 1, 1] }] } as BarrierFile;
  expect(edgedRuns('0_0', file, [edge], true).runs.map((r) => [r.id, r.t, r.c])).toEqual([['other', 'rail', undefined], ['rail', 'pond', undefined], ['rail', 'rubble', undefined]]);
  expect(edgedRuns('0_0', file, [edge], false)).toBe(file);
  expect(edgedRuns('3_3', { ...file, runs: [file.runs[2]!] }, [edge], true).runs).toHaveLength(1);
});
it('the water ends at the wall under the railing, not at the one that does not stand', () => {
  expect(wallsAtWater([{ id: 'wall', line: [1] }, { id: 'x', line: [2] }], [edge])).toEqual([[2], edge.line]);
});
it('the drawn ground goes down at the wall and stays further in and out', () => {
  const firm = new FirmEdge({ x0: 0, z0: 0, size: 40 }, (x) => (x > 20 ? 42 : 40), [edge]);
  const [ax, az, bx, bz] = edge.line as [number, number, number, number];
  const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
  const v = new Float32Array([mx - 0.5, 41, mz, mx + 0.5, 42, mz, mx + 8, 42, mz, mx - 8, 40, mz]);
  firm.sink(v);
  expect(v[1]).toBeLessThan(39);
  expect(v[4]).toBeLessThan(39);
  expect([v[7], v[10]]).toEqual([42, 40]);
});
