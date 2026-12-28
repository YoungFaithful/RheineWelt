// Finished tiles (src/world/finished/): what is read back is what was worked out, and whatever does not fit is not used.
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Manifest } from '../../src/core/types';
import type { Drive } from '../../src/world/drives/plan';
import { jsonOf } from '../../src/world/finished/bytes';
import { FORMAT, RULES, filesOf, findFinished, folderOf, readGround, readStreets, worldSum } from '../../src/world/finished';
import { packGround, unpackGround } from '../../src/world/finished/ground';
import { packStreets, unpackStreets } from '../../src/world/finished/streets';
import { sheetsOf, withSheets, type Sheet } from '../../src/world/mend/glb';
import { planTile, type PlanQuestion } from '../../src/world/tiles/plan';

/** A sheet of `n` squares in a row from x = `from` on, `up` metres high. */
function sheet(kind: string, n: number, from = 0, up = 0): Sheet {
  const s = { position: [] as number[], normal: [] as number[], uv: [] as number[], uv1: [] as number[], index: [] as number[] };
  for (let k = 0; k <= n; k++) {
    for (const z of [0, 1.3]) {
      s.position.push(from + k * 1.1, up, z);
      s.normal.push(0, 1, 0);
      s.uv.push(k * 0.37, z);
      s.uv1.push(k % 2, 1);
    }
    if (k < n) s.index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  }
  return { kind, position: Float32Array.from(s.position), normal: Float32Array.from(s.normal), uv: Float32Array.from(s.uv), uv1: Float32Array.from(s.uv1), index: Uint32Array.from(s.index) };
}
/** A street file made from nothing. */
function file(...sheets: Sheet[]): ArrayBuffer {
  const words = new TextEncoder().encode(JSON.stringify({ scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] }).padEnd(200));
  const out = new Uint8Array(28 + words.length);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, words.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true));
  out.set(words, 20);
  v.setUint32(24 + words.length, 0x004e4942, true);
  return withSheets(out.buffer, /^none$/, sheets);
}

const baked = file(sheet('road_asphalt', 40), sheet('verge_grass', 30, 0, 1), sheet('pave_slabs', 20, 0, 2));
/** Mended in two steps, as mend/ does it: the first one leaves lists behind that nobody uses. */
const once = withSheets(baked, /^(pave|verge)/, [sheet('pave_slabs', 25, 0, 2), sheet('verge_grass', 30, 0.5, 1)]);
const made = { file: withSheets(once, /^pave/, [sheet('pave_slabs', 22, 0, 2), sheet('pave_blocks', 3, 90, 4)]), hide: Uint8Array.from([1, 0, 255, 7]) };

const ground = { classes: Uint8Array.from([1, 2, 4, 11]), drawn: Uint8Array.from([4, 2, 4, 11]), angle: Uint8Array.from([0, 9, 200, 255]), distance: Uint8Array.from([128, 1, 255, 0]) };
const drives: Drive[] = [{ garages: 2, nx: -0, nz: 1, lanes: [{ x: 0.1 + 0.2, z: -3, long: 5 }], pavement: null, mouth: { kerb: 3, from: 1, to: 4 }, paving: 'yard' }];

afterEach(() => void vi.unstubAllGlobals());

describe('finished streets', () => {
  it('have the same meshes in the same order, and no unused ones', () => {
    const back = unpackStreets(baked, packStreets(baked, made));
    expect(sheetsOf(back.file, /./)).toEqual(sheetsOf(made.file, /./));
    expect(sheetsOf(made.file, /^pave/)).toHaveLength(2);
    expect(back.hide).toEqual(made.hide);
    expect(back.file.byteLength).toBeLessThan(made.file.byteLength);
  });

  it('are refused for another baked file and when damaged', () => {
    const packed = packStreets(baked, made);
    expect(() => unpackStreets(file(sheet('road_asphalt', 41)), packed)).toThrow('another roads.glb');
    expect(() => unpackStreets(baked, packed.slice(0, -1))).toThrow();
  });
});

describe('finished ground', () => {
  it('comes back byte for byte, with the minus of -0', () => {
    const back = unpackGround(packGround({ ground, drives }));
    expect(back).toEqual({ ground, drives });
    expect(Object.is(back.drives[0]!.nx, -0)).toBe(true);
    const { drawn: _, ...plain } = ground;
    expect(unpackGround(packGround({ ground: plain, drives: [] }))).toEqual({ ground: plain, drives: [] });
  });

  it('does not store numbers that JSON has no word for', () => {
    expect(() => jsonOf([NaN])).toThrow();
  });
});

describe('looking for finished tiles', () => {
  const manifest = { version: 3, tiles: [{ id: '0_0' }] } as unknown as Manifest;
  const index = { format: FORMAT, rules: RULES, world: worldSum(manifest), ground: ['0_0', '1_0'], streets: ['0_0'] };
  const serve = (files: Record<string, BodyInit>, type = 'application/json'): void => void vi.stubGlobal('fetch', async (u: string) => (u in files ? new Response(files[u], { headers: { 'content-type': type } }) : new Response('', { status: 404 })));
  const world = 'http://x/world-full';
  const folder = folderOf(world);
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('finds those of this world', async () => {
    serve({ [`${folder}/manifest.json`]: JSON.stringify(index) });
    const f = await findFinished(world, manifest);
    expect(filesOf(f, '0_0')).toEqual({ ground: `${folder}/0_0/ground.bin`, streets: `${folder}/0_0/streets.bin` });
    expect(filesOf(f, '1_0')!.streets).toBeNull();
    expect(filesOf(f, '2_0')).toBeUndefined();
    expect(filesOf(null, '0_0')).toBeUndefined();
  });

  it('takes none that are missing, of another world, of other rules or a start page', async () => {
    const warn = quiet();
    serve({});
    expect(await findFinished(world, manifest)).toBeNull();
    serve({ [`${folder}/manifest.json`]: '<!doctype html>' }, 'text/html');
    expect(await findFinished(world, manifest)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    for (const wrong of [{ rules: RULES - 1 }, { format: FORMAT + 1 }, { world: 'other' }]) {
      serve({ [`${folder}/manifest.json`]: JSON.stringify({ ...index, ...wrong }) });
      expect(await findFinished(world, manifest)).toBeNull();
    }
    warn.mockRestore();
  });

  it('gives null for a file that is missing, a page or damaged', async () => {
    const warn = quiet();
    const whole = gzipSync(packGround({ ground, drives }));
    serve({ good: whole, page: '<!doctype html>', cut: whole.subarray(0, 30) });
    expect((await readGround('good'))?.ground).toEqual(ground);
    for (const url of ['none', 'page', 'cut']) {
      expect(await readGround(url)).toBeNull();
      expect(await readStreets(url, baked)).toBeNull();
    }
    warn.mockRestore();
  });
});

describe('the plan of a tile', () => {
  const classes = new Uint8Array(1024 * 1024).map((_, k) => (k % 1024 < 300 ? 2 : 4));
  const kerbs = [{ line: [0, 0, 60, 0], behind: 'pavement' }];
  const files: Record<string, () => BodyInit> = {
    'w/data.json': () => JSON.stringify({ roads: [], areas: [], buildings: [] }),
    'w/roads.glb': () => baked.slice(0),
    'w/edges.json': () => JSON.stringify({ kerbs }),
    'w/terrain_hide.bin': () => new Uint8Array(15625),
  };
  let asked: string[] = [];
  const serve = (more: Record<string, () => BodyInit>): void => {
    const all = { ...files, ...more };
    asked = [];
    vi.stubGlobal('fetch', async (u: string) => (asked.push(u), u in all ? new Response(all[u]!()) : new Response('', { status: 404 })));
  };
  const question: PlanQuestion = { url: 'w', tidy: true, reasons: { x0: 0, z0: 0, streets: 'w/roads.glb' } };
  const plan = async (q: PlanQuestion) => {
    const p = await planTile(q, async (url) => (asked.push(url), classes.slice()));
    const streets = await p.streets();
    return { ground: p.ground, drives: p.drives, hide: streets!.hide, sheets: sheetsOf(streets!.file, /./) };
  };

  it('is the same read or worked out, whatever is wrong with the finished files', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    serve({});
    const today = await plan(question);
    const p = await planTile(question, async () => classes.slice());
    const [g, s] = [gzipSync(packGround({ ground: p.ground as typeof ground, drives: p.drives })), gzipSync(packStreets(baked, (await p.streets())!))];
    const other = gzipSync(packStreets(file(sheet('road_asphalt', 41)), { file: file(sheet('road_asphalt', 41)), hide: new Uint8Array(1) }));
    const finished = { ground: 'f/ground.bin', streets: 'f/streets.bin' };

    serve({ 'f/ground.bin': () => g, 'f/streets.bin': () => s });
    expect(await plan({ ...question, finished })).toEqual(today);
    expect(asked).toEqual(['f/ground.bin', 'w/roads.glb', 'f/streets.bin']);
    expect(warn).not.toHaveBeenCalled();

    const page = () => '<!doctype html>';
    const faults: Record<string, () => BodyInit>[] = [{}, { 'f/ground.bin': () => g }, { 'f/streets.bin': () => s }, { 'f/ground.bin': page, 'f/streets.bin': page }, { 'f/ground.bin': () => g.subarray(0, 99), 'f/streets.bin': () => s }, { 'f/ground.bin': () => g, 'f/streets.bin': () => other }];
    for (const wrong of faults) {
      serve(wrong);
      expect(await plan({ ...question, finished })).toEqual(today);
    }
    warn.mockRestore();
  });
});
