// The ground plan of a tile as the join tool writes it (tools/plan.mjs) against the one the picture worker makes.
import { deflateSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sheetsOf, withSheets, type Sheet } from '../../src/world/mend/glb';
import { BAKED_VERSION, bakedFits, joinParts, openPlan, planParts } from '../../src/world/tiles/baked';
import { makePlan, mendedStreets, planRequest } from '../../src/world/tiles/plan';
import { grayPng } from '../../tools/png_gray.mjs';

const N = 1024;

function sheet(kind: string, x0: number, x1: number, z0: number, z1: number): Sheet {
  const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as const;
  return {
    kind,
    position: Float32Array.from(corners.flatMap(([x, z]) => [x, 40, z])),
    normal: Float32Array.from(corners.flatMap(() => [0, 1, 0])),
    uv: Float32Array.from(corners.flat()),
    uv1: Float32Array.from(corners.flatMap(() => [0, 1])),
    index: Uint32Array.from([0, 2, 1, 0, 3, 2]),
  };
}

/** A `roads.glb` with a street along x whose pavement springs sideways, so that mending has something to do. */
function streets(): ArrayBuffer {
  const sheets = [sheet('road_asphalt', 0, 60, 95, 100), sheet('verge_grass', 0, 30, 100, 101), sheet('verge_grass', 30, 60, 100, 102.2), sheet('pave_slabs', 0, 30, 101, 103), sheet('pave_slabs', 30, 60, 102.2, 104.2)];
  const json = { scenes: [{ nodes: sheets.map((_, i) => i) }], nodes: sheets.map((s) => ({ mesh: 0, extras: { kind: s.kind } })), meshes: [{ primitives: [{ attributes: {}, indices: 0 }] }], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const file = new ArrayBuffer(28 + text.length);
  const v = new DataView(file);
  [0x46546c67, 2, file.byteLength, text.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  new Uint8Array(file).set(new TextEncoder().encode(text), 20);
  return withSheets(file, /^(road_|verge_|pave_)/, sheets);
}

/** Lawn, a ragged paved yard beside a house, and the street. */
function classes(): Uint8Array {
  const out = new Uint8Array(N * N).fill(4);
  const rect = (x0: number, x1: number, z0: number, z1: number, c: number): void => {
    for (let j = Math.round((z0 / 500) * N); j < (z1 / 500) * N; j++) for (let i = Math.round((x0 / 500) * N); i < (x1 / 500) * N; i++) out[j * N + i] = c;
  };
  rect(20, 60, 60, 90, 2);
  for (let i = 0; i < 40; i++) rect(20 + i, 21 + i, 58 + (i % 3), 60, 2);
  rect(25, 45, 60, 75, 11);
  rect(0, 60, 95, 100, 1);
  return out;
}

const house = { ring: [25, 60, 45, 60, 45, 75, 25, 75], fn: '31001_2000' };
const files: Record<string, () => BodyInit> = {
  'w/tiles/0_0/data.json': () => JSON.stringify({ buildings: [house], roads: [{ line: [0, 97, 60, 97], width: 5, class: 'residential' }], areas: [] }),
  'w/roads/0_0/roads.glb': () => streets(),
  'w/roads/0_0/edges.json': () => JSON.stringify({ kerbs: [{ line: [0, 100, 60, 100], behind: 'pavement' }], parking: [] }),
  'w/roads/0_0/terrain_hide.bin': () => new Uint8Array((250 * 250 * 2) / 8),
};
const manifest = { tileSize: 500, tiles: [{ id: '0_0', x0: 0, z0: 0 }], roads: { path: 'roads', tiles: ['0_0'] } } as unknown as Parameters<typeof planRequest>[1];

afterEach(() => vi.unstubAllGlobals());

describe('a baked ground plan', () => {
  it('is what the picture worker would make', async () => {
    vi.stubGlobal('fetch', async (path: string) => (files[path] ? new Response(files[path]!()) : new Response(null, { status: 404 })));
    const q = planRequest('w', manifest, { id: '0_0', x0: 0, z0: 0 }, { tidy: true, drives: true, even: true });
    const made = await makePlan(q, async () => classes());
    expect(made.streets).not.toBeNull();
    const read = await openPlan(new Response(gzipSync(joinParts(planParts(made)))));
    expect(read.drives).toEqual(made.drives);
    for (const k of ['classes', 'drawn', 'angle', 'distance'] as const) {
      expect(made.ground[k]).toBeDefined();
      expect(Buffer.from(read.ground[k]!).equals(Buffer.from(made.ground[k]!)), k).toBe(true);
    }
    // the streets are mended later, to the same result
    expect(read.streets).toBeNull();
    const later = (await mendedStreets(q))!;
    expect(later.hide).toEqual(made.streets!.hide);
    expect(sheetsOf(later.file, /./)).toEqual(sheetsOf(made.streets!.file, /./));
  });

  it('of another version is refused', async () => {
    const parts = joinParts([['plan.json', new TextEncoder().encode(JSON.stringify({ version: BAKED_VERSION + 1 }))]]);
    await expect(openPlan(new Response(gzipSync(parts)))).rejects.toThrow(/version/);
  });
});

describe('the grey PNG reader of the join tool', () => {
  it('undoes each of the five row filters', () => {
    const [w, h] = [7, 5];
    const want = Uint8Array.from({ length: w * h }, (_, k) => (k * 89 + (k >> 2)) & 255);
    const raw = new Uint8Array((w + 1) * h);
    for (let y = 0; y < h; y++) {
      raw[y * (w + 1)] = y;
      for (let x = 0; x < w; x++) {
        const a = x ? want[y * w + x - 1]! : 0;
        const b = y ? want[(y - 1) * w + x]! : 0;
        const c = x && y ? want[(y - 1) * w + x - 1]! : 0;
        const p = a + b - c;
        const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
        raw[y * (w + 1) + 1 + x] = want[y * w + x]! - [0, a, b, (a + b) >> 1, paeth][y]!;
      }
    }
    const chunk = (type: string, data: Uint8Array): Buffer => {
      const out = Buffer.alloc(12 + data.length);
      out.writeUInt32BE(data.length, 0);
      out.write(type, 4, 'latin1');
      out.set(data, 8);
      return out; // the reader does not look at the check sum
    };
    const head = Buffer.from([0, 0, 0, w, 0, 0, 0, h, 8, 0, 0, 0, 0]);
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))]);
    expect(grayPng(png)).toEqual({ width: w, height: h, data: want });
  });
});

it('plans are taken only with the paving they were made with', () => {
  const on = { tidy: true, drives: true, crossings: false, known: false };
  const paved = { ...on, crossings: true, known: true };
  const version = BAKED_VERSION;
  expect(bakedFits({ version }, on)).toBe(true);
  expect(bakedFits({ version }, paved)).toBe(false);
  expect(bakedFits({ version, paving: true }, paved)).toBe(true);
  expect(bakedFits({ version, paving: true }, on)).toBe(false);
  for (const half of [{ ...on, crossings: true }, { ...on, known: true }]) for (const b of [{ version }, { version, paving: true as const }]) expect(bakedFits(b, half)).toBe(false);
  expect(bakedFits({ version: version + 1 }, on)).toBe(false);
});
