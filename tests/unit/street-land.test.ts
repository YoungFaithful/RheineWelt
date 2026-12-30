import { afterEach, describe, expect, it, vi } from 'vitest';
import { reasonGround, type Reasons } from '../../src/world/ground-reason';
import { landFile, landOf, outlines } from '../../src/world/street-land';
import { bakeGlb } from './street-glb';

const [N, M] = [200, 0.5];
const [ASPHALT, PAVED, LAWN, HOUSE] = [1, 2, 4, 11];
const box = (x0: number, z0: number, x1: number, z1: number): number[] => [x0, z0, x1, z0, x1, z1, x0, z1];
const put = (p: Uint8Array, x0: number, z0: number, x1: number, z1: number, c: number): void => {
  for (let j = z0 / M; j < z1 / M; j++) for (let i = x0 / M; i < x1 / M; i++) p[j * N + i] = c;
};
const at = (p: Uint8Array, x: number, z: number): number => p[Math.floor(z / M) * N + Math.floor(x / M)]!;

/** A pavement at 40 … 60 m both ways, a home 9 m north of it and laid ground between: too deep for a shop front, too narrow for a court. */
function strip(land: number[][] | undefined, change: (p: Uint8Array) => void = () => undefined, more: Partial<Reasons> = {}): Uint8Array {
  const p = new Uint8Array(N * N).fill(LAWN);
  put(p, 36, 20, 64, 31, HOUSE);
  put(p, 36, 31, 64, 40, PAVED);
  change(p);
  return reasonGround(p, N, M, [], { areas: [], roads: [], x0: 0, z0: 0, streets: bakeGlb('pave_slabs', 40, 60), buildings: [{ ring: box(36, 20, 64, 31), fn: '31001_1000' }], land, ...more }).picture;
}
const plots = [box(30, 35, 70, 70)];

describe('street land', () => {
  it('is paved up to the border of the plots, and the garden behind it is lawn', () => {
    const p = strip(plots);
    expect([at(p, 50, 39), at(p, 50, 35.5), at(p, 50, 34)]).toEqual([PAVED, PAVED, LAWN]);
    expect(at(strip(undefined), 50, 39)).toBe(LAWN);
  });
  it('keeps what is green in the photo, and has no patches of asphalt', () => {
    const p = strip(plots, (q) => (put(q, 44, 36, 48, 39, LAWN), put(q, 52, 36, 56, 39, ASPHALT)));
    expect([at(p, 46, 37), at(p, 54, 37)]).toEqual([LAWN, PAVED]);
  });
  it('has holes', () => {
    expect(at(strip([...plots, box(45, 36, 55, 40)]), 50, 38)).toBe(LAWN);
  });
  it('does not reach into parks', () => {
    expect(at(strip(plots, undefined, { areas: [{ kind: 'park', rings: [box(30, 30, 70, 70)] }] }), 50, 38)).toBe(LAWN);
  });
});

describe('the files of the region', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('hold steps in decimetres', () => {
    expect(outlines([[[-100, 50, 20, 0, 0, 20]]])).toEqual([[-10, 5, -8, 5, -8, 7]]);
  });
  it('are asked for once in a block, and again after a failure', async () => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ask = vi.fn(async () => new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', ask);
    expect(await landOf(500, -1000)).toBeUndefined();
    expect(said).toHaveBeenCalledOnce();
    ask.mockImplementation(async () => new Response(JSON.stringify({ shapes: [[[0, 0, 10, 0, 0, 10]]] })));
    expect(await landOf(500, -1000)).toEqual([[0, 0, 1, 0, 1, 1]]);
    expect(await landOf(0, -500)).toEqual([[0, 0, 1, 0, 1, 1]]);
    expect(ask).toHaveBeenCalledTimes(2);
    said.mockRestore();
  });
  it('are not there outside the city', () => {
    expect(landFile(500, -1000)).toMatch(/0_-1\.json/);
    expect(landFile(90000, 0)).toBeNull();
  });
});
