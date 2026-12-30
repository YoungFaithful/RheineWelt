import { describe, expect, it } from 'vitest';
import { reasonGround, type Reasons } from '../../src/world/ground-reason';
import { bakeGlb } from './street-glb';

const [N, M] = [200, 0.5];
const [ASPHALT, PAVED, LAWN, HOUSE] = [1, 2, 4, 11];
const box = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const put = (p: Uint8Array, x0: number, z0: number, x1: number, z1: number, c: number): void => {
  for (let j = z0 / M; j < z1 / M; j++) for (let i = x0 / M; i < x1 / M; i++) p[j * N + i] = c;
};
const at = (p: Uint8Array, x: number, z: number): number => p[Math.floor(z / M) * N + Math.floor(x / M)]!;
const none: Reasons = { streets: null, areas: [], buildings: [], roads: [], x0: 0, z0: 0 };

function plan(fn: string, w: number, more: Partial<Reasons> = {}, slabs: Parameters<typeof reasonGround>[3] = []): Uint8Array {
  const p = new Uint8Array(N * N).fill(LAWN);
  put(p, 20, 20, 32, 30, HOUSE);
  put(p, 20, 30, 20 + w, 30 + w, PAVED);
  return reasonGround(p, N, M, slabs, { ...none, buildings: [{ ring: box(20, 20, 32, 30), fn }], ...more }).picture;
}

describe('the reason for laid ground', () => {
  it('makes a lawn of the paved garden of a home', () => {
    expect(at(plan('31001_1000', 8), 24, 34)).toBe(LAWN);
  });
  it('leaves the yard of a workshop, and a wide court', () => {
    expect(at(plan('31001_2000', 8), 24, 34)).toBe(PAVED);
    expect(at(plan('31001_1000', 14), 27, 37)).toBe(PAVED);
  });
  it('lays a very wide yard in asphalt', () => {
    expect(at(plan('31001_2000', 30), 35, 45)).toBe(ASPHALT);
  });
  it('leaves what the map names and the drive to a garage', () => {
    expect(at(plan('31001_1000', 8, { areas: [{ kind: 'square', rings: [box(20, 30, 28, 38)] }] }), 24, 34)).toBe(PAVED);
    const kept = plan('31001_1000', 8, {}, [{ x: 24, z: 30, nx: 0, nz: 1, half: 1.5, long: 8 } as never]);
    expect([at(kept, 24, 34), at(kept, 27, 34)]).toEqual([PAVED, LAWN]);
  });
  it('makes a lawn of paving that belongs to nobody', () => {
    const p = new Uint8Array(N * N).fill(LAWN);
    put(p, 60, 60, 80, 80, PAVED);
    expect(at(reasonGround(p, N, M, [], none).picture, 70, 70)).toBe(LAWN);
  });
});

it('below a street the lawn beside it is drawn, and whoever asks gets the street: asphalt, gravel or earth', () => {
  for (const [kind, cls] of [['road_asphalt', ASPHALT], ['path_gravel', 3], ['path_earth', 7], ['verge_grass', LAWN]] as const) {
    const p = new Uint8Array(N * N).fill(LAWN);
    put(p, 38, 38, 62, 62, PAVED); // the photo's own, wider copy of the street
    const r = reasonGround(p, N, M, [], { ...none, streets: bakeGlb(kind) });
    expect([at(r.picture, 50, 50), at(r.picture, 39, 50), at(r.street, 50, 50), at(r.street, 39, 50)], kind).toEqual([LAWN, LAWN, cls, 0]);
  }
});

it('the ragged hem of gravel beside a drawn path goes, a square of gravel stays', () => {
  const p = new Uint8Array(N * N).fill(LAWN);
  put(p, 38, 38, 62, 62, 3);
  put(p, 62, 40, 80, 60, 3);
  const { picture } = reasonGround(p, N, M, [], { ...none, streets: bakeGlb('path_gravel') });
  expect([at(picture, 39, 50), at(picture, 50, 39), at(picture, 70, 50)]).toEqual([LAWN, LAWN, 3]);
});

describe('a carriageway that only the structures file draws', () => {
  it('keeps the ground under it laid, far from every house', () => {
    const p = new Uint8Array(N * N).fill(LAWN);
    put(p, 40, 40, 60, 60, ASPHALT);
    expect(at(reasonGround(p, N, M, [], none).picture, 50, 50)).toBe(LAWN);
    const driven = reasonGround(p, N, M, [], { ...none, decks: bakeGlb('road_motorway') });
    expect([at(driven.picture, 50, 50), at(driven.street, 50, 50)]).toEqual([ASPHALT, ASPHALT]);
    expect(at(reasonGround(p, N, M, [], { ...none, decks: bakeGlb('concrete') }).picture, 50, 50)).toBe(LAWN);
  });
});
