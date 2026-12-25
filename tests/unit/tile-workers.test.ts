// The two workers that fetch and unpack tiles: every request gets one answer with its ticket, a file that is
// missing gives an error, and pictures and numbers are handed over instead of copied.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type Answer = { ticket: number; error?: string } & Record<string, unknown>;
const pixels = (n: number): Uint8ClampedArray => new Uint8ClampedArray(n * n * 4).fill(90);
const bitmap = (width = 64, height = 64): object => ({ width, height, close: () => undefined });
let answers: { a: Answer; move: unknown[] }[] = [];
const scope = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (a: Answer, move: unknown[]) => void answers.push({ a, move }) };

/** A far tile without houses and with one tree. */
function farFile(): ArrayBuffer {
  const [grid, edges, blocks, trees] = [24, 24 + 51 * 51 * 2, 24 + 51 * 51 * 2 + 4 * 251 * 2 + 2, 24 + 51 * 51 * 2 + 4 * 251 * 2 + 2 + 16];
  const v = new DataView(new ArrayBuffer(trees + 4 + 8));
  v.setUint32(0, 0x4f565731, false);
  [grid, edges, blocks, trees, v.byteLength].forEach((at, i) => v.setUint32(4 + i * 4, at, true));
  v.setUint32(trees, 1, true);
  return v.buffer;
}

async function ask(module: () => Promise<unknown>, q: object): Promise<{ a: Answer; move: unknown[] }> {
  vi.resetModules();
  answers = [];
  await module();
  scope.onmessage!({ data: q });
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  return answers[0]!;
}

beforeAll(() => {
  vi.stubGlobal('self', scope);
  vi.stubGlobal('createImageBitmap', async (_: unknown, o?: unknown, __?: unknown, w?: number, h?: number) => (typeof o === 'number' ? bitmap(w, h) : bitmap()));
  vi.stubGlobal('OffscreenCanvas', class {
    getContext(): object {
      return { drawImage: () => undefined, getImageData: (_x: number, _y: number, n: number) => ({ data: pixels(n) }) };
    }
  });
  vi.stubGlobal('fetch', async (url: string) => (url.includes('gone') ? new Response('', { status: 404 }) : new Response(url.endsWith('.bin') ? farFile() : new Uint8Array(8))));
});
afterAll(() => vi.unstubAllGlobals());

describe('workers for tiles', () => {
  const far = (): Promise<unknown> => import('../../src/world/overview/worker');
  const detailed = (): Promise<unknown> => import('../../src/world/tiles/worker');

  it('the far one hands over photo, shapes and trees', async () => {
    const { a, move } = await ask(far, { ticket: 7, url: 'x/0_0', x0: 0, z0: 0, px: 256, shapes: true });
    expect(a.error).toBeUndefined();
    expect(Object.keys(a).sort()).toEqual(['blocks', 'ground', 'photo', 'ticket', 'trees']);
    expect(a.trees).toMatchObject({ count: 1 });
    expect(move).toHaveLength(1 + 4 + 4 + 2);
    expect(move).toContain(a.photo);
    expect(move).toContain((a.ground as { position: Float32Array }).position.buffer);
  });

  it('the detailed one hands over strips of the photo, classes and colours', async () => {
    const whole = await ask(detailed, { ticket: 8, url: 'x', surface: true, classesOnly: false });
    expect(Object.keys(whole.a).sort()).toEqual(['colours', 'photo', 'surface', 'ticket']);
    expect(whole.move).toHaveLength(8 + 1 + 1);
    const { a, move } = await ask(detailed, { ticket: 9, url: 'x', surface: true, classesOnly: true });
    expect(a.ticket).toBe(9);
    expect(move).toEqual([(a.classes as Uint8Array).buffer]);
  });

  it('both say which file is missing', async () => {
    expect((await ask(far, { ticket: 1, url: 'gone/1', x0: 0, z0: 0, px: 256, shapes: false })).a).toEqual({ ticket: 1, error: 'Error: gone/1.webp: 404' });
    expect((await ask(detailed, { ticket: 2, url: 'gone', surface: false, classesOnly: false })).a).toEqual({ ticket: 2, error: 'Error: gone/ground.webp: 404' });
  });
});
