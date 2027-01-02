import { expect, it } from 'vitest';
import { openBed, streamCuts, waterLevels, type Cut } from '../../src/water/flat-water';
import { brookBushes } from '../../src/water/brook-bushes';
import { causesOf } from '../../src/water/bank-causes';
import { deckOnFill } from '../../src/world/deck-on-fill';
import { inUse, type BarrierRun } from '../../src/world/barriers/plan';

const brook = { id: 'w1', kind: 'stream', line: [0, 50, 100, 50], width: 2 };
/** A bed 1.2 m deep with banks of 45°, falling to the east; a dam of 8 m across it at x = 50. */
const ground = (dam: boolean, sill = 0) => (x: number, z: number): number => {
  const bank = 40 - x * 0.001 - (x > 50 ? sill : 0);
  return dam && Math.abs(x - 50) < 4 ? bank : bank - Math.max(0, Math.min(1.2, 2.2 - Math.abs(z - 50)));
};

it('takes the dam of a small bridge out of the bed, and leaves a weir', () => {
  const cut = (low: number): Cut => ({ x: 0, z: 0, dx: 1, dz: 0, low, bank: 41, level: 0 });
  const dam = [39, 39, 39, 40, 40, 39, 39, 39].map(cut);
  expect(openBed(dam)).toBe(2);
  expect(dam.map((c) => c.low)).toEqual(Array(8).fill(39));
  expect(openBed([40, 40, 40, 39, 39, 39].map(cut))).toBe(0);
});

it('has no sill at a dam, but one at a weir', () => {
  const sills = (g: ReturnType<typeof ground>): number => causesOf([brook], streamCuts([brook], g, true)).filter((c) => c.kind === 'sill').length;
  expect(sills(ground(true))).toBe(0);
  expect(sills(ground(false, 0.8))).toBe(1);
});

it('fills a brook as wide as it is mapped and no wider', () => {
  const tile = { x0: 0, z0: 0, size: 100, samples: 101 };
  const wide = (open: boolean): number => {
    const w = waterLevels([brook], tile, ground(false), [], false, {}, false, open)!;
    let n = 0;
    for (let j = 0; j < 101; j++) if (w.over[j * 101 + 30]! < 0 && w.edge[j * 101 + 30]! < 0.7) n++;
    return n;
  };
  expect(wide(true)).toBeLessThanOrEqual(wide(false));
  const level = (open: boolean): number => waterLevels([brook], tile, ground(false), [], false, {}, false, open)!.level[50 * 101 + 30]!;
  expect(level(true)).toBeLessThan(level(false));
  expect(level(true)).toBeGreaterThan(ground(false)(30, 50) + 0.1);
});

it('lays the path over a dam in one piece between its railings', () => {
  const n = 200; // half a metre a pixel
  const classes = new Uint8Array(n * n).fill(4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (Math.abs(j - 100) < 5) classes[j * n + i] = 8;
    if (Math.abs(i - 100) < 3 && Math.abs(j - 100) > 12) classes[j * n + i] = 1;
  }
  const at = new Float32Array(51 * 51);
  for (let j = 0; j < 51; j++) for (let i = 0; i < 51; i++) at[j * 51 + i] = ground(true)(i * 2, j * 2);
  const fences = [46.5, 53.5].map((x) => ({ kind: 'fence', line: [x, 44, x, 56] }));
  const g = { classes };
  expect(deckOnFill(g, [{ line: [50, 46, 50, 54], width: 2, bridge: true, surface: 'asphalt' }], fences, { at, samples: 51 }, 0, 0, 0.5)).toBeGreaterThan(200);
  for (let z = 42; z < 58; z++) for (const x of z < 46 || z > 53 ? [50] : [47.2, 50, 52.8]) expect(classes[z * 2 * n + Math.floor(x * 2)], `${x} ${z}`).toBe(1);
  expect(classes[100 * n + 80]).toBe(8);
  // paving of the picture at its end that the ground plan took away comes back, what lies apart from it does not
  const picture = new Uint8Array(n * n).fill(4);
  for (let j = 104; j < 124; j++) for (let i = 80; i < 120; i++) picture[j * n + i] = 2;
  for (let j = 110; j < 120; j++) for (let i = 130; i < 140; i++) picture[j * n + i] = 2;
  const again = (id: string): number => deckOnFill(g, [{ id, line: [50, 46, 50, 54], width: 2, bridge: true, surface: 'asphalt' }], fences, { at, samples: 51 }, 0, 0, 0.5, picture);
  expect(again('w1')).toBe(0);
  expect(again('w25904696')).toBeGreaterThan(300);
  expect([classes[110 * n + 85], classes[115 * n + 135]]).toEqual([1, 4]);
  // a real bridge over a real bed stays as it is
  for (let j = 0; j < 51; j++) for (let i = 0; i < 51; i++) at[j * 51 + i] = ground(false)(i * 2, j * 2);
  const open = { classes: new Uint8Array(n * n).fill(8) };
  expect(deckOnFill(open, [{ line: [50, 46, 50, 54], width: 2, bridge: true, surface: 'asphalt' }], fences, { at, samples: 51 }, 0, 0, 0.5)).toBe(0);
});

it('plants bushes on wooded banks only, off the water, ways and bridges', () => {
  const trees = Array.from({ length: 10 }, (_, i) => ({ x: i * 5, z: 46 }));
  const path = { line: [30, 0, 30, 100], width: 2, bridge: true };
  const all = brookBushes([brook], trees, [path], ground(false), () => 4, () => true);
  expect(all.length).toBeGreaterThan(8);
  for (const b of all) {
    expect(Math.abs(b.z - 50)).toBeGreaterThan(1.8);
    expect(Math.abs(b.x - 30)).toBeGreaterThan(3.4);
    expect(b.x).toBeLessThan(53);
  }
  expect(all.every((s) => s.seed < 128)).toBe(true); // wild bushes, no clipped ones
  expect(brookBushes([brook], trees, [path], ground(false), () => 4, () => true)).toEqual(all);
  expect(brookBushes([brook], trees, [], ground(false), () => 1, () => true)).toEqual([]);
  expect(brookBushes([{ ...brook, width: 20 }], trees, [], ground(false), () => 4, () => true)).toEqual([]);
});

it('draws a railing as the region knows it', () => {
  const run = (id: string): BarrierRun => ({ t: 'rail', h: 1.4, from: 'map', why: 'map', c: 'green', line: [0, 0, 4, 0], id }) as BarrierRun;
  const { runs } = inUse('0_0', { version: 1, runs: [run('w1312854995'), run('w5')], pieces: [], hedges: [] }, false, false, false, []);
  expect(runs.map((r) => [r.t, r.h])).toEqual([['rails2', 1], ['rail', 1.4]]);
});
