// Fetches and unpacks far tiles away from the main thread, so that no picture waits for them.
import { read, serve } from '../files';
import { readTile, type BlockData, type GroundData } from './format';

export interface FarRequest {
  ticket: number;
  /** Address of the tile's files without the ending. */
  url: string;
  x0: number;
  z0: number;
  /** Side of the photo in pixels. */
  px: 256 | 512;
  /** False: only the photo, in another size. */
  shapes: boolean;
}

export interface TreeInstances {
  matrix: Float32Array;
  /** Linear light, 0–255. */
  color: Uint8Array;
  count: number;
}

export interface FarAnswer {
  ticket: number;
  error?: string;
  photo?: ImageBitmap;
  ground?: GroundData;
  blocks?: BlockData;
  trees?: TreeInstances;
}

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

async function work(q: FarRequest): Promise<FarAnswer> {
  const [blob, bin] = await Promise.all([read(`${q.url}.webp`).then((r) => r.blob()), q.shapes ? read(`${q.url}.bin`).then((r) => r.arrayBuffer()) : null]);
  const plain = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;
  const photo = await createImageBitmap(blob, { ...plain, imageOrientation: 'flipY', resizeWidth: q.px, resizeHeight: q.px, resizeQuality: 'high' });
  if (!bin) return { ticket: q.ticket, photo };
  const { ground, blocks, trees } = readTile(bin, q.x0, q.z0);

  // every crown takes the colour the photo has there (4 m a pixel), so that shapes and photo agree
  const N = 128;
  const small = await createImageBitmap(blob, { ...plain, resizeWidth: N, resizeHeight: N, resizeQuality: 'medium' });
  const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(small, 0, 0);
  small.close();
  const px = ctx.getImageData(0, 0, N, N).data;
  const count = trees.look.length / 2;
  const matrix = new Float32Array(count * 16);
  const color = new Uint8Array(count * 3);
  for (let k = 0; k < count; k++) {
    const [x, y, z, h, r] = trees.at.subarray(k * 5, k * 5 + 5) as unknown as [number, number, number, number, number];
    const green = trees.look[k * 2]! / 255;
    const seed = trees.look[k * 2 + 1]!;
    const a = (seed / 255) * Math.PI * 2;
    const [c, s] = [Math.cos(a) * r, Math.sin(a) * r];
    matrix.set([c, 0, -s, 0, 0, h, 0, 0, s, 0, c, 0, x, y, z, 1], k * 16);
    const o = (Math.min(N - 1, Math.floor(((z - q.z0) / 500) * N)) * N + Math.min(N - 1, Math.floor(((x - q.x0) / 500) * N))) * 4;
    const tone = 0.85 + (((seed * 37) % 256) / 255) * 0.3;
    const lum = 0.2126 * linear(px[o]! / 255) + 0.7152 * linear(px[o + 1]! / 255) + 0.0722 * linear(px[o + 2]! / 255);
    // leaves: the photo is from April, the game stands in leaf like its detailed trees
    const bright = Math.min(1.5, Math.max(0.7, lum / 0.06)) * tone;
    const leaf = [0.092 - 0.035 * green, 0.122 - 0.025 * green, 0.018];
    for (let i = 0; i < 3; i++) color[k * 3 + i] = Math.round(255 * Math.min(1, 0.88 * leaf[i]! * bright + 0.12 * linear(px[o + i]! / 255) * tone));
  }
  return { ticket: q.ticket, photo, ground, blocks, trees: { matrix, color, count } };
}

serve(work, (a) => [a.photo, ...[a.ground, a.blocks, a.trees].flatMap((part) => Object.values(part ?? {}))]);
